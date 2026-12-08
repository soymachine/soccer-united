// u4-player-critic.mjs — U4/player-critic: the owner's 4 U4 items from the player's seat.
//   --part keys   REAL keyboard play (real rAF loop, 1280x720): while team 1 has the ball the
//                 critic chases the carrier with the arrows and presses SPACE for a set duration
//                 (taps 40..140 ms, holds 200..400 ms). A per-tick log (wrapped match.step) gives
//                 per press: held ticks, switch?, slide? (tick after the press), fouls caused.
//                 Screenshots every few seconds and around every foul the human causes.
//   --part fouls  HOLD mode (deterministic), CPU v CPU over --seeds: every foul's full stoppage
//                 tick by tick (no render): others' max speed in 'foul', tackler / victim act
//                 timeline, referee distance + raise duration, per-tick max displacement of every
//                 player and of the ball from the foul to restart + 1 s (teleports), dead time.
//                 --forceRed upgrades the first yellow to a red (send-off run).
//   --part count  per preset: players on the pitch in state at kick-off and every 60 ticks.
//   node tools/qa/u4-player-critic.mjs --part keys|fouls|count [--out docs/tracking/rounds/U4/player-critic]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U4/player-critic'));
const part = String(args.part || 'keys');
const HOLD = () => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; };
const srv = await startServer(); const browser = await launchBrowser();
const R = { part, date: new Date().toISOString(), errors: [] };
try {
  if (part === 'keys') {
    const SECS = Number(args.secs || 150);
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', (e) => R.errors.push(e.message));
    await page.goto(`${srv.url}/index.html?seed=${args.seed || 11}&go=match&home=BRA&away=ARG`);
    await page.waitForFunction(() => window.__SU?.game?.match?.()?.state?.phase === 'play', null, { timeout: 60000, polling: 100 });
    await page.evaluate(() => {
      const m = __SU.game.match(), st = m.state, orig = m.step.bind(m);
      window.__L = []; window.__E = [];
      m.step = (...a) => {
        const ev = orig(...a);
        for (const e of ev) if (e.kind === 'foul' || e.kind === 'card') window.__E.push({ ...e, tick: st.tick });
        const c = st.ctrlOf[0], p = c >= 0 ? st.players[c] : null, b = st.ball;
        let nm = -1, nd = 1e9; for (let j = 1; j < 11; j++) { if (j === c) continue; const q = st.players[j]; if (q.sentOff || q.act === 'down' || q.act === 'getup') continue; const d = Math.hypot(q.x - b.x, q.y - b.y); if (d < nd) { nd = d; nm = j; } }
        window.__L.push([st.tick, st.phase, c, p ? p.act : '', st.ctl[0].prevFire ? 1 : 0, b.owner >= 0 ? st.players[b.owner].team : -1, performance.now(), p ? +Math.hypot(p.x - b.x, p.y - b.y).toFixed(1) : -1, nm, +nd.toFixed(1), +st.ctl[0].switchT.toFixed(2)]);
        return ev;
      };
    });
    const snap = () => page.evaluate(() => {
      const st = __SU.game.match().state, b = st.ball, c = st.ctrlOf[0], p = st.players[c];
      let near = -1, nd = 1e9;
      for (let j = 1; j < 11; j++) { const q = st.players[j]; if (q.sentOff || q.act === 'down' || q.act === 'getup') continue; const d = Math.hypot(q.x - b.x, q.y - b.y); if (d < nd) { nd = d; near = j; } }
      const own = b.owner >= 0 ? st.players[b.owner] : null;
      return { tick: st.tick, phase: st.phase, ctrl: c, act: p.act, px: p.x, py: p.y, bx: b.x, by: b.y, ownTeam: own ? own.team : -1, dBall: Math.hypot(p.x - b.x, p.y - b.y), near, nd };
    });
    const keysDown = new Set();
    const setKeys = async (want) => { for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) { if (want.has(k) && !keysDown.has(k)) { await page.keyboard.down(k); keysDown.add(k); } else if (!want.has(k) && keysDown.has(k)) { await page.keyboard.up(k); keysDown.delete(k); } } };
    const steer = async (s) => { const dx = s.bx - s.px, dy = s.by - s.py, w = new Set(); if (dx > 0.7) w.add('ArrowRight'); if (dx < -0.7) w.add('ArrowLeft'); if (dy > 0.7) w.add('ArrowDown'); if (dy < -0.7) w.add('ArrowUp'); await setKeys(w); };
    const DUR = (args.durs ? String(args.durs) : '40,70,100,120,140,160,180,220,300,400').split(',').map(Number);
    let lastPass = 0; let attackY = 0; const presses = []; let k = 0, shotN = 0; const t0 = Date.now();
    while (Date.now() - t0 < SECS * 1000) {
      const s = await snap();
      if ((Date.now() - t0) / 5000 > shotN) { const f = path.join(out, `keys_${String(shotN).padStart(2, '0')}.png`); await page.screenshot({ path: f }); shotN++; }
      if (s.phase === 'halftime') { await page.evaluate(() => __SU.game.actions('continue')); continue; }
      attackY = await page.evaluate(async () => { const C = await import('/src/game/control.js').catch(() => null); const P = await import('/src/game/pitch.js'); const st = __SU.game.match().state; const de = P.defendedEnd(1, st.half); return P.goalLineY(de); });
      if (args.attack && s.phase === 'play' && s.ownTeam === 0) {
        // a plain human attack: run at the attacked goal, tap-pass every ~1 s
        const gy = await page.evaluate(() => { const st = __SU.game.match().state; return (st.half === 0) === true ? null : null; });
        const tgtY = attackY; const w = new Set(); if (tgtY > s.py + 1) w.add('ArrowDown'); else if (tgtY < s.py - 1) w.add('ArrowUp'); await setKeys(w);
        if (Date.now() - lastPass > 1000) { lastPass = Date.now(); await page.keyboard.down('Space'); await page.waitForTimeout(60); await page.keyboard.up('Space'); }
        await page.waitForTimeout(60); continue;
      }
      if (s.phase !== 'play' || s.ownTeam !== 1) { await setKeys(new Set()); await page.waitForTimeout(80); continue; }
      await steer(s);
      const dur = DUR[k % DUR.length];
      const isHold = dur >= 160;
      // holds only when within 4 m of the ball (a real tackle attempt); taps any time
      if (isHold && s.dBall > 6) { await page.waitForTimeout(60); continue; }
      k++;
      const pre = s;
      const tk0 = await page.evaluate(() => __SU.game.match().state.tick);
      await page.keyboard.down('Space'); await page.waitForTimeout(dur); await page.keyboard.up('Space');
      await page.waitForTimeout(400);
      const res = await page.evaluate((tk0) => {
        const L = window.__L.filter((r) => r[0] > tk0);
        let i0 = L.findIndex((r) => r[4] === 1); if (i0 < 0) return null;
        let i1 = i0; while (i1 < L.length && L[i1][4] === 1) i1++;
        const held = i1 - i0, ctrl0 = L[i0][2];
        let sw = -1, slide = -1, ctrlEnd = L[L.length - 1][2];
        for (let j = i0; j < L.length; j++) { if (sw < 0 && L[j][2] !== ctrl0) sw = j - i0; if (slide < 0 && L[j][2] === ctrl0 && L[j][3] === 'slide') slide = j - i0; }
        const hdr = L.slice(i0, i0 + 30).some((r) => r[2] === ctrl0 && r[3] === 'header');
        const ms = L[i1 - 1] ? L[i1 - 1][6] - L[i0][6] : 0;
        const rl = L[i1] || L[i1 - 1];
        return { held, ctrl0, sw, slide, hdr, ctrlEnd, phase0: L[i0][1], ms: +ms.toFixed(0), actPress: L[i0][3], actPrev: L[i0 - 1] ? L[i0 - 1][3] : '', ownPress: L[i0][5], atRelease: { act: rl[3], own: rl[5], dSelf: rl[7], mate: rl[8], dMate: rl[9], switchT: rl[10], ctrl: rl[2] } };
      }, tk0);
      if (!res) continue;
      presses.push({ dur, isHold, dBall: +pre.dBall.toFixed(1), near: pre.near, ctrlWasNearest: pre.near === pre.ctrl, ...res });
    }
    await setKeys(new Set());
    const fps = await page.evaluate(() => { const L = window.__L; const n = L.length; return n > 120 ? +(60 * 1000 * (n - 1) / (L[n - 1][6] - L[0][6]) / 60).toFixed(1) : 0; });
    R.events = await page.evaluate(() => window.__E);
    R.phaseTicks = await page.evaluate(() => { const o = {}; for (const r of window.__L) o[r[1]] = (o[r[1]] || 0) + 1; return o; });
    R.simTicksPerSec = fps * 60 / 60;
    R.presses = presses;
    // summaries
    const byDur = presses; const taps = presses.filter((p) => !p.isHold && p.phase0 === 'play'), holds = presses.filter((p) => p.isHold && p.phase0 === 'play');
    const by = (arr, f) => arr.filter(f).length;
    R.sum = {
      taps: taps.length, tapSwitch: by(taps, (p) => p.sw >= 0), tapSlide: by(taps, (p) => p.slide >= 0), tapNothing: by(taps, (p) => p.sw < 0 && p.slide < 0 && !p.hdr),
      tapNothingWhileNearest: by(taps, (p) => p.sw < 0 && p.slide < 0 && p.ctrlWasNearest), tapHeader: by(taps, (p) => p.hdr),
      tapsByDur: Object.fromEntries([...new Set(presses.map((p) => p.dur))].map((d) => { const a = presses.filter((p) => p.dur === d); return [d, { n: a.length, heldTicks: a.map((p) => p.held), switch: by(a, (p) => p.sw >= 0), slide: by(a, (p) => p.slide >= 0) }]; })),
      holds: holds.length, holdSlide: by(holds, (p) => p.slide >= 0), holdSwitch: by(holds, (p) => p.sw >= 0 && (p.slide < 0 || p.sw < p.slide)), holdNothing: by(holds, (p) => p.slide < 0 && p.sw < 0),
      holdSlideTick: holds.filter((p) => p.slide >= 0).map((p) => p.slide),
      fouls: R.events.filter((e) => e.kind === 'foul').length, cards: R.events.filter((e) => e.kind === 'card').length,
    };
    console.log(JSON.stringify({ errors: R.errors.length, ticksPerSecReal: R.simTicksPerSec, sum: R.sum }, null, 1));
  }

  if (part === 'fouls') {
    const seeds = String(args.seeds || '3,5,7,9,11').split(',').map(Number);
    const MAXT = Number(args.maxTicks || 10800);
    R.fouls = [];
    for (const seed of seeds) {
      const ctxB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      await ctxB.addInitScript(HOLD);
      const page = await ctxB.newPage(); page.on('pageerror', (e) => R.errors.push(e.message));
      await page.goto(`${srv.url}/index.html?go=match&home=BRA&away=ARG&seed=${seed}`);
      await page.waitForFunction(() => window.__SU && window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
      const res = await page.evaluate(async ({ MAXT, FORCE }) => {
        const C = await import('/src/game/common.js'); const P = await import('/src/game/pitch.js');
        const m = __SU.game.match(), st = m.state; C.setControl(st, 0, -1);
        const orig = m.step.bind(m); let EV = [];
        m.step = (...a) => { const ev = orig(...a); for (const e of ev) EV.push({ ...e, tick: st.tick }); return ev; };
        const fouls = []; let forced = false;
        const step = () => { if (st.phase === 'halftime') __SU.game.actions('continue'); EV = []; __SU.loop.stepN(1); return EV; };
        while (st.tick < MAXT && st.phase !== 'end') {
          const ev = step();
          const f = ev.find((e) => e.kind === 'foul'); if (!f) continue;
          // a staged stoppage begins: follow it tick by tick
          let doForce = false;
          if (FORCE && !forced && st.aux.fsCard === 1) { st.aux.fsCard = 2; st.aux.fsWhy = 3; forced = true; doForce = true; }
          const by = f.by, vic = f.victim, f0 = st.tick;
          const rec = { tick: f0, by, vic, pen: f.penalty, forcedRed: doForce, card: st.aux.fsCard, tackAct0: st.players[by].act, vicAct0: vic >= 0 ? st.players[vic].act : '',
            tackActs: [], vicActs: [], phases: [], othersMaxV_foul: 0, othersMaxV_foulAfter05: 0, othersMaxV_sendoff: 0, maxStep_m: 0, maxStepWho: -1, maxStepPhase: '', ballMaxStep_m: 0, ballMaxStepPhase: '',
            raiseT: -1, raiseDist: -1, raiseTicks: 0, refMaxV: 0, offT: -1, soRunV: 0, restartPhaseT: -1, kickT: -1, restartKind: '', onPitch: [0, 0], resetTimeout: false };
          const prev = st.players.map((p) => [p.x, p.y]); let pb = [st.ball.x, st.ball.y];
          let lastT = '', lastV = '', lastPh = '';
          for (let k = 0; k < 60 * 30; k++) {
            const t = st.tick - f0;
            const ph = st.phase;
            if (ph !== lastPh) { rec.phases.push([ph, +(t / 60).toFixed(2)]); if (lastPh === 'reset' && ph !== 'play') rec.resetEndPhaseT = st.phaseT; lastPh = ph; }
            const ta = st.players[by].act; if (ta !== lastT) { rec.tackActs.push([ta, +(t / 60).toFixed(2)]); lastT = ta; }
            if (vic >= 0) { const va = st.players[vic].act; if (va !== lastV) { rec.vicActs.push([va, +(t / 60).toFixed(2)]); lastV = va; } }
            for (let i = 0; i < 22; i++) {
              const p = st.players[i], d = Math.hypot(p.x - prev[i][0], p.y - prev[i][1]); prev[i][0] = p.x; prev[i][1] = p.y;
              if (t === 0) continue;
              if (!p.sentOff && d > rec.maxStep_m) { rec.maxStep_m = +d.toFixed(3); rec.maxStepWho = i; rec.maxStepPhase = ph + '@' + (t / 60).toFixed(2); }
              if (i === by && ph === 'sendoff') rec.soRunV = Math.max(rec.soRunV, +(d * 60).toFixed(2));
              if (i === by || i === vic || p.sentOff) continue;
              if (ph === 'foul') { rec.othersMaxV_foul = Math.max(rec.othersMaxV_foul, +(d * 60).toFixed(2)); if (t > 30) rec.othersMaxV_foulAfter05 = Math.max(rec.othersMaxV_foulAfter05, +(d * 60).toFixed(2)); }
              if (ph === 'sendoff') rec.othersMaxV_sendoff = Math.max(rec.othersMaxV_sendoff, +(d * 60).toFixed(2));
            }
            const bd = Math.hypot(st.ball.x - pb[0], st.ball.y - pb[1]); pb = [st.ball.x, st.ball.y];
            if (t > 0 && st.ball.owner < 0 && bd > rec.ballMaxStep_m && ph !== 'play') { rec.ballMaxStep_m = +bd.toFixed(3); rec.ballMaxStepPhase = ph + '@' + (t / 60).toFixed(2); }
            const rf = st.referee;
            if (rf && (rf.act === 'yellow' || rf.act === 'red')) { rec.raiseTicks++; if (rec.raiseT < 0) { rec.raiseT = +(t / 60).toFixed(2); const q = st.players[by]; rec.raiseDist = +Math.hypot(rf.x - q.x, rf.y - q.y).toFixed(2); } }
            if (rf) rec.refMaxV = Math.max(rec.refMaxV, +(Math.hypot(rf.vx, rf.vy)).toFixed(2));
            const so = st.players[by];
            if (rec.offT < 0 && so.sentOff && (so.x < 0 || so.x > P.WIDTH || so.y < 0 || so.y > P.LENGTH)) rec.offT = +(t / 60).toFixed(2);
            if (rec.restartPhaseT < 0 && (ph === 'freekick' || ph === 'penalty')) { rec.restartPhaseT = +(t / 60).toFixed(2); rec.restartKind = ph; }
            if (rec.restartPhaseT >= 0 && ph === 'play') { rec.kickT = +(t / 60).toFixed(2); break; }
            if (ph === 'end') break;
            step();
          }
          for (const p of st.players) if (!p.sentOff) rec.onPitch[p.team]++;
          fouls.push(rec);
        }
        return { fouls, tick: st.tick };
      }, { MAXT, FORCE: !!args.forceRed });
      for (const f of res.fouls) R.fouls.push({ seed, ...f });
      console.log(`seed ${seed}: ${res.fouls.length} fouls to tick ${res.tick}`);
      await ctxB.close();
    }
    const F = R.fouls, med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
    const grp = (f) => (f.card === 0 ? 'none' : f.card === 1 ? 'yellow' : 'red');
    R.sum = {};
    for (const g of ['none', 'yellow', 'red']) {
      const a = F.filter((f) => grp(f) === g && f.kickT > 0);
      R.sum[g] = { n: a.length, deadMed: med(a.map((f) => f.kickT)), deadMax: a.length ? Math.max(...a.map((f) => f.kickT)) : null, restartPhaseMed: med(a.map((f) => f.restartPhaseT)),
        othersMaxV_after05: a.length ? Math.max(...a.map((f) => f.othersMaxV_foulAfter05)) : null, maxStep: a.length ? Math.max(...a.map((f) => f.maxStep_m)) : null,
        ballMaxStep: a.length ? Math.max(...a.map((f) => f.ballMaxStep_m)) : null, raiseDist: a.map((f) => f.raiseDist), raiseTicks: a.map((f) => f.raiseTicks),
        vicDownFrac: a.filter((f) => f.vicActs.some((x) => x[0] === 'down')).length + '/' + a.length, vicGetup: a.filter((f) => f.vicActs.some((x) => x[0] === 'getup')).length + '/' + a.length };
    }
    R.sum.teleports = F.filter((f) => f.maxStep_m > 0.2).map((f) => ({ seed: f.seed, tick: f.tick, m: f.maxStep_m, who: f.maxStepWho, at: f.maxStepPhase }));
    R.sum.ballJumps = F.filter((f) => f.ballMaxStep_m > 0.3).map((f) => ({ seed: f.seed, tick: f.tick, m: f.ballMaxStep_m, at: f.ballMaxStepPhase }));
    R.sum.reds = F.filter((f) => f.card >= 2).map((f) => ({ seed: f.seed, offT: f.offT, soRunV: f.soRunV, othersV: f.othersMaxV_sendoff, kickT: f.kickT, onPitch: f.onPitch }));
    console.log(JSON.stringify(R.sum, null, 1));
  }

  if (part === 'count') {
    R.presets = [];
    for (const preset of ['classic', 'medium', 'large', 'huge']) {
      const ctxB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      await ctxB.addInitScript((p) => { try { localStorage.setItem('su.options', JSON.stringify({ pitchSize: p })); } catch { /* */ } }, preset);
      await ctxB.addInitScript(HOLD);
      const page = await ctxB.newPage(); page.on('pageerror', (e) => R.errors.push(e.message));
      await page.goto(`${srv.url}/index.html?go=match&home=BRA&away=ARG&seed=5`);
      await page.waitForFunction(() => window.__SU && window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
      const r = await page.evaluate(async () => {
        const P = await import('/src/game/pitch.js');
        const st = __SU.game.match().state; let minOn = 99, minAt = -1, samples = 0, kick = [0, 0], reds = 0;
        for (const p of st.players) if (!p.sentOff) kick[p.team]++;
        while (st.tick < 7200 && st.phase !== 'end') {
          if (st.phase === 'halftime') __SU.game.actions('continue');
          __SU.loop.stepN(60); samples++;
          let on = 0, inside = 0; for (const p of st.players) { if (!p.sentOff) on++; if (!p.sentOff && p.x >= -1 && p.x <= P.WIDTH + 1 && p.y >= -1 && p.y <= P.LENGTH + 1) inside++; }
          if (on < minOn) { minOn = on; minAt = st.tick; }
        }
        reds = st.aux.red0 + st.aux.red1;
        return { W: +P.WIDTH.toFixed(1), L: +P.LENGTH.toFixed(1), players: st.players.length, kick, minOn, minAt, samples, reds };
      });
      R.presets.push({ preset, ...r });
      console.log(preset, JSON.stringify(r));
      await ctxB.close();
    }
  }
} finally { await browser.close(); await srv.close?.(); }
fs.writeFileSync(path.join(out, `u4-player-critic-${part}${args.tag ? '-' + args.tag : ''}.json`), JSON.stringify(R, null, 1));
console.log('->', rel(path.join(out, `u4-player-critic-${part}${args.tag ? '-' + args.tag : ''}.json`)), 'errors', R.errors.length);
