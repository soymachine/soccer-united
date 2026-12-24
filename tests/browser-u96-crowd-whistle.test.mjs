// U96: the crowd atlas made from the game's own figures, the far stand facing us and the near one with its back; the new whistles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser } from '../tools/qa/lib/harness.mjs';

test('the stands are dressed figures of the 3D model and move', { timeout: 90000 }, async () => {
  const srv = await startServer(), browser = await launchBrowser();
  try {
    const page = await (await browser.newContext({ viewport: { width: 640, height: 420 } })).newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' || /crowd/.test(m.text())) errors.push(m.text()); });
    await page.goto(`${srv.url}/index.html?seed=7`);
    await page.waitForFunction(() => window.__SU && window.__SU.ready && window.__SU.game?.startMatch, null, { polling: 50 });
    const r = await page.evaluate(async () => {
      const { CROWD: C } = await import('/src/game/view/crowd.js'), g = window.__SU.game;
      await g.startMatch({ mode: 'cpu', home: 'BRA', away: 'ITA', humanSide: 0, auto: [true, true] });
      const V = window.__SU.scene.view, R = window.__SU.scene.renderer, st = V.stadium, at = st.crowd;
      const part = (pose, hair, face) => { const n = [0, 0, 0, 0, 0, 0]; for (let y = 0; y < C.H; y++) for (let x = 0; x < C.W; x++) { const v = at.data[(pose * C.H + y) * at.w + (hair * C.FACES + face) * C.W + x]; if (v) n[(v - 1) >> 2]++; } return n; };
      const cells = []; for (let p = 0; p < C.POSES; p++) for (let h = 0; h < C.HAIRS; h++) for (let f = 0; f < C.FACES; f++) cells.push(part(p, h, f));
      const lim = g.match().cam.lim, gl = R.gl, tw = R.frameSize[0] + 2, px = new Uint8Array(tw * 40 * 4);
      const top = (jump, time) => { V.camPx = [Math.round((lim.x0 + lim.x1) / 2), Math.round(lim.y0)]; V.stadium = { ...st, jump, time }; R.frame(V); R.targets.gbuf.bind(); gl.readPixels(0, R.frameSize[1] - 39, tw, 40, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); V.stadium = st; return Array.from(px); };
      return { cells, front: part(0, 0, 2), back: part(0, 0, 6), a: top(0.06, 0), b: top(0.06, 0), c: top(0.8, 16), ppl: [...st.people] };
    });
    for (const c of r.cells) assert.ok(c[0] > 15 && c[1] > 10 && c[2] > 5, `an empty figure: ${c}`);
    assert.ok(r.front[2] > r.back[2], 'the face is seen from the front');
    assert.ok(r.back[3] > r.front[3], 'and the hair from behind');
    assert.deepEqual(r.a, r.b);
    assert.ok(r.c.some((v, i) => v !== r.a[i]), 'they move');
    const ramps = new Set(r.a.filter((_, i) => i % 4 === 0)); assert.ok(r.ppl.filter((x) => ramps.has(x)).length >= 4, 'several skins and hairs');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); srv.close?.(); }
});

test('whistles: heard, not clipped, different patterns and calls, always the same buffer', { timeout: 60000 }, async () => {
  const srv = await startServer(), browser = await launchBrowser();
  try {
    const page = await browser.newPage(); await page.goto(`${srv.url}/index.html?scene=blank`);
    const r = await page.evaluate(async () => {
      const W = await import('/src/engine/audio/whistle.js'), { VOICES, makeNoise, WHISTLES } = await import('/src/engine/audio/synth.js'), out = {};
      const peak = (d) => { let m = 0; for (const v of d) m = Math.max(m, Math.abs(v)); return m; };
      for (const k of Object.keys(WHISTLES)) { const ac = new OfflineAudioContext(1, 44100 * 3, 44100); VOICES.whistle(ac, ac.destination, 0.02, 0, k, makeNoise(ac, 1)); out[k || 'plain'] = peak((await ac.startRendering()).getChannelData(0)); }
      const ac = new OfflineAudioContext(1, 100, 44100), f = Array.from({ length: W.FINGERS }, (_, i) => W.fingerWhistle(ac, i));
      return { out, same: W.refWhistle(ac, WHISTLES['']) === W.refWhistle(ac, WHISTLES['']), lens: new Set(f.map((b) => b.length)).size, n: W.FINGERS, pk: f.map((b) => peak(b.getChannelData(0))) };
    });
    for (const k in r.out) assert.ok(r.out[k] > 0.05 && r.out[k] <= 1, `${k} ${r.out[k]}`);
    assert.ok(r.same); assert.equal(r.lens, r.n); for (const p of r.pk) assert.ok(p > 0.05 && p < 1);
  } finally { await browser.close(); srv.close?.(); }
});
