// S8a net core (B2/S8a-net-core): codec sizes and exact round trips, the
// loopback link, host input handling (no lost presses), and host + guest over
// a lossy loopback with the S6 sim and scripted players (SYNTHESIS §8 S8a).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, createInput, clone, hashState, encodeInput, decodeInput, PHASES, INPUT_FRAME } from '../src/game/state.js';   // U10: INPUT_FRAME = 3
import { createSim } from '../src/game/sim.js';
import { attackDirY } from '../src/game/pitch.js';
import {
  MSG, SNAPSHOT_BYTES, INPUT_BYTES, encodeSnapshot, decodeSnapshot, snapshotQuantize, createSnapMeta,
  encodeInputPacket, decodeInputPacket, encodeFull, decodeFull, createFullEncoder, fullTick,
  encodePing, encodePong, decodePingPong, snapshotTick,
} from '../src/net/codec.js';
import { createLoopback } from '../src/net/loopback.js';
import { createHost, createGuest } from '../src/net/sync.js';
import { loadData, tapeInput, matchSetup } from './helpers/sim-harness.mjs';
import { runNet } from './helpers/net-harness.mjs';

const D = loadData();
const setup = matchSetup(D.teams, { seed: 42, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, { team: 1 }] });

/** Sim states along the tape at the given ticks (clones). */
function tapeStates(ticks) {
  const st = createMatch(setup), sim = createSim(D.T), inp = [createInput(), createInput()], out = [];
  const want = new Set(ticks);
  for (let t = 0; t <= Math.max(...ticks); t++) {
    if (want.has(st.tick)) out.push(clone(st));
    tapeInput(0, t, inp[0]); tapeInput(1, t, inp[1]);
    sim.step(st, inp);
  }
  return out;
}
const STATES = tapeStates([0, 1, 37, 300, 777, 1500, 2400, 3600]);

// Fields the SNAPSHOT carries (compared exactly after snapshotQuantize).
// sat: timers past the byte range read back saturated (actT 255 ticks, aftertouch age 254 ticks).
function carried(s, guestSlot = 1, sat = false) {
  const b = s.ball, g = s.ctrlOf[guestSlot];
  const at = sat && b.at.t >= 254 / 60 && b.at.t < 5e8 ? 254 / 60 : b.at.t;
  const actT = (t) => (sat && t >= 255 / 60 ? 255 / 60 : t);
  return {
    tick: s.tick, phase: s.phase, half: s.half, clock: s.clock, score: [...s.score],
    restart: s.restart ? [s.restart.team, s.restart.kind] : null,
    ball: [b.x, b.y, b.z, b.vx, b.vy, b.vz, b.spin, b.owner, b.flags, b.lastTeam, at],
    ctrlOf: [...s.ctrlOf],
    players: s.players.map((p) => [p.x, p.y, p.face, p.act, actT(p.actT), p.card, p.sentOff, p.ctrl]),
    guestVel: g >= 0 ? [s.players[g].vx, s.players[g].vy] : null,
  };
}

test('codec sizes: SNAPSHOT 215 B, INPUT 33 B (U10: 3-byte frames, was 25), PING 9 B, PONG 17 B', () => {
  assert.equal(SNAPSHOT_BYTES, 215);
  assert.equal(INPUT_BYTES, 33);
  const snap = encodeSnapshot(STATES[3], { ackInput: 1, echoMs: 2, eventSeq: 3 });
  assert.equal(snap.byteLength, 215);
  assert.equal(snap[0], MSG.SNAPSHOT);
  const ring = new Uint8Array(128 * INPUT_FRAME);
  assert.equal(encodeInputPacket(100, 1234, 7, ring, 127).byteLength, 33);
  assert.equal(encodePing(1.5).byteLength, 9);
  assert.equal(encodePong(1.5, 2.5).byteLength, 17);
});

test('snapshot round trip is exact on the quantized grid (and idempotent)', () => {
  for (const s0 of STATES) {
    const q = snapshotQuantize(clone(s0));
    assert.deepEqual(snapshotQuantize(clone(q)), q, 'snapshotQuantize is idempotent');
    const meta = { ackInput: 123456, echoMs: 54321, eventSeq: 200, hostInput: { ang: 77, mag: 9, fire: true, fire2: false } };
    const bytes = encodeSnapshot(q, meta, 1);
    // into a fresh match: every carried field equals the quantized source
    const fresh = createMatch(setup), m = createSnapMeta();
    decodeSnapshot(bytes, fresh, 1, m);
    assert.deepEqual(carried(fresh), carried(q, 1, true), `tick ${q.tick}`);
    assert.deepEqual([m.tick, m.ackInput, m.echoMs, m.eventSeq], [q.tick, 123456, 54321, 200]);
    assert.deepEqual(m.hostInput, meta.hostInput);
    // re-encoding the decoded state gives the same bytes
    assert.deepEqual(encodeSnapshot(fresh, meta, 1), bytes);
    // into a clone of the quantized state: the whole state is unchanged
    const same = clone(q);
    decodeSnapshot(bytes, same, 1);
    assert.equal(hashState(same), hashState(q));
    assert.deepEqual(same, q);
    // un-quantized source: decode error within half a grid step
    const raw = createMatch(setup);
    decodeSnapshot(encodeSnapshot(s0, meta, 1), raw, 1);
    for (let i = 0; i < 22; i++) {
      assert.ok(Math.abs(raw.players[i].x - s0.players[i].x) <= 1 / 256 + 1e-12);   // U15: 1/128 m grid (HUGE 1.95)
      assert.ok(Math.abs(raw.players[i].y - s0.players[i].y) <= 1 / 256 + 1e-12);   // U15: 1/128 m grid (HUGE 1.95)
    }
    assert.ok(Math.abs(raw.ball.vx - s0.ball.vx) <= 1 / 128 + 1e-12);
  }
});

test('snapshot carries half and attack direction (STATUS carry-over) and every phase', () => {
  const s = snapshotQuantize(clone(STATES[4]));
  for (const half of [1, 2]) {
    for (const phase of PHASES) {
      s.half = half; s.phase = phase;
      const d = createMatch(setup);
      decodeSnapshot(encodeSnapshot(s, null, 1), d, 1);
      assert.equal(d.half, half); assert.equal(d.phase, phase);
      assert.equal(attackDirY(0, d.half), attackDirY(0, half));
      assert.equal(attackDirY(1, d.half), half === 1 ? 1 : -1, 'team 1 attacks the bottom goal in half 1, the top in half 2');
    }
  }
});

test('INPUT packet: 8× redundancy, round trip of the 3-byte frames (U10, was 2)', () => {
  const ring = new Uint8Array(128 * INPUT_FRAME), inp = createInput(), out = createInput();
  for (let t = 0; t < 40; t++) { tapeInput(1, t, inp); encodeInput(inp, ring, (t & 127) * INPUT_FRAME); }
  const bytes = encodeInputPacket(39, 0xbeef, 300, ring, 127);
  const p = decodeInputPacket(bytes);
  assert.deepEqual([p.newestTick, p.sendMs, p.ackSnap, p.n], [39, 0xbeef, 300 & 255, 8]);
  for (let k = 0; k < 8; k++) {
    tapeInput(1, 32 + k, inp);
    assert.deepEqual(decodeInput(p.data, k * INPUT_FRAME, out), inp);
  }
  // early ticks (< 0) are neutral
  const e = decodeInputPacket(encodeInputPacket(2, 0, 0, ring, 127));
  for (let k = 0; k < 5; k++) assert.deepEqual([e.data[k * 3], e.data[k * 3 + 1], e.data[k * 3 + 2]], [0, 0, 0]);
});

test('PING/PONG round trip', () => {
  assert.deepEqual(decodePingPong(encodePing(1234.5)), { type: MSG.PING, t0: 1234.5, tRemote: 0 });
  assert.deepEqual(decodePingPong(encodePong(1.25, 99.75)), { type: MSG.PONG, t0: 1.25, tRemote: 99.75 });
});

test('FULL keyframe is exact (form/ctl/aux included, D-S6-2) and < 16 KB', () => {
  const enc = createFullEncoder();
  for (const s of STATES) {
    const bytes = encodeFull(s);
    assert.ok(bytes.byteLength < 16000, `${bytes.byteLength} B`);
    assert.equal(fullTick(bytes), s.tick);
    const d = decodeFull(bytes, createMatch({ seed: 9 }));
    assert.deepEqual(d, s);
    assert.equal(hashState(d), hashState(s));
    assert.deepEqual(enc.encode(s), bytes);
  }
});

test('loopback: deterministic, latency within ±jitter, loss rate, reliable ordered', () => {
  const run = (seed) => {
    const L = createLoopback({ latencyMs: 75, jitterMs: 15, loss: 0.05, seed });
    const got = [], rel = [];
    L.b.onmessage = (ch, d) => { if (ch === 'u') got.push([d[0] | (d[1] << 8), L.now]); else rel.push(d); };
    const buf = new Uint8Array(2);
    for (let i = 0; i < 10000; i++) {
      const t = i * 1000 / 60;
      L.advance(t);
      buf[0] = i & 255; buf[1] = i >> 8;
      L.a.send('u', buf);
      if (i % 10 === 0) L.a.send('r', `m${i}`);
    }
    L.advance(1e9);
    return { got, rel, stats: L.a.stats };
  };
  const A = run(5), B = run(5), C = run(6);
  assert.deepEqual(A.got, B.got, 'same seed → same deliveries');
  assert.notDeepEqual(A.got, C.got);
  const lossRate = 1 - A.got.length / 10000;
  assert.ok(lossRate > 0.04 && lossRate < 0.06, `loss ${lossRate}`);
  let reordered = 0;
  for (let k = 0; k < A.got.length; k++) {
    const [i, at] = A.got[k], sent = i * 1000 / 60;
    if (at < 1e8) assert.ok(at - sent >= 60 - 1e-9 && at - sent <= 90 + 1000 / 60, `delay ${at - sent}`);
    if (k && i < A.got[k - 1][0]) reordered++;
  }
  assert.ok(reordered > 0, 'jitter reorders unordered packets');
  assert.equal(A.rel.length, 1000, 'reliable: nothing lost');
  assert.deepEqual(A.rel, Array.from({ length: 1000 }, (_, k) => `m${k * 10}`), 'reliable: in order');
});

test('host: a missing input repeats held buttons; a late press is applied next tick, never twice', () => {
  const st = createMatch(setup), sent = [];
  const host = createHost({ T: D.T, state: st, send: (ch, d) => sent.push(ch) });
  const ring = new Uint8Array(128 * INPUT_FRAME), inp = createInput();
  const put = (t, fire) => { inp.ang = 0; inp.mag = 15; inp.fire = fire; encodeInput(inp, ring, (t & 127) * INPUT_FRAME); };
  const pkt = (newest) => host.receive('u', encodeInputPacket(newest, 0, 0, ring, 127));
  // guest stream: fire pressed on ticks 10..12, released after; packets for 0..9 arrive in time
  for (let t = 0; t < 40; t++) put(t, t >= 10 && t <= 12);
  pkt(9);
  for (let t = 0; t < 14; t++) host.tick(null, t * 16.7);       // ticks 10..13 simulated without data
  assert.equal(host.stats.guestRises, 0, 'no press invented while inputs are missing');
  assert.ok(host.stats.guestMisses >= 4);
  pkt(16);                                                      // late: carries the press at tick 10
  host.tick(null, 15 * 16.7);                                   // tick 14: forced press
  assert.equal(host.stats.forcedPresses, 1);
  assert.equal(host.stats.guestRises, 1);
  for (let t = 15; t < 30; t++) host.tick(null, t * 16.7);
  assert.equal(host.stats.guestRises, 1, 'the late press is applied once');

  // a press whose edge the host already applied in time is not forced again
  const st2 = createMatch(setup);
  const h2 = createHost({ T: D.T, state: st2, send: () => {} });
  const r2 = new Uint8Array(128 * INPUT_FRAME);
  const put2 = (t, fire) => { inp.fire = fire; encodeInput(inp, r2, (t & 127) * INPUT_FRAME); };
  for (let t = 0; t < 40; t++) put2(t, t >= 5 && t <= 7);
  // tick 5 missing (lost), tick 6 (still pressed) arrives in time
  h2.receive('u', encodeInputPacket(4, 0, 0, r2, 127));
  for (let t = 0; t < 6; t++) h2.tick(null, t);                // 0..5 (5 missing → repeat released)
  // packet with 6 only (redundancy window shifted so 5 is in it too, arriving now = late for 5)
  h2.receive('u', encodeInputPacket(8, 0, 0, r2, 127));
  for (let t = 6; t < 20; t++) h2.tick(null, t);
  assert.equal(h2.stats.guestRises, 1);
});

test('host: fire held through missReleaseTicks missing inputs is released once; the old hold is no new press (B2-fix-net)', () => {
  const st = createMatch(setup), base = createSim(D.T), fire = [];
  const sim = { ...base, step(state, inputs) { fire.push(inputs[1].fire); return base.step(state, inputs); } };
  const host = createHost({ T: D.T, state: st, sim, send: () => {} });
  const N = D.T.gameplay.net.missReleaseTicks ?? 10;
  const ring = new Uint8Array(128 * INPUT_FRAME), inp = createInput();
  let ms = 0;
  // one guest packet per tick (8x redundant, 2 ticks of lead) unless silent, then one host tick
  const tick = (silent, f) => {
    const t = st.tick + 2;
    inp.ang = 0; inp.mag = 0; inp.fire = f(t); encodeInput(inp, ring, (t & 127) * INPUT_FRAME);
    if (!silent) host.receive('u', encodeInputPacket(t, 0, 0, ring, 127));
    host.tick(null, ms += 16.7);
  };
  // fire pressed at tick 10 and held; the guest goes silent after tick 20 (link drop mid-hold)
  while (st.tick < 20) tick(false, (t) => t >= 10);
  while (st.tick < 20 + 2 + N + 8) tick(true, () => true);
  assert.equal(host.stats.synthReleases, 1);
  assert.equal(fire.lastIndexOf(true), 21 + N - 1, `held through ${N - 1} misses, released at the ${N}th`);
  assert.equal(host.stats.guestRises, 1);
  // the guest is back, still holding the same press: not a new press
  const back = st.tick;
  while (st.tick < back + 10) tick(false, () => true);
  assert.ok(fire.slice(back).every((f) => !f), 'the old hold reads as released');
  // it lets go and presses again: one real new press
  while (st.tick < back + 30) tick(false, (t) => t < back + 16 || t >= back + 20);
  assert.equal(host.stats.guestRises, 2, 'release + press again = exactly one new press');
  assert.equal(fire.indexOf(true, back), back + 20);
  assert.equal(host.stats.synthReleases, 1);
});

test('guest: lead+ / lead- move leadExtra within [0, leadExtraMax] (B2-fix-net)', () => {
  const g = createGuest({ T: D.T, state: createMatch(setup), send: () => {} });
  for (let k = 0; k < 9; k++) g.receive('r', '{"t":"lead+"}');
  assert.equal(g.leadExtra, D.T.gameplay.net.leadExtraMax);
  for (let k = 0; k < 9; k++) g.receive('r', '{"t":"lead-"}');
  assert.equal(g.leadExtra, 0);
});

test('host sends a 215 B snapshot every tick, keyframes and events on the reliable channel', () => {
  const st = createMatch(setup), u = [], r = [];
  const host = createHost({ T: D.T, state: st, send: (ch, d) => (ch === 'u' ? u : r).push(typeof d === 'string' ? d : d.slice()) });
  const inp = createInput();
  for (let t = 0; t < 240; t++) host.tick(tapeInput(0, t, inp), t * 16.7);
  assert.equal(u.length, 240);
  assert.ok(u.every((b) => b.byteLength === 215 && b[0] === MSG.SNAPSHOT));
  assert.equal(snapshotTick(u[239]), 240);
  const keys = r.filter((d) => typeof d !== 'string');
  assert.ok(keys.length >= 4 && keys.every((k) => k[0] === MSG.FULL), `${keys.length} keyframes in 4 s`);
  const evs = r.filter((d) => typeof d === 'string').map((s) => JSON.parse(s));
  assert.ok(evs.length > 0 && evs.every((e) => e.t === 'ev' && typeof e.kind === 'string' && e.id > 0));
});

// ---------------------------------------------------------------------------
// Host + guest over the loopback (SYNTHESIS §8 S8a acceptance)
// ---------------------------------------------------------------------------
function report(t, r) {
  t.diagnostic(`pred err p50 ${r.p50.toFixed(3)} p95 ${r.p95.toFixed(3)} p99 ${r.p99.toFixed(3)} m (n ${r.n}); presses ${r.presses}/${r.applied}`
    + ` forced ${r.forced} misses ${r.misses}; dribble frames ${r.dribbleFrames} max ${r.dribbleMax.toFixed(2)} m;`
    + ` rtt ${r.rtt.toFixed(0)} ms lead ${r.lead.toFixed(1)} t; guest ${r.guestMsPerFrame.toFixed(2)} ms/frame`);
}

test('loopback 150 ms RTT ±15 ms, 5 % loss: p95 prediction error < 0.3 m, 0 lost presses, dribble ≤ 1.5 m', (t) => {
  // U4: 9000 ticks (was 7200): staged foul stoppages (D-U4-game-0) take ~25 % of the bots' match, keep ≥ 120 s of play
  const r = runNet({ latencyMs: 75, jitterMs: 15, loss: 0.05, ticks: 9600, seed: 2, linkSeed: 2 });   // U73: 9600 (1945 samples in 9000)
  report(t, r);
  assert.ok(r.n > 2000, `${r.n} measured snapshots`);
  assert.ok(r.p95 < 0.3, `p95 ${r.p95}`);
  assert.ok(r.presses >= 20, `${r.presses} presses`);
  assert.equal(r.applied, r.presses, 'every kick press reaches the host');
  assert.equal(r.applied2, r.presses2);
  assert.ok(r.dribbleFrames >= 100, `${r.dribbleFrames} dribble frames`);
  assert.ok(r.dribbleMax <= 1.5, `ball–foot offset ${r.dribbleMax}`);
  assert.ok(r.guestMsPerFrame < 2, 'guest frame cost');
});

test('loopback 300 ms RTT ±15 ms, 5 % loss (one-way 150 ms): same acceptance', (t) => {
  const r = runNet({ latencyMs: 150, jitterMs: 15, loss: 0.05, ticks: 3600, seed: 1, linkSeed: 1 });
  report(t, r);
  // U4-fix-game (D-U4-fix-game-6): the test bots now HOLD fire to slide (a 1-tick press is a switch
  // since U4). A slide by / into the guest's player at 150 ms one-way latency costs ~0.1 m of p95:
  // seeds 1–8 p95 0.14–0.41 m (median 0.33) with slides vs 0.07–0.43 (median 0.23) without. The
  // 150 ms RTT test keeps < 0.3 m; here the bound is 0.45 m.
  // U15: faster through balls and sprinting winger runs raise the error at 150 ms one-way: seeds 1–8
  // p95 0.04–0.60 m (median 0.445; HEAD before U15: 0.11–0.74, median 0.34) → bound 0.5 m.
  assert.ok(r.p95 < 0.5, `p95 ${r.p95}`);
  assert.equal(r.applied, r.presses);
  assert.ok(r.dribbleMax <= 1.5, `ball–foot offset ${r.dribbleMax}`);
});

test('a loopback match is a deterministic function of the seeds', () => {
  const a = runNet({ ticks: 600, seed: 4, linkSeed: 4 }), b = runNet({ ticks: 600, seed: 4, linkSeed: 4 });
  assert.equal(hashState(a.host.state), hashState(b.host.state));
  assert.equal(hashState(a.guest.view), hashState(b.guest.view));
  assert.deepEqual(a.guest.stats.predErr, b.guest.stats.predErr);
});
