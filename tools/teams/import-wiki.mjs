#!/usr/bin/env node
// U6 (D-U6-game-7): import a real squad from Wikipedia into a user-local custom team.
//
//   node tools/teams/import-wiki.mjs <url | lang:Title | Title> [--squad <heading|index>] [--list]
//        [--year N] [--code XYZ] [--name "..."] [--formation 4-4-2] [--max 23] [--strength 0..1]
//        [--fixture <saved API reply or wikitext>] [--save-fixture <path>] [--csv] [--out <file>]
//        [--contact <url or e-mail for the User-Agent>]   (or env SU_WIKI_CONTACT)
//
// Output goes to git-ignored data/teams-custom/<CODE>.json (or --out); load it in the game's
// "Custom teams" screen or paste the JSON/CSV there. Imported teams are never committed:
// data/teams.json stays invented (CLAUDE.md). Transfermarkt is NOT fetched (its terms forbid
// scraping and the host is blocked here) — copy a squad table by hand and use the paste/CSV import.
//
// Network etiquette (Wikimedia API rules): descriptive User-Agent, one request at a time,
// responses cached in data/teams-custom/.cache/, 429/503 → honour Retry-After, exponential back-off.
// Node's fetch needs NODE_USE_ENV_PROXY=1 behind an HTTPS proxy (Node >= 22.21).

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseWikiRef, wikiApiUrl, wikitextOf, importFromWikitext, validateTeam, teamToCsv } from '../../src/game/teamimport/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
// Wikimedia User-Agent policy: name the tool AND a way to contact its operator. U6-fix: the contact
// comes from --contact or SU_WIKI_CONTACT (a URL or an e-mail of YOUR choosing; nothing personal is
// embedded by default); without it the UA points at the policy and the tool warns once.
export function userAgent(contact) {
  const c = String(contact ?? '').replace(/[\r\n()]/g, ' ').trim().slice(0, 120);
  return `SoccerUnitedTeamImport/0.6 (hobby browser game, local dev tool; one request at a time, cached; ${c ? `contact: ${c}` : 'no contact set: https://meta.wikimedia.org/wiki/User-Agent_policy'}) node-fetch`;
}
let UA = userAgent(process.env.SU_WIKI_CONTACT);
const CACHE = join(ROOT, 'data/teams-custom/.cache');

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; o[k] = v; } else o._.push(a);
  }
  return o;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchWikitext(ref, { cache = true, tries = 5, log = console.error } = {}) {
  const file = join(CACHE, `${ref.lang}-${ref.title.replace(/[^\p{L}\p{N}]+/gu, '_')}.json`);
  if (cache && existsSync(file)) { log(`cache: ${file}`); return readFileSync(file, 'utf8'); }
  const url = wikiApiUrl(ref);
  if (!/contact:/.test(UA)) log('note: no --contact / SU_WIKI_CONTACT set; Wikimedia may throttle requests without contact info in the User-Agent');
  let wait = 2000;
  for (let k = 0; k < tries; k++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA, Accept: 'application/json' } });
    if (res.status === 429 || res.status === 503) {
      const ra = Number(res.headers.get('retry-after'));
      const ms = Number.isFinite(ra) && ra > 0 ? ra * 1000 : wait;
      log(`HTTP ${res.status}: backing off ${Math.round(ms / 1000)} s`);
      await sleep(ms); wait *= 2; continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const body = await res.text();
    const j = JSON.parse(body);
    if (j.error) throw new Error(`wikipedia: ${j.error.code}: ${j.error.info}`);
    if (cache) { mkdirSync(CACHE, { recursive: true }); writeFileSync(file, body); }
    return body;
  }
  throw new Error('wikipedia: still rate-limited, try again later');
}

async function main() {
  const o = args(process.argv.slice(2));
  if (typeof o.contact === 'string') UA = userAgent(o.contact);
  const ref = parseWikiRef(o._[0] ?? '');
  if (!ref && !o.fixture) { console.error('usage: import-wiki.mjs <url|lang:Title> [--squad X] [--list] [--fixture file] [--csv] [--out file]'); process.exit(2); }
  const body = o.fixture ? readFileSync(o.fixture, 'utf8') : await fetchWikitext(ref);
  if (o['save-fixture']) { writeFileSync(o['save-fixture'], body); console.error(`saved ${o['save-fixture']}`); }
  const title = ref?.title ?? (wikitextOf(body) !== body ? JSON.parse(body).parse?.title : '') ?? '';
  const formations = JSON.parse(readFileSync(join(ROOT, 'data/formations.json'), 'utf8'));
  const teamsJson = JSON.parse(readFileSync(join(ROOT, 'data/teams.json'), 'utf8'));
  const squad = o.squad === undefined ? undefined : /^\d+$/.test(o.squad) ? +o.squad : o.squad;
  const r = importFromWikitext(body, { title, lang: ref?.lang ?? 'en', squad, year: o.year ? +o.year : undefined, code: o.code, name: o.name,
    formation: o.formation, maxPlayers: o.max ? +o.max : undefined, team: o.strength ? +o.strength : undefined, formations, teamsJson });
  if (o.list || !r.team) {
    r.squads.forEach((s, i) => console.log(`${String(i).padStart(3)}  ${s.heading}  (${s.players})`));
    if (!r.team) { console.error(r.warnings.join('\n')); process.exit(1); }
    if (o.list) return;
  }
  for (const w of r.warnings) console.error(`warning: ${w}`);
  const v = validateTeam(r.team, { formations });
  if (!v.ok) { console.error(v.errors.join('\n')); process.exit(1); }
  const out = o.out ?? join(ROOT, 'data/teams-custom', `${r.team.code}${o.csv ? '.csv' : '.json'}`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, o.csv ? teamToCsv(r.team) : JSON.stringify(r.team, null, 1) + '\n');
  console.log(`${r.team.code} ${r.team.name}: ${r.team.players.length} players, ${r.team.formation}, tier ${r.team.tier} → ${out}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e.message); process.exit(1); });
