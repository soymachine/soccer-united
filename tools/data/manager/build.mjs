#!/usr/bin/env node
// build.mjs — U17/M1: manager-mode shipped data from the probe + native caches.
//
//   node tools/data/manager/build.mjs [--year 1990] [--check]
//
// Reads (git-ignored, real names): data/manager-cache/probe/<league>-<year>.json, data/manager-cache/native/<league>-<year>.json
// Reads (tool tables): club-names.json (D-U16-2 names + kits), second-division.json, rating-overrides.json,
//   birth-overrides.json (U20 M4-C: wrong-article birth dates, applied before the age-dependent ratings)
// Writes (shipped, no real names, no article titles, no Wikidata ids):
//   data/manager/<year>/leagues.json, clubs.json, players.json
// Writes (git-ignored): data/manager-cache/build/<year>-report.json (gap report per club, source mix) and
//   <year>-audit.json (name audit: every shipped real-player name vs the real name and every real name in the cache).
// --check: rebuild in memory and exit 1 if the shipped files differ (determinism / up-to-date check).
// Both modes fail (exit 1) when a shipped player's age in the data year is outside AGE_RANGE (validateAges).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { alterName, alterIsDifferent, splitName, fnv1a, rng32 } from './names.mjs';
import { ATTRS, LEAGUE_FACTOR, overallReal, regularity, potentialOf, attrsFrom, applyOverride, attrMean, ovrOfAttrs, potentialShown } from './ratings.mjs';
import { validateSquad, fillPlan, genPlayer, genSecondDivision, lookOf, natCode, genFoot, genHeight, slug, TARGET, RULES } from './squad.mjs';
import { mergeDuplicates, selectSquad, SELECT } from './select.mjs';
import { fold } from './wikitext.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CACHE = path.join(ROOT, 'data/manager-cache');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

export const LEAGUE_META = {
  eng1: { country: 'ENG', name: 'First Division', winPoints: 3, relegate: 3, foreignLimit: 3, d2: 'eng2', d2name: 'Second Division' },
  esp1: { country: 'ESP', name: 'Primera División', winPoints: 2, relegate: 3, foreignLimit: 3, d2: 'esp2', d2name: 'Segunda División' },
  ita1: { country: 'ITA', name: 'Serie A', winPoints: 2, relegate: 4, foreignLimit: 3, d2: 'ita2', d2name: 'Serie B' },
  ger1: { country: 'GER', name: 'Bundesliga', winPoints: 2, relegate: 3, foreignLimit: 3, d2: 'ger2', d2name: '2. Bundesliga' },
  fra1: { country: 'FRA', name: 'Division 1', winPoints: 2, relegate: 3, foreignLimit: 3, d2: 'fra2', d2name: 'Division 2' },
};
const ORDER = ['eng1', 'esp1', 'ita1', 'ger1', 'fra1'];
/** U61: a second division with a probe cache and names for all its clubs is real; the others stay generated. */
const D2_FACTOR = 0.70;   // × the country's first-division factor (a regular of a mid-table club ≈ 4.2, the generated ones 3.4–4.4)
const MEMBER_RANK = { season: 4, article: 3, native: 3, wikidata: 1 };

const args = () => {
  const a = process.argv.slice(2);
  const get = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
  return { year: +get('year', '1990'), check: a.includes('--check') };
};

/** U61: what the shipped file must not have again: a squad over the cap, one man twice in a club, a block of equal placeholder births. */
export function validatePeople(players, max = SELECT.max) {
  const bad = [], by = new Map();
  for (const p of players) { if (!by.has(p.club)) by.set(p.club, []); by.get(p.club).push(p); }
  for (const [club, all] of by) {
    const first = all.filter((p) => !p.res);
    if (first.length > max) bad.push(`${club}: ${first.length} players`);
    const names = new Set(), births = new Map();
    for (const p of all) {
      const k = fold(p.name);
      if (names.has(k)) bad.push(`${club}: ${p.name} twice`);
      names.add(k);
      births.set(p.birth, (births.get(p.birth) ?? 0) + 1);
    }
    for (const [b, n] of births) if (n > 3) bad.push(`${club}: ${n} players born ${b}`);
  }
  const days = new Map();
  for (const p of players) days.set(p.birth, (days.get(p.birth) ?? 0) + 1);
  for (const [b, n] of days) if (n > 8) bad.push(`${n} players born ${b}`);
  return bad;
}
/** U61: data revision (world.rev; a career stores it as `dv`). Raise it when player ids change and keep the old files as data/manager/<year>-r<old>. */
export const REV = 2;

/** U20 M4-C: every shipped player's age in the data year (year − birth year, the build's age) must be in this range. */
export const AGE_RANGE = Object.freeze({ min: 15, max: 42 });
/** Shipped players whose data-year age is outside AGE_RANGE (or whose birth is not YYYY-MM-DD): [{ id, club, birth, age }]. */
export function validateAges(players, year) {
  const bad = [];
  for (const p of players) {
    const ok = typeof p.birth === 'string' && /^\d{4}-\d\d-\d\d$/.test(p.birth);
    const age = ok ? year - parseInt(p.birth.slice(0, 4), 10) : null;
    if (!ok || age < AGE_RANGE.min || age > AGE_RANGE.max) bad.push({ id: p.id, club: p.club, birth: p.birth, age });
  }
  return bad;
}
/** Birth override for a cache record: by Wikidata id, else by '<clubId>:<shipped name>'. */
export function birthOverrideFor(table, qid, clubId, shippedName) {
  return (qid && table[qid]) || table[`${clubId}:${shippedName}`] || null;
}

const yearOf = (d) => (d ? parseInt(String(d).slice(0, 4), 10) || null : null);
const pad = (n, w = 4) => String(n).padStart(w, '0');

/** Real (cache) records of one club: probe squad + native additions; sure first, edge spells as reserve. */
export function clubRecords(club, nativeClub, year = 1990) {
  const all = [...club.squad, ...(nativeClub?.add ?? [])].map((r) => ({ ...r, src: { ...(r.src ?? {}) } }));
  // native season-page patches (it.wikipedia "Rosa"/"Statistiche"): league apps for known players; a player in the
  // season squad (not sold during the season) is a sure member
  for (const pt of nativeClub?.patch ?? []) {
    const r = all.find((x) => (pt.qid && x.qid === pt.qid) || (pt.title && x.title === pt.title) || (!pt.qid && !pt.title && x.name === pt.name));
    if (!r) continue;
    if (pt.apps != null && r.apps == null) { r.apps = pt.apps; r.goals = pt.goals; r.src.apps = 'season'; }
    if (!pt.sold && !r.sure) { r.sure = true; r.member = 'season'; }
    if (!r.pos && pt.pos) { r.pos = pt.pos; r.src.pos = 'season'; }
    r._onSeasonPage = true;
  }
  // a complete native season page (≥ 18 players) is the squad: others found only by career tables / Wikidata become edge
  if ((nativeClub?.stats?.itSeasonRows ?? 0) >= 18) {
    for (const r of all) if (!r._onSeasonPage && r.member !== 'season') r.sure = false;
  }
  for (const r of all) delete r._onSeasonPage;
  // U61: one record per person (a native record and an unlinked row of the English page were two players)
  return mergeDuplicates(all, year).map((r) => ({ ...r, key: (r.qid ?? r.title ?? `#${club.title}:${r.name}`).toLowerCase() }));
}

/** Pick one club per player across a league season (and across leagues): best membership evidence wins. */
function dedupe(leagues) {
  const best = new Map();
  for (const L of leagues) for (const c of L.clubs) for (const r of c.records) {
    const score = (r.sure ? 10 : 0) + (MEMBER_RANK[r.member] ?? 0) + (r.spell?.loan && r.spell?.sure ? 2 : 0) + (r.apps ?? 0) / 100;
    const cur = best.get(r.key);
    if (!cur || score > cur.score) best.set(r.key, { score, club: c.id });
  }
  for (const L of leagues) for (const c of L.clubs) c.records = c.records.filter((r) => best.get(r.key)?.club === c.id);
}

/** 'Gaspard Lemoulin' → 'G. Lemoulin' (the shipped name shape, for the audit). */
function initialForm(n) {
  const { first, surname } = splitName(n);
  return first ? `${first[0]}. ${surname}` : surname;
}

function realName(r) {
  let n = (r.name ?? r.title ?? '').replace(/^(fr|de|it|es|wd):/, '').replace(/\s*\(.*\)$/, '').trim();
  if (!n && r.title) n = r.title;
  return n;
}

function seasonInfo(probe) {
  const n = probe.table.length;
  return { n, games: 2 * (n - 1), pos: new Map(probe.table.map((t) => [t.title, t.pos])) };
}

function buildClubMeta(lg, c, names, idsUsed, country) {
  const want = fold(c.name.replace(/&nbsp;/g, ' '));
  const m = Object.entries(names[lg] ?? {}).find(([k]) => fold(k) === want)?.[1];
  if (!m) throw new Error(`club-names.json: no entry for ${lg} "${c.name}"`);
  let id = `${country.toLowerCase()}-${slug(m.name)}`;
  while (idsUsed.has(id)) id += '-x';
  idsUsed.add(id);
  return { id, m };
}

const kitOut = (k) => ({ pattern: k.pattern ?? 'plain', shirt: k.shirt, shirt2: k.shirt2 ?? '#FFFFFF', shorts: k.shorts, socks: k.socks });

export function build({ year = 1990 } = {}) {
  const names = readJson(path.join(HERE, 'club-names.json'));
  const d2cfg = readJson(path.join(HERE, 'second-division.json'));
  const overrides = readJson(path.join(HERE, 'rating-overrides.json'));
  const births = readJson(path.join(HERE, 'birth-overrides.json'));
  const idsUsed = new Set();
  const leagues = [];
  // every real name in the caches (also players we do not ship) → avoid list for generated names + audit
  const realFull = new Set(), realSur = new Set(), realInit = new Set();
  const load = (lg, meta) => {
    const pf = path.join(CACHE, 'probe', `${lg}-${year}.json`);
    if (!fs.existsSync(pf)) { console.warn(`skip ${lg}: no probe cache`); return false; }
    const probe = readJson(pf);
    const nf = path.join(CACHE, 'native', `${lg}-${year}.json`);
    const native = fs.existsSync(nf) ? readJson(nf) : null;
    const info = seasonInfo(probe);
    const clubs = probe.clubs.map((c) => {
      const { id, m } = buildClubMeta(lg, c, names, idsUsed, meta.country);
      const records = clubRecords(c, native?.clubs.find((x) => x.title === c.title), year);
      for (const r of [...records, ...c.wdCandidates.map((w) => ({ name: w.title }))]) {
        const n = realName(r);
        if (!n) continue;
        realFull.add(fold(n));
        realSur.add(fold(splitName(n).surname));
        realInit.add(fold(initialForm(n)));
      }
      return { id, lg, m, title: c.title, finalPos: info.pos.get(c.title) ?? null, records };
    });
    leagues.push({ lg, meta, info, clubs, probe });
    return true;
  };
  for (const lg of ORDER) load(lg, { ...LEAGUE_META[lg], tier: 1 });
  const realD2 = new Set();
  for (const lg of ORDER) {
    const m1 = LEAGUE_META[lg], d2 = m1.d2;
    if (!names[d2] || !fs.existsSync(path.join(CACHE, 'probe', `${d2}-${year}.json`))) continue;
    if (load(d2, { ...m1, name: m1.d2name, tier: 2, promote: m1.relegate, relegate: 0, d1: lg })) realD2.add(d2);
  }
  dedupe(leagues);

  const outLeagues = [], outClubs = [], outPlayers = [], report = [], audit = { checked: 0, failures: [], overrides: [], births: [], ages: [] };
  let pid = 0;
  const nextId = () => `p${year}-${pad(++pid)}`;
  const PO = { GK: 0, DF: 1, MF: 2, FW: 3 };
  const byLevel = (a, b) => PO[a.pos] - PO[b.pos] || attrMean(b.attrs, b.pos) - attrMean(a.attrs, a.pos);

  const realLeague = (L) => {
    const { lg, meta, info } = L;
    const lf = meta.tier === 2 ? D2_FACTOR * (LEAGUE_FACTOR[meta.d1] ?? 0.95) : LEAGUE_FACTOR[lg] ?? 0.95;
    const clubIds = [];
    for (const c of [...L.clubs].sort((a, b) => (a.finalPos ?? 99) - (b.finalPos ?? 99))) {
      clubIds.push(c.id);
      const clubLevel = info.n > 1 && c.finalPos ? 1 - (c.finalPos - 1) / (info.n - 1) : 0.5;
      // U61: who played is the first team (≤ 26); the others only fill it up to 22, or go to the reserves (select.mjs)
      const sel = selectSquad(c.records, { year });
      const before = validateSquad(sel.first.map((r) => ({ pos: r.pos })));
      const usedNames = new Set();
      const toPlayer = (r, res) => {
        const real = realName(r);
        const seed = r.qid ?? r.title ?? real;
        const nat = natCode(r.nat) ?? natCode(r.national?.team) ?? meta.country;
        let nm = alterName(real, seed, nat);
        const clash = (n) => usedNames.has(fold(n)) || realFull.has(fold(n)) || realInit.has(fold(n)) || !alterIsDifferent(real, n);
        for (let k = 2; clash(nm.name) && k < 24; k++) nm = alterName(k < 9 ? real : `${real}${'eahoi'[k % 5]}`, `${seed}:${k}`, nat);   // two men, one altered name; or it is another real player's (then with one letter more)
        audit.checked++;
        if (!alterIsDifferent(real, nm.name) || realFull.has(fold(nm.name)) || realInit.has(fold(nm.name))) audit.failures.push({ club: c.id, real, shipped: nm.name });
        const bo = birthOverrideFor(births, r.qid, c.id, nm.name);
        if (bo?.drop) { (audit.drops ||= []).push({ key: r.qid ?? `${c.id}:${nm.name}`, shipped: nm.name, club: c.id }); return null; }   // U21: a duplicate record
        if (bo) audit.births.push({ key: r.qid && births[r.qid] ? r.qid : `${c.id}:${nm.name}`, shipped: nm.name, club: c.id, from: r.birthDate ?? null, to: bo.birth });
        const birthDate = bo ? bo.birth : r.birthDate;
        const hb = rng32(fnv1a(`birth:${seed}`));
        // U61: no source has his birth: a seeded age (a reserve 17..19, a first-team player 21..30), a seeded day
        const birthY = yearOf(birthDate) ?? year - (res ? 17 + Math.floor(hb() * 3) : 21 + Math.floor(hb() * 10));
        const age = year - birthY;
        const pos = r.pos ?? null;
        const hr = rng32(fnv1a(`fill:${seed}`));
        const finalPos = pos ?? ['DF', 'MF', 'FW', 'MF'][Math.floor(hr() * 4)];
        const caps = r.national?.caps ?? 0;
        const reg = regularity({ seasonApps: r.apps, leagueGames: info.games, spellApps: r.spell?.caps, spellFrom: r.spell?.years?.from, spellTo: r.spell?.years?.to });
        const O = overallReal({ age, caps, reg, clubLevel, lf });
        const gpg = r.apps ? (r.goals ?? 0) / r.apps : r.spell?.caps ? (r.spell.goals ?? 0) / r.spell.caps : null;
        const heightCm = bo?.heightCm ?? r.heightCm ?? genHeight(finalPos, hr);
        const opts = { goalsPerGame: gpg, heightCm, age };
        const p = {
          name: nm.name, short: nm.short, shortAscii: nm.shortAscii, nat,
          birth: birthDate && /^\d{4}-\d\d-\d\d$/.test(birthDate) ? birthDate : `${birthY}-${pad(1 + Math.floor(hb() * 12), 2)}-${pad(1 + Math.floor(hb() * 28), 2)}`,
          pos: finalPos, foot: r.foot ?? genFoot(hr), heightCm,
          attrs: attrsFrom(O, finalPos, seed, opts), potential: potentialOf(O, age, caps),
          look: lookOf(nat, seed, heightCm),
          src: {
            member: r.sure ? r.member : `${r.member}-edge`,
            birth: bo ? 'override' : r.birthDate ? (r.src?.birthDate ?? 'article') : 'gen',
            pos: pos ? (r.src?.pos ?? 'article') : 'gen',
            height: bo?.heightCm ? 'override' : r.heightCm ? (r.src?.height ?? 'article') : 'gen',
            apps: r.apps != null ? 'season' : r.spell?.caps != null ? 'spell' : 'none',
            nat: natCode(r.nat) ? (r.src?.nat ?? 'season') : natCode(r.national?.team) ? 'article' : 'league',
            foot: r.foot ? 'wikidata' : 'gen',
          },
          synthetic: false,
          ...(r.apps != null ? { apps: r.apps } : {}), ...(res ? { res: 1 } : {}),
          _o: O, _qid: r.qid ?? null,
        };
        const ov = r.qid ? overrides[r.qid] : null;
        if (ov) { applyOverride(p, ov, seed, opts); audit.overrides.push({ qid: r.qid, shipped: p.name, note: ov.note ?? null, club: c.id }); }
        p.potential = potentialShown(p.attrs, finalPos, Math.max(potentialOf(O, age, caps) - O, ov?.potential != null ? ov.potential + 0.8 - ovrOfAttrs(p.attrs, finalPos) : 0));   // U65
        usedNames.add(fold(nm.name));
        return p;
      };
      const players = sel.first.map((r) => toPlayer(r, false)).filter(Boolean);
      const reserves = sel.reserves.map((r) => toPlayer(r, true)).filter(Boolean);
      // fill with generated players
      const realO = players.map((p) => p._o).sort((a, b) => a - b);
      const reserveLevel = realO.length ? realO[Math.floor(realO.length * 0.25)] - 0.3 : 3.5 + clubLevel * 1.5;
      // lines short of the target only while there is room: under 22 the M1 target, from 22 on the minimums
      const plan = fillPlan(players, players.length >= TARGET.total ? { GK: RULES.minGK, DF: RULES.minDF, MF: RULES.minMF, FW: RULES.minFW, total: 0 } : TARGET).slice(0, Math.max(0, RULES.max - players.length));
      plan.forEach((pos, k) => {
        const g = genPlayer({ seedKey: `${c.id}:gen:${k}`, pos, nat: meta.country, level: reserveLevel, year, avoid: realSur, taken: usedNames });
        if (realFull.has(fold(g.name)) || realInit.has(fold(g.name))) audit.failures.push({ club: c.id, real: '(generated)', shipped: g.name });
        players.push({ ...g, _o: reserveLevel });
      });
      const after = validateSquad(players);
      // order: GK, DF, MF, FW, by level
      players.sort(byLevel); reserves.sort(byLevel);
      const nReal = players.filter((p) => !p.synthetic).length;
      report.push({
        league: lg, club: c.id, name: c.m.name, finalPos: c.finalPos, real: nReal, generated: players.length - nReal,
        before: { counts: before.counts, issues: before.issues }, after: { counts: after.counts, ok: after.ok, issues: after.issues },
        sources: players.reduce((acc, p) => { acc[p.src.member] = (acc[p.src.member] ?? 0) + 1; return acc; }, {}),
        reserves: reserves.length, left: sel.out.length, counted: sel.counted, records: c.records.length,
        edgeUsed: players.filter((p) => /-edge$/.test(p.src.member)).length,
      });
      const realAvg = players.filter((p) => !p.synthetic).map((p) => p._o);
      const strength = realAvg.length ? realAvg.reduce((a, b) => a + b, 0) / realAvg.length : 4;
      outClubs.push({
        id: c.id, league: lg, name: c.m.name, short: c.m.short, nameSource: c.m.nameSource, country: meta.country,
        kits: { home: kitOut(c.m.home), away: kitOut({ ...c.m.away, pattern: 'plain', shirt2: c.m.away.shorts === c.m.away.shirt ? '#FFFFFF' : c.m.away.shorts }) },
        reputation: meta.tier === 2 ? Math.max(1, Math.min(4, Math.round(strength - 2 + 1.2 * clubLevel)))
          : Math.max(1, Math.min(10, Math.round(2 + 7 * clubLevel * lf + (strength - 5) * 0.6))),
        finalPos: c.finalPos, synthetic: false,
      });
      for (const p of [...players, ...reserves]) {
        const { _o, _qid, ...ship } = p;
        outPlayers.push(shipPlayer(nextId(), c.id, ship));
      }
    }
    outLeagues.push({ id: lg, country: meta.country, tier: meta.tier, name: meta.name, clubs: clubIds, promote: meta.promote ?? 0, relegate: meta.relegate, winPoints: meta.winPoints, foreignLimit: meta.foreignLimit, synthetic: false });
  };

  for (const L of leagues.filter((x) => x.meta.tier === 1)) {
    const { meta } = L;
    realLeague(L);
    const R2 = leagues.find((x) => x.lg === meta.d2);
    if (R2) { realLeague(R2); continue; }
    // generated second division
    const d2 = d2cfg[meta.d2];
    const used = new Set(outClubs.map((c) => fold(c.name)));
    const d2clubs = genSecondDivision({ country: meta.country, leagueId: meta.d2, cities: d2.cities.filter((x) => !used.has(fold(x))), count: d2.count, year, avoid: realSur });
    for (const dc of d2clubs) {
      const { players, level, ...club } = dc;
      outClubs.push({ ...club, finalPos: null });
      players.sort(byLevel);
      for (const p of players) {
        if (realFull.has(fold(p.name)) || realInit.has(fold(p.name))) audit.failures.push({ club: dc.id, real: '(generated)', shipped: p.name });
        outPlayers.push(shipPlayer(nextId(), dc.id, p));
      }
      report.push({ league: meta.d2, club: dc.id, name: dc.name, real: 0, generated: players.length, after: { counts: validateSquad(players).counts, ok: validateSquad(players).ok } });
    }
    outLeagues.push({ id: meta.d2, country: meta.country, tier: 2, name: meta.d2name, clubs: d2clubs.map((c) => c.id), promote: meta.relegate, relegate: 0, winPoints: meta.winPoints, foreignLimit: meta.foreignLimit, synthetic: true });
  }
  audit.ages = validateAges(outPlayers, year);
  audit.people = validatePeople(outPlayers);
  return {
    leagues: { year, rev: REV, season: `${year}–${String((year + 1) % 100).padStart(2, '0')}`, generated: 'tools/data/manager/build.mjs', leagues: outLeagues },
    clubs: { year, clubs: outClubs },
    players: { year, attrs: ATTRS, players: outPlayers },
    report, audit,
  };
}

/** Shipped player record: attrs as an array in ATTRS order, src "gen" for generated players, shortAscii only when it differs. */
export function shipPlayer(id, clubId, p) {
  const { synthetic, attrs, shortAscii, src, ...rest } = p;
  const out = { id, club: clubId, ...rest };
  if (shortAscii !== p.short) out.shortAscii = shortAscii;
  out.attrs = ATTRS.map((k) => attrs[k]);
  out.src = src.member === 'gen' ? 'gen' : src;
  out.contract = contractOf(p, clubId);
  out.value = valueOf(p);
  // stable key order
  const order = ['id', 'club', 'name', 'short', 'shortAscii', 'nat', 'birth', 'pos', 'foot', 'heightCm', 'attrs', 'potential', 'look', 'contract', 'value', 'apps', 'res', 'src'];
  return Object.fromEntries(order.filter((k) => out[k] !== undefined).map((k) => [k, out[k]]));
}

/** Contract of a shipped player (named attrs); exported for birth-patch.mjs. */
export function contractOf(p, clubId) {
  const r = rng32(fnv1a(`contract:${clubId}:${p.name}:${p.birth}`));
  const lvl = attrMean(p.attrs, p.pos);
  return { until: 1991 + Math.floor(r() * 4), wage: Math.round(lvl * lvl * 40 + r() * 100) * 10 };
}
/** Value of a shipped player (named attrs, data year 1990); exported for birth-patch.mjs. */
export function valueOf(p) {
  const lvl = attrMean(p.attrs, p.pos);
  const age = 1990 - parseInt(p.birth.slice(0, 4), 10);
  const ageK = age < 24 ? 1.2 : age < 29 ? 1 : age < 32 ? 0.7 : 0.4;
  return Math.round((lvl ** 3.2) * 900 * ageK / 1000) * 1000;
}

/** Shipped JSON text: one club / player per line (diff-friendly, compact). */
export function shippedText(obj, key) {
  const { [key]: arr, ...head } = obj;
  const h = JSON.stringify(head).slice(0, -1);
  return `${h}${Object.keys(head).length ? ',' : ''}"${key}":[\n${arr.map((x) => JSON.stringify(x)).join(',\n')}\n]}\n`;
}

/** Leak check on shipped text: Wikidata ids and real full names (folded, ≥ 2 words) must not appear. */
export function leakCheck(texts, realFullNames) {
  const leaks = [];
  for (const [f, t] of Object.entries(texts)) {
    if (/\bQ\d{3,}\b/.test(t)) leaks.push(`${f}: Wikidata id`);
    if (/wikipedia|\.F\.C\.|_\(footballer\)/i.test(t)) leaks.push(`${f}: article title or URL`);
  }
  return leaks.concat(realFullNames);
}

async function main() {
  const { year, check } = args();
  const out = build({ year });
  const dir = path.join(ROOT, 'data/manager', String(year));
  const files = {
    'leagues.json': JSON.stringify(out.leagues, null, 1) + '\n',
    'clubs.json': shippedText(out.clubs, 'clubs'),
    'players.json': shippedText(out.players, 'players'),
  };
  // leak scan: QIDs / titles, and any shipped player name equal to a real full name (already in audit.failures)
  const leaks = leakCheck(files, []);
  if (check) {
    let same = true;
    for (const [f, t] of Object.entries(files)) {
      const p = path.join(dir, f);
      if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== t) { console.log(`${f} differs`); same = false; }
    }
    console.log(same ? 'manager data up to date' : 'manager data differs');
    if (out.audit.ages.length) console.log(`ages outside ${AGE_RANGE.min}..${AGE_RANGE.max}: ${out.audit.ages.map((a) => `${a.id} ${a.birth}`).join(', ')}`);
    process.exit(same && !leaks.length && !out.audit.failures.length && !out.audit.ages.length && !out.audit.people.length ? 0 : 1);
  }
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), t);
  const bdir = path.join(CACHE, 'build');
  fs.mkdirSync(bdir, { recursive: true });
  fs.writeFileSync(path.join(bdir, `${year}-report.json`), JSON.stringify(out.report, null, 1));
  fs.writeFileSync(path.join(bdir, `${year}-audit.json`), JSON.stringify(out.audit, null, 1));
  for (const [f, t] of Object.entries(files)) console.log(`wrote data/manager/${year}/${f} (${(Buffer.byteLength(t) / 1024).toFixed(0)} kB)`);
  // summary per league
  for (const L of out.leagues.leagues) {
    const rs = out.report.filter((r) => r.league === L.id);
    const real = rs.reduce((a, r) => a + r.real, 0), gen = rs.reduce((a, r) => a + r.generated, 0);
    const failBefore = rs.filter((r) => r.before && r.before.issues.length).length;
    const failAfter = rs.filter((r) => !r.after.ok).length;
    console.log(`${L.id}: ${rs.length} clubs, ${((real + gen) / rs.length).toFixed(1)} players/club, real ${real} (${(100 * real / (real + gen)).toFixed(0)} %), generated ${gen}; clubs failing validation before fill ${failBefore}, after ${failAfter}`);
  }
  const used = new Set(out.audit.overrides.map((o) => o.qid));
  const unused = Object.keys(readJson(path.join(HERE, 'rating-overrides.json'))).filter((k) => k !== '_doc' && !used.has(k));
  const badNote = out.audit.overrides.filter((o) => o.note && !o.note.startsWith(o.shipped));
  console.log(`rating overrides: ${used.size} applied, ${unused.length} unused${unused.length ? ` (${unused.join(' ')})` : ''}, ${badNote.length} notes out of date`);
  const bUsed = new Set(out.audit.births.map((b) => b.key));
  const bUnused = Object.keys(readJson(path.join(HERE, 'birth-overrides.json'))).filter((k) => k !== '_doc' && !bUsed.has(k));
  console.log(`birth overrides: ${bUsed.size} applied, ${bUnused.length} unused${bUnused.length ? ` (${bUnused.join(' ')})` : ''}`);
  console.log(`ages in ${year}: ${out.audit.ages.length ? out.audit.ages.map((a) => `${a.id} ${a.birth} (${a.age})`).join(', ') : `all in ${AGE_RANGE.min}..${AGE_RANGE.max}`}`);
  console.log(`name audit: ${out.audit.checked} real names checked, ${out.audit.failures.length} failures; leaks: ${leaks.length ? leaks.join('; ') : 'none'}`);
  console.log(`squads: ${out.audit.people.length ? out.audit.people.join('; ') : `no club over ${SELECT.max}, nobody twice, no block of equal births`}`);
  if (out.audit.failures.length || leaks.length || out.audit.ages.length || out.audit.people.length) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
