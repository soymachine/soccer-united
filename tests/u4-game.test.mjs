// U4-game (owner feedback round 4): the staged foul (freeze, fall + get-up,
// referee runs to the offender and shows the card, send-off run, walk back to
// the restart spots — no teleport), tap-to-switch / hold-to-tackle without the
// ball, and the 11 v 11 audit on every pitch preset.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, createInput, PHASES, ACTS, hashState, clone } from '../src/game/state.js';
import { createSim, exitOf } from '../src/game/sim.js';
import { CX, CY, WIDTH, LENGTH, PITCH_PRESETS, setPitchScale } from '../src/game/pitch.js';
import { encodeSnapshot, decodeSnapshot, snapshotQuantize, encodeFull, decodeFull } from '../src/net/codec.js';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';

const D = loadData();
const SET = (o = {}) => matchSetup(D.teams, { seed: 5, home: 'ENG', away: 'FRA', halfLength_s: 150, humans: [null, null], ...o });
const idle = () => [createInput(), createInput()];
const F = D.T.gameplay.foulSeq, DT = 1 / 60;

function openPlay(T, o) {
  const st = createMatch(SET(o)), sim = createSim(T);
  sim.step(st, [null, null]);
  st.phase = 'play'; st.phaseT = 0; st.restart = null;
  for (const p of st.players) { p.vx = 0; p.vy = 0; p.act = 'idle'; p.actT = 0; }
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function control(st, s, i) { const o = st.ctrlOf[s]; if (o >= 0) st.players[o].ctrl = -1; st.ctrlOf[s] = i; st.players[i].ctrl = s; st.ctl[s].switchT = 1; }
function giveBall(st, i) { const b = st.ball, p = st.players[i]; b.owner = i; b.flags = 0; b.x = p.x + 0.6 * Math.cos(p.face); b.y = p.y + 0.6 * Math.sin(p.face); b.z = 0; b.vx = b.vy = b.vz = 0; }

/** T where a charge from behind is always a foul with the given card (none / yellow / red). */
function cardT(kind) {
  const T = loadData().T, Tk = T.gameplay.tackle;
  Tk.chBase = 1; Tk.autoStealClamp = [0, 0]; T.gameplay.cards.dogsoDist_m = 0; T.gameplay.cards.spaP = 0;
  // U58: the U4 staged foul as pinned here (everyone still in the freeze, the dead ball stops); the run-on
  // (foulSeq.runOn_s) and the last-man red (cards.lastMan_m) are tested in tests/u58-game.test.mjs
  T.gameplay.foulSeq.runOn_s = 0; T.gameplay.cards.lastMan_m = 0;
  Tk.yellowSeverity = kind === 'none' ? 99 : -20; Tk.redSeverity = kind === 'red' ? -10 : 99;
  return T;
}

/**
 * A staged foul in mid-pitch: team-0 player 2 charges into the back of team-1 carrier 19.
 * Records the whole sequence until open play resumes. Returns timings and per-tick checks.
 */
function stagedFoul(kind, o = {}) {
  const T = cardT(kind);
  if (o.indirect === false) T.gameplay.live.indirect = null;
  const { st, sim } = openPlay(T, o.setup);
  while (st.tick % 6 !== 5) sim.step(st, [null, null]);
  const fx = o.x ?? CX, fy = o.y ?? CY;
  put(st.players[19], fx, fy, Math.PI / 2); giveBall(st, 19);
  put(st.players[2], fx, fy - 0.9, Math.PI / 2);
  if (o.setup?.humans?.[1]) control(st, 1, 19);              // a (passive) human carrier: he does not shoot first
  const r = { phases: {}, card: null, cardTick: -1, dRefAtCard: -1, freezeMaxV: 0, victimActs: [], maxStep: 0, maxStepWho: -1,
    offRunV: 0, offOffTick: -1, resetTick: -1, playTick: -1, foulTick: -1, refOnTargetRun: false, st, sim };
  for (let t = 0; t < 12 && st.phase === 'play'; t++) { st.players[2].vy = 12; sim.step(st, [null, null]); }
  assert.equal(st.phase, 'foul', 'the charge was called');
  r.foulTick = st.tick;
  const prev = st.players.map((p) => [p.x, p.y]);
  let last = st.phase;
  r.phases.foul = st.tick;
  for (let t = 0; t < 60 * 40 && st.phase !== 'play'; t++) {
    const ev = sim.step(st, [null, null]);
    for (const e of ev) if (e.kind === 'card') { r.card = { ...e }; r.cardTick = st.tick; const q = st.players[e.player]; r.dRefAtCard = Math.hypot(st.referee.x - q.x, st.referee.y - q.y); }
    if (st.phase !== last) { r.phases[st.phase] = st.tick; last = st.phase; }
    if (st.referee.act === 'run' && st.referee.target === 2) r.refOnTargetRun = true;
    // freeze: everybody but the two involved, 0.5 s after the whistle
    if ((st.phase === 'foul' || st.phase === 'sendoff') && st.tick - r.foulTick > 30) {
      for (let i = 0; i < 22; i++) {
        if (i === 2 || i === 19 || st.players[i].sentOff) continue;
        const p = st.players[i], v = Math.hypot(p.vx, p.vy);
        if (v > r.freezeMaxV) r.freezeMaxV = v;
      }
    }
    if (st.phase === 'foul' || (st.phase !== 'foul' && r.victimAtEnd === undefined)) { const a = st.players[19].act; if (r.victimActs.at(-1) !== a) r.victimActs.push(a); }
    if (st.phase !== 'foul' && r.victimAtEnd === undefined) r.victimAtEnd = st.players[19].act;
    const off = st.players[2];
    if (st.phase === 'sendoff') { r.offRunV = Math.max(r.offRunV, Math.hypot(off.vx, off.vy)); }
    // per-tick displacement (no teleport): every player but a slider / the sent-off one once off the pitch
    for (let i = 0; i < 22; i++) {
      const p = st.players[i], d = Math.hypot(p.x - prev[i][0], p.y - prev[i][1]);
      if (p.act !== 'slide' && !(p.sentOff && (p.x < -2 || p.x > WIDTH + 2)) && d > r.maxStep) { r.maxStep = d; r.maxStepWho = i; }
      prev[i][0] = p.x; prev[i][1] = p.y;
    }
  }
  r.playTick = st.tick;
  r.total_s = (r.playTick - r.foulTick) * DT;
  r.dur = {};
  const order = ['foul', 'sendoff', 'reset', 'freekick', 'penalty', 'play'].filter((k) => r.phases[k] !== undefined);
  for (let k = 0; k + 1 < order.length; k++) r.dur[order[k]] = (r.phases[order[k + 1]] - r.phases[order[k]]) * DT;
  return r;
}

test('staged foul, no card: freeze ≥ 2 s with everyone still, victim down → getup → idle, walk back, free kick (D-U4-game-0)', () => {
  const r = stagedFoul('none');
  assert.equal(r.card, null);
  assert.ok(r.dur.foul >= F.freezeMin_s && r.dur.foul <= F.freezeMin_s + 1, `foul phase ${r.dur.foul.toFixed(2)} s`);
  assert.ok(r.phases.reset && r.phases.freekick, JSON.stringify(r.phases));
  assert.ok(r.freezeMaxV < 0.3, `others stand: max speed ${r.freezeMaxV.toFixed(3)} m/s`);
  assert.deepEqual(r.victimActs.filter((a) => a === 'down' || a === 'getup'), ['down', 'getup'], r.victimActs.join(','));
  assert.equal(r.victimAtEnd, 'idle', 'the victim is up before the walk back');
  assert.ok(r.total_s >= 4 && r.total_s <= 8, `whistle → play ${r.total_s.toFixed(2)} s`);
  assert.ok(r.maxStep < 0.26, `no teleport: max step ${r.maxStep.toFixed(3)} m/tick (player ${r.maxStepWho})`);
  assert.equal(r.st.referee.act === 'point' || r.st.referee.act === 'idle' || r.st.referee.act === 'run', true);
  console.log(`# no card: foul ${r.dur.foul.toFixed(2)} s, reset ${r.dur.reset.toFixed(2)} s, free kick wait ${r.dur.freekick.toFixed(2)} s, total ${r.total_s.toFixed(2)} s, max step ${r.maxStep.toFixed(3)} m`);
});

test('staged foul, yellow: the referee runs to the offender and raises the card within 3 m; total 6–11 s', () => {
  const r = stagedFoul('yellow');
  assert.ok(r.card && r.card.color === 'yellow' && r.card.player === 2, JSON.stringify(r.card));
  assert.ok(r.refOnTargetRun, 'referee act run with target = offender');
  assert.ok(r.dRefAtCard <= 3, `referee ${r.dRefAtCard.toFixed(2)} m from the offender when the card goes up`);
  const cardShown = (r.phases.reset - r.cardTick) * DT;
  assert.ok(cardShown >= D.T.gameplay.referee.cardShow_s - 0.05, `card shown ${cardShown.toFixed(2)} s`);
  assert.ok(r.freezeMaxV < 0.3, `others stand: ${r.freezeMaxV.toFixed(3)} m/s`);
  assert.ok(r.total_s >= 6 && r.total_s <= 11, `whistle → play ${r.total_s.toFixed(2)} s`);
  assert.ok(r.maxStep < 0.26, `no teleport: ${r.maxStep.toFixed(3)} m/tick`);
  assert.equal(r.st.players[2].card, 1);
  console.log(`# yellow: card at ${((r.cardTick - r.foulTick) * DT).toFixed(2)} s (${r.dRefAtCard.toFixed(2)} m), foul ${r.dur.foul.toFixed(2)} s, reset ${r.dur.reset.toFixed(2)} s, total ${r.total_s.toFixed(2)} s`);
});

test('staged foul, red: card within 3 m, then he RUNS off (≥ 6 m/s) and play waits until he is off the pitch', () => {
  const r = stagedFoul('red');
  assert.ok(r.card && r.card.color === 'red', JSON.stringify(r.card));
  assert.ok(r.dRefAtCard <= 3, `${r.dRefAtCard.toFixed(2)} m`);
  assert.ok(r.phases.sendoff > r.cardTick, 'send-off after the card');
  const st = r.st, p = st.players[2];
  assert.equal(p.sentOff, true);
  assert.ok(r.offRunV >= 6, `runs off at ${r.offRunV.toFixed(2)} m/s`);
  assert.ok(r.freezeMaxV < 0.3, `others stand during the card and the send-off: ${r.freezeMaxV.toFixed(3)} m/s`);
  // off the pitch before the walk back starts (phase 'reset')
  assert.ok(p.x < -2 || p.x > WIDTH + 2 || p.y < -2 || p.y > LENGTH + 2, `off: (${p.x.toFixed(1)}, ${p.y.toFixed(1)})`);
  assert.ok(r.maxStep < 0.26, `no teleport: ${r.maxStep.toFixed(3)} m/tick`);
  assert.ok(r.total_s <= 16, `whistle → play ${r.total_s.toFixed(2)} s`);
  console.log(`# red: card ${((r.cardTick - r.foulTick) * DT).toFixed(2)} s, send-off ${r.dur.sendoff.toFixed(2)} s at ${r.offRunV.toFixed(2)} m/s, reset ${r.dur.reset.toFixed(2)} s, total ${r.total_s.toFixed(2)} s`);
});

test('send-off exits: nearest touchline, or beside the goal over the goal line', () => {
  const o = new Float64Array(2);
  exitOf(10, CY, o); assert.deepEqual([o[0], o[1]], [-3, CY]);
  exitOf(WIDTH - 5, CY + 3, o); assert.deepEqual([o[0], o[1]], [WIDTH + 3, CY + 3]);
  exitOf(CX + 1, LENGTH - 8, o); assert.equal(o[1], LENGTH + 3); assert.ok(Math.abs(o[0] - CX) >= 9, 'beside the goal');
});

test('penalty after a staged foul: box cleared on foot, keeper on his line, no teleport', () => {
  // U78: this push is a light one, an indirect free kick since then; here the penalty is what is tested
  const r = stagedFoul('none', { y: LENGTH - 10, indirect: false, setup: { humans: [null, { team: 1 }] } });   // team 0 defends the bottom goal in half 1
  assert.ok(r.phases.penalty, JSON.stringify(r.phases));
  assert.ok(r.maxStep < 0.26, `no teleport: ${r.maxStep.toFixed(3)} m/tick (player ${r.maxStepWho})`);
  assert.ok(r.total_s < 12, `${r.total_s.toFixed(2)} s`);
});

test('staged foul is deterministic and survives clone / FULL keyframe / snapshot mid-sequence', () => {
  const a = stagedFoul('yellow'), b = stagedFoul('yellow');
  assert.equal(hashState(a.st), hashState(b.st));
  // mid-sequence: clone and FULL round trip continue identically
  const T = cardT('red'), { st, sim } = openPlay(T);
  while (st.tick % 6 !== 5) sim.step(st, [null, null]);
  put(st.players[19], CX, CY, Math.PI / 2); giveBall(st, 19); put(st.players[2], CX, CY - 0.9, Math.PI / 2);
  for (let t = 0; t < 12 && st.phase === 'play'; t++) { st.players[2].vy = 12; sim.step(st, [null, null]); }
  for (let t = 0; t < 200; t++) sim.step(st, [null, null]);
  for (const ph of ['foul', 'sendoff', 'reset']) {
    while (st.phase !== ph && st.phase !== 'play') sim.step(st, [null, null]);
    if (st.phase !== ph) continue;
    const c = clone(st), f = decodeFull(encodeFull(st), createMatch(SET())), s2 = createSim(T), s3 = createSim(T);
    for (let t = 0; t < 30; t++) { sim.step(st, [null, null]); s2.step(c, [null, null]); s3.step(f, [null, null]); }
    assert.equal(hashState(c), hashState(st), `clone in ${ph}`);
    assert.equal(hashState(f), hashState(st), `FULL in ${ph}`);
    // the snapshot carries the phase and the awarded kind
    const q = snapshotQuantize(clone(st)), d = createMatch(SET());
    decodeSnapshot(encodeSnapshot(q, null, 1), d, 1);
    assert.equal(d.phase, st.phase); if (st.restart) assert.equal(d.restart.kind, st.restart.kind);
  }
  assert.ok(PHASES.includes('foul') && PHASES.includes('sendoff') && PHASES.includes('reset') && PHASES.length <= 16);
  assert.ok(ACTS.includes('getup') && ACTS.length <= 64);
});

// ---------------------------------------------------------------------------
// Item 3: tap = switch, hold = slide tackle (no ball)
// ---------------------------------------------------------------------------
// U57: these pin the U4 tap / hold scheme, kept with controls.tackleOnB false (the default is now
// B = slide, FIRE = switch on the press; tests/u57-game.test.mjs)
const TLEG = loadData().T; TLEG.gameplay.controls.tackleOnB = false;
function switchScene() {
  const { st, sim } = openPlay(TLEG, { humans: [{ team: 0 }, null] });
  control(st, 0, 5);
  put(st.players[5], CX - 6, CY + 4);                           // ≈ 7.6 m from the ball
  put(st.players[7], CX + 7, CY - 2);                           // nearest team-mate (≈ 3.2 m)
  put(st.players[14], CX + 10, CY - 3, Math.PI);
  giveBall(st, 14);
  return { st, sim };
}
const TAP = D.T.gameplay.controls.tapNoBall_ticks ?? D.T.gameplay.controls.tapMax_ticks;   // U4-fix-game: no-ball threshold

test('tap FIRE (released within tapNoBall_ticks) switches; it never slides', () => {
  for (const held of [1, TAP]) {
    const { st, sim } = switchScene();
    const f = idle(); f[0].fire = true;
    for (let t = 0; t < held; t++) sim.step(st, f);
    assert.equal(st.ctrlOf[0], 5, `no switch while still held (${held} ticks)`);
    sim.step(st, idle());
    assert.equal(st.ctrlOf[0], 7, `released after ${held} ticks → switch`);
    assert.notEqual(st.players[5].act, 'slide'); assert.notEqual(st.players[7].act, 'slide');
  }
});

test('hold FIRE: the slide starts exactly at the threshold tick (no wait for the release), along the stick', () => {
  const { st, sim } = switchScene();
  const f = idle(); f[0].fire = true;
  const p = st.players[5];
  let at = -1;
  for (let t = 1; t <= TAP + 3; t++) { sim.step(st, f); if (p.act === 'slide' && at < 0) at = t; }
  assert.equal(at, TAP + 1, `slide on held tick ${at} (threshold ${TAP})`);
  assert.equal(st.ctrlOf[0], 5, 'no switch');
  // neutral stick, ball within lunge range: at the ball
  const b = st.ball, ang = Math.atan2(b.y - p.y, b.x - p.x);
  assert.ok(Math.abs(Math.atan2(Math.sin(p.actDir - ang), Math.cos(p.actDir - ang))) < 0.6, 'toward the ball');
  // with the stick: along the stick (here straight up)
  const s2 = switchScene(), g = idle(); g[0].fire = true; g[0].mag = 15; g[0].ang = 192;
  for (let t = 0; t <= TAP; t++) s2.sim.step(s2.st, g);
  assert.equal(s2.st.players[5].act, 'slide');
  assert.ok(Math.abs(Math.sin(s2.st.players[5].actDir) + 1) < 1e-9, `slide along the stick (${s2.st.players[5].actDir})`);
  // releasing after the slide does not switch as well
  s2.sim.step(s2.st, idle());
  assert.equal(s2.st.ctrlOf[0], 5);
});

test('hold works far from the ball too (a tackle the player chose), and a ball in the air is headed on the press', () => {
  const { st, sim } = switchScene();
  put(st.players[5], CX - 25, CY + 20);
  const f = idle(); f[0].fire = true;
  for (let t = 0; t <= TAP; t++) sim.step(st, f);
  assert.equal(st.players[5].act, 'slide');
  // header on the press
  const h = switchScene(), b = h.st.ball, p = h.st.players[5];
  b.owner = -1; b.x = p.x + 1; b.y = p.y; b.z = 1.2; b.vx = -2; b.vy = 0; b.vz = 0;
  const g = idle(); g[0].fire = true;
  h.sim.step(h.st, g);
  assert.equal(p.act, 'header', 'header on the press tick');
});

test('U4-fix-game (D-U4-fix-game-1): every tap switches (nearest other mate), never twice within the cooldown', () => {
  const { st, sim } = switchScene();
  const seq = [];
  for (let k = 0; k < 6; k++) {
    const f = idle(); f[0].fire = true;
    sim.step(st, f); sim.step(st, idle());
    for (let t = 0; t < 25; t++) sim.step(st, idle());
    seq.push(st.ctrlOf[0]);
  }
  assert.equal(seq[0], 7);
  for (let k = 1; k < seq.length; k++) assert.notEqual(seq[k], seq[k - 1], `tap ${k} switched (${seq.join(',')})`);
  // two taps 4 ticks apart: only the first switches (cooldown)
  const s2 = switchScene(), f = idle(); f[0].fire = true;
  s2.sim.step(s2.st, f); s2.sim.step(s2.st, idle());
  const c1 = s2.st.ctrlOf[0];
  s2.sim.step(s2.st, idle()); s2.sim.step(s2.st, f); s2.sim.step(s2.st, idle());
  assert.equal(s2.st.ctrlOf[0], c1, 'within cooldown_s: no second switch');
});

test('U4-fix-game (D-U4-fix-game-2): a hold started during his own kick slides once the kick ends', () => {
  const { st, sim } = openPlay(D.T, { humans: [{ team: 0 }, null] });
  control(st, 0, 7); put(st.players[7], CX, CY, -Math.PI / 2); giveBall(st, 7);
  put(st.players[8], CX + 8, CY - 6); put(st.players[14], CX + 3, CY - 6);
  const f = idle(); f[0].fire = true;
  sim.step(st, f); sim.step(st, idle());                       // tap pass
  const p = st.players[7];
  assert.equal(p.act, 'kick');
  let slid = false;
  for (let t = 0; t < 60 && !slid; t++) { sim.step(st, f); if (st.players[7].act === 'slide') slid = true; if (st.ctrlOf[0] !== 7) break; }
  assert.ok(slid || st.ctrlOf[0] !== 7, 'held press after the pass slides');
  if (st.ctrlOf[0] === 7) assert.ok(slid);
});

test('with the ball nothing changed: tap passes, hold drives', () => {
  const { st, sim } = openPlay(D.T, { humans: [{ team: 0 }, null] });
  control(st, 0, 7); put(st.players[7], CX, CY, -Math.PI / 2); giveBall(st, 7);
  put(st.players[8], CX + 8, CY - 6);
  const f = idle(); f[0].fire = true;
  // U9 (D-U9-1): the pass now goes on the press tick (it used to wait for the release)
  const ev = [...sim.step(st, f), ...sim.step(st, idle())];
  assert.ok(ev.some((e) => e.kind === 'kick' && e.type === 'pass'), 'tap → pass');
  assert.notEqual(st.players[7].act, 'slide');
});

// ---------------------------------------------------------------------------
// Item 4: 11 v 11 on every pitch preset
// ---------------------------------------------------------------------------
test('11 v 11 on every pitch preset: 22 players on the pitch at every kick-off and every open-play tick (minus send-offs)', () => {
  const rows = [];
  try {
    for (const pr of PITCH_PRESETS) {
      const name = pr.id;
      const st = createMatch(SET({ seed: 3, halfLength_s: 60, pitchScale: pr.pitchScale })), sim = createSim(D.T);
      let minOn = 99, maxOn = 0, kick = [], ticks = 0;
      while (st.phase !== 'end' && st.tick < 60 * 200) {
        sim.step(st, [null, null]);
        let on = [0, 0], off = 0;
        for (const p of st.players) {
          const inside = p.x >= -2.5 && p.x <= WIDTH + 2.5 && p.y >= -2.5 && p.y <= LENGTH + 2.5;
          if (!p.sentOff && inside) on[p.team]++; else if (p.sentOff) off++;
          assert.ok(!(p.sentOff && p.card !== 2), 'only a red card sends a player off');
        }
        const n = on[0] + on[1];
        if (st.phase === 'play') { ticks++; minOn = Math.min(minOn, n + off); maxOn = Math.max(maxOn, n + off); }
        if (st.phase === 'kickoff' && st.phaseT < DT * 1.5) kick.push(on.join('v'));
      }
      rows.push(`${name}: kick-offs ${kick.join(' ')}, open play ${minOn}–${maxOn} (+ sent off) over ${ticks} ticks, pitch ${WIDTH.toFixed(1)}×${LENGTH.toFixed(1)} m`);
      assert.equal(minOn, 22, name); assert.equal(maxOn, 22, name);
      for (const k of kick) assert.ok(k === '11v11' || k.split('v').every((x) => +x >= 10), `${name} kick-off ${k}`);
    }
  } finally { setPitchScale(PITCH_PRESETS.find((p) => p.id === 'large').pitchScale); }
  console.log('# ' + rows.join('\n# '));
});
