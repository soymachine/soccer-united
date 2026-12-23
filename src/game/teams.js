// teams.js — team data (data/teams.json) and formations (data/formations.json)
// for the sim and the menus (SYNTHESIS §3.4, §4.2).
//
// The sim reads formations through the tuning object: attachFormations(T, json)
// stores the table in T.formations (the sim falls back to a built-in 4-4-2).
// Formation slot frame (formations.json _doc): a team defending the BOTTOM
// goal; x across (0..68, +x = the team's right), d = metres from its own goal
// line. toWorld() maps a slot to world metres for either end.
//
// Kit clash: if the two home shirts are closer than OKLab ΔE 0.12 the away
// team wears its away kit (SYNTHESIS §2.6/§4.2). Presentation-side helpers;
// nothing here runs per tick except homeOf/toWorld (allocation-free).

import { deltaE, hexToRgb } from '../engine/math/oklab.js';
import { CX, CY, LENGTH, WIDTH, PITCH_SCALE, CENTRE_CIRCLE_R, defendedEnd } from './pitch.js';
import { TEAM_SIZE, ROLES, slotOf } from './state.js';
import { autoTactic, defaultLineup } from './tactics.js';
import { traitOf, boostedAttr } from './traits.js';   // U83

/** Built-in fallback (same numbers as data/formations.json "4-4-2"). */
export const DEFAULT_FORMATIONS = Object.freeze({
  '4-4-2': { slots: [
    { tag: 'GK', role: 'GK', x: 34, d: 2 },
    { tag: 'RB', role: 'DF', x: 56, d: 20 }, { tag: 'CB', role: 'DF', x: 41, d: 15 },
    { tag: 'CB', role: 'DF', x: 27, d: 15 }, { tag: 'LB', role: 'DF', x: 12, d: 20 },
    { tag: 'RM', role: 'MF', x: 58, d: 38 }, { tag: 'CM', role: 'MF', x: 41, d: 33 },
    { tag: 'CM', role: 'MF', x: 27, d: 33 }, { tag: 'LM', role: 'MF', x: 10, d: 38 },
    { tag: 'ST', role: 'FW', x: 40, d: 50 }, { tag: 'ST', role: 'FW', x: 28, d: 50 },
  ] },
});
export const KIT_CLASH_DE = 0.12;

/**
 * Slot frame (U1, D-U1-3): formations.json stays in the LEGACY 68 × 110 m frame
 * (x 0..68, d 0..110); slots are scaled by pitch.PITCH_SCALE (4/3 by default) into
 * the active pitch, so the shape uses the bigger pitch proportionally.
 */
export const SLOT_WIDTH = 68, SLOT_LENGTH = 110;

/** Validate and store a parsed data/formations.json in T (T.formations). Returns T. */
export function attachFormations(T, json) {
  const f = json?.formations ?? json;
  for (const [name, F] of Object.entries(f)) {
    if (!Array.isArray(F.slots) || F.slots.length !== TEAM_SIZE) throw new Error(`formations: ${name} needs ${TEAM_SIZE} slots`);
    if (F.slots[0].role !== 'GK') throw new Error(`formations: ${name} slot 0 must be the GK`);
    for (const s of F.slots) {
      if (!ROLES.includes(s.role)) throw new Error(`formations: ${name} bad role ${s.role}`);
      if (!(s.x >= 0 && s.x <= SLOT_WIDTH && s.d >= 0 && s.d <= SLOT_LENGTH / 2)) throw new Error(`formations: ${name} slot ${s.tag} outside the own half`);
    }
  }
  T.formations = f;
  return T;
}

/** Load data/formations.json with a reader (fetch-based in the browser, fs in Node). */
export async function loadFormations(readJson, path = 'data/formations.json') { return readJson(path); }

/** Formation table entry by name (falls back to the default 4-4-2). */
export function formationOf(T, name) {
  const F = T?.formations ?? DEFAULT_FORMATIONS;
  return F[name] ?? F['4-4-2'] ?? DEFAULT_FORMATIONS['4-4-2'];
}

/**
 * Slot (x, d) in the legacy slot frame → world metres for a team in a half
 * (scaled by PITCH_SCALE). Writes out[0..1] (array or typed array at offset o).
 * Allocation-free.
 */
export function toWorld(team, half, x, d, out, o = 0) {
  const k = PITCH_SCALE;
  if (defendedEnd(team, half) === 1) { out[o] = x * k; out[o + 1] = LENGTH - d * k; }
  else { out[o] = WIDTH - x * k; out[o + 1] = d * k; }
  return out;
}

/**
 * Home position (world metres, ball on the centre spot) of player index i.
 * U3 (D-U3-game-4): a 10-man team uses state.slotOf (the vacant slot is filled
 * from the front), and a lone remaining forward plays through the middle.
 */
export function homeOf(T, state, i, out, o = 0) {
  const p = state.players[i];
  const slots = formationOf(T, state.form?.[p.team]).slots, k = slotOf(state, i), slot = slots[k];
  let x = slot.x;
  if (k !== i % TEAM_SIZE || shortHanded(state, p.team)) {
    if (slot.role === 'FW' && activeInRole(state, slots, p.team, 'FW') === 1) x = SLOT_W / 2;
  }
  return toWorld(p.team, state.half, x, slot.d, out, o);
}
const SLOT_W = 68;
function shortHanded(state, t) {
  for (let j = t * TEAM_SIZE + 1; j < t * TEAM_SIZE + TEAM_SIZE; j++) if (state.players[j].sentOff) return true;
  return false;
}
function activeInRole(state, slots, t, role) {
  let n = 0;
  for (let j = t * TEAM_SIZE + 1; j < t * TEAM_SIZE + TEAM_SIZE; j++) if (!state.players[j].sentOff && slots[slotOf(state, j)].role === role) n++;
  return n;
}

/**
 * After a send-off (U3): every active outfield player of team t takes the role of
 * his (remapped) formation slot, so the shape and the role logic (DF line, FW runs)
 * see a 10-man formation. Deterministic; call from rules.js at the card.
 */
export function applySendOffShape(T, state, t) {
  const slots = formationOf(T, state.form?.[t]).slots;
  for (let j = t * TEAM_SIZE + 1; j < t * TEAM_SIZE + TEAM_SIZE; j++) {
    const q = state.players[j];
    if (!q.sentOff) q.role = slots[slotOf(state, j)].role;
  }
}

/**
 * Kick-off layout for a formation: [[x, d] × 11] in WORLD metres (x across,
 * d from the own goal line, bottom-goal frame; slots scaled by PITCH_SCALE),
 * clamped to the own half (d ≤ CY − 1) and with everyone outside the centre
 * circle (+0.5 m); state.placeForKickoff then puts the kicking team's taker on the ball.
 */
export function kickoffSlots(T, name) {
  const R = CENTRE_CIRCLE_R + 0.5, half = CY, k = PITCH_SCALE;
  return formationOf(T, name).slots.map((s) => {
    let x = s.x * k, d = Math.min(s.d * k, half - 1);
    const dx = x - CX, dd = d - half, l = Math.sqrt(dx * dx + dd * dd);
    if (l < R) {
      if (l < 1e-6) { d = half - R; }
      else { x = CX + (dx / l) * R; d = half + (dd / l) * R; }
    }
    return [x, d];
  });
}

/** Both teams' kick-off layouts for a state (by state.form). */
export function kickoffLayouts(T, state) {
  return [kickoffSlots(T, state.form?.[0]), kickoffSlots(T, state.form?.[1])];
}

/** Find a team in teams.json by code (case-insensitive) or index. */
export function findTeam(teamsJson, codeOrIndex) {
  const list = teamsJson?.teams ?? [];
  if (typeof codeOrIndex === 'number') return list[codeOrIndex] ?? null;
  const c = String(codeOrIndex || '').toUpperCase();
  return list.find((t) => t.code === c) ?? null;
}

/** Kit choice: home vs away, switching the away side's kit on a shirt clash. */
export function pickKits(teamA, teamB) {
  const shirt = (t, k) => hexToRgb((t?.kits?.[k]?.q12?.shirt) ?? t?.kits?.[k]?.shirt ?? '#F0F0F0');
  const clash = deltaE(shirt(teamA, 'home'), shirt(teamB, 'home'));
  return { kits: ['home', clash < KIT_CLASH_DE && teamB?.kits?.away ? 'away' : 'home'], deltaE: clash };
}

/**
 * Setup object for state.createMatch from teams.json codes.
 * @param {object} teamsJson parsed data/teams.json
 * @param {object} o { home, away, seed, halfLength_s, humans, kickoffTeam, formations,
 *   U5: tactics [TacRec|null ×2], duties [number[11]|null ×2], lineups [number[11]|null ×2],
 *   offside (default true), auto [bool, bool] (CPU teams: tactics.autoTactic when no tactic
 *   is given; needs o.T with attachTactics), difficulty (autoTactic; default T.options),
 *   U6: insts [number[11]|null ×2] (per-slot instructions), ball { speed, gravity, drag, friction, bounce, curl },
 *   U21: rules { maxSubs?, backPass? } (per-match rules; omitted = today's: gameplay.match.maxSubs, no back-pass rule) }
 * setup.autoWhy[t] reports the automatic choice (null for given tactics).
 */
export function matchSetup(teamsJson, o = {}) {
  const a = findTeam(teamsJson, o.home ?? 0) ?? findTeam(teamsJson, 0);
  let b = findTeam(teamsJson, o.away ?? 1) ?? findTeam(teamsJson, 1);
  if (a && b && a === b) b = findTeam(teamsJson, (teamsJson.teams.indexOf(a) + 1) % teamsJson.teams.length);
  const k = pickKits(a, b);
  const formations = [o.formations?.[0] ?? a?.formation ?? '4-4-2', o.formations?.[1] ?? b?.formation ?? '4-4-2'];   // U5: a null entry = the team's own
  const tactics = [o.tactics?.[0] ?? null, o.tactics?.[1] ?? null];
  const duties = [o.duties?.[0] ?? null, o.duties?.[1] ?? null];
  const lineups = [o.lineups?.[0] ?? null, o.lineups?.[1] ?? null];
  const autoWhy = [null, null], zones = [o.zones?.[0] ?? null, o.zones?.[1] ?? null];   // U66 (D-U66-5): zones.js; U67: the CPU's own
  // U5 (docs/design/tactics.md §6.1): CPU sides get their automatic tactic (pure: both peers agree)
  if (o.auto && o.T?.tacRt) {
    const teams = [a, b];
    for (let t = 0; t < 2; t++) {
      if (!o.auto[t] || tactics[t]) continue;
      const r = autoTactic(o.T, teams[t], teams[1 - t], {
        difficulty: o.difficulty, seed: (o.seed ?? 1) + t, teamsJson, oppTac: tactics[1 - t], oppFormation: formations[1 - t] });
      tactics[t] = r.rec; duties[t] = r.duty; formations[t] = r.formation; lineups[t] = r.lineup; if (!zones[t] && o.cpuPlan !== false) zones[t] = r.zones; autoWhy[t] = r.why;
    }
  }
  return {
    seed: o.seed ?? 1,
    teams: [a, b],
    kits: k.kits,
    formations,
    halfLength_s: o.halfLength_s,
    humans: o.humans ?? [{ team: 0 }, null],
    kickoffTeam: o.kickoffTeam ?? 0,
    pitchScale: o.pitchScale,          // U2: undefined → the active pitch (createMatch)
    tactics, duties, lineups, autoWhy,
    offside: o.offside ?? true,
    insts: [o.insts?.[0] ?? null, o.insts?.[1] ?? null],     // U6 (D-U6-game-0): per-slot instruction bytes
    zones,
    ball: o.ball ?? null,                                    // U6 (D-U6-game-5): ball physics multipliers
    ...(o.knockout ? { knockout: true } : {}),               // knockout: extra time + shootout when level (aux.ko)
    ...(o.knockout && Array.isArray(o.firstLeg) ? { firstLeg: o.firstLeg.map((x) => x | 0) } : {}),   // U65: the second leg of a tie
    ...(o.switchAssist ? { switchAssist: true } : {}),       // U9 (D-U9-3): assisted auto-switch (ctl.assist)
    ...(normRules(o.rules) ? { rules: normRules(o.rules) } : {}),   // U21: per-match rules (only when any is set)
    ...(o.sim ? { sim: true } : {}),                         // U26 (D-U26-2): SIMULATION match (aux.sim)
  };
}

/**
 * U21 (MANAGER-EVENTS.md §4.1): normalise per-match rules { maxSubs?, backPass? } → a new object with
 * only the keys that are set (maxSubs an integer 1..11, backPass true), or null when none is.
 */
export function normRules(r) {
  if (!r || typeof r !== 'object') return null;
  const o = {};
  if (typeof r.maxSubs === 'number' && r.maxSubs >= 1 && r.maxSubs <= 11) o.maxSubs = r.maxSubs | 0;
  if (r.backPass === true || r.backPass === 1) o.backPass = true;
  return o.maxSubs !== undefined || o.backPass ? o : null;
}

// ---------------------------------------------------------------------------
// U6 (D-U6-game-0 / D-U6-game-4): line-up editing and mid-match swaps / substitutions
// ---------------------------------------------------------------------------

/** Pre-match: the line-up the menus start from (11 shirt numbers by slot; createMatch's order). */
export function startingLineup(team, formation, T) { return defaultLineup(team, formation, T); }

/** Pre-match: swap the players of formation slots a and b (new array). */
export function lineupSwap(lineup, a, b) {
  const l = lineup.slice(); const x = l[a]; l[a] = l[b]; l[b] = x; return l;
}
/** Pre-match: shirt number `num` into slot k (a starter elsewhere swaps with slot k; a bench player replaces it). New array. */
export function lineupSub(lineup, k, num) {
  const l = lineup.slice(), j = l.indexOf(num);
  if (j >= 0) l[j] = l[k];
  l[k] = num;
  return l;
}
/** The squad minus the line-up: GK, DF, MF, FW, then by shirt number. */
export function benchOf(team, lineup) {
  const ord = { GK: 0, DF: 1, MF: 2, FW: 3 };
  return (team?.players ?? []).filter((p) => !lineup.includes(p.num)).sort((a, b) => (ord[a.pos] ?? 4) - (ord[b.pos] ?? 4) || a.num - b.num);
}

/**
 * Substitutions allowed per team in this match: the match rule (setup.rules.maxSubs → aux.rSubs, U21)
 * when set, else gameplay.match.maxSubs (default 5).
 */
export function maxSubsOf(T, state) {
  const r = state?.aux?.rSubs | 0;
  return r > 0 ? r : T?.gameplay?.match?.maxSubs ?? 5;
}
/** Substitutions left for team t (maxSubsOf: the match rule, else gameplay.match.maxSubs, default 5). */
export function subsLeft(T, state, t) {
  const max = maxSubsOf(T, state), n = t === 0 ? state.aux.subs0 : state.aux.subs1;
  return Math.max(0, max - (n | 0));
}
/** Shirt numbers team t has substituted off (no re-entry). */
export function subbedOff(state, t) {
  let v = (t === 0 ? state.aux.subOff0 : state.aux.subOff1) || 0;
  const out = [];
  while (v > 0) { out.push(v % 100); v = Math.floor(v / 100); }
  return out;
}
function indexOfNum(state, t, num) {
  for (let i = t * TEAM_SIZE; i < t * TEAM_SIZE + TEAM_SIZE; i++) if (state.players[i].num === num) return i;
  return -1;
}

/**
 * Can team t make `change` now? { kind: 'swap', a, b } (two on-pitch shirt numbers) or
 * { kind: 'sub', out, in } (on-pitch `out`, bench `in` from teamData.players).
 * → { ok, why } with why ∈ 'phase' (full time; a sub also while the ball is in play) | 'keeper' | 'solo' (U17 J2) | 'unknown' | 'same' | 'sentoff' | 'limit' | 'reentry' | 'onpitch' | 'kind'.
 */
export function squadCheck(T, state, t, change, teamData) {
  if (!change || (t !== 0 && t !== 1)) return { ok: false, why: 'kind' };
  if (state.phase === 'end') return { ok: false, why: 'phase' };
  const gk = t * TEAM_SIZE;                    // formation slot 0 = the keeper's index
  const isKeeper = (num) => (teamData?.players?.find((p) => p.num === num)?.pos ?? null) === 'GK';
  if (change.kind === 'swap') {
    const a = indexOfNum(state, t, change.a), b = indexOfNum(state, t, change.b);
    if (a < 0 || b < 0) return { ok: false, why: 'unknown' };
    if (a === b) return { ok: false, why: 'same' };
    if (state.players[a].sentOff || state.players[b].sentOff) return { ok: false, why: 'sentoff' };
    // U6-fix (D-U6-fix-game-3): host-side keeper rule — only a keeper moves into the keeper slot
    // (checked when the squad is known; FRONT has the same rule in its UI)
    if (teamData && (a === gk || b === gk) && !isKeeper(a === gk ? change.b : change.a)) return { ok: false, why: 'keeper' };
    return { ok: true, why: '' };
  }
  if (change.kind === 'sub') {
    const o = indexOfNum(state, t, change.out);
    if (o < 0) return { ok: false, why: 'unknown' };
    if (state.players[o].sentOff) return { ok: false, why: 'sentoff' };
    if (indexOfNum(state, t, change.in) >= 0) return { ok: false, why: 'onpitch' };
    if (!teamData?.players?.some((p) => p.num === change.in)) return { ok: false, why: 'unknown' };
    if (o === gk && !isKeeper(change.in)) return { ok: false, why: 'keeper' };
    // U17 J2 (D-U17-J2-7): single-player mode — the human's footballer plays the whole match (never subbed off)
    for (let s = 0; s < 2; s++) if (state.ctl?.[s]?.solo && state.ctrlOf[s] === o) return { ok: false, why: 'solo' };
    // U6-fix (D-U6-fix-game-3): substitutions at a dead ball only (not while the ball is in play);
    // offline the scene retries, online the host queues the change until the next stoppage
    if (state.phase === 'play') return { ok: false, why: 'phase' };
    if (subbedOff(state, t).includes(change.in)) return { ok: false, why: 'reentry' };
    if (subsLeft(T, state, t) <= 0) return { ok: false, why: 'limit' };
    return { ok: true, why: '' };
  }
  return { ok: false, why: 'kind' };
}

// every MatchState field that names a player by index (a swap exchanges two indices)
function remapIndex(state, a, b) {
  const m = (v) => (v === a ? b : v === b ? a : v);
  const bit = (mask, x, y) => {   // exchange bits x and y of mask
    const bx = (mask >>> x) & 1, by = (mask >>> y) & 1;
    if (bx === by) return mask;
    return mask ^ ((1 << x) | (1 << y));
  };
  const B = state.ball, A = state.aux;
  B.owner = m(B.owner); B.lastTouch = m(B.lastTouch); B.at.kicker = m(B.at.kicker);
  for (let s = 0; s < 2; s++) { state.ctrlOf[s] = m(state.ctrlOf[s]); state.ctl[s].atKicker = m(state.ctl[s].atKicker); }
  A.kickId = m(A.kickId); A.noOwnId = m(A.noOwnId); A.passTo = m(A.passTo); A.offBy = m(A.offBy); A.fsBy = m(A.fsBy); A.fsOn = m(A.fsOn);
  if (A.noDirect > 0) A.noDirect = m(A.noDirect - 1) + 1;
  A.slideBall = bit(A.slideBall, a, b); A.slideBody = bit(A.slideBody, a, b); A.actHit = bit(A.actHit, a, b); A.fsMask = bit(A.fsMask, a, b);
  A.injMask = bit(A.injMask | 0, a, b); if (A.advBy) A.advBy = m(A.advBy - 1) + 1; if (A.advOn) A.advOn = m(A.advOn - 1) + 1;   // U75
 
  const base = a < TEAM_SIZE ? 0 : TEAM_SIZE;
  if (A.offTeam === (base ? 1 : 0)) A.offMask = bit(A.offMask, a - base, b - base);
  if (state.restart) state.restart.takerId = m(state.restart.takerId);
  if (state.referee) state.referee.target = m(state.referee.target);
}

const IDENT = ['num', 'stamina', 'card', 'x', 'y', 'vx', 'vy', 'face', 'act', 'actT', 'actDir', 'ctrl'];

/**
 * Apply a swap / substitution to team t of a live state at a tick boundary (offline: between two
 * sim steps; online: the host, then a FULL keyframe). Deterministic, no rng. Returns the 'sub'
 * event record { t, kind: 'sub', team, type, out, in } or null when squadCheck refuses.
 *  swap: the two players exchange player indices (formation slots, roles and duties stay with the
 *        slot): each keeps his spot on the pitch, his act and his control, then runs to his new slot.
 *  sub:  the bench player takes the replaced player's index, spot and act (stamina 1, no card).
 */
export function applySquadChange(T, state, t, change, teamData) {
  const c = squadCheck(T, state, t, change, teamData);
  if (!c.ok) return null;
  if (change.kind === 'swap') {
    const a = indexOfNum(state, t, change.a), b = indexOfNum(state, t, change.b);
    const P = state.players[a], Q = state.players[b];
    for (const k of IDENT) { const x = P[k]; P[k] = Q[k]; Q[k] = x; }
    for (const k in P.attr) { const x = P.attr[k]; P.attr[k] = Q.attr[k]; Q.attr[k] = x; }
    remapIndex(state, a, b);
    return { t: state.tick, kind: 'sub', team: t, type: 'swap', out: change.a, in: change.b };
  }
  const o = indexOfNum(state, t, change.out), p = state.players[o];
  const src = teamData.players.find((q) => q.num === change.in);
  p.num = src.num; p.stamina = 1; p.spr = 1; p.card = 0; p.skill = 0; p.skCd = 0;   // U10: a substitute comes on with full sprint energy; U16/R1: no dribbling-move state
  const trait = traitOf(src); for (const k in p.attr) p.attr[k] = typeof src[k] === 'number' ? boostedAttr(src, k, trait) : 5;   // U83
  const A = state.aux, n = t === 0 ? A.subs0 : A.subs1;
  let w = 1; for (let k = 0; k < n; k++) w *= 100;
  A.injMask = (A.injMask | 0) & ~(1 << o); if (T.gameplay.live) A.lostM = (A.lostM || 0) + (T.gameplay.live.added.lost.sub ?? 0);   // U75
  const packed = (t === 0 ? A.subOff0 : A.subOff1) + change.out * w;
  if (t === 0) { A.subs0 = n + 1; A.subOff0 = packed; } else { A.subs1 = n + 1; A.subOff1 = packed; }
  return { t: state.tick, kind: 'sub', team: t, type: 'sub', out: change.out, in: change.in };
}
