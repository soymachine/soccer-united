#!/usr/bin/env node
// u1-fix-lobprobe.mjs — U1-fix-game: real-time keyboard strong pass + opposite key (lob gesture)
// in Chromium with a per-frame trace of the aftertouch state (at.t, aux.atG/atRef, control, ball z/vz).
//   node tools/qa/u1-fix-lobprobe.mjs [--after 150] [--hold 450]
import { parseArgs, startServer, launchBrowser } from './lib/harness.mjs';

const a = parseArgs();
const after = +(a.after ?? 150), hold = +(a.hold ?? 450);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = await startServer();
const browser = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 960, height: 768 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${srv.url}/index.html?scene=match&seed=11&home=ENG&away=GER`);
  await page.waitForFunction(() => window.__SU?.ready === true && window.__SU.match && window.__SU.match.state.phase === 'play', null, { timeout: 30000 });
  await page.evaluate(async () => {
    const { CX } = await import('/src/game/pitch.js');
    const st = window.__SU.match.state, b = st.ball;
    const put = (p, px, py) => { p.x = px; p.y = py; p.vx = 0; p.vy = 0; p.face = -Math.PI / 2; p.act = 'idle'; p.actT = 0; };
    for (let k = 1; k < 11; k++) put(st.players[11 + k], 3 + k, 4);
    for (let k = 1; k < 11; k++) put(st.players[k], 3 + k * 0.9, 6);
    const i = 9, p = st.players[i];
    put(p, CX, 110); put(st.players[6], CX + 8, 106); put(st.players[7], CX - 3, 88); put(st.players[8], CX + 2, 70);
    b.owner = i; b.flags = 0; b.x = CX; b.y = 109.6; b.z = 0; b.vx = b.vy = b.vz = 0; b.spin = 0;
    st.aux.kickId = -1; st.aux.noOwnT = 0;
    if (st.ctrlOf[0] !== i) { st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = i; p.ctrl = 0; }
    const S = window.__SU; S.__tr = []; let last = -1;
    S.__iv = setInterval(() => { const st = S.match.state, b = st.ball; if (st.tick === last) return; last = st.tick;
      S.__tr.push([st.tick, +b.at.t.toFixed(3), b.at.kicker, st.aux.atG, st.aux.atRef, st.ctrlOf[0], st.ctl[0].atKicker, b.owner, +b.z.toFixed(2), +b.vz.toFixed(1), st.aux.passTo]); }, 4);
  });
  await sleep(120);
  await page.keyboard.down('ArrowUp'); await page.keyboard.down(' '); await sleep(hold); await page.keyboard.up(' ');
  await sleep(after); await page.keyboard.up('ArrowUp'); await page.keyboard.down('ArrowDown');
  await sleep(900); await page.keyboard.up('ArrowDown');
  const tr = await page.evaluate(() => { clearInterval(window.__SU.__iv); return window.__SU.__tr; });
  const k0 = tr.findIndex((r) => r[7] < 0);
  console.log('tick at.t kicker atG atRef ctrl atKicker owner z vz passTo');
  for (const r of tr.slice(Math.max(0, k0 - 2), k0 + 40)) console.log(r.join(' '));
  console.log('apex', Math.max(...tr.map((r) => r[8])), 'errors', errors.length);
} finally { await browser.close(); srv.close?.(); }
