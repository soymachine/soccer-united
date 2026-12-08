// u3-verify-cards.mjs — U3 verify: is the referee (and the carded player) on screen while the card is shown?
// Real game (?go=match, hold mode, 1920x1080, default zoom, CPU vs CPU). For each known card (seed:tick list),
// step to tick + 54 (card raised) and count G-buffer pixels of the referee (objId 62) and of the carded
// player (40 + id); for a red, follow the sent-off player for 6 s (position, pixels on screen).
//   node tools/qa/u3-verify-cards.mjs [--cards 7:7009,18:17419] [--out docs/tracking/rounds/U3/frames]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser } from './lib/harness.mjs';
const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U3/frames'));
const cards = String(args.cards || '7:7009,7:9793,7:17947,14:457,14:11545,14:15643,16:12511,16:16759,17:17215,18:17419').split(',').map((s) => s.split(':').map(Number));
const HOLD = () => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; };
const srv = await startServer(); const browser = await launchBrowser();
const res = [];
try {
  for (const [seed, tick] of cards) {
    const ctxB = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    await ctxB.addInitScript(HOLD);
    const page = await ctxB.newPage();
    await page.goto(`${srv.url}/index.html?go=match&home=BRA&away=ARG&seed=${seed}`);
    await page.waitForFunction(() => window.__SU && window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
    const r = await page.evaluate(async ({ tick }) => {
      const C = await import('/src/game/common.js'); const st = __SU.game.match().state; C.setControl(st, 0, -1);
      while (st.tick < tick + 54 && st.phase !== 'end') { if (st.phase === 'halftime') __SU.game.actions('continue'); __SU.loop.stepN(1); }
      const px = (ids) => { __SU.scene.render(1, 0); const g = __SU.renderer.readGBuffer(); const n = ids.map(() => 0); for (let i = 0; i < g.id.length; i++) { const k = ids.indexOf(g.id[i]); if (k >= 0) n[k]++; } return n; };
      const ref = st.referee, tgt = ref.target, p = st.players[tgt];
      const [refPx, tgtPx] = px([62, 40 + tgt]);
      const o = { tick: st.tick, act: ref.act, ref: [+ref.x.toFixed(1), +ref.y.toFixed(1)], target: tgt, tgtPos: [+p.x.toFixed(1), +p.y.toFixed(1)], dRefTgt: +Math.hypot(ref.x - p.x, ref.y - p.y).toFixed(1), refPx, tgtPx, sentOff: p.sentOff, ball: [+st.ball.x.toFixed(1), +st.ball.y.toFixed(1)] };
      if (p.sentOff) { o.walk = []; for (let s = 1; s <= 6; s++) { __SU.loop.stepN(60); o.walk.push({ s, x: +p.x.toFixed(1), y: +p.y.toFixed(1), act: p.act, px: px([40 + tgt])[0] }); } }
      return o;
    }, { tick });
    res.push({ seed, cardTick: tick, ...r });
    console.log(JSON.stringify(res.at(-1)));
    await ctxB.close();
  }
} finally { await browser.close(); await srv.close(); }
const on = res.filter((r) => r.refPx > 0).length;
const summary = { cards: res.length, refereeOnScreenWhileCardShown: on, rows: res };
fs.writeFileSync(path.join(out, 'u3-verify-cards.json'), JSON.stringify(summary, null, 1));
console.log(`referee on screen while the card is raised: ${on}/${res.length}`);
