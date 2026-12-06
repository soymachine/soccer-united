#!/usr/bin/env node
// fun-play.mjs — B2 fun critic: play ?scene=match in real time with the
// Playwright keyboard (real KeyboardEvents through the scene's key handler,
// real rAF loop) and measure what a human feels:
//   - key → sim reaction latency in ticks (tap Space → 'kick' event; hold →
//     shot; Space near an opponent carrier → slide), and in wall-clock ms
//   - can the human take the kick-off, dribble up the pitch and shoot
//   - page errors, phase progression, final screenshot
//
//   node tools/qa/fun-play.mjs [--seed 3] [--out docs/tracking/rounds/scratch/fun-play]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene } from './lib/harness.mjs';

const args = parseArgs();
const seed = Number(args.seed ?? 3);
const out = ensureDir(path.resolve(ROOT, args.out ?? 'docs/tracking/rounds/scratch/fun-play'));

const srv = await startServer();
const browser = await launchBrowser();
const res = { seed, trials: [] };
try {
  const { page, ok, error, console: con } = await openScene(browser, srv.url, { scene: 'match', seed: String(seed), home: 'ENG', away: 'FRA' });
  if (!ok) throw new Error(`scene failed: ${error}`);
  const S = () => page.evaluate(() => {
    const m = window.__SU.match, st = m.state, i = st.ctrlOf[0], p = st.players[i], b = st.ball;
    return { tick: st.tick, phase: st.phase, i, own: b.owner, team: b.owner >= 0 ? st.players[b.owner].team : -1, kicks: m.events.kick || 0, tackles: m.events.tackle || 0,
      px: p.x, py: p.y, bx: b.x, by: b.y, act: p.act, score: st.score.join('-'), half: st.half, restartTaker: st.restart?.takerId ?? -1 };
  });
  // wait in-page for a condition, return the tick it became true (polling every rAF)
  const waitTick = (fnSrc, timeoutMs = 8000) => page.evaluate(({ fnSrc, timeoutMs }) => new Promise((resolve) => {
    const f = new Function('m', `return (${fnSrc})(m)`), t0 = performance.now(); // eslint-disable-line no-new-func
    const poll = () => { const m = window.__SU.match; if (f(m)) return resolve({ tick: m.state.tick, ms: performance.now() - t0 }); if (performance.now() - t0 > timeoutMs) return resolve(null); requestAnimationFrame(poll); };
    poll();
  }), { fnSrc, timeoutMs });

  // 1. kick-off: the human team kicks off in half 1 for some seeds; tap Space when we are the taker
  await page.waitForTimeout(300);
  let s = await S();
  res.start = s;
  const kickoffWait = await waitTick('(m) => m.state.phase === "play" || (m.state.restart && m.state.restart.takerId === m.state.ctrlOf[0] && m.state.phaseT > 0.3)', 8000);
  s = await S();
  if (s.phase !== 'play') {
    const k0 = s.kicks, t0 = s.tick;
    await page.keyboard.down('Space'); await page.waitForTimeout(30); await page.keyboard.up('Space');
    const r = await waitTick(`(m) => (m.events.kick || 0) > ${k0}`, 3000);
    res.kickoffTap = r ? { ticksFromKeydown: r.tick - t0 } : 'no kick-off kick';
  } else res.kickoffTap = 'CPU kicked off';
  res.kickoffWait = kickoffWait;

  // 2. repeated trials: get the ball (run at it), dribble up 1 s, then TAP Space and measure
  for (let trial = 0; trial < 6; trial++) {
    const mode = trial % 2 ? 'hold' : 'tap';
    // chase the ball with arrows until we own it (max 6 s)
    let got = false;
    for (let k = 0; k < 60 && !got; k++) {
      s = await S();
      if (s.phase !== 'play') { await page.keyboard.down('Space'); await page.waitForTimeout(30); await page.keyboard.up('Space'); await page.waitForTimeout(200); continue; }
      if (s.own === s.i) { got = true; break; }
      const dx = s.bx - s.px, dy = s.by - s.py;
      const keys = [];
      if (dx > 0.7) keys.push('ArrowRight'); else if (dx < -0.7) keys.push('ArrowLeft');
      if (dy > 0.7) keys.push('ArrowDown'); else if (dy < -0.7) keys.push('ArrowUp');
      for (const kk of keys) await page.keyboard.down(kk);
      await page.waitForTimeout(100);
      for (const kk of keys) await page.keyboard.up(kk);
    }
    if (!got) { res.trials.push({ trial, mode, result: 'never got the ball in 6 s' }); continue; }
    // dribble toward the attacked goal for 0.5 s
    const up = await page.evaluate(() => { const m = window.__SU.match, st = m.state; return st.players[st.ctrlOf[0]].team === 0 ? (st.half === 1 ? 'ArrowUp' : 'ArrowDown') : 'ArrowUp'; });
    await page.keyboard.down(up); await page.waitForTimeout(500);
    s = await S();
    const stillOwn = s.own === s.i;
    const k0 = s.kicks;
    const tPress = await page.evaluate(() => window.__SU.match.state.tick);
    await page.keyboard.down('Space');
    await page.waitForTimeout(mode === 'tap' ? 40 : 450);
    const tRel = await page.evaluate(() => window.__SU.match.state.tick);
    await page.keyboard.up('Space');
    const r = await waitTick(`(m) => (m.events.kick || 0) > ${k0}`, 1500);
    await page.keyboard.up(up);
    const after = await S();
    res.trials.push({ trial, mode, ownedAtPress: stillOwn, pressTick: tPress, releaseTick: tRel, kickTick: r?.tick ?? null, releaseToKickTicks: r ? r.tick - tRel : null, pressToKickTicks: r ? r.tick - tPress : null, msFromRelease: r ? Math.round(r.ms) : null, phaseAfter: after.phase });
    await page.waitForTimeout(400);
  }
  res.final = await S();
  res.eventsCount = await page.evaluate(() => ({ ...window.__SU.match.events }));
  await page.screenshot({ path: path.join(out, `play_seed${seed}.png`) });
  res.screenshot = rel(path.join(out, `play_seed${seed}.png`));
  res.console = con;
} finally {
  await browser.close();
  srv.close?.();
}
fs.writeFileSync(path.join(out, `play_seed${seed}.json`), JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
