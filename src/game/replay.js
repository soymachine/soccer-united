// replay.js — the goal-replay ring buffer (SYNTHESIS §2.9, §4 `replay.js`;
// data/tuning/camera.json `replay`). Presentation only: it copies what the
// sim and the view produced and never feeds the sim.
//
// Per sim tick it keeps (slot = tick mod CAP):
//   - the MatchState after the step (state.js copyInto: plain data, no
//     allocation) and the two InputFrames that produced it (2-byte codec
//     form, state.encodeInput; absent = CPU) — the authoritative record: the
//     sim re-run from any buffered state with the buffered inputs reproduces
//     the following states bit for bit (tests/replay.test.mjs);
//   - the tick's sim events, compacted (kind + 3 numbers) so the replay can
//     re-trigger the sounds;
//   - the VIEW as drawn: the 22 figures' pose data (CharacterDraw joints /
//     axes / root / facing), the ball view and the integer camera. The
//     figures' animators carry history (locomotion phase, fades) that a
//     state alone does not determine, so playing the recorded poses back is
//     what makes a replayed frame EQUAL the original frame.
//
//   const rp = createReplay({ T, setup });
//   rp.record(state, inputs, events)      // after each sim step (inputs[s] = InputFrame | null)
//   rp.recordView(tick, view)              // after the live view is built (the last frame of a tick wins)
//   rp.oldest / rp.newest                  // buffered tick range (states)
//   rp.stateAt(tick)                       // the buffered MatchState (read-only) or null
//   rp.inputAt(tick, slot, out)            // → out (InputFrame) or null when that slot was CPU
//   rp.eventsAt(tick)                      // → reused array of reused { kind, power, speed, bar, why, type, ... }
//   rp.bind(mv)                            // copy the static draw fields (kits, looks) from the live match view
//   rp.viewAt(tick, view, frac)            // fill view.characters / view.ball / view.camPx from the track;
//                                          //   frac ∈ [0,1): in-between of tick and tick+1 (slow motion)
//   rp.keep(from, to)                      // U80: a copy of the view track of those ticks (a clip) or null
//   rp.clipAt(clip, i, view)               // fill view with frame i of a clip (0 .. clip.n - 1)
//   rp.reset()                             // forget everything (new half / new match)
//
// Memory (CAP = (replay_s + bufferExtra_s)·60 = 630 slots): states ≈ 630
// MatchStates, poses 630·22·81 f32 (4.5 MB) + 630·22·6 f64. No allocation per
// tick after creation.

import { createMatch, copyInto, encodeInput, decodeInput, EVENT_KINDS, INPUT_FRAME } from './state.js';
import { SY, SZ } from './pitch.js';

const NP = 23;                 // figures: 22 players + the referee (U3, view/referee.js REF_ID 22)
const JN = 18 * 3, AX = 27;    // CharacterDraw joints (Float32Array 54) + axes (27)
const PF = JN + AX;            // f32 per figure per slot
const PS = 6;                  // f64 per figure: rootX, rootY, depthKey, yawStep, face, flags
const BV = 8;                  // ball view: x, y, z, rot0..3, hidden
const EV_MAX = 8;              // events kept per tick (the rest are dropped: audio only)
const EV_F = 4;                // kind index, a, b, code
// string fields of events, coded as small ints for the compact record
const CODES = ['', 'pass', 'shot', 'chip', 'lob', 'cross', 'header', 'volley', 'throw', 'punt', 'gkthrow', 'throwin', 'clear',
  'foul', 'out', 'goal', 'half', 'end', 'kickoff', 'corner', 'goalkick'];
const codeOf = (s) => { if (!s) return 0; for (let i = 1; i < CODES.length; i++) if (CODES[i] === s) return i; return 0; };

export function createReplay({ T, setup, seconds = null }) {
  const R = (T.camera && T.camera.replay) || {};
  const hz = (T.gameplay && T.gameplay.sim && T.gameplay.sim.rate_hz) || 60;
  const CAP = Math.ceil((seconds ?? ((R.replay_s ?? 8) + (R.bufferExtra_s ?? 2.5))) * hz);

  const states = new Array(CAP);
  for (let i = 0; i < CAP; i++) states[i] = createMatch(setup);
  const sTick = new Int32Array(CAP).fill(-1);
  const inp = new Uint8Array(CAP * 2 * INPUT_FRAME), inpOn = new Uint8Array(CAP * 2);
  const ev = new Float32Array(CAP * EV_MAX * EV_F), evN = new Uint8Array(CAP);
  // view track
  const vTick = new Int32Array(CAP).fill(-1);
  const vN = new Uint8Array(CAP), vOrder = new Int8Array(CAP * NP);
  const vF = new Float32Array(CAP * NP * PF), vS = new Float64Array(CAP * NP * PS);
  const vBall = new Float64Array(CAP * BV), vCam = new Int32Array(CAP * 2);

  const rp = {
    CAP, oldest: -1, newest: -1, stats: { recorded: 0, views: 0, evDropped: 0 },
    draws: [], ball: { x: 0, y: 0, z: 0, rot: [1, 0, 0, 0], hidden: false },
  };
  const slotOf = (tick) => ((tick % CAP) + CAP) % CAP;

  rp.reset = () => { sTick.fill(-1); vTick.fill(-1); rp.oldest = rp.newest = -1; };

  /** After a sim step: state (tick = the step's result), inputs [InputFrame|null ×2], events. */
  rp.record = (state, inputs, events) => {
    const t = state.tick, s = slotOf(t);
    if (rp.newest >= 0 && t !== rp.newest + 1) rp.reset();      // a gap (rewind / new match): start over
    copyInto(states[s], state);
    sTick[s] = t;
    for (let k = 0; k < 2; k++) {
      const f = inputs ? inputs[k] : null;
      inpOn[s * 2 + k] = f ? 1 : 0;
      if (f) encodeInput(f, inp, (s * 2 + k) * INPUT_FRAME);
    }
    let n = 0;
    if (events) for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (n >= EV_MAX) { rp.stats.evDropped++; break; }
      const o = (s * EV_MAX + n) * EV_F;
      ev[o] = EVENT_KINDS.indexOf(e.kind);
      ev[o + 1] = e.power ?? e.speed ?? 0;
      ev[o + 2] = e.bar ?? e.catch ?? e.won ?? e.own ?? e.penalty ?? 0;
      ev[o + 3] = codeOf(e.type || e.why);
      n++;
    }
    evN[s] = n;
    vTick[s] = -1;                                  // the view for this tick comes with the next render
    rp.newest = t;
    if (rp.oldest < 0) rp.oldest = t;
    if (rp.newest - rp.oldest >= CAP) rp.oldest = rp.newest - CAP + 1;
    rp.stats.recorded++;
  };

  /** After the live view for state tick `tick` is built (view.characters / ball / camPx). */
  rp.recordView = (tick, view) => {
    const s = slotOf(tick);
    if (sTick[s] !== tick) return;
    const list = view.characters || [];
    const n = list.length < NP ? list.length : NP;
    for (let k = 0; k < n; k++) {
      const d = list[k], i = d.id;
      vOrder[s * NP + k] = i;
      const fo = (s * NP + i) * PF, so = (s * NP + i) * PS;
      const J = d.joints, A = d.axes;
      for (let j = 0; j < JN; j++) vF[fo + j] = J[j];
      for (let j = 0; j < AX; j++) vF[fo + JN + j] = A[j];
      vS[so] = d.rootPx[0]; vS[so + 1] = d.rootPx[1]; vS[so + 2] = d.depthKey;
      vS[so + 3] = d.yawStep; vS[so + 4] = d.face; vS[so + 5] = d.flags;
    }
    vN[s] = n;
    const b = view.ball, bo = s * BV;
    if (b) {
      vBall[bo] = b.x; vBall[bo + 1] = b.y; vBall[bo + 2] = b.z;
      vBall[bo + 3] = b.rot[0]; vBall[bo + 4] = b.rot[1]; vBall[bo + 5] = b.rot[2]; vBall[bo + 6] = b.rot[3];
      vBall[bo + 7] = b.hidden ? 1 : 0;
    } else vBall[bo + 7] = 2;                       // no ball view
    // the view CENTRE is recorded (U2: the frame size can change between the live tick
    // and the replay — zoom / resize — and the replay keeps what was in the middle)
    vCam[s * 2] = view.camPx[0] + ((view.frameW || 320) >> 1); vCam[s * 2 + 1] = view.camPx[1] + ((view.frameH || 256) >> 1);
    vTick[s] = tick;
    rp.stats.views++;
  };

  const has = (tick) => tick >= rp.oldest && tick <= rp.newest && rp.oldest >= 0 && sTick[slotOf(tick)] === tick;
  rp.has = has;
  rp.stateAt = (tick) => (has(tick) ? states[slotOf(tick)] : null);
  rp.inputAt = (tick, slot, out) => {
    if (!has(tick)) return null;
    const s = slotOf(tick);
    if (!inpOn[s * 2 + slot]) return null;
    return decodeInput(inp, (s * 2 + slot) * INPUT_FRAME, out);
  };

  // reused event records for eventsAt (audio re-trigger in the replay)
  const evOut = [], evPool = [];
  for (let i = 0; i < EV_MAX; i++) evPool.push({ t: 0, kind: '', power: 0, speed: 0, bar: 0, catch: 0, won: 0, own: 0, why: '', type: '', replay: true });
  rp.eventsAt = (tick) => {
    evOut.length = 0;
    if (!has(tick)) return evOut;
    const s = slotOf(tick);
    for (let k = 0; k < evN[s]; k++) {
      const o = (s * EV_MAX + k) * EV_F, e = evPool[k];
      e.t = tick; e.kind = EVENT_KINDS[ev[o]] || '';
      e.power = e.speed = ev[o + 1];
      e.bar = e.catch = e.won = e.own = ev[o + 2];
      e.why = e.type = CODES[ev[o + 3]] || '';
      evOut.push(e);
    }
    return evOut;
  };

  /** Bind the static draw fields (kits, looks, ids) of the live match view's draws. */
  rp.bind = (mv) => {
    if (!mv) { rp.draws.length = 0; return; }
    for (let i = 0; i < NP; i++) {
      const src = i < mv.draws.length ? mv.draws[i] : mv.referee?.draw;
      if (!src) continue;
      let d = rp.draws[i];
      if (!d) d = rp.draws[i] = mv.cv.createDraw(i);
      d.objId = src.objId; d.kind = src.kind; d.pattern = src.pattern;
      Object.assign(d.ramps, src.ramps);
      d.look.hairStyle = src.look.hairStyle; d.look.height = src.look.height;
      d.restZ = src.restZ; d.armFree = !!src.armFree;
    }
  };

  /** Latest tick ≤ `tick` with a recorded view (a frame drop leaves a tick without one). */
  function viewTick(tick) {
    for (let t = tick; t >= rp.oldest && t > tick - 8; t--) if (vTick[slotOf(t)] === t) return t;
    return -1;
  }

  /**
   * Fill view (characters, ball, camPx) with the recorded frame of `tick`;
   * frac > 0 moves the roots, ball and camera part-way to tick + 1 (poses are
   * held: the clips are stepped anyway). Returns false if nothing is recorded.
   */
  rp.viewAt = (tick, view, frac = 0) => {
    const t0 = viewTick(tick);
    if (t0 < 0) return false;
    const s = slotOf(t0);
    const t1 = frac > 0 ? viewTick(tick + 1) : -1;
    const s1 = t1 > t0 ? slotOf(t1) : -1;
    return fill(live, s, s1, s1 >= 0 ? frac : 0, view);
  };
  const live = { vN, vOrder, vF, vS, vBall, vCam };
  /** Frame `s` of a track (part-way to frame `s1`) into the view. */
  function fill({ vN, vOrder, vF, vS, vBall, vCam }, s, s1, f, view) {
    const list = view.characters || (view.characters = []);
    const nRec = rp.draws.length ? vN[s] : 0;
    let n = 0;
    for (let k = 0; k < nRec; k++) {
      const i = vOrder[s * NP + k], d = rp.draws[i];
      if (!d) continue;
      const fo = (s * NP + i) * PF, so = (s * NP + i) * PS;
      const J = d.joints, A = d.axes;
      for (let j = 0; j < JN; j++) J[j] = vF[fo + j];
      for (let j = 0; j < AX; j++) A[j] = vF[fo + JN + j];
      let rx = vS[so], ry = vS[so + 1];
      if (f > 0) { const so1 = (s1 * NP + i) * PS; rx = Math.round(rx + (vS[so1] - rx) * f); ry = Math.round(ry + (vS[so1 + 1] - ry) * f); }
      d.rootPx[0] = rx; d.rootPx[1] = ry;
      d.depthKey = f > 0 ? SZ * (ry / SY) : vS[so + 2];
      d.yawStep = vS[so + 3]; d.face = vS[so + 4]; d.flags = vS[so + 5];
      list[n++] = d;
    }
    if (list.length !== n) list.length = n;
    const bo = s * BV, B = rp.ball;
    if (vBall[bo + 7] === 2) view.ball = null;
    else {
      B.x = vBall[bo]; B.y = vBall[bo + 1]; B.z = vBall[bo + 2];
      if (f > 0) { const b1 = s1 * BV; B.x += (vBall[b1] - B.x) * f; B.y += (vBall[b1 + 1] - B.y) * f; B.z += (vBall[b1 + 2] - B.z) * f; }
      B.rot[0] = vBall[bo + 3]; B.rot[1] = vBall[bo + 4]; B.rot[2] = vBall[bo + 5]; B.rot[3] = vBall[bo + 6];
      B.hidden = vBall[bo + 7] === 1;
      view.ball = B;
    }
    let cx = vCam[s * 2], cy = vCam[s * 2 + 1];
    if (f > 0) { cx = Math.round(cx + (vCam[s1 * 2] - cx) * f); cy = Math.round(cy + (vCam[s1 * 2 + 1] - cy) * f); }
    view.camPx[0] = cx - ((view.frameW || 320) >> 1); view.camPx[1] = cy - ((view.frameH || 256) >> 1);
    return true;
  }

  /** U80: the ticks from .. to, copied out of the ring (2.2 MB for four seconds). */
  rp.keep = (from, to) => {
    const slots = [];
    let seen = 0, last = -1;                         // a slow screen draws fewer frames than ticks: the last one is held
    for (let t = Math.max(from, rp.oldest); t <= Math.min(to, rp.newest); t++) {
      if (vTick[slotOf(t)] === t) { last = slotOf(t); seen++; }
      if (last >= 0) slots.push(last);
    }
    const n = slots.length;
    if (n < 60 || seen < 20) return null;
    const c = { n, from: Math.max(from, rp.oldest), vN: new Uint8Array(n), vOrder: new Int8Array(n * NP), vF: new Float32Array(n * NP * PF), vS: new Float64Array(n * NP * PS), vBall: new Float64Array(n * BV), vCam: new Int32Array(n * 2) };
    slots.forEach((s, i) => {
      c.vN[i] = vN[s];
      c.vOrder.set(vOrder.subarray(s * NP, (s + 1) * NP), i * NP);
      c.vF.set(vF.subarray(s * NP * PF, (s + 1) * NP * PF), i * NP * PF);
      c.vS.set(vS.subarray(s * NP * PS, (s + 1) * NP * PS), i * NP * PS);
      c.vBall.set(vBall.subarray(s * BV, (s + 1) * BV), i * BV);
      c.vCam.set(vCam.subarray(s * 2, (s + 1) * 2), i * 2);
    });
    return c;
  };
  rp.clipAt = (clip, i, view) => fill(clip, Math.max(0, Math.min(clip.n - 1, i | 0)), -1, 0, view);

  return rp;
}
