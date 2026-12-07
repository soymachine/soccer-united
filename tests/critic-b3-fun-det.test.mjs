// critic-b3-fun-det.test.mjs — B3 fun/determinism critic (fun-det-critic).
//
// 1. Full-match determinism, Node vs Chromium: four complete matches (easy /
//    normal / hard AI-vs-AI and a two-human tape match) hash every 600 ticks
//    and at 'end' — must be bit-identical in both engines.
// 2. Order independence: a match result does not depend on what ran before
//    in the same process.
// 3. (todo) Hidden sim-context state: stepping a MatchState through a fresh
//    createSim() context after a snapshot (rejoin keyframe, replay, save) must
//    give the same result as the continuous run. Today ctx.aiw.line/ballD are
//    read by assignRoles → formationTarget BEFORE prepareShape refreshes them
//    (src/game/ai/team.js:44–45, roles.js:70), so a tick depends on the
//    previous tick of whatever state the context last stepped.
// 4. (todo) The same context stepping two matches interleaved must not leak
//    state between them (aiw.line/ballD as above). Swapping the two calls in
//    a scratch copy made tests 3 and 4 pass (0/187 windows, no divergence).
//    Latent, not observed: ctx.mpKey keys the mover params on
//    floor(speed·16) (sim.js:208), so a context reused for another match
//    keeps stale params for a player whose speed is in the same 1/16 bucket.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serve, launchChromium, ROOT } from './helpers/browser.mjs';
import { runFullMatch } from './helpers/critic-b3-fullmatch.mjs';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, clone, hashState } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';

const rj = (p) => JSON.parse(fs.readFileSync(`${ROOT}/${p}`, 'utf8'));
const RAW = {}; for (const n of ['render', 'gameplay', 'ai', 'camera', 'anim']) RAW[n] = rj(`data/tuning/${n}.json`);
const FORM = rj('data/formations.json'), TEAMS = rj('data/teams.json');
const CASES = [
  { seed: 1, home: 'ENG', away: 'FRA', difficulty: 'easy', humans: 0 },
  { seed: 7, home: 'BRA', away: 'SCO', difficulty: 'normal', humans: 0 },
  { seed: 11, home: 'FRA', away: 'BRA', difficulty: 'hard', humans: 0 },
  { seed: 42, home: 'ENG', away: 'FRA', difficulty: 'normal', humans: 2 },
];

test('full matches are bit-identical in Node and Chromium (4 matches, hash every 600 ticks)', async (t) => {
  const node = CASES.map((c) => runFullMatch(RAW, FORM, TEAMS, c));
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const page = await browser.newPage();
    await page.goto(`${srv.url}/__blank`);
    const br = await page.evaluate(async ({ RAW, FORM, TEAMS, CASES }) => {
      const m = await import('/tests/helpers/critic-b3-fullmatch.mjs');
      return CASES.map((c) => m.runFullMatch(RAW, FORM, TEAMS, c));
    }, { RAW, FORM, TEAMS, CASES });
    let n = 0;
    for (let i = 0; i < CASES.length; i++) {
      assert.equal(br[i].ticks, node[i].ticks, `case ${i} ticks`);
      assert.deepEqual(br[i].hashes, node[i].hashes, `case ${i} hashes`);
      assert.equal(br[i].final, node[i].final, `case ${i} final hash`);
      n += node[i].hashes.length;
      assert.ok(node[i].ticks > 17000, 'played a full match');
    }
    t.diagnostic(`${n} periodic hashes + ${CASES.length} finals equal; ticks ${node.map((r) => r.ticks).join('/')}`);
  } finally { await browser.close(); await srv.close(); }
});

test('a match result does not depend on what ran before in the process', () => {
  const c = CASES[2];
  const a = runFullMatch(RAW, FORM, TEAMS, c).final;
  runFullMatch(RAW, FORM, TEAMS, { seed: 3, home: 'ENG', away: 'SCO', difficulty: 'easy', humans: 2 });
  assert.equal(runFullMatch(RAW, FORM, TEAMS, c).final, a);
});

test('snapshot resumed in a fresh sim context equals the continuous run', () => {
  const { T, teams } = loadData();
  let div = 0, tot = 0;
  for (const seed of [1, 2]) {
    const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [null, null] }));
    const sim = createSim(T), snaps = [], ref = new Map();
    for (let t = 0; st.phase !== 'end'; t++) {
      if (t % 300 === 0) snaps.push([t, clone(st)]);
      sim.step(st, [null, null]);
      if (t % 300 === 299) ref.set(t, hashState(st));
    }
    for (const [t0, s] of snaps) {
      if (!ref.has(t0 + 299)) continue;
      const a = clone(s), f = createSim(T);
      for (let k = 0; k < 300; k++) f.step(a, [null, null]);
      tot++; if (hashState(a) !== ref.get(t0 + 299)) div++;
    }
  }
  assert.equal(div, 0, `${div}/${tot} windows diverged`);
});

test('one sim context stepping two matches interleaved does not leak state', () => {
  const { T, teams } = loadData();
  const mk = (seed, home, away) => createMatch(matchSetup(teams, { seed, home, away, humans: [null, null] }));
  const s1 = mk(9, 'ENG', 'FRA'), s2 = mk(9, 'ENG', 'FRA'), other = mk(77, 'BRA', 'SCO');
  const sA = createSim(T), sB = createSim(T);
  let first = -1;
  for (let t = 0; t < 6000 && first < 0; t++) {
    sA.step(s1, [null, null]); sB.step(other, [null, null]); sB.step(s2, [null, null]);
    if (hashState(s1) !== hashState(s2)) first = t;
  }
  assert.equal(first, -1, `diverged at tick ${first}`);
});
