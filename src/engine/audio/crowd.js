// crowd.js — the synthesized crowd (SYNTHESIS §1: "like the genre, the crowd
// is audio only"). Two looping pink-noise layers, no samples:
//   bed   band-passed murmur whose level follows the play (setLevel 0..1),
//         breathing slowly (a 0.2 Hz LFO on its band centre);
//   swell a brighter layer that is silent in open play: roar() on a goal
//         (fast rise, hold, long tail, band rising like voices going up),
//         ooh() on a post / save (short swell with a falling band: "oooh").
//
//   const cr = createCrowd(ac, out, pinkNoise);
//   cr.setLevel(l)   // target bed level 0..1 (smoothed, ~0.5 s)
//   cr.roar(); cr.ooh(); cr.stop();

export function createCrowd(ac, out, noise) {
  const t0 = ac.currentTime;
  // bed
  const bed = ac.createBufferSource();
  bed.buffer = noise; bed.loop = true;
  const bedBP = ac.createBiquadFilter(); bedBP.type = 'bandpass'; bedBP.frequency.value = 520; bedBP.Q.value = 0.6;
  const bedLP = ac.createBiquadFilter(); bedLP.type = 'lowpass'; bedLP.frequency.value = 1800;
  const bedG = ac.createGain(); bedG.gain.value = 0.0001;
  bed.connect(bedBP); bedBP.connect(bedLP); bedLP.connect(bedG); bedG.connect(out);
  const lfo = ac.createOscillator(); lfo.frequency.value = 0.21;
  const lfoG = ac.createGain(); lfoG.gain.value = 90;
  lfo.connect(lfoG); lfoG.connect(bedBP.frequency);
  // swell
  const sw = ac.createBufferSource();
  sw.buffer = noise; sw.loop = true; sw.playbackRate.value = 1.09;
  const swBP = ac.createBiquadFilter(); swBP.type = 'bandpass'; swBP.frequency.value = 900; swBP.Q.value = 0.8;
  const swG = ac.createGain(); swG.gain.value = 0.0001;
  sw.connect(swBP); swBP.connect(swG); swG.connect(out);
  bed.start(t0); sw.start(t0, noise.duration * 0.5); lfo.start(t0);

  let level = -1;
  const cr = {
    /** Bed level 0..1 (the director calls this every tick; only changes are scheduled). */
    setLevel(l) {
      const q = Math.round((l < 0 ? 0 : l > 1 ? 1 : l) * 20) / 20;   // 5 % steps: few automation events
      if (q === level) return;
      level = q;
      bedG.gain.setTargetAtTime(0.06 + 0.3 * q * q + 0.08 * q, ac.currentTime, 0.45);
      bedBP.frequency.setTargetAtTime(480 + 260 * q, ac.currentTime, 0.6);
    },
    roar() {
      const t = ac.currentTime;
      swG.gain.cancelScheduledValues(t); swBP.frequency.cancelScheduledValues(t);
      swG.gain.setTargetAtTime(0.55, t, 0.08);
      swG.gain.setTargetAtTime(0.0001, t + 2.2, 1.3);
      swBP.frequency.setTargetAtTime(1350, t, 0.25);
      swBP.frequency.setTargetAtTime(800, t + 2.2, 1.0);
    },
    ooh() {
      const t = ac.currentTime;
      swG.gain.cancelScheduledValues(t); swBP.frequency.cancelScheduledValues(t);
      swG.gain.setTargetAtTime(0.3, t, 0.07);
      swG.gain.setTargetAtTime(0.0001, t + 0.5, 0.35);
      swBP.frequency.setValueAtTime(1100, t);
      swBP.frequency.exponentialRampToValueAtTime(420, t + 0.9);
    },
    stop() { try { bed.stop(); sw.stop(); lfo.stop(); } catch { /* already stopped */ } },
  };
  return cr;
}
