// B3/S7-camera-audio-replay browser tests (headless Chromium; skipped without Playwright):
//  1. Replay determinism at the pixel level: 15 s of a real match is drawn
//     one frame per tick (HUD layer off) and hashed; the director then
//     replays the buffer (dir.forceReplay) and every replayed whole-tick frame
//     must equal the live frame of the same tick (renderer.readLowRes); the
//     replay also runs its full sequence (rewind → replay → return → live).
//  2. Audio gesture gating, with Chromium's real autoplay policy
//     (--autoplay-policy=user-gesture-required): before any gesture no
//     AudioContext is constructed and sounds are dropped; the first key press
//     starts it ('running'); then sim events make sounds (kicks, bounces);
//     SOUND 0 silences (master gain 0, sounds dropped); menu navigation blips.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serve, launchChromium } from './helpers/browser.mjs';

const HOLD = `(() => { const q = []; window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; }; window.cancelAnimationFrame = () => {}; })();`;
// count AudioContext constructions (gesture gating: none before the first gesture)
const COUNT_AC = `(() => { const A = window.AudioContext; window.__acNew = 0; if (A) window.AudioContext = class extends A { constructor(...a) { super(...a); window.__acNew++; } }; })();`;
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

async function open(browser, url, scripts = [HOLD]) {
  const page = await browser.newPage({ viewport: { width: 640, height: 512 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  for (const s of scripts) await page.addInitScript(s);
  await page.goto(url);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 60000, polling: 50 });
  return { page, errors };
}

test('replay: every replayed whole-tick frame equals the original frame (pixels, HUD off)', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const { page, errors } = await open(browser, `${srv.url}/index.html?go=match&seed=5&home=BRA&away=ARG`);
    const r = await page.evaluate(() => {
      const m = __SU.game.match();
      const hash = () => {
        const px = __SU.renderer.readLowRes();
        let h = 2166136261;
        for (let j = 0; j < px.length; j++) { h ^= px[j]; h = Math.imul(h, 16777619); }
        return h >>> 0;
      };
      const live = new Map();
      for (let i = 0; i < 900; i++) { m.step(); m.render(1, null); live.set(m.state.tick, hash()); }
      const end = m.state.tick;
      if (!m.forceReplay(end)) return { error: 'forceReplay failed' };
      let equal = 0, compared = 0, slowIn = 0, held = 0;
      const ph = new Set(), mism = [];
      while (m.director.holdSim && held < 2000) {
        m.step(); held++;
        m.render(1, null);
        const d = m.director;
        ph.add(d.phase);
        if (d.phase !== 'replay') continue;
        if (d.vFrac > 0) { slowIn++; continue; }
        compared++;
        if (live.get(d.vTick) === hash()) equal++; else if (mism.length < 5) mism.push(d.vTick);
      }
      return { equal, compared, slowIn, held, phases: [...ph], win: m.director.win, end, after: m.director.phase, tickAfter: m.state.tick, mism };
    });
    assert.ok(!r.error, r.error);
    console.log(`replayed frames equal: ${r.equal}/${r.compared}, in-betweens ${r.slowIn}, held ticks ${r.held}`);
    // window and slow-mo lengths come from data/tuning/camera.json (B3-fix-ui: 5 s / 1.5 s)
    const RP = JSON.parse(readFileSync(new URL('../data/tuning/camera.json', import.meta.url), 'utf8')).replay;
    const winTicks = Math.round(RP.replay_s * 60), slowTicks = Math.round(RP.slow_s * 60);
    assert.equal(r.win.end - r.win.start + 1, winTicks, `${RP.replay_s} s window`);
    assert.equal(r.compared, winTicks, 'every tick of the window shown once at a whole tick');
    assert.equal(r.equal, r.compared, `mismatching ticks ${r.mism}`);
    assert.equal(r.slowIn, Math.round(slowTicks * (1 / RP.slowRate - 1)), `last ${RP.slow_s} s at ${RP.slowRate}×: in-between frames`);
    assert.deepEqual(r.phases.sort(), ['live', 'replay', 'return', 'rewind'].sort());
    assert.equal(r.after, 'live');
    assert.equal(r.tickAfter, r.end, 'the sim did not step during the replay');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});

test('audio: starts only after a user gesture (autoplay policy), events → sounds, SOUND 0 silences, menu blips', async (t) => {
  const browser = await launchChromium({ args: [...GL_ARGS, '--autoplay-policy=user-gesture-required'] });
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const { page, errors } = await open(browser, `${srv.url}/index.html?seed=3`, [HOLD, COUNT_AC]);
    // title screen, no gesture yet: no context, sounds dropped
    const before = await page.evaluate(() => {
      const A = __SU.audio;
      for (let i = 0; i < 300; i++) { __SU.scene.step(); }       // the attract demo runs (crowd level calls)
      const ok = A.play('kick', 1);
      return { state: A.state, ctx: !!A.ctx, acNew: window.__acNew, ok, dropped: A.stats.dropped, played: Object.keys(A.stats.played).length };
    });
    assert.equal(before.state, 'locked');
    assert.equal(before.ctx, false);
    assert.equal(before.acNew, 0, 'no AudioContext before a gesture');
    assert.equal(before.ok, false);
    assert.ok(before.dropped >= 1);
    assert.equal(before.played, 0);
    // first gesture: a key press (also a menu move → blip)
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => __SU.audio.state === 'running', null, { timeout: 5000, polling: 50 });
    const after = await page.evaluate(() => {
      const A = __SU.audio;
      __SU.scene.step();                                          // drains the nav event → blip
      return { state: A.state, ctxState: A.ctx.state, acNew: window.__acNew, gain: A.masterGain(), blip: A.stats.played.blip || 0 };
    });
    assert.equal(after.ctxState, 'running');
    assert.equal(after.acNew, 1, 'exactly one AudioContext');
    assert.ok(Math.abs(after.gain - 0.49) < 1e-9, `master gain for SOUND 7: ${after.gain}`);
    assert.ok(after.blip >= 1, 'menu blip');
    // a match: sim events → sounds
    const match = await page.evaluate(async () => {
      // U5: no automatic CPU tactic here — a low-block CPU leaves the idle human's carrier alone (no kicks)
      await __SU.game.startMatch({ mode: 'cpu', auto: [false, false] });
      const m = __SU.game.match(), A = __SU.audio;
      for (let i = 0; i < 2400; i++) m.step();
      const p = { ...A.stats.played };
      // SOUND 0 → silent
      A.setVolume(0);
      const d0 = A.stats.dropped, ok0 = A.play('kick', 1), gain0 = A.masterGain();
      A.setVolume(7);
      return { played: p, dir: m.director.stats.sounds, ok0, gain0, droppedMore: A.stats.dropped - d0 };
    });
    console.log('sounds played:', JSON.stringify(match.played));
    assert.ok(match.played.kick >= 2, 'kicks');
    assert.ok(match.played.bounce >= 1, 'bounces');
    assert.ok(match.played.whistle >= 1, 'kick-off whistle or another');
    assert.equal(match.played.kick, match.dir.kick, 'every director kick sound was played');
    assert.equal(match.ok0, false);
    assert.equal(match.gain0, 0);
    assert.equal(match.droppedMore, 1);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});
