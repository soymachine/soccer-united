// music.js — U75 (D-U75-6): the menu tune, a small sequencer over WebAudio (our own composition, no samples).
//
//   const m = createMusic(ac, out, noise);  m.play(true);  m.tick()   // call often (every frame): schedules ~0.4 s ahead
//   m.play(false)                        // fades out (a match starts); starts again from the top
//
// 16 bars at 116 bpm, A (bright) and B (quiet): triangle bass, two pulse voices (lead + arpeggio), noise drums.

import { env, osc, noiseSrc, filter } from './synth.js';

const BPM = 116, S16 = 60 / BPM / 4, hz = (n) => 440 * Math.pow(2, (n - 69) / 12);
// chords as MIDI roots + third (4 major / 3 minor)
const CH = [[45, 3], [41, 4], [48, 4], [43, 4], [45, 3], [41, 4], [38, 3], [40, 4], [41, 4], [43, 4], [45, 3], [45, 3], [41, 4], [43, 4], [48, 4], [40, 4]];
// lead: 16 bars of [start 16th, MIDI note, length]
const LEAD = [
  [[0, 76, 3], [4, 74, 2], [6, 72, 4], [12, 69, 3]], [[0, 72, 3], [4, 69, 2], [6, 65, 6]], [[0, 67, 3], [4, 72, 2], [6, 76, 4], [12, 79, 3]], [[0, 74, 6], [8, 71, 4], [12, 74, 3]],
  [[0, 76, 3], [4, 74, 2], [6, 72, 4], [12, 76, 3]], [[0, 77, 3], [4, 76, 2], [6, 72, 6]], [[0, 74, 3], [4, 77, 3], [8, 74, 3], [12, 69, 3]], [[0, 71, 6], [8, 68, 6]],
  [[0, 69, 8], [8, 72, 6]], [[0, 71, 8], [8, 74, 6]], [[0, 76, 12]], [[4, 72, 3], [8, 74, 3], [12, 76, 3]],
  [[0, 81, 6], [8, 77, 6]], [[0, 79, 6], [8, 74, 6]], [[0, 76, 4], [4, 74, 4], [8, 72, 6]], [[0, 71, 4], [4, 72, 4], [8, 74, 4], [12, 68, 3]],
];

export function createMusic(ac, out, noise) {
  const bus = ac.createGain(); bus.gain.value = 0.0001;
  const lp = filter(ac, 'lowpass', 5200, 0.5, bus); bus.connect(out);
  let on = false, step = 0, next = 0;
  const m = {
    get on() { return on; }, get step() { return step; },
    play(v) {
      if (v === on) return;
      on = v;
      const t = ac.currentTime;
      bus.gain.cancelScheduledValues(t);
      bus.gain.setTargetAtTime(v ? 1 : 0.0001, t, v ? 0.4 : 0.25);
      if (v) { step = 0; next = t + 0.1; }
    },
    tick() {
      if (!on) return;
      const t = ac.currentTime;
      if (next < t - 0.5) next = t + 0.05;               // the tab slept
      while (next < t + 0.4) { note(step, next); step = (step + 1) % 256; next += S16; }
    },
  };
  function note(s, t) {
    const bar = s >> 4, q = s & 15, [root, th] = CH[bar], quiet = bar >= 8 && bar < 12;
    // bass: root, octave, fifth
    if (q % 4 === 0 || q === 6 || q === 14) osc(ac, 'triangle', hz(root - (q === 6 ? -12 : q === 14 ? -7 : 0)), t, S16 * 2, env(ac, lp, t, 0.3, 0.005, S16 * 2.4));
    // arpeggio
    const a = [0, th, 7, 12][q & 3];
    osc(ac, 'square', hz(root + 12 + a), t, S16, env(ac, lp, t, quiet ? 0.03 : 0.022, 0.004, S16 * 1.4));
    for (const [at, n, len] of LEAD[bar]) if (at === q) {
      const d = len * S16, g = env(ac, lp, t, 0.075, 0.01, d * 1.25);
      osc(ac, 'square', hz(n), t, d * 1.2, g); osc(ac, 'sawtooth', hz(n) * 1.004, t, d * 1.2, g);
    }
    if (quiet) { if (q % 8 === 4) hat(t, 0.04); return; }
    if (q === 0 || q === 8 || q === 10) { const o = osc(ac, 'sine', 130, t, 0.12, env(ac, bus, t, 0.4, 0.002, 0.13)); o.frequency.exponentialRampToValueAtTime(45, t + 0.09); }
    if (q === 4 || q === 12) noiseSrc(ac, noise, t, 0.12, filter(ac, 'bandpass', 1900, 0.7, env(ac, bus, t, 0.17, 0.002, 0.11)), 1, 0.4);
    if (q % 2 === 0) hat(t, q % 4 === 2 ? 0.05 : 0.025);
  }
  const hat = (t, g) => noiseSrc(ac, noise, t, 0.04, filter(ac, 'highpass', 7000, 0.7, env(ac, bus, t, g, 0.001, 0.035)), 1.4, 0.9);
  return m;
}
