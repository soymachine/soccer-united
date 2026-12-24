// chant.js — U75 (D-U75-5): the voices of the stands, synthesized (no samples; the tunes and rhythms are our own).
//
//   CHANTS.sing(ac, out, t, k, noise)      a short sung line ("oh") of tune k: a choir of detuned saws through two vowel
//                                      formants, with clapping on the beat; about 6 s
//   CHANTS.clap(ac, out, t, n, noise)      n rhythmic claps that speed up (before a free kick, in added time)
//   CHANTS.jeer(ac, out, t, a, noise)      whistles from the stands (a = 0..1 how many): a card, time wasting, a bad half
//   CHANTS.gasp(ac, out, t, a, noise)      a short intake of breath (an injury)
// Each schedules its nodes and returns its length in seconds.

import { env, osc, noiseSrc, filter } from './synth.js';
import { FINGERS, fingerWhistle } from './whistle.js';

// our own tunes: [semitones above the root, beats]; root in Hz, beat in s
export const TUNES = Object.freeze([
  { root: 196, beat: 0.42, notes: [[0, 1], [4, 1], [7, 1.5], [5, 0.5], [4, 1], [2, 1], [0, 2], [-3, 1], [0, 1], [2, 1.5], [4, 0.5], [2, 1], [-1, 1], [0, 2]] },
  { root: 174.6, beat: 0.36, notes: [[7, 1], [7, 0.5], [9, 0.5], [7, 1], [4, 1], [2, 1], [4, 1], [0, 2], [5, 1], [5, 0.5], [7, 0.5], [5, 1], [2, 1], [4, 1], [2, 1], [0, 2]] },
  { root: 220, beat: 0.5, notes: [[0, 0.75], [0, 0.25], [3, 1], [5, 1], [3, 1], [0, 0.75], [0, 0.25], [-2, 1], [0, 2]] },
]);

function clapAt(ac, out, t, noise, g) {
  // many hands: a few spread bursts
  for (let i = 0; i < 4; i++) {
    const d = ((i * 37) % 11) / 11 * 0.035;
    noiseSrc(ac, noise, t + d, 0.05, filter(ac, 'bandpass', 1150 + 260 * i, 1.1, env(ac, out, t + d, g / 3, 0.002, 0.05)), 1, 0.31 * i + (t % 1));
  }
}

export const CHANTS = {
  sing(ac, out, t, k = 0, noise) {
    const M = TUNES[((k % TUNES.length) + TUNES.length) % TUNES.length];
    const bus = ac.createGain(); bus.gain.value = 0.5; bus.connect(out);
    const f1 = filter(ac, 'bandpass', 520, 2.2, bus), f2 = filter(ac, 'bandpass', 900, 3, bus);
    let u = t + 0.05;
    for (const [n, b] of M.notes) {
      const d = b * M.beat, f = M.root * Math.pow(2, n / 12);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, u);
      g.gain.linearRampToValueAtTime(0.075, u + 0.07);
      g.gain.setValueAtTime(0.075, u + d * 0.75);
      g.gain.linearRampToValueAtTime(0.0001, u + d + 0.05);
      g.connect(f1); g.connect(f2);
      for (let v = 0; v < 5; v++) osc(ac, 'sawtooth', f * (v > 2 ? 0.5 : 1) * (1 + (v - 2) * 0.007), u + 0.012 * v, d + 0.03, g);
      noiseSrc(ac, noise, u, d, filter(ac, 'bandpass', 700, 1.2, env(ac, bus, u, 0.1, 0.06, d)), 0.9, u % 1.4);
      u += d;
    }
    for (let c = 0; t + 0.05 + c * 2 * M.beat < u; c++) clapAt(ac, bus, t + 0.05 + c * 2 * M.beat, noise, 0.18);
    return u - t;
  },
  clap(ac, out, t, n = 8, noise) {
    let u = t, gap = 0.55;
    for (let i = 0; i < n; i++) { clapAt(ac, out, u, noise, 0.4 + 0.25 * i / n); u += gap; gap = Math.max(0.17, gap * 0.86); }
    return u - t;
  },
  jeer(ac, out, t, a = 0.6, noise) {
    const n = 5 + Math.round(9 * a);
    for (let i = 0; i < n; i++) {
      // U96: people with their fingers in their mouths, near and far, each in his own voice
      const u = t + ((i * 7919) % 97) / 97 * 1.1, w = ac.createBufferSource(), g = ac.createGain();
      w.buffer = fingerWhistle(ac, (i * 5 + Math.floor(t * 3)) % FINGERS); w.playbackRate.value = 0.82 + ((i * 101) % 53) / 53 * 0.36;
      g.gain.value = (0.1 + 0.16 * (((i * 31) % 17) / 17)) * (0.5 + 0.5 * a);
      w.connect(g); g.connect(out); w.start(u);
    }
    noiseSrc(ac, noise, t, 1.5, filter(ac, 'bandpass', 300, 1.4, env(ac, out, t, 0.2 * a, 0.25, 1.2)), 0.6);   // the low "boo"
    return 2.6;
  },
  gasp(ac, out, t, a = 0.7, noise) {
    const f = filter(ac, 'bandpass', 600, 1, env(ac, out, t, 0.25 * a, 0.18, 0.7));
    f.frequency.linearRampToValueAtTime(1500, t + 0.25); f.frequency.linearRampToValueAtTime(500, t + 0.9);
    noiseSrc(ac, noise, t, 0.9, f, 1);
    return 1;
  },
};
