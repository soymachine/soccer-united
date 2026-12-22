// U3-game (owner feedback round 3): control switching (item 3), longer slide
// tackles (5), attackers leave the box while the keeper holds the ball (6),
// keeper dives (7), referee / fouls / cards / send-offs and their net sync (8).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, createInput, inputFromVector, clone, copyInto, hashState, slotOf, REF_ACTS, BALL_FLAGS } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { startSlide } from '../src/game/actions.js';
import { CX, CY, LENGTH, WIDTH, PENALTY_BOX, objInPenaltyBox, defendedEnd } from '../src/game/pitch.js';
import { formationOf } from '../src/game/teams.js';
import {
  SNAPSHOT_BYTES, encodeSnapshot, decodeSnapshot, snapshotQuantize, createSnapMeta, encodeFull, decodeFull, MSG, fullTick,
} from '../src/net/codec.js';
import { createLoopback } from '../src/net/loopback.js';
import { wireLoopback } from '../src/net/sync.js';
import { loadData, matchSetup, makeBot } from './helpers/sim-harness.mjs';

const D = loadData();
const SET = (o = {}) => matchSetup(D.teams, { seed: 5, home: 'ENG', away: 'FRA', halfLength_s: 150, humans: [{ team: 0 }, null], ...o });
const idle = () => [createInput(), createInput()];

/** A match in open play with everyone parked (team 0 low, team 1 high) and no momentum. */
function openPlay(T = D.T, o) {
  const st = createMatch(SET(o)), sim = createSim(T);
  sim.step(st, idle());                       // initMatch
  st.phase = 'play'; st.phaseT = 0; st.restart = null;
  for (const p of st.players) { p.vx = 0; p.vy = 0; p.act = 'idle'; p.actT = 0; }
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function control(st, s, i) { const o = st.ctrlOf[s]; if (o >= 0) st.players[o].ctrl = -1; st.ctrlOf[s] = i; st.players[i].ctrl = s; st.ctl[s].switchT = 1; }
function giveBall(st, i) { const b = st.ball, p = st.players[i]; b.owner = i; b.flags = 0; b.x = p.x + 0.6 * Math.cos(p.face); b.y = p.y + 0.6 * Math.sin(p.face); b.z = 0; b.vx = b.vy = b.vz = 0; }

// ---------------------------------------------------------------------------
// Item 3: switching
// ---------------------------------------------------------------------------
test('switching: no automatic switch while defending (the opponents keep the ball for 3 s)', () => {
  const { st, sim } = openPlay();
  control(st, 0, 5);
  put(st.players[5], CX - 25, CY + 20);                       // far from the ball
  put(st.players[14], CX + 10, CY - 10);                      // team 1 carrier
  giveBall(st, 14);
  const changes = new Set();
  for (let t = 0; t < 180; t++) {
    sim.step(st, idle());
    const b = st.ball;
    if (b.owner >= 0 && st.players[b.owner].team === 0) break;   // we won it: then the carrier rule applies
    changes.add(st.ctrlOf[0]);
  }
  assert.deepEqual([...changes], [5], 'control stayed on the same player');
});

test('switching: FIRE out of tackle reach switches to the team-mate nearest the ball; FIRE again in reach slides', () => {
  // U4 (D-U4-game-1): a TAP switches, a HOLD (past controls.tapMax_ticks) slides — the pre-U57 scheme,
  // kept with controls.tackleOnB false (tests/u57-game.test.mjs covers B = tackle, FIRE = instant switch)
  const TL = loadData().T; TL.gameplay.controls.tackleOnB = false;
  const { st, sim } = openPlay(TL);
  control(st, 0, 5);
  put(st.players[5], CX - 25, CY + 25);
  put(st.players[7], CX + 7, CY - 2);                          // nearest to the ball (≈ 3.5 m)
  put(st.players[14], CX + 10, CY - 3);
  giveBall(st, 14);
  const inp = idle(); inp[0].fire = true;
  sim.step(st, inp); sim.step(st, idle());                     // tap: press, release
  assert.equal(st.ctrlOf[0], 7, 'switched to the nearest team-mate');
  assert.notEqual(st.players[5].act, 'slide');
  const rel = idle();
  for (let t = 0; t < 20; t++) sim.step(st, rel);             // past the switch cooldown
  put(st.players[14], CX + 10, CY - 3); giveBall(st, 14);
  const b = st.ball, p = st.players[7];
  assert.ok(Math.hypot(b.x - p.x, b.y - p.y) <= D.T.gameplay.controls.slideTriggerDist_m, 'in reach');
  const f = idle(); f[0].fire = true;
  for (let t = 0; t < (D.T.gameplay.controls.tapNoBall_ticks ?? D.T.gameplay.controls.tapMax_ticks) + 1 && p.act !== 'slide'; t++) sim.step(st, f);
  assert.equal(st.ctrlOf[0], 7);
  assert.equal(p.act, 'slide', 'FIRE held in tackle reach slides');
});

test('switching: a team-mate who gains the ball gets control at once (the only automatic switch)', () => {
  const { st, sim } = openPlay();
  control(st, 0, 5);
  put(st.players[5], CX - 25, CY + 25);
  put(st.players[8], CX + 5, CY);
  giveBall(st, 8);
  sim.step(st, idle());
  assert.equal(st.ctrlOf[0], 8);
});

test('switching: no flip-flop — a full match with a passive human slot switches only to our carriers (and, U54, to the mate winning a loose ball)', () => {
  const st = createMatch(SET({ seed: 9 })), sim = createSim(D.T), inp = idle();
  const dbg = [];
  let prev = st.ctrlOf[0], switches = 0, bad = 0, flips = 0;
  const hist = [];
  while (st.phase !== 'end' && st.tick < 60 * 120) {
    const ownerBefore = st.ball.owner;
    const evs = sim.step(st, inp);
    const c = st.ctrlOf[0];
    if (c !== prev) {
      switches++;
      // U6 (D-U6-game-1, owner): a human kick to a team-mate hands control to the receiver in the kick tick
      if (evs.some((e) => e.kind === 'kick' && e.by === prev && e.to === c)) { hist.push([st.tick, prev, c]); prev = c; continue; }
      // (U3-fix-game) the carrier may lose the ball again in the same tick (a steal / foul after
      // the switch): the switch went to the ball owner at the start of the tick
      const b = st.ball, toCarrier = b.owner === c || ownerBefore === c, taker = st.restart && st.restart.takerId === c;
      // U54 (D-U54-3): a loose ball our mate wins within switching.looseTake_s (this tick's time to ball) is his
      const loose = ownerBefore < 0 && sim.ttb[c] <= D.T.ai.switching.looseTake_s + 1e-9;
      if (!toCarrier && !taker && !loose && prev % 11 !== 0 && st.phase !== 'sendoff') { bad++; dbg.push([st.tick, prev, c, b.owner, ownerBefore, st.phase]); }     // only the keeper (after his release) may hand control to a non-carrier
      hist.push([st.tick, prev, c]);
      const k = hist.length;
      // A → B → A within 0.5 s, unless the way back is to our ball carrier (B lost it and A won it
      // back: the carrier rule; U3-fix-game, as tools/qa/u3-player-critic-sim.mjs)
      if (k >= 2 && hist[k - 2][1] === c && st.tick - hist[k - 2][0] < 30 && !toCarrier) flips++;
      prev = c;
    }
  }
  assert.ok(switches > 3, `${switches} switches`);
  assert.equal(bad, 0, 'every automatic switch went to our ball carrier / taker / loose-ball winner ' + JSON.stringify(dbg));
  assert.equal(flips, 0, 'no A→B→A within 0.5 s');
});

// ---------------------------------------------------------------------------
// Item 5: slide distance
// ---------------------------------------------------------------------------
function slideDist(T, v0) {
  const { st, sim } = openPlay(T);
  for (const p of st.players) put(p, 2 + (p.id % 11) * 3, p.id < 11 ? LENGTH - 5 : 5);
  st.ball.x = CX; st.ball.y = CY + 40; st.ball.owner = -1;
  const p = st.players[6];
  put(p, CX, CY); p.vx = v0; p.face = 0;
  startSlide(sim, st, 6, 0);
  const x0 = p.x;
  for (let t = 0; t < 120 && (p.act === 'slide' || p.act === 'down'); t++) sim.step(st, idle());
  return p.x - x0;
}

test('slide tackle travels ~1.6–2.4× further than U2 (owner item 5; U7: longer again)', () => {
  const U2 = structuredClone(D.raw.gameplay);
  U2.tackle.slideBoost_mps = 3; U2.tackle.slideDecel_mps2 = 18;
  const T2 = loadData().T; T2.gameplay.tackle.slideBoost_mps = 3; T2.gameplay.tackle.slideDecel_mps2 = 18;
  const run = [slideDist(T2, 8.5), slideDist(D.T, 8.5)], still = [slideDist(T2, 0), slideDist(D.T, 0)];
  const ratio = run[1] / run[0];
  assert.ok(ratio >= 1.6 && ratio <= 2.4, `running slide ${run[0].toFixed(2)} → ${run[1].toFixed(2)} m (×${ratio.toFixed(2)})`);
  assert.ok(still[1] / still[0] >= 1.6, `standing slide ${still[0].toFixed(2)} → ${still[1].toFixed(2)} m`);
});

// ---------------------------------------------------------------------------
// Item 6: attackers leave the box while the keeper holds the ball
// ---------------------------------------------------------------------------
test('keeper holding the ball: every attacker is out of the box within 3 s and stays out until the release', () => {
  const { st, sim } = openPlay(D.T, { humans: [{ team: 0 }, null] });
  const end = defendedEnd(1, 1);                         // team 1's keeper (index 11) defends end 0 in half 1
  const gk = st.players[11];
  put(gk, CX, 6);
  // five attackers in the box, the human one pushing toward the goal
  const att = [6, 7, 8, 9, 10];
  att.forEach((j, k) => put(st.players[j], CX - 12 + k * 6, 4 + k * 2.5));
  control(st, 0, 9);
  const b = st.ball; b.owner = 11; b.flags = BALL_FLAGS.HELD; st.aux.holdT = 0; gk.act = 'hold';
  const inp = idle(); inputFromVector(0, -1, false, false, inp[0]);   // stick toward the goal (y = 0)
  let outAt = -1, reentered = 0;
  for (let t = 0; t < 60 * 6 && st.ball.owner === 11 && (st.ball.flags & BALL_FLAGS.HELD); t++) {
    sim.step(st, inp);
    const inside = att.filter((j) => objInPenaltyBox(st.players[j], end)).length;
    if (inside === 0 && outAt < 0) outAt = t;
    if (outAt >= 0 && inside > 0) reentered++;
  }
  assert.ok(outAt >= 0 && outAt <= 180, `box clear after ${outAt} ticks`);
  assert.equal(reentered, 0, 'nobody walked back in while the keeper held the ball');
  assert.ok(st.ball.owner !== 11 || !(st.ball.flags & BALL_FLAGS.HELD), 'the keeper released the ball');
});

// ---------------------------------------------------------------------------
// Item 7: keeper probe (every 3rd case of tools/qa/u3-keeper-probe.mjs)
// ---------------------------------------------------------------------------
test('keeper probe: no weird dives (wide, slow, reachable, wrong way, passed, early, repeat, own)', async () => {
  const P = await import('../tools/qa/u3-keeper-probe.mjs');
  // U57: the probe kicks at fixed speeds; the CPU follow-up shot after a rebound is 35 % faster with
  // kicks.shot.powerMul (roller-183 / square-243 then conceded on the second shot), so pin 1 here
  const PT = loadData(); PT.T.gameplay.kicks.shot.powerMul = 1; PT.T.gameplay.kicks.header.powerMul = 1;
  const cases = P.buildCases().filter((c, k) => k % 3 === 0);
  const weird = [];
  let dived = 0;
  for (const c of cases) {
    const w = P.runCase(PT.T, D.teams, c, true), n = P.runCase(PT.T, D.teams, c, false);
    if (w.dives.length) dived++;
    const f = Object.keys(P.classify(PT.T, c, w, n));
    if (w.dives.some((d) => d.kick > 70)) continue;   // U65: a CPU follow-up shot after the probed kick (tick 61) is another play
    if (f.length) weird.push(`${c.id}: ${f.join(',')}`);
  }
  // U6 (D-U6-game-5): was 5; with the g 13 ball shot-18 (19 m/s, low) is reached without a dive.
  // KEEPER-DIVE (D-KD-1): was 4; shot-24 / shot-33 (19 m/s, low, far corner) are now met standing: he
  // shuffles to the predicted crossing (drag included) and gets there in time (full probe: 31 dives vs 32)
  assert.ok(dived >= 2, `${dived} cases with a dive`);
  assert.deepEqual(weird, []);
});

// ---------------------------------------------------------------------------
// Item 8: referee, fouls, cards, send-offs
// ---------------------------------------------------------------------------
test('fouls and cards happen in normal AI play (4 matches)', () => {
  let fouls = 0, cards = 0, refActs = new Set();
  for (let k = 0; k < 4; k++) {
    const st = createMatch(matchSetup(D.teams, { seed: 21 + k, home: 'BRA', away: 'GER', halfLength_s: 150, humans: [null, null] })), sim = createSim(D.T);
    while (st.phase !== 'end') {
      for (const e of sim.step(st, [null, null])) { if (e.kind === 'foul') fouls++; if (e.kind === 'card') { cards++; assert.ok(['reckless', 'tactical', 'dogso', 'serious', 'second'].includes(e.why)); } }
      refActs.add(st.referee.act);
      const r = st.referee;
      assert.ok(r.x > -1 && r.x < 200 && r.y > 0 && r.y < LENGTH, 'referee on the pitch');
    }
  }
  assert.ok(fouls >= 8, `${fouls} fouls in 4 matches`);
  assert.ok(cards >= 1, `${cards} cards`);
  for (const a of ['run', 'whistle', 'point']) assert.ok(refActs.has(a), `referee act ${a}`);
});

/** T where any charge from behind is a foul worth a red card (and no steal comes first). */
function redT() {
  const T = loadData().T;
  T.gameplay.tackle.chBase = 1; T.gameplay.tackle.redSeverity = -10; T.gameplay.tackle.yellowSeverity = -20;
  T.gameplay.tackle.autoStealClamp = [0, 0];
  return T;
}
/** U3-fix-game: a standing challenge is only a foul when the challenger charges in (tackle.chMinClosing_mps). */
function charge(p) { p.vx = 0; p.vy = 12; }
/** Step until the next tick is an autoSteal / challenge tick (every tackle.autoStealInterval_s = 6 ticks). */
function alignSteal(st, sim, inp) { while (st.tick % 6 !== 5) sim.step(st, inp); }

test('red card: the fouler is sent off and walks off, his team plays 10 with a full back line, the referee shows red', () => {
  const T = redT();
  const { st, sim } = openPlay(T, { humans: [null, null] });
  const fouler = 2;                                            // team 0 DF slot 2
  alignSteal(st, sim, [null, null]);
  put(st.players[19], CX, CY, Math.PI / 2);                    // team 1 carrier facing down
  giveBall(st, 19);
  put(st.players[fouler], CX, CY - 0.9, Math.PI / 2);          // right behind him
  let card = null, foul = null;
  for (let t = 0; t < 12 && !foul; t++) { charge(st.players[fouler]); for (const e of sim.step(st, [null, null])) { if (e.kind === 'card') card = { ...e }; if (e.kind === 'foul') foul = { ...e }; } }
  assert.ok(foul && foul.by === fouler && typeof foul.x === 'number', 'foul event with the spot');
  // U4 (D-U4-game-0): the referee whistles, runs to him and only then raises the card
  assert.equal(st.phase, 'foul');
  assert.equal(st.referee.act, 'whistle'); assert.equal(st.referee.target, fouler);
  const seen = new Set();
  for (let t = 0; t < 60 * 10 && !card; t++) { for (const e of sim.step(st, [null, null])) if (e.kind === 'card') card = { ...e }; seen.add(st.referee.act); }
  assert.ok(card && card.player === fouler && card.color === 'red' && card.team === 0, JSON.stringify(card));
  assert.ok(seen.has('run'), [...seen].join(','));
  assert.equal(st.referee.act, 'red');
  const p = st.players[fouler];
  assert.equal(p.card, 2); assert.equal(st.aux.red0, 1);
  for (let t = 0; t < 60 * 10 && st.phase !== 'sendoff'; t++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'sendoff'); assert.equal(p.sentOff, true);
  // formation: the slot-10 forward dropped into the vacant DF slot; 4 DF, 4 MF, 1 FW remain
  assert.equal(slotOf(st, 10), 2);
  const roles = { DF: 0, MF: 0, FW: 0 };
  for (let j = 1; j < 11; j++) if (!st.players[j].sentOff) roles[st.players[j].role]++;
  const F = formationOf(T, st.form[0]).slots.slice(1);
  assert.equal(roles.DF, F.filter((s) => s.role === 'DF').length, JSON.stringify(roles));
  assert.equal(roles.DF + roles.MF + roles.FW, 9 + 0);         // 9 outfield + keeper = 10 players
  // he walks off and the 10 play on (no further cards: the red-for-everything tuning is reset)
  T.gameplay.tackle.redSeverity = 99; T.gameplay.tackle.yellowSeverity = 99; T.gameplay.cards.dogsoDist_m = 0;
  for (let t = 0; t < 60 * 30; t++) sim.step(st, [null, null]);
  assert.ok(p.x < -2 || p.x > WIDTH + 2 || p.y < -2 || p.y > LENGTH + 2, `sent-off player off the pitch (${p.x.toFixed(1)}, ${p.y.toFixed(1)})`);
  let onPitch = 0;
  for (let j = 0; j < 11; j++) { const q = st.players[j]; if (!q.sentOff && q.x > -1 && q.x < 200) onPitch++; }
  assert.equal(onPitch, 10);
});

test('second yellow is a red (why "second")', () => {
  const T = loadData().T;
  T.gameplay.tackle.chBase = 1; T.gameplay.tackle.yellowSeverity = -10; T.gameplay.tackle.redSeverity = 99;
  T.gameplay.tackle.autoStealClamp = [0, 0];
  T.gameplay.cards.dogsoDist_m = 0;
  const { st, sim } = openPlay(T, { humans: [null, null] });
  st.players[3].card = 1;                                      // already booked
  alignSteal(st, sim, [null, null]);
  put(st.players[19], CX, CY, Math.PI / 2); giveBall(st, 19);
  put(st.players[3], CX, CY - 0.9, Math.PI / 2);
  let card = null;
  for (let t = 0; t < 12 && st.phase === 'play'; t++) { charge(st.players[3]); sim.step(st, [null, null]); }
  for (let t = 0; t < 60 * 20 && st.phase !== 'freekick'; t++) for (const e of sim.step(st, [null, null])) if (e.kind === 'card') card = { ...e };
  assert.ok(card && card.color === 'red' && card.why === 'second', JSON.stringify(card));
  assert.equal(st.players[3].sentOff, true);
});

// ---------------------------------------------------------------------------
// Determinism + net
// ---------------------------------------------------------------------------
test('referee state is deterministic, hashed, and survives clone / copyInto', () => {
  const run = () => { const st = createMatch(SET({ humans: [null, null], seed: 33 })), sim = createSim(D.T); for (let t = 0; t < 1500; t++) sim.step(st, [null, null]); return st; };
  const a = run(), b = run();
  assert.equal(hashState(a), hashState(b));
  const c = clone(a); assert.equal(hashState(c), hashState(a));
  assert.deepEqual(c.referee, a.referee);
  const d = createMatch(SET()); copyInto(d, a); assert.equal(hashState(d), hashState(a));
  a.referee.x += 1; assert.notEqual(hashState(a), hashState(c), 'the referee is in the hash');
});

test('codec: snapshot stays 215 B and carries the referee exactly; FULL v3 carries referee + card stats', () => {
  const T = redT();
  const { st, sim } = openPlay(T, { humans: [{ team: 0 }, { team: 1 }] });
  alignSteal(st, sim, idle());
  put(st.players[19], CX, CY, Math.PI / 2); giveBall(st, 19); put(st.players[2], CX, CY - 0.9, Math.PI / 2);
  for (let t = 0; t < 12 && st.phase === 'play'; t++) { charge(st.players[2]); sim.step(st, idle()); }
  for (let t = 0; t < 60 * 10 && st.referee.act !== 'red'; t++) sim.step(st, idle());   // U4: raised after the run to him
  for (let t = 0; t < 20; t++) sim.step(st, idle());
  assert.ok(['red', 'whistle'].includes(st.referee.act), st.referee.act);
  const q = clone(st); snapshotQuantize(q);
  const meta = createSnapMeta(); meta.hostInput = { ang: 200, mag: 15, fire: true, fire2: true };
  const bytes = encodeSnapshot(q, meta, 1);
  assert.equal(bytes.byteLength, SNAPSHOT_BYTES); assert.equal(SNAPSHOT_BYTES, 215);
  const out = createMatch(SET()), m2 = createSnapMeta();
  decodeSnapshot(bytes, out, 1, m2);
  for (const k of ['x', 'y', 'face', 'act', 'actT', 'target']) assert.equal(out.referee[k], q.referee[k], k);
  assert.deepEqual(m2.hostInput, meta.hostInput, 'host input bits intact');
  for (let i = 0; i < 22; i++) {
    assert.equal(out.players[i].act, q.players[i].act); assert.equal(out.players[i].card, q.players[i].card);
    assert.equal(out.players[i].sentOff, q.players[i].sentOff); assert.equal(out.players[i].ctrl, q.players[i].ctrl);
  }
  const full = encodeFull(st), back = decodeFull(full, createMatch(SET()));
  assert.equal(full[1], 14, 'FULL v14 (U67: set plays; v13 U66: zones; v12 U65: attributes in tenths; v11 U16/R1: + player skill / skCd, ctl prevSpr / sprT / sprA; v10 U11: + ctl gk / prevGk / gkH bits; v9 U10: + player sprint energy spr; v8 U9: + ctl loftT / thruT / prevThru / assist / asOwn / tx / ty; v7 U7: + ctl.shootT / lockK; v6 U6: + per-player instructions, ball options, substitutions; v5 U5: + tactics, duties, 10 attributes)');
  assert.equal(hashState(back), hashState(st));
  assert.deepEqual(back.referee, st.referee);
  assert.equal(back.aux.red0, 1);
});

test('loopback host + guest with a red card: guest gets the card event, the sent-off flag and the referee; keyframes match', () => {
  const T = loadData().T;
  T.gameplay.tackle.chBase = 0.9; T.gameplay.tackle.yellowSeverity = 0.2; T.gameplay.tackle.redSeverity = 1.0;
  const setup = matchSetup(D.teams, { seed: 8,   /* U65: seed 5 draws none with the bigger goal and attributes in tenths (7, 8, 10, 13, 14 do); U57: seed 11 draws none after the bot tackles with B (5, 7, 8, 10, 13 do); U55: seed 10 draws none after the low-block line and its attack (5, 6, 11, 13, 14 do); U54: seed 9 draws none after the CPU turbo / loose-ball hand-over (5, 6, 10-12 do); U24: seed 7 draws none after the human pass / throw-in changes (5, 6, 9-11 do); U15: seed 6 draws none after the U15 AI roles (5, 7–11 do); U9: seed 5 draws none with the SHOOT-bar test bot; U4-fix-game: seed 3 drew no red after the tap/hold and foul-sequence tuning; U5b-game: seed 4 draws none after the U5b AI tuning (seeds 5–8 do) */ home: 'BRA', away: 'SCO', humans: [{ team: 0 }, { team: 1 }], halfLength_s: 150 });
  const hostState = createMatch(setup);
  const link = createLoopback({ latencyMs: 60, jitterMs: 10, loss: 0.03, seed: 7 });
  const { host, guest } = wireLoopback(link, { T, state: hostState, sim: createSim(T) },
    { T, state: createMatch(setup), sim: createSim(T), now: () => link.now });
  const scratch = createMatch(setup), hostHash = new Map(), recv = link.b.onmessage;
  let checks = 0, mism = 0;
  link.b.onmessage = (ch, d) => {
    if (typeof d !== 'string' && d[0] === MSG.FULL) { const h = hostHash.get(fullTick(d)); if (h !== undefined) { checks++; if (hashState(decodeFull(d, scratch)) !== h) mism++; } }
    recv(ch, d);
  };
  const hb = makeBot(0), gb = makeBot(1), TICK = 1000 / 60;
  let t = 0;
  for (let k = 0; k < 60 * 90 && !(hostState.aux.red0 + hostState.aux.red1 > 0 && k > 0 && hostState.referee.act === 'point'); k++) {
    t += TICK; link.advance(t); host.tick(hb(hostState), t); hostHash.set(hostState.tick, hashState(hostState));
    link.advance(t); guest.frame(t, guest.started ? gb(guest.view) : createInput());
  }
  for (let k = 0; k < 120; k++) { t += TICK; link.advance(t); host.tick(hb(hostState), t); hostHash.set(hostState.tick, hashState(hostState)); link.advance(t); guest.frame(t, createInput()); }
  const reds = hostState.players.filter((p) => p.sentOff).map((p) => p.id);
  assert.ok(reds.length >= 1, 'a red card happened on the host');
  assert.ok(guest.events.some((e) => e.kind === 'card' && e.color === 'red' && reds.includes(e.player)), 'card event reached the guest');
  for (const i of reds) assert.equal(guest.view.players[i].sentOff, true, `guest sees ${i} sent off`);
  assert.ok(Math.hypot(guest.view.referee.x - hostState.referee.x, guest.view.referee.y - hostState.referee.y) < 3, 'guest referee near the host referee');
  assert.ok(REF_ACTS.includes(guest.view.referee.act));
  assert.ok(checks > 10, `${checks} keyframe checks`); assert.equal(mism, 0, 'FULL keyframes match the host');
});
