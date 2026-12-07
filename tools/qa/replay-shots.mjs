#!/usr/bin/env node
// replay-shots.mjs — capture the goal sequence of B3/S7-camera-audio-replay
// (game/director.js + game/replay.js) from a real CPU-vs-CPU match in hold
// mode: banner on the scorer, tape rewind, the replay (1× then 0.5×), the
// return to live and the kick-off pan. Also checks that every replayed frame
// at a whole tick equals the frame drawn live at that tick (HUD layer off).
//
//   node tools/qa/replay-shots.mjs [--seed 11] [--out dir] [--scale 2] [--video 1] [--maxTicks 14400]
//
// Output (default docs/tracking/rounds/B3/S7-camera-audio-replay/):
//   shot_<name>.png (320×256) + _x<scale>.png: banner, rewind, replay, slowmo, return, kickoff_pan;
//   goal_x<scale>.mp4 (with --video: every 2nd tick from 1 s before the goal to the kick-off, HUD on);
//   replay.json: goal tick, phases and their lengths, frame equality (equal / compared), sounds, camera.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene, readLowRes, run } from './lib/harness.mjs';
import { encodePNG, upscale } from './lib/png.mjs';

const a = parseArgs();
if (a.help) { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 16).join('\n')); process.exit(0); }
const out = ensureDir(path.resolve(ROOT, a.out || 'docs/tracking/rounds/B3/S7-camera-audio-replay'));
const scale = Number(a.scale || 2), video = a.video !== undefined && a.video !== '0';
const maxTicks = Number(a.maxTicks || 14400);
const W = 320, H = 256;

function save(name, px) {
  fs.writeFileSync(path.join(out, `${name}.png`), encodePNG(px, W, H, { channels: 4 }));
  fs.writeFileSync(path.join(out, `${name}_x${scale}.png`), encodePNG(upscale(px, W, H, scale), W * scale, H * scale, { channels: 4 }));
}

const srv = await startServer();
const browser = await launchBrowser();
const report = { seed: Number(a.seed || 11), errors: [] };
try {
  const { page, ok, error, console: con } = await openScene(browser, srv.url, { seed: report.seed, go: 'match', home: a.home || 'BRA', away: a.away || 'GER' }, { hold: true, timeoutMs: 60000 });
  if (!ok) throw new Error(`boot: ${error}`);
  // CPU vs CPU on the game scene's match runner (P1 released: humans → none)
  const setup = await page.evaluate(async () => {
    const G = __SU.game;
    await G.startMatch({ mode: 'cpu' });
    const m = G.match();
    m.state.ctrlOf[0] = -1;   // QA: no human (the AI plays the whole team)
    for (const p of m.state.players) p.ctrl = -1;
    window.__QA = { L: G.layer, hudOpts: { replay: false, paused: false, radar: false, quickRestarts: true, net: null } };
    return { home: m.setup.teams[0].code, away: m.setup.teams[1].code };
  });
  report.match = setup;
  // play until a goal (the director enters 'banner')
  const goal = await page.evaluate((maxTicks) => {
    const m = __SU.game.match();
    for (let i = 0; i < maxTicks; i++) { m.step(); if (i % 4 === 0) m.render(1, null); if (m.director.phase === 'banner') return { tick: m.state.tick, scorer: m.director.scorer, i }; }
    return null;
  }, maxTicks);
  if (!goal) throw new Error(`no goal within ${maxTicks} ticks`);
  report.goal = goal;

  // step through the sequence; one render per tick (HUD on); frames to disk
  const frames = path.join(out, 'frames');
  if (video) { fs.rmSync(frames, { recursive: true, force: true }); ensureDir(frames); }
  const shots = { banner: 30, rewind: -1, replay: -1, slowmo: -1, return: -1, kickoff_pan: -1 };
  let n = 0, k = 0, lastPhase = 'banner';
  const seq = [];
  const live = new Map();   // tick → live frame hash (HUD off), for the equality check
  for (let i = 0; i < 1400; i++) {
    const r = await page.evaluate(() => {
      const m = __SU.game.match(), Q = window.__QA, d = m.director;
      m.step();
      // HUD-off frame first (equality check), then the real frame with the HUD
      m.render(1, null);
      const px = __SU.renderer.readLowRes();
      let h = 2166136261;
      for (let j = 0; j < px.length; j += 4) { h ^= px[j] | (px[j + 1] << 8) | (px[j + 2] << 16); h = Math.imul(h, 16777619); }
      Q.L.clear();
      m.render(1, Q.L, Q.hudOpts);
      return { phase: d.phase, tick: m.state.tick, vTick: d.vTick, vFrac: d.vFrac, hash: h >>> 0, cam: [m.cam.ix, m.cam.iy], mode: m.cam.mode, statePhase: m.state.phase };
    });
    seq.push(r);
    if (r.phase === 'banner' || r.phase === 'live') live.set(r.tick, r.hash);
    let shoot = null;
    if (r.phase === 'banner' && i === shots.banner) shoot = 'banner';
    if (r.phase === 'rewind' && lastPhase !== 'rewind') shots.rewind = i + 12;
    if (i === shots.rewind) shoot = 'rewind';
    if (r.phase === 'replay' && lastPhase !== 'replay') shots.replay = i + 90;
    if (i === shots.replay) shoot = 'replay';
    if (r.phase === 'replay' && r.vFrac > 0 && shots.slowmo < 0) shots.slowmo = i + 40;
    if (i === shots.slowmo) shoot = 'slowmo';
    if (r.phase === 'return' && lastPhase !== 'return') shoot = 'return';
    if (r.phase === 'live' && r.mode === 'pan' && shots.kickoff_pan < 0) { shots.kickoff_pan = i + 20; }
    if (i === shots.kickoff_pan) shoot = 'kickoff_pan';
    if (shoot || (video && (k++ & 1) === 0)) {
      const px = await readLowRes(page);
      if (shoot) save(`shot_${shoot}`, px);
      if (video) fs.writeFileSync(path.join(frames, `f${String(n++).padStart(5, '0')}.png`), encodePNG(upscale(px, W, H, scale), W * scale, H * scale, { channels: 4 }));
    }
    lastPhase = r.phase;
    if (shots.kickoff_pan >= 0 && i > shots.kickoff_pan + 30) break;
  }
  // phases and equality
  const len = {};
  for (const r of seq) len[r.phase] = (len[r.phase] || 0) + 1;
  let equal = 0, compared = 0;
  for (const r of seq) if (r.phase === 'replay' && r.vFrac === 0 && live.has(r.vTick)) { compared++; if (live.get(r.vTick) === r.hash) equal++; }
  // ticks of the window rendered live before the capture loop are not in `live`: those are checked by tests/browser-replay.test.mjs
  report.phaseTicks = len;
  report.frameEquality = { equal, compared, note: 'replayed whole-tick frames vs the live frame of the same tick (HUD off), for ticks captured live in this run (banner time)' };
  report.camera = { modes: [...new Set(seq.map((r) => r.mode))], kickoffPanAt: shots.kickoff_pan };
  report.director = await page.evaluate(() => { const m = __SU.game.match(); return { stats: m.director.stats, replay: m.replay.stats, win: m.director.win }; });
  report.console = con;
  if (video && n > 0) {
    const mp4 = path.join(out, `goal_x${scale}.mp4`);
    const r = await run('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(frames, 'f%05d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', mp4]);
    report.video = r.code === 0 ? rel(mp4) : `ffmpeg failed: ${r.stderr}`;
    fs.rmSync(frames, { recursive: true, force: true });
  }
} catch (e) {
  report.errors.push(String(e && e.stack || e));
} finally {
  await browser.close();
  await srv.close();
}
fs.writeFileSync(path.join(out, 'replay.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify({ goal: report.goal, phaseTicks: report.phaseTicks, frameEquality: report.frameEquality, camera: report.camera, errors: report.errors, video: report.video }, null, 1));
process.exit(report.errors.length ? 1 : 0);
