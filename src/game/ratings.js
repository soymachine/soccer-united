// ratings.js — U65: match ratings, 1.0 .. 10.0 with one decimal (docs/design/RATINGS-CURVES.md §1).
// Everybody starts at 6.0; what a player does on the pitch moves it. Pure: no DOM, clock or Math.random.
//
//   createRatings()                      → tracker: .update(state, events) once a tick (hud.js), .list(state) → rows
//   rate(tally, { pos, gf, ga, min })    → the rating of a tally
//   simRatings(key, sides, res)          → ratings of a match played by the quick engine (seeded)
//   manOf(rows)                          → the man of the match
// row = { team, num, pos, id?, r, min, g, a, sv, y, rd }

import { rand, seedFrom } from '../engine/math/prng.js';
import { clamp } from '../engine/math/dmath.js';

/** What each thing is worth. */
export const RATE = Object.freeze({
  base: 6, goal: { GK: 1.6, DF: 1.3, MF: 1.15, FW: 1 }, penGoal: 0.6, assist: 0.7, key: 0.12, keyMax: 0.5,
  onTarget: 0.12, off: -0.07, shotMin: -0.4, shotMax: 0.5,
  passN: 0.018, passMax: 0.5, passBad: -0.03, passMin: -0.6,          // a completed pass, a lost one
  tackle: 0.13, cut: 0.075, defMax: 1.2, lost: -0.06, lostMin: -0.5,   // balls won, passes cut out, dispossessed
  save: 0.26, saveMax: 2.2, penSave: 0.9,
  conceded: { GK: -0.4, DF: -0.2, MF: -0.07, FW: 0 }, clean: { GK: 0.6, DF: 0.4, MF: 0.1, FW: 0 },
  foul: -0.08, foulPen: -0.7, yellow: -0.35, red: -1.6, own: -1.1, penMiss: -0.8, soMiss: -0.4, soGoal: 0.15,
  win: 0.3, loss: -0.3, margin: 0.08, fullMin: 60,
});
const KEYS = ['g', 'pg', 'a', 'key', 'on', 'off', 'pOk', 'pBad', 'tk', 'cut', 'lost', 'sv', 'ps', 'fl', 'fp', 'y', 'rd', 'own', 'pm', 'sm', 'sg'];
export const newTally = () => Object.fromEntries(KEYS.map((k) => [k, 0]));
const r1 = (v) => Math.round(v * 10) / 10;

export function rate(t, { pos = 'MF', gf = 0, ga = 0, min = 90, x = 0 }) {
  const W = RATE;
  let d = x + t.g * (W.goal[pos] ?? 1) + t.pg * W.penGoal + t.a * W.assist + Math.min(W.keyMax, t.key * W.key);
  d += clamp(t.on * W.onTarget + t.off * W.off, W.shotMin, W.shotMax);
  d += clamp(Math.min(W.passMax, t.pOk * W.passN) + t.pBad * W.passBad, W.passMin, W.passMax);
  d += Math.min(W.defMax, t.tk * W.tackle + t.cut * W.cut) + Math.max(W.lostMin, t.lost * W.lost);
  d += Math.min(W.saveMax, t.sv * W.save) + t.ps * W.penSave;
  d += t.fl * W.foul + t.fp * W.foulPen + (t.rd ? W.red : t.y * W.yellow) + t.own * W.own + t.pm * W.penMiss + t.sm * W.soMiss + t.sg * W.soGoal;
  // the team's result weighs less on somebody who played little
  const part = clamp(min / W.fullMin, 0, 1), dif = gf - ga;
  d += part * ((dif > 0 ? W.win : dif < 0 ? W.loss : 0) + W.margin * clamp(dif, -3, 3) + ga * (W.conceded[pos] ?? 0) + (ga === 0 ? W.clean[pos] ?? 0 : 0));
  return r1(clamp(W.base + d, 1, 10));
}

const SHOTS = new Set(['shot', 'volley', 'chip', 'penalty']);   // a header counts as a shot only when it scores or is saved

/** The live tracker: tallies by team and shirt number (substitutes take over a slot with their own number). */
export function createRatings() {
  const P = new Map();
  const S = { score: [0, 0], last: null, from: null, pen: 0, penBy: null, owner: -1, own2: null, T: 0 };
  const get = (p) => {
    const k = p.team * 100 + p.num;
    let e = P.get(k);
    if (!e) P.set(k, (e = { team: p.team, num: p.num, gk: p.id % 11 === 0, slot: p.id, ticks: 0, t: newTally() }));
    return e;
  };
  function update(state, events) {
    if (state.phase === 'end') return;
    const PL = state.players, b = state.ball;
    if (state.phase !== 'halftime' && state.phase !== 'shootout') { S.T++; for (let i = 0; i < PL.length; i++) if (!PL[i].sentOff) get(PL[i]).ticks++; }
    for (let i = 0; events && i < events.length; i++) {
      const e = events[i];
      switch (e.kind) {
        case 'kick': {
          const p = PL[e.by];
          if (!p || state.half >= 5) break;
          const me = get(p);
          missed(me);
          if (S.last && !S.last.done && S.last.shot) shotOff();
          if (S.last && !S.last.done && !S.last.shot) touch(me);   // a first-time touch settles the pass before it
          const shot = SHOTS.has(e.type);
          if (S.pen) { S.pen = 0; S.penBy = me; }
          S.last = { e: me, shot, pen: S.penBy === me, done: false, t: state.tick };
          if (shot && S.from && S.from.e !== me && S.from.e.team === me.team && S.from.to === me && state.tick - S.from.t < 480) S.from.e.t.key++;
          break;
        }
        case 'save': {
          const g = PL[e.gk]; if (!g || state.half >= 5) break;
          const me = get(g);
          if (S.penBy) { me.t.ps++; S.penBy.t.pm++; S.penBy = null; } else if (S.last && S.last.e.team !== me.team) me.t.sv++;
          if (S.last && !S.last.done && S.last.e.team !== me.team) { S.last.e.t.on++; S.last.done = true; }
          break;
        }
        case 'tackle': if (e.won && PL[e.by]) { get(PL[e.by]).t.tk++; if (PL[e.victim] && PL[e.victim].team !== PL[e.by].team) get(PL[e.victim]).t.lost++; } break;
        case 'foul': if (PL[e.by]) { const m = get(PL[e.by]).t; m.fl++; if (e.penalty) m.fp++; } break;
        case 'card': if (PL[e.player]) { const m = get(PL[e.player]).t; if (e.color === 'red') m.rd = 1; else m.y++; } break;
        case 'phase': if (e.phase === 'penalty') S.pen = 1; break;
        case 'out': if (S.last && !S.last.done) { if (S.last.shot) shotOff(); else S.last.e.t.pBad++; S.last.done = true; } S.from = null; missed(null); break;
        case 'goal': {
          const p = PL[e.scorer];
          S.score[e.team]++;
          if (!p) break;
          const me = get(p);
          if (e.own) { if (!me.gk) me.t.own++; }   // a shot that goes in off the keeper is not his fault
          else {
            if (S.penBy === me) me.t.pg++; else { me.t.g++; me.t.on++; }
            if (S.from && S.from.e.team === me.team && S.from.e !== me && S.from.to === me && state.tick - S.from.t < 900 && S.penBy !== me) { S.from.e.t.a++; if (S.from.e.t.key) S.from.e.t.key--; }
          }
          S.penBy = null; S.last = null; S.from = null;
          break;
        }
        case 'shootout': if (PL[e.taker]) { const m = get(PL[e.taker]).t; if (e.result === 'goal') m.sg++; else m.sm++; if (e.result === 'saved') { const g = PL.find((q) => q.team !== e.team && q.id % 11 === 0 && !q.sentOff); if (g) get(g).t.ps += 0.5; } } break;
        default:
      }
    }
    if (b.owner >= 0 && b.owner !== S.owner && state.half < 5) touch(get(PL[b.owner]));
    S.owner = b.owner;
  }
  /** `me` has the ball: was the last kick a good pass, a lost one? */
  function touch(me) {
    const k = S.last;
    if (!k || k.done) { if (S.from && S.from.to !== me) S.from = null; return; }
    k.done = true;
    if (k.e === me) return;
    if (k.e.team === me.team) { if (!k.shot) k.e.t.pOk++; S.from = { e: k.e, to: me, t: k.t }; return; }
    if (k.shot) k.e.t.off++; else { k.e.t.pBad++; if (!me.gk) me.t.cut++; }
    S.from = null;
  }
  function shotOff() { S.last.e.t.off++; S.last.done = true; }
  function missed(me) { if (S.penBy && S.penBy !== me) { S.penBy.t.pm++; S.penBy = null; } }
  /** Rows { team, num, pos, r, min, g, a, sv, y, rd } — everybody who played. `posOf(team, num)` → 'GK'.. */
  function list(posOf = () => null, minutes = 90) {
    const out = [];
    for (const e of P.values()) {
      const min = Math.round(minutes * e.ticks / Math.max(1, S.T));
      if (min < 1 && !e.t.rd && !e.t.g) continue;
      const pos = e.gk ? 'GK' : posOf(e.team, e.num) || 'MF';
      out.push({ team: e.team, num: e.num, pos, r: rate(e.t, { pos, gf: S.score[e.team], ga: S.score[1 - e.team], min }), min, g: e.t.g + e.t.pg, a: e.t.a, sv: e.t.sv + Math.floor(e.t.ps), y: e.t.y, rd: e.t.rd });
    }
    return sortRows(out);
  }
  return { update, list, tallies: P };
}
const LINE = { GK: 0, DF: 1, MF: 2, FW: 3 };
const sortRows = (rows) => rows.sort((a, b) => a.team - b.team || LINE[a.pos] - LINE[b.pos] || a.num - b.num);

/**
 * A match of the quick engine: sides = [{ xi: [{ id, num, pos, ovr }], ovr }, …], res = { s, g }. The same
 * weights; the play itself (passes, balls won, saves) comes from the seed and the player's level.
 */
export function simRatings(key, sides, res) {
  const h = { rngState: seedFrom(`${key}:rat`) }, out = [], T = new Map();
  sides.forEach((sd, team) => sd.xi.forEach((p) => T.set(p.id, { p, team, t: newTally() })));
  for (const g of res.g || []) {
    const e = g[1] && T.get(g[1]);
    if (!e || g[3]) continue;
    e.t.g++; e.t.on++;
    if (rand(h) < 0.72) {
      const mates = sides[g[0]].xi.filter((p) => p.id !== g[1] && p.pos !== 'GK'), w = mates.map((p) => (p.pos === 'DF' ? 1 : p.pos === 'MF' ? 3 : 2));
      let x = rand(h) * w.reduce((a, b) => a + b, 0), i = 0;
      while (i < mates.length - 1 && (x -= w[i]) >= 0) i++;
      if (mates[i]) T.get(mates[i].id).t.a++;
    }
  }
  for (const { p, team, t } of T.values()) {
    const opp = sides[1 - team].ovr, gf = res.s[team], ga = res.s[1 - team];
    if (p.pos === 'GK') t.sv = Math.max(0, Math.round(1.2 + 2.6 * rand(h) + 0.5 * (p.ovr - 6)));
    if (rand(h) < (p.pos === 'DF' ? 0.16 : 0.1)) t.y = 1;
    // two draws = a bell; level against the rival's gives the centre
    const x = clamp(0.16 * (p.ovr - opp), -0.6, 0.6) + 1.7 * (rand(h) + rand(h) - 1) * 0.5;
    out.push({ team, id: p.id, num: p.num, pos: p.pos, r: rate(t, { pos: p.pos, gf, ga, min: 90, x: x + 0.25 }), min: 90, g: t.g, a: t.a, sv: t.sv, y: t.y, rd: 0 });
  }
  return sortRows(out);
}
/** The man of the match: the best rating, then goals, assists, the winner's side. */
export function manOf(rows) {
  return (rows || []).reduce((b, x) => (!b || x.r > b.r || (x.r === b.r && (x.g > b.g || (x.g === b.g && x.a > b.a))) ? x : b), null);
}
/** Colour class of a rating: 2 great, 1 good, 0 normal, -1 poor. */
export const rateClass = (r) => (r >= 8 ? 2 : r >= 7 ? 1 : r >= 5.5 ? 0 : -1);
