// Chromium vs Node: the deterministic workload (tests/helpers/det-vectors.mjs:
// dmath bit patterns over ~2000 inputs × 12 functions, the prng stream, and a
// 600-tick pseudo-sim state-hash tape) must be bit-identical in both engines.
// Skips (does not fail) when Playwright/Chromium is not installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';
import { computeVectors } from './helpers/det-vectors.mjs';

test('dmath / prng / hashState are bit-identical in Chromium and Node', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const page = await browser.newPage();
    await page.goto(`${srv.url}/__blank`);
    const inBrowser = await page.evaluate(async () => {
      const m = await import('/tests/helpers/det-vectors.mjs');
      return { ua: navigator.userAgent, v: m.computeVectors() };
    });
    const inNode = computeVectors();
    const b = inBrowser.v;
    let compared = 0;
    for (const name of Object.keys(inNode.fn)) {
      assert.equal(b.fn[name].length, inNode.fn[name].length, name);
      for (let i = 0; i < inNode.fn[name].length; i++) {
        assert.equal(b.fn[name][i], inNode.fn[name][i], `${name}[${i}] differs (browser ${b.fn[name][i]} vs node ${inNode.fn[name][i]})`);
        compared++;
      }
    }
    assert.deepEqual(b.hash, inNode.hash);
    assert.deepEqual(b.prng, inNode.prng);
    assert.deepEqual(b.tape, inNode.tape);
    assert.equal(b.finalHash, inNode.finalHash);
    t.diagnostic(`compared ${compared} float64 bit patterns + ${b.prng.length} prng words + ${b.tape.length} tape hashes; ${inBrowser.ua.match(/Chrome\/[\d.]+/)?.[0]} vs node ${process.version}`);
  } finally {
    await browser.close();
    await srv.close();
  }
});
