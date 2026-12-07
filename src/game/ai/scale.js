// scale.js — AI tuning for the active pitch size (U2, D-U2-game-2).
//
// ai.json was tuned on the 4/3 pitch (U1). Size-tied keys (formation depths
// and spans, pass / long-ball ranges, value range, keeper throw) are listed in
// ai.json `pitchScaling.keys` as "section.key": exponent; on another pitch
// they are multiplied by k^exponent, k = PITCH_SCALE / pitchScaling.ref
// (exponent 1: a distance that spans the pitch; −1: value per metre; 0.5:
// partly tied; 1.5: attackShift_m, D-U2-fix-game-1). Keys tied to the goal, box, ball or player (shooting range,
// cross zone, press / mark distances in metres) are not listed and keep their
// value. On the reference pitch scaledAi returns T.ai itself (no copy), so the
// default pitch runs exactly the U1 tuning.
//
// Not in the sim hot path: rebuilt only when the pitch, T.ai or T.ai.level change.

// k^e for the exponents ai.json may use (exact IEEE ops only: determinism lint)
function kPow(k, e) {
  switch (e) {
    case 1: return k;
    case -1: return 1 / k;
    case 1.5: return k * Math.sqrt(k);
    case 0.5: return Math.sqrt(k);
    case -0.5: return 1 / Math.sqrt(k);
    case 2: return k * k;
    case 0: return 1;
    default: throw new Error(`ai.pitchScaling: exponent ${e} not supported (use ±1, ±0.5, 1.5, 2, 0)`);
  }
}

/** AI tuning view for pitch scale ps: T.ai itself on the reference pitch, else a scaled copy. */
export function scaledAi(ai, ps) {
  const S = ai.pitchScaling;
  if (!S || !S.keys) return ai;
  const k = ps / (S.ref ?? 4 / 3);
  if (Math.abs(k - 1) < 1e-9) return ai;
  const out = { ...ai };
  const copied = new Set();
  for (const path of Object.keys(S.keys)) {
    const dot = path.indexOf('.');
    const sec = path.slice(0, dot), key = path.slice(dot + 1);
    if (!ai[sec] || typeof ai[sec][key] !== 'number') continue;
    if (!copied.has(sec)) { out[sec] = { ...ai[sec] }; copied.add(sec); }
    out[sec][key] = ai[sec][key] * kPow(k, S.keys[path]);
  }
  return out;
}
