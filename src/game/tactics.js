// tactics.js — U5 tactics, player stats and automatic tactic choice
// (docs/design/tactics.md; D-U5-design-1..14, D-U5-game-*).
//
// A tactic (TacRec) is one small integer per key of TAC_KEYS (state.js; the
// same list as data/tactics.json `keys`). data/tactics.json maps every axis
// level to add / mul / set ops on RAW T.ai keys (reference pitch). The sim
// builds one AI view per team (ctx.AIt[t]) with buildAiView: copy the tactic
// sections of T.ai, apply the ops (axis order, then set → mul → add per
// path), then ai/scale.js scaledAi for the pitch. Per-slot roles (duties)
// compile into a Float64Array of effects (DUTY_FX fields) read by
// ai/shape.js, roles.js, carrier.js and team.js.
//
// Pure, no DOM. Used by the sim (buildAiView, tacSig, gameStateBand,
// applyBand), the menus (presets, suitability, profile, fit, units) and the
// match setup (autoTactic, defaultLineup). Only buildAiView / autoTactic /
// the menu helpers allocate; tacSig and the band evaluation do not.

import { ZN, validateZones, hasZones } from './zones.js';   // U66
import { cpuPlan } from './cpu-plan.js';   // U67
import { TAC_KEYS, TEAM_SIZE, DUTY_DEFAULT, DEFAULT_TAC, slotOf } from './state.js';
import { formationOf } from './teams.js';
import { scaledAi } from './ai/scale.js';

/** Sections of T.ai a tactic may touch (copied per team view). */
export const TAC_SECTIONS = Object.freeze(['formations', 'roles', 'carrier', 'utility', 'keeper', 'setPieces', 'offside']);

/** Per-slot duty effect fields (ctx.dutyFx rows, NF numbers per slot; neutral values in DUTY_NEUTRAL). */
export const DUTY_FX = Object.freeze(['inX', 'inEdge_m', 'inHalf', 'inD_m', 'outD_m', 'rest', 'runW', 'pressBonus_s', 'pressRangeMul',
  'noPress', 'noMark', 'swDrop_m', 'regBonus', 'targetBonus', 'recSprint_m', 'holdMargin_m', 'gkSweepPos_m', 'gkSweepRush_m', 'f9',
  'pressFwd_s', 'runDepthAdd_m', 'isRest',
  'markTight', 'pressMe', 'runFree',
  'chaseDelay_s']);   // U6-fix (D-U6-fix-game-1): NO PRESS — handicap (s) in the chaser race, so a team-mate goes first   // U6 (D-U6-game-3): per-player instructions — tight marking; may press while a human plays for the team; own run windows
export const NF = DUTY_FX.length;
export const FX = Object.freeze(Object.fromEntries(DUTY_FX.map((k, i) => [k, i])));
const DUTY_NEUTRAL = { runW: 1, pressRangeMul: 1 };

/** Attribute keys in display order (10, D-U5-design-5). */
export const ATTR_KEYS = Object.freeze(['speed', 'shooting', 'passing', 'tackling', 'keeping', 'endurance', 'positioning', 'vision', 'heading', 'dribbling']);
export const ATTR_SHORT = Object.freeze(['SPD', 'SHT', 'PAS', 'TCK', 'GK', 'END', 'POS', 'VIS', 'HEA', 'DRI']);
/** Attributes that only act on AI-moved players (UI: "AI ONLY"). */
export const AI_ONLY_ATTRS = Object.freeze(['vision', 'positioning']);
export const PROFILE_KEYS = Object.freeze(['line', 'press', 'poss', 'low', 'counter', 'aerial']);
export const BANDS = Object.freeze(['NORMAL', 'PROTECT', 'CLOSE', 'CHASE', 'ALL IN']);
export const PERSONAL = 255;

// ---------------------------------------------------------------------------
// Loading and validation
// ---------------------------------------------------------------------------

/** Parse "a.b[1]" → { sec, key, idx } (idx −1 = scalar). */
function parsePath(p) {
  const dot = p.indexOf('.');
  const sec = p.slice(0, dot);
  let key = p.slice(dot + 1), idx = -1;
  const m = /^(.*)\[(\d+)\]$/.exec(key);
  if (m) { key = m[1]; idx = +m[2]; }
  return { sec, key, idx };
}

function readPath(ai, P) {
  const s = ai[P.sec];
  if (!s) return undefined;
  const v = s[P.key];
  return P.idx >= 0 ? (Array.isArray(v) ? v[P.idx] : undefined) : v;
}

/**
 * Validate and store a parsed data/tactics.json in T (T.tactics). Throws on a bad
 * map (unknown T.ai key, wrong level count, a default level that changes ai.json).
 * Returns T.
 */
export function attachTactics(T, json) {
  if (!json || !json.axes || !Array.isArray(json.keys)) throw new Error('tactics: bad json');
  for (let i = 0; i < TAC_KEYS.length; i++) {
    if (json.keys[i] !== TAC_KEYS[i]) throw new Error(`tactics: keys[${i}] = ${json.keys[i]}, expected ${TAC_KEYS[i]} (append only)`);
  }
  const axes = [];
  for (const name of TAC_KEYS) {
    if (name === 'preset' || name === 'auto') continue;
    const A = json.axes[name];
    if (!A) throw new Error(`tactics: axis ${name} missing`);
    const n = A.levels ? A.levels.length : (A.max ?? 31) + 1;
    const ops = [];
    for (const [path, op] of Object.entries(A.map ?? {})) {
      const P = parsePath(path);
      if (!TAC_SECTIONS.includes(P.sec)) throw new Error(`tactics: ${name} → ${path}: section not tunable`);
      if (T.ai) {
        const v = readPath(T.ai, P);
        if (typeof v !== 'number') throw new Error(`tactics: ${name} → ${path}: not a number in ai.json`);
      }
      for (const kind of ['set', 'mul', 'add']) {
        const arr = op[kind];
        if (arr === undefined) continue;
        if (arr !== 'value' && (!Array.isArray(arr) || arr.length !== n)) throw new Error(`tactics: ${name} → ${path}.${kind}: needs ${n} levels`);
        ops.push({ P, kind, arr });
      }
    }
    axes.push({ name, n, def: A.default, ops });
  }
  const dutyOrder = json.dutyOrder;
  for (const d of dutyOrder) if (!json.duties[d]) throw new Error(`tactics: duty ${d} missing`);
  const dutyIndex = Object.fromEntries(dutyOrder.map((d, i) => [d, i]));
  // duty effects → numeric rows
  const dutyRows = dutyOrder.map((d) => {
    const e = json.duties[d].effects ?? {};
    const row = new Float64Array(NF);
    for (let f = 0; f < NF; f++) row[f] = DUTY_NEUTRAL[DUTY_FX[f]] ?? 0;
    for (const [k, v] of Object.entries(e)) {
      if (!(k in FX)) throw new Error(`tactics: duty ${d} effect ${k} unknown`);
      row[FX[k]] = v;
    }
    return row;
  });
  T.tactics = json;
  T.tacRt = { axes, dutyOrder, dutyIndex, dutyRows, presetIndex: Object.fromEntries(json.presets.map((p, i) => [p.id, i])), normsCache: new WeakMap(), styleCache: new WeakMap(),
    inst: compileInst(json.instructions) };   // U6 (D-U6-game-3)
  // identity: the default level of every axis leaves T.ai unchanged (D-U5-design-1)
  if (T.ai) {
    const view = applyLevels(T, T.ai, makeTacRec(T, 0));
    for (const ax of axes) for (const o of ax.ops) {
      if (readPath(view, o.P) !== readPath(T.ai, o.P)) throw new Error(`tactics: default of ${ax.name} changes ${o.P.sec}.${o.P.key}`);
    }
  }
  return T;
}

function rt(T) {
  if (!T.tacRt) throw new Error('tactics: call attachTactics(T, data/tactics.json) first');
  return T.tacRt;
}

// ---------------------------------------------------------------------------
// TacRec
// ---------------------------------------------------------------------------

/** Levels of every axis at their defaults (EQUILIBRADO), preset 0, auto 0. Works without T.tactics. */
export function defaultTacRec(T) {
  const r = {};
  for (const k of TAC_KEYS) r[k] = 0;
  if (T?.tactics) for (const k of TAC_KEYS) { const A = T.tactics.axes[k]; if (A) r[k] = A.default; }
  else Object.assign(r, DEFAULT_LEVELS);
  return r;
}
/** Built-in EQUILIBRADO levels (state.DEFAULT_TAC; identical to data/tactics.json defaults, tests check). */
export const DEFAULT_LEVELS = DEFAULT_TAC;

/** Preset index for an id, a name or an index (−1 unknown). */
export function presetIndexOf(T, idOrIndex) {
  const P = T.tactics.presets;
  if (typeof idOrIndex === 'number') return idOrIndex >= 0 && idOrIndex < P.length ? idOrIndex : -1;
  const s = String(idOrIndex);
  const i = rt(T).presetIndex[s];
  if (i !== undefined) return i;
  return P.findIndex((p) => p.name === s.toUpperCase());
}

export function presetList(T) {
  return T.tactics.presets.map((p, index) => ({ id: p.id, name: p.name, desc: p.desc, index }));
}

/** TacRec for a preset (+ { axis: level } overrides → preset = PERSONAL if anything differs). */
export function makeTacRec(T, presetIdOrIndex = 0, overrides = null) {
  const pi = presetIndexOf(T, presetIdOrIndex);
  if (pi < 0) throw new Error(`tactics: unknown preset ${presetIdOrIndex}`);
  const r = defaultTacRec(T);
  Object.assign(r, T.tactics.presets[pi].levels);
  r.preset = pi;
  if (overrides) {
    let changed = false;
    for (const k of Object.keys(overrides)) {
      if (!TAC_KEYS.includes(k)) continue;
      if (k !== 'auto' && k !== 'preset' && r[k] !== overrides[k]) changed = true;
      r[k] = overrides[k];
    }
    if (changed && overrides.preset === undefined) r.preset = PERSONAL;
  }
  return clampRec(T, r);
}

export function getPreset(T, idOrIndex) {
  const pi = presetIndexOf(T, idOrIndex);
  if (pi < 0) return null;
  const p = T.tactics.presets[pi];
  return { rec: makeTacRec(T, pi), duty: { ...p.duties }, formation: p.formation, id: p.id, name: p.name, desc: p.desc };
}

function axisRange(T, k) {
  if (k === 'preset') return [0, 255];
  if (k === 'auto') return [0, 1];
  const A = T?.tactics?.axes[k];
  if (!A) return [0, 255];
  return [0, A.levels ? A.levels.length - 1 : A.max ?? 31];
}

function clampRec(T, r) {
  for (const k of TAC_KEYS) {
    const [lo, hi] = axisRange(T, k);
    let v = Math.round(+r[k] || 0);
    if (v < lo) v = lo; if (v > hi) v = hi;
    r[k] = v;
  }
  return r;
}

/** TacRec → number[24] (TAC_KEYS order); for 'pick' / 'tac' messages and localStorage. */
export function encodeTac(rec) { return TAC_KEYS.map((k) => rec[k] | 0); }
/** number[24] → TacRec (no validation; use validateTac). */
export function decodeTac(arr) { const r = {}; TAC_KEYS.forEach((k, i) => { r[k] = arr?.[i] | 0; }); return r; }

/**
 * Ranges and groups. duty may hold 255 (= the slot's default duty). With a
 * formation name the duty groups are checked against its slots.
 */
export function validateTac(T, rec, duty, formation = null) {
  if (!rec || typeof rec !== 'object') return false;
  for (const k of TAC_KEYS) {
    const v = rec[k], [lo, hi] = axisRange(T, k);
    if (!Number.isInteger(v) || v < lo || v > hi) return false;
    if (k === 'preset' && v !== PERSONAL && v >= T.tactics.presets.length) return false;
  }
  if (duty == null) return true;
  if (!Array.isArray(duty) || duty.length !== TEAM_SIZE) return false;
  const R = rt(T);
  const slots = formation ? formationOf(T, formation).slots : null;
  for (let k = 0; k < TEAM_SIZE; k++) {
    const d = duty[k];
    if (d === 255) continue;
    if (!Number.isInteger(d) || d < 0 || d >= R.dutyOrder.length) return false;
    if (slots && !dutyFits(T, R.dutyOrder[d], slots[k].role)) return false;
  }
  return true;
}

/** True when duty id fits a slot role (GK/DF/MF/FW). */
export function dutyFits(T, dutyId, role) {
  const D = T.tactics.duties[dutyId];
  return !!D && D.group.includes(role);
}

/** Duty ids that fit a slot role, in dutyOrder. */
export function dutiesForRole(T, role) { return rt(T).dutyOrder.filter((d) => dutyFits(T, d, role)); }

/** Default duty index of a formation slot tag (built-in table without T.tactics). */
function defaultDutyIndex(T, tag, role) {
  if (T?.tactics) {
    const R = rt(T), id = T.tactics.defaultDuty[tag];
    if (id !== undefined) return R.dutyIndex[id];
    return R.dutyIndex[role === 'GK' ? 'GK' : role === 'DF' ? 'CB' : role === 'MF' ? 'CM' : 'ST'];
  }
  return DUTY_DEFAULT[tag] ?? DUTY_DEFAULT[role === 'GK' ? 'GK' : role === 'DF' ? 'CB' : role === 'MF' ? 'CM' : 'ST'];
}

/**
 * Duty indices for a formation: the slots' default duties, then a preset's
 * { TAG: duty } (every slot with that tag) / { 'TAG.n': duty } (the n-th such
 * slot), only where the duty fits the slot's role.
 */
export function dutiesFor(T, formationName, presetDutyByTag = null) {
  const R = rt(T), slots = formationOf(T, formationName).slots;
  const out = slots.map((s) => defaultDutyIndex(T, s.tag, s.role));
  if (presetDutyByTag) {
    const seen = {};
    slots.forEach((s, k) => {
      const n = seen[s.tag] = (seen[s.tag] ?? -1) + 1;
      const id = presetDutyByTag[`${s.tag}.${n}`] ?? presetDutyByTag[s.tag];
      if (id && dutyFits(T, id, s.role)) out[k] = R.dutyIndex[id];
    });
  }
  return out;
}

/** Duty indices of team t in a state with 255 resolved to the slot default. */
export function resolveDuty(T, state, t) {
  const slots = formationOf(T, state.form[t]).slots;
  return state.duty[t].map((d, k) => (d === 255 ? defaultDutyIndex(T, slots[k].tag, slots[k].role) : d));
}

// ---------------------------------------------------------------------------
// AI view
// ---------------------------------------------------------------------------

function copySections(ai) {
  const out = { ...ai };
  for (const s of TAC_SECTIONS) {
    if (!ai[s]) continue;
    const c = {};
    for (const k in ai[s]) { const v = ai[s][k]; c[k] = Array.isArray(v) ? v.slice() : v; }
    out[s] = c;
  }
  return out;
}

function applyLevels(T, ai, rec) {
  const view = copySections(ai);
  const R = rt(T);
  for (const ax of R.axes) {
    const lv = rec[ax.name];
    for (const kind of ['set', 'mul', 'add']) {
      for (const o of ax.ops) {
        if (o.kind !== kind) continue;
        const s = view[o.P.sec];
        const val = o.arr === 'value' ? lv : o.arr[Math.min(lv, o.arr.length - 1)];
        const cur = o.P.idx >= 0 ? s[o.P.key][o.P.idx] : s[o.P.key];
        const nv = kind === 'set' ? val : kind === 'mul' ? cur * val : cur + val;
        if (o.P.idx >= 0) s[o.P.key][o.P.idx] = nv; else s[o.P.key] = nv;
      }
    }
  }
  return view;
}

/**
 * AI view and duty effects of one team.
 *   rec       TacRec (band deltas NOT applied: pass band / mods)
 *   duty      number[11] (255 = slot default)
 *   band      0..4 (BANDS), mods bit 1 = short-handed, 2 = opponent short-handed
 * Returns { ai, dutyFx: Float64Array(11·NF), rec: the effective levels }.
 * Rare (kick-off, tactic or band change): allocates.
 */
export function buildAiView(T, rec, duty, band, pitchScale, formation, mods = 0, inst = null) {
  const eff = applyBand(T, rec, band, mods);
  const raw = applyLevels(T, T.ai, eff);
  const ai = scaledAi(raw, pitchScale);
  return { ai, dutyFx: compileDuties(T, ai, duty, formation, inst), rec: eff };
}

/** Duty effect rows for a team's 11 slots (+ rest-defence flags, F9 run boost). */
export function compileDuties(T, ai, duty, formation, inst = null) {
  const R = T.tacRt, slots = formationOf(T, formation).slots;
  const fx = new Float64Array(TEAM_SIZE * NF);
  const ids = new Array(TEAM_SIZE);
  for (let k = 0; k < TEAM_SIZE; k++) {
    let d = duty ? duty[k] : 255;
    if (d === 255 || d === undefined) d = defaultDutyIndex(T, slots[k].tag, slots[k].role);
    ids[k] = R ? R.dutyOrder[d] : null;
    if (R) fx.set(R.dutyRows[d], k * NF);
    else for (let f = 0; f < NF; f++) fx[k * NF + f] = DUTY_NEUTRAL[DUTY_FX[f]] ?? 0;
    // U6 (D-U6-game-3): the slot's per-player instructions refine its duty (set, then add)
    if (inst && inst[k] && R?.inst) applyInstFx(R.inst, fx, k * NF, slots[k].tag, inst[k]);
  }
  // F9: wingers / inside mids of his team run 6 m deeper
  const f9 = ids.some((id, k) => fx[k * NF + FX.f9] > 0);
  if (f9) for (let k = 0; k < TEAM_SIZE; k++) if (ids[k] === 'W' || ids[k] === 'IN') fx[k * NF + FX.runDepthAdd_m] = 6;
  // rest defence (§3.4.4): AUTO = the formation's DF (± duty overrides); N = N players
  const want = ai.formations.rest ?? -1;
  if (want < 0) {
    for (let k = 1; k < TEAM_SIZE; k++) {
      const r = fx[k * NF + FX.rest];
      fx[k * NF + FX.isRest] = r > 0 ? 1 : r < 0 ? 0 : slots[k].role === 'DF' ? 1 : 0;
    }
  } else {
    let left = want;
    for (let k = 1; k < TEAM_SIZE && left > 0; k++) if (fx[k * NF + FX.rest] > 0) { fx[k * NF + FX.isRest] = 1; left--; }
    const order = [];
    for (let k = 1; k < TEAM_SIZE; k++) if (fx[k * NF + FX.rest] === 0) order.push(k);
    const rank = { DF: 0, MF: 1, FW: 2 };
    order.sort((a, b) => rank[slots[a].role] - rank[slots[b].role] || slots[a].d - slots[b].d || a - b);
    for (const k of order) { if (left <= 0) break; fx[k * NF + FX.isRest] = 1; left--; }
  }
  return fx;
}

/**
 * Signature of what a team view depends on (u32): tac levels, duty, aux.adj{t}.
 * The sim compares it once per tick per team (no allocation).
 */
export function tacSig(state, t) {
  let h = 0x811c9dc5;
  const rec = state.tac[t], d = state.duty[t];
  for (let i = 0; i < TAC_KEYS.length; i++) { h ^= rec[TAC_KEYS[i]] & 0xff; h = Math.imul(h, 0x01000193); }
  for (let k = 0; k < TEAM_SIZE; k++) { h ^= d[k] & 0xff; h = Math.imul(h, 0x01000193); }
  const ins = state.inst?.[t];      // U6
  if (ins) for (let k = 0; k < TEAM_SIZE; k++) { h ^= ins[k] & 0xff; h = Math.imul(h, 0x01000193); }
  const zs = state.zones?.[t];      // U66
  if (zs) for (let k = 0; k < ZN; k++) { h ^= zs[k] & 0xff; h = Math.imul(h, 0x01000193); }
  h ^= (t === 0 ? state.aux.adj0 : state.aux.adj1) & 0xff; h = Math.imul(h, 0x01000193);
  h ^= state.form[t].length; h = Math.imul(h, 0x01000193);
  const f = state.form[t];
  for (let i = 0; i < f.length; i++) { h ^= f.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

// ---------------------------------------------------------------------------
// In-match adjustment (§6.4)
// ---------------------------------------------------------------------------

/** Effective levels: rec ⊕ band deltas ⊕ red-card modifiers (clamped). New object. */
export function applyBand(T, rec, band, mods = 0) {
  const r = { ...rec };
  const A = T?.tactics?.adjust;
  if (!A) return r;
  const apply = (B) => {
    if (!B) return;
    for (const [k, v] of Object.entries(B.add ?? {})) r[k] = (r[k] | 0) + v;
    for (const [k, v] of Object.entries(B.set ?? {})) r[k] = v;
    for (const [k, v] of Object.entries(B.max ?? {})) if (r[k] > v) r[k] = v;
  };
  if (band > 0) apply(A.bands[band]);
  if (mods & 1) apply(A.mods.short);
  if (mods & 2) apply(A.mods.oppShort);
  const pz = r.preset, au = r.auto;
  clampRec(T, r);
  r.preset = pz; r.auto = au;
  return r;
}

/**
 * Game-state band of team t now (pure; no hysteresis): { band, mods }.
 * band: 0 NORMAL, 1 PROTECT, 2 CLOSE, 3 CHASE, 4 ALL IN; mods bit 1 short-handed, 2 opponent short.
 */
export function gameStateBand(T, state, t, minute) {
  const A = T.tactics.adjust, diff = state.score[t] - state.score[1 - t];
  let band = 0;
  if (diff === 1 && minute >= A.protectMin) band = 1;
  if ((diff >= 2 && minute >= A.closeMin) || diff >= 3) band = 2;
  if (diff < 0 && minute >= A.allInMin) band = 4;
  else if ((diff === -1 || diff === -2) && minute >= A.chaseMin) band = 3;
  const red = t === 0 ? state.aux.red0 : state.aux.red1, ored = t === 0 ? state.aux.red1 : state.aux.red0;
  let mods = 0;
  if (red > ored) mods |= 1; else if (ored > red) mods |= 2;
  return { band, mods };
}

/** aux.adj encoding: band | mods << 3 (tacSig, FULL, HUD). */
export const adjBand = (adj) => adj & 7;
export const adjMods = (adj) => (adj >> 3) & 3;

// ---------------------------------------------------------------------------
// Player stats: suitability, team profile, fit, units
// ---------------------------------------------------------------------------

const av = (p, k) => (typeof p?.[k] === 'number' ? p[k] : typeof p?.attr?.[k] === 'number' ? p.attr[k] : 5);

/** Role suitability 0..100 of a teams.json player (or a state player with .attr) for a duty. */
export function roleSuitability(player, dutyId, T) {
  const D = T.tactics.duties[dutyId];
  if (!D) return 0;
  let s = 0;
  for (const [k, w] of Object.entries(D.attrW)) s += w * av(player, k);
  s *= 10;
  const pos = player.pos ?? player.role;
  if (pos && !D.group.includes(pos)) s *= 0.6;
  return Math.round(Math.max(0, Math.min(100, s)));
}

/** Starters in GK/DF/MF/FW order (as state.createMatch). */
function startersOf(team) {
  const st = (team?.players ?? []).filter((p) => p.starter);
  const by = (pos) => st.filter((p) => p.pos === pos);
  return [...by('GK'), ...by('DF'), ...by('MF'), ...by('FW')].slice(0, TEAM_SIZE);
}

/**
 * Default line-up for a formation: 11 shirt numbers by slot. Plain = the starters in
 * GK/DF/MF/FW order (createMatch's order). bySuitability: greedy per slot (GK first,
 * then slot order) over the whole squad by suitability for the slot's default duty.
 */
export function defaultLineup(team, formation, T, o = {}) {
  if (!o.bySuitability || !T?.tactics) return startersOf(team).map((p) => p.num);
  const slots = formationOf(T, formation).slots, used = new Set(), out = [];
  const pool = team.players.slice();
  for (let k = 0; k < TEAM_SIZE; k++) {
    const d = T.tacRt.dutyOrder[defaultDutyIndex(T, slots[k].tag, slots[k].role)];
    let best = null, bs = -1;
    for (const p of pool) {
      if (used.has(p.num)) continue;
      if (k === 0 && p.pos !== 'GK') continue;
      if (k > 0 && p.pos === 'GK') continue;
      const s = roleSuitability(p, d, T) + (p.starter ? 3 : 0);
      if (s > bs) { bs = s; best = p; }
    }
    used.add(best.num); out.push(best.num);
  }
  return out;
}

/** Players of a team by line-up (11 teams.json records by slot). */
function lineupPlayers(team, lineup) {
  const byNum = new Map((team?.players ?? []).map((p) => [p.num, p]));
  const xi = lineup ? lineup.map((n) => byNum.get(n)).filter(Boolean) : [];
  return xi.length === TEAM_SIZE ? xi : startersOf(team);
}

/**
 * Six team indexes 0..10 from the starters (§5.4) + cbPace, avgEndurance, fwPace and
 * limits[index] = the starter who lowers it most { num, short, attr, v, index }.
 */
export function teamProfile(team, lineup, formation, T) {
  const xi = lineupPlayers(team, lineup);
  const slots = formationOf(T, formation ?? team?.formation).slots;
  const dutyId = (k) => (T?.tactics ? T.tacRt.dutyOrder[defaultDutyIndex(T, slots[k].tag, slots[k].role)] : null);
  const groups = { GK: [], DF: [], MF: [], FW: [], CB: [], FBWB: [], W: [] };
  for (let k = 0; k < TEAM_SIZE; k++) {
    const p = xi[k], role = slots[k].role, d = dutyId(k) ?? slots[k].tag;
    if (!p) continue;
    groups[role].push(p);
    if (d === 'CB') groups.CB.push(p);
    if (d === 'FB' || d === 'WB') groups.FBWB.push(p);
    if (d === 'W') groups.W.push(p);
  }
  const G = (names) => [...new Set(names.flatMap((n) => groups[n]))];
  const terms = {
    line: [[0.45, ['CB'], 'speed'], [0.2, ['DF'], 'positioning'], [0.2, ['FBWB'], 'speed'], [0.15, ['GK'], 'speed']],
    press: [[0.35, ['MF', 'FW'], 'endurance'], [0.25, ['MF', 'FW'], 'speed'], [0.25, ['MF', 'FW'], 'tackling'], [0.15, ['DF'], 'endurance']],
    poss: [[0.35, ['DF', 'MF'], 'passing'], [0.25, ['MF'], 'vision'], [0.2, ['MF', 'FW'], 'dribbling'], [0.2, ['CB'], 'passing']],
    low: [[0.35, ['DF'], 'tackling'], [0.25, ['DF'], 'positioning'], [0.25, ['CB'], 'heading'], [0.15, ['GK'], 'keeping']],
    counter: [[0.5, ['FW', 'W'], 'speed'], [0.25, ['MF'], 'vision'], [0.25, ['FW'], 'dribbling']],
    aerial: [[0.6, ['FW'], 'heading', 'max'], [0.4, ['DF'], 'heading']],
  };
  const out = { limits: {} };
  for (const [idx, ts] of Object.entries(terms)) {
    let v = 0, worst = null;
    for (const [w, gs, attr, how] of ts) {
      let ps = G(gs);
      if (ps.length === 0) ps = G(['DF', 'MF', 'FW']);
      const vals = ps.map((p) => av(p, attr));
      const m = how === 'max' ? Math.max(...vals) : vals.reduce((a, b) => a + b, 0) / vals.length;
      v += w * m;
      for (const p of ps) {
        const pv = av(p, attr), loss = w * (m - pv) / ps.length;
        if (!worst || pv * 10 - loss < worst.score) worst = { score: pv * 10 - loss, num: p.num, short: p.shortAscii ?? p.short ?? '', attr, v: pv, index: idx };
      }
    }
    out[idx] = Math.round(v * 100) / 100;
    if (worst) { delete worst.score; out.limits[idx] = worst; }
  }
  const cbs = G(['CB']).length ? G(['CB']) : G(['DF']);
  const slow = cbs.reduce((a, p) => (!a || av(p, 'speed') < av(a, 'speed') ? p : a), null);
  out.cbPace = slow ? { num: slow.num, short: slow.shortAscii ?? slow.short ?? '', speed: av(slow, 'speed'), mps: topSpeedOf(T, av(slow, 'speed')) } : null;
  const field = G(['DF', 'MF', 'FW']);
  out.avgEndurance = Math.round((field.reduce((a, p) => a + av(p, 'endurance'), 0) / Math.max(1, field.length)) * 100) / 100;
  const fw = G(['FW', 'W']);
  out.fwPace = Math.round((fw.reduce((a, p) => a + av(p, 'speed'), 0) / Math.max(1, fw.length)) * 100) / 100;
  return out;
}

function topSpeedOf(T, s) {
  const pl = T?.gameplay?.player ?? { topSpeed_mps: 8.5, speedAttrBase: 0.85, speedAttrPerPoint: 0.03 };
  return Math.round(pl.topSpeed_mps * (pl.speedAttrBase + pl.speedAttrPerPoint * s) * 100) / 100;
}

/** Indexes a tactic leans on (weights) — §5.4 table. */
export function tacticDemands(T, rec, duty = null) {
  const w = {};
  if (rec.block >= 3 || rec.lineMode === 2) w.line = 1;
  if (rec.press >= 3 || rec.afterLoss >= 1) w.press = 1;
  if (rec.buildUp === 0 || rec.directness <= 1) w.poss = 1;
  if (rec.block <= 1) w.low = 1;
  if (rec.counter >= 1 || rec.fwHold) w.counter = 1;
  const tm = T?.tacRt?.dutyIndex.TM;
  if (rec.crossing === 2 || (duty && duty.includes(tm))) w.aerial = 1;
  return w;
}

/**
 * Fit 0..100 of a team profile for a tactic (D-U5-game-4): the demanded indexes'
 * mean m → clamp(50 + 15·(m − 6)); nothing demanded → the mean of all six.
 * limit = the starter who limits the weakest demanded index.
 */
export function tacticFit(T, profile, rec, duty = null) {
  const w = tacticDemands(T, rec, duty);
  let keys = Object.keys(w);
  if (keys.length === 0) keys = PROFILE_KEYS.slice();
  const m = keys.reduce((a, k) => a + profile[k], 0) / keys.length;
  const fit = Math.round(Math.max(0, Math.min(100, 50 + 15 * (m - 6))));
  const weakest = keys.reduce((a, k) => (a === null || profile[k] < profile[a] ? k : a), null);
  return { fit, limit: profile.limits?.[weakest] ?? null, index: weakest };
}

/** Attribute value in game units for the SQUAD screen (D-U5-design-5 §5.1). */
export function attrUnits(T, key, v) {
  const G = T.gameplay, f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
  switch (key) {
    case 'speed': return `${f1(topSpeedOf(T, v))} M/S`;
    case 'shooting': { const S = G.kicks.shot; return `SHOT ${Math.round(S.vxy_mps[1] * (S.attrBase + S.attrPerPoint * v))} M/S`; }
    case 'passing': return `AIM +-${f1((T.ai.levels?.normal?.passSigma_deg ?? 3) * (1.5 - 0.1 * v))} DEG`;
    case 'tackling': { const Tk = G.tackle; const d = Math.round(Tk.autoStealPerPoint * (v - 5) * 100); return `STEAL ${d >= 0 ? '+' : ''}${d}%`; }
    case 'keeping': { const K = G.keeper; return `REACH x${(K.reachAttrBase + K.reachAttrPerPoint * v).toFixed(2)}`; }
    case 'endurance': { const S = G.player.stamina ?? {}; return `TIRE x${f1((S.endBase ?? 1.5) - (S.endPerPoint ?? 0.1) * v)}`; }
    case 'heading': { const H = G.header; return `REACH ${f1(H.headZ_m[1] + H.jumpBoost_m * (0.7 + 0.06 * v))} M`; }
    case 'dribbling': return `BALL ${f1(topSpeedOf(T, 5) * G.player.withBallMul * (0.96 + 0.008 * v))} M/S`;
    case 'positioning': case 'vision': return 'AI ONLY';
    default: return '';
  }
}

// ---------------------------------------------------------------------------
// Automatic tactic (§6.2–§6.3)
// ---------------------------------------------------------------------------

/** League mean / sd of the six indexes over every team's default line-up (cached per teams object). */
export function leagueNorms(T, teamsJson) {
  teamsJson = teamsJson.base ?? teamsJson;   // U83: a manager match adds its clubs to the national teams: the yardstick stays theirs
  const R = rt(T);
  const hit = R.normsCache.get(teamsJson);
  if (hit) return hit;
  const ps = (teamsJson.teams ?? []).map((t) => teamProfile(t, null, t.formation, T));
  const mu = {}, sd = {};
  for (const k of PROFILE_KEYS) {
    const v = ps.map((p) => p[k]), m = v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
    mu[k] = m;
    sd[k] = Math.sqrt(v.reduce((a, b) => a + (b - m) * (b - m), 0) / Math.max(1, v.length)) || 1;
  }
  const out = { mu, sd };
  R.normsCache.set(teamsJson, out);
  return out;
}

/**
 * CPU tactic for `team` against `opp` (teams.json records). Pure and deterministic.
 * o: { difficulty: 'easy'|'normal'|'hard', seed, oppTac (the human's TacRec, hard only), norms, teamsJson, oppFormation }
 * → { rec, duty, formation, lineup, preset, why, scores }
 */
/**
 * U83 (D-U83-2, owner: "CPU styles easier to recognise"): the style a team is known for, whoever it meets: its men (the
 * league-relative profile) and a small constant lean from its name (autoRules.style.jitter), so two sides alike do not
 * all play the same. The two presets autoTactic never picks (CERROJO, ATAQUE TOTAL) can be somebody's style
 * (autoRules.style.only). Pure. → preset index
 */
export function styleOf(T, team, norms) {
  const R = rt(T), J = T.tactics, ST = J.autoRules.style || {};
  const memo = R.styleCache.get(team);
  if (memo && memo.norms === norms) return memo.i;
  const prof = teamProfile(team, null, team.formation, T), z = {};
  for (const k of PROFILE_KEYS) z[k] = norms ? (prof[k] - norms.mu[k]) / norms.sd[k] : (prof[k] - 6) / 1.5;
  const zm = PROFILE_KEYS.reduce((a, k) => a + z[k], 0) / PROFILE_KEYS.length;
  let best = 0, bs = -1e9;
  J.presets.forEach((p, i) => {
    const A = ST.only?.[p.id] ?? p.auto ?? {};
    if (A.never || A.gate?.hardOnly) return;
    if (A.below !== undefined && !(zm <= A.below)) return;       // a small side's style
    if (A.above !== undefined && !(zm >= A.above)) return;
    if (A.share !== undefined && nameLean(team, `share|${p.id}`) >= A.share) return;
    for (const [k, v] of Object.entries(A.gate ?? {})) if (PROFILE_KEYS.includes(k) && !(prof[k] >= v)) return;
    let s = (ST.bias?.[p.id] ?? A.bias ?? 0) + (ST.jitter ?? 0) * nameLean(team, p.id);
    for (const [k, w] of Object.entries(A.w ?? {})) s += w * (z[k] - zm);
    if (s > bs) { bs = s; best = i; }
  });
  R.styleCache.set(team, { norms, i: best });
  return best;
}
/** 0..1 from a team's name and a word (FNV-1a). */
function nameLean(team, word) {
  let h = 2166136261;
  for (const ch of `${team.id ?? team.name ?? team.code}|${word}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h ^= h >>> 15;
  return ((h >>> 0) % 1000) / 1000;
}

const clampN = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function autoTactic(T, team, opp, o = {}) {
  const R = rt(T), J = T.tactics, AR = J.autoRules;
  const diff = o.difficulty ?? T.options?.difficulty ?? 'normal';
  const norms = o.norms ?? (o.teamsJson ? leagueNorms(T, o.teamsJson) : null);
  const prof = teamProfile(team, null, team.formation, T);
  const oppProf = opp ? teamProfile(opp, null, o.oppFormation ?? opp.formation, T) : null;
  const z = {};
  for (const k of PROFILE_KEYS) z[k] = norms ? (prof[k] - norms.mu[k]) / norms.sd[k] : (prof[k] - 6) / 1.5;
  const zm = PROFILE_KEYS.reduce((a, k) => a + z[k], 0) / PROFILE_KEYS.length;
  const zr = {};
  for (const k of PROFILE_KEYS) zr[k] = z[k] - zm;
  // relative strength (mean of the six indexes, ours − the rival's)
  const meanIdx = (q) => PROFILE_KEYS.reduce((a, k) => a + q[k], 0) / PROFILE_KEYS.length;
  // U5b (D-U5b-game-4): no rival known (or before the draw) → against the league average, so a weak
  // side still sits deeper / counters by default instead of falling back to EQUILIBRADO
  const strength = oppProf ? meanIdx(prof) - meanIdx(oppProf) : norms ? meanIdx(prof) - meanIdx(norms.mu) : 0;
  const ref = oppProf || norms;
  const scores = [], SR = AR.style || {}, style = SR.bonus ? styleOf(T, team, norms) : -1;   // U83: what they are known for
  J.presets.forEach((p, i) => {
    const A = p.auto ?? {};
    if (A.never && i !== style) return;
    if (diff === 'easy' && (p.id === 'asfixia')) return;
    if (diff !== 'hard' && A.gate?.hardOnly) return;
    const g = i === style ? {} : A.gate ?? {};
    for (const [k, v] of Object.entries(g)) {
      if (k === 'hardOnly') continue;
      if (k === 'underdog') { if (!(ref && strength <= -v)) return; continue; }   // D-U5-game-8
      if (k[0] === 'z' && k.length > 1 && PROFILE_KEYS.includes(k.slice(1))) { if (!(z[k.slice(1)] >= v)) return; continue; }   // D-U5-fix-game-6: league-relative gate
      const have = k === 'avgEndurance' ? prof.avgEndurance : prof[k];
      if (!(have >= v)) return;
    }
    let s = (A.bias ?? 0) + (A.diffBias?.[diff] ?? 0);                    // D-U5-fix-game-6: per-difficulty bias
    if (i === style) s = Math.max(s, 0) + SR.bonus;
    for (const [k, w] of Object.entries(A.w ?? {})) s += w * zr[k];
    if (A.vsStronger && ref) s += A.vsStronger * clampN(-strength / (AR.strengthScale ?? 0.6), -1, 1);   // D-U5-game-8
    scores.push({ i, id: p.id, s: Math.round(s * 1000) / 1000 });
  });
  scores.sort((a, b) => b.s - a.s || a.i - b.i);
  let pick = scores[0];
  if (scores.length > 1 && scores[0].s - scores[1].s < AR.tieGap && ((o.seed ?? 0) & 1)) pick = scores[1];
  let pi = pick.i;
  const why = [`${J.presets[pi].name} (score ${pick.s.toFixed(2)})`];
  if (pi === style) why.push('their own style');
  // hard: read the human's tactic
  if (diff === 'hard' && o.oppTac) {
    if (o.oppTac.block >= 3 && zr.counter >= 0) { pi = R.presetIndex.contragolpe; why.push('vs high block → CONTRAGOLPE'); }
  }
  const rec = makeTacRec(T, pi);
  const lv = {};
  if (oppProf) {
    if (oppProf.counter >= AR.oppCounter && prof.line < AR.ourLineBelow) { lv.block = -1; if (rec.lineMode === 2) rec.lineMode = 1; why.push('fast rival forwards: deeper'); }
    if (oppProf.poss <= AR.oppPossLow) { lv.press = (lv.press ?? 0) + 1; why.push('rival weak on the ball: press'); }
    if (oppProf.line <= AR.oppLineLow && prof.counter >= AR.ourCounter) { lv.directness = (lv.directness ?? 0) + 1; if (rec.counter < 1) rec.counter = 1; why.push('slow rival line: go direct'); }
    if (oppProf.aerial >= AR.oppAerial) { lv.compact = (lv.compact ?? 0) + 1; why.push('strong in the air: compact'); }
  }
  if (diff === 'hard' && o.oppTac && o.oppTac.block <= 1) { lv.directness = (lv.directness ?? 0) - 1; lv.switches = (lv.switches ?? 0) + 1; why.push('vs low block: patient'); }
  for (const [k, d] of Object.entries(lv)) rec[k] += d;
  // D-U5-game-10: below hard the CPU plays its style moderately: every level axis is pulled halfway
  // to EQUILIBRADO (one-step deviations stay, |d| ≥ 2 → ⌈|d|/2⌉); the hard CPU plays the full preset
  if (diff !== 'hard' && AR.soften) {
    const D0 = defaultTacRec(T);
    for (const k of TAC_KEYS) {
      if (k === 'preset' || k === 'auto' || k === 'triggers') continue;
      const d = rec[k] - D0[k];
      if (d > 1 || d < -1) rec[k] = D0[k] + (d > 0 ? 1 : -1) * Math.ceil((d > 0 ? d : -d) / 2);
    }
  }
  if (diff === 'easy') {
    if (rec.press > 2) rec.press = 2;
    rec.afterLoss = 0;
    if (rec.lineMode > 1) rec.lineMode = 1;
  }
  const changed = Object.keys(lv).length > 0 || pi !== pick.i;
  clampRec(T, rec);
  if (changed && pi === pick.i) rec.preset = pi;          // a tweaked preset keeps its name (CPU)
  rec.auto = 1;
  const P = J.presets[pi];
  const formation = P.formation && T.formations?.[P.formation] ? P.formation : (team.formation ?? '4-4-2');
  const lineup = defaultLineup(team, formation, T, { bySuitability: formation !== (team.formation ?? '4-4-2') });
  const duty = dutiesFor(T, formation, P.duties);
  // U67 (D-U67-1): the CPU draws its spots, zones and set plays too
  const of = o.oppFormation ?? opp?.formation, plan = o.plan === false ? null : cpuPlan(T, { formation, xi: lineupPlayers(team, lineup), oppXi: opp ? lineupPlayers(opp, null) : null, oppSlots: opp ? formationOf(T, of).slots : null, preset: P.id, rec, difficulty: diff, seed: o.seed ?? 0 });
  if (plan) why.push(...plan.why);
  return { rec, duty, formation, lineup, zones: plan && hasZones(plan.zones) ? plan.zones : null, preset: P.id, style: style >= 0 ? J.presets[style].id : null, why: why.join('; '), scores, profile: prof };
}

// ---------------------------------------------------------------------------
// U6 per-player instructions (D-U6-game-0 / D-U6-game-3)
// ---------------------------------------------------------------------------

/** Instruction groups (data/tactics.json instructions.groups), in UI order. */
export const INST_GROUPS = Object.freeze(['GK', 'CB', 'FB', 'CM', 'AM', 'W', 'ST']);
const INST_TAG_FALLBACK = { GK: 'GK', DF: 'CB', MF: 'CM', FW: 'ST' };

/** Byte ↔ { move 0..7, press 0..3, mark 0..3 } (0 = DEFAULT). */
export function encodeInst(o) { return ((o?.move | 0) & 7) | (((o?.press | 0) & 3) << 3) | (((o?.mark | 0) & 3) << 5); }
export function decodeInst(v) { v |= 0; return { move: v & 7, press: (v >> 3) & 3, mark: (v >> 5) & 3 }; }
/** Eleven DEFAULT instruction bytes. */
export function defaultInsts() { return new Array(TEAM_SIZE).fill(0); }

/** Compile tactics.json `instructions` into numeric effect ops (attachTactics). */
function compileInst(J) {
  if (!J) return null;
  const ops = (fx) => {
    const set = [], add = [];
    for (const [k, v] of Object.entries(fx?.set ?? {})) { if (!(k in FX)) throw new Error(`tactics: instruction effect ${k} unknown`); set.push(FX[k], v); }
    for (const [k, v] of Object.entries(fx?.add ?? {})) { if (!(k in FX)) throw new Error(`tactics: instruction effect ${k} unknown`); add.push(FX[k], v); }
    return { set, add };
  };
  const groups = {}, tagGroup = {};
  for (const g of INST_GROUPS) {
    const G = J.groups?.[g];
    if (!G) throw new Error(`tactics: instruction group ${g} missing`);
    if (G.move.length > 7) throw new Error(`tactics: group ${g} has more than 7 move options`);
    groups[g] = G.move.map((o) => ops(o.fx));
    for (const t of G.tags) tagGroup[t] = g;
  }
  if (J.press.length > 3 || J.mark.length > 3) throw new Error('tactics: at most 3 press / mark options');
  return { groups, tagGroup, press: J.press.map((o) => ops(o.fx)), mark: J.mark.map((o) => ops(o.fx)) };
}

function groupOfTag(RI, tag, role) { return RI?.tagGroup[tag] ?? INST_TAG_FALLBACK[role] ?? 'CM'; }

function applyOps(fx, o, O) {
  for (let i = 0; i < O.set.length; i += 2) fx[o + O.set[i]] = O.set[i + 1];
  for (let i = 0; i < O.add.length; i += 2) fx[o + O.add[i]] += O.add[i + 1];
}
function applyInstFx(RI, fx, o, tag, byte) {
  const g = RI.groups[RI.tagGroup[tag] ?? 'CM'], m = byte & 7, pr = (byte >> 3) & 3, mk = (byte >> 5) & 3;
  if (m > 0 && g && g[m - 1]) applyOps(fx, o, g[m - 1]);
  if (pr > 0 && RI.press[pr - 1]) applyOps(fx, o, RI.press[pr - 1]);
  if (mk > 0 && RI.mark[mk - 1]) applyOps(fx, o, RI.mark[mk - 1]);
}

/** Instruction group of formation slot k ('GK' | 'CB' | 'FB' | 'CM' | 'AM' | 'W' | 'ST'). */
export function instGroupOf(T, formation, k) {
  const s = formationOf(T, formation).slots[k];
  return groupOfTag(T.tacRt?.inst, s.tag, s.role);
}

/** Menu options of a group: { group, label, move, press, mark } with index 0 = DEFAULT in each list. */
export function instOptions(T, group) {
  const J = T.tactics?.instructions;
  if (!J) return { group, label: group, move: [], press: [], mark: [] };
  const G = J.groups[group] ?? J.groups.CM;
  const list = (arr) => [{ i: 0, id: 'default', label: 'DEFAULT', desc: 'AS HIS ROLE SAYS' }, ...arr.map((o, n) => ({ i: n + 1, id: o.id, label: o.label, desc: o.desc ?? '' }))];
  return { group, label: G.label ?? group, move: list(G.move), press: list(J.press), mark: list(J.mark) };
}

/** Text of slot k's instructions ('' when all DEFAULT), e.g. 'OVERLAP · PRESS'. */
export function instLabel(T, formation, k, byte) {
  if (!byte || !T.tactics?.instructions) return '';
  const o = instOptions(T, instGroupOf(T, formation, k)), d = decodeInst(byte), out = [];
  if (d.move && o.move[d.move]) out.push(o.move[d.move].label);
  if (d.press && o.press[d.press]) out.push(o.press[d.press].label);
  if (d.mark && o.mark[d.mark]) out.push(o.mark[d.mark].label);
  return out.join(' · ');
}
/** instLabel for the 11 slots. */
export function instSummary(T, formation, inst) { return Array.from({ length: TEAM_SIZE }, (_, k) => instLabel(T, formation, k, inst?.[k] | 0)); }

/** Ranges: 11 bytes, each option index within its group's lists (slot 0 = the keeper's group). */
export function validateInst(T, formation, inst) {
  if (inst == null) return true;
  if (!Array.isArray(inst) || inst.length !== TEAM_SIZE) return false;
  const RI = T.tacRt?.inst;
  for (let k = 0; k < TEAM_SIZE; k++) {
    const v = inst[k];
    if (!Number.isInteger(v) || v < 0 || v > 127) return false;
    if (!RI || !v) continue;
    const d = decodeInst(v), g = RI.groups[instGroupOf(T, formation, k)];
    if (d.move > g.length || d.press > RI.press.length || d.mark > RI.mark.length) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Mid-match change (scene action; offline directly, online on the host)
// ---------------------------------------------------------------------------

/**
 * Apply { rec?, duty?, form?, inst?, zones? } to team t of a live state (U6: inst = 11 instruction bytes). A formation change also
 * re-assigns the slot roles (as rules.initMatch). Returns true when something changed.
 * Emits nothing (the scene / room emit the 'tactic' event through state events if needed).
 */
export function applyTacticChange(T, state, t, change) {
  let changed = false;
  if (change.form && change.form !== state.form[t] && T.formations?.[change.form]) {
    state.form[t] = change.form;
    const slots = formationOf(T, change.form).slots;
    for (let j = t * TEAM_SIZE + 1; j < t * TEAM_SIZE + TEAM_SIZE; j++) {
      const q = state.players[j];
      if (!q.sentOff) q.role = slots[slotOf(state, j)].role;
    }
    if (!change.duty) for (let k = 0; k < TEAM_SIZE; k++) state.duty[t][k] = 255;
    if (!change.inst && state.inst) for (let k = 0; k < TEAM_SIZE; k++) state.inst[t][k] = 0;   // U6: groups follow the slots
    if (!change.zones && state.zones) for (let k = 0; k < ZN; k++) state.zones[t][k] = 0;   // U66: drawn for the old slots
    changed = true;
  }
  if (change.rec) {
    const r = state.tac[t];
    for (const k of TAC_KEYS) if (change.rec[k] !== undefined && r[k] !== (change.rec[k] | 0)) { r[k] = change.rec[k] | 0; changed = true; }
  }
  if (change.duty) {
    for (let k = 0; k < TEAM_SIZE; k++) {
      const v = change.duty[k] | 0;
      if (state.duty[t][k] !== v) { state.duty[t][k] = v; changed = true; }
    }
  }
  if (change.inst && state.inst) {     // U6 (D-U6-game-0)
    for (let k = 0; k < TEAM_SIZE; k++) {
      const v = change.inst[k] | 0;
      if (state.inst[t][k] !== v) { state.inst[t][k] = v; changed = true; }
    }
  }
  if (change.zones && state.zones && validateZones(change.zones)) {     // U66 (D-U66-5)
    for (let k = 0; k < ZN; k++) {
      const v = change.zones[k] | 0;
      if (state.zones[t][k] !== v) { state.zones[t][k] = v; changed = true; }
    }
  }
  return changed;
}

/** Name of a team's current tactic for the HUD / menus ("PRESION ALTA", "PERSONAL"). */
export function tacticName(T, rec) {
  if (!rec || rec.preset === PERSONAL) return 'PERSONAL';
  return T.tactics?.presets[rec.preset]?.name ?? 'PERSONAL';
}

/** Offset of player i's row in ctx.dutyFx (by formation slot; an integer, so no boxing). */
export function dutyRow(state, i) {
  const t = i < TEAM_SIZE ? 0 : 1;
  return (t * TEAM_SIZE + slotOf(state, i)) * NF;
}

/** The duty effect value f of player i (ctx.dutyFx row by formation slot). */
export function dfx(ctx, state, i, f) {
  const t = i < TEAM_SIZE ? 0 : 1;
  return ctx.dutyFx[(t * TEAM_SIZE + slotOf(state, i)) * NF + f];
}
