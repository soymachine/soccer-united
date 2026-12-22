// synth.js — procedural sound effects (SYNTHESIS §1.6 "crowd roar synthesised
// with WebAudio", §4 `audio/synth.js`). Every sound is built from oscillators,
// filters and one shared noise buffer at play time: no samples (the menu tune is
// music.js, the voices of the stands chant.js). Each voice schedules its nodes at `t` (AudioContext time), routes
// into `out` and lets them stop and be collected on their own.
//
//   VOICES[name](ac, out, t, a, b, noise)   a, b: per-voice parameters (0..1 strength etc.)
//
//   kick    a = power      sine thump 150→45 Hz + leather slap (band noise), louder/deeper with power
//   header  a = power      softer, higher thump
//   throw   a = power      a light slap
//   bounce  a = speed01    short low thud
//   post    a = speed01, b = 1 for the crossbar: inharmonic metal partials (clang), bar a little lower
//   net     a = speed01    noise swish through a falling band-pass
//   tackle  a = 0..1       scuffle: low-passed noise burst + body thump
//   catch   a = 0..1       keeper hands: muffled thump
//   whistle b = reason     pea whistle (two detuned sines, ~30 Hz trill) in a per-reason pattern
//   blip    b = 'move' | 'ok' | 'back'   menu blips (soft square)
//   rewind  a = seconds    tape-rewind whirr (rising saw + hiss)

/** White noise buffer (seconds long) from a deterministic xorshift (no Math.random). */
export function makeNoise(ac, seconds = 2, seed = 0x1234567) {
  const n = Math.max(1, Math.floor(ac.sampleRate * seconds));
  const buf = ac.createBuffer(1, n, ac.sampleRate);
  const d = buf.getChannelData(0);
  let s = seed | 0 || 1;
  for (let i = 0; i < n; i++) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    d[i] = ((s >>> 0) / 4294967296) * 2 - 1;
  }
  return buf;
}

/** Pink-ish noise (Paul Kellet's economy filter over the white source), for the crowd. */
export function makePinkNoise(ac, seconds = 4, seed = 0x51f15e) {
  const buf = makeNoise(ac, seconds, seed), d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = d[i];
    b0 = 0.99765 * b0 + w * 0.0990460;
    b1 = 0.96300 * b1 + w * 0.2965164;
    b2 = 0.57000 * b2 + w * 1.0526913;
    d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
  }
  // loop seam: cross-fade the last 50 ms into the start
  const f = Math.min(d.length >> 2, Math.floor(ac.sampleRate * 0.05));
  for (let i = 0; i < f; i++) { const k = i / f; d[d.length - f + i] = d[d.length - f + i] * (1 - k) + d[i] * k; }
  return buf;
}

// ---- small helpers ----
export function env(ac, out, t, peak, attack, decay) {
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(out);
  return g;
}
export function osc(ac, type, f0, t, dur, dest) {
  const o = ac.createOscillator();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  o.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  return o;
}
export function noiseSrc(ac, noise, t, dur, dest, rate = 1, offset = 0) {
  const s = ac.createBufferSource();
  s.buffer = noise; s.playbackRate.value = rate;
  s.connect(dest); s.start(t, offset % Math.max(0.01, noise.duration - dur - 0.1)); s.stop(t + dur + 0.05);
  return s;
}
export function filter(ac, type, f, q, dest) {
  const b = ac.createBiquadFilter();
  b.type = type; b.frequency.value = f; b.Q.value = q;
  b.connect(dest);
  return b;
}
// noise offsets vary per call so repeated sounds are not identical
let offs = 0;
const nextOff = () => (offs = (offs + 0.377) % 1.5);

function thump(ac, out, t, f0, f1, peak, decay) {
  const g = env(ac, out, t, peak, 0.002, decay);
  const o = osc(ac, 'sine', f0, t, decay + 0.02, g);
  o.frequency.exponentialRampToValueAtTime(f1, t + decay * 0.7);
}
function slap(ac, out, t, noise, f, q, peak, decay) {
  const g = env(ac, out, t, peak, 0.001, decay);
  noiseSrc(ac, noise, t, decay + 0.02, filter(ac, 'bandpass', f, q, g), 1, nextOff());
}

// ---- whistle patterns: [start s, length s] blasts per reason ----
export const WHISTLES = {
  kickoff: [[0, 0.45]],
  foul: [[0, 0.22]],
  card: [[0.45, 0.5]],          // U3: one long blast as the referee raises the card (after the foul blast)
  out: [[0, 0.16]],
  goal: [[0, 0.75]],
  half: [[0, 0.32], [0.42, 0.8]],
  end: [[0, 0.3], [0.4, 0.3], [0.8, 1.0]],
  '': [[0, 0.25]],
};
const WHISTLE_KEYS = Object.keys(WHISTLES);

export const VOICES = {
  kick(ac, out, t, a = 0.5, b, noise) {
    const p = a < 0 ? 0 : a > 1 ? 1 : a;
    thump(ac, out, t, 150 - 30 * p, 45, 0.45 + 0.45 * p, 0.12 + 0.08 * p);
    slap(ac, out, t, noise, 1100 + 600 * p, 1.2, 0.18 + 0.25 * p, 0.035);
  },
  header(ac, out, t, a = 0.5, b, noise) {
    thump(ac, out, t, 210, 90, 0.35 + 0.25 * a, 0.09);
    slap(ac, out, t, noise, 1500, 1.5, 0.12, 0.03);
  },
  throw(ac, out, t, a = 0.4, b, noise) {
    slap(ac, out, t, noise, 1300, 1.0, 0.16 + 0.1 * a, 0.05);
  },
  bounce(ac, out, t, a = 0.5, b, noise) {
    const s = a < 0 ? 0 : a > 1 ? 1 : a;
    if (s < 0.03) return;
    thump(ac, out, t, 105, 55, 0.12 + 0.4 * s, 0.07 + 0.04 * s);
    slap(ac, out, t, noise, 700, 1.0, 0.05 + 0.08 * s, 0.025);
  },
  post(ac, out, t, a = 0.6, b = 0, noise) {
    const s = 0.35 + 0.65 * (a < 0 ? 0 : a > 1 ? 1 : a);
    const f0 = b ? 410 : 530;                           // the bar rings a little lower than a post
    const parts = [[1, 0.9, 0.28], [2.32, 0.6, 0.2], [3.86, 0.42, 0.14], [5.41, 0.25, 0.1], [7.1, 0.15, 0.06]];
    for (let i = 0; i < parts.length; i++) {
      const [m, dec, amp] = parts[i];
      osc(ac, 'sine', f0 * m, t, dec, env(ac, out, t, amp * s, 0.001, dec));
    }
    slap(ac, out, t, noise, 2500, 0.8, 0.25 * s, 0.03);
    thump(ac, out, t, 120, 60, 0.3 * s, 0.08);
  },
  net(ac, out, t, a = 0.6, b, noise) {
    const s = 0.4 + 0.6 * (a < 0 ? 0 : a > 1 ? 1 : a), dur = 0.42;
    const g = env(ac, out, t, 0.35 * s, 0.012, dur);
    const bp = filter(ac, 'bandpass', 3200, 0.9, g);
    bp.frequency.setValueAtTime(3200, t);
    bp.frequency.exponentialRampToValueAtTime(700, t + dur);
    noiseSrc(ac, noise, t, dur, bp, 1, nextOff());
    thump(ac, out, t, 90, 50, 0.15 * s, 0.1);
  },
  tackle(ac, out, t, a = 0.8, b, noise) {
    const g = env(ac, out, t, 0.22 + 0.15 * a, 0.01, 0.16);
    noiseSrc(ac, noise, t, 0.18, filter(ac, 'lowpass', 650, 0.7, g), 0.8, nextOff());
    thump(ac, out, t + 0.02, 95, 50, 0.3 * a, 0.1);
  },
  catch(ac, out, t, a = 0.8, b, noise) {
    thump(ac, out, t, 120, 60, 0.35 * a + 0.1, 0.08);
    slap(ac, out, t, noise, 500, 0.9, 0.12, 0.05);
  },
  whistle(ac, out, t, a, b = '', noise) {
    const pat = WHISTLES[WHISTLE_KEYS.indexOf(b) >= 0 ? b : ''];
    for (let i = 0; i < pat.length; i++) {
      const t0 = t + pat[i][0], d = pat[i][1];
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.015);
      g.gain.setValueAtTime(0.16, t0 + d - 0.04);
      g.gain.linearRampToValueAtTime(0.0001, t0 + d);
      g.connect(out);
      // the pea: a ~30 Hz trill as frequency modulation on two detuned sines
      const depth = ac.createGain();
      depth.gain.value = 70;                           // ±70 Hz
      osc(ac, 'sine', 31, t0, d, depth);
      for (const f of [2870, 2935]) depth.connect(osc(ac, 'sine', f, t0, d, g).frequency);
      // breath
      const bg = env(ac, out, t0, 0.03, 0.01, d);
      noiseSrc(ac, noise, t0, d, filter(ac, 'bandpass', 3000, 2, bg), 1, nextOff());
    }
  },
  blip(ac, out, t, a, b = 'move') {
    const seq = b === 'ok' ? [880, 1320] : b === 'back' ? [520, 390] : [660];
    const lp = filter(ac, 'lowpass', 3500, 0.7, out);
    for (let i = 0; i < seq.length; i++) {
      const t0 = t + i * 0.05;
      osc(ac, 'square', seq[i], t0, 0.045, env(ac, lp, t0, 0.07, 0.003, 0.045));
    }
  },
  rewind(ac, out, t, a = 0.5, b, noise) {
    const d = a > 0.05 ? a : 0.5;
    const g = env(ac, out, t, 0.06, 0.02, d);
    const o = osc(ac, 'sawtooth', 180, t, d, filter(ac, 'lowpass', 2500, 1, g));
    o.frequency.exponentialRampToValueAtTime(1900, t + d);
    const h = env(ac, out, t, 0.05, 0.02, d);
    noiseSrc(ac, noise, t, d, filter(ac, 'highpass', 4000, 0.7, h), 1.5, nextOff());
  },
};
