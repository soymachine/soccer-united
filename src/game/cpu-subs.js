// cpu-subs.js — U75 (D-U75-4): substitutions of a CPU team. Pure and deterministic (no PRNG): the scene (offline)
// and the room host (co-op) ask at a dead ball and apply the answer with teams.applySquadChange.
//
//   cpuSub(T, state, t, team, minute) → { kind: 'sub', out, in } | null
//
// An injured player goes off at once (if anybody is left to come on). Otherwise the bench is used little by
// little: from minute 58 / 70 / 80 up to 1 / 2 / 3 changes, for the most tired outfield player below tired;
// a side that is losing late brings on a forward for a midfielder.

import { TEAM_SIZE } from './state.js';
import { subsLeft, subbedOff } from './teams.js';

export const SUBS = Object.freeze({ at: [58, 70, 80], tired: 0.62, chaseMin: 72, keepLast: 1 });

const mean = (p) => (['speed', 'shooting', 'passing', 'tackling', 'dribbling', 'positioning'].reduce((s, k) => s + (p[k] ?? 5), 0)) / 6;

/** Best bench player of a position (then any outfield one), not used yet. */
function benchFor(state, t, team, pos) {
  const on = new Set(), off = subbedOff(state, t);
  for (let i = t * TEAM_SIZE; i < (t + 1) * TEAM_SIZE; i++) on.add(state.players[i].num);
  let best = null, bv = -1;
  for (const p of team.players) {
    if (p.pos === 'GK' || on.has(p.num) || off.includes(p.num) || p.cupInj > 0) continue;
    const v = mean(p) + (p.pos === pos ? 10 : (pos === 'DF' && p.pos === 'FW') || (pos === 'FW' && p.pos === 'DF') ? -5 : 0);
    if (v > bv) { bv = v; best = p; }
  }
  return best;
}

export function cpuSub(T, state, t, team, minute) {
  if (!team?.players || state.phase === 'play' || state.phase === 'end' || state.half > 4) return null;
  const left = subsLeft(T, state, t);
  if (left <= 0) return null;
  const base = t * TEAM_SIZE, inj = state.aux.injMask | 0;
  for (let i = base + 1; i < base + TEAM_SIZE; i++) {
    if (!((inj >> i) & 1) || state.players[i].sentOff) continue;
    const p = state.players[i], b = benchFor(state, t, team, p.role);
    return b ? { kind: 'sub', out: p.num, in: b.num } : null;
  }
  const used = t === 0 ? state.aux.subs0 : state.aux.subs1;
  let want = 0;
  for (const m of SUBS.at) if (minute >= m) want++;
  if (used >= want || left <= SUBS.keepLast) return null;
  let who = -1, low = SUBS.tired;
  for (let i = base + 1; i < base + TEAM_SIZE; i++) {
    const p = state.players[i];
    if (p.sentOff || p.stamina >= low) continue;
    low = p.stamina; who = i;
  }
  if (who < 0) return null;
  const p = state.players[who], chase = state.score[t] < state.score[1 - t] && minute >= SUBS.chaseMin && p.role === 'MF';
  const b = benchFor(state, t, team, chase ? 'FW' : p.role);
  return b ? { kind: 'sub', out: p.num, in: b.num } : null;
}
