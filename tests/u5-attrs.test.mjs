// U5-game: the ten player attributes (docs/design/tactics.md §5.5, D-U5-design-5/6) — data,
// createMatch rounding, the generator's --check, and fatigue by endurance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import { matchSetup } from '../src/game/teams.js';
import { createMatch, ATTRS } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';

const D = loadData();
const NEW = ['endurance', 'positioning', 'vision', 'heading', 'dribbling'];

test('ATTRS: the five old + five new attributes; every squad player has all ten in 1..10, in tenths (U65)', () => {
  assert.deepEqual(ATTRS, ['speed', 'shooting', 'passing', 'tackling', 'keeping', ...NEW]);
  const teams = Array.isArray(D.teams) ? D.teams : D.teams.teams ?? Object.values(D.teams);
  let n = 0;
  for (const tm of teams) for (const p of tm.players) {
    for (const a of ATTRS) assert.ok(Math.abs(10 * p[a] - Math.round(10 * p[a])) < 1e-9 && p[a] >= 1 && p[a] <= 10, `${tm.code} #${p.num} ${a}=${p[a]}`);
    n++;
  }
  assert.ok(n >= 16 * 20, `players ${n}`);
});

test('createMatch: attributes rounded to tenths (U65) and clamped to 0..10; missing ones default to 5', () => {
  const setup = matchSetup(D.teams, { seed: 1, home: 'ENG', away: 'FRA' });
  const t0 = structuredClone(setup.teams[0]);
  const xi = t0.players.slice(0, 11);
  xi[1].vision = 7.64; xi[2].heading = 12; xi[3].dribbling = -3; delete xi[4].endurance;
  const st = createMatch({ ...setup, teams: [t0, setup.teams[1]] });
  const byNum = (n) => st.players.slice(0, 11).find((p) => p.num === n);
  assert.equal(byNum(xi[1].num).attr.vision, 7.6);
  assert.equal(byNum(xi[2].num).attr.heading, 12);   // U83: 12 → 10, and a star's trait on top (+2)
  assert.equal(byNum(xi[3].num).attr.dribbling, 0);
  assert.equal(byNum(xi[4].num).attr.endurance, 5);
  for (const p of st.players) for (const a of ATTRS) assert.ok(p.attr[a] === Math.round(10 * p.attr[a]) / 10, `${p.num} ${a}`);
});

// Cup round: data/teams.json is now produced by tools/data/import-pes5.mjs (PES-5-era squads);
// gen-attrs.mjs only applied to the earlier invented squads.
test('tools/data/import-pes5.mjs --check: data/teams.json is the generator output', () => {
  const r = spawnSync(process.execPath, ['tools/data/import-pes5.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('fatigue: low endurance tires more over the same match; stamina stays in 0..1 and is deterministic', () => {
  const run = () => {
    const setup = matchSetup(D.teams, { seed: 8, home: 'BRA', away: 'ENG', halfLength_s: 120, tactics: [null, null] });
    const st = createMatch(setup), sim = createSim(D.T);
    for (let i = 0; i < 22; i++) if (i !== 0 && i !== 11) st.players[i].attr.endurance = i < 11 ? 2 : 9;
    for (let k = 0; k < 120 * 60 && st.phase !== 'end'; k++) sim.step(st, [null, null]);
    const mean = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += st.players[i].stamina; return s / (b - a); };
    for (const p of st.players) assert.ok(p.stamina >= 0 && p.stamina <= 1);
    return [mean(1, 11), mean(12, 22)];
  };
  const [lo, hi] = run();
  assert.ok(lo < hi - 0.03, `endurance 2: ${lo.toFixed(3)}, endurance 9: ${hi.toFixed(3)}`);
  assert.ok(hi < 1, 'the fitter side still tires');
  assert.deepEqual(run(), [lo, hi]);
});
