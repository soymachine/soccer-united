// audio.js — the WebAudio graph (SYNTHESIS §4 `audio/audio.js`): procedural
// SFX (synth.js) + crowd (crowd.js) behind a master volume, started only
// after a user gesture (browser autoplay policy; tests/browser-audio.test.mjs).
//
//   const audio = createAudio();          // listens for the first gesture on window
//   audio.state                           // 'locked' (no gesture yet: no AudioContext exists)
//                                         // | 'running' | 'suspended' (tab hidden) | 'unsupported'
//   audio.setVolume(v)                    // options SOUND 0..10 (0 = silent; gain (v/10)²)
//   audio.play(name, a, b)                // synth.js VOICES; → false (dropped) while locked / muted
//   audio.crowd(level)                    // crowd bed 0..1 (called per tick; only changes are scheduled)
//   audio.roar(); audio.ooh()             // crowd reactions
//   audio.stats                           // { played: {name: n}, dropped, unlocks, gestures }
//   audio.unlock()                        // what a gesture does (tests call it from a gesture handler)
//   audio.dispose()
//
// Before the gesture nothing touches WebAudio: requests are counted in
// stats.dropped and forgotten (a kick sound late by seconds is worse than
// none). The context is created inside the first pointerdown / keydown /
// touchend / mousedown handler, which browsers accept as user activation, and
// suspended while the page is hidden.

import { CHANTS } from './chant.js';   // U75
import { createMusic } from './music.js';   // U75
import { VOICES, makeNoise, makePinkNoise } from './synth.js';
import { createCrowd } from './crowd.js';

const GESTURES = ['pointerdown', 'keydown', 'touchend', 'mousedown'];

export function createAudio({ target = typeof window !== 'undefined' ? window : null, volume = 7, Ctx = null } = {}) {
  const AC = Ctx || (typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null);
  let ac = null, master = null, sfx = null, crowdBus = null, comp = null, noise = null, crowd = null, musicBus = null, music = null;
  let musicVol = 3, wantMusic = false, vol = volume, crowdLevel = 0.15;
  const stats = { played: {}, dropped: 0, unlocks: 0, gestures: 0 };

  const audio = {
    state: AC ? 'locked' : 'unsupported',
    stats,
    get ctx() { return ac; },
    get volume() { return vol; },
  };

  const gain = (v) => { const k = Math.max(0, Math.min(10, v)) / 10; return k * k; };

  function build() {
    ac = new AC({ latencyHint: 'interactive' });
    comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
    master = ac.createGain(); master.gain.value = gain(vol);
    sfx = ac.createGain(); sfx.gain.value = 0.9;
    crowdBus = ac.createGain(); crowdBus.gain.value = 0.8;
    sfx.connect(master); crowdBus.connect(master); master.connect(comp); comp.connect(ac.destination);
    noise = makeNoise(ac, 2);
    musicBus = ac.createGain(); musicBus.gain.value = gain(musicVol) * 1.6; musicBus.connect(master);
    music = createMusic(ac, musicBus, noise);
    crowd = createCrowd(ac, crowdBus, makePinkNoise(ac, 4));
    crowd.setLevel(crowdLevel);
    ac.onstatechange = () => { if (audio.state !== 'locked') audio.state = ac.state === 'running' ? 'running' : 'suspended'; };
  }

  /** Create / resume the context. Call from a user-gesture handler. */
  audio.unlock = () => {
    if (!AC) return false;
    try {
      if (!ac) build();
      stats.unlocks++;
      const p = ac.resume();
      audio.state = ac.state === 'running' ? 'running' : 'starting';
      if (p && p.then) p.then(() => { audio.state = ac.state === 'running' ? 'running' : 'suspended'; if (ac.state === 'running') removeGestures(); }, () => {});
      return true;
    } catch (e) {
      console.warn('audio unavailable', e);
      audio.state = 'unsupported';
      return false;
    }
  };

  // Every gesture retries until the context runs (an Escape key press, for one, is not a user activation).
  function onGesture() {
    stats.gestures++;
    if (audio.unlock() && ac.state === 'running') removeGestures();
  }
  function removeGestures() { if (target) for (const g of GESTURES) target.removeEventListener(g, onGesture, true); }
  if (target && AC) for (const g of GESTURES) target.addEventListener(g, onGesture, true);
  const onVis = () => {
    if (!ac) return;
    if (document.hidden) ac.suspend(); else ac.resume();
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);

  const ready = () => ac && ac.state === 'running' && vol > 0;

  audio.play = (name, a, b) => {
    const v = VOICES[name];
    if (!v || !ready()) { stats.dropped++; return false; }
    if (ac.state === 'running' && audio.state !== 'running') audio.state = 'running';
    v(ac, sfx, ac.currentTime + 0.005, a, b, noise);
    stats.played[name] = (stats.played[name] || 0) + 1;
    return true;
  };
  audio.crowd = (level) => { crowdLevel = level; if (crowd) crowd.setLevel(level); };
  audio.roar = () => { if (ready()) { crowd.roar(); stats.played.roar = (stats.played.roar || 0) + 1; } else stats.dropped++; };
  audio.ooh = () => { if (ready()) { crowd.ooh(); stats.played.ooh = (stats.played.ooh || 0) + 1; } else stats.dropped++; };

  /** U75: a voice of the stands (chant.js: 'sing' | 'clap' | 'jeer' | 'gasp') → its length in s, 0 when silent. */
  audio.chant = (name, a) => {
    if (!CHANTS[name] || !ready()) return 0;
    stats.played[name] = (stats.played[name] || 0) + 1;
    return CHANTS[name](ac, crowdBus, ac.currentTime + 0.02, a, noise);
  };
  /** U75: the menu tune: on = wanted now (menus), called every frame. */
  audio.music = (on) => { wantMusic = on; if (music) { music.play(on && musicVol > 0 && ready()); music.tick(); } };
  audio.setMusic = (v) => { musicVol = Number.isFinite(Number(v)) ? Number(v) : musicVol; if (musicBus) musicBus.gain.setTargetAtTime(gain(musicVol) * 1.6, ac.currentTime, 0.05); };
  audio.musicOn = () => !!(wantMusic && music?.on);

  audio.setVolume = (v) => {
    vol = Number.isFinite(Number(v)) ? Number(v) : vol;
    if (master) master.gain.setTargetAtTime(gain(vol), ac.currentTime, 0.03);
  };
  /** Master gain as set (tests). */
  audio.masterGain = () => (master ? gain(vol) : null);

  audio.dispose = () => {
    removeGestures();
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    if (crowd) crowd.stop();
    if (ac) ac.close();
    ac = null; audio.state = AC ? 'locked' : 'unsupported';
  };
  return audio;
}
