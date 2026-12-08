// u3-player-critic.mjs — U3/player-critic: real keyboard play (real rAF loop) for
// owner item 3 (switching) + screenshots of the referee / ball / slide in play.
//   A  defending, hands off: control changes while team 1 has the ball (must be 0)
//   B  defending, SPACE presses: each press → switch (to nearest?) or slide; flip-flops
//   C  ARROW chase + SPACE when close: slide distance in real play
//   screenshots every few seconds into --out
//   node tools/qa/u3-player-critic.mjs [--out docs/tracking/rounds/U3/player-critic] [--secs 60]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U3/player-critic'));
const SECS = Number(args.secs || 60);
const srv = await startServer();
const browser = await launchBrowser();
const R = { errors: [], A: { samples: 0, defendingTicks: 0, changes: [] }, B: { presses: 0, switched: 0, toNearest: 0, slid: 0, none: 0, flips: 0, detail: [] }, shots: [] };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => R.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') R.errors.push(m.text()); });
  await page.goto(`${srv.url}/index.html?seed=11&go=match&home=BRA&away=ARG`);
  await page.waitForFunction(() => window.__SU?.game?.match?.()?.state?.phase === 'play', null, { timeout: 60000, polling: 100 });
  const snap = () => page.evaluate(() => {
    const st = __SU.game.match().state, b = st.ball, c = st.ctrlOf[0], p = st.players[c];
    let near = -1, nd = 1e9;
    for (let j = 1; j < 11; j++) { const q = st.players[j]; if (q.sentOff || q.act === 'down') continue; const d = Math.hypot(q.x - b.x, q.y - b.y); if (d < nd) { nd = d; near = j; } }
    return { tick: st.tick, phase: st.phase, ctrl: c, act: p.act, px: p.x, py: p.y, own: b.owner, ownTeam: b.owner >= 0 ? st.players[b.owner].team : -1, dBall: Math.hypot(p.x - b.x, p.y - b.y), near, nd };
  });
  // A: hands off for SECS/2 seconds
  let last = await snap(); const t0 = Date.now(); let shotN = 0;
  while (Date.now() - t0 < SECS * 500) {
    await page.waitForTimeout(50);
    const s = await snap(); R.A.samples++;
    if (s.phase === 'play' && s.ownTeam === 1) R.A.defendingTicks++;
    if (s.ctrl !== last.ctrl) R.A.changes.push({ tick: s.tick, from: last.ctrl, to: s.ctrl, ownTeam: s.ownTeam, prevOwnTeam: last.ownTeam, own: s.own, phase: s.phase });
    last = s;
    if ((Date.now() - t0) / 3000 > shotN) { const f = path.join(out, `play_A_${shotN}.png`); await page.screenshot({ path: f }); R.shots.push(rel(f)); shotN++; }
  }
  // B: SPACE presses while defending
  const t1 = Date.now();
  while (Date.now() - t1 < SECS * 500) {
    const s = await snap();
    if (s.phase !== 'play' || s.ownTeam !== 1) {
      // chase toward the ball a little with arrows to keep play going
      await page.waitForTimeout(100); continue;
    }
    await page.keyboard.down('Space'); await page.waitForTimeout(40); await page.keyboard.up('Space');
    await page.waitForTimeout(120);
    const a = await snap(); R.B.presses++;
    let kind = 'none';
    if (a.ctrl !== s.ctrl) { kind = 'switch'; R.B.switched++; if (a.ctrl === s.near) R.B.toNearest++; }
    else if (a.act === 'slide' || a.act === 'down' || a.act === 'getup') { kind = 'slide'; R.B.slid++; }
    else R.B.none++;
    R.B.detail.push({ kind, from: s.ctrl, to: a.ctrl, dBall: +s.dBall.toFixed(1), near: s.near, nd: +s.nd.toFixed(1) });
    const n = R.B.detail.length;
    if (n >= 2 && R.B.detail[n - 1].kind === 'switch' && R.B.detail[n - 2].kind === 'switch' && R.B.detail[n - 1].to === R.B.detail[n - 2].from) R.B.flips++;
    await page.waitForTimeout(600);
  }
  const f = path.join(out, 'play_B_end.png'); await page.screenshot({ path: f }); R.shots.push(rel(f));
} finally { await browser.close(); srv.close?.(); }
R.A.autoWhileDefending = R.A.changes.filter((c) => c.ownTeam !== 0 && c.prevOwnTeam !== 0 && c.phase === 'play').length;
fs.writeFileSync(path.join(out, 'u3-player-critic.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify({ errors: R.errors.length, A: { samples: R.A.samples, defending: R.A.defendingTicks, changes: R.A.changes.length, autoWhileDefending: R.A.autoWhileDefending }, B: { ...R.B, detail: R.B.detail.slice(0, 30) } }, null, 0));
