// tactics-api.js — the FRONT side's access to tactics (docs/design/tactics.md §9.3).
// U5-front (D-U5-front-1): the menus, the SQUAD/TACTIC screen and the HUD use ONE api object
// built here. When the GAME builder's src/game/tactics.js (+ data/tactics.json) is present,
// every function it exports is used (wrapped to one calling convention); anything missing
// falls back to the small pure implementation below, over T.tactics if attached, else over
// FALLBACK (an embedded subset of tactics.md §1–2: axes, duties, 10 presets). Presentation
// side only: nothing here runs per sim tick; the sim reads state.tac / state.duty.
//
//   const api = await loadTacticsApi(T, { fetchJson, importer });   // browser: scene; tests: wrapApi
//   const api = wrapApi(T, mod | null);
//   api.presetList() → [{ id, name, desc, index }]
//   api.makeTacRec(presetIdx, overrides) → TacRec;  api.dutiesFor(form, presetIdx) → number[11]
//   api.roleSuitability(player, dutyIdx) → 0..100;  api.teamProfile(team, lineup, form) → profile
//   api.tacticFit(profile, rec) → { fit, limit };   api.defaultLineup(team, form, bySuit) → nums[11]
//   api.autoTactic(team, opp, { difficulty, seed }) → { rec, duty, formation, why }
//   api.axis(key) → { label, levels[], default };  api.duty(idx) → { id, label, group, attrW }
//   api.applyChange(state, team, change) → bool    (offline mid-match change, between sim steps)

/** Attribute keys in display order (tactics.md §5.1). */
export const ATTRS = ['speed', 'shooting', 'passing', 'tackling', 'keeping', 'endurance', 'positioning', 'vision', 'heading', 'dribbling'];
export const ATTR_SHORT = ['SPD', 'SHT', 'PAS', 'TCK', 'GK', 'END', 'POS', 'VIS', 'HEA', 'DRI'];
/** Attributes the human-controlled player does not use (tactics.md §5.1: "AI ONLY"). */
export const AI_ONLY = new Set(['positioning', 'vision']);

/** Embedded subset of data/tactics.json (tactics.md §1.2, §1.3, §2, §5.3). */
export const FALLBACK = Object.freeze({
  version: 1,
  keys: ['preset', 'auto', 'block', 'line', 'lineMode', 'compact', 'widthOut', 'press', 'pressZone', 'afterLoss', 'marking',
    'shadow', 'cover', 'triggers', 'buildUp', 'directness', 'tempo', 'widthIn', 'rest', 'switches', 'crossing',
    'counter', 'fwHold', 'corners'],
  axes: {
    block: { label: 'BLOCK', levels: ['LOW', 'MID-LOW', 'MID', 'MID-HIGH', 'HIGH'], default: 2, editor: 1 },
    line: { label: 'LINE HEIGHT', levels: ['-2', '-1', '0', '+1', '+2'], default: 2, editor: 2 },
    lineMode: { label: 'LINE', levels: ['HOLD', 'DROP', 'TRAP'], default: 0, editor: 1 },
    compact: { label: 'COMPACT', levels: ['LOOSE', 'NORMAL', 'TIGHT'], default: 1, editor: 2 },
    widthOut: { label: 'WIDTH NO BALL', levels: ['NARROW', 'NORMAL', 'WIDE'], default: 1, editor: 2 },
    press: { label: 'PRESS', levels: ['NONE', 'LOW', 'MID', 'HIGH', 'ALL'], default: 2, editor: 1 },
    pressZone: { label: 'PRESS AT', levels: ['OWN THIRD', 'MIDFIELD', 'HIGH', 'EVERYWHERE'], default: 3, editor: 1 },
    afterLoss: { label: 'AFTER LOSS', levels: ['REGROUP', 'PRESS 3S', 'PRESS 5S'], default: 0, editor: 1 },
    marking: { label: 'MARKING', levels: ['ZONAL', 'MIXED', 'MAN'], default: 0, editor: 2 },
    shadow: { label: 'SHADOW', levels: ['OFF', 'SOME', 'FULL'], default: 0, editor: 2 },
    cover: { label: 'COVER', levels: ['OFF', 'ON'], default: 0, editor: 2 },
    triggers: { label: 'TRIGGERS', bits: ['BACKPASS', 'TOUCHLINE', 'BACK TO GOAL', 'HEAVY TOUCH', 'KEEPER FEET'], default: 0, editor: 2 },
    buildUp: { label: 'BUILD-UP', levels: ['SHORT', 'MIXED', 'LONG'], default: 1, editor: 1 },
    directness: { label: 'DIRECTNESS', levels: ['0', '1', '2', '3', '4'], default: 2, editor: 2 },
    tempo: { label: 'TEMPO', levels: ['SLOW', 'CALM', 'NORMAL', 'QUICK', 'FAST'], default: 2, editor: 1 },
    widthIn: { label: 'WIDTH', levels: ['NARROW', 'NORMAL', 'WIDE'], default: 1, editor: 1 },
    rest: { label: 'REST DEFENCE', levels: ['AUTO', '2', '3', '4', '5'], default: 0, editor: 2 },
    switches: { label: 'SWITCHES', levels: ['FEW', 'NORMAL', 'MANY'], default: 1, editor: 2 },
    crossing: { label: 'CROSSING', levels: ['FEW', 'NORMAL', 'MANY'], default: 1, editor: 2 },
    counter: { label: 'COUNTER', levels: ['OFF', 'ON', 'MAX'], default: 0, editor: 2 },
    fwHold: { label: 'FORWARDS WAIT', levels: ['OFF', 'ON'], default: 0, editor: 2 },
    corners: { label: 'CORNERS', levels: ['TO BOX', 'MIXED', 'SHORT'], default: 1, editor: 2 },
  },
  dutyOrder: ['GK', 'SK', 'CB', 'SW', 'FB', 'WB', 'IFB', 'CM', 'REG', 'BWM', 'B2B', 'IN', 'WM', 'W', 'WPM', 'ST', 'POA', 'TM', 'F9', 'PF'],
  duties: {
    GK: { label: 'KEEPER', group: ['GK'], attrW: { keeping: 1 } },
    SK: { label: 'SWEEPER KEEPER', group: ['GK'], attrW: { keeping: 0.6, speed: 0.25, positioning: 0.15 } },
    CB: { label: 'CENTRE BACK', group: ['DF'], attrW: { tackling: 0.35, positioning: 0.3, heading: 0.2, speed: 0.15 } },
    SW: { label: 'LIBERO', group: ['DF'], attrW: { positioning: 0.35, tackling: 0.25, passing: 0.2, speed: 0.2 } },
    FB: { label: 'FULL BACK', group: ['DF'], attrW: { speed: 0.3, tackling: 0.3, endurance: 0.2, positioning: 0.2 } },
    WB: { label: 'WING BACK', group: ['DF'], attrW: { speed: 0.3, endurance: 0.3, passing: 0.2, dribbling: 0.2 } },
    IFB: { label: 'INVERTED FB', group: ['DF'], attrW: { passing: 0.35, vision: 0.25, tackling: 0.2, positioning: 0.2 } },
    CM: { label: 'CENTRAL MID', group: ['MF'], attrW: { passing: 0.3, vision: 0.2, tackling: 0.2, endurance: 0.2, positioning: 0.1 } },
    REG: { label: 'PLAYMAKER', group: ['MF'], attrW: { passing: 0.4, vision: 0.4, positioning: 0.2 } },
    BWM: { label: 'BALL WINNER', group: ['MF'], attrW: { tackling: 0.4, endurance: 0.3, speed: 0.2, positioning: 0.1 } },
    B2B: { label: 'BOX TO BOX', group: ['MF'], attrW: { endurance: 0.35, speed: 0.2, tackling: 0.15, passing: 0.15, shooting: 0.15 } },
    IN: { label: 'INSIDE MID', group: ['MF'], attrW: { passing: 0.3, dribbling: 0.25, vision: 0.2, shooting: 0.15, endurance: 0.1 } },
    WM: { label: 'WIDE MID', group: ['MF'], attrW: { speed: 0.3, passing: 0.3, endurance: 0.2, dribbling: 0.2 } },
    W: { label: 'WINGER', group: ['MF', 'FW'], attrW: { speed: 0.4, dribbling: 0.4, passing: 0.2 } },
    WPM: { label: 'WIDE PLAYMAKER', group: ['MF'], attrW: { passing: 0.35, vision: 0.35, dribbling: 0.3 } },
    ST: { label: 'STRIKER', group: ['FW'], attrW: { shooting: 0.45, speed: 0.25, positioning: 0.2, heading: 0.1 } },
    POA: { label: 'POACHER', group: ['FW'], attrW: { shooting: 0.5, positioning: 0.35, speed: 0.15 } },
    TM: { label: 'TARGET MAN', group: ['FW'], attrW: { heading: 0.45, shooting: 0.3, tackling: 0.15, passing: 0.1 } },
    F9: { label: 'FALSE NINE', group: ['FW'], attrW: { passing: 0.3, vision: 0.3, dribbling: 0.2, shooting: 0.2 } },
    PF: { label: 'PRESSING FW', group: ['FW'], attrW: { endurance: 0.3, tackling: 0.25, speed: 0.25, shooting: 0.2 } },
  },
  defaultDuty: { GK: 'GK', CB: 'CB', RCB: 'CB', LCB: 'CB', RB: 'FB', LB: 'FB', RWB: 'WB', LWB: 'WB',
    CM: 'CM', RCM: 'CM', LCM: 'CM', RM: 'WM', LM: 'WM', RW: 'W', LW: 'W', ST: 'ST', CF: 'ST' },
  // levels in `keys` order from block on (preset/auto set at makeTacRec); duties: tag → duty
  // ('ST#1' = the first slot with that tag only); formation = suggested (CPU only)
  presets: [
    { id: 'equilibrado', name: 'EQUILIBRADO', desc: 'THE CLASSIC: CHASE THE BALL, KEEP SHAPE', lv: [2, 2, 0, 1, 1, 2, 3, 0, 0, 0, 0, 0, 1, 2, 2, 1, 0, 1, 1, 0, 0, 1], duties: {}, formation: null },
    { id: 'presion-alta', name: 'PRESION ALTA', desc: 'WIN IT HIGH, LINE UP, TRAP', lv: [4, 3, 2, 2, 1, 3, 3, 2, 1, 1, 1, 7, 0, 2, 3, 1, 2, 1, 1, 1, 0, 1], duties: { ST: 'PF', CF: 'PF' }, formation: '4-3-3' },
    { id: 'asfixia', name: 'ASFIXIA', desc: 'MAN TO MAN ALL OVER, NO REST', lv: [4, 4, 2, 2, 1, 4, 3, 2, 2, 1, 1, 7, 1, 3, 4, 1, 1, 1, 1, 2, 0, 1], duties: { 'CM#1': 'BWM', ST: 'PF', CF: 'PF' }, formation: '4-3-3' },
    { id: 'bloque-medio', name: 'BLOQUE MEDIO', desc: 'SHUT THE MIDDLE, PRESS AT HALFWAY', lv: [1, 2, 1, 2, 0, 3, 1, 1, 0, 1, 1, 3, 1, 2, 2, 1, 3, 1, 1, 1, 0, 1], duties: { 'CM#1': 'BWM' }, formation: '4-4-2' },
    { id: 'bloque-bajo', name: 'BLOQUE BAJO Y CONTRA', desc: 'DEFEND THE BOX, BREAK FAST', lv: [0, 2, 1, 2, 0, 1, 0, 0, 1, 1, 1, 2, 2, 3, 4, 1, 3, 1, 1, 2, 1, 0], duties: { 'ST#1': 'POA', CF: 'POA' }, formation: '4-4-2' },
    { id: 'cerrojo', name: 'CERROJO', desc: 'FIVE AT THE BACK, NOTHING THROUGH', lv: [0, 1, 1, 2, 0, 1, 0, 0, 1, 1, 1, 0, 2, 3, 2, 0, 3, 0, 1, 1, 1, 0], duties: { 'CB#1': 'SW' }, formation: '5-3-2' },
    { id: 'posesion', name: 'POSESION', desc: 'SHORT PASSES, 3-2-5, PATIENCE', lv: [3, 3, 0, 2, 1, 2, 2, 2, 0, 1, 1, 1, 0, 2, 3, 2, 2, 2, 1, 0, 0, 2], duties: { RB: 'IFB', CM: 'REG', RCM: 'IN', LCM: 'IN', RW: 'W', LW: 'W' }, formation: '4-3-3' },
    { id: 'juego-directo', name: 'JUEGO DIRECTO', desc: 'LONG BALL TO THE BIG MAN', lv: [2, 2, 0, 1, 1, 2, 2, 0, 0, 0, 0, 1, 2, 3, 3, 1, 0, 1, 2, 1, 0, 0], duties: { 'ST#1': 'TM', CF: 'TM' }, formation: '4-4-2' },
    { id: 'contragolpe', name: 'CONTRAGOLPE', desc: 'SIT MID, FORWARDS WAIT, GO', lv: [1, 1, 1, 2, 0, 2, 1, 0, 0, 1, 1, 6, 2, 3, 3, 1, 3, 1, 1, 2, 1, 1], duties: { 'ST#1': 'POA', CF: 'POA', RM: 'W', LM: 'W' }, formation: '4-4-2' },
    { id: 'ataque-total', name: 'ATAQUE TOTAL', desc: 'EVERYONE FORWARD', lv: [4, 4, 0, 0, 2, 3, 3, 1, 1, 0, 0, 1, 1, 3, 4, 2, 1, 2, 2, 2, 0, 1], duties: { RB: 'WB', LB: 'WB', 'ST#1': 'TM', CF: 'TM' }, formation: '3-5-2' },
  ],
});

/** English menu names of the presets by id (D-U5-fix-front-1); unknown ids keep the data name. */
export const PRESET_EN = Object.freeze({
  equilibrado: 'BALANCED', 'presion-alta': 'HIGH PRESS', asfixia: 'SMOTHER', 'bloque-medio': 'MID BLOCK',
  'bloque-bajo': 'LOW BLOCK', cerrojo: 'PARK THE BUS', posesion: 'POSSESSION', 'juego-directo': 'DIRECT PLAY',
  contragolpe: 'COUNTER ATTACK', 'ataque-total': 'TOTAL ATTACK',
});

/** Words for axes whose data levels are numbers (D-U5-front-4). */
const LEVEL_WORDS = { tempo: ['SLOW', 'CALM', 'NORMAL', 'QUICK', 'FAST'], directness: ['PATIENT', 'CAREFUL', 'NORMAL', 'DIRECT', 'VERY DIRECT'] };
/** The 8 controls of the first TACTIC tab (tactics.md §7.2) + AUTO ADJUST. */
export const CONTROLS = ['block', 'lineMode', 'press', 'pressZone', 'afterLoss', 'buildUp', 'tempo', 'widthIn'];
/** BUILD-UP control = buildUp + directness (§7.2). */
const BUILD = [[0, 1], [1, 2], [2, 4]];
export const PERSONAL = 255;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Tactics data in use: T.tactics (GAME's attachTactics / raw json) or FALLBACK. */
function dataOf(T) {
  const d = T?.tactics;
  return d && Array.isArray(d.keys) && d.axes && Array.isArray(d.presets) ? d : FALLBACK;
}

/** Preset levels as { axis: level } (FALLBACK's `lv` array or the real json's `levels`). */
function presetLevels(D, p) {
  const out = {};
  for (const k of D.keys) if (k !== 'preset' && k !== 'auto') out[k] = D.axes[k]?.default ?? 0;
  if (Array.isArray(p?.lv)) D.keys.slice(2).forEach((k, i) => { if (p.lv[i] != null) out[k] = p.lv[i]; });
  else if (p?.levels) for (const [k, v] of Object.entries(p.levels)) if (typeof v === 'number' && k in out) out[k] = v;
  return out;
}

function nLevels(D, k) {
  const a = D.axes[k];
  if (!a) return 1;
  if (a.bits) return 1 << a.bits.length;
  return a.levels?.length || 1;
}

/** Positions (formation slot tags) → group GK/DF/MF/FW; from the slot role. */
function slotsOf(T, form) {
  const F = T?.formations || {};
  return (F[form] || F['4-4-2'] || Object.values(F)[0])?.slots || [];
}

/** All attributes of a player (missing = 5, tactics.md §5.5 DEFAULT_ATTR). */
export function attrOf(p, k) { const v = p?.[k]; return typeof v === 'number' ? v : 5; }

/** Starters in the sim's order GK/DF/MF/FW (hud.startersOf / state.startersOf). */
function startersOf(team) {
  const st = (team?.players || []).filter((p) => p.starter);
  const by = (pos) => st.filter((p) => p.pos === pos);
  return [...by('GK'), ...by('DF'), ...by('MF'), ...by('FW')].slice(0, 11);
}

/**
 * Build the api object for T from a GAME tactics module (or null). Functions the module
 * exports win; the rest use the local implementation over dataOf(T).
 */
export function wrapApi(T, mod = null) {
  const D = () => dataOf(T);
  const has = (name) => mod && typeof mod[name] === 'function';
  const api = {
    real: !!mod,
    get data() { return D(); },
    get keys() { return D().keys; },
    axis(k) { return D().axes[k] || { label: k.toUpperCase(), levels: ['-'], default: 0 }; },
    nLevels(k) { return nLevels(D(), k); },
    levelName(k, v) {
      const a = D().axes[k];
      if (!a) return String(v);
      if (a.bits) { const on = a.bits.filter((_, i) => v & (1 << i)); return on.length ? on.join('+') : 'NONE'; }
      const name = a.levels?.[v] ?? String(v);
      // menu wording for levels the data names by number (tactics.md §1.2: tempo 0 SLOW · 1 · 2 · 3 · 4 FAST)
      return /^[0-9]+$/.test(name) && LEVEL_WORDS[k] ? LEVEL_WORDS[k][v] ?? name : name;
    },
    dutyOrder() { return D().dutyOrder; },
    duty(idx) { const id = D().dutyOrder[idx]; return id ? { id, ...(D().duties[id] || {}) } : null; },
    dutyIndex(id) { return D().dutyOrder.indexOf(id); },

    /** Presets with the English menu name (D-U5-fix-front-1: data ids/names stay Spanish). */
    presetList() {
      const l = has('presetList') ? mod.presetList(T) : D().presets.map((p, index) => ({ id: p.id, name: p.name, desc: p.desc, index }));
      return l.map((p) => (PRESET_EN[p.id] ? { ...p, dataName: p.name, name: PRESET_EN[p.id] } : p));
    },
    presetName(i) { return i === PERSONAL ? 'PERSONAL' : (api.presetList()[i]?.name ?? 'PERSONAL'); },
    presetFormation(i) { return D().presets[i]?.formation ?? null; },

    /** TacRec of a preset (+ overrides { axis: level }). */
    makeTacRec(preset, overrides = null) {
      if (has('makeTacRec')) return mod.makeTacRec(T, preset, overrides || undefined);
      const d = D(), idx = typeof preset === 'number' ? preset : Math.max(0, d.presets.findIndex((p) => p.id === preset));
      const lv = presetLevels(d, d.presets[idx]);
      const rec = {};
      for (const k of d.keys) rec[k] = k === 'preset' ? idx : k === 'auto' ? 0 : lv[k];
      if (overrides) for (const [k, v] of Object.entries(overrides)) if (k in rec) rec[k] = v;
      return rec;
    },

    /** Duty index per formation slot: default by tag, then the preset's duties where the group fits. */
    dutiesFor(form, preset = null) {
      const d = D();
      if (has('dutiesFor')) {
        const byTag = preset != null && has('getPreset') ? mod.getPreset(T, preset)?.duty : undefined;
        return mod.dutiesFor(T, form, byTag);
      }
      const slots = slotsOf(T, form), pd = preset != null ? (d.presets[preset]?.duties || {}) : {};
      const used = {};
      return slots.map((s) => {
        let id = d.defaultDuty[s.tag] || (s.role === 'GK' ? 'GK' : s.role === 'DF' ? 'CB' : s.role === 'MF' ? 'CM' : 'ST');
        const one = pd[`${s.tag}#1`];
        const want = pd[s.tag] || (one && !used[s.tag] ? one : null);
        used[s.tag] = true;
        if (want && (d.duties[want]?.group || []).includes(s.role)) id = want;
        return d.dutyOrder.indexOf(id);
      });
    },

    /** Duties allowed in a slot role (group rule §1.3). */
    dutiesForRole(role) {
      const d = D();
      return d.dutyOrder.map((id, i) => ({ id, i })).filter(({ id }) => (d.duties[id]?.group || []).includes(role)).map((x) => x.i);
    },

    validateTac(rec, duty) {
      if (has('validateTac')) return mod.validateTac(T, rec, duty);
      const d = D();
      if (!rec || typeof rec !== 'object') return false;
      for (const k of d.keys) {
        const v = rec[k];
        if (!Number.isInteger(v)) return false;
        if (k === 'preset') { if (!(v === PERSONAL || (v >= 0 && v < d.presets.length))) return false; continue; }
        if (k === 'auto') { if (v !== 0 && v !== 1) return false; continue; }
        if (v < 0 || v >= nLevels(d, k)) return false;
      }
      if (duty != null && !(Array.isArray(duty) && duty.length === 11 && duty.every((x) => Number.isInteger(x) && x >= 0 && x < d.dutyOrder.length))) return false;
      return true;
    },
    encodeTac(rec) { return has('encodeTac') ? mod.encodeTac(rec) : D().keys.map((k) => rec[k] | 0); },
    decodeTac(arr) {
      if (has('decodeTac')) return mod.decodeTac(arr);
      const rec = {}; D().keys.forEach((k, i) => { rec[k] = arr?.[i] | 0; }); return rec;
    },

    roleSuitability(player, dutyIdx) {
      const id = D().dutyOrder[dutyIdx];
      if (has('roleSuitability')) { try { return mod.roleSuitability(player, id, T); } catch { /* fall through */ } }
      const du = D().duties[id];
      if (!du || !player) return 0;
      let s = 0;
      for (const [k, w] of Object.entries(du.attrW || {})) s += w * attrOf(player, k);
      s *= 10;
      const grp = player.pos === 'GK' ? 'GK' : player.pos;
      if (!(du.group || []).includes(grp)) s *= 0.6;
      return Math.round(clamp(s, 0, 100));
    },

    /** Team profile (§5.4) from the 11 players in slot order. */
    teamProfile(team, lineup, form) {
      if (has('teamProfile')) { try { return mod.teamProfile(team, lineup, form, T); } catch { /* fall through */ } }
      const xi = playersOf(team, lineup);
      const slots = slotsOf(T, form);
      const grp = (pred) => xi.filter((p, k) => p && pred(slots[k] || {}, p));
      const avg = (list, a) => (list.length ? list.reduce((s, p) => s + attrOf(p, a), 0) / list.length : 5);
      const isCB = (s) => /CB/.test(s.tag || '');
      const isFBW = (s) => /^(R|L)(B|WB)$/.test(s.tag || '');
      const DF = grp((s) => s.role === 'DF'), MF = grp((s) => s.role === 'MF'), FW = grp((s) => s.role === 'FW');
      const MFW = MF.concat(FW), CB = grp(isCB), FBW = grp(isFBW), GK = xi[0] || null;
      const WFW = FW.concat(grp((s) => /^(RW|LW|RM|LM)$/.test(s.tag || '')));
      const DM = DF.concat(MF);
      const r1 = (v) => Math.round(v * 10) / 10;
      const prof = {
        line: r1(0.45 * avg(CB, 'speed') + 0.2 * avg(DF, 'positioning') + 0.2 * avg(FBW, 'speed') + 0.15 * attrOf(GK, 'speed')),
        press: r1(0.35 * avg(MFW, 'endurance') + 0.25 * avg(MFW, 'speed') + 0.25 * avg(MFW, 'tackling') + 0.15 * avg(DF, 'endurance')),
        poss: r1(0.35 * avg(DM, 'passing') + 0.25 * avg(MF, 'vision') + 0.2 * avg(MFW, 'dribbling') + 0.2 * avg(CB, 'passing')),
        low: r1(0.35 * avg(DF, 'tackling') + 0.25 * avg(DF, 'positioning') + 0.25 * avg(CB, 'heading') + 0.15 * attrOf(GK, 'keeping')),
        counter: r1(0.5 * avg(WFW, 'speed') + 0.25 * avg(MF, 'vision') + 0.25 * avg(FW, 'dribbling')),
        aerial: r1(0.6 * Math.max(0, ...FW.map((p) => attrOf(p, 'heading'))) + 0.4 * avg(DF, 'heading')),
      };
      prof.avgEndurance = r1(avg(xi.slice(1).filter(Boolean), 'endurance'));
      // the starter who lowers each index most (its key attribute)
      const KEY = { line: ['speed', CB.concat(FBW)], press: ['endurance', MFW], poss: ['passing', DM], low: ['tackling', DF], counter: ['speed', WFW], aerial: ['heading', FW.concat(DF)] };
      prof.limits = {};
      for (const [ix, [a, list]] of Object.entries(KEY)) {
        let best = null;
        for (const p of list) if (!best || attrOf(p, a) < attrOf(best, a)) best = p;
        if (best) prof.limits[ix] = { num: best.num, short: best.shortAscii || best.short || '', attr: a, v: attrOf(best, a) };
      }
      return prof;
    },

    /** Fit of a tactic to a profile (§5.4): { fit 0..100, limit }. */
    tacticFit(profile, rec) {
      if (has('tacticFit')) { try { return mod.tacticFit(T, profile, rec); } catch { /* fall through */ } }
      const want = [];
      if (rec.block >= 3 || rec.lineMode === 2) want.push('line');
      if (rec.press >= 3 || rec.afterLoss >= 1) want.push('press');
      if (rec.buildUp === 0 || rec.directness <= 1) want.push('poss');
      if (rec.block <= 1) want.push('low');
      if (rec.counter >= 1 || rec.fwHold) want.push('counter');
      if (rec.crossing === 2) want.push('aerial');
      let s = 0, worst = null;
      for (const ix of want) {
        s += profile[ix] - 6;
        if (!worst || profile[ix] < profile[worst]) worst = ix;
      }
      const fit = want.length ? Math.round(clamp(50 + 10 * s / Math.max(1, want.length) * 1.5, 0, 100)) : 75;
      const limit = worst && profile.limits?.[worst] ? { ...profile.limits[worst], index: worst } : null;
      return { fit, limit };
    },

    /** 11 shirt numbers by slot: the starters (sim order), or AUTO by role suitability (greedy). */
    defaultLineup(team, form, bySuitability = false, duty = null) {
      if (has('defaultLineup')) { try { return mod.defaultLineup(team, form, T, { bySuitability }); } catch { /* fall through */ } }
      if (!bySuitability) return startersOf(team).map((p) => p.num);
      const slots = slotsOf(T, form), du = duty || api.dutiesFor(form);
      const pool = (team?.players || []).slice(), out = [];
      for (let k = 0; k < slots.length; k++) {
        let bi = -1, bs = -1;
        for (let j = 0; j < pool.length; j++) {
          const p = pool[j];
          if ((slots[k].role === 'GK') !== (p.pos === 'GK')) continue;
          const s = api.roleSuitability(p, du[k]);
          if (s > bs) { bs = s; bi = j; }
        }
        if (bi < 0) bi = 0;
        out.push(pool[bi].num); pool.splice(bi, 1);
      }
      return out;
    },

    /** CPU tactic (§6): GAME's autoTactic, else EQUILIBRADO with the team's formation. */
    autoTactic(team, opp, o = {}) {
      if (has('autoTactic')) {
        try {
          const norms = has('leagueNorms') && o.teamsJson ? mod.leagueNorms(T, o.teamsJson) : undefined;
          const r = mod.autoTactic(T, team, opp, { ...o, norms });
          if (r && r.rec) return r;
        } catch (e) { console.warn('autoTactic', e); }
      }
      const form = team?.formation || '4-4-2', rec = api.makeTacRec(0);
      rec.auto = 1;
      return { rec, duty: api.dutiesFor(form, 0), formation: form, why: 'default' };
    },

    /** Units of an attribute value ("9.5 M/S"); '' when unknown. ASCII only (5×7 font). */
    attrUnits(key, v) {
      let s = '';
      if (has('attrUnits')) { try { s = mod.attrUnits(T, key, v) || ''; } catch { s = ''; } }
      else {
        const top = T?.gameplay?.player?.maxSpeed_mps ?? 8.5;
        if (key === 'speed') s = `${(top * (0.85 + 0.03 * v)).toFixed(1)} M/S`;
        else if (key === 'passing') s = `AIM ${(2.4 * (1.5 - 0.1 * v) / 1.0).toFixed(1)} DEG`;
        else if (key === 'endurance') s = `${Math.round(-10 * (1.5 - 0.1 * v))}% AT 90'`;
      }
      return String(s).replace(/±/g, '+-').replace(/°/g, ' DEG').replace(/[^\x20-\x7e]/g, '').toUpperCase();
    },

    /** Duties of team t in a live state, 255 (= slot default) resolved (pause screen). */
    resolveDuty(state, t) {
      if (has('resolveDuty')) { try { return mod.resolveDuty(T, state, t); } catch { /* fall through */ } }
      const def = api.dutiesFor(state.form?.[t]);
      return Array.from(state.duty?.[t] || def, (d, k) => (d === 255 || d == null ? def[k] : d));
    },

    /** BUILD-UP control value 0..2 from a rec (SHORT/MIXED/DIRECT), and its axes. */
    buildOf(rec) { const i = BUILD.findIndex(([b, d]) => rec.buildUp === b && rec.directness === d); return i >= 0 ? i : clamp(rec.buildUp, 0, 2); },
    setBuild(rec, i) { rec.buildUp = BUILD[i][0]; rec.directness = BUILD[i][1]; },

    /** Offline mid-match change, applied between two sim steps (GAME's applyTacticChange). */
    applyChange(state, team, change) {
      if (has('applyTacticChange')) { mod.applyTacticChange(T, state, team, change); return true; }
      // contract fields only (state.tac / state.duty, §9.2); without GAME's module the sim
      // ignores them, but the screen and the next keyframe see the choice
      if (Array.isArray(state.tac) && change.rec) Object.assign(state.tac[team], change.rec);
      if (Array.isArray(state.duty) && change.duty) for (let k = 0; k < 11; k++) state.duty[team][k] = change.duty[k];
      return false;
    },
  };
  return api;
}

/** Players (team.players objects) of a lineup of shirt numbers; null → starters. */
export function playersOf(team, lineup) {
  if (!lineup) return startersOf(team);
  const byNum = new Map((team?.players || []).map((p) => [p.num, p]));
  return lineup.map((n) => byNum.get(n) || null);
}

/**
 * Browser/scene loader: data/tactics.json into T.tactics (GAME's attachTactics when its module
 * is there) and the module itself. Both are optional (D-U5-front-1): missing → FALLBACK.
 */
export async function loadTacticsApi(T, { fetchJson = null, importer = null } = {}) {
  let mod = null;
  try { mod = importer ? await importer() : null; } catch { mod = null; }
  if (mod && typeof mod.attachTactics !== 'function' && typeof mod.presetList !== 'function') mod = null;
  if (!T.tactics && fetchJson) {
    try {
      const json = await fetchJson('data/tactics.json');
      if (json) {
        if (mod?.attachTactics) mod.attachTactics(T, json);
        else T.tactics = json;
      }
    } catch { /* no tactics.json yet: FALLBACK */ }
  }
  return wrapApi(T, mod);
}
