// u4-foul-frames.mjs — U4 owner items 1–2 (staged foul, card, send-off), FRONT captures.
//
// Real game (?go=match, hold mode, 1920x1080, default zoom → 480x270 frame, CPU vs CPU). For
// each scenario it finds the first natural event in the seeds given, then steps one tick at a
// time from the foul until the restart is taken (+ 1 s), and every --every ticks saves the
// low-res frame ×2 (960x540 PNG) with a JSON row: phase, referee act / position / on screen,
// tackler and victim act / on screen, players moving (> 0.5 m/s), camera mode, banner on.
// Scenarios:
//   slide   a slide-tackle foul without a card
//   yellow  a yellow card
//   red     a red card (+ the run off the pitch)
// Also measured per scenario: dead time (foul → restart kick), referee distance to the
// offender at the raise, ticks the referee is on screen during the raise, walk-off time.
//   node tools/qa/u4-foul-frames.mjs [--out docs/tracking/rounds/U4/front] [--seeds 7,14,16,17,18]
//        [--only slide,yellow,red] [--every 12] [--maxTicks 18000] [--forceRed 1]
//   --forceRed: no natural red in the seeds → the first yellow foul is upgraded to a red at its foul tick
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';
import { encodePNG } from './lib/png.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U4/front'));
const seeds = String(args.seeds || '7,14,16,17,18,3,5,9,11,21').split(',').map(Number);
const only = String(args.only || 'slide,yellow,red').split(',');
const EVERY = Number(args.every || 12), MAXT = Number(args.maxTicks || 18000);
const HOLD = () => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; };

function x2(px, w, h) {
  const o = new Uint8Array(w * h * 16);
  for (let y = 0; y < h * 2; y++) for (let x = 0; x < w * 2; x++) { const s = ((y >> 1) * w + (x >> 1)) * 4, d = (y * w * 2 + x) * 4; o[d] = px[s]; o[d + 1] = px[s + 1]; o[d + 2] = px[s + 2]; o[d + 3] = 255; }
  return o;
}

const srv = await startServer(); const browser = await launchBrowser();
const summary = { date: new Date().toISOString(), every: EVERY, scenarios: [] };
try {
  for (const kind of only) {
    let done = false;
    for (const seed of seeds) {
      if (done) break;
      const ctxB = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
      await ctxB.addInitScript(HOLD);
      const page = await ctxB.newPage();
      const errs = []; page.on('pageerror', (e) => errs.push(e.message));
      await page.goto(`${srv.url}/index.html?go=match&home=BRA&away=ARG&seed=${seed}`);
      await page.waitForFunction(() => window.__SU && window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
      // 1. find the event (no rendering): stop on the foul tick
      const found = await page.evaluate(async ({ kind, MAXT, FORCE }) => {
        const C = await import('/src/game/common.js');
        const m = __SU.game.match(), st = m.state; C.setControl(st, 0, -1);
        const orig = m.step.bind(m);
        window.__EV = [];
        m.step = () => { const ev = orig(); for (const e of ev) window.__EV.push({ ...e, tick: st.tick }); return ev; };
        // (U4: the card event comes on the referee's RAISE, after the foul tick: look ahead
        // through the stoppage for it)
        let pend = null;
        while (st.tick < MAXT && st.phase !== 'end') {
          if (st.phase === 'halftime') __SU.game.actions('continue');
          const before = window.__EV.length;
          __SU.loop.stepN(1);
          const ev = window.__EV.slice(before);
          const foul = ev.find((e) => e.kind === 'foul');
          if (foul && !pend) { const tp = st.players[foul.by]; pend = { foul, card: null, slideAct: tp.act, slide: tp.act === 'slide' || tp.act === 'down' || tp.act === 'getup' }; continue; }
          if (!pend) continue;
          const card = ev.find((e) => e.kind === 'card');
          if (card) pend.card = card;
          if (st.phase === 'foul' || st.phase === 'sendoff') continue;
          const f = pend; pend = null;
          if (kind === 'slide' && f.slide && !f.card) return f;
          if (kind === 'yellow' && f.card && f.card.color === 'yellow') return f;
          if (kind === 'red' && f.card && (f.card.color === 'red' || FORCE)) return f;
        }
        return null;
      }, { kind, MAXT, FORCE: kind === 'red' && !!args.forceRed });
      if (!found) { await ctxB.close(); continue; }
      // replay the same match up to the foul tick (deterministic: same seed, same steps)
      await page.goto(`${srv.url}/index.html?go=match&home=BRA&away=ARG&seed=${seed}`);
      await page.waitForFunction(() => window.__SU && window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
      const FORCE = kind === 'red' && !!args.forceRed;
      const ok = await page.evaluate(async ({ F, FORCE }) => {
        const C = await import('/src/game/common.js');
        const st = __SU.game.match().state; C.setControl(st, 0, -1);
        while (st.tick < F - 30 && st.phase !== 'end') { if (st.phase === 'halftime') __SU.game.actions('continue'); __SU.loop.stepN(1); }
        __SU.scene.render(1, 0);                            // the view / camera warm before the sequence
        while (st.tick < F) { __SU.loop.stepN(1); __SU.scene.render(1, 0); }
        // --forceRed (QA): reds are rare (≈ 0.1 per match): the first yellow foul is upgraded to a
        // straight red (serious foul play) on its foul tick; the sim then runs its own red sequence
        if (FORCE && st.aux.fsCard) { st.aux.fsCard = 2; st.aux.fsWhy = 3; }
        return st.phase;
      }, { F: found.foul.tick, FORCE });
      // 2. the sequence, frame by frame
      const seq = await page.evaluate(async ({ EVERY, found }) => {
        const P = await import('/src/game/pitch.js');
        const m = __SU.game.match(), st = m.state, cam = m.cam, dir = m.director;
        const by = found.foul.by, victim = found.foul.victim, f0 = found.foul.tick;
        const rows = [], frames = [];
        const ids = (g) => { const seen = new Uint8Array(64); for (let i = 0; i < g.id.length; i++) seen[g.id[i]] = 1; return seen; };
        let restartTick = -1, endTick = -1, raiseTick = -1, raiseDist = -1, refOnRaise = 0, raiseTicks = 0, offTick = -1, lastPhase = st.phase;
        let sawSetPiece = false;
        const prevPos = st.players.map((p) => [p.x, p.y]);
        for (let k = 0; k < 60 * 40; k++) {
          const t = st.tick - f0;
          // players moving this tick (other than tackler / victim / a sent-off player)
          let moving = 0, standing = 0;
          for (let i = 0; i < 22; i++) {
            const p = st.players[i]; if (i === by || i === victim || p.sentOff) continue;
            const v = Math.hypot(p.x - prevPos[i][0], p.y - prevPos[i][1]) * 60;
            if (v > 0.5) moving++; else standing++;
            prevPos[i][0] = p.x; prevPos[i][1] = p.y;
          }
          const rf = st.referee;
          const raising = rf && (rf.act === 'yellow' || rf.act === 'red');
          const snap = k % EVERY === 0 || (raising && raiseTick < 0);
          // every tick is rendered (the figures' animators take dt from the frames they see:
          // rendering only every EVERY ticks would slow the clips to maxAnimDt per frame)
          __SU.scene.render(1, 0);
          let seen = null;
          if (snap || raising) seen = ids(__SU.renderer.readGBuffer());
          if (raising) {
            raiseTicks++; if (seen[62]) refOnRaise++;
            if (raiseTick < 0) { raiseTick = t; const q = st.players[rf.target >= 0 ? rf.target : by]; raiseDist = +Math.hypot(rf.x - q.x, rf.y - q.y).toFixed(2); }
          }
          if (st.phase !== 'play') sawSetPiece = true;
          if (sawSetPiece && restartTick < 0 && st.phase === 'play' && lastPhase !== 'play') restartTick = t;
          const so = st.players[by];
          if (offTick < 0 && so.sentOff && (so.x < -0.6 || so.x > P.WIDTH + 0.6 || so.y < -0.6 || so.y > P.LENGTH + 0.6)) offTick = t;
          if (snap) {
            const px = __SU.renderer.readLowRes(), [w, h] = __SU.renderer.frameSize;
            let s = ''; for (let q = 0; q < px.length; q += 0x8000) s += String.fromCharCode.apply(null, px.subarray(q, q + 0x8000));
            frames.push({ t, w, h, b64: btoa(s) });
            const tp = st.players[by], vp = st.players[victim];
            rows.push({ t, s: +(t / 60).toFixed(2), phase: st.phase, cam: cam.mode, dirCard: dir.card ? dir.card.stage : '',
              ref: rf ? { act: rf.act, x: +rf.x.toFixed(1), y: +rf.y.toFixed(1), target: rf.target, on: seen[62] } : null,
              tackler: { act: tp.act, on: seen[40 + by], sentOff: tp.sentOff, x: +tp.x.toFixed(1), y: +tp.y.toFixed(1), anim: m.mv.animators[by].action },
              victim: { act: vp.act, on: seen[40 + victim], anim: m.mv.animators[victim].action },
              moving, standing, banner: !!(m.hud && m.hud.state && m.hud.state.card) });
          }
          lastPhase = st.phase;
          if (restartTick >= 0 && t >= restartTick + 60) { endTick = t; break; }
          __SU.loop.stepN(1);
        }
        return { rows, frames, restartTick, endTick, raiseTick, raiseDist, refOnRaise, raiseTicks, offTick, by, victim };
      }, { EVERY, found });
      const tag = `${kind}_s${seed}_t${found.foul.tick}`;
      const files = [];
      for (const f of seq.frames) {
        const low = new Uint8Array(Buffer.from(f.b64, 'base64'));
        const fn = path.join(out, `${kind}_${String(f.t).padStart(4, '0')}_x2.png`);
        fs.writeFileSync(fn, encodePNG(x2(low, f.w, f.h), f.w * 2, f.h * 2));
        files.push(rel(fn));
      }
      const sc = { kind, seed, foulTick: found.foul.tick, foul: found.foul, card: found.card, tag,
        deadTime_s: seq.restartTick >= 0 ? +(seq.restartTick / 60).toFixed(2) : null,
        raise_s: seq.raiseTick >= 0 ? +(seq.raiseTick / 60).toFixed(2) : null, refDistAtRaise_m: seq.raiseDist,
        refOnScreenDuringRaise: `${seq.refOnRaise}/${seq.raiseTicks}`,
        offPitch_s: seq.offTick >= 0 ? +(seq.offTick / 60).toFixed(2) : null,
        errors: errs, files: files.length, rows: seq.rows };
      summary.scenarios.push(sc);
      console.log(`${kind}: seed ${seed} foul tick ${found.foul.tick} by ${seq.by} on ${seq.victim}; dead time ${sc.deadTime_s}s raise at ${sc.raise_s}s dist ${seq.raiseDist} m ref on screen ${sc.refOnScreenDuringRaise}; off pitch ${sc.offPitch_s}s; ${files.length} frames; errors ${errs.length}; phase at foul ${ok}`);
      done = true;
      await ctxB.close();
    }
    if (!done) console.log(`${kind}: not found in seeds ${seeds}`);
  }
} finally { await browser.close(); await srv.close(); }
fs.writeFileSync(path.join(out, 'u4-foul-frames.json'), JSON.stringify(summary, null, 1));
console.log('→', rel(path.join(out, 'u4-foul-frames.json')));
