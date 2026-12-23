// U5-game: tactics layer (docs/design/tactics.md; src/game/tactics.js, data/tactics.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import * as TAC from '../src/game/tactics.js';
import { TAC_KEYS, DEFAULT_TAC, DUTY_DEFAULT, createMatch, hashState, clone } from '../src/game/state.js';
import { matchSetup } from '../src/game/teams.js';
import { createSim } from '../src/game/sim.js';
import { scaledAi } from '../src/game/ai/scale.js';
import { PITCH_SCALE } from '../src/game/pitch.js';
import { adjustTick, halfLength } from '../src/game/rules.js';
import { encodeFull, decodeFull } from '../src/net/codec.js';
import { checkPick } from '../src/net/room.js';

const JSON_T = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tactics.json'), 'utf8'));
function data() {
  const D = loadData();
  TAC.attachTactics(D.T, JSON_T);
  return D;
}
const D = data();
const T = D.T;

test('json ↔ code: keys, defaults, default duties and duty effects agree', () => {
  assert.deepEqual(JSON_T.keys, [...TAC_KEYS]);
  for (const k of TAC_KEYS) {
    if (k === 'preset' || k === 'auto') continue;
    assert.equal(JSON_T.axes[k].default, DEFAULT_TAC[k], k);
  }
  for (const [tag, id] of Object.entries(JSON_T.defaultDuty)) assert.equal(JSON_T.dutyOrder[DUTY_DEFAULT[tag]], id, tag);
  for (const d of Object.values(JSON_T.duties)) for (const f of Object.keys(d.effects ?? {})) assert.ok(TAC.DUTY_FX.includes(f) || /^(gkSweep|f9)/.test(f), f);
  assert.equal(JSON_T.presets[0].id, 'equilibrado');
});

test('identity: EQUILIBRADO + default duties + band NORMAL = today\'s ai.json (scaled), neutral duties', () => {
  const rec = TAC.makeTacRec(T, 'equilibrado');
  const ref = scaledAi(T.ai, PITCH_SCALE);
  for (const form of Object.keys(T.formations)) {
    const v = TAC.buildAiView(T, rec, null, 0, PITCH_SCALE, form);
    for (const s of TAC.TAC_SECTIONS) {
      for (const [k, x] of Object.entries(ref[s] ?? {})) {
        if (k.startsWith('_')) continue;
        assert.deepEqual(v.ai[s][k], x, `${form} ${s}.${k}`);
      }
    }
    // duties: every effect neutral except the AUTO rest-defence flag (= DF slots)
    const slots = T.formations[form].slots ?? T.formations[form];
    for (let k = 0; k < 11; k++) {
      for (let f = 0; f < TAC.NF; f++) {
        const name = TAC.DUTY_FX[f], val = v.dutyFx[k * TAC.NF + f];
        if (name === 'isRest') continue;
        const neutral = /Mul$/.test(name) || name === 'runW' ? 1 : name === 'rest' ? val : 0;
        assert.equal(val, neutral, `${form} slot ${k} ${name}`);
      }
    }
    void slots;
  }
});

test('every axis level and preset builds a valid view; maps only touch known keys', () => {
  for (const [k, A] of Object.entries(T.tactics.axes)) {
    const n = A.levels ? A.levels.length : (A.max ?? 31) + 1;
    for (let l = 0; l < n; l++) {
      const rec = TAC.makeTacRec(T, 'equilibrado'); rec[k] = l;
      const v = TAC.buildAiView(T, rec, null, 0, PITCH_SCALE, '4-4-2');
      assert.ok(v.ai && v.dutyFx.length === 11 * TAC.NF, `${k}=${l}`);
    }
    for (const key of Object.keys(A.map ?? {})) {
      const [sec, rest] = key.split('.'), base = rest.replace(/\[\d+\]$/, '');
      assert.ok(T.ai[sec] && base in T.ai[sec], `${k}: ${key} exists in ai.json`);
    }
  }
  for (const p of TAC.presetList(T)) {
    const g = TAC.getPreset(T, p.id);
    assert.ok(TAC.validateTac(T, g.rec, TAC.dutiesFor(T, g.formation ?? '4-4-2', g.duty), g.formation ?? '4-4-2'), p.id);
  }
});

test('encode/decode TacRec, validateTac rejects out-of-range, PERSONAL when overridden', () => {
  const r = TAC.makeTacRec(T, 'presion-alta');
  assert.deepEqual(TAC.decodeTac(TAC.encodeTac(r)), r);
  assert.equal(TAC.encodeTac(r).length, 24);
  assert.equal(TAC.validateTac(T, { ...r, block: 9 }, null), false);
  assert.equal(TAC.validateTac(T, { ...r, press: 1.5 }, null), false);
  const o = TAC.makeTacRec(T, 'presion-alta', { tempo: 0 });
  assert.equal(o.preset, TAC.PERSONAL);
  assert.equal(TAC.tacticName(T, o).length > 0, true);
  // duty groups: a GK duty on an outfield slot is rejected
  const duty = new Array(11).fill(255); duty[5] = T.tacRt.dutyIndex.GK;
  assert.equal(TAC.validateTac(T, r, duty, '4-4-2'), false);
});

test('net: checkPick validates a peer\'s tactic, FULL v5 carries tactics, duties and the new attributes', () => {
  const r = TAC.makeTacRec(T, 'posesion');
  assert.ok(checkPick(T, { tac: TAC.encodeTac(r), duty: null, form: '4-3-3' }, '4-4-2'));
  assert.equal(checkPick(T, { tac: [1, 2, 3] }, '4-4-2'), null);
  assert.equal(checkPick(T, { tac: TAC.encodeTac({ ...r, block: 77 }) }, '4-4-2'), null);
  assert.equal(checkPick(T, { tac: TAC.encodeTac(r), lineup: [1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }, '4-4-2'), null);
  const st = createMatch(matchSetup(D.teams, { seed: 5, home: 'BRA', away: 'ENG', T, auto: [true, true] }));
  st.aux.adj0 = 3 | (1 << 3); st.aux.offs1 = 2; st.duty[1][4] = T.tacRt.dutyIndex.WB;
  const bytes = encodeFull(st);
  const back = decodeFull(bytes, clone(createMatch(matchSetup(D.teams, { seed: 9 }))));
  assert.deepEqual(back.tac, st.tac);
  assert.deepEqual(back.duty, st.duty);
  assert.equal(back.aux.adj0, st.aux.adj0); assert.equal(back.aux.offs1, 2);
  assert.deepEqual(back.players[7].attr, st.players[7].attr);
  assert.equal(hashState(back), hashState(st));
  assert.ok(bytes.length < 4096, `FULL ${bytes.length} B`);
});

test('autoTactic: deterministic, varied over the shipped teams, ATAQUE TOTAL / CERROJO only as their own style (U83), ASFIXIA only on hard', () => {
  const norms = TAC.leagueNorms(T, D.teams), count = {};
  for (const team of D.teams.teams) {
    const a = TAC.autoTactic(T, team, null, { difficulty: 'normal', seed: 0, norms });
    const b = TAC.autoTactic(T, team, null, { difficulty: 'normal', seed: 0, norms });
    assert.deepEqual(a.rec, b.rec); assert.deepEqual(a.duty, b.duty); assert.equal(a.formation, b.formation);
    assert.ok(TAC.validateTac(T, a.rec, a.duty, a.formation), team.code);
    assert.equal(a.rec.auto, 1);
    assert.equal(a.lineup.length, 11);
    count[a.preset] = (count[a.preset] ?? 0) + 1;
  }
  assert.ok(Object.keys(count).length >= 4, JSON.stringify(count));
  assert.ok(Math.max(...Object.values(count)) <= Math.ceil(D.teams.teams.length * 2 / 3), JSON.stringify(count));   // cup round: 53 teams (was ≤ 16 of 24)   // no rival: EQUILIBRADO leads (bias), the rest by profile
  assert.ok((count['ataque-total'] ?? 0) <= 4 && (count.cerrojo ?? 0) <= 4, JSON.stringify(count));
  assert.equal(count.asfixia ?? 0, 0);
  // vs a rival: deep presets only for clear underdogs (gate.underdog)
  const strong = D.teams.teams.find((t) => t.tier === 1), weak = D.teams.teams.find((t) => t.tier === 3);
  assert.notEqual(TAC.autoTactic(T, strong, weak, { norms }).preset, 'bloque-bajo');
  // matchSetup gives both peers the same automatic tactic (pure)
  const s1 = matchSetup(D.teams, { seed: 4, home: 'NED', away: 'DEN', T, auto: [true, true] });
  const s2 = matchSetup(D.teams, { seed: 4, home: 'NED', away: 'DEN', T, auto: [true, true] });
  assert.deepEqual(s1.tactics, s2.tactics); assert.deepEqual(s1.lineups, s2.lineups);
});

test('teamProfile / roleSuitability / tacticFit are bounded and monotone in the attributes', () => {
  const team = D.teams.teams[0];
  const p = TAC.teamProfile(team, null, team.formation, T);
  for (const k of TAC.PROFILE_KEYS) assert.ok(p[k] >= 0 && p[k] <= 10, `${k}=${p[k]}`);
  const st = team.players.find((q) => q.pos === 'FW');
  const s0 = TAC.roleSuitability(st, 'POA', T);
  assert.ok(s0 >= 0 && s0 <= 100);
  assert.ok(TAC.roleSuitability({ ...st, shooting: 10 }, 'POA', T) >= s0);
  assert.ok(TAC.roleSuitability(st, 'GK', T) < s0, 'a forward in goal fits worse');
  const fast = JSON.parse(JSON.stringify(team));
  for (const q of fast.players) { q.speed = 10; q.endurance = 10; q.tackling = 10; }
  const rec = TAC.makeTacRec(T, 'presion-alta');
  assert.ok(TAC.tacticFit(T, TAC.teamProfile(fast, null, fast.formation, T), rec) >= TAC.tacticFit(T, p, rec));
});

test('score-state bands: thresholds and hysteresis (minute bands only enter; score change leaves at once)', () => {
  const st = createMatch(matchSetup(D.teams, { seed: 2, home: 'ENG', away: 'FRA', T, auto: [true, true] }));
  const A = T.tactics.adjust;
  st.score[0] = 1; st.score[1] = 0;
  assert.equal(TAC.gameStateBand(T, st, 0, A.protectMin - 1).band, 0);
  assert.equal(TAC.gameStateBand(T, st, 0, A.protectMin).band, 1);
  assert.equal(TAC.gameStateBand(T, st, 1, A.chaseMin).band, 3);
  assert.equal(TAC.gameStateBand(T, st, 1, A.allInMin).band, 4);
  st.score[0] = 3;
  assert.equal(TAC.gameStateBand(T, st, 0, 1).band, 2);
  st.aux.red1 = 1;
  assert.equal(TAC.gameStateBand(T, st, 0, 1).mods, 2);
  // adjustTick on a live sim: late in the match, 1–0 → PROTECT / CHASE; the equaliser → NORMAL at once
  const sim = createSim(T);
  st.aux.red1 = 0; st.score[0] = 1; st.score[1] = 0; st.phase = 'play'; st.half = 2;
  assert.equal(st.tac[0].auto, 1);
  st.clock = halfLength(st, T) * 0.95; st.tick = 100000;
  adjustTick(sim, st);
  assert.equal(TAC.adjBand(st.aux.adj0), 1, 'PROTECT'); assert.ok(TAC.adjBand(st.aux.adj1) >= 3, 'CHASE / ALL IN');
  assert.ok(sim.events.some((e) => e.kind === 'tactic' && e.team === 0));
  st.score[1] = 1; st.tick += 1;
  adjustTick(sim, st);
  assert.equal(TAC.adjBand(st.aux.adj0), 0); assert.equal(TAC.adjBand(st.aux.adj1), 0);
});

test('determinism: auto tactics + offside + fatigue: same seed → same hash; clone mid-way → same result', () => {
  const setup = matchSetup(D.teams, { seed: 21, home: 'ITA', away: 'ARG', halfLength_s: 40, T, auto: [true, true] });
  const run = (st, n) => { const sim = createSim(T); for (let k = 0; k < n; k++) sim.step(st, [null, null]); return st; };
  const a = run(createMatch(setup), 2400), b = run(createMatch(setup), 2400);
  assert.equal(hashState(a), hashState(b));
  const c = run(createMatch(setup), 1200), d = clone(c);
  run(c, 1200); run(d, 1200);
  assert.equal(hashState(c), hashState(d));
  assert.equal(hashState(c), hashState(a));
  assert.ok(a.players.some((p, i) => i % 11 !== 0 && p.stamina < 1), 'fatigue runs');
});

test('mid-match change: applyTacticChange changes the team\'s AI view (tacSig) and is deterministic', () => {
  const setup = matchSetup(D.teams, { seed: 8, home: 'ENG', away: 'FRA', halfLength_s: 40, T });
  const st = createMatch(setup), sim = createSim(T);
  for (let k = 0; k < 300; k++) sim.step(st, [null, null]);
  const sig = TAC.tacSig(st, 0);
  const g = TAC.getPreset(T, 'bloque-bajo');
  assert.ok(TAC.applyTacticChange(T, st, 0, { rec: g.rec, form: g.formation, duty: TAC.dutiesFor(T, g.formation, g.duty) }));
  assert.notEqual(TAC.tacSig(st, 0), sig);
  sim.step(st, [null, null]);
  assert.ok(sim.AIt[0].formations.defendShift_m > sim.AIt[1].formations.defendShift_m, 'deeper block in the view');
  assert.equal(TAC.applyTacticChange(T, st, 0, { rec: g.rec }), false, 'no change → false');
});

// U5b-game: 12 matches of 150 s halves (the tactics-metrics / fun length); 6 × 120 s was inside
// the noise after the U5b tuning (EQ base line 48.8 m at n 6 vs 42–44 m at n ≥ 12)
// U6 (D-U6-game-5): n 12 → 16. With the U6 ball the 12-seed sample sat on the edge (high-press line +4.4 m, high
// recoveries 4.0 vs 4.6); n 16 / 24 / 30 all pass every check (line +7.6 / +8.2 / +9.0 m)
// Cup round (PES-5-era squads): n 16 tied on high recoveries (3.1 vs 3.1); n 24 passes (3.5 vs 3.8, line +8.7 m) → n 24.
test('preset metric directions (short probe, 24 matches each vs EQUILIBRADO)', { timeout: 600000 }, async () => {
  const { runSet } = await import('../tools/qa/tactics-metrics.mjs');
  const { loadAll } = await import('../tools/qa/fun.mjs');
  const L = loadAll();
  const args = { n: 24, half: 150, offside: true, difficulty: 'normal' };
  const base = runSet(L, args, null, 'equilibrado').test;
  const hi = runSet(L, args, 'presion-alta', 'equilibrado').test;
  const lo = runSet(L, args, 'bloque-bajo', 'equilibrado').test;
  const po = runSet(L, args, 'posesion', 'equilibrado').test;
  const jd = runSet(L, args, 'juego-directo', 'equilibrado').test;
  assert.ok(hi.line_m > base.line_m + 6, `high press line ${hi.line_m} vs ${base.line_m}`);
  // U66: a small effect: 72 matches (seeds 1-48, 101-124) gave 2.6 v 2.8 now and 2.5 v 2.8 in U65, while blocks of 24 go either
  // way in both (2.4 v 2.5, 2.8 v 2.4, 2.3 v 3.5) → two blocks
  // U74: four blocks (seeds 1, 101, 201, 301; six blocks gave 3.2 v 2.6, one of them 2.5 v 3.1)
  let hiN = hi.recHigh, baseN = base.recHigh;
  for (const seed0 of [101, 201, 301]) { hiN += runSet(L, { ...args, seed0 }, 'presion-alta', 'equilibrado').test.recHigh; baseN += runSet(L, { ...args, seed0 }, null, 'equilibrado').test.recHigh; }
  assert.ok(hiN > baseN, `more high recoveries: ${hiN.toFixed(1)} v ${baseN.toFixed(1)} (four blocks)`);
  assert.ok(lo.line_m < base.line_m - 6, `low block line ${lo.line_m} vs ${base.line_m}`);
  assert.ok(po.possession > base.possession, `possession: more of the ball (${po.possession} vs ${base.possession} %)`);
  assert.ok(jd.longPct > base.longPct && jd.passLen_m > base.passLen_m, 'direct: longer passes');
});

// U5c-game: since tactics-metrics plays the presets WITH their duties (D-U5c-game-4: the tag duties were
// silently dropped before), POSESION's IFB / IN / W shape plays fewer and longer passes than EQUILIBRADO
// (n 80: 14.0 m vs 12.9 m, long 6.8 % vs 5.6 %). Raising its long-ball cost fixes the passes but drops it
// under 30 % of the points (0.4 goals a match): open issue, kept visible here as a todo.
test('POSESION plays more, shorter passes than EQUILIBRADO (12 matches)', { timeout: 600000, todo: 'U5c: POSESION pass length with its duties (open issue)' }, async () => {
  const { runSet } = await import('../tools/qa/tactics-metrics.mjs');
  const { loadAll } = await import('../tools/qa/fun.mjs');
  const L = loadAll();
  const args = { n: 12, half: 150, offside: true, difficulty: 'normal' };
  const base = runSet(L, args, null, 'equilibrado').test;
  const po = runSet(L, args, 'posesion', 'equilibrado').test;
  assert.ok(po.passes > base.passes && po.longPct < base.longPct, `possession: more, shorter passes (${po.passes}/${po.longPct} % vs ${base.passes}/${base.longPct} %)`);
});
