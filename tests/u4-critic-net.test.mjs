// U4/regression-critic: host + guest over the lossy loopback with FORCED red cards (every
// carded foul is a straight red, so the staged 'foul' → 'sendoff' → 'reset' sequence runs
// several times). Checks the guest mirrors it: same phase sequence, same sent-off flags and
// referee target at equal ticks, restart kind (penalty / free kick) carried during the staged
// phases (snapshot ball-flags bit 6), 0 FULL keyframe hash mismatches, prediction p95 < 0.3 m.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, createInput, hashState } from '../src/game/state.js';
import { decodeFull, fullTick, MSG } from '../src/net/codec.js';
import { createSim } from '../src/game/sim.js';
import { createLoopback } from '../src/net/loopback.js';
import { wireLoopback } from '../src/net/sync.js';
import { loadData, makeBot, matchSetup } from './helpers/sim-harness.mjs';

function run(latencyMs, seed, ticks) {
  const D = loadData({ difficulty: 'easy' });
  const Tk = D.T.gameplay.tackle; Tk.redSeverity = -10; Tk.yellowSeverity = -20;
  const setup = matchSetup(D.teams, { seed, home: 'BRA', away: 'SCO', humans: [{ team: 0 }, { team: 1 }], halfLength_s: 150 });
  const hs = createMatch(setup);
  const link = createLoopback({ latencyMs, jitterMs: 15, loss: 0.05, seed });
  const { host, guest } = wireLoopback(link, { T: D.T, state: hs, sim: createSim(D.T) },
    { T: D.T, state: createMatch(setup), sim: createSim(D.T), recordErrors: true, now: () => link.now });
  const scratch = createMatch(setup), recv = link.b.onmessage, hh = new Map();
  const r = { checks: 0, bad: 0, hostSeq: [], guestSeq: [], sentOffBad: 0, refBad: 0, kindBad: 0, sendoffTicks: 0, reds: 0 };
  link.b.onmessage = (ch, d) => {
    if (typeof d !== 'string' && d[0] === MSG.FULL) { const h = hh.get(fullTick(d)); if (h !== undefined) { r.checks++; if (hashState(decodeFull(d, scratch)) !== h) r.bad++; } }
    recv(ch, d);
  };
  const hb = makeBot(0), gb = makeBot(1), idle = createInput();
  let t = 0;
  for (let k = 0; k < ticks; k++) {
    t += 1000 / 60; link.advance(t);
    host.tick(hb(hs), t);
    hh.set(hs.tick, hashState(hs));
    if (r.hostSeq[r.hostSeq.length - 1] !== hs.phase) r.hostSeq.push(hs.phase);
    if (hs.phase === 'sendoff') r.sendoffTicks++;
    link.advance(t);
    guest.frame(t, guest.started ? gb(guest.view) : idle);
    const v = guest.view;
    if (r.guestSeq[r.guestSeq.length - 1] !== v.phase) r.guestSeq.push(v.phase);
    if (v.tick === hs.tick) {
      for (let i = 0; i < 22; i++) if (!!v.players[i].sentOff !== !!hs.players[i].sentOff) r.sentOffBad++;
      if (v.referee.target !== hs.referee.target) r.refBad++;
      if (hs.restart && v.restart && (hs.phase === 'foul' || hs.phase === 'sendoff' || hs.phase === 'reset') && v.restart.kind !== hs.restart.kind) r.kindBad++;
    }
  }
  r.reds = hs.aux.red0 + hs.aux.red1;
  const a = Float64Array.from(guest.stats.predErr ?? []).sort();
  r.p95 = a.length ? a[Math.floor(0.95 * a.length)] : 0;
  return r;
}

for (const [lat, seed] of [[75, 3], [150, 7]]) {
  test(`loopback ${lat * 2} ms RTT with forced red cards: guest mirrors foul → sendoff → reset (seed ${seed})`, (t) => {
    const r = run(lat, seed, 7200);
    t.diagnostic(`reds ${r.reds}, sendoff ticks ${r.sendoffTicks}, keyframes ${r.checks}/${r.bad} bad, p95 ${r.p95.toFixed(3)} m`);
    assert.ok(r.reds >= 1 && r.sendoffTicks > 0, 'at least one send-off was staged');
    // U4-fix-game: the run can end inside the one-way latency of a phase change (host already in
    // the next phase): the guest sequence must equal the host's, or lag it by that last phase only
    assert.ok(r.guestSeq.length >= r.hostSeq.length - 1, `guest ${r.guestSeq.length} phases, host ${r.hostSeq.length}`);
    assert.deepEqual(r.guestSeq, r.hostSeq.slice(0, r.guestSeq.length), 'guest phase sequence = host');
    assert.ok(r.checks > 100); assert.equal(r.bad, 0, 'FULL keyframe hash mismatches');
    assert.equal(r.sentOffBad, 0); assert.equal(r.refBad, 0); assert.equal(r.kindBad, 0);
    // U8 (D-U8-2): players 30 % faster → bigger own-player corrections at high latency (contacts with
    // extrapolated players): 0.3 m × 1.3 up to 150 ms RTT, 0.65 m at 250–300 ms RTT (measured 0.32–0.59); U89: + 7 % pace (measured 0.69)
    assert.ok(r.p95 < (lat >= 125 ? 0.75 : 0.42), `p95 ${r.p95}`);
  });
}
