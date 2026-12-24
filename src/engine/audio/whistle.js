// whistle.js — U96 (D-U96-4, owner: "the whistles sound too synthetic"): whistles computed sample by sample into small buffers,
// once per context, instead of steady oscillators. No recordings: the sound is modelled.
//
//   refWhistle(ac, pattern)   the referee's pea whistle: breath blown through a chamber (a tone that is never quite still, its
//                             overtones and the air round it), the pea that chops it irregularly 30-40 times a second, the pitch that
//                             climbs with the breath and falls at the end, and the stadium's answer
//   fingerWhistle(ac, k)      one person whistling with his fingers in the stands, far away (k = 0..FINGERS - 1)
// → AudioBuffer (mono, RATE Hz)

export const FINGERS = 6;
const RATE = 32000, TAU = 2 * Math.PI, cache = new WeakMap();

function rng(seed) { let s = seed | 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

/** The air of a big ground: a few distinct returns, then a short diffuse tail, duller each time. In place. */
function stadium(d, wet) {
  const taps = [[0.043, 0.3], [0.071, 0.22], [0.118, 0.26], [0.187, 0.18], [0.263, 0.12]], n = d.length, out = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (const [t, g] of taps) { const j = i - Math.round(t * RATE); if (j >= 0) v += d[j] * g; }
    lp += (v - lp) * 0.45; out[i] = lp;
  }
  for (const [t, g] of [[0.0297, 0.72], [0.0371, 0.7], [0.0411, 0.68]]) {       // combs, damped
    const L = Math.round(t * RATE), y = new Float32Array(n); let f = 0;
    for (let i = 0; i < n; i++) { const b = i >= L ? y[i - L] : 0; f += (b - f) * 0.5; y[i] = out[i] * 0.3 + f * g; }
    for (let i = 0; i < n; i++) out[i] += y[i] * 0.33;
  }
  for (let i = 0; i < n; i++) d[i] += out[i] * wet;
}
function toBuffer(ac, d, peak) {
  let m = 1e-6; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > m) m = a; }
  const b = ac.createBuffer(1, d.length, RATE), o = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) o[i] = d[i] / m * peak;
  return b;
}
function kept(ac, key, make) {
  let c = cache.get(ac); if (!c) cache.set(ac, c = new Map());
  let b = c.get(key); if (!b) c.set(key, b = make());
  return b;
}

export function refWhistle(ac, pattern) {
  return kept(ac, `ref:${JSON.stringify(pattern)}`, () => {
    const end = Math.max(...pattern.map(([t, l]) => t + l)), d = new Float32Array(Math.ceil((end + 0.75) * RATE)), R = rng(0x2f6e2b1 + Math.round(end * 977));
    for (const [t0, len] of pattern) {
      const n = Math.round(len * RATE), i0 = Math.round(t0 * RATE);
      let ph = R() * TAU, ph2 = R() * TAU, pea = R(), peaHz = 34, amp = 0, wob = 0, n1 = 0, n2 = 0;
      for (let i = 0; i < n + 1400 && i0 + i < d.length; i++) {
        const t = i / RATE, left = (n - i) / RATE;
        // the breath: a quick push, a little unsteady, let go at the end
        const want = left > 0 ? Math.min(1, 0.35 + t * 26) * (1 - 0.1 * Math.min(1, t / 0.6)) : 0;
        amp += (want - amp) * (left > 0 ? 0.004 : 0.0035);
        wob += ((R() - 0.5) * 0.9 - wob) * 0.0016;                         // slow drift of the blow
        // the pea goes round the chamber: each turn a little different; at the hole it chokes the tone
        pea += peaHz * (0.75 + 0.35 * amp) / RATE;
        if (pea >= 1) { pea -= 1; peaHz = 29 + R() * 12; }
        const shut = pea < 0.42 ? Math.sin(Math.PI * pea / 0.42) : 0, open = 1 - 0.78 * shut * shut;
        const f = 2420 + 330 * amp + 260 * wob - 150 * shut + (left < 0 ? 2200 * left * 4 : 0);
        ph += TAU * f / RATE; ph2 += TAU * (f * 1.057 + 14) / RATE;            // two chambers that do not quite agree
        const a = amp * open;
        // the air: noise round the tone, stronger while the pea chokes it
        const w = R() * 2 - 1; n1 += 0.52 * (w - n1); n2 += 0.3 * (n1 - n2); const hiss = n1 - n2;
        d[i0 + i] += a * (Math.sin(ph + 0.16 * hiss * 6) + 0.42 * Math.sin(ph2) + 0.2 * a * Math.sin(2 * ph) + 0.09 * a * Math.sin(3 * ph)) + amp * hiss * (0.22 + 0.35 * shut);
      }
    }
    stadium(d, 0.55);
    return toBuffer(ac, d, 0.33);
  });
}

// how people whistle with their fingers: [length s, pitch at 0, 1/3, 2/3, 1 (Hz)]
const CALLS = [[0.62, 1500, 2650, 2500, 1500], [0.85, 1900, 2350, 2420, 2250], [0.5, 2500, 1800, 1500, 1350], [0.95, 1450, 2050, 2900, 2700], [0.7, 2150, 2900, 2200, 1500], [0.8, 1700, 1800, 2600, 1650]];
export function fingerWhistle(ac, k = 0) {
  const c = ((k % FINGERS) + FINGERS) % FINGERS;
  return kept(ac, `finger:${c}`, () => {
    const [len, ...p] = CALLS[c], n = Math.round(len * RATE), d = new Float32Array(n + Math.round(0.6 * RATE)), R = rng(0x5bd1e995 + c * 7919);
    let ph = 0, wob = 0, n1 = 0, n2 = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n * 3, s = Math.min(2, u | 0), v = u - s, e = v * v * (3 - 2 * v);
      wob += ((R() - 0.5) * 1.6 - wob) * 0.004;
      ph += TAU * (p[s] + (p[s + 1] - p[s]) * e) * (1 + 0.05 * wob) / RATE;
      const x = i / n, a = Math.min(1, x / 0.09) * Math.min(1, (1 - x) / 0.25) * (0.8 + 0.5 * wob), w = R() * 2 - 1;
      n1 += 0.4 * (w - n1); n2 += 0.18 * (n1 - n2);
      d[i] = a * (Math.sin(ph) + 0.16 * Math.sin(2 * ph) + 0.55 * (n1 - n2));
    }
    stadium(d, 1.1);
    return toBuffer(ac, d, 0.3);
  });
}
