#!/usr/bin/env node
// gen-attrs.mjs — U5 (docs/design/tactics.md §5.5, D-U5-design-5): generate the five
// new player attributes (endurance, positioning, vision, heading, dribbling; 1..10)
// for every player of data/teams.json from the existing ones, the role and
// look.height. Invented, plausible data (no real-player data). Deterministic:
// noise n ∈ {−1, 0, +1} from mulberry32 seeded with fnv1a(code + ':' + num).
//
//   node tools/data/gen-attrs.mjs            write data/teams.json (version + 1, note)
//   node tools/data/gen-attrs.mjs --check    exit 1 if data/teams.json differs from the output
//   node tools/data/gen-attrs.mjs --dry      print the report only
//
// Formulas (h = look.height 0..2, tierAdj +0.5 / 0 / −0.5 for tier 1 / 2 / 3):
//   endurance   base by role (CM 7, RB/LB 7, RM/LM 6.5, ST 5.5, CB 5.5, GK 5) + 0.2·(speed − 6) + tierAdj + n
//   positioning DF 0.5·tck + 2.5 · MF 0.3·tck + 0.3·pas + 2 · FW 0.4·sho + 2.5 · GK keeping − 1; + tierAdj + n
//   vision      0.7·pas + 1.5 (FW 0.5·pas + 0.3·sho + 1) + n
//   heading     CB 6 / ST 5 / else 4, + (h − 1)·1.5, + 0.2·(tck − 5) for CB or 0.2·(sho − 5) for ST, + n   (GK 3)
//   dribbling   FW 0.5·spd + 0.3·sho + 1.5 · RM/LM 0.5·spd + 0.3·pas + 1.5 · CM 0.6·pas + 2 · DF 0.4·pas + 0.2·spd + 1.5; + n   (GK 3)
// Then, per tier, each new attribute (outfield players) is shifted so its mean is the mean of the
// four existing outfield attributes (speed, shooting, passing, tackling) of that tier (± 0.3 after
// rounding); rounded and clamped to 1..10. The order within a team does not change.
// The report also prints the six team indexes and the CPU's automatic tactic per team.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const { fnv1aString } = await imp('src/engine/math/hash.js');
const { randInt } = await imp('src/engine/math/prng.js');

export const NEW_ATTRS = ['endurance', 'positioning', 'vision', 'heading', 'dribbling'];
const OLD_FIELD = ['speed', 'shooting', 'passing', 'tackling'];
const END_BASE = { CM: 7, RB: 7, LB: 7, RM: 6.5, LM: 6.5, ST: 5.5, CB: 5.5, GK: 5 };
const TIER_ADJ = { 1: 0.5, 2: 0, 3: -0.5 };

/** Raw (float) values of the five attributes for one player. */
function rawAttrs(team, p) {
  const holder = { rngState: fnv1aString(`${team.code}:${p.num}`) };
  const n = () => randInt(holder, 3) - 1;
  const ta = TIER_ADJ[team.tier] ?? 0, h = p.look?.height ?? 1, r = p.role, pos = p.pos;
  const { speed: spd, shooting: sho, passing: pas, tackling: tck, keeping: kee } = p;
  const out = {};
  out.endurance = (END_BASE[r] ?? 6) + 0.2 * (spd - 6) + ta + n();
  out.positioning = (pos === 'DF' ? 0.5 * tck + 2.5 : pos === 'MF' ? 0.3 * tck + 0.3 * pas + 2 : pos === 'FW' ? 0.4 * sho + 2.5 : kee - 1) + ta + n();
  out.vision = (pos === 'FW' ? 0.5 * pas + 0.3 * sho + 1 : 0.7 * pas + 1.5) + n();
  const hb = r === 'CB' ? 6 : r === 'ST' ? 5 : 4;
  out.heading = pos === 'GK' ? 3 : hb + (h - 1) * 1.5 + (r === 'CB' ? 0.2 * (tck - 5) : r === 'ST' ? 0.2 * (sho - 5) : 0) + n();
  out.dribbling = pos === 'GK' ? 3 : (pos === 'FW' ? 0.5 * spd + 0.3 * sho + 1.5 : r === 'RM' || r === 'LM' ? 0.5 * spd + 0.3 * pas + 1.5
    : pos === 'MF' ? 0.6 * pas + 2 : 0.4 * pas + 0.2 * spd + 1.5) + n();
  return out;
}

const clampI = (v) => Math.max(1, Math.min(10, Math.round(v)));

/** Generate: returns { json (new teams.json object), report rows }. Pure. */
export function generate(teams) {
  const raw = new Map();
  for (const t of teams.teams) for (const p of t.players) raw.set(p, rawAttrs(t, p));
  // tier shift (outfield players)
  const shift = {};
  for (const tier of [1, 2, 3]) {
    const outf = teams.teams.filter((t) => t.tier === tier).flatMap((t) => t.players.filter((p) => p.pos !== 'GK'));
    if (!outf.length) continue;
    const target = outf.reduce((a, p) => a + OLD_FIELD.reduce((b, k) => b + p[k], 0) / 4, 0) / outf.length;
    shift[tier] = {};
    for (const k of NEW_ATTRS) shift[tier][k] = target - outf.reduce((a, p) => a + raw.get(p)[k], 0) / outf.length;
  }
  const json = JSON.parse(JSON.stringify(teams));
  json.teams.forEach((t, ti) => t.players.forEach((p, pi) => {
    const src = teams.teams[ti].players[pi], r = raw.get(src), vals = {};
    for (const k of NEW_ATTRS) {
      const fixed = src.pos === 'GK' && (k === 'heading' || k === 'dribbling');
      vals[k] = fixed ? 3 : clampI(r[k] + (src.pos === 'GK' ? 0 : shift[t.tier]?.[k] ?? 0));
    }
    // rebuild the player with the five keys right after `keeping`
    const q = {};
    for (const [k, v] of Object.entries(src)) {
      if (NEW_ATTRS.includes(k)) continue;
      q[k] = v;
      if (k === 'keeping') Object.assign(q, vals);
    }
    t.players[pi] = q;
  }));
  return json;
}

function stats(json) {
  const rows = [];
  for (const tier of [1, 2, 3]) {
    const outf = json.teams.filter((t) => t.tier === tier).flatMap((t) => t.players.filter((p) => p.pos !== 'GK'));
    const row = { tier, n: outf.length };
    for (const k of [...OLD_FIELD, ...NEW_ATTRS]) {
      const v = outf.map((p) => p[k]), m = v.reduce((a, b) => a + b, 0) / v.length;
      row[k] = `${m.toFixed(2)}±${Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length).toFixed(2)}`;
    }
    rows.push(row);
  }
  return rows;
}

async function main() {
  const args = process.argv.slice(2);
  const file = path.join(ROOT, 'data/teams.json');
  const cur = readJson('data/teams.json');
  // generation input = the file without the five keys (idempotent: re-running gives the same output)
  const base = JSON.parse(JSON.stringify(cur));
  let gen = false;
  for (const t of base.teams) for (const p of t.players) for (const k of NEW_ATTRS) { if (k in p) gen = true; delete p[k]; }
  const out = generate(base);
  out.version = gen ? cur.version : (cur.version ?? 1) + 1;
  const NOTE = ' U5: endurance/positioning/vision/heading/dribbling generated by tools/data/gen-attrs.mjs (invented, deterministic).';
  if (!String(out.notes ?? '').includes('gen-attrs')) out.notes = `${out.notes ?? ''}${NOTE}`;
  const text = JSON.stringify(out, null, 1);
  if (args.includes('--check')) {
    const same = text === fs.readFileSync(file, 'utf8');
    console.log(same ? 'gen-attrs --check: data/teams.json is up to date' : 'gen-attrs --check: data/teams.json DIFFERS (run node tools/data/gen-attrs.mjs)');
    process.exitCode = same ? 0 : 1;
    return;
  }
  console.log('Outfield attribute mean ± sd per tier:');
  console.table(stats(out));
  // team indexes + automatic tactic
  const { makeTuning } = await imp('src/game/tuning.js');
  const { attachFormations } = await imp('src/game/teams.js');
  const { attachTactics, teamProfile, autoTactic, leagueNorms } = await imp('src/game/tactics.js');
  const raw = {};
  for (const n of ['render', 'gameplay', 'ai', 'camera', 'anim']) raw[n] = readJson(`data/tuning/${n}.json`);
  const T = makeTuning(raw, {});
  attachFormations(T, readJson('data/formations.json'));
  attachTactics(T, readJson('data/tactics.json'));
  const norms = leagueNorms(T, out), tab = [], count = {};
  for (const t of out.teams) {
    const pr = teamProfile(t, null, t.formation, T), a = autoTactic(T, t, null, { difficulty: 'normal', seed: 0, norms });
    count[a.preset] = (count[a.preset] ?? 0) + 1;
    tab.push({ team: t.code, tier: t.tier, line: pr.line, press: pr.press, poss: pr.poss, low: pr.low, counter: pr.counter, aerial: pr.aerial, cpu: a.preset });
  }
  console.table(tab);
  console.log('CPU presets (normal):', count);
  if (!args.includes('--dry')) { fs.writeFileSync(file, text); console.log(`wrote ${path.relative(ROOT, file)} (version ${out.version})`); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
