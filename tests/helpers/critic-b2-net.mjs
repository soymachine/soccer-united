// critic-b2-net.mjs — B2/net-determinism-critic helpers.
//  - exactHash(state): FNV-1a over the exact IEEE-754 bits of every field of a
//    MatchState (walk in key order). Unlike state.hashState (which rounds to the
//    network grid), any 1-ulp divergence changes it. Browser-safe (no node:).
//  - runAiMatch(T, teams, n, every, seed): full AI-vs-AI match, exact hashes.
//  - runNetAdversarial(o): host + guest over the loopback link with a link
//    schedule (latency, loss, reorder bursts), optional disconnect windows,
//    and an input log of exactly what the host's sim consumed (for replay).
import { createMatch, createInput, clone, hashState } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { matchSetup } from '../../src/game/teams.js';

const F = new Float64Array(1), FB = new Uint8Array(F.buffer);

/** Exact (bit-level) FNV-1a hash of any plain object tree (numbers as f64 bits). */
export function exactHash(v) {
  let h = 0x811c9dc5 >>> 0;
  const byte = (b) => { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; };
  const walk = (x) => {
    if (x === null || x === undefined) { byte(0); return; }
    const t = typeof x;
    if (t === 'number') { byte(1); F[0] = x; for (let i = 0; i < 8; i++) byte(FB[i]); return; }
    if (t === 'boolean') { byte(x ? 3 : 2); return; }
    if (t === 'string') { byte(4); for (let i = 0; i < x.length; i++) { const c = x.charCodeAt(i); byte(c & 255); byte(c >> 8); } byte(0); return; }
    if (ArrayBuffer.isView(x) || Array.isArray(x)) { byte(5); for (let i = 0; i < x.length; i++) walk(x[i]); byte(6); return; }
    byte(7);
    for (const k of Object.keys(x)) { for (let i = 0; i < k.length; i++) byte(k.charCodeAt(i) & 255); byte(58); walk(x[k]); }
    byte(8);
  };
  walk(v);
  return h >>> 0;
}

/** AI vs AI match: exact hashes every `every` ticks plus the grid hash at the end. */
export function runAiMatch(T, teams, n = 3600, every = 600, seed = 11, home = 'ENG', away = 'FRA') {
  const st = createMatch(matchSetup(teams, { seed, home, away, humans: [null, null] }));
  const sim = createSim(T), inp = [null, null], out = [];
  let goals = 0;
  for (let t = 0; t < n; t++) {
    const ev = sim.step(st, inp);
    for (let k = 0; k < ev.length; k++) if (ev[k].kind === 'goal') goals++;
    if ((t + 1) % every === 0) out.push(exactHash(st));
  }
  return { exact: out, grid: hashState(st) >>> 0, tick: st.tick, score: st.score.slice(), goals, phase: st.phase };
}

/** Wrap a sim so every step's inputs are logged (2 × 3 bytes per tick, the codec form; U10: + the SPRINT byte). */
export function recordingSim(sim, log) {
  const enc = (inp, o) => {
    if (!inp) { log.push(255, 255, 255); return; }
    log.push(inp.ang & 255, ((inp.mag & 15) << 4) | (inp.fire ? 1 : 0) | (inp.fire2 ? 2 : 0) | (inp.shoot ? 4 : 0) | (inp.thru ? 8 : 0), inp.sprint ? 1 : 0);   // U9: SHOOT / THRU bits too; U10: SPRINT
    void o;
  };
  return { ...sim, step(state, inputs) { enc(inputs[0]); enc(inputs[1]); return sim.step(state, inputs); } };
}

/** Replay an input log from `setup` with a fresh sim; returns hashes at `checkTicks` (map tick → exact). */
export function replayLog(T, setup, log, checkEvery = 3600) {
  const st = createMatch(setup), sim = createSim(T);
  const a = createInput(), b = createInput(), inputs = [a, b], out = new Map();
  const dec = (o, i) => { const x = log[i], y = log[i + 1]; if (x === 255 && y === 255 && log[i + 2] === 255) return null; o.ang = x; o.mag = y >> 4; o.fire = (y & 1) !== 0; o.fire2 = (y & 2) !== 0; o.shoot = (y & 4) !== 0; o.thru = (y & 8) !== 0; o.sprint = (log[i + 2] & 1) !== 0; return o; };
  for (let k = 0; k * 6 < log.length; k++) {
    inputs[0] = dec(a, k * 6); inputs[1] = dec(b, k * 6 + 3);
    sim.step(st, inputs);
    if (st.tick % checkEvery === 0) out.set(st.tick, exactHash(st));
  }
  return { state: st, hashes: out };
}

export { clone };

// ---------------------------------------------------------------------------
// Host + guest over the loopback with a scripted link and an optional outage.
// Node-only callers (uses the S8a sync + loopback modules, which are browser-safe too).
// ---------------------------------------------------------------------------
import { createLoopback } from '../../src/net/loopback.js';
import { createHost, createGuest } from '../../src/net/sync.js';
import { decodeFull, MSG } from '../../src/net/codec.js';
import { inputFromVector } from '../../src/game/state.js';

const TICK_MS = 1000 / 60;
export function pctl(arr, p) {
  if (!arr.length) return 0;
  const a = Float64Array.from(arr).sort();
  return a[Math.min(a.length - 1, Math.floor(p * a.length))];
}

/**
 * @param o {T, setup, makeBot, ticks, latencyMs, jitterMs, loss, dup, linkSeed,
 *           burst: {everyS, lenS, reorder, reorderMs} reorder bursts,
 *           outage: {silenceMs, holdTicks, releaseAfter} cut the link 5 ticks into a
 *           guest shot hold (fire held from a tick where the HOST has the guest's
 *           player dribbling), release fire `releaseAfter` ticks into the hold
 *           (while silent), reconnect after silenceMs (reliable traffic is queued
 *           and delivered on reconnect, unreliable traffic is lost)}
 */
export function runNetCritic(o) {
  const { T, setup } = o;
  const hs = createMatch(setup), log = [];
  const link = createLoopback({ latencyMs: o.latencyMs ?? 125, jitterMs: o.jitterMs ?? 25, loss: o.loss ?? 0.1,
    dup: o.dup ?? 0, seed: o.linkSeed ?? 21 });
  let up = true;
  const queued = [];
  const gate = (ep) => (c, d) => {
    if (up) return ep.send(c, d);
    if (c === 'r') queued.push([ep, c, typeof d === 'string' ? d : d.slice()]);
    return 0;
  };
  const host = createHost({ T, state: hs, sim: recordingSim(createSim(T), log), send: gate(link.a) });
  const guest = createGuest({ T, state: createMatch(setup), recordErrors: true, now: () => link.now, send: gate(link.b) });
  const hostHash = new Map(), kst = createMatch(setup);
  const r = { keyChecked: 0, keyBad: 0, silentShots: [], leadBefore: 0, leadAfter: 0, reconnectToRealInput: -1 };
  link.a.onmessage = (c, d) => host.receive(c, d);
  link.b.onmessage = (c, d) => {
    if (typeof d !== 'string' && d[0] === MSG.FULL) {
      decodeFull(d, kst);
      const h = hostHash.get(kst.tick);
      if (h !== undefined) { r.keyChecked++; if (h !== exactHash(kst)) r.keyBad++; }
    }
    guest.receive(c, d);
  };
  const hb = o.makeBot(0), gb = o.makeBot(1), idle = createInput(), hold = createInput();
  const ticks = o.ticks ?? 3600;
  let t = 0, holdAt = -1, cutAt = -1, backAt = -1, lastRealTick = -1, leadN = 0;
  const stage = { s: 0 };
  for (let k = 0; k < ticks + 60; k++) {
    t += TICK_MS;
    if (o.burst) {
      const inBurst = Math.floor(k / 60) % o.burst.everyS < o.burst.lenS;
      link.configure({ reorder: inBurst ? o.burst.reorder : 0, reorderMs: o.burst.reorderMs });
    }
    link.advance(t);
    const ev = host.tick(hb(hs), t) || [];
    hostHash.set(hs.tick, exactHash(hs));
    if (cutAt >= 0 && backAt < 0) {
      for (let e = 0; e < ev.length; e++) {
        const x = ev[e];
        if (x.kind === 'kick' && x.by === hs.ctrlOf[1]) r.silentShots.push({ type: x.type, power: x.power, ticksAfterLastRealInput: x.t - lastRealTick });
      }
    }
    if (backAt >= 0 && r.reconnectToRealInput < 0 && host.ackInput >= hs.tick - 2) r.reconnectToRealInput = k - backAt;
    link.advance(t);
    let gin = guest.started && k < ticks - 60 ? gb(guest.view) : idle;
    const out = o.outage;
    if (out) {
      const gi = hs.ctrlOf[1];
      if (stage.s === 0 && k > 600 && gi >= 0 && hs.ball.owner === gi && guest.view.ctrlOf[1] === gi && hs.phase === 'play' && hs.players[gi].act === 'dribble') { stage.s = 1; holdAt = k; }
      if (stage.s === 0 && k > 300 && k <= 600) { r.leadBefore += guest.lead; leadN++; }
      if (stage.s === 1) {
        const p = hs.players[gi];
        inputFromVector(p.vx || 1e-3, p.vy, k - holdAt < out.releaseAfter, false, hold); gin = hold;
        if (k - holdAt === 5) { up = false; cutAt = k; lastRealTick = host.ackInput; }
        if (cutAt >= 0 && (k - cutAt) * TICK_MS >= out.silenceMs) {
          up = true; backAt = k; stage.s = 2;
          for (const [ep, c, d] of queued) ep.send(c, d);
          queued.length = 0;
        }
      }
    }
    guest.frame(t, gin);
  }
  if (leadN) r.leadBefore /= leadN;
  r.leadAfter = guest.lead;
  const e = guest.stats.predErr;
  return Object.assign(r, {
    host, guest, hs, log, link, holdAt, cutAt, backAt,
    presses: guest.stats.presses, applied: host.stats.guestRises, forced: host.stats.forcedPresses,
    misses: host.stats.guestMisses, late: host.stats.lateInputs, paused: host.stats.pausedTicks,
    p50: pctl(e, 0.5), p95: pctl(e, 0.95), p99: pctl(e, 0.99), max: guest.stats.maxErr, n: e.length,
    rtt: guest.rtt, leadExtra: guest.leadExtra, jumps: guest.stats.jumps,
  });
}
