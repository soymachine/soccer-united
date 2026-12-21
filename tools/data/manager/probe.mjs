#!/usr/bin/env node
// probe.mjs — U16/M0 manager-mode data probe (tools only; nothing here ships with the game).
//
//   node tools/data/manager/probe.mjs --league eng1 --year 1990            # whole league
//   node tools/data/manager/probe.mjs --league fra1 --year 1992 --sample 6 # 6 clubs spread over the table
//   node tools/data/manager/probe.mjs ... --offline                        # cache only, no network
//
// Steps per league season:
//   1. league season page → clubs, table, top scorers
//   2. club season page "<1990–91> <club title> season" → squad (+ apps/goals, transfers)
//   3. Wikidata P54 (member of sports team, start/end overlapping the season) → candidate players
//   4. player articles (all squad + candidates) → birth date, position, height, career table;
//      candidates are kept when their career table puts them at the club in that season
//   5. Wikidata facts by sitelink (birth P569, height P2048, foot P552, position P413), batches of 50
// Output (real names — git-ignored): data/manager-cache/probe/<league>-<year>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Fetcher } from './fetch.mjs';
import { parseLeagueSeason } from './parse-league.mjs';
import { parseClubSeason, normPos } from './parse-club.mjs';
import { parsePlayer, atClubInSeason } from './parse-player.mjs';
import { factsQuery, parseFacts, squadQuery, parseSquad } from './wikidata.mjs';
import { normTitle } from './wikitext.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CACHE = path.join(ROOT, 'data/manager-cache');

export const LEAGUES = {
  eng1: { country: 'ENG', page: (s, y) => (y >= 1992 ? `${s} FA Premier League` : `${s} Football League First Division`) },
  fra1: { country: 'FRA', page: (s) => `${s} French Division 1` },
  esp1: { country: 'ESP', page: (s) => `${s} La Liga` },
  ita1: { country: 'ITA', page: (s) => `${s} Serie A` },
  ger1: { country: 'GER', page: (s) => `${s} Bundesliga` },
  // U61: second divisions
  eng2: { country: 'ENG', page: (s, y) => (y >= 1992 ? `${s} Football League First Division` : `${s} Football League Second Division`) },
  esp2: { country: 'ESP', page: (s) => `${s} Segunda División` },
  ita2: { country: 'ITA', page: (s) => `${s} Serie B` },
  ger2: { country: 'GER', page: (s) => `${s} 2. Bundesliga` },
};

export const seasonLabel = (y) => `${y}–${String((y + 1) % 100).padStart(2, '0')}`;

function args() {
  const a = process.argv.slice(2);
  const get = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
  return { league: get('league', 'eng1'), year: +get('year', '1990'), sample: +get('sample', '0'), offline: a.includes('--offline') };
}

const POS_WD = (labels) => normPos(labels.find((l) => normPos(l)) ?? '');

async function main() {
  const { league, year, sample, offline } = args();
  const L = LEAGUES[league];
  if (!L) throw new Error(`unknown league ${league}`);
  const season = seasonLabel(year);
  const log = (...m) => console.log(...m);
  const F = new Fetcher({ cacheDir: CACHE, offline, log });
  const t0 = Date.now();
  const phase = {};
  const mark = (name, s0) => { const s1 = F.snapshot(); phase[name] = { network: s1.network - s0.network, cacheHits: s1.cacheHits - s0.cacheHits, http429: s1.http429 - s0.http429, ms: s1.at - s0.at }; };

  // 1. league page
  let s0 = F.snapshot();
  const lp = await F.wikitext(L.page(season, year));
  if (!lp) throw new Error(`league page missing: ${L.page(season, year)}`);
  const lg = parseLeagueSeason(lp.text);
  mark('league', s0);
  log(`${lp.title}: ${lg.clubs.length} clubs, ${lg.topScorers.length} top scorers`);
  let clubs = lg.clubs;
  if (sample > 0 && sample < clubs.length) {
    const n = clubs.length, pick = new Set();
    for (let i = 0; i < sample; i++) pick.add(Math.round((i * (n - 1)) / (sample - 1)));
    clubs = clubs.filter((_, i) => pick.has(i));
  }

  // 2. club season pages
  s0 = F.snapshot();
  const clubOut = [];
  for (const c of clubs) {
    // the league page may link an old club title (e.g. 'A.F.C.' vs 'F.C.'): try the club article's current title too
    const art = await F.wikitext(c.title);
    c.articleTitle = art ? normTitle(art.title) : c.title;
    let page = await F.wikitext(`${season} ${c.title} season`);
    if (!page && c.articleTitle !== c.title) page = await F.wikitext(`${season} ${c.articleTitle} season`);
    const parsed = page ? parseClubSeason(page.text) : null;
    clubOut.push({ ...c, articleTitle: c.articleTitle, seasonPage: page ? page.title : null, layouts: parsed?.layouts ?? null, seasonSquad: parsed?.squad ?? [], transfers: parsed?.transfers ?? [] });
    log(`  ${c.name}: season page ${page ? 'yes' : 'NO'}${parsed ? `, squad ${parsed.squad.length} (tpl ${parsed.layouts.template} list ${parsed.layouts.list} table ${parsed.layouts.table}), transfers ${parsed.transfers.length}` : ''}`);
  }
  mark('seasonPages', s0);

  // 3. Wikidata P54 candidates (by the club article's current title: sitelinks do not follow redirects)
  s0 = F.snapshot();
  for (const c of clubOut) {
    const j = await F.sparql(squadQuery(c.articleTitle, year));
    c.wdCandidates = parseSquad(j, year);
    if (j?.error) c.wdError = j.error;
  }
  mark('wikidataP54', s0);
  log(`  P54 candidates: ${clubOut.map((c) => c.wdCandidates.length).join(' ')}`);

  // 4. player articles
  s0 = F.snapshot();
  const titles = new Set();
  for (const c of clubOut) {
    for (const p of c.seasonSquad) if (p.title) titles.add(p.title);
    for (const p of c.wdCandidates) titles.add(normTitle(p.title));
    for (const t of c.transfers) if (t.title && t.dir === 'in') titles.add(t.title);
  }
  for (const s of lg.topScorers) if (clubs.some((c) => c.title === s.club?.title)) titles.add(s.player.title);
  const articles = new Map(); // requested title → { finalTitle, parsed } | null
  let k = 0;
  for (const t of titles) {
    const page = await F.wikitext(t);
    articles.set(t, page ? { finalTitle: normTitle(page.title), parsed: parsePlayer(page.text) } : null);
    if (++k % 50 === 0) log(`  articles ${k}/${titles.size}`);
  }
  mark('playerArticles', s0);

  // 5. Wikidata facts
  s0 = F.snapshot();
  const finals = [...new Set([...articles.values()].filter(Boolean).map((a) => a.finalTitle))];
  const facts = new Map();
  for (let i = 0; i < finals.length; i += 50) {
    const j = await F.sparql(factsQuery(finals.slice(i, i + 50)));
    for (const [t, v] of parseFacts(j)) facts.set(t, v);
  }
  mark('wikidataFacts', s0);

  // compose squads
  for (const c of clubOut) {
    const aliases = [c.title, c.name, c.articleTitle];
    const members = new Map(); // finalTitle|#name → record
    const add = (rec) => {
      const key = rec.title ? rec.title.toLowerCase() : `#${rec.name.toLowerCase()}`;
      if (!members.has(key)) members.set(key, rec);
      return members.get(key);
    };
    const enrich = (rec, art) => {
      const wd = art ? facts.get(art.finalTitle) : null;
      const pa = art?.parsed;
      rec.article = !!(pa && pa.isFootballer);
      rec.birthDate = pa?.birthDate ?? wd?.birthDate ?? null;
      rec.src.birthDate = pa?.birthDate ? 'article' : wd?.birthDate ? 'wikidata' : null;
      if (!rec.pos) { rec.pos = pa?.pos ?? (wd ? POS_WD(wd.positions) : null); rec.src.pos = pa?.pos ? 'article' : rec.pos ? 'wikidata' : null; }
      rec.heightCm = pa?.heightCm ?? wd?.heightCm ?? null;
      rec.src.height = pa?.heightCm ? 'article' : wd?.heightCm ? 'wikidata' : null;
      rec.foot = wd?.foot ?? null;
      rec.national = pa?.national?.caps ? pa.national : null;
      if (!rec.nat && wd?.nat) { rec.nat = wd.nat; rec.src.nat = 'wikidata'; } else if (rec.nat && !rec.src.nat) rec.src.nat = 'season';
      rec.qid = wd?.qid ?? null;
      const spell = pa ? atClubInSeason(pa.career, year, aliases) : null;
      rec.spell = spell ? { years: spell.row.years, caps: spell.row.caps, goals: spell.row.goals, loan: spell.row.loan, sure: spell.sure } : null;
      return rec;
    };
    for (const p of c.seasonSquad) {
      const art = p.title ? articles.get(p.title) : null;
      const rec = add({ title: art?.finalTitle ?? p.title, name: p.name, nat: p.nat, pos: p.pos, apps: p.apps ?? null, goals: p.goals ?? null,
        member: 'season', sure: true, src: { pos: p.pos ? 'season' : null, apps: p.apps != null ? 'season' : null } });
      enrich(rec, art);
    }
    const cands = [
      ...c.wdCandidates.map((w) => ({ title: normTitle(w.title), wd: w })),
      ...c.transfers.filter((t) => t.title && t.dir === 'in').map((t) => ({ title: t.title })),
      ...lg.topScorers.filter((s) => s.club?.title === c.title).map((s) => ({ title: s.player.title })),
    ];
    for (const cand of cands) {
      const art = articles.get(cand.title);
      const key = (art?.finalTitle ?? cand.title).toLowerCase();
      if (members.has(key)) continue;
      const spell = art?.parsed ? atClubInSeason(art.parsed.career, year, aliases) : null;
      let member = null, sure = false;
      if (spell) { member = 'article'; sure = spell.sure; }
      else if (cand.wd && (!art || !art.parsed.isFootballer || !art.parsed.career.length)) { member = 'wikidata'; sure = cand.wd.sure; }
      if (!member) continue;
      const rec = add({ title: art?.finalTitle ?? cand.title, name: (art?.finalTitle ?? cand.title).replace(/\s*\(.*\)$/, ''), nat: null, pos: null,
        apps: null, goals: null, member, sure, src: { pos: null, apps: null } });
      enrich(rec, art);
    }
    c.squad = [...members.values()];
    delete c.seasonSquad;
  }

  const out = {
    league, year, season, leaguePage: lp.title, generatedAt: new Date().toISOString(),
    note: 'RAW PROBE DATA WITH REAL NAMES — research only, never ship (CLAUDE.md, D-CUP-1).',
    table: lg.table, topScorers: lg.topScorers, sample: sample || null,
    clubs: clubOut,
    stats: { ...F.stats, ms: Date.now() - t0, phases: phase, articleRequests: titles.size },
  };
  const dir = path.join(CACHE, 'probe');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `${league}-${year}${sample ? `-s${sample}` : ''}.json`);
  // keep the request/time cost of every run (a re-run is mostly cache hits; the first run is the real cost)
  let runs = [];
  try { runs = JSON.parse(fs.readFileSync(f, 'utf8')).stats.runs ?? []; } catch { /* first run */ }
  runs.push({ at: out.generatedAt, network: F.stats.network, http429: F.stats.http429, cacheHits: F.stats.cacheHits, ms: out.stats.ms });
  out.stats.runs = runs;
  fs.writeFileSync(f, JSON.stringify(out, null, 1));
  log(`wrote ${path.relative(ROOT, f)} — ${F.stats.network} requests (${F.stats.http429} × 429), ${F.stats.cacheHits} cache hits, ${Math.round((Date.now() - t0) / 1000)} s`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
