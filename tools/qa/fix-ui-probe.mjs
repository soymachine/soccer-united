// fix-ui-probe.mjs — B3/fix-ui targeted checks of the ux/hud critic findings, in real
// time with real key / gamepad events (no hold mode):
//
//   cpuPick   VS CPU team select: FIRE, then a 2nd FIRE 100 ms later (inside the 36-tick CPU
//             pick animation): the team shown on the right panel when the match starts must
//             be the away team the match starts with
//   pToggle   P pauses, a second P resumes (flow match:pause → match:play)
//   footer    footer hint words per last device: keyboard → ENTER/ESC, pad → FIRE/B
//   sound     pad-only on the title: 'CLICK OR PRESS A KEY FOR SOUND' line drawn (pixels
//             in its row) while audio is locked; gone after a key press
//   uColours  U1 / U2 pixel counts on the options and team-select screens (no match exists)
//
//   node tools/qa/fix-ui-probe.mjs [--out docs/tracking/rounds/B3/fix-ui]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const a = parseArgs();
const out = ensureDir(path.resolve(ROOT, a.out || 'docs/tracking/rounds/B3/fix-ui'));
const R = { errors: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const U1 = [240, 224, 64], U2 = [64, 192, 240];

const srv = await startServer();
const browser = await launchBrowser();

async function open(initPad = false) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 512 } });
  if (initPad) await ctx.addInitScript(() => {
    const mk = (i) => ({ id: `probe pad ${i}`, index: i, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) });
    const pads = [mk(0), null, null, null];
    window.__PAD = pads; navigator.getGamepads = () => pads;
    window.__padPress = (k, on) => { pads[0].buttons[k].pressed = on; pads[0].buttons[k].value = on ? 1 : 0; pads[0].timestamp++; };
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => R.errors.push(String(e)));
  await page.goto(`${srv.url}/index.html`);
  await page.waitForFunction(() => window.__SU?.game?.flow?.() === 'menu:title', null, { timeout: 20000 });
  return { ctx, page };
}
const flow = (page) => page.evaluate(() => window.__SU.game.flow());
async function waitFlow(page, re, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (re.test(await flow(page))) return true; await sleep(20); }
  return false;
}
async function key(page, code, ms = 60) { await page.keyboard.down(code); await sleep(ms); await page.keyboard.up(code); await sleep(60); }
/** Counts of U1 / U2 pixels and the ink pixels of row band y0..y1 in the low-res frame. */
function lowRes(page, y0 = 0, y1 = 255) {
  return page.evaluate(([U1, U2, y0, y1]) => {
    const px = window.__SU.renderer.readLowRes();
    let u1 = 0, u2 = 0, band = 0;
    for (let i = 0; i < px.length; i += 4) {
      const y = Math.floor(i / 4 / 320);
      if (px[i] === U1[0] && px[i + 1] === U1[1] && px[i + 2] === U1[2]) u1++;
      if (px[i] === U2[0] && px[i + 1] === U2[1] && px[i + 2] === U2[2]) u2++;
      if (y >= y0 && y <= y1 && px[i] === 144 && px[i + 1] === 144 && px[i + 2] === 144) band++;
    }
    return { u1, u2, band };
  }, [U1, U2, y0, y1]);
}

try {
  // ---- keyboard run: uColours, footer, cpuPick, pToggle ----
  {
    const { ctx, page } = await open();
    await key(page, 'Enter'); await waitFlow(page, /menu:play/, 2000);
    R.footerKeyboard = await page.evaluate(() => window.__SU.game.input.lastDevice());
    // options (via title menu: Esc back to title then options is item on the play menu? use nav)
    await page.evaluate(() => window.__SU.game.menus.go('options')); await sleep(150);
    R.uOptions = await lowRes(page);
    await key(page, 'Escape'); await sleep(150);
    // play menu item 0 = VS CPU
    await page.evaluate(() => { window.__SU.game.menus.sel = 0; }); await key(page, 'Enter');
    await waitFlow(page, /menu:teams/, 2000); await sleep(150);
    R.uTeams = await lowRes(page);
    // P1 confirms, then a quick second FIRE inside the CPU pick animation
    await key(page, 'Enter', 40); await sleep(100);
    R.cpuAnimAtSecondFire = await page.evaluate(() => window.__SU.game.menus.ts.cpuAnim);
    await key(page, 'Enter', 40);
    const afterQuick = await page.evaluate(() => ({ locked: [...window.__SU.game.menus.ts.locked], flow: window.__SU.game.flow() }));
    R.quickFireIgnored = !afterQuick.locked[1] && /menu:teams/.test(afterQuick.flow);
    await sleep(900);   // animation over (36 ticks = 0.6 s)
    R.uTeamsCpu = await lowRes(page);
    const shown = await page.evaluate(() => { const m = window.__SU.game.menus; return m.figures.map((f) => f.team?.code); });
    await key(page, 'Enter');
    await waitFlow(page, /match:play/, 20000);
    const started = await page.evaluate(() => { const m = window.__SU.game.match(); const t = m.hud.scoreText(m.state).split(' '); return [t[0], t[2]]; });
    R.cpuPick = { shownBeforeConfirm: shown, matchTeams: started, ok: !!started && shown[0] === started[0] && shown[1] === started[1] };
    await sleep(1500);
    await key(page, 'KeyP'); R.pPauses = await waitFlow(page, /match:pause/, 1500);
    await sleep(200);
    await key(page, 'KeyP'); R.pResumes = await waitFlow(page, /match:play/, 1500);
    await ctx.close();
  }
  // ---- pad-only run: sound hint, footer words ----
  {
    const { ctx, page } = await open(true);
    await page.evaluate(() => { const e = new Event('gamepadconnected'); e.gamepad = window.__PAD[0]; window.dispatchEvent(e); });
    // a pad press that does not leave the title (d-pad down), so the title stays up
    await page.evaluate(() => window.__padPress(13, true)); await sleep(120); await page.evaluate(() => window.__padPress(13, false)); await sleep(200);
    R.soundPadOnly = { audio: await page.evaluate(() => window.__SU.audio?.state), hint: await page.evaluate(() => !!window.__SU.game?.menus && window.__SU.game.flow()), ...(await lowRes(page, 176, 182)) };
    await page.screenshot({ path: path.join(out, 'probe_title_padonly.png') });
    await key(page, 'ShiftLeft'); await sleep(200);
    R.soundAfterKey = { audio: await page.evaluate(() => window.__SU.audio?.state), ...(await lowRes(page, 176, 182)) };
    await page.evaluate(() => window.__padPress(0, true)); await sleep(120); await page.evaluate(() => window.__padPress(0, false)); await sleep(200);
    R.footerPad = await page.evaluate(() => window.__SU.game.input.lastDevice());
    await ctx.close();
  }
} catch (e) { R.errors.push(String(e?.stack || e)); }
await browser.close(); await srv.close?.();
fs.writeFileSync(path.join(out, 'fix-ui-probe.json'), JSON.stringify(R, null, 1));
console.log(`fix-ui-probe → ${rel(path.join(out, 'fix-ui-probe.json'))}`);
console.log(JSON.stringify(R, null, 1));
process.exit(0);
