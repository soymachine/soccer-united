// U5/regression-critic: host + guest over the lossy loopback with a MID-MATCH tactic change
// (host-authoritative, as net/room.js session.applyTactic does: applyTacticChange on the host
// state, then an immediate FULL keyframe). Checks: 0 FULL keyframe hash mismatches, the guest's
// view carries the new tactic / formation / duties within ~1 s of the change, the two teams keep
// different tactics, prediction p95 stays in the U4 budget, FULL stays < 4096 B.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, createInput, hashState } from '../src/game/state.js';
import { decodeFull, fullTick, MSG } from '../src/net/codec.js';
import { createSim } from '../src/game/sim.js';
import { createLoopback } from '../src/net/loopback.js';
import { wireLoopback } from '../src/net/sync.js';
import fs from 'node:fs';
import path from 'node:path';
import { makeTacRec, applyTacticChange, attachTactics } from '../src/game/tactics.js';
import { loadData, makeBot, ROOT } from './helpers/sim-harness.mjs';
const JSON_T = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tactics.json'), 'utf8'));
import { matchSetup } from '../src/game/teams.js';

function run(latencyMs, seed, ticks, changeAt) {
  const D = loadData({ difficulty: 'normal' });
  const T = D.T;
  attachTactics(T, JSON_T);
  const setup = matchSetup(D.teams, { seed, home: 'NED', away: 'ITA', humans: [{ team: 0 }, { team: 1 }], halfLength_s: 150, T,
    tactics: [makeTacRec(T, 'presion-alta'), makeTacRec(T, 'bloque-bajo')] });
  const hs = createMatch(setup);
  const link = createLoopback({ latencyMs, jitterMs: 15, loss: 0.05, seed });
  const { host, guest } = wireLoopback(link, { T, state: hs, sim: createSim(T) },
    { T, state: createMatch(setup), sim: createSim(T), recordErrors: true, now: () => link.now });
  const scratch = createMatch(setup), recv = link.b.onmessage, hh = new Map(), pre = new Map();
  const r = { checks: 0, bad: 0, maxFull: 0, seenAt: -1, changedTick: -1, diffTacAtStart: false };
  link.b.onmessage = (ch, d) => {
    if (typeof d !== 'string' && d[0] === MSG.FULL) {
      r.maxFull = Math.max(r.maxFull, d.length);
      // U6: the routine keyframe of the change tick (sent before the change) carries the pre-change state
      const h = hh.get(fullTick(d)); if (h !== undefined) { r.checks++; const g = hashState(decodeFull(d, scratch)); if (g !== h && g !== pre.get(fullTick(d))) r.bad++; }
    }
    recv(ch, d);
  };
  const want = makeTacRec(T, 'contragolpe');
  r.diffTacAtStart = JSON.stringify(hs.tac[0]) !== JSON.stringify(hs.tac[1]);
  const hb = makeBot(0), gb = makeBot(1), idle = createInput();
  let t = 0;
  for (let k = 0; k < ticks; k++) {
    t += 1000 / 60; link.advance(t);
    if (k === changeAt) {
      const ok = applyTacticChange(T, hs, 1, { rec: want, form: '4-3-3' });
      assert.ok(ok, 'change applied');
      r.changedTick = hs.tick;
      pre.set(hs.tick, hh.get(hs.tick));
      hh.set(hs.tick, hashState(hs));   // the FULL sent now carries the changed state of this tick
      host.sendKeyframe();
    }
    host.tick(hb(hs), t);
    hh.set(hs.tick, hashState(hs));
    link.advance(t);
    guest.frame(t, guest.started ? gb(guest.view) : idle);
    const v = guest.view;
    if (r.changedTick >= 0 && r.seenAt < 0 && v?.tac && v.form?.[1] === '4-3-3' && v.tac[1].preset === want.preset) r.seenAt = k;
  }
  r.hostTac1 = hs.tac[1]; r.guestTac1 = guest.view.tac[1]; r.hostDuty1 = hs.duty[1]; r.guestDuty1 = guest.view.duty[1];
  r.tac0Kept = hs.tac[0].preset === makeTacRec(T, 'presion-alta').preset;
  const a = Float64Array.from(guest.stats.predErr ?? []).sort();
  r.p95 = a.length ? a[Math.floor(0.95 * a.length)] : 0;
  r.changeAt = changeAt;
  return r;
}

for (const [lat, seed] of [[40, 5], [125, 8]]) {
  test(`loopback ${lat * 2} ms RTT: mid-match tactic change reaches the guest, FULL hashes match (seed ${seed})`, (t) => {
    const r = run(lat, seed, 5400, 2400);
    t.diagnostic(`keyframes ${r.checks}/${r.bad} bad, FULL max ${r.maxFull} B, guest saw change after ${r.seenAt - r.changeAt} ticks, p95 ${r.p95.toFixed(3)} m`);
    assert.ok(r.diffTacAtStart, 'the two teams start with different tactics');
    assert.ok(r.checks > 50); assert.equal(r.bad, 0, 'FULL keyframe hash mismatches');
    assert.ok(r.seenAt >= 0 && r.seenAt - r.changeAt <= 60, `guest view got the change after ${r.seenAt - r.changeAt} ticks`);
    assert.deepEqual(r.guestTac1, r.hostTac1); assert.deepEqual(r.guestDuty1, r.hostDuty1);
    assert.ok(r.tac0Kept, 'team 0 tactic untouched');
    assert.ok(r.maxFull < 4096, `FULL ${r.maxFull} B`);
    // U8 (D-U8-2): players 30 % faster → bigger own-player corrections at high latency (contacts with
    // extrapolated players): 0.3 m × 1.3 up to 150 ms RTT, 0.65 m at 250–300 ms RTT (measured 0.32–0.59)
    assert.ok(r.p95 < (lat >= 125 ? 0.65 : 0.39), `p95 ${r.p95}`);
  });
}
