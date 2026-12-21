// rstick.js — U56 (D-U56-2): dribble gestures on the pad's right stick → InputFrame.skReq (game/state.js SKREQ).
//
// Presentation-side input code (Math.* is fine): it runs once per sim tick in the input layer
// (input/index.js poll), so the request it puts into the InputFrame is plain input data — the sim stays
// deterministic and rollback-safe (the frame is what gets sent, replayed and hashed).
//
// A gesture starts when the stick, resting in the centre, reaches the rim (|v| ≥ rim) and ends when it
// rests in the centre again for rest ticks. While it lasts the recognizer keeps the first rim direction,
// the rim visits (a new one when the stick is on the rim again > zigDeg away from the last) and the signed
// sweep of the angle while the stick is out (|v| ≥ outer; a pass through the centre adds nothing). At the end:
//   |sweep| ≥ spinDeg               SPIN  (octant where it ended, sweep sign)      → ROULETTE (fires as soon as the
//                                                                                    sweep gets there, stick still out)
//   two rim visits ≥ zigDeg apart   ZIG   (first direction)                        → STEPOVER feinting that way
//   otherwise                       FLICK (first direction, 16 directions)         → KNOCK-ON / CUT / DRAG-BACK
//                                                                                    (/ ROULETTE on the back diagonal)
// A gesture longer than maxTicks is no request (holding the stick out does nothing). R3 (the stick pressed,
// edge) = R3 (stepover, side automatic). The code is held for hold ticks (a request made while he is not
// quite ready — still in a kick's follow-through, cooldown ending — still lands; the sim starts one move,
// the move's cooldown covers the rest).
//
//   const g = createStickGestures(cfg?);     // one per pad
//   g.update(x, y, r3) → code                // once per tick: axes 2 / 3 (y down) and button 11
//   g.reset()

import { SKREQ } from '../../game/state.js';

export const RSTICK_DEFAULTS = Object.freeze({ centre: 0.3, outer: 0.5, rim: 0.7, rest: 4, maxTicks: 40, hold: 8, zigDeg: 110, spinDeg: 160 });

const TAU = Math.PI * 2;
const wrap = (a) => { a %= TAU; if (a > Math.PI) a -= TAU; else if (a < -Math.PI) a += TAU; return a; };
const dir16 = (a) => ((Math.round(a / TAU * 16) % 16) + 16) % 16;
const oct8 = (a) => ((Math.round(a / TAU * 8) % 8) + 8) % 8;

export function createStickGestures(cfg = {}) {
  const C = { ...RSTICK_DEFAULTS, ...cfg };
  const zig = C.zigDeg * Math.PI / 180, spin = C.spinDeg * Math.PI / 180;
  // phase: 0 = waiting for the centre, 1 = idle (in the centre), 2 = gesture running
  let phase = 0, t = 0, restT = 0, first = 0, lastVisit = 0, visits = 0, sweep = 0, lastAng = 0, wasOut = false, endAng = 0;
  let out = 0, outT = 0, prevR3 = false;
  function emit(code) { out = code; outT = C.hold; }
  function classify() {
    if (Math.abs(sweep) >= spin) return SKREQ.SPIN + oct8(endAng) * 2 + (sweep > 0 ? 1 : 0);
    if (visits >= 2) return SKREQ.ZIG + dir16(first);
    return SKREQ.FLICK + dir16(first);
  }
  const g = {
    cfg: C,
    reset() { phase = 0; out = 0; outT = 0; prevR3 = false; },
    update(x, y, r3 = false) {
      x = +x || 0; y = +y || 0;
      const m = Math.hypot(x, y), a = Math.atan2(y, x);
      if (r3 && !prevR3) { emit(SKREQ.R3); phase = 0; }
      prevR3 = !!r3;
      if (phase === 0) { if (m < C.centre) phase = 1; }
      else if (phase === 1) {
        if (m >= C.rim) { phase = 2; t = 0; restT = 0; first = a; lastVisit = a; visits = 1; sweep = 0; lastAng = a; wasOut = true; endAng = a; }
      } else {
        t++;
        if (t > C.maxTicks) phase = 0;   // held out: no request
        else if (m >= C.outer) {
          if (wasOut) sweep += wrap(a - lastAng);
          lastAng = a; wasOut = true; endAng = a; restT = 0;
          if (m >= C.rim && Math.abs(wrap(a - lastVisit)) > zig) { visits++; lastVisit = a; }
          if (Math.abs(sweep) >= spin) { emit(classify()); phase = 0; }   // a half circle fires at once (no release)
        } else {
          wasOut = false;
          if (m < C.centre) { if (++restT >= C.rest) { emit(classify()); phase = 1; } }
          else restT = 0;
        }
      }
      if (outT > 0) { outT--; return out; }
      return 0;
    },
  };
  return g;
}
