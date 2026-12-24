// U94 (owner: "SIMULATION, but with the pitch size I choose"): the PITCH SIZE option holds in both modes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser } from '../tools/qa/lib/harness.mjs';

test('SIMULATION and ARCADE are played on the PITCH SIZE chosen', { timeout: 90000 }, async () => {
  const srv = await startServer(), browser = await launchBrowser();
  try {
    const page = await (await browser.newContext({ viewport: { width: 640, height: 420 } })).newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${srv.url}/index.html?seed=7`);
    await page.waitForFunction(() => window.__SU && window.__SU.ready && window.__SU.game?.startMatch, null, { polling: 50 });
    const play = (mode, pitchSize) => page.evaluate(([m, p]) => {
      const g = window.__SU.game; g.options.mode = m; g.options.pitchSize = p;
      return Promise.resolve(g.startMatch({ mode: '1p', home: 'BRA', away: 'ITA', humanSide: 0 })).then(() => { const a = g.match().state.aux; return [a.pitch, a.sim]; });
    }, [mode, pitchSize]);
    for (const [mode, size, want] of [['simulation', 'huge', 1.95], ['simulation', 'classic', 1], ['arcade', 'huge', 1.95], ['arcade', 'classic', 1]]) {
      const [pitch, sim] = await play(mode, size); assert.equal(pitch, want, `${mode} ${size}`); assert.equal(sim, mode === 'simulation' ? 1 : 0);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); srv.close?.(); }
});
