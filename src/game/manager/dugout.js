// manager/dugout.js — U76 (D-U76-1..3): the user's fixture directed from the bench, minute by minute, and the team
// talks. Pure and deterministic: a stream of the fixture's id, moved only by the minutes played and the orders given.
// With no orders the goals follow the same law as the quick engine (quicksim.expected), spread over 90 minutes.
//
//   startDugout(c, world, { lineup, plan })  → L | null           (season.dugoutSides gives both teams)
//   playMinute(L) → events of that minute    [{ min, side, k, s, id?, goal? }]   k: kick chance goal save wide post
//                                             yellow injury sub ht ft talk
//   setStyle(L, 'ATT'|'BAL'|'DEF') / setPress(L, 0..2) / subOf(L, outNum, inNum) → { ok, why }
//   talkOptions(c, world, L | null) → the three things to say now; sayTalk(c, world, k, L | null) → { e, s }
//                                             L null = before the match (c.tt; season.userTeam reads it)
//   JOIN.at: from this minute the match can be finished on the pitch: joinStart(L) → setup.start (state.createMatch),
//                                             joinResult(L, res) → the whole match for season.recordUserResult
//   dugResult(L)     → the same shape when it is finished from the bench
//   liveRows(L)      → match ratings so far (ratings.rate)

import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp, exp } from '../../engine/math/dmath.js';
import { asciiName } from '../cup.js';
import { rate, newTally } from '../ratings.js';
import { expected, QS, strengthOf, tacticFor, withPlan } from './quicksim.js';
import { playerOvr } from './squad.js';
import { dugoutSides, nextUserFixture as clubFixture } from './season.js';
import { natFixture, natSides } from './nations.js';   // U77
import { moraleOf, moraleBump } from './staff.js';

export const DUG = Object.freeze({
  goalP: 0.18,                      // a chance goes in; chances per minute = expected goals / 90 / goalP
  save: 0.45, wide: 0.4,            // of the chances missed; the rest hits the post
  yellow: 0.8, injury: 0.15,        // per side and match
  tire: 0.0042, tired: 1.0,         // stamina a minute at endurance 5; weight of the difference in tired legs
  risk: 0.06,                       // a forward for a defender: goals at both ends
  press: [{ f: 0.95, a: 0.94, t: 0.85 }, { f: 1, a: 1, t: 1 }, { f: 1.08, a: 1.02, t: 1.3 }],
  talk: { f: 0.07, a: 0.05, mor: 2, pre: 1.5, men: 4 },
  cpuSubs: [58, 69, 79],
});
export const JOIN = Object.freeze({ at: 75 });
export const PRESS_NAMES = Object.freeze(['LOW', 'NORMAL', 'HIGH']);
/** U77: the national team's match goes first in the summer (there is no club match then). */
const nextUserFixture = (c) => clubFixture(c) || natFixture(c);
const sidesOf = (c, world, f, lu) => (f.nat ? natSides : dugoutSides)(c, world, f, lu);
const nameOf = (p) => asciiName(p.shortAscii || p.short || p.name);

export function startDugout(c, world, { lineup = null, plan = null } = {}) {
  const f = nextUserFixture(c), S = f && sidesOf(c, world, f, lineup);
  if (!S) return null;
  const U = f.userSide, seed = `${c.seed}:${c.year}:${f.id}:dug`;
  const side = (o, t) => {
    const by = new Map(o.team.players.map((p) => [p.num, p]));
    const men = new Map(o.xi.map((n) => [n, { sta: 1 - 0.3 * (by.get(n).cupFat || 0), from: 0, min: 0 }]));
    return { team: o.team, by, xi: o.xi.slice(), men, off: [], n: 0, t };
  };
  const L = {
    id: f.id, f, U, h: { rngState: seedFrom(seed) }, seed, min: 0, half: 1, done: false, s: [0, 0], g: [], ev: [],
    sides: [side(S.sides[0], 0), side(S.sides[1], 1)], norm: S.norm, up: S.up, maxSubs: S.maxSubs,
    style: c.user.tactic, press: 1, plan, talk: 0, said: false, need: null, shots: [0, 0], on: [0, 0], ball: [0, 0], tal: new Map(), inj: [], t0: null,
  };
  for (const s of L.sides) { s.n0 = count(s); s.str = strOf(L, s); }
  L.ev.push({ min: 0, side: -1, k: 'kick', s: 'KICK-OFF' });
  return L;
}
const count = (s) => { const n = { DF: 0, FW: 0 }; for (const x of s.xi) { const p = s.by.get(x).pos; if (p in n) n[p]++; } return n; };
function strOf(L, s) {
  const set = new Set(s.xi);
  const players = [...s.xi.map((n) => ({ ...s.by.get(n), starter: true })), ...s.team.players.filter((p) => !set.has(p.num)).map((p) => ({ ...p, starter: false }))];
  const str = strengthOf({ ...s.team, players });
  return s.t === L.U && L.up ? { ...str, A: str.A + L.up, D: str.D + L.up } : str;
}
const tal = (L, side, num) => { const k = side * 100 + num; let t = L.tal.get(k); if (!t) L.tal.set(k, (t = newTally())); return t; };
const legs = (s) => { let t = 0, n = 0; for (const x of s.xi) if (s.by.get(x).pos !== 'GK') { t += 1 - s.men.get(x).sta; n++; } return t / Math.max(1, n); };

/** Expected goals of a whole match at this moment's strengths, orders and legs → [home, away]. */
export function ratesNow(L) {
  const U = L.U, me = L.sides[U], it = L.sides[1 - U], d = L.s[1 - U] - L.s[U];
  const mine = withPlan(L.style, L.plan);
  // the CPU: its usual approach, then the score
  let his = tacticFor(it.str, me.str, U === 1);
  if (L.min >= 65 && d < 0) his = 'ATT'; else if (L.min >= 78 && d === 1) his = 'DEF';
  const r = U ? expected(it.str, me.str, L.norm, his, mine) : expected(me.str, it.str, L.norm, mine, his);
  const P = DUG.press[L.press], tired = legs(me) - legs(it), T = DUG.talk;
  const bend = (s) => { const n = count(s); return DUG.risk * ((n.FW - s.n0.FW) - (n.DF - s.n0.DF)); };
  const a = bend(me), b = bend(it);
  let own = r[U] * P.f * (1 + a) * (1 + b) * exp(-DUG.tired * tired), con = r[1 - U] * P.a * (1 + a) * (1 + b) * exp(DUG.tired * tired);
  if (L.talk) { own *= 1 + T.f * L.talk; con *= 1 - T.a * L.talk; }
  const out = [0, 0]; out[U] = clamp(own, QS.min, 6); out[1 - U] = clamp(con, QS.min, 6);
  return out;
}

const pickBy = (L, list, w) => { let t = 0; for (const x of list) t += w(x); let v = rand(L.h) * t; for (const x of list) { v -= w(x); if (v < 0) return x; } return list[list.length - 1]; };
const HOW = Object.freeze(['SHOOTS FROM THE EDGE OF THE BOX', 'IS THROUGH ON GOAL', 'HEADS IT', 'TURNS AND SHOOTS', 'HITS IT FIRST TIME', 'CUTS IN AND SHOOTS']);
const END = Object.freeze({ goal: ['GOAL!', 'IT IS IN!', 'WHAT A FINISH!'], save: ['SAVED', 'THE KEEPER TURNS IT AWAY', 'HELD BY THE KEEPER'], wide: ['WIDE', 'OVER THE BAR', 'JUST PAST THE POST'], post: ['OFF THE POST!', 'IT HITS THE BAR!'] });

function push(L, e) { L.ev.push(e); return e; }
function chance(L, side) {
  const s = L.sides[side], o = L.sides[1 - side], h = L.h;
  const p = s.str.xi.length ? pickBy(L, s.str.xi, (x) => Math.max(0.01, x.w)) : null, man = s.by.get(p.num);
  const x = rand(h), v = rand(h), r = x < DUG.goalP ? 'goal' : v < DUG.save ? 'save' : v < DUG.save + DUG.wide ? 'wide' : 'post';
  const how = HOW[Math.floor(rand(h) * HOW.length)], end = END[r][Math.floor(rand(h) * END[r].length)];
  L.shots[side]++;
  const t = tal(L, side, man.num), gk = o.xi.find((n) => o.by.get(n).pos === 'GK');
  let by = null;
  if (r === 'goal') {
    L.s[side]++; L.on[side]++; t.g++; t.on++;
    const mates = s.xi.map((n) => s.by.get(n)).filter((q) => q.num !== man.num && q.pos !== 'GK');
    if (rand(h) < 0.7 && mates.length) { by = pickBy(L, mates, (q) => (q.pos === 'DF' ? 1 : q.pos === 'MF' ? 3 : 2)); tal(L, side, by.num).a++; }
    L.g.push([side, man.id, L.min, man.num]);
  } else if (r === 'save') { L.on[side]++; t.on++; if (gk != null) tal(L, 1 - side, gk).sv++; } else t.off++;
  return push(L, { min: L.min, side, k: r, id: man.id, num: man.num, lane: rand(h) * 2 - 1, s: `${nameOf(man)} ${how}. ${end}${by ? ` (${nameOf(by)})` : ''}`, ...(r === 'goal' ? { goal: L.s.slice() } : {}) });
}

/** One minute more. Stops asking for nothing: an injury of the user's side leaves L.need = the shirt number to replace. */
export function playMinute(L) {
  if (L.done) return [];
  const a = L.ev.length, h = L.h;
  if (L.half === 1 && L.min === 45) { L.half = 2; }
  L.min++;
  const r = ratesNow(L);
  for (let t = 0; t < 2; t++) {
    const s = L.sides[t], press = t === L.U ? DUG.press[L.press].t : 1;
    for (const n of s.xi) { const m = s.men.get(n), p = s.by.get(n); m.min++; m.sta = Math.max(0.05, m.sta - DUG.tire * press * (p.pos === 'GK' ? 0.4 : 1.35 - 0.07 * (typeof p.endurance === 'number' ? p.endurance : 5))); }
  }
  // who has the ball this minute (the pitch of the screen and the possession figure)
  const has = rand(h) < r[0] / (r[0] + r[1]) * 0.5 + 0.25 ? 0 : 1;
  L.ball[has]++; L.has = has;
  const first = rand(h) < 0.5 ? 0 : 1;
  for (const t of [first, 1 - first]) if (rand(h) < r[t] / 90 / DUG.goalP) chance(L, t);
  for (let t = 0; t < 2; t++) {
    const s = L.sides[t];
    if (rand(h) < DUG.yellow / 90) { const men = s.xi.filter((n) => s.by.get(n).pos !== 'GK' && !tal(L, t, n).y); if (men.length) { const n = men[Math.floor(rand(h) * men.length)]; tal(L, t, n).y = 1; push(L, { min: L.min, side: t, k: 'yellow', num: n, s: `YELLOW CARD: ${nameOf(s.by.get(n))}` }); } }
    if (rand(h) < DUG.injury / 90) {
      const men = s.xi.filter((n) => s.by.get(n).pos !== 'GK'), n = men[Math.floor(rand(h) * men.length)];
      push(L, { min: L.min, side: t, k: 'injury', num: n, s: `${nameOf(s.by.get(n))} IS INJURED` });
      if (t === L.U) { L.inj.push(n); s.men.get(n).sta = Math.min(s.men.get(n).sta, 0.2); if (benchOf(L).length && subsLeft(L) > 0) L.need = n; } else cpuChange(L, n);
    }
  }
  if (DUG.cpuSubs.includes(L.min)) cpuChange(L, null);
  if (L.min === 45) { push(L, { min: 45, side: -1, k: 'ht', s: `HALF-TIME: ${L.s[0]}-${L.s[1]}` }); L.said = false; }
  if (L.min >= 90) { L.done = true; push(L, { min: 90, side: -1, k: 'ft', s: `FULL TIME: ${L.s[0]}-${L.s[1]}` }); }
  return L.ev.slice(a);
}

// ---------------------------------------------------------------- orders
const STYLE_WORD = { ATT: 'WE GO FORWARD', BAL: 'BACK TO THE USUAL SHAPE', DEF: 'WE DROP BACK' };
export function setStyle(L, t) { if (L.done || !QS.tac[t] || t === L.style) return; L.style = t; push(L, { min: L.min, side: L.U, k: 'order', s: STYLE_WORD[t] }); }
export function setPress(L, v) { if (L.done || v === L.press || !DUG.press[v]) return; L.press = v; push(L, { min: L.min, side: L.U, k: 'order', s: `PRESSING: ${PRESS_NAMES[v]}` }); }
export const subsLeft = (L, t = L.U) => Math.max(0, L.maxSubs - L.sides[t].n);
/** The user's bench: fit men who have not played, by line. */
export function benchOf(L, t = L.U) {
  const s = L.sides[t], o = { GK: 0, DF: 1, MF: 2, FW: 3 };
  return s.team.players.filter((p) => !s.xi.includes(p.num) && !s.off.includes(p.num) && !(p.cupInj > 0)).sort((a, b) => o[a.pos] - o[b.pos] || a.num - b.num);
}
function change(L, t, out, inn) {
  const s = L.sides[t], p = s.by.get(inn);
  s.xi[s.xi.indexOf(out)] = inn; s.off.push(out); s.n++;
  s.men.set(inn, { sta: 1 - 0.3 * (p.cupFat || 0), from: L.min, min: 0 });
  s.str = strOf(L, s);
  push(L, { min: L.min, side: t, k: 'sub', num: inn, s: `${nameOf(p)} ON FOR ${nameOf(s.by.get(out))}` });
}
export function subOf(L, out, inn) {
  const s = L.sides[L.U];
  if (L.done) return { ok: false, why: 'THE MATCH IS OVER' };
  if (subsLeft(L) <= 0) return { ok: false, why: 'NO CHANGES LEFT' };
  if (!s.xi.includes(out) || !benchOf(L).some((p) => p.num === inn)) return { ok: false, why: 'PICK A MAN ON THE PITCH AND ONE ON THE BENCH' };
  if ((s.by.get(out).pos === 'GK') !== (s.by.get(inn).pos === 'GK')) return { ok: false, why: 'A KEEPER FOR A KEEPER' };
  change(L, L.U, out, inn);
  if (L.need === out) L.need = null;
  return { ok: true };
}
function cpuChange(L, hurt) {
  const t = 1 - L.U, s = L.sides[t], bench = benchOf(L, t).filter((p) => p.pos !== 'GK');
  if (subsLeft(L, t) <= 0 || !bench.length) return;
  const out = hurt ?? s.xi.filter((n) => s.by.get(n).pos !== 'GK').reduce((a, b) => (s.men.get(b).sta < s.men.get(a).sta ? b : a));
  const chase = hurt == null && L.min >= 69 && L.s[t] < L.s[L.U], pos = chase ? 'FW' : s.by.get(out).pos;
  const v = (p) => (p.pos === pos ? 100 : p.pos === 'MF' ? 50 : 0) + playerOvr(p);
  change(L, t, out, bench.reduce((a, b) => (v(b) > v(a) ? b : a)).num);
}

// ---------------------------------------------------------------- team talks
const PRE = Object.freeze([['calm', 'CALM', 'PLAY YOUR GAME. SAFE'], ['demand', 'DEMAND', 'GOOD FOR FAVOURITES'], ['believe', 'BELIEVE', 'GOOD FOR UNDERDOGS']]);
const HALF = Object.freeze([['focus', 'STAY FOCUSED', 'NO MISTAKES NOW. SAFE'], ['shout', 'SHOUT', 'NOT GOOD ENOUGH! RISKY'], ['praise', 'PRAISE', 'WELL DONE, KEEP IT UP']]);
export const TALKS = Object.freeze({ PRE, HALF });
export function talkOptions(L = null) { return (L ? HALF : PRE).map(([k, label, help]) => ({ k, label, help })); }
/** How well it fits, about -0.6..0.6. */
function fits(k, d, diff, mor) {
  const m = (mor - 60) / 100;
  switch (k) {
    case 'calm': return 0.3 - 0.25 * Math.abs(d) + 0.3 * m;
    case 'demand': return clamp(0.7 * d, -0.6, 0.5) + m;
    case 'believe': return clamp(-0.7 * d, -0.4, 0.5) + 0.5 * m;
    case 'focus': return diff > 0 ? 0.35 : diff === 0 ? 0.15 : -0.05;
    case 'shout': return diff < 0 || (diff === 0 && d > 0.3) ? (mor >= 45 ? 0.4 : -0.35) : -0.5;
    case 'praise': return diff >= 2 ? -0.1 : diff > 0 ? 0.25 : d < 0 ? 0.35 : -0.3;
    default: return 0;
  }
}
const REACT = Object.freeze({ 1: 'THEY GO OUT WITH FIRE IN THEIR EYES', 0: 'THEY NOD. NOTHING CHANGES', '-1': 'HEADS DOWN: IT DID NOT HELP' });
/** May the user talk now? before the match once a fixture, at half-time once. */
export const canTalk = (c, L = null) => (L ? L.min === 45 && L.half === 1 && !L.said && !L.done : c.tt?.id !== nextUserFixture(c)?.id);
export function sayTalk(c, world, k, L = null) {
  if (!canTalk(c, L)) return null;
  const f = L ? L.f : nextUserFixture(c), S = L ? null : sidesOf(c, world, f, null);
  if (!f || (!L && !S)) return null;
  const U = f.userSide, me = L ? L.sides[U].str : S.sides[U].str, it = L ? L.sides[1 - U].str : S.sides[1 - U].str;
  const ids = L ? L.sides[U].xi.map((n) => L.sides[U].by.get(n).id) : S.sides[U].xi.map((n) => S.sides[U].team.players.find((p) => p.num === n).id);
  const mor = ids.reduce((t, id) => t + moraleOf(c, id), 0) / Math.max(1, ids.length);
  const fit = fits(k, me.ovr - it.ovr + (U ? -0.15 : 0.15), L ? L.s[U] - L.s[1 - U] : 0, mor);
  const h = { rngState: seedFrom(`${c.seed}:${c.year}:${f.id}:talk:${L ? 2 : 1}:${k}`) }, safe = k === 'calm' || k === 'focus' ? 0.5 : 1;
  const up = clamp(0.35 + 0.6 * fit, 0.08, 0.75), dn = safe * clamp(0.22 - 0.5 * fit, 0.05, 0.6), v = rand(h), e = v < up ? 1 : v > 1 - dn ? -1 : 0;
  const T = DUG.talk;
  if (e && !f.nat) for (const id of ids) moraleBump(c, id, e * (L ? T.mor : T.pre));
  if (L) { L.talk = e; L.said = true; push(L, { min: 45, side: U, k: 'talk', s: REACT[e] }); } else {
    // before the match a few men feel it: form up or down for this match only (season.userTeam)
    const men = []; for (const pool = ids.slice(); e && men.length < T.men && pool.length;) men.push(pool.splice(Math.floor(rand(h) * pool.length), 1)[0]);
    c.tt = { id: f.id, e, k, men };
  }
  return { e, s: REACT[e] };
}

// ---------------------------------------------------------------- the end
/** Ratings of everybody who played so far: { team, id, num, pos, r, min, g, a, sv, y, rd }. */
export function liveRows(L) {
  const out = [];
  for (const s of L.sides) for (const [num, m] of s.men) {
    const p = s.by.get(num), t = tal(L, s.t, num), h = { rngState: seedFrom(`${L.seed}:r:${s.t}:${num}`) }, opp = L.sides[1 - s.t].str.ovr;
    const x = (0.25 + clamp(0.16 * (playerOvr(p) - opp), -0.6, 0.6) + 0.85 * (rand(h) + rand(h) - 1)) * clamp(m.min / 60, 0, 1);
    out.push({ team: s.t, id: p.id, num, pos: p.pos, r: rate(t, { pos: p.pos, gf: L.s[s.t], ga: L.s[1 - s.t], min: m.min, x }), min: m.min, g: t.g, a: t.a, sv: t.sv, y: t.y, rd: 0 });
  }
  const o = { GK: 0, DF: 1, MF: 2, FW: 3 };
  return out.sort((a, b) => a.team - b.team || o[a.pos] - o[b.pos] || a.num - b.num);
}
export function dugResult(L) {
  const s = L.sides[L.U];
  return {
    score: L.s.slice(), pens: null, scorers: L.g.map(([team, , minute, num]) => ({ team, num, minute })),
    played: [...s.men].map(([num, m]) => ({ num, frac: Math.min(1, Math.max(0.01, m.min / 90)), sta: m.sta, live: true, ...(L.inj.includes(num) ? { inj: true } : {}) })),
    ratings: liveRows(L).filter((r) => r.min > 0),
  };
}
/** The match as it stands, for state.createMatch: setup.start. */
export function joinStart(L) {
  return {
    minute: L.min, score: L.s.slice(), subs: L.sides.map((s) => s.n), off: L.sides.map((s) => s.off.slice()),
    sta: L.sides.map((s) => Object.fromEntries(s.xi.map((n) => [n, Math.round(1000 * s.men.get(n).sta) / 1000]))),
    scorers: L.g.map(([team, id, min, num]) => ({ team, name: nameOf(L.sides[team].by.get(num)), min })),
  };
}
/** What happened on the pitch (scenes/game.js cupFinish) after what happened from the bench. */
export function joinResult(L, res) {
  const before = dugResult(L), left = 90 - L.min, by = new Map(before.played.map((q) => [q.num, q]));
  for (const q of res.played || []) {
    const b = by.get(q.num), add = (q.frac * left) / 90;
    if (b) { b.frac = Math.min(1, b.frac + add); b.sta = q.sta; if (q.inj) b.inj = true; if (q.red) b.red = true; } else by.set(q.num, { ...q, frac: add });
  }
  const rows = new Map(before.ratings.map((r) => [r.team * 100 + r.num, { ...r }]));
  for (const r of res.ratings || []) {
    const k = r.team * 100 + r.num, b = rows.get(k), m = Math.round((r.min * left) / 90);
    if (!b) { rows.set(k, { ...r, min: m }); continue; }
    b.r = Math.round(10 * (b.r * b.min + r.r * m) / Math.max(1, b.min + m)) / 10;
    b.min += m; b.g += r.g; b.a += r.a; b.sv += r.sv; b.y = Math.min(1, b.y + r.y); b.rd = r.rd;
  }
  return { ...res, scorers: [...before.scorers, ...(res.scorers || [])], played: [...by.values()], ratings: [...rows.values()] };
}
