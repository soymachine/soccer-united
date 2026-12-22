#!/usr/bin/env node
// native.mjs — U17/M1 native-language Wikipedia pass (tools only; real names stay in the git-ignored cache).
//
//   node tools/data/manager/native.mjs --league fra1 --year 1990 [--offline]
//
// Needs the English probe first (probe.mjs → data/manager-cache/probe/<league>-<year>.json).
// For each club:
//   1. Wikidata: players with "member of sports team" (P54) at the club with start/end qualifiers overlapping the
//      season, with their en / native sitelinks, native label, birth (P569), position (P413), country for sport
//      (P1532, else citizenship P27); plus the club's own native sitelink and label (aliases for career matching).
//   2. Players without an English article (the English probe could not see them):
//      • with a native article → read it with the language's own parser (parse-native.mjs); kept when its career
//        table puts the player at the club in that season ("article"), or, when the article has no usable career
//        table, when the P54 dates cover the whole season ("wikidata").
//      • with no article at all → kept only when the P54 dates cover the whole season ("wikidata"), facts from Wikidata.
// Output (real names — git-ignored): data/manager-cache/native/<league>-<year>.json  { clubs: [{ title, add: [records] }] }
// Records use the probe's squad record shape (member 'native' | 'wikidata').
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Fetcher } from './fetch.mjs';
import { parseNativePlayer, parseItSeason, NATIVE_LANG } from './parse-native.mjs';
import { atClubInSeason, clubKey, parsePlayer } from './parse-player.mjs';
import { factsQuery, parseFacts } from './wikidata.mjs';
import { normPos } from './parse-club.mjs';
import { normTitle, fold } from './wikitext.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CACHE = path.join(ROOT, 'data/manager-cache');
const lit = (t) => `"${String(t).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"@en`;

export function nativeSquadQuery(clubTitle, year, lang) {
  return `SELECT ?player (SAMPLE(?enT) AS ?en) (SAMPLE(?nt) AS ?nat) (SAMPLE(?lbl) AS ?label) (SAMPLE(?lblEn) AS ?labelEn)
  (MIN(?sure) AS ?minSure) (MIN(?sy) AS ?from) (MAX(?ey) AS ?to) (SAMPLE(?dob) AS ?birth) (SAMPLE(?posL) AS ?pos)
  (SAMPLE(?cL) AS ?country) (SAMPLE(?zL) AS ?citizen) (SAMPLE(?clubNat) AS ?clubNative) (SAMPLE(?clubLbl) AS ?clubLabel) WHERE {
  ?ca schema:name ${lit(clubTitle)} ; schema:isPartOf <https://en.wikipedia.org/> ; schema:about ?club .
  ?player p:P54 ?st . ?st ps:P54 ?club ; pq:P580 ?s ; pq:P582 ?e .
  BIND(YEAR(?s) AS ?sy) BIND(YEAR(?e) AS ?ey)
  FILTER(?sy <= ${year + 1} && ?ey >= ${year})
  BIND(IF(?sy <= ${year} && ?ey >= ${year + 1}, 0, 1) AS ?sure)
  OPTIONAL { ?ea schema:about ?player ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?enT }
  OPTIONAL { ?na schema:about ?player ; schema:isPartOf <https://${lang}.wikipedia.org/> ; schema:name ?nt }
  OPTIONAL { ?player rdfs:label ?lbl FILTER(lang(?lbl) = "${lang}") }
  OPTIONAL { ?player rdfs:label ?lblEn FILTER(lang(?lblEn) = "en") }
  OPTIONAL { ?player wdt:P569 ?dob }
  OPTIONAL { ?player wdt:P413 ?p . ?p rdfs:label ?posL FILTER(lang(?posL) = "en") }
  OPTIONAL { ?player wdt:P1532 ?c . ?c rdfs:label ?cL FILTER(lang(?cL) = "en") }
  OPTIONAL { ?player wdt:P27 ?z . ?z rdfs:label ?zL FILTER(lang(?zL) = "en") }
  OPTIONAL { ?cna schema:about ?club ; schema:isPartOf <https://${lang}.wikipedia.org/> ; schema:name ?clubNat }
  OPTIONAL { ?club rdfs:label ?clubLbl FILTER(lang(?clubLbl) = "${lang}") }
} GROUP BY ?player`;
}

/**
 * Players with a P54 statement at the club that lacks start or end qualifiers (so the dated query cannot place them),
 * born so that they were 16–36 in the season. Their articles' career tables decide.
 */
export function undatedSquadQuery(clubTitle, year, lang) {
  return `SELECT ?player (SAMPLE(?enT) AS ?en) (SAMPLE(?nt) AS ?nat) (SAMPLE(?lbl) AS ?label) (SAMPLE(?lblEn) AS ?labelEn)
  (SAMPLE(?dob) AS ?birth) (SAMPLE(?posL) AS ?pos) (SAMPLE(?cL) AS ?country) (SAMPLE(?zL) AS ?citizen) WHERE {
  ?ca schema:name ${lit(clubTitle)} ; schema:isPartOf <https://en.wikipedia.org/> ; schema:about ?club .
  ?player p:P54 ?st . ?st ps:P54 ?club .
  FILTER NOT EXISTS { ?st pq:P580 ?s0 . ?st pq:P582 ?e0 . }
  ?player wdt:P569 ?dob . FILTER(YEAR(?dob) >= ${year - 36} && YEAR(?dob) <= ${year - 16})
  OPTIONAL { ?ea schema:about ?player ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?enT }
  OPTIONAL { ?na schema:about ?player ; schema:isPartOf <https://${lang}.wikipedia.org/> ; schema:name ?nt }
  OPTIONAL { ?player rdfs:label ?lbl FILTER(lang(?lbl) = "${lang}") }
  OPTIONAL { ?player rdfs:label ?lblEn FILTER(lang(?lblEn) = "en") }
  OPTIONAL { ?player wdt:P413 ?p . ?p rdfs:label ?posL FILTER(lang(?posL) = "en") }
  OPTIONAL { ?player wdt:P1532 ?c . ?c rdfs:label ?cL FILTER(lang(?cL) = "en") }
  OPTIONAL { ?player wdt:P27 ?z . ?z rdfs:label ?zL FILTER(lang(?zL) = "en") }
} GROUP BY ?player`;
}

/** SPARQL JSON → [{ qid, en, native, label, sure, from, to, birth, pos, country, clubNative, clubLabel }] */
export function parseNativeSquad(json) {
  return (json?.results?.bindings ?? []).map((b) => ({
    qid: b.player?.value?.split('/').pop() ?? null,
    en: b.en?.value ?? null, native: b.nat?.value ?? null,
    label: b.label?.value ?? b.labelEn?.value ?? null,
    sure: b.minSure?.value === '0',
    from: b.from ? +b.from.value : null, to: b.to ? +b.to.value : null,
    birth: b.birth?.value?.slice(0, 10) ?? null,
    pos: normPos(b.pos?.value ?? '') ?? null,
    country: b.country?.value ?? b.citizen?.value ?? null,
    clubNative: b.clubNative?.value ?? null, clubLabel: b.clubLabel?.value ?? null,
  }));
}

/** Token-subset club match on top of clubKey: 'Milan' ⊂ 'Associazione Calcio Milan'. */
const EXTRA_NOISE = /\b(associazione|societa|sportiva|unione|calcio|ac|ss|us|sv|vfl|vfb|tsv|fsv|bsc|ev|e v|1|cf|cd|ud|sd|rcd|club|futbol|real|olympique|stade|en avant|girondins|fussball|fussballclub|spielvereinigung|sportverein|turn|und|sport|verein|von|des|du|la|le|di|de|del|1899|1900|1904|1909|1846|1860|04|05)\b/g;
export function looseKey(s) { return clubKey(s).replace(EXTRA_NOISE, ' ').replace(/\s+/g, ' ').trim(); }
export function clubMatches(rowClub, aliases) {
  const a = looseKey(rowClub);
  if (!a) return false;
  const at = new Set(a.split(' '));
  return aliases.some((al) => {
    const b = looseKey(al);
    if (!b) return false;
    if (a === b) return true;
    const bt = new Set(b.split(' '));
    const [small, big] = at.size <= bt.size ? [at, bt] : [bt, at];
    return [...small].every((t) => big.has(t)) && [...small].some((t) => t.length >= 4);
  });
}

/** Reserve / youth / B teams in career rows ('"B"', 'Castilla', 'Atlético' suffix of a B team, 'Amateure', 'Primavera'…). */
export const RESERVE = /["'“”]\s*[BC]\s*["'“”]|\s[BC]$|\bII\b|castilla|promesas|mestalla|aficionad|amateur|reserv|primavera|jugend|junior|espoir|\bu-?\d\d\b|(?<!^club )(?<!^)\batl[eé]tic[o]?$|bilbao athletic|\bb-team|\bb team/i;

/** atClubInSeason with the looser native matching (reserve-team rows never match the first team). */
export function atClubNative(career, year, aliases) {
  const exact = atClubInSeason(career, year, aliases);
  if (exact) return exact;
  let best = null;
  for (const row of career) {
    if (RESERVE.test(row.club ?? '') || RESERVE.test(row.clubText ?? '')) continue;
    if (!row.years || !(clubMatches(row.club, aliases) || clubMatches(row.clubText, aliases))) continue;
    const from = row.years.from, to = row.years.open ? 9999 : row.years.to;
    if (from > year + 1 || to < year) continue;
    const sure = from <= year && to >= year + 1;
    if (!best || (sure && !best.sure)) best = { sure, row };
  }
  return best;
}

/**
 * Phase C (Italy): it.wikipedia has a season page for every Serie A club ("<club> 1990-1991", linked from the league
 * page "Serie A 1990-1991" as "dettagli"). Its "Rosa" + "Statistiche dei giocatori" give the full squad and league apps.
 * Known players (matched by Wikidata id via the it sitelink, else by folded name) get their season apps; the others are
 * added as season members (facts from Wikidata).
 */
async function itSeasonPages(F, probe, out, year, serie = "A") {
  const label = `${year}-${year + 1}`;
  const lp = await F.wikitext(`Serie ${serie} ${label}`, 0, 'it');
  if (!lp) return;
  const links = [...lp.text.matchAll(/\[\[([^\]|]+ \d{4}-\d{4})\|dettagli\]\]/g)].map((m) => m[1]).filter((t) => t.endsWith(label));
  for (const oc of out.clubs) {
    const pc = probe.clubs.find((c) => c.title === oc.title);
    const want = oc.aliases.slice(3);
    let st = links.find((l) => want.some((a) => fold(l) === fold(`${a} ${label}`)));
    if (!st) st = links.find((l) => clubMatches(l.replace(` ${label}`, ''), oc.aliases));
    oc.stats.itSeason = st ? 'yes' : 'no';
    if (!st) continue;
    const page = await F.wikitext(st, 0, 'it');
    if (!page) continue;
    const rows = parseItSeason(page.text).filter((r) => r.pos || (r.apps ?? 0) > 0);
    const titles = rows.map((r) => r.title).filter(Boolean);
    const facts = new Map();
    for (let i = 0; i < titles.length; i += 50) for (const [t, v] of parseFacts(await F.sparql(factsQuery(titles.slice(i, i + 50), 'it')))) facts.set(t, v);
    const byQid = new Map(), byName = new Map();
    for (const p of [...pc.squad, ...oc.add]) { if (p.qid) byQid.set(p.qid, p); byName.set(fold(p.name ?? ''), p); }
    let matched = 0, added = 0;
    for (const r of rows) {
      const f = r.title ? facts.get(normTitle(r.title)) : null;
      const known = (f?.qid && byQid.get(f.qid)) || byName.get(fold(r.name));
      if (known) {
        matched++;
        oc.patch = oc.patch ?? [];
        oc.patch.push({ qid: known.qid ?? null, title: known.title ?? null, name: known.name, apps: r.apps, goals: r.goals, pos: r.pos, sold: r.sold });
        continue;
      }
      added++;
      oc.add.push({ title: r.title ? `it:${normTitle(r.title)}` : null, name: r.name, nat: r.nat, pos: r.pos ?? (f ? normPos(f.positions[0] ?? '') : null),
        apps: r.apps, goals: r.goals, member: 'season', sure: !r.sold,
        src: { pos: r.pos ? 'season' : f?.positions?.length ? 'wikidata' : null, apps: r.apps != null ? 'season' : null, nat: r.nat ? 'season' : null,
          birthDate: f?.birthDate ? 'wikidata' : null, height: f?.heightCm ? 'wikidata' : null },
        article: !!f, birthDate: f?.birthDate ?? null, heightCm: f?.heightCm ?? null, foot: f?.foot ?? null, national: null, qid: f?.qid ?? null, lang: 'it', spell: null });
    }
    oc.stats.itSeasonRows = rows.length; oc.stats.itMatched = matched; oc.stats.itAdded = added;
    console.log(`  ${oc.name}: it season page ${rows.length} players (${matched} known, +${added})`);
  }
}

function args() {
  const a = process.argv.slice(2);
  const get = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
  return { league: get('league', 'fra1'), year: +get('year', '1990'), offline: a.includes('--offline'), gap: +get('gap', '1100') };
}

async function main() {
  const { league, year, offline, gap } = args();
  const lang = NATIVE_LANG[league];
  if (!lang) throw new Error(`no native language for ${league}`);
  const probe = JSON.parse(fs.readFileSync(path.join(CACHE, 'probe', `${league}-${year}.json`), 'utf8'));
  const F = new Fetcher({ cacheDir: CACHE, offline, log: console.log, minGapMs: Math.max(1100, gap) });
  const t0 = Date.now();
  const out = { league, year, lang, note: 'RAW NATIVE-WIKI DATA WITH REAL NAMES — research only, never ship.', clubs: [] };
  for (const c of probe.clubs) {
    const j = await F.sparql(nativeSquadQuery(c.articleTitle ?? c.title, year, lang));
    const rows = parseNativeSquad(j);
    const haveTitle = new Set(c.squad.map((p) => (p.title ?? '').toLowerCase()).filter(Boolean));
    const haveQid = new Set(c.squad.map((p) => p.qid).filter(Boolean));
    const aliases = [c.title, c.name, c.articleTitle, rows[0]?.clubNative, rows[0]?.clubLabel].filter(Boolean);
    const add = [];
    const st = { candidates: rows.length, enOnly: 0, nativeTried: 0, nativeKept: 0, wdKept: 0, skippedKnown: 0 };
    for (const r of rows) {
      if (r.qid && haveQid.has(r.qid)) { st.skippedKnown++; continue; }
      if (r.en) { if (haveTitle.has(normTitle(r.en).toLowerCase())) st.skippedKnown++; else st.enOnly++; continue; }
      const rec = { title: null, name: r.label, nat: r.country, pos: r.pos, apps: null, goals: null, member: null, sure: r.sure,
        src: { pos: r.pos ? 'wikidata' : null, apps: null, nat: r.country ? 'wikidata' : null, birthDate: r.birth ? 'wikidata' : null, height: null },
        article: false, birthDate: r.birth, heightCm: null, foot: null, national: null, qid: r.qid, spell: null, lang: null };
      if (r.native) {
        st.nativeTried++;
        const page = await F.wikitext(r.native, 0, lang);
        const pa = page ? parseNativePlayer(lang, page.text) : null;
        rec.title = `${lang}:${normTitle(page?.title ?? r.native)}`;
        rec.name = (r.label ?? r.native).replace(/\s*\(.*\)$/, '');
        rec.lang = lang;
        if (pa?.isFootballer) {
          rec.article = true;
          if (pa.birthDate) { rec.birthDate = pa.birthDate; rec.src.birthDate = 'native'; }
          if (pa.pos) { rec.pos = pa.pos; rec.src.pos = 'native'; }
          if (pa.heightCm) { rec.heightCm = pa.heightCm; rec.src.height = 'native'; }
          rec.national = pa.national?.caps ? pa.national : null;
          const spell = pa.career.length ? atClubNative(pa.career, year, aliases) : null;
          if (spell) {
            rec.member = 'native'; rec.sure = spell.sure;
            rec.spell = { years: spell.row.years, caps: spell.row.caps, goals: spell.row.goals, loan: spell.row.loan, sure: spell.sure };
          } else if (!pa.career.length && r.sure) rec.member = 'wikidata';
        } else if (r.sure) rec.member = 'wikidata';
        if (rec.member) st.nativeKept++;
      } else if (r.sure && r.label) { rec.member = 'wikidata'; rec.title = `wd:${r.qid}`; st.wdKept++; }
      if (rec.member) add.push(rec);
    }
    // phase B: undated P54 statements → article career tables decide (native article first, else English)
    const addedQ = new Set(add.map((x) => x.qid));
    const und = parseNativeSquad(await F.sparql(undatedSquadQuery(c.articleTitle ?? c.title, year, lang)));
    st.undated = und.length; st.undatedKept = 0;
    for (const r of und) {
      if (!r.qid || haveQid.has(r.qid) || addedQ.has(r.qid)) continue;
      if (r.en && haveTitle.has(normTitle(r.en).toLowerCase())) continue;
      let pa = null, title = null, plang = null;
      if (r.native) {
        const page = await F.wikitext(r.native, 0, lang);
        if (page) { pa = parseNativePlayer(lang, page.text); title = `${lang}:${normTitle(page.title)}`; plang = lang; }
      }
      if ((!pa || !pa.career.length) && r.en) {
        const page = await F.wikitext(r.en);
        if (page) { pa = parsePlayer(page.text); title = normTitle(page.title); plang = 'en'; }
      }
      if (!pa?.isFootballer || !pa.career.length) continue;
      const spell = atClubNative(pa.career, year, aliases);
      if (!spell) continue;
      add.push({ title, name: (r.labelEn && plang === 'en' ? r.labelEn : r.label ?? r.labelEn ?? title).replace(/\s*\(.*\)$/, ''), nat: r.country,
        pos: pa.pos ?? r.pos, apps: null, goals: null, member: plang === 'en' ? 'article' : 'native', sure: spell.sure,
        src: { pos: pa.pos ? (plang === 'en' ? 'article' : 'native') : r.pos ? 'wikidata' : null, apps: null, nat: r.country ? 'wikidata' : null,
          birthDate: pa.birthDate ? (plang === 'en' ? 'article' : 'native') : r.birth ? 'wikidata' : null, height: pa.heightCm ? (plang === 'en' ? 'article' : 'native') : null },
        article: true, birthDate: pa.birthDate ?? r.birth, heightCm: pa.heightCm ?? null, foot: null,
        national: pa.national?.caps ? pa.national : null, qid: r.qid, lang: plang,
        spell: { years: spell.row.years, caps: spell.row.caps, goals: spell.row.goals, loan: spell.row.loan, sure: spell.sure } });
      addedQ.add(r.qid); st.undatedKept++;
    }
    out.clubs.push({ title: c.title, name: c.name, aliases, add, stats: st });
    console.log(`  ${c.name}: P54 ${st.candidates}, known ${st.skippedKnown}, en-only ${st.enOnly}, native read ${st.nativeTried}, undated ${st.undated} (+${st.undatedKept}) → +${add.length} (${add.filter((x) => x.sure).length} sure)`);
  }
  if (lang === 'it') await itSeasonPages(F, probe, out, year, league === 'ita2' ? 'B' : 'A');
  out.stats = { ...F.stats, ms: Date.now() - t0 };
  const dir = path.join(CACHE, 'native');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${league}-${year}.json`), JSON.stringify(out, null, 1));
  console.log(`wrote native/${league}-${year}.json — ${F.stats.network} requests (${F.stats.http429} × 429), ${Math.round((Date.now() - t0) / 1000)} s`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(e); process.exit(1); });
}

export { fold };
