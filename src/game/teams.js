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
import { autoTactic } from './tactics.js';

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
 *   is given; needs o.T with attachTactics), difficulty (autoTactic; default T.options) }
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
  const autoWhy = [null, null];
  // U5 (docs/design/tactics.md §6.1): CPU sides get their automatic tactic (pure: both peers agree)
  if (o.auto && o.T?.tacRt) {
    const teams = [a, b];
    for (let t = 0; t < 2; t++) {
      if (!o.auto[t] || tactics[t]) continue;
      const r = autoTactic(o.T, teams[t], teams[1 - t], {
        difficulty: o.difficulty, seed: (o.seed ?? 1) + t, teamsJson, oppTac: tactics[1 - t], oppFormation: formations[1 - t] });
      tactics[t] = r.rec; duties[t] = r.duty; formations[t] = r.formation; lineups[t] = r.lineup; autoWhy[t] = r.why;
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
  };
}
