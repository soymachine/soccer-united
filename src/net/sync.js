// sync.js — host-authoritative netcode on top of the S6 sim (SYNTHESIS §5,
// netcode.md §7.1–§7.7). Transport-agnostic: both sides get a
// `send(channel, data)` function ('u' unreliable, 'r' reliable ordered) and
// are fed received packets with `receive(channel, data)` — the loopback link
// (loopback.js) and the WebRTC data channels (S8b rtc.js) both fit.
//
// HOST (createHost)
//  - runs the authoritative sim: tick(localInput, nowMs) steps once with
//    inputs [host slot ← localInput, guest slot ← guest input for this tick];
//  - guest inputs arrive 8× redundant (codec INPUT); a missing input repeats
//    the last applied one with "held" semantics (no button edge is invented),
//    except that a fire button held through missReleaseTicks consecutive
//    misses is released (the shot goes off with the power held so far instead
//    of control.js auto-firing a full-power shot the guest never made); a
//    real input that still shows it held is then read as released until the
//    guest really lets go (no phantom second press);
//    a press that arrives late is applied on the next tick, so no kick press
//    is ever lost (only delayed) — stats.guestRises counts applied presses;
//  - sends a SNAPSHOT every tick (every 2nd when the guest asks for the 30 Hz
//    rate), a FULL keyframe on the reliable channel on every phase change and
//    at gameplay.net.keyframe_hz (hidden state: stamina, timers, form/ctl/aux,
//    rng), and every sim event as reliable JSON {t:'ev', id, tick, kind, …data};
//  - asks the guest for one more tick of lead ('lead+') when > 2 % of the
//    guest inputs were missing over 2 s, and gives one back ('lead-') after
//    leadDown_s without a miss (misses while the link is silent don't count);
//  - pauses the sim after 2 s of silence; on resume it sends {t:'resync'} and
//    a FULL keyframe so the guest re-aims its tick at once.
//
// GUEST (createGuest)
//  - frame(nowMs, input): advances its own tick G at 60 Hz ± 2 % so that it
//    leads the host by ceil((RTT/2 + 2J)/tick) + 1 (+ leadExtra) ticks; records
//    and sends its input for every new tick (8× redundant);
//  - prediction: keeps a ring of predicted MatchStates by tick. On a new
//    snapshot S it rebases: predicted state at S (hidden fields) + the
//    snapshot's fields (authoritative), then re-runs the SAME sim step with its
//    own recorded inputs up to G (the host slot gets no input). A FULL keyframe
//    rebases from its tick exactly. The re-sim is cheap (~0.02 ms per tick).
//    A re-sim step that predicts a restart (foul, ball out) does not teleport
//    the guest's player or take its control away (see stepW);
//  - a {t:'resync'} from the host (resume after a pause) or 10 RTT outliers
//    in a row are needed before the clock estimate moves far: stale echoes in
//    snapshots sent while the host was paused are skipped;
//  - reconciliation: the change of the predicted position at the old frontier
//    goes into a visual offset that decays with offsetDecay_s (100 ms); a jump
//    > reconcileSnap_m (2 m: tackle, set piece) snaps;
//  - view (guest.view, a MatchState for render/HUD/bot): every player but the
//    predicted one is interpolated D = clamp(ceil(J/tick)+2, 2, 8) ticks behind
//    the newest snapshot (lerp, shortest-arc facing, discrete fields from the
//    older snapshot; Hermite ball); the guest's controlled player is the
//    prediction + offset; while the host confirms that this player owns the
//    ball (and the prediction agrees) the ball is the predicted, glued ball
//    (no dribble rubber-band); source switches blend over ballBlend_s.
//  - the guest never predicts gaining the ball, tackles or kicks for real:
//    possession and the ball stay host-authoritative.
//
// No transcendental Math.* (dmath), no Math.random. Per-tick work reuses
// preallocated states (copyInto) and buffers; only events/keyframes allocate.

import {
  createInput, encodeInput, decodeInput, copyInto, clone, BALL_FLAGS, INPUT_FRAME,
} from '../game/state.js';
import { createSim } from '../game/sim.js';
import { setControl } from '../game/common.js';
import { exp } from '../engine/math/dmath.js';
import {
  MSG, SNAPSHOT_BYTES, SNAPSHOT_KO_BYTES, copyKoFields, INPUT_BYTES, INPUT_REDUNDANCY, encodeSnapshot, decodeSnapshot, snapshotTick,
  encodeInputPacket, decodeInputPacket, createInputPacket, createSnapMeta, createFullEncoder, decodeFull, fullTick,
} from './codec.js';

const TICK_MS = 1000 / 60;
const RING = 128, RMASK = RING - 1;         // input rings (ticks)
const FB = INPUT_FRAME;                     // U10: bytes per ring frame (3: + the SPRINT byte)
const SNAPS = 32, SMASK = SNAPS - 1;        // snapshot ring (guest)
const HELD = BALL_FLAGS.HELD;
const RTT_OUTLIER_RUN = 10;                  // consecutive outlier RTT samples before they count

/** Net tuning with defaults (data/tuning/gameplay.json "net"). */
export function netConfig(T) {
  const n = T?.gameplay?.net ?? {};
  return {
    keyframeHz: n.keyframe_hz ?? 2, historyTicks: n.historyTicks ?? 64, maxResim: n.maxResim ?? 90,
    rttGuessMs: n.rttGuess_ms ?? 100, rttAlpha: n.rttAlpha ?? 0.1,
    dilation: n.dilation ?? 0.02, dilationGain: n.dilationGain ?? 0.01, jumpTicks: n.jumpTicks ?? 10,
    leadExtraMax: n.leadExtraMax ?? 4, missWindowS: n.missWindow_s ?? 2, missLeadUp: n.missLeadUp ?? 0.02,
    interpMin: n.interpMin ?? 2, interpMax: n.interpMax ?? 8, interpSlew: n.interpSlew ?? 0.1,
    extrapolateTicks: n.extrapolateTicks ?? 6,
    reconcileIgnoreM: n.reconcileIgnore_m ?? 0.05, reconcileSnapM: n.reconcileSnap_m ?? 2,
    offsetDecayS: n.offsetDecay_s ?? 0.1,
    viewSmoothS: n.viewSmooth_s ?? 0.12, viewMaxSpeed: n.viewMaxSpeed_mps ?? 15, viewTeleportM: n.viewTeleport_m ?? 8, ballBlendS: n.ballBlend_s ?? 0.15, dribbleBlendS: n.dribbleBlend_s ?? 0.05, ballBlendMaxM: n.ballBlendMax_m ?? 6,
    slowRateRttMs: n.slowRateRtt_ms ?? [130, 170],
    warnSilenceMs: n.warnSilence_ms ?? 500, pauseSilenceMs: n.pauseSilence_ms ?? 2000,
    missReleaseTicks: n.missReleaseTicks ?? 10, leadDownTicks: Math.round((n.leadDown_s ?? 10) * 60),
  };
}

const isRestartPhase = (p) => p !== 'play' && p !== 'goal';

// ===========================================================================
// HOST
// ===========================================================================
/**
 * @param {object} o
 * @param {object} o.T         tuning (with formations)
 * @param {object} o.state     the authoritative MatchState (mutated by tick)
 * @param {function} o.send    send(channel, data)
 * @param {number} [o.guestSlot=1]
 * @param {object} [o.sim]     sim context (createSim(T)); one is made if absent
 */
export function createHost(o) {
  const T = o.T, cfg = netConfig(T), state = o.state;
  const sim = o.sim ?? createSim(T);
  const guestSlot = o.guestSlot ?? 1, hostSlot = 1 - guestSlot;
  const send = o.send;
  const atWindow = T.gameplay.aftertouch?.window_s ?? 0.3;

  // guest input ring (by tick)
  const inTick = new Int32Array(RING).fill(-1);
  const inBytes = new Uint8Array(RING * FB);
  const realAt = new Uint8Array(RING);        // tick was simulated with a received input
  const simTick = new Int32Array(RING).fill(-1);
  const missRing = new Uint8Array(RING);
  // U5: host rises applied at each tick (bit 0 fire, bit 1 fire2) — a late press is pending unless
  // the host already applied a rise for it while the guest still held the button (riseApplied)
  const riseRing = new Uint8Array(RING);
  const fireRing = new Uint8Array(RING);       // buttons the host applied at the tick (bit 0 fire, bit 1 fire2)
  const countRing = new Uint8Array(RING);      // a press starting at the tick was already counted as pending
  const scanInp = createInput();
  const pkt = createInputPacket();
  const guestInp = createInput(), tmpInp = createInput(), prevInp = createInput();
  const inputs = [null, null];
  let haveGuest = false, guestSince = 0, newestRecv = -1, echoMs = 0, ackInput = 0;
  // U5: pending late presses are counted (two quick taps can both arrive late)
  let lastFire = false, lastFire2 = false, pendFire = 0, pendFire2 = 0, lastRiseTick = -1, lastRise2Tick = -1;
  let lastRecvMs = -1, now = 0, eventId = 0, lastPhase = state.phase, lastLive = 0, lastKeyTick = -1e9, leadUpAt = -1e9;
  let snapEvery = 1;
  // outage handling: consecutive misses, synthetic fire release
  // (and its tick), lead level mirrored from the lead+/lead- sent, clean (miss-free) ticks, last tick the
  // link was not 'ok', whether the previous tick was paused
  let missRun = 0, synthRelease = false, synthAt = 0, leadLevel = 0, cleanTicks = 0, lastBadTick = -1e9, wasPaused = false;
  // external hold (room.js: menu pause, guest dropped, rejoin countdown): ticks
  // behave exactly like the silence pause (snapshots of the frozen tick keep
  // flowing; resume() re-aims the guest)
  let held = false;
  // knockout matches (aux.ko) send the 231-byte snapshot with the shootout tail; normal ones 215 B
  const snapAll = new Uint8Array(SNAPSHOT_KO_BYTES), snapBuf = snapAll.subarray(0, SNAPSHOT_BYTES);
  const hostIn = createInput();
  const meta = { ackInput: 0, echoMs: 0, eventSeq: 0, hostInput: hostIn, atWindow };
  const fullEnc = createFullEncoder();

  const stats = {
    ticks: 0, snapshots: 0, keyframes: 0, events: 0, inputPackets: 0, guestMisses: 0, lateInputs: 0,
    forcedPresses: 0, guestRises: 0, guestRises2: 0, leadUps: 0, leadDowns: 0, pausedTicks: 0,
    synthReleases: 0, resyncs: 0, maxMissRun: 0,
  };

  function receive(channel, data) {
    if (typeof data === 'string') {
      let m; try { m = JSON.parse(data); } catch { return; }
      if (!m || typeof m !== 'object') return;   // "null", numbers, strings: ignore
      if (m.t === 'rate') snapEvery = m.every === 2 ? 2 : 1;
      if (o.onMessage) o.onMessage(m);
      return;
    }
    if (data[0] !== MSG.INPUT || data.byteLength < INPUT_BYTES) return;
    lastRecvMs = now;
    stats.inputPackets++;
    decodeInputPacket(data, pkt);
    if (pkt.newestTick > newestRecv) { newestRecv = pkt.newestTick; echoMs = pkt.sendMs; }
    if (!haveGuest) { haveGuest = true; guestSince = state.tick; }
    const first = pkt.newestTick - pkt.n + 1;
    for (let k = 0; k < pkt.n; k++) {
      const t = first + k;
      if (t < 0) continue;
      const s = t & RMASK;
      if (inTick[s] === t) continue;               // already known
      if (t + RING / 2 < state.tick) continue;     // far too old
      inTick[s] = t; inBytes[s * FB] = pkt.data[k * FB]; inBytes[s * FB + 1] = pkt.data[k * FB + 1]; inBytes[s * FB + 2] = pkt.data[k * FB + 2];
      if (t >= state.tick) continue;               // in time
      // ---- late: tick t was simulated with a repeated input ----
      stats.lateInputs++;
      decodeInput(pkt.data, k * FB, tmpInp);
      if (synthRelease && t >= synthAt && !tmpInp.fire) synthRelease = false;   // the old hold ended while we missed it
      const ps = (t - 1) & RMASK;
      let pf = false, pf2 = false;
      if (k > 0) { decodeInput(pkt.data, (k - 1) * FB, prevInp); pf = prevInp.fire; pf2 = prevInp.fire2; }
      else if (inTick[ps] === t - 1) { decodeInput(inBytes, ps * FB, prevInp); pf = prevInp.fire; pf2 = prevInp.fire2; }
      // after a synthetic release, fire held with no known frame before it is the old hold, not a press
      else if (synthRelease) pf = true;
      if (tmpInp.fire && !pf && !(countRing[s] & 1) && (lastRiseTick < t || !riseApplied(t, 1)) && pendFire < 4) { pendFire++; countRing[s] |= 1; }
      if (tmpInp.fire2 && !pf2 && !(countRing[s] & 2) && (lastRise2Tick < t || !riseApplied(t, 2)) && pendFire2 < 4) { pendFire2++; countRing[s] |= 2; }
      // a late RELEASE that the host bridged with a repeated press: the guest's next press (t+1,
      // already simulated without a rise) was merged into the old hold → pending
      const ns = (t + 1) & RMASK;
      if (t + 1 < state.tick && inTick[ns] === t + 1) {
        decodeInput(inBytes, ns * FB, scanInp);
        if (!tmpInp.fire && (fireRing[s] & 1) && scanInp.fire && !(countRing[ns] & 1) && !riseApplied(t + 1, 1) && pendFire < 4) { pendFire++; countRing[ns] |= 1; }
        if (!tmpInp.fire2 && (fireRing[s] & 2) && scanInp.fire2 && !(countRing[ns] & 2) && !riseApplied(t + 1, 2) && pendFire2 < 4) { pendFire2++; countRing[ns] |= 2; }
      }
    }
  }

  /**
   * Was the guest press that started at tick t (known late) already applied by the host? Scans the
   * simulated ticks t … now−1: a host rise there before the guest's next known release is this press
   * (repeat-held / in-time frame of the same hold); a known release first means it was missed.
   */
  function riseApplied(t, bit) {
    for (let u = t; u < state.tick; u++) {
      const s = u & RMASK;
      if (simTick[s] !== u) return true;                  // left the ring: assume applied (old)
      if (riseRing[s] & bit) return true;
      if (u > t && inTick[s] === u) {
        decodeInput(inBytes, s * FB, scanInp);
        if (!(bit === 1 ? scanInp.fire : scanInp.fire2)) return false;
      }
    }
    return false;
  }

  /** The guest's InputFrame for host tick T (repeat-held on a miss; late presses forced). */
  function guestInputFor(t) {
    const s = t & RMASK;
    let real = false;
    countRing[s] = 0;
    if (inTick[s] === t) {
      decodeInput(inBytes, s * FB, guestInp); real = true; missRun = 0;
      // the guest released at t−1 (known, arrived late) but the host repeated the hold there: this
      // in-time press would merge into the old hold → pending (one released tick, then pressed)
      const ps = (t - 1) & RMASK;
      if ((guestInp.fire && lastFire) || (guestInp.fire2 && lastFire2)) {
        if (inTick[ps] === t - 1 && simTick[ps] === t - 1 && !realAt[ps]) {
          decodeInput(inBytes, ps * FB, scanInp);
          if (guestInp.fire && lastFire && !scanInp.fire && !synthRelease && pendFire < 4) { pendFire++; countRing[s] |= 1; }
          if (guestInp.fire2 && lastFire2 && !scanInp.fire2 && pendFire2 < 4) { pendFire2++; countRing[s] |= 2; }
        }
      }
      // after a synthetic release: a still-held button is the same old hold
      if (synthRelease) { if (guestInp.fire) guestInp.fire = false; else synthRelease = false; }
    } else if (haveGuest) {
      stats.guestMisses++; missRun++;
      if (missRun > stats.maxMissRun && t - guestSince > 240) stats.maxMissRun = missRun;
      guestInp.fire = lastFire; guestInp.fire2 = lastFire2;           /* stick kept */
      if (lastFire && missRun >= cfg.missReleaseTicks) { guestInp.fire = false; synthRelease = true; synthAt = t; stats.synthReleases++; }
    }
    else { guestInp.ang = 0; guestInp.mag = 0; guestInp.fire = false; guestInp.fire2 = false; guestInp.shoot = false; guestInp.thru = false; guestInp.sprint = false; guestInp.keeper = false; guestInp.skReq = 0; }
    // a press that arrived too late: one released tick if needed, then pressed
    if (pendFire > 0 && !guestInp.fire) { if (!lastFire) { guestInp.fire = true; stats.forcedPresses++; } }
    else if (pendFire > 0 && guestInp.fire && lastFire) guestInp.fire = false;
    if (pendFire2 > 0 && !guestInp.fire2) { if (!lastFire2) { guestInp.fire2 = true; stats.forcedPresses++; } }
    else if (pendFire2 > 0 && guestInp.fire2 && lastFire2) guestInp.fire2 = false;
    if (guestInp.fire && !lastFire) { stats.guestRises++; lastRiseTick = t; if (pendFire > 0) pendFire--; }
    if (guestInp.fire2 && !lastFire2) { stats.guestRises2++; lastRise2Tick = t; if (pendFire2 > 0) pendFire2--; }
    riseRing[s] = (guestInp.fire && !lastFire ? 1 : 0) | (guestInp.fire2 && !lastFire2 ? 2 : 0);
    fireRing[s] = (guestInp.fire ? 1 : 0) | (guestInp.fire2 ? 2 : 0);
    lastFire = guestInp.fire; lastFire2 = guestInp.fire2;
    realAt[s] = real ? 1 : 0; simTick[s] = t;
    missRing[s] = haveGuest && !real ? 1 : 0;
    if (real && t > ackInput) ackInput = t;
    return guestInp;
  }

  /**
   * One authoritative tick. Returns the sim's events (reused array) or null
   * while paused (guest silent > pauseSilence_ms).
   */
  function tick(localInput, nowMs) {
    now = nowMs;
    const silent = haveGuest && lastRecvMs >= 0 ? now - lastRecvMs : 0;
    host.link = silent > cfg.pauseSilenceMs ? 'paused' : silent > cfg.warnSilenceMs ? 'warn' : 'ok';
    let ev = null;
    if (host.link !== 'ok') lastBadTick = state.tick;
    const paused = (host.link === 'paused' && o.autoPause !== false) || held;
    if (paused) stats.pausedTicks++;
    else {
      if (wasPaused) resume();
      const t = state.tick;
      inputs[hostSlot] = localInput;
      hostIn.ang = localInput?.ang ?? 0; hostIn.mag = localInput?.mag ?? 0;
      hostIn.fire = !!localInput?.fire; hostIn.fire2 = !!localInput?.fire2; hostIn.shoot = !!localInput?.shoot; hostIn.thru = !!localInput?.thru; hostIn.sprint = !!localInput?.sprint; hostIn.keeper = !!localInput?.keeper; hostIn.skReq = localInput?.skReq | 0;
      inputs[guestSlot] = guestInputFor(t);
      ev = sim.step(state, inputs);
      stats.ticks++;
      for (let k = 0; k < ev.length; k++) {
        const e = ev[k];
        eventId++; stats.events++;
        send('r', JSON.stringify({ ...e, t: 'ev', id: eventId, tick: e.t ?? e.tick }));
      }
      leadCheck();
    }
    wasPaused = paused;
    // keyframe on phase change and at keyframe_hz
    const live = state.aux ? (state.aux.injMask || 0) + (state.aux.addM || 0) * 4194304 + (state.aux.advBy ? 67108864 : 0) + (state.aux.indir ? 134217728 : 0) : 0;   // U75: hidden from the snapshots
    if (state.phase !== lastPhase || live !== lastLive || state.tick - lastKeyTick >= 60 / cfg.keyframeHz) sendKeyframe();
    lastPhase = state.phase; lastLive = live;
    if (state.tick % snapEvery === 0) {
      meta.ackInput = ackInput; meta.echoMs = echoMs; meta.eventSeq = eventId & 255;
      encodeSnapshot(state, meta, guestSlot, snapAll);
      send('u', state.aux?.ko ? snapAll : snapBuf);
      stats.snapshots++;
    }
    return ev;
  }

  /** Back from a pause: the guest's clock ran on while the host tick stood still — re-aim it now. */
  function resume() {
    send('r', '{"t":"resync"}');
    sendKeyframe();
    stats.resyncs++;
    guestSince = state.tick; missRun = 0; cleanTicks = 0;
  }

  function sendKeyframe() {
    lastKeyTick = state.tick;
    send('r', fullEnc.encode(state));
    stats.keyframes++;
  }

  /**
   * > missLeadUp of the guest inputs missing over the window → ask for more
   * lead; leadDownTicks in a row without a miss → give one tick back. Windows
   * that overlap a silent link (warn/pause) are skipped: an outage is not a
   * lead problem.
   */
  function leadCheck() {
    const win = Math.min(RING, Math.round(cfg.missWindowS * 60));
    const t1 = state.tick - 1, s1 = t1 & RMASK;
    cleanTicks = simTick[s1] === t1 && missRing[s1] ? 0 : cleanTicks + 1;
    if (!haveGuest || state.tick - guestSince < 2 * win) return;   // the guest is still converging
    if (state.tick - lastBadTick <= win) { cleanTicks = 0; return; }
    if (leadLevel > 0 && cleanTicks >= cfg.leadDownTicks) {
      send('r', '{"t":"lead-"}'); stats.leadDowns++; leadLevel--; cleanTicks = 0; leadUpAt = state.tick;
      return;
    }
    if (state.tick - leadUpAt < win) return;
    let miss = 0, n = 0;
    for (let t = state.tick - win; t < state.tick; t++) { const s = t & RMASK; if (simTick[s] !== t) continue; n++; miss += missRing[s]; }
    if (n >= win / 2 && miss > cfg.missLeadUp * n && leadLevel < cfg.leadExtraMax) {
      send('r', '{"t":"lead+"}'); stats.leadUps++; leadLevel++; leadUpAt = state.tick; cleanTicks = 0;
    }
  }

  const host = {
    state, sim, guestSlot, hostSlot, stats, link: 'ok',
    receive, tick, sendKeyframe,
    /** Hold (true) / release (false) the match: the sim stands still while held. */
    setHold(v) { held = !!v; },
    get held() { return held; },
    get paused() { return wasPaused; },
    get snapEvery() { return snapEvery; },
    get ackInput() { return ackInput; },
    get leadLevel() { return leadLevel; },
  };
  return host;
}

// ===========================================================================
// GUEST
// ===========================================================================
/**
 * @param {object} o
 * @param {object} o.T
 * @param {object} o.state     initial MatchState (createMatch(setup) — the same setup as the host;
 *                             a FULL keyframe overrides it exactly)
 * @param {function} o.send    send(channel, data)
 * @param {number} [o.guestSlot=1]
 * @param {boolean} [o.recordErrors=false]  keep per-snapshot prediction errors in stats.predErr
 * @param {function} [o.now]   () → ms, the clock at receive time (default: the last frame time)
 */
export function createGuest(o) {
  const T = o.T, cfg = netConfig(T);
  const sim = o.sim ?? createSim(T);
  const guestSlot = o.guestSlot ?? 1, hostSlot = 1 - guestSlot;
  const send = o.send;

  // ---- states (all preallocated clones of the initial state) ----
  const H = cfg.historyTicks;
  const hist = [], histTick = new Int32Array(H).fill(-1);
  for (let i = 0; i < H; i++) hist.push(clone(o.state));
  const pred = clone(o.state);       // predicted state at tick G
  const w = clone(o.state);          // re-sim work state
  const ia = clone(o.state), ib = clone(o.state);   // interpolation brackets (decoded snapshots)
  const view = clone(o.state);       // what the guest shows
  const key = clone(o.state);        // last FULL keyframe
  let iaTick = -1, ibTick = -1;

  // ---- snapshot ring (raw bytes) ----
  // slots hold up to the knockout size (a 215-byte snapshot leaves the tail unflagged: byte 34 bit 7)
  const SLOT = SNAPSHOT_KO_BYTES;
  const snapBytes = new Uint8Array(SNAPS * SLOT);
  const snapTick = new Int32Array(SNAPS).fill(-1);
  const snapView = [];
  for (let i = 0; i < SNAPS; i++) snapView.push(snapBytes.subarray(i * SLOT, (i + 1) * SLOT));
  const meta = createSnapMeta();
  let newest = -1, baseTick = -1, keyTick = -1, keyPending = false;

  // ---- input ring + packets ----
  const inRing = new Uint8Array(RING * FB);
  const inTick = new Int32Array(RING).fill(-1);
  const pktBuf = new Uint8Array(INPUT_BYTES);
  const inp = createInput();
  const inputs = [null, null];
  let lastFire = false, lastFire2 = false;
  // sent inputs are immutable (U1-fix-game, D-U1-fix-6): after a backward clock jump the ticks
  // up to sentMax were already sent and the host keeps the first copy of a tick, so they are not
  // re-recorded (a re-recorded tick made the host play an old-timeline press the guest never
  // counted: net outage test 24 applied vs 23 made). A press made while those ticks replay is
  // deferred to the first new tick (deferFire/deferFire2).
  let sentMax = -1, skipFire = false, skipFire2 = false, deferFire = false, deferFire2 = false;
  const recInp = createInput();

  // ---- time sync ----
  let started = false, G = 0, acc = 0, lastNow = 0;
  let rtt = cfg.rttGuessMs, jit = 0, haveRtt = false, lastEcho = -1, outlierRun = 0;
  let hostOffset = 0, haveOffset = false;        // newest snapshot tick ≈ arrival/TICK_MS + hostOffset
  const clock = o.now ?? (() => lastNow);       // receive-time clock (ms)
  let resync = false, leadExtra = 0, D = cfg.interpMin, snapEvery = 1;

  // ---- reconciliation / view smoothing ----
  let offX = 0, offY = 0, predIdx = -1;
  let ballSrc = 0, bOffX = 0, bOffY = 0, bOffZ = 0;
  const firstX = new Float64Array(RING), firstY = new Float64Array(RING);
  const firstIdx = new Int16Array(RING), firstTick = new Int32Array(RING).fill(-1);

  const stats = {
    snapshots: 0, snapshotsLate: 0, keyframes: 0, events: 0, ticks: 0, resimTicks: 0, rebases: 0, jumps: 0,
    presses: 0, presses2: 0, predictedRestarts: 0, snaps: 0, corrections: 0, predErr: o.recordErrors ? [] : null, maxErr: 0,
  };
  const events = [];   // reliable events for presentation (sounds), drained by the caller

  // --------------------------------------------------------------------------
  function receive(channel, data) {
    if (typeof data === 'string') {
      let m; try { m = JSON.parse(data); } catch { return; }
      if (!m || typeof m !== 'object') return;   // "null", numbers, strings: ignore
      if (m.t === 'ev') { stats.events++; events.push(m); if (events.length > 256) events.shift(); }
      else if (m.t === 'lead+') leadExtra = Math.min(cfg.leadExtraMax, leadExtra + 1);
      else if (m.t === 'lead-') leadExtra = Math.max(0, leadExtra - 1);
      else if (m.t === 'resync') haveOffset = false;     // host resumed: the next newer snapshot re-anchors the clock
      if (o.onMessage) o.onMessage(m);
      return;
    }
    if (data[0] === MSG.FULL) {
      decodeFull(data, key);
      keyTick = fullTick(data); keyPending = true; stats.keyframes++;
      return;
    }
    if (data[0] !== MSG.SNAPSHOT || data.byteLength < SNAPSHOT_BYTES) return;
    const t = snapshotTick(data);
    stats.snapshots++;
    if (newest >= 0 && t + SNAPS <= newest) { stats.snapshotsLate++; return; }
    const s = t & SMASK;
    if (snapTick[s] === t) return;
    snapView[s].set(data.byteLength <= SLOT ? data : data.subarray(0, SLOT));
    snapTick[s] = t;
    // RTT from the echo of our newest send time
    decodeSnapshotMetaOnly(data);
    // (echo 0 with no ack = the host has not heard from us yet)
    if (stats.ticks > 0 && meta.echoMs !== lastEcho && (meta.echoMs !== 0 || meta.ackInput > 0)) {
      lastEcho = meta.echoMs;
      const sample = ((Math.round(clock()) & 0xffff) - meta.echoMs + 0x10000) & 0xffff;
      // A sample far above the estimate is usually a stale echo (snapshots the
      // host sent while paused still carry the guest's pre-outage send time),
      // not a slower link: it is skipped unless RTT_OUTLIER_RUN come in a row.
      const outlier = haveRtt && sample > 3 * rtt + 250;
      outlierRun = outlier ? outlierRun + 1 : 0;
      if (sample < 5000 && (!outlier || outlierRun >= RTT_OUTLIER_RUN)) {
        if (!haveRtt) { rtt = sample; jit = 0; haveRtt = true; resync = true; }
        else { jit += cfg.rttAlpha * (Math.abs(sample - rtt) - jit); rtt += cfg.rttAlpha * (sample - rtt); }
      }
    }
    if (t > newest) {
      newest = t;
      // arrival offset: snapshot tick − local arrival time (in ticks); the host
      // tick now is that plus the one-way time (RTT/2), see hostNow()
      const off = t - clock() / TICK_MS;
      if (!haveOffset) { hostOffset = off; haveOffset = true; if (started) resync = true; }
      else hostOffset += 0.05 * (off - hostOffset);
    }
  }
  function decodeSnapshotMetaOnly(bytes) {
    meta.tick = bytes[1] | (bytes[2] << 8) | (bytes[3] << 16) | (bytes[4] << 24);
    meta.ackInput = (bytes[5] | (bytes[6] << 8) | (bytes[7] << 16) | (bytes[8] << 24)) >>> 0;
    meta.echoMs = bytes[9] | (bytes[10] << 8);
  }

  /** Estimated host tick at local time `now` (ms). */
  function hostTickAt(now) { return now / TICK_MS + hostOffset + rtt / 2 / TICK_MS; }
  /** Guest tick target: estimated host tick now + lead. */
  function target(now) {
    const hostNow = hostTickAt(now);
    const lead = Math.ceil((rtt / 2 + 2 * jit) / TICK_MS) + 1 + leadExtra;
    return hostNow + lead;
  }

  /** Input for a tick from the ring (neutral before the guest started). */
  function inputAt(t, out) {
    const s = t & RMASK;
    if (inTick[s] === t) return decodeInput(inRing, s * FB, out);
    out.ang = 0; out.mag = 0; out.fire = false; out.fire2 = false; out.shoot = false; out.thru = false; out.sprint = false; out.keeper = false; out.skReq = 0; return out;
  }

  // The host's input: the newest one the snapshots carried, held (stick kept,
  // buttons released so no host kick is predicted).
  const hostIn = createInput();
  function holdHostInput() {
    const h = meta.hostInput; hostIn.ang = h.ang; hostIn.mag = h.mag; hostIn.fire = false; hostIn.fire2 = false; hostIn.shoot = false; hostIn.thru = false; hostIn.sprint = false; hostIn.keeper = false; hostIn.skReq = 0;
  }
  // Predicted set pieces: a re-sim step that takes the ball out of play (foul,
  // throw-in, corner…) teleports players and hands control to the taker —
  // on the guest's guess, which the host often doesn't share (its tackle or
  // touch line went the other way). That was the 7–26 m prediction-error tail.
  // So the step's result is kept for everything hidden, but the guest's
  // controlled player (index, position, motion, act) is put back as it was;
  // it then keeps moving under the guest's stick (humans walk freely during a
  // restart) until a snapshot says what the host decided. Measured over 12
  // seeds at RTT 250: p99 0.86 → 0.77 m, worst error 9.3 → 4.5 m (a freeze
  // of the prediction instead was worse at RTT 500).
  const keep = { idx: -1, x: 0, y: 0, vx: 0, vy: 0, face: 0, act: 'idle', actT: 0, actDir: 0 };
  function stepW() {
    inputs[hostSlot] = hostIn;
    inputs[guestSlot] = inputAt(w.tick, inp);
    const fromPlay = w.phase === 'play';
    if (fromPlay) {
      const gi = keep.idx = w.ctrlOf[guestSlot];
      if (gi >= 0) { const p = w.players[gi]; keep.x = p.x; keep.y = p.y; keep.vx = p.vx; keep.vy = p.vy; keep.face = p.face; keep.act = p.act; keep.actT = p.actT; keep.actDir = p.actDir; }
    }
    sim.step(w, inputs);
    stats.resimTicks++;
    if (fromPlay && isRestartPhase(w.phase)) {
      stats.predictedRestarts++;
      setControl(w, guestSlot, keep.idx);
      if (keep.idx >= 0) {
        const p = w.players[keep.idx];
        p.x = keep.x; p.y = keep.y; p.vx = keep.vx; p.vy = keep.vy; p.face = keep.face; p.act = keep.act; p.actT = keep.actT; p.actDir = keep.actDir;
      }
    }
  }
  function store(st) { const s = st.tick % H; copyInto(hist[s], st); histTick[s] = st.tick; }

  /**
   * Rebase and re-simulate up to tick `to`; returns the tick reached.
   * Base: a pending FULL keyframe (exact; the newest snapshot is applied when
   * the re-sim passes its tick), else the predicted state at the newest
   * snapshot's tick (hidden fields) overwritten by that snapshot.
   */
  function rebase(to) {
    const useKey = keyPending && keyTick <= newest + 1 && to - keyTick <= cfg.maxResim;
    const overlay = useKey && keyTick < newest;
    if (useKey) copyInto(w, key);
    else {
      const s = newest % H;
      copyInto(w, histTick[s] === newest ? hist[s] : pred);
      decodeSnapshot(snapView[newest & SMASK], w, guestSlot, meta);
      holdHostInput();
    }
    if (useKey || keyTick <= newest) keyPending = false;
    stats.rebases++;
    for (;;) {
      if (overlay && w.tick === newest) { decodeSnapshot(snapView[newest & SMASK], w, guestSlot, meta); holdHostInput(); }
      store(w);
      if (w.tick >= to) break;
      stepW();
    }
    baseTick = newest;
    return w.tick;
  }

  /**
   * One render frame at time nowMs with the local stick/buttons `input`
   * (InputFrame). Advances the guest tick, sends inputs, reconciles and
   * rebuilds guest.view. Returns the number of ticks advanced.
   */
  function frame(nowMs, input) {
    const dtMs = started ? nowMs - lastNow : 0;
    lastNow = nowMs;
    if (newest < 0) return 0;
    if (!started) {
      // first snapshot: jump to the lead target and predict from it
      started = true;
      G = Math.max(newest, Math.round(target(nowMs)));
      G = rebase(G);
      copyInto(pred, w);
    }
    // ---- time dilation toward the target tick ----
    const tgt = target(nowMs);
    let err = tgt - (G + acc);
    let n = 0;
    const jump = resync ? 1.5 : cfg.jumpTicks;     // the first real RTT sample re-aims the lead at once
    resync = false;
    if (err > jump || err < -jump) {
      stats.jumps++;
      G = Math.max(newest, Math.round(tgt)); acc = 0;
      for (let i = 0; i < H; i++) histTick[i] = -1;
      for (let t = G - INPUT_REDUNDANCY; t < G; t++) {          // no stale bytes in the redundancy window
        const s = t & RMASK;
        if (t >= 0 && inTick[s] !== t) { inRing[s * FB] = 0; inRing[s * FB + 1] = 0; inRing[s * FB + 2] = 0; inTick[s] = t; }
      }
      keyPending = keyPending || keyTick >= 0;
      err = 0;
    } else {
      const d = cfg.dilation, sp = 1 + Math.max(-d, Math.min(d, err * cfg.dilationGain));
      acc += (dtMs / TICK_MS) * sp;
      n = Math.floor(acc); acc -= n;
      if (n > 4) n = 4;
    }
    // ---- record + send inputs for the new ticks ----
    const Gold = G;
    for (let k = 0; k < n; k++) {
      const t = G + k, s = t & RMASK;
      if (t <= sentMax && inTick[s] === t) {
        // already sent before a backward jump: keep it; remember a press made meanwhile
        if (input.fire && !skipFire) deferFire = true;
        if (input.fire2 && !skipFire2) deferFire2 = true;
        skipFire = input.fire; skipFire2 = input.fire2;
      } else {
        let rec = input;
        if ((deferFire && !lastFire && !input.fire) || (deferFire2 && !lastFire2 && !input.fire2)) {
          rec = recInp; recInp.ang = input.ang; recInp.mag = input.mag; recInp.shoot = !!input.shoot; recInp.thru = !!input.thru; recInp.sprint = !!input.sprint; recInp.keeper = !!input.keeper; recInp.skReq = input.skReq | 0;   // U9: keep SHOOT / THRU (U10: SPRINT, U11: KEEPER)
          recInp.fire = input.fire || (deferFire && !lastFire); recInp.fire2 = input.fire2 || (deferFire2 && !lastFire2);
        }
        deferFire = false; deferFire2 = false;
        encodeInput(rec, inRing, s * FB); inTick[s] = t;
        if (rec.fire && !lastFire) stats.presses++;
        if (rec.fire2 && !lastFire2) stats.presses2++;
        lastFire = rec.fire; lastFire2 = rec.fire2;
        skipFire = lastFire; skipFire2 = lastFire2;
        if (t > sentMax) sentMax = t;
      }
      encodeInputPacket(t, Math.round(nowMs), newest, inRing, RMASK, pktBuf);
      send('u', pktBuf);
    }
    G += n;
    stats.ticks += n;
    // ---- reconcile / predict ----
    const idxBefore = pred.ctrlOf[guestSlot];
    const bx = idxBefore >= 0 ? pred.players[idxBefore].x : 0, by = idxBefore >= 0 ? pred.players[idxBefore].y : 0;
    if (newest > baseTick || keyPending) {
      if (newest >= G) G = newest;
      G = rebase(G);
      // correction at the old frontier → visual offset
      const s = Gold % H;
      if (idxBefore >= 0 && histTick[s] === Gold && hist[s].ctrlOf[guestSlot] === idxBefore) {
        const q = hist[s].players[idxBefore];
        const ex = bx - q.x, ey = by - q.y, e2 = ex * ex + ey * ey;
        if (e2 > cfg.reconcileSnapM * cfg.reconcileSnapM) { offX = 0; offY = 0; stats.snaps++; }
        else { offX += ex; offY += ey; if (e2 > cfg.reconcileIgnoreM * cfg.reconcileIgnoreM) stats.corrections++; }
      }
      // prediction error at the snapshot tick: what we displayed for it vs the host
      measure(newest);
    } else {
      copyInto(w, pred);
      while (w.tick < G) { store(w); stepW(); }
      store(w);
    }
    copyInto(pred, w);
    // remember what we display for tick G
    const gi = pred.ctrlOf[guestSlot], fs = G & RMASK;
    if (gi >= 0) { firstX[fs] = pred.players[gi].x; firstY[fs] = pred.players[gi].y; firstIdx[fs] = gi; firstTick[fs] = G; }
    // ---- smoothing decay ----
    const kDecay = dtMs > 0 ? exp(-dtMs / 1000 / cfg.offsetDecayS) : 1;
    offX *= kDecay; offY *= kDecay;
    // the ball blends quickly onto the feet when a dribble starts (a trap), slower otherwise
    const kBall = dtMs > 0 ? exp(-dtMs / 1000 / (ballSrc ? cfg.dribbleBlendS : cfg.ballBlendS)) : 1;
    bOffX *= kBall; bOffY *= kBall; bOffZ *= kBall;
    buildView(nowMs, dtMs);
    // ---- 30 Hz snapshot request when the RTT is high ----
    if (haveRtt) {
      const lo = cfg.slowRateRttMs[0], hi = cfg.slowRateRttMs[1];
      if (snapEvery === 1 && rtt > hi) { snapEvery = 2; send('r', '{"t":"rate","every":2}'); }
      else if (snapEvery === 2 && rtt < lo) { snapEvery = 1; send('r', '{"t":"rate","every":1}'); }
    }
    return n;
  }

  /** Prediction error for snapshot tick S: displayed prediction vs authoritative position. */
  let lastMeasured = -1;
  function measure(S) {
    if (S <= lastMeasured) return;          // a pending keyframe can rebase on the same snapshot again: count it once
    const fs = S & RMASK;
    if (firstTick[fs] !== S) return;
    const s = S % H;
    if (histTick[s] !== S) return;
    const a = hist[s];                       // = snapshot S fields after rebase
    const i = firstIdx[fs];
    if (a.ctrlOf[guestSlot] !== i || a.phase !== 'play') return;
    lastMeasured = S;
    const p = a.players[i], dx = firstX[fs] - p.x, dy = firstY[fs] - p.y;
    const e = Math.sqrt(dx * dx + dy * dy);
    if (e > stats.maxErr) stats.maxErr = e;
    if (stats.predErr) stats.predErr.push(e);
    if (o.onMeasure) o.onMeasure(e, a, i, S);
  }

  // --------------------------------------------------------------------------
  // View: interpolation of everything but the predicted player
  // --------------------------------------------------------------------------
  /** br[0] = newest snapshot tick ≤ R, br[1] = oldest one > R (−1 = none). */
  const br = new Int32Array(2);
  function bracket(R) {
    let t0 = -1, t1 = -1;
    for (let k = 0; k < SNAPS; k++) {
      const t = snapTick[k];
      if (t < 0) continue;
      if (t <= R) { if (t > t0) t0 = t; }
      else if (t1 < 0 || t < t1) t1 = t;
    }
    br[0] = t0; br[1] = t1;
    return br;
  }

  function buildView(nowMs, dtMs = 0) {
    // D from jitter (slew-limited)
    const Dt = Math.max(cfg.interpMin, Math.min(cfg.interpMax, Math.ceil(jit / TICK_MS) + 2)) * snapEvery;
    D += Math.max(-cfg.interpSlew, Math.min(cfg.interpSlew, Dt - D));
    // render time: the snapshot tick that would be arriving now, minus D
    const R = Math.max(0, nowMs / TICK_MS + hostOffset - D);
    bracket(R);
    let t0 = br[0], t1 = br[1];
    if (t0 < 0) { t0 = t1 >= 0 ? t1 : newest; t1 = -1; }
    if (iaTick !== t0) { decodeSnapshot(snapView[t0 & SMASK], ia, guestSlot, meta); iaTick = t0; }
    let a = 0, extra = 0;
    if (t1 >= 0) {
      if (ibTick !== t1) { decodeSnapshot(snapView[t1 & SMASK], ib, guestSlot, meta); ibTick = t1; }
      a = (R - t0) / (t1 - t0);
    } else extra = Math.min(cfg.extrapolateTicks, R - t0);

    copyInto(view, pred);
    // header / discrete fields from the older bracket
    view.phase = ia.phase; view.half = ia.half; view.clock = ia.clock;
    copyKoFields(view, ia);      // knockout: shootout tallies as shown (pens panel), with the phase
    view.score[0] = ia.score[0]; view.score[1] = ia.score[1];
    view.tick = pred.tick;
    const gi = pred.ctrlOf[guestSlot];
    if (gi !== predIdx) {
      // switched: start the new player at its interpolated position (if near)
      if (gi >= 0) {
        const q = ia.players[gi], p = pred.players[gi], ex = q.x - p.x, ey = q.y - p.y;
        if (ex * ex + ey * ey < cfg.reconcileSnapM * cfg.reconcileSnapM) { offX = ex; offY = ey; } else { offX = 0; offY = 0; }
      }
      predIdx = gi;
    }
    view.ctrlOf[hostSlot] = ia.ctrlOf[hostSlot];
    view.ctrlOf[guestSlot] = gi;
    const dtT = t1 >= 0 ? (t1 - t0) / 60 : 1 / 60;
    for (let i = 0; i < view.players.length; i++) {
      const v = view.players[i], p0 = ia.players[i];
      if (i === gi) { v.x += offX; v.y += offY; v.ctrl = guestSlot; continue; }
      v.act = p0.act; v.actT = p0.actT + (a * dtT); v.card = p0.card; v.sentOff = p0.sentOff;
      v.ctrl = p0.ctrl === guestSlot ? -1 : p0.ctrl;
      if (t1 >= 0) {
        const p1 = ib.players[i];
        v.x = p0.x + (p1.x - p0.x) * a; v.y = p0.y + (p1.y - p0.y) * a;
        v.vx = (p1.x - p0.x) / dtT; v.vy = (p1.y - p0.y) / dtT;
        let d = p1.face - p0.face;
        if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
        v.face = p0.face + d * a;
      } else { v.x = p0.x; v.y = p0.y; v.face = p0.face; v.vx = 0; v.vy = 0; }
    }
    smoothPlayers(dtMs);
    // ---- ball ----
    const vb = view.ball, pb = pred.ball;
    const dribble = gi >= 0 && ia.ball.owner === gi && pb.owner === gi && !(pb.flags & HELD);
    let x, y, z, vx, vy, vz;
    if (dribble) {
      x = pb.x + offX + smX[gi]; y = pb.y + offY + smY[gi]; z = pb.z; vx = pb.vx; vy = pb.vy; vz = pb.vz;
      vb.owner = gi;
    } else {
      const b0 = ia.ball;
      if (t1 >= 0) {
        const b1 = ib.ball, h = dtT, t = a, t2 = t * t, t3 = t2 * t;
        const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
        x = h00 * b0.x + h10 * h * b0.vx + h01 * b1.x + h11 * h * b1.vx;
        y = h00 * b0.y + h10 * h * b0.vy + h01 * b1.y + h11 * h * b1.vy;
        z = h00 * b0.z + h10 * h * b0.vz + h01 * b1.z + h11 * h * b1.vz;
        vx = b0.vx + (b1.vx - b0.vx) * a; vy = b0.vy + (b1.vy - b0.vy) * a; vz = b0.vz + (b1.vz - b0.vz) * a;
      } else {
        const s = extra / 60;
        x = b0.x + b0.vx * s; y = b0.y + b0.vy * s; z = b0.z + b0.vz * s; vx = b0.vx; vy = b0.vy; vz = b0.vz;
      }
      if (z < 0) z = 0;
      vb.owner = b0.owner;
      vb.flags = b0.flags; vb.spin = b0.spin;
    }
    const src = dribble ? 1 : 0;
    if (src !== ballSrc) {
      // blend from the previously shown ball to the new source
      const ex = view0.x - x, ey = view0.y - y, ez = view0.z - z;
      if (ex * ex + ey * ey + ez * ez < cfg.ballBlendMaxM * cfg.ballBlendMaxM) { bOffX = ex; bOffY = ey; bOffZ = ez; }
      else { bOffX = 0; bOffY = 0; bOffZ = 0; }
      ballSrc = src;
    }
    vb.x = x + bOffX; vb.y = y + bOffY; vb.z = Math.max(0, z + bOffZ);
    vb.vx = vx; vb.vy = vy; vb.vz = vz;
    view0.x = vb.x; view0.y = vb.y; view0.z = vb.z;
    guest.dribbling = dribble;
  }
  const view0 = { x: 0, y: 0, z: 0 };

  // U7 (owner: "online, players jump when I tackle / do certain actions"): a last smoothing layer on
  // every drawn player. The guest view mixes two timelines — its controlled player is predicted
  // (ahead of the host by the lead) and everybody else is interpolated (behind by D) — so every
  // control switch (each pass hands control to the receiver; FIRE taps switch) moved the old player
  // back 1–2.5 m and the new one forward 2–6 m in one frame, and reconciliation snaps did the same.
  // Any displayed step faster than viewMaxSpeed_mps (but shorter than viewTeleport_m: restarts,
  // kick-off placement) is absorbed into a per-player offset that decays with viewSmooth_s.
  const NP = view.players.length;
  const smX = new Float64Array(NP), smY = new Float64Array(NP), dispX = new Float64Array(NP), dispY = new Float64Array(NP);
  let haveDisp = false;
  function smoothPlayers(dtMs) {
    const P = view.players;
    if (!haveDisp || dtMs <= 0) {
      for (let i = 0; i < NP; i++) { dispX[i] = P[i].x + smX[i]; dispY[i] = P[i].y + smY[i]; P[i].x = dispX[i]; P[i].y = dispY[i]; }
      haveDisp = true;
      return;
    }
    const k = exp(-dtMs / 1000 / cfg.viewSmoothS), maxStep = cfg.viewMaxSpeed * dtMs / 1000, tp2 = cfg.viewTeleportM * cfg.viewTeleportM;
    for (let i = 0; i < NP; i++) {
      const p = P[i];
      let ox = smX[i] * k, oy = smY[i] * k;
      const dx = p.x + ox - dispX[i], dy = p.y + oy - dispY[i], d2 = dx * dx + dy * dy;
      if (d2 > tp2) { ox = 0; oy = 0; }                       // a real teleport: show it
      else if (d2 > maxStep * maxStep) {                       // too fast to be running: keep most of the step for later
        const d = Math.sqrt(d2), f = 1 - maxStep / d;
        ox -= dx * f; oy -= dy * f;
      }
      if (ox * ox + oy * oy < 1e-6) { ox = 0; oy = 0; }
      smX[i] = ox; smY[i] = oy;
      p.x += ox; p.y += oy;
      dispX[i] = p.x; dispY[i] = p.y;
    }
  }

  const guest = {
    sim, guestSlot, hostSlot, stats, events, view, pred, dribbling: false,
    receive, frame,
    get started() { return started; },
    get tick() { return G; },
    get newestSnapshot() { return newest; },
    get rtt() { return rtt; },
    get jitter() { return jit; },
    get lead() { return G - hostTickAt(lastNow); },
    get interpDelay() { return D; },
    get leadExtra() { return leadExtra; },
    get offset() { return Math.sqrt(offX * offX + offY * offY); },
  };
  return guest;
}

/**
 * Convenience for tests and the dev scene: host + guest wired through a link
 * ({ a, b, advance }) — a = host side, b = guest side.
 */
export function wireLoopback(link, hostOpts, guestOpts) {
  const host = createHost({ ...hostOpts, send: (ch, d) => link.a.send(ch, d) });
  const guest = createGuest({ ...guestOpts, send: (ch, d) => link.b.send(ch, d) });
  link.a.onmessage = (ch, d) => host.receive(ch, d);
  link.b.onmessage = (ch, d) => guest.receive(ch, d);
  return { host, guest };
}

export { INPUT_REDUNDANCY };
