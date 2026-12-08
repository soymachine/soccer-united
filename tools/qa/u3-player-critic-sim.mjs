// u3-player-critic-sim.mjs — U3 player-critic sim probe (owner items 3, 6, 8).
// Plays full matches with a scripted human on slot 0 (makeBot) and classifies
// every control change: 'owner' (a team-mate gained the ball), 'restart' (our
// set-piece taker), 'fire'/'fire2' (switch on a press this tick), 'keeper'
// (leaving our keeper after release), 'sentoff', else 'OTHER' (automatic switch
// while not in possession = owner item 3 violation). Counts A→B→A flips within
// 1 s, measures attackers inside the holding keeper's box (item 6), and counts
// fouls / cards / send-offs (item 8).
//   node tools/qa/u3-player-critic-sim.mjs [--matches 6] [--half 150]
import { loadData, matchSetup, makeBot } from '../../tests/helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector, BALL_FLAGS } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { objInPenaltyBox, defendedEnd } from '../../src/game/pitch.js';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const MODE = process.argv.includes('--near') ? 'near' : process.argv.includes('--chase') ? 'chase' : 'hammer';
const N = arg('matches', 6), HALF = arg('half', 150);
const D = loadData();
const tot = { owner: 0, restart: 0, fire: 0, fire2: 0, keeper: 0, sentoff: 0, OTHER: 0, flips: 0, fouls: 0, yel: 0, red: 0, holds: 0, holdsClearBy2s: 0, maxInBoxAfter2s: 0, holdDur: [], cardWhy: {}, mode: MODE, inBoxAtStart: [], sentOffMin: 11, goals: 0 };
const otherSamples = [];
const preAct = new Array(22);
for (let m = 0; m < N; m++) {
  const st = createMatch(matchSetup(D.teams, { seed: 100 + m, home: 'ENG', away: 'FRA', halfLength_s: HALF, humans: process.argv.includes('--cpu') ? [null, null] : [{ team: 0 }, null] }));
  const sim = createSim(D.T), bot = makeBot(0), idle = createInput(), dinp = createInput();
  let prevCtrl = -1, hist = [], holdStart = -1, holdKeeper = -1;
  let prevOwner = -1;
  for (let t = 0; t < HALF * 2 * 60 * 1.6 && st.phase !== 'end'; t++) {
    let inp = bot(st);
    // defending hammer: when the opponents have the ball, run at it and press FIRE every 0.4 s
    { const b = st.ball, ci = st.ctrlOf[0];
      if (st.phase === 'play' && ci >= 0 && b.owner >= 0 && st.players[b.owner].team === 1) {
        const p = st.players[ci]; inputFromVector(b.x - p.x, b.y - p.y, MODE === 'hammer' ? (t % 24) < 2 : (MODE === 'near' ? ((t % 30) < 2 && Math.hypot(b.x - p.x, b.y - p.y) < 4) : false), false, dinp); inp = dinp;
      } }
    const fire = inp.fire, fire2 = inp.fire2;
    const prevFire = st.ctl[0].prevFire, prevFire2 = st.ctl[0].prevFire2;
    const ownerBefore = st.ball.owner;
    for (let k = 0; k < 22; k++) preAct[k] = st.players[k].act;
    const evs = sim.step(st, [inp, idle]) || [];
    for (const e of evs) {
      if (e.kind === 'foul') tot.fouls++;
      if (e.kind === 'card') { if (e.color === 'yellow') tot.yel++; else tot.red++; const k = `${e.color}:${e.why}:t${e.team}`; tot.cardWhy[k] = (tot.cardWhy[k] || 0) + 1; }
      if (e.kind === 'foul') { const fp = st.players[e.by]; const k2 = 'foulAct:' + (e.by === st.ctrlOf[0] || fp.ctrl === 0 ? 'HUMAN:' : 'cpu' + fp.team + ':') + (preAct[e.by] === 'slide' ? 'slide' : 'standing'); tot[k2] = (tot[k2] || 0) + 1; const k = 'byTeam' + st.players[e.by].team; tot[k] = (tot[k] || 0) + 1; }
      if (e.kind === 'goal') tot.goals++;
    }
    const c = st.ctrlOf[0];
    if (ownerBefore >= 0 && st.players[ownerBefore].team === 1 && st.ball.owner >= 0 && st.players[st.ball.owner].team === 0) { const k = 'win:' + (st.ball.owner === prevCtrl ? 'HUMAN:' : 'cpu0:') + (preAct[st.ball.owner] === 'slide' ? 'slide' : 'standing'); tot[k] = (tot[k] || 0) + 1; }
    if (ownerBefore >= 0 && st.players[ownerBefore].team === 0 && st.ball.owner >= 0 && st.players[st.ball.owner].team === 1) { const k = 'win:cpu1:' + (preAct[st.ball.owner] === 'slide' ? 'slide' : 'standing'); tot[k] = (tot[k] || 0) + 1; }
    if (c >= 0 && prevCtrl >= 0 && c !== prevCtrl) {
      const b = st.ball, own = b.owner;
      let why;
      if (st.players[prevCtrl].sentOff) why = 'sentoff';
      else if ((own === c) || (ownerBefore === c)) why = 'owner';
      else if (st.restart && st.restart.takerId === c) why = 'restart';
      else if (fire && !prevFire) why = 'fire';
      else if (fire2 && !prevFire2) why = 'fire2';
      else if (st.players[prevCtrl].role === 'GK' || prevCtrl % 11 === 0) why = 'keeper';
      else { why = 'OTHER'; if (otherSamples.length < 8) otherSamples.push({ m, t, from: prevCtrl, to: c, phase: st.phase, owner: own, ownerBefore }); }
      tot[why]++;
      hist.push([t, c, why, st.phase]);
      const n = hist.length;
      if (n >= 3 && hist[n - 1][1] === hist[n - 3][1] && t - hist[n - 3][0] < 60 && why !== 'owner') { tot.flips++; (tot.flipDetail ||= []).push(hist.slice(-3).map(h => h.join('/')).join(' > ')); }
    }
    prevCtrl = c;
    // item 6: keeper holding
    const b = st.ball;
    const holding = b.owner >= 0 && (b.flags & BALL_FLAGS.HELD) && st.phase === 'play';
    if (holding && holdStart < 0) { holdStart = t; holdKeeper = b.owner; tot.holds++; { const kt = st.players[holdKeeper].team; let n = 0; for (const p of st.players) if (p.team !== kt && !p.sentOff && objInPenaltyBox(p, defendedEnd(kt, st.half))) n++; tot.inBoxAtStart.push(n); } }
    if (!holding && holdStart >= 0) { const kt = st.players[holdKeeper].team; let n = 0; for (const p of st.players) if (p.team !== kt && !p.sentOff && objInPenaltyBox(p, defendedEnd(kt, st.half))) n++; tot.holdDur.push(kt + ':' + ((t - holdStart) / 60).toFixed(2) + ':inBoxAtRelease' + n); holdStart = -1; }
    if (holding && t - holdStart === 120) {
      const kt = st.players[holdKeeper].team; let inBox = 0;
      for (const p of st.players) if (p.team !== kt && !p.sentOff && objInPenaltyBox(p, defendedEnd(kt, st.half))) inBox++;
      if (inBox === 0) tot.holdsClearBy2s++; tot.maxInBoxAfter2s = Math.max(tot.maxInBoxAfter2s, inBox);
    }
    prevOwner = b.owner;
  }
  for (const tm of [0, 1]) { let on = 0; for (const p of st.players) if (p.team === tm && !p.sentOff) on++; tot.sentOffMin = Math.min(tot.sentOffMin, on); }
}
const per = (k) => (tot[k] / N).toFixed(2);
console.log(JSON.stringify({ matches: N, half_s: HALF, ...tot, perMatch: { fouls: per('fouls'), yel: per('yel'), red: per('red'), goals: per('goals') }, otherSamples }, null, 1));
