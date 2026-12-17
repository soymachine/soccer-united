#!/usr/bin/env node
// report.mjs — coverage tables (Spanish, Markdown) from probe outputs in data/manager-cache/probe/.
//   node tools/data/manager/report.mjs eng1-1990 fra1-1990 [...]   → Markdown on stdout
// Only counts and club names (city-level) are printed; no player names leave the cache.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const DIR = path.join(ROOT, 'data/manager-cache/probe');
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const fullDate = (d) => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d);

export function clubStats(c) {
  const sure = c.squad.filter((p) => p.sure);
  const n = sure.length;
  const count = (f) => sure.filter(f).length;
  return {
    name: c.name, seasonPage: !!c.seasonPage, n, edge: c.squad.length - n,
    birth: pct(count((p) => fullDate(p.birthDate)), n),
    pos: pct(count((p) => p.pos), n),
    apps: pct(count((p) => p.apps != null), n),
    spellApps: pct(count((p) => p.apps != null || p.spell?.caps != null), n),
    height: pct(count((p) => p.heightCm), n),
    foot: pct(count((p) => p.foot), n),
    nat: pct(count((p) => p.nat), n),
    gk: count((p) => p.pos === 'GK'),
    mSeason: count((p) => p.member === 'season'), mArticle: count((p) => p.member === 'article'), mWikidata: count((p) => p.member === 'wikidata'),
    bArticle: count((p) => p.src.birthDate === 'article'), bWikidata: count((p) => p.src.birthDate === 'wikidata'), bNone: count((p) => !p.birthDate),
    noArticle: count((p) => !p.article),
  };
}

export function leagueStats(probe) {
  const clubs = probe.clubs.map(clubStats);
  const all = probe.clubs.flatMap((c) => c.squad.filter((p) => p.sure));
  const n = all.length;
  const k = (f) => all.filter(f).length;
  return {
    clubs, n, perClub: clubs.length ? n / clubs.length : 0,
    seasonPages: clubs.filter((c) => c.seasonPage).length,
    birth: pct(k((p) => fullDate(p.birthDate)), n), pos: pct(k((p) => p.pos), n), apps: pct(k((p) => p.apps != null), n),
    spellApps: pct(k((p) => p.apps != null || p.spell?.caps != null), n),
    height: pct(k((p) => p.heightCm), n), foot: pct(k((p) => p.foot), n), nat: pct(k((p) => p.nat), n),
    mSeason: pct(k((p) => p.member === 'season'), n), mArticle: pct(k((p) => p.member === 'article'), n), mWikidata: pct(k((p) => p.member === 'wikidata'), n),
    clubsUnder18: clubs.filter((c) => c.n < 18).length,
    clubsUnder2GK: clubs.filter((c) => c.gk < 2).length,
    stats: probe.stats,
  };
}

function table(probe) {
  const L = leagueStats(probe);
  const lines = [];
  lines.push(`| Club | Pág. temp. | Jugadores | Dudosos | F. nac. % | Pos. % | Partidos temp. % | Partidos o etapa % | Altura % | Pie % | Porteros | Origen (temp./artículo/wikidata) | F. nac. de (art./wd/falta) |`);
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const c of L.clubs) {
    lines.push(`| ${c.name} | ${c.seasonPage ? 'sí' : 'no'} | ${c.n} | ${c.edge} | ${c.birth} | ${c.pos} | ${c.apps} | ${c.spellApps} | ${c.height} | ${c.foot} | ${c.gk} | ${c.mSeason}/${c.mArticle}/${c.mWikidata} | ${c.bArticle}/${c.bWikidata}/${c.bNone} |`);
  }
  const s = L.stats;
  lines.push('');
  lines.push(`**Total:** ${L.n} jugadores (${L.perClub.toFixed(1)} por club). Páginas de temporada: ${L.seasonPages}/${L.clubs.length}. ` +
    `Fecha de nacimiento completa ${L.birth} %, posición ${L.pos} %, partidos de la temporada ${L.apps} % (con partidos de la etapa en el club ${L.spellApps} %), ` +
    `altura ${L.height} %, pie ${L.foot} %, nacionalidad ${L.nat} %. Fuente de la plantilla: temporada ${L.mSeason} %, artículo ${L.mArticle} %, solo Wikidata ${L.mWikidata} %. ` +
    `Clubes con menos de 18 jugadores: ${L.clubsUnder18}; con menos de 2 porteros: ${L.clubsUnder2GK}.`);
  lines.push('');
  const runs = s.runs ?? [{ network: s.network, http429: s.http429, ms: s.ms }];
  const sum = (k) => runs.reduce((a, r) => a + (r[k] ?? 0), 0);
  lines.push(`**Peticiones:** ${sum('network')} a la red en ${runs.length} ejecuciones (la primera hace casi todo el trabajo; las demás leen la caché), ` +
    `${sum('http429')} respuestas 429; ${Math.round(sum('ms') / 1000)} s en total. Primera ejecución: ${runs[0].network} peticiones en ${Math.round(runs[0].ms / 1000)} s.`);
  return { md: lines.join('\n'), L };
}

const load = (name) => JSON.parse(fs.readFileSync(path.join(DIR, `${name}.json`), 'utf8'));

/** One summary row per probe; with `only` (club names), restrict to those clubs. */
export function summaryRow(probe, only) {
  const p = only ? { ...probe, clubs: probe.clubs.filter((c) => only.includes(c.name)) } : probe;
  const L = leagueStats(p);
  return `| ${probe.season} | ${probe.league} | ${L.clubs.length} | ${L.seasonPages}/${L.clubs.length} | ${L.perClub.toFixed(1)} | ${L.birth} | ${L.pos} | ${L.apps} | ${L.spellApps} | ${L.height} | ${L.nat} | ${L.mSeason}/${L.mArticle}/${L.mWikidata} | ${L.clubsUnder18} | ${L.clubsUnder2GK} |`;
}

function compare(a, b) {
  const A = load(a), B = load(b);
  const common = A.clubs.map((c) => c.name).filter((n) => B.clubs.some((c) => c.name === n));
  console.log(`Clubes comunes (${common.length}): ${common.join(', ')}\n`);
  console.log('| Temporada | Liga | Clubes | Pág. temp. | Jugadores/club | F. nac. % | Pos. % | Partidos temp. % | Partidos o etapa % | Altura % | Nacionalidad % | Origen % (temp./art./wd) | Clubes < 18 | Clubes < 2 GK |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  console.log(summaryRow(A, common));
  console.log(summaryRow(B, common));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  if (process.argv[2] === '--compare') { compare(process.argv[3], process.argv[4]); process.exit(0); }
  for (const name of process.argv.slice(2)) {
    const probe = load(name);
    console.log(`### ${probe.leaguePage}${probe.sample ? ` (muestra de ${probe.sample} clubes)` : ''}\n`);
    console.log(table(probe).md);
    console.log('');
  }
}
