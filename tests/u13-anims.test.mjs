// U13 (owner round 13): one-leg slide reached at once, diving header, roll after a hard foul.
//  - the U13 clips validate (tools/anim/validate.mjs) and compile (slide_R mirror: right leg leads)
//  - the slide shows its tackle frame (leading leg straight along the ground) within ~0.1 s of the start
//  - a diving header ('divehead') starts only when the predicted ball passes ahead beyond the
//    standing header reach but within the dive reach; it heads the ball; CPU and human
//  - a fouled carrier rolls only when fast + hard, deterministically; the roll stops at the apron
import { TRAITS } from '../src/game/traits.js';   // U83
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createMatch, createInput, inputFromVector, hashState, ACTS } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { CX, CY, WIDTH } from '../src/game/pitch.js';
import { attackGoalY } from '../src/game/common.js';
import { diveHeadTarget } from '../src/game/actions.js';
import { createClipLibrary, CLIP_NAMES } from '../src/engine/anim/clip.js';
import { createAnimator } from '../src/engine/anim/animator.js';
import { validate, fk } from '../tools/anim/validate.mjs';
import { loadData, matchSetup, ROOT } from './helpers/sim-harness.mjs';

const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const JSONS = Object.fromEntries(CLIP_NAMES.map((n) => [n, read(`data/anim/${n}.json`)]));
const D = loadData();

test('U13 clips: slide / divehead / roll validate, compile, slide_R mirrors the leading leg; new acts appended', () => {
  for (const n of ['slide', 'divehead', 'roll']) {
    const { E } = validate(JSONS[n]);
    assert.deepEqual(E, [], `${n}: ${E.join('; ')}`);
  }
  const lib = createClipLibrary(JSONS);
  assert.deepEqual(lib.errors, {});
  for (const n of ['slide', 'slide_R', 'divehead', 'roll']) assert.ok(lib.get(n), n);
  // tackle frame k1: the LEFT ankle far ahead of the pelvis and low in 'slide'; slide_R = the right one
  const k1 = JSONS.slide.frames[1], { P } = fk(k1.rot, k1.root);
  const anL = P[12], anR = P[15], pel = P[0];
  assert.ok(anL[1] - pel[1] > 2.8 && anL[2] < 1.6, `left leg stretched forward along the ground: ${anL.map((v) => v.toFixed(2))}`);
  const hR = P[13], legR = Math.hypot(anR[0] - hR[0], anR[1] - hR[1], anR[2] - hR[2]);
  assert.ok(legR < 2.6, `the right leg is folded under, not stretched (hip-ankle ${legR.toFixed(2)} rp)`);
  const sl = lib.get('slide'), sr = lib.get('slide_R');
  assert.equal(sr.rot[(1 * 16 + 10) * 3], sl.rot[(1 * 16 + 13) * 3], 'slide_R hipR rx = slide hipL rx');
  assert.ok(ACTS.indexOf('divehead') > ACTS.indexOf('getup') && ACTS.indexOf('roll') > ACTS.indexOf('getup'), 'acts appended (codec order)');
  assert.ok(ACTS.length <= 64, 'fits the snapshot 6-bit act field');
});

test('slide: the tackle frame (leading leg straight along the ground) shows within 0.1 s of the start', () => {
  const lib = createClipLibrary(JSONS);
  const G = D.T.gameplay, slideTotal = G.tackle.slideDuration_s + G.tackle.downTime_s;
  for (const [name, hip, kn, an] of [['slide', 10, 11, 12], ['slide_R', 13, 14, 15]]) {
    const a = createAnimator({ lib, T: D.T });
    const inp = { speed: 8.5, face: 0, x: 0, y: 0, ball: { x: 50, y: 50, z: 0 } };
    for (let i = 0; i < 60; i++) { inp.x += 8.5 / 60; a.update(1 / 60, inp); }       // running
    a.play(name, { rate: lib.get('slide').duration_s / slideTotal });
    const k1 = JSONS.slide.frames[1].rot, target = name === 'slide' ? k1[10][0] : k1[10][0];
    let t = 0, reached = -1;
    for (let i = 0; i < 12; i++) {
      inp.speed = 9; inp.x += 9 / 60; a.update(1 / 60, inp); t += 1 / 60;
      const P = a.pose.P;
      const fwd = P[an * 3 + 1] - P[1], kneeStraight = Math.abs(a.rot[kn * 3]) < 20, hipOk = Math.abs(a.rot[hip * 3] - target) < 15;
      if (reached < 0 && fwd > 2.6 && kneeStraight && hipOk) reached = t;
    }
    assert.ok(reached > 0 && reached <= 0.1 + 1e-9, `${name}: tackle frame at ${reached.toFixed(3)} s (≤ 0.1 s)`);
  }
});

/** A loose ball flying across in front of team-0 player 9, 14 m from the goal he attacks. */
function crossScenario({ lat = 2.4, vx = 15, z = 1.0, vz = 3, human = false, pressAt = 0 } = {}) {
  const st = createMatch(matchSetup(D.teams, { seed: 5, home: 'ENG', away: 'FRA', halfLength_s: 150, humans: [human ? { team: 0 } : null, null] }));
  const ctx = createSim(D.T);
  ctx.step(st, [null, null]);
  st.phase = 'play'; st.phaseT = 0; st.restart = null;
  const gy = attackGoalY(0, st.half), sg = Math.sign(gy - CY), px = CX, py = gy - sg * 14;
  st.players.forEach((p, j) => { p.vx = 0; p.vy = 0; p.act = 'idle'; p.actT = 0; p.x = j < 11 ? 5 + j : 50 + j - 11; p.y = CY; });
  const P = st.players[9]; P.x = px; P.y = py; P.face = sg * Math.PI / 2; P.attr.heading = 5;
  if (human) { const o = st.ctrlOf[0]; if (o >= 0) st.players[o].ctrl = -1; st.ctrlOf[0] = 9; P.ctrl = 0; st.ctl[0].switchT = 1; }
  const b = st.ball; b.owner = -1; b.flags = 0; b.x = px - 6; b.y = py + sg * lat; b.z = z; b.vx = vx; b.vy = 0; b.vz = vz; b.spin = 0;
  st.aux.kickT = 1; b.lastTeam = 1; b.lastTouch = 15;
  const res = { acts: [], dive: false, header: false, hit: '', t0: -1 };
  for (let t = 0; t < 90; t++) {
    const inp = [createInput(), createInput()];
    if (human && t === pressAt) inp[0].fire = true;
    const ev = ctx.step(st, human ? inp : [null, null]);
    if (res.acts[res.acts.length - 1] !== P.act) res.acts.push(P.act);
    if (P.act === 'divehead' && !res.dive) { res.dive = true; res.t0 = t; }
    if (P.act === 'header') res.header = true;
    for (const e of ev) if (e.kind === 'kick' && e.by === 9 && !res.hit) res.hit = e.type;
  }
  return res;
}

test('diving header: CPU dives (and heads it) only when the ball passes ahead beyond header reach, within dive reach', () => {
  const near = crossScenario({ lat: 0.5 });
  assert.ok(!near.dive && near.header && near.hit === 'header', `within reach: standing header ${JSON.stringify(near)}`);
  for (const lat of [2.0, 2.5, 3.0]) {
    const r = crossScenario({ lat });
    assert.ok(r.dive && r.hit === 'header', `lat ${lat}: diving header ${JSON.stringify(r)}`);
    assert.deepEqual(r.acts.slice(r.acts.indexOf('divehead'), r.acts.indexOf('divehead') + 3), ['divehead', 'down', 'getup'], 'lands, lies, gets up');
  }
  const far = crossScenario({ lat: 6.5 });
  assert.ok(far.t0 !== 0, `out of dive reach: no dive at once (he runs closer first) ${JSON.stringify(far)}`);
  const farH = crossScenario({ lat: 6.5, human: true, pressAt: 14 });
  assert.ok(!farH.dive, `a press with the ball out of dive reach: no dive ${JSON.stringify(farH)}`);
  const high = crossScenario({ lat: 2.5, z: 2.6, vz: 2 });
  assert.ok(!high.dive, `ball above the dive band: no dive ${JSON.stringify(high)}`);
  const slow = crossScenario({ lat: 2.5, vx: 4, vz: 4 });
  assert.ok(!slow.dive, `a slow floating ball is not dived at ${JSON.stringify(slow)}`);
});

test('diving header: a human FIRE press dives at a ball passing ahead; same press within reach is a jump header', () => {
  const d = crossScenario({ lat: 2.5, human: true, pressAt: 14 });
  assert.ok(d.dive && d.t0 === 14 && d.hit === 'header', JSON.stringify(d));
  // U54 (D-U54-3): pressed once the ball is within header reach (tick 16). The old press at tick 14 was out of
  // reach: a tap that switched to player 10 and let the AI head with 9; the loose-ball hand-over now gives 9 back
  const s = crossScenario({ lat: 0.5, human: true, pressAt: 16 });
  assert.ok(!s.dive && s.header, JSON.stringify(s));
});

test('diveHeadTarget is pure: no PRNG draw, no state change', () => {
  const st = createMatch(matchSetup(D.teams, { seed: 3, home: 'ENG', away: 'FRA', halfLength_s: 150, humans: [null, null] }));
  const ctx = createSim(D.T);
  for (let i = 0; i < 200; i++) ctx.step(st, [null, null]);
  const h0 = hashState(st);
  for (let i = 0; i < 22; i++) diveHeadTarget(ctx, st, i);
  assert.equal(hashState(st), h0);
});

/**
 * A foul on team-1 carrier 19 (a human holding the stick along +x, or standing): team-0 player 2
 * charges into him from behind. o.T = tuning, o.x0 = start x, o.run (stick held), o.card.
 */
function chargeFoul(o = {}) {
  const T = o.T || loadData().T, Tk = T.gameplay.tackle;
  Tk.chBase = 1; Tk.autoStealClamp = [0, 0]; T.gameplay.cards.dogsoDist_m = 0; T.gameplay.cards.spaP = 0;
  Tk.yellowSeverity = o.card ? -20 : 99; Tk.redSeverity = 99;
  // U15: the new roles (2 v 1, a mate coming short, winger runs, basculación) move players into the staged foul
  T.ai.roles.doubleChance = 0; T.ai.roles.offerN = 0; T.ai.roles.wingRunEvery_s = 0; T.ai.formations.bascula = 0;
  // U89: and at the pace of then (the runner is not caught by the charger otherwise)
  Object.assign(T.gameplay.player, { topSpeed_mps: 11.05, speedAttrBase: 0.85, speedAttrPerPoint: 0.03, withBallMul: 0.92, accel_mps2: 36.4, decel_mps2: 54.6 }); T.ai.roles.combo = null;
  // U54: the staged foul keeps the pre-U54 movers (CPU sprint, box-edge line, loose-ball hand-over move the charger / victim)
  T.ai.roles.turbo = { chase_m: 0, run_m: 0, carryFree_m: 0 }; T.ai.formations.boxFloor_m = 0; T.ai.switching.looseTake_s = 0;
  T.ai.roles.pin.from = 0; T.ai.roles.follow.out_m = 0; T.ai.roles.gapRun.stepOut_m = 0; T.ai.roles.dummy.every_s = 0; T.ai.utility.throughShort.minSpace_m = 0;   // U55 low-block behaviours off: a staged foul
  const st = createMatch(matchSetup(D.teams, { seed: o.seed ?? 5, home: 'ENG', away: 'FRA', halfLength_s: 150, humans: [null, { team: 1 }] }));
  for (const p of st.players) for (const k of Object.keys(p.attr)) if (p.attr[k] > 10) p.attr[k] = Math.round(10 * (p.attr[k] - TRAITS.find((q) => q.key === k).add)) / 10;   // U83: the staged foul without star players
  const ctx = createSim(T);
  ctx.step(st, [null, null]);
  st.phase = 'play'; st.phaseT = 0; st.restart = null;
  for (const p of st.players) { p.vx = 0; p.vy = 0; p.act = 'idle'; p.actT = 0; }
  const v = st.players[19], a = st.players[2], b = st.ball;
  const x0 = o.x0 ?? CX - 15, y0 = o.y ?? CY;
  v.x = x0; v.y = y0; v.face = 0; a.x = x0 - (o.gap ?? 2.2); a.y = y0; a.face = 0;
  { const c = st.ctrlOf[1]; if (c >= 0) st.players[c].ctrl = -1; st.ctrlOf[1] = 19; v.ctrl = 1; st.ctl[1].switchT = 1; }
  b.owner = 19; b.flags = 0; b.x = v.x + 0.6; b.y = v.y; b.z = 0; b.vx = b.vy = b.vz = 0;
  const inp = createInput();
  const r = { rolled: false, foul: false, maxX: -1e9, acts: [], speed: 0, st };
  for (let t = 0; t < 400; t++) {
    if (o.run !== false) inputFromVector(1, 0, false, false, inp); else { inp.mag = 0; }
    if (st.phase === 'play') { a.vx = (o.run !== false ? 9 : 0) + 6; a.vy = 0; if (o.run !== false && t < 40) { v.vx = Math.max(v.vx, 8.5); } }
    const sp = Math.hypot(v.vx, v.vy);
    const acts0 = st.players.map((p) => p.act), ev = ctx.step(st, [null, inp]);
    for (const e of ev) if (e.kind === 'foul') { r.foul = true; r.staged ??= e.victim === 19 && (o.run === false ? e.by === 2 : acts0[e.by] !== 'slide' && st.players[e.by].act !== 'slide'); r.speed = sp; }
    if (v.act === 'roll' && !r.rolled && o.onRoll) o.onRoll(v);
    if (v.act === 'roll') r.rolled = true;
    if (r.acts[r.acts.length - 1] !== v.act) r.acts.push(v.act);
    if (r.foul) r.maxX = Math.max(r.maxX, v.x);
    if (r.foul && v.act === 'idle' && st.phase !== 'foul') break;
  }
  return r;
}
const rollT = (o) => { const T = loadData().T; Object.assign(T.gameplay.foulRoll, o); return T; };

test('roll: a hard foul on a fast runner rolls him (forced p), then down / getup; never a slow or soft one', () => {
  const hard = chargeFoul({ card: true, T: rollT({ base: 1, max: 1 }) });
  assert.ok(hard.foul && hard.speed >= D.T.gameplay.foulRoll.minSpeed_mps, `foul on a runner (${hard.speed.toFixed(2)} m/s)`);
  assert.ok(hard.rolled, `rolled: ${hard.acts.join(' ')}`);
  const i = hard.acts.indexOf('roll');
  assert.deepEqual(hard.acts.slice(i, i + 3), ['roll', 'down', 'getup']);
  // U65: the first seed where the foul on 19 is the staged one: by 2 on the standing man, without a slide on the runner
  // (attributes in tenths: in seed 5 another man gets there first)
  const staged = (o) => { let r; for (let seed = 5; seed < 45 && !r?.staged; seed++) r = chargeFoul({ ...o(), seed }); assert.ok(r.staged, 'a staged foul'); return r; };
  const slow = staged(() => ({ card: true, run: false, T: rollT({ base: 1, max: 1 }) }));
  assert.ok(slow.foul && !slow.rolled, `standing victim never rolls (${slow.speed.toFixed(2)} m/s) ${slow.acts.join(' ')}`);
  const soft = staged(() => ({ card: false, T: rollT({ base: 1, max: 1, hardClosing_mps: 99 }) }));
  assert.ok(soft.foul && !soft.rolled, `a soft foul (no slide, no card, slow closing) never rolls: ${soft.acts.join(' ')}`);
});

test('roll: deterministic (same seed → same outcome and hash), sometimes with the shipped chance', () => {
  const a = chargeFoul({ card: true, seed: 7 }), b = chargeFoul({ card: true, seed: 7 });
  assert.equal(a.rolled, b.rolled); assert.equal(hashState(a.st), hashState(b.st));
  let n = 0, rolls = 0;
  for (let s = 1; s <= 24; s++) { const r = chargeFoul({ card: true, seed: s }); if (r.foul) { n++; if (r.rolled) rolls++; } }
  assert.ok(n >= 16 && rolls > 0 && rolls < n, `rolls ${rolls}/${n} fouls on a runner`);
});

test('roll: the tumble stops at the 2.5 m apron', () => {
  // the roll starts mid-pitch; on its first tick he is moved 1 m inside the touchline, rolling at it
  const r = chargeFoul({ card: true, T: rollT({ base: 1, max: 1, decel_mps2: 2, time_s: 1.2 }),
    onRoll: (v) => { v.x = WIDTH - 1; v.vx = 9; v.vy = 0; v.face = 0; } });
  assert.ok(r.rolled, r.acts.join(' '));
  assert.ok(r.maxX <= WIDTH + 2.5 + 1e-9, `max x ${r.maxX.toFixed(3)} ≤ ${WIDTH + 2.5}`);
  assert.ok(r.maxX > WIDTH, 'he did roll off the pitch onto the apron (the stop was exercised)');
});
