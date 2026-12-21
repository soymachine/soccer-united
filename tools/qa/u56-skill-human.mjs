#!/usr/bin/env node
// u56-skill-human.mjs — U56: a dribbling move started by a HUMAN carrier in a real match (P1 = team 0, CPU mates and
// opponents, ?diff=hard, hold mode). The P1 InputFrame is scripted through the sim.step wrapper: when P1's player
// has the ball in open play he runs along the stick for runTicks, then SPRINT is tapped twice (2 ticks on, 4 off,
// 2 on) with the stick at --rel degrees off his run (180 = straight back = DRAG-BACK). Frames of the window around
// the first move go to <out>/frames/<kind>-<name>/NNNN.rgba (same format as u56-skill-video.mjs).
//   node tools/qa/u56-skill-human.mjs [--seed 3] [--rel 180] [--pre 45] [--post 75]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser, openScene, readLowRes } from './lib/harness.mjs';

const args = parseArgs();
const seed = Number(args.seed || 3), rel = Number(args.rel ?? 180), pre = Number(args.pre || 45), post = Number(args.post || 75);
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/scratch/u56-video'));
const NAMES = { 1: 'cut', 2: 'knockon', 3: 'dragback', 4: 'stepover', 5: 'roulette' };
const SCRIPT = ({ rel, stopAt, render }) => {
  const S = window.__SU, M = S.match, st0 = M.state;
  const step0 = M.sim.__step0 || (M.sim.__step0 = M.sim.step);
  const inp = { ang: 0, mag: 0, fire: false, fire2: false, shoot: false, thru: false, sprint: false, keeper: false };
  let own = 0, seq = -1, hit = null;
  M.sim.step = function (state, ins) {
    const i = state.ctrlOf[0], p = state.players[i];
    inp.sprint = false; inp.mag = 0;
    if (i >= 0 && state.phase === 'play' && state.ball.owner === i) {
      own++;
      const face = Math.round((p.face / (2 * Math.PI)) * 256) & 255;
      inp.mag = 15; inp.ang = face;
      if (own > 20 && seq < 0 && p.spr > 0.3 && !(p.skCd > 0)) seq = 0;
      if (seq >= 0) {
        if (seq < 2 || (seq >= 6 && seq < 8)) inp.sprint = true;
        if (seq >= 6) inp.ang = (face + Math.round(rel / 360 * 256)) & 255;
        seq++; if (seq > 12) seq = -1;
      }
    } else { own = 0; seq = -1; }
    ins[0] = inp;
    return step0.call(this, state, ins);
  };
  const frames = [];
  for (let t = 0; t < stopAt && st0.phase !== 'end'; t++) {
    S.loop.stepN(1);
    if (render) { S.scene.render(1, 0); frames.push(S.loop.tick); }
    if (!hit) for (const p of M.state.players) if (p.team === 0 && p.act === 'skill' && (p.skill & 7) >= 1 && (p.skill & 7) <= 5) { hit = { tick: M.state.tick, k: p.skill & 7, i: M.state.players.indexOf(p) }; break; }
  }
  return hit;
};
const server = await startServer(), browser = await launchBrowser();
try {
  const q = { scene: 'match', seed: String(seed), diff: 'hard' };
  let { page } = await openScene(browser, server.url, q, { hold: true });
  const hit = await page.evaluate(SCRIPT, { rel, stopAt: 10800, render: false });
  await page.close();
  if (!hit) throw new Error('no move started');
  console.log('human move', hit, NAMES[hit.k]);
  const dir = ensureDir(path.join(out, 'frames', `${hit.k}-${NAMES[hit.k]}`));
  for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
  ({ page } = await openScene(browser, server.url, q, { hold: true }));
  await page.evaluate(SCRIPT, { rel, stopAt: hit.tick - pre, render: false });   // same script: the same match up to there
  for (let n = 0; n < pre + post; n++) {
    await page.evaluate(() => { const S = window.__SU; S.loop.stepN(1); S.scene.render(1, 0); });
    fs.writeFileSync(path.join(dir, `${String(n).padStart(4, '0')}.rgba`), await readLowRes(page));
    const xy = await page.evaluate((i) => { const S = window.__SU, d = S.match.view.draws[i], c = S.scene.view.camPx; return [d.rootPx[0] - c[0], d.rootPx[1] - c[1]]; }, hit.i);
    fs.writeFileSync(path.join(dir, `${String(n).padStart(4, '0')}.xy`), JSON.stringify(xy));
  }
  const f = JSON.parse(fs.existsSync(path.join(out, 'found.json')) ? fs.readFileSync(path.join(out, 'found.json'), 'utf8') : '{}');
  f[hit.k] = { ...hit, seed, human: true, rel };
  fs.writeFileSync(path.join(out, 'found.json'), JSON.stringify(f, null, 1));
} finally { await browser.close(); await server.close(); }
