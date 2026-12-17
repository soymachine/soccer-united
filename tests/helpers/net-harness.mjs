// net-harness.mjs — host + guest through the loopback link on a virtual
// clock (B2/S8a-net-core). The guest is played by the scripted bot
// (sim-harness makeBot) reading ONLY the guest's view, like a player looking
// at the screen; the host's human slot is played by a second bot on the
// authoritative state. Returns prediction / press / dribble statistics.
import { createMatch, createInput, hashState } from '../../src/game/state.js';
import { decodeFull, fullTick, MSG } from '../../src/net/codec.js';
import { createSim } from '../../src/game/sim.js';
import { createLoopback } from '../../src/net/loopback.js';
import { wireLoopback } from '../../src/net/sync.js';
import { loadData, makeBot, matchSetup } from './sim-harness.mjs';

const TICK_MS = 1000 / 60;

export function pct(arr, p) {
  if (!arr.length) return 0;
  const a = Float64Array.from(arr).sort();
  return a[Math.min(a.length - 1, Math.floor(p * a.length))];
}

/**
 * @param o { latencyMs, jitterMs, loss, reorder, seed, linkSeed, ticks, frameMs (render frame period), difficulty,
 *            pressStopTicks: stop pressing this many ticks before the end (flush) }
 */
export function runNet(o = {}) {
  const D = loadData({ difficulty: o.difficulty ?? 'easy' });
  const setup = matchSetup(D.teams, { seed: o.seed ?? 3, home: o.home ?? 'BRA', away: o.away ?? 'SCO',
    humans: o.humans ?? [{ team: 0 }, { team: 1 }], halfLength_s: o.half ?? 150, pitchScale: o.pitchScale });   // U18 J3: o.humans (PLAYER MODE)
  const hostState = createMatch(setup);
  const link = createLoopback({ latencyMs: o.latencyMs ?? 75, jitterMs: o.jitterMs ?? 15, loss: o.loss ?? 0.05,
    reorder: o.reorder ?? 0, seed: o.linkSeed ?? 9 });
  const { host, guest } = wireLoopback(link,
    { T: D.T, state: hostState, sim: createSim(D.T) },
    { T: D.T, state: createMatch(setup), sim: createSim(D.T), recordErrors: true, now: () => link.now, onMeasure: o.onMeasure });
  // o.checkKeyframes (U2): like room.js, hash every FULL keyframe the guest receives and compare
  // it with the host's state hash at that tick (desync detector; counts checks / mismatches)
  const keyCheck = { checks: 0, mismatches: 0 }, hostHash = new Map();
  if (o.checkKeyframes) {
    const scratch = createMatch(setup), recv = link.b.onmessage;
    link.b.onmessage = (ch, d) => {
      if (typeof d !== 'string' && d[0] === MSG.FULL) {
        const tk = fullTick(d), h = hostHash.get(tk);
        if (h !== undefined) { keyCheck.checks++; if (hashState(decodeFull(d, scratch)) !== h) keyCheck.mismatches++; }
      }
      recv(ch, d);
    };
  }
  const hostBot = o.hostBot ? o.hostBot(makeBot(0)) : makeBot(0), guestBot = o.guestBot ? o.guestBot(makeBot(1)) : makeBot(1);   // U18 J3: bot wrappers
  const ticks = o.ticks ?? 3600, frameMs = o.frameMs ?? TICK_MS;
  const stopAt = ticks - (o.pressStopTicks ?? 60);
  const idle = createInput();
  let t = 0, hostTicks = 0, hostAcc = 0;
  const dribble = [];        // ball–foot offsets in the guest view while it dribbles
  let dribbleRun = 0, dribbleFrames = 0, maxRun = 0;
  const t0 = performance.now();
  let guestMs = 0;
  while (hostTicks < ticks) {
    t += frameMs;
    // host: fixed 60 Hz
    hostAcc += frameMs;
    while (hostAcc >= TICK_MS - 1e-9 && hostTicks < ticks) {
      hostAcc -= TICK_MS;
      link.advance(t);
      host.tick(hostBot(hostState), t);
      if (o.onHostTick) o.onHostTick(hostState, host);   // U18 J3: per-tick probe of the authoritative state
      if (o.checkKeyframes) hostHash.set(hostState.tick, hashState(hostState));
      hostTicks++;
      if (o.trace && hostTicks % 300 === 0) console.log(hostTicks, host.stats.guestMisses, host.stats.lateInputs, guest.lead.toFixed(2), guest.rtt.toFixed(1), guest.jitter.toFixed(1), guest.tick - hostState.tick, host.snapEvery);
    }
    link.advance(t);
    const g0 = performance.now();
    const gin = guest.started && hostTicks < stopAt ? guestBot(guest.view) : idle;
    guest.frame(t, gin);
    guestMs += performance.now() - g0;
    if (o.onFrame) o.onFrame(guest, hostState, t);   // U7: per-frame probe (view smoothness)
    if (guest.dribbling) {
      dribbleRun++; dribbleFrames++;
      if (dribbleRun > 10) {
        const v = guest.view, p = v.players[v.ctrlOf[1]];
        dribble.push(Math.hypot(v.ball.x - p.x, v.ball.y - p.y));
      }
      if (dribbleRun > maxRun) maxRun = dribbleRun;
    } else dribbleRun = 0;
  }
  // flush: let the last inputs arrive and be applied
  for (let k = 0; k < 60; k++) { t += TICK_MS; link.advance(t); host.tick(hostBot(hostState), t); guest.frame(t, idle); }
  const errs = guest.stats.predErr;
  return {
    host, guest, link, D, keyCheck, hostState, setup,   // U18 J3: + hostState, setup
    ms: performance.now() - t0, guestMsPerFrame: guestMs / (ticks * TICK_MS / frameMs),
    n: errs.length, p50: pct(errs, 0.5), p95: pct(errs, 0.95), p99: pct(errs, 0.99), max: guest.stats.maxErr,
    presses: guest.stats.presses, applied: host.stats.guestRises, presses2: guest.stats.presses2, applied2: host.stats.guestRises2,
    forced: host.stats.forcedPresses, misses: host.stats.guestMisses, late: host.stats.lateInputs,
    dribbleFrames, dribbleMax: dribble.length ? Math.max(...dribble) : 0, dribbleP95: pct(dribble, 0.95), maxRun,
    rtt: guest.rtt, jitter: guest.jitter, lead: guest.lead, D: guest.interpDelay, score: hostState.score.slice(),
    snaps: guest.stats.snaps, jumps: guest.stats.jumps, keyframes: guest.stats.keyframes, leadUps: host.stats.leadUps,
  };
}
