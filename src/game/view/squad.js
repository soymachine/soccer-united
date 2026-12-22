// squad.js — the SQUAD / TACTIC screen (docs/design/tactics.md §7.1–7.2; U5-front, redesigned
// in U6-front, D-U6-front-1). Before a match (after CHOOSE TEAMS) each human side picks its
// starters, each starter's role (duty) and personal orders, the formation and the team tactic;
// in the pause menu the same screen opens on TACTIC, and SQUAD makes substitutions (limited,
// GAME's rule) and position swaps.
//
// SQUAD: the list on the left (starters, bench), a pitch board on the right with every
// starter's shirt (kit colour + number), name and role at his formation slot, and the
// selected player's 10 stats below. Drag & drop (mouse / touch) a player onto another:
// starter ↔ starter swaps positions, bench → starter (or starter → bench) substitutes; the
// targets show the new role fit (green better, red worse). Keyboard / pad: FIRE picks, ▲▼
// moves the target (same preview), FIRE drops, BACK cancels.
// TACTIC: the team settings on the left, the same board with the defensive line and the
// press zone; PLAYER ORDERS (or a tap on a shirt) selects a player: his role and his
// instructions (owner item 2, GAME's data) in the panel below.
//
// Drawn into the indexed HUD layer (320×256 layout, 5×7 font + the 3×5 board font); input =
// menu nav events (up down left right fire back pause tap tabPrev tabNext auto + U6 pointer
// pdown pmove pup pcancel).
//
//   const sq = createSquad({ T, api, env });          // api = view/tactics-api.js wrapApi
//   sq.open({ team, side, label, mode: 'pre'|'pause', form, lineup, duty, inst, rec, offside,
//             kit, cpu, energy: (k) => 0..1 | null, subs: { max, left } | null,
//             lock: (num) => 'OFF' | 'RED' | null, fixed: (num) => bool (U17 J2: the single player, never subbed off),
//             onDone(res), onBack(res|null) });  // BACK in the pause passes the pending result (applied, not dropped)
//   res = { form, lineup, duty, rec, inst, changes: [{ kind: 'swap', a, b } | { kind: 'sub', out, in }] }  (shirt numbers, in order)
//   sq.handle(ev) → true when taken;  sq.draw(L);  sq.tab ('squad' | 'tactic')
//
// Presentation only (menus): allocations are fine here (never per sim tick).

import { makeZones, hasZones, hasSpots, ZP, validateZones, upgradeZones } from '../zones.js';   // U66
import { r100 } from '../r100.js';   // U65: ratings shown 1-100
import { drawText, drawTextC, drawTextR, fillRect, strokeRect, panel } from '../../engine/render/font.js';
import { drawSmall, drawSmallC, foldAscii } from '../../engine/render/font3x5.js';
import { hexToRgb } from '../../engine/math/oklab.js';
import { ATTRS, ATTR_SHORT, AI_ONLY, CONTROLS, PERSONAL, attrOf, playersOf } from './tactics-api.js';
import { BOARD, slotPos, drawBoardPitch, drawToken, tokenAt, nameRoom, ringShirt, smallWidth } from './board.js';

const W = 4, G = 8, R = 9, BLACK = 3, PANEL = 7;
// ---- SQUAD tab geometry (list on the left, board on the right) ----
const LS = { x0: 2, x1: 170, num: 15, name: 19, nameCh: 11, role: 91, ovr: 131, fit: 156, head: 18, row0: 28, rowH: 9, benchHead: 129, bench0: 139, benchVis: 5 };
const BENCH_ORD = { GK: 0, DF: 1, MF: 2, FW: 3 };
const PANEL_Y = 188;          // detail panel (stats / orders) under the separator at PANEL_Y - 2
// ---- TACTIC tab geometry ----
const TC = { label: 6, la: 68, val: 76, ra: 140, raPreset: 166, pips: 148 };
const TROWS = ['preset', 'formation', ...CONTROLS, 'auto', 'players', 'play'];
const TROW_Y = [20, 40, 51, 62, 73, 84, 95, 106, 117, 128, 139, 150, 161];
const CTRL_LABEL = { preset: 'PRESET', formation: 'FORMATION', block: 'BLOCK', lineMode: 'LINE', press: 'PRESS', pressZone: 'PRESS AT',
  afterLoss: 'AFTER LOSS', buildUp: 'BUILD-UP', tempo: 'TEMPO', widthIn: 'WIDTH', auto: 'AUTO ADJ', players: 'PLAYER ORDERS' };
const BUILD_NAMES = ['SHORT', 'MIXED', 'DIRECT'];
/** One or two lines of help per TACTIC row (shown in the panel below; ASCII, ≤ 52 chars). */
const HELP = {
  preset: ['A WHOLE TACTIC. CHANGE ANY ROW AND IT IS PERSONAL', 'CPU TEAMS PICK ONE FROM THEIR PLAYERS'],
  formation: ['SHAPE WITHOUT THE BALL. ROLES FOLLOW THE SLOTS', 'ROLE + ORDERS: PLAYER ORDERS OR TAP A SHIRT'],
  block: ['HOW HIGH THE TEAM DEFENDS WITHOUT THE BALL', 'RED LINE ON THE BOARD = YOUR BACK LINE'],
  lineMode: ['HOLD: FOLLOW THE BALL  DROP: BACK OFF A FREE', 'PASSER  TRAP: STEP UP TO CATCH THEM OFFSIDE'],
  press: ['HOW MANY CLOSE THE CARRIER AND HOW HARD', 'MORE PRESS = MORE FOULS AND MORE TIRED LEGS'],
  pressZone: ['WHERE THE TEAM STARTS TO PRESS THE CARRIER', 'DOTTED AREA ON THE BOARD = PRESS ZONE'],
  afterLoss: ['AFTER LOSING THE BALL: REGROUP, OR PRESS', 'HARD FOR 3 OR 5 SECONDS (COUNTER-PRESS)'],
  buildUp: ['SHORT: PASS IT OUT FROM THE BACK', 'DIRECT: LONG BALLS FORWARD, FEW BACK PASSES'],
  tempo: ['HOW FAST THE CARRIER DECIDES AND MATES RUN', ''],
  widthIn: ['HOW WIDE THE TEAM SPREADS WITH THE BALL', ''],
  auto: ['ON: THE TACTIC CHANGES WITH SCORE AND TIME', '(PROTECT A LEAD, CHASE THE GAME)'],
  players: ['EACH PLAYER: HIS ROLE AND HIS OWN ORDERS', 'E.G. A FULL-BACK WHO OVERLAPS OR STAYS BACK'],
  play: ['', ''],
};
/** Profile index labels (§5.4). */
const IDX_LAB = { line: 'LINE', press: 'PRESS', poss: 'POSS', low: 'LOW', counter: 'CNT', aerial: 'AIR' };
/**
 * U5b (D-U5b-front-3): the full word of every stat abbreviation, written in the selected
 * player's panel, and what the two AI ONLY stats steer.
 */
export const ATTR_WORD = { speed: 'SPEED', shooting: 'SHOOTING', passing: 'PASSING', tackling: 'TACKLING', keeping: 'KEEPING',
  endurance: 'ENDURANCE', positioning: 'POSITION', vision: 'VISION', heading: 'HEADING', dribbling: 'DRIBBLING' };
export const AI_ONLY_USE = { positioning: 'AI LINE+MARK', vision: 'AI PASS PICK' };
/** Legend under the SQUAD panel: the column titles that are not stats. */
export const SQUAD_LEGEND = { pick: 'OVR=BEST ROLE  FIT=IN HIS ROLE  POS/VIS=AI ONLY', pause: 'OVR=BEST ROLE  NRG=ENERGY LEFT  POS/VIS=AI ONLY' };
/** Bright green for "better" (fit previews); registered in the palette through env.ink. */
export const GREEN_RGB = [64, 208, 64];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const upName0 = (p) => foldAscii(p?.shortAscii || p?.short || p?.name || '').toUpperCase();
/**
 * U6-fix: display names that tell apart players sharing a short name (imported squads: two
 * ZANETTI → J.ZANETTI / P.ZANETTI; same initial too → the shirt number) — num → name.
 */
export function distinctNames(players) {
  const out = new Map(), by = new Map();
  for (const p of players || []) { const n = upName0(p); if (!by.has(n)) by.set(n, []); by.get(n).push(p); }
  for (const [n, ps] of by) {
    if (ps.length < 2) { for (const p of ps) out.set(p.num, n); continue; }
    const ini = ps.map((p) => foldAscii(String(p.name || '').trim()).toUpperCase()[0] || '');
    ps.forEach((p, i) => out.set(p.num, ini[i] && ini.indexOf(ini[i]) === ini.lastIndexOf(ini[i]) ? `${ini[i]}.${n}` : `${n}${p.num}`));
  }
  return out;
}

/** Arrow direction an instruction option suggests on the board (non-default options only). */
function optDir(id) {
  const s = String(id || '').toLowerCase();
  if (/behind|overlap|forward|late|box|bomb|attack|join|push|step/.test(s)) return 'up';
  if (/back|deep|drop|stay|cover|line/.test(s)) return 'down';
  if (/inside|invert|cut|narrow|tuck/.test(s)) return 'in';
  if (/wide|hug|drift|touch/.test(s)) return 'out';
  if (/press|tight|mark/.test(s)) return 'dot';
  return 'dot';
}

export function createSquad({ T, api, env = {} }) {
  const upName = (p) => o?.names?.get(p?.num) ?? upName0(p);
  const sq = { tab: 'tactic', sel: 0, tsel: 0, pick: -1, msg: '', msgT: -1e9, t: 0, focus: 'rows', psel: -1, isel: 0, bscroll: 0, drag: null };
  let o = null;               // open config + working copy
  let lastTap = { tab: '', row: -1, t: -1e9 };
  let swallowTap = false;
  const U = () => env.ui?.() || [W, W];
  const ui = () => U()[o?.side] ?? W;
  const inkCache = new Map();
  const ink = (rgb, fb) => { const k = rgb.join(','); try { const i = env.ink?.(rgb); if (i >= 0) return i; } catch { /* palette full */ } return inkCache.get(k) ?? fb; };
  const GREEN = () => ink(GREEN_RGB, ui());
  const keyset = () => {
    const d = env.lastDevice?.();
    return d === 'key' ? { ok: 'ENTER', back: 'ESC', tab: 'Q/E', auto: 'Y', play: 'P' }
      : d === 'touch' ? { ok: 'TAP', back: 'BACK', tab: 'TAP TAB', auto: 'AUTO', play: 'PLAY' }
        : { ok: 'A', back: 'B', tab: 'LB/RB', auto: 'Y', play: 'START' };
  };
  const formations = () => {
    const av = T.ai?.formations?.available;
    return Array.isArray(av) && av.length ? av : Object.keys(T.formations || { '4-4-2': 1 });
  };
  const slots = () => ((T.formations || {})[o.form] || (T.formations || {})['4-4-2'] || { slots: [] }).slots;

  // ---- open / result ----
  function open(cfg) {
    o = {
      ...cfg,
      form: cfg.form || cfg.team?.formation || '4-4-2',
      lineup: (cfg.lineup || api.defaultLineup(cfg.team, cfg.form)).slice(),
      rec: { ...(cfg.rec || api.makeTacRec(0)) },
      changes: [],
    };
    o.lineup0 = o.lineup.slice();
    o.duty = (cfg.duty || api.dutiesFor(o.form, o.rec.preset !== PERSONAL ? o.rec.preset : null)).slice();
    o.inst = Array.from(cfg.inst && cfg.inst.length === 11 ? cfg.inst : api.instDefault(), (b) => b | 0);
    o.zones = makeZones(cfg.zones);        // U66: drawn spots and zones (game/zones.js; view/tac-board.js edits them)
    o.subsLeft = cfg.subs ? cfg.subs.left : Infinity;
    o.names = distinctNames(cfg.team?.players);
    o.offLocal = new Set();                // U6-fix: subbed off in THIS visit (the sim does not know yet: no re-entry)
    if (!o.offside && o.rec.lineMode === 2) o.rec.lineMode = 1;
    sq.tab = cfg.tab || (cfg.mode === 'pause' ? 'tactic' : 'squad');
    sq.sel = 0; sq.tsel = 0; sq.pick = -1; sq.msg = ''; sq.focus = 'rows'; sq.psel = -1; sq.isel = 0; sq.bscroll = 0; sq.drag = null;
    refresh();
    o.sig0 = sig();
  }
  /** Signature of everything the screen edits (dirty check for BACK in the pause). */
  function sig() { return JSON.stringify([o.form, o.lineup, o.duty, o.rec, o.inst, o.zones]); }
  function dirty() { return o.changes.length > 0 || sig() !== o.sig0; }
  /** BACK: in the pause, pending changes are APPLIED (the screen already showed them), not dropped. */
  function leave() {
    if (pause() && dirty()) { o.onBack?.(result()); return; }
    o.onBack?.(null);
  }
  /** Lock of a player in the pause: the sim's (RED / OFF) or subbed off earlier in this visit. */
  function lockOf(p) {
    if (!p) return null;
    if (!pause()) return o.cupCond ? o.lock?.(p.num) || null : null;   // U15: cup injuries (INJ) before the match
    return o.lock?.(p.num) || (o.offLocal?.has(p.num) ? 'OFF' : null);
  }
  function result() {
    return { form: o.form, lineup: o.lineup.slice(), duty: o.duty.slice(), rec: { ...o.rec }, inst: o.inst.slice(), zones: o.zones.slice(), changes: o.changes.slice() };
  }

  // derived (recomputed on change): players by slot, bench, profile, fit, suitabilities, CPU line
  let xi = [], bench = [], prof = null, fit = null, suit = [];
  function refresh() {
    xi = playersOf(o.team, o.lineup);
    const inXI = new Set(o.lineup);
    // 23-man squads: the 12 on the bench grouped GK, DF, MF, FW, then by shirt number (teams.js benchOf's order)
    bench = (o.team?.players || []).filter((p) => !inXI.has(p.num)).sort((a, b) => (BENCH_ORD[a.pos] ?? 4) - (BENCH_ORD[b.pos] ?? 4) || a.num - b.num);
    prof = api.teamProfile(o.team, o.lineup, o.form);
    fit = api.tacticFit(prof, o.rec);
    suit = xi.map((p, k) => (p ? api.roleSuitability(p, o.duty[k]) : 0));
    o.cpuInfo = o.cpu?.refresh ? o.cpu.refresh(result()) : o.cpu;
  }
  function flash(s) { sq.msg = s; sq.msgT = sq.t; sq.msgN = (sq.msgN | 0) + 1; }   // U21 S: msgN = toasts of the v2 screen

  // ---- edits (TACTIC) ----
  function personal() { if (o.rec.preset !== PERSONAL) o.rec.preset = PERSONAL; }
  function stepPreset(d) {
    const list = api.presetList(), n = list.length;
    const cur = o.rec.preset === PERSONAL ? (d > 0 ? -1 : 0) : o.rec.preset;
    const i = (cur + d + n) % n;
    const auto = o.rec.auto;
    o.rec = api.makeTacRec(i); o.rec.auto = auto;
    if (!o.offside && o.rec.lineMode === 2) o.rec.lineMode = 1;    // no trap without the offside rule
    o.duty = api.dutiesFor(o.form, i);
    dropBadInstr();
  }
  function stepFormation(d) {
    const list = formations(), n = list.length;
    const i = (list.indexOf(o.form) + d + n) % n;
    o.form = list[i];
    if (hasSpots(o.zones)) { for (let k = 0; k < ZP; k++) o.zones[k] = 0; flash('NEW FORMATION: THE DRAWN POSITIONS ARE CLEARED'); }   // U66: they were the old slots'
    o.duty = api.dutiesFor(o.form, o.rec.preset !== PERSONAL ? o.rec.preset : null);
    dropBadInstr();
  }
  /** Orders a slot's new group does not have go back to DEFAULT (formation change). */
  function dropBadInstr() {
    for (let k = 0; k < 11; k++) {
      const gs = api.instGroups(o.form, k);
      for (const key of ['move', 'press', 'mark']) {
        const g = gs.find((x) => x.key === key), v = api.instGet(o.inst[k], key);
        if (v && (!g || v >= g.opts.length)) o.inst[k] = api.instSet(o.inst[k], key, 0);
      }
    }
  }
  /** U66: put a whole tactic on (view/tac-board.js MY TACTICS): { form, rec, duty, inst, zones }; false = not valid here. */
  function loadTactic(t) {
    if (!t || !formations().includes(t.form) || !api.validateTac(t.rec, t.duty) || !validateZones(t.zones)) return false;
    o.form = t.form;
    o.rec = { ...t.rec };
    if (!o.offside && o.rec.lineMode === 2) o.rec.lineMode = 1;
    o.duty = t.duty.slice();
    o.inst = api.validateInst(t.form, t.inst) ? t.inst.slice() : api.instDefault();
    o.zones = t.zones.slice();
    dropBadInstr();
    refresh();
    return true;
  }
  function stepAxis(k, d) {
    if (k === 'buildUp') {
      const v = clamp(api.buildOf(o.rec) + d, 0, 2);
      if (v === api.buildOf(o.rec)) return;
      api.setBuild(o.rec, v); personal(); return;
    }
    const n = api.nLevels(k);
    let v = clamp(o.rec[k] + d, 0, n - 1);
    if (k === 'lineMode' && v === 2 && !o.offside) { flash('TRAP NEEDS OFFSIDE ON (OPTIONS)'); v = 1; }
    if (v === o.rec[k]) return;
    o.rec[k] = v; personal();
  }
  function tacticChange(row, d) {
    const key = TROWS[row];
    if (key === 'preset') stepPreset(d);
    else if (key === 'formation') stepFormation(d);
    else if (key === 'auto') o.rec.auto = o.rec.auto ? 0 : 1;
    else if (key === 'play' || key === 'players') return;
    else stepAxis(key, d);
    refresh();
  }

  // ---- edits (SQUAD): rows 0..10 = slots, 11.. = bench ----
  function squadRows() { return 11 + bench.length; }
  function playerAtRow(r) { return r < 11 ? xi[r] : bench[r - 11]; }
  const pause = () => o.mode === 'pause';
  /** Why a move a → b is refused ('' = allowed). */
  function moveWhy(a, b) {
    if (a === b || a < 0 || b < 0) return 'SAME PLAYER';
    if (a >= 11 && b >= 11) return 'DROP ON A STARTER';
    const pa = playerAtRow(a), pb = playerAtRow(b);
    if (!pa || !pb) return 'NO PLAYER';
    // U15: an injured cup player cannot go into the XI
    for (const [row, p] of [[a, pb], [b, pa]]) { const l = row < 11 ? lockOf(p) : null; if (l === 'INJ' || l === 'BAN') return `${upName(p)} IS ${l === 'INJ' ? 'INJURED' : 'BANNED (RED CARD)'}`; }
    // U17 J2 (D-U17-J2-7): single-player mode — the human's footballer is never subbed off (o.fixed(num))
    if (pause() && (a >= 11 || b >= 11) && o.fixed) for (const p of [pa, pb]) if (o.fixed(p.num)) return 'YOU PLAY THE WHOLE MATCH';
    if (pause()) {
      for (const p of [pa, pb]) { const l = lockOf(p); if (l === 'RED') return `${upName(p)} WAS SENT OFF`; if (l === 'OFF') return `${upName(p)} ALREADY SUBBED OFF`; }
      if ((a >= 11 || b >= 11) && o.subsLeft <= 0) return 'NO SUBSTITUTIONS LEFT';
    }
    // in a match the keeper's slot takes a keeper only (and a keeper plays nowhere else)
    if (pause()) {
      const S = slots(), into = (k, p) => k < 11 && (S[k]?.role === 'GK') !== (p.pos === 'GK');
      if (into(a, pb) || into(b, pa)) return 'KEEPER FOR KEEPER IN A MATCH';
    }
    return '';
  }
  /** New fits of the slots a move touches: [{ k, old, now }] (empty when refused). */
  function moveFits(a, b) {
    if (moveWhy(a, b)) return [];
    const pa = playerAtRow(a), pb = playerAtRow(b);
    if (a < 11 && b < 11) return [{ k: b, old: suit[b], now: api.roleSuitability(pa, o.duty[b]) }, { k: a, old: suit[a], now: api.roleSuitability(pb, o.duty[a]) }];
    const k = a < 11 ? a : b, inP = a < 11 ? pb : pa;
    return [{ k, old: suit[k], now: api.roleSuitability(inP, o.duty[k]) }];
  }
  /** Apply a move (swap or substitution); true when done. */
  function move(a, b) {
    const why = moveWhy(a, b);
    if (why) { flash(why); return false; }
    if (a >= 11) [a, b] = [b, a];
    const pa = xi[a], pb = playerAtRow(b);
    if (b < 11) { o.lineup[a] = pb.num; o.lineup[b] = pa.num; o.changes.push({ kind: 'swap', a: pa.num, b: pb.num }); }
    else {
      o.lineup[a] = pb.num;
      o.changes.push({ kind: 'sub', out: pa.num, in: pb.num });
      if (pause()) { o.subsLeft--; o.offLocal.add(pa.num); flash(`SUB: ${upName(pb)} ON, ${upName(pa)} OFF`); }
    }
    refresh();
    return true;
  }
  /** U21 S: set slot k's role to duty index i (only one its slot allows; the v2 SET ROLE menu). */
  function setDuty(k, i) {
    if (k < 0 || k >= 11) return false;
    const allowed = api.dutiesForRole(slots()[k]?.role || 'MF');
    if (!allowed.includes(i) || o.duty[k] === i) return false;
    o.duty[k] = i;
    dropBadInstr();
    refresh();
    return true;
  }
  function stepDuty(k, d) {
    if (k < 0 || k >= 11) return;
    const role = slots()[k]?.role || 'MF';
    const allowed = api.dutiesForRole(role);
    if (!allowed.length) return;
    const i = allowed.indexOf(o.duty[k]);
    o.duty[k] = allowed[(i + d + allowed.length) % allowed.length];
    dropBadInstr();
    refresh();
  }
  function autoLineup() {
    if (pause()) { flash('AUTO: ONLY BEFORE THE MATCH'); return; }
    o.lineup = api.defaultLineup(o.team, o.form, true, o.duty);
    o.changes.length = 0;
    refresh(); flash('AUTO: BEST PLAYER FOR EACH ROLE');
  }
  function done() { const r = result(); o.onDone?.(r); }
  function setTab(t) { if (t !== sq.tab) { sq.tab = t; sq.pick = -1; sq.drag = null; sq.focus = 'rows'; } }
  function keepBenchVisible() {
    if (sq.sel < 11) return;
    const j = sq.sel - 11;
    if (j < sq.bscroll) sq.bscroll = j;
    if (j >= sq.bscroll + LS.benchVis) sq.bscroll = j - LS.benchVis + 1;
  }

  // ---- input ----
  function handle(ev) {
    if (!o) return false;
    const t = ev.type;
    if (t === 'pdown' || t === 'pmove' || t === 'pup' || t === 'pcancel') return pointer(ev);
    if (t === 'tabPrev' || t === 'tabNext') { setTab(sq.tab === 'squad' ? 'tactic' : 'squad'); return true; }
    if (t === 'pause') { done(); return true; }
    if (t === 'auto') { if (sq.tab === 'squad') autoLineup(); return true; }
    if (t === 'tap') { if (swallowTap) { swallowTap = false; return true; } return tap(ev); }
    if (sq.tab === 'squad') return squadKey(t);
    return tacticKey(t);
  }
  function squadKey(t) {
    if (t === 'back') {
      if (sq.pick >= 0) { sq.pick = -1; return true; }
      leave(); return true;
    }
    const n = squadRows();
    if (t === 'up') sq.sel = (sq.sel - 1 + n) % n;
    else if (t === 'down') sq.sel = (sq.sel + 1) % n;
    else if (t === 'left' || t === 'right') {
      if (sq.pick >= 0) return true;
      if (sq.sel < 11) stepDuty(sq.sel, t === 'left' ? -1 : 1);
    } else if (t === 'fire') {
      if (sq.pick < 0) sq.pick = sq.sel;
      else { move(sq.pick, sq.sel); sq.pick = -1; }
    }
    keepBenchVisible();
    return true;
  }
  function tacticKey(t) {
    if (sq.focus === 'board') {
      if (t === 'back') { sq.focus = 'rows'; sq.psel = -1; return true; }
      if (t === 'fire') { sq.focus = 'instr'; sq.isel = 0; return true; }
      if (t === 'up' || t === 'down' || t === 'left' || t === 'right') { sq.psel = nearestToken(sq.psel, t); return true; }
      return true;
    }
    if (sq.focus === 'instr') {
      const gs = groupsOf(sq.psel), n = gs.length + 1;      // row 0 = ROLE
      if (t === 'back') { sq.focus = 'board'; return true; }
      if (t === 'up') { if (sq.isel === 0) sq.focus = 'board'; else sq.isel--; return true; }
      if (t === 'down') { sq.isel = Math.min(n - 1, sq.isel + 1); return true; }
      if (t === 'left' || t === 'right' || t === 'fire') { instrChange(sq.psel, sq.isel, t === 'left' ? -1 : 1); return true; }
      return true;
    }
    if (t === 'back') { leave(); return true; }
    const n = TROWS.length;
    if (t === 'up') sq.tsel = (sq.tsel - 1 + n) % n;
    else if (t === 'down') sq.tsel = (sq.tsel + 1) % n;
    else if (t === 'left' || t === 'right') tacticChange(sq.tsel, t === 'left' ? -1 : 1);
    else if (t === 'fire') {
      if (TROWS[sq.tsel] === 'play') done();
      else if (TROWS[sq.tsel] === 'players') { sq.focus = 'board'; if (sq.psel < 0) sq.psel = 10; }
      else tacticChange(sq.tsel, 1);
    }
    return true;
  }
  /** Board navigation: the nearest shirt in the direction pressed. */
  function nearestToken(k, dir) {
    const pos = slotPos(slots());
    if (k < 0) return 10;
    const [x0, y0] = pos[k];
    let best = k, bd = 1e9;
    pos.forEach(([x, y], j) => {
      if (j === k) return;
      const dx = x - x0, dy = y - y0;
      const along = dir === 'up' ? -dy : dir === 'down' ? dy : dir === 'left' ? -dx : dx;
      const side = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
      if (along <= 2) return;
      const d = along + 2 * side;
      if (d < bd) { bd = d; best = j; }
    });
    return best;
  }
  function groupsOf(k) { return k >= 0 && k < 11 ? api.instGroups(o.form, k) : []; }
  function instrChange(k, row, d) {
    if (k < 0) return;
    if (row === 0) { stepDuty(k, d); return; }
    const g = groupsOf(k)[row - 1];
    if (!g || !g.opts.length) return;
    const v = (api.instGet(o.inst[k], g.key) + d + g.opts.length) % g.opts.length;
    o.inst[k] = api.instSet(o.inst[k], g.key, v);
  }

  // ---- pointer (U6: drag & drop on the SQUAD tab; taps elsewhere) ----
  function rowAt(x, y) {
    if (x < LS.x0 || x > LS.x1) return -1;
    if (y >= LS.row0 - 1 && y < LS.row0 - 1 + 11 * LS.rowH) return Math.floor((y - LS.row0 + 1) / LS.rowH);
    const vis = Math.min(LS.benchVis, bench.length - sq.bscroll);
    if (y >= LS.bench0 - 1 && y < LS.bench0 - 1 + vis * LS.rowH) return 11 + sq.bscroll + Math.floor((y - LS.bench0 + 1) / LS.rowH);
    return -1;
  }
  function boardAt(x, y) {
    if (x < BOARD.x0 || x > BOARD.x1 || y < BOARD.y0 || y > BOARD.y1) return -1;
    return tokenAt(slotPos(slots()), x, y);
  }
  const hitAny = (x, y) => { const r = rowAt(x, y); return r >= 0 ? r : boardAt(x, y); };
  function pointer(ev) {
    const t = ev.type;
    if (sq.tab !== 'squad') return true;
    if (t === 'pdown') {
      const r = hitAny(ev.x, ev.y);
      sq.drag = r >= 0 ? { r, x0: ev.x, y0: ev.y, x: ev.x, y: ev.y, active: false, over: -1 } : null;
      return true;
    }
    const d = sq.drag;
    if (!d) return true;
    if (t === 'pmove') {
      d.x = ev.x; d.y = ev.y;
      if (!d.active && Math.abs(d.x - d.x0) + Math.abs(d.y - d.y0) > 3) { d.active = true; sq.pick = -1; sq.sel = d.r; keepBenchVisible(); }
      if (d.active) d.over = hitAny(d.x, d.y);
      return true;
    }
    if (t === 'pup' && d.active) {
      const over = hitAny(ev.x, ev.y);
      if (over >= 0 && over !== d.r) { if (move(d.r, over)) sq.sel = over < 11 ? over : d.r; }
      swallowTap = true;
    }
    sq.drag = null;
    return true;
  }
  /** Touch / click (layout px): tabs, rows and shirts (second tap = move), ROLE, ◀/▶, buttons. */
  function tap(ev) {
    const x = ev.x, y = ev.y;
    if (y >= 2 && y <= 13) {
      if (x >= 104 && x < 148) { setTab('squad'); return true; }
      if (x >= 148 && x < 196) { setTab('tactic'); return true; }
    }
    if (x >= 268 && y >= 238) { done(); return true; }                         // PLAY / APPLY button
    if (sq.tab === 'squad') {
      if (x >= 220 && x < 266 && y >= 238 && !pause()) { autoLineup(); return true; }   // AUTO button
      // bench scroll arrows
      if (x >= LS.x1 - 12 && x <= LS.x1 && y >= LS.benchHead - 1 && y < LS.benchHead + 8) { sq.bscroll = clamp(sq.bscroll + (y < LS.benchHead + 4 ? -1 : 1), 0, Math.max(0, bench.length - LS.benchVis)); return true; }
      const r = hitAny(x, y);
      if (r < 0) return true;
      if (r < 11 && x >= LS.role - 4 && x < LS.ovr - 14 && sq.pick < 0) { sq.sel = r; stepDuty(r, 1); return true; }   // tap ROLE = next role
      sq.sel = r;
      squadKey('fire');
      return true;
    }
    // TACTIC: board shirts → orders; orders panel ◀ ▶
    const k = boardAt(x, y);
    if (k >= 0) { sq.psel = k; sq.focus = 'instr'; sq.isel = 0; return true; }
    if ((sq.focus === 'instr' || sq.focus === 'board') && y >= PANEL_Y + 8) {
      const row = Math.floor((y - PANEL_Y - 9) / 9);
      const n = groupsOf(sq.psel).length + 1;
      if (row >= 0 && row < n) {
        sq.isel = row; sq.focus = 'instr';
        if (x < IP.va + 4) instrChange(sq.psel, row, -1);
        else instrChange(sq.psel, row, 1);
      }
      return true;
    }
    for (let i = 0; i < TROWS.length; i++) {
      const ry = TROW_Y[i];
      if (y < ry - 2 || y >= ry + 10 || x > LS.x1) continue;
      sq.tsel = i; sq.focus = 'rows'; sq.psel = -1;
      const ra = TROWS[i] === 'preset' ? TC.raPreset : TC.ra;
      if (TROWS[i] === 'play') { done(); return true; }
      if (TROWS[i] === 'players') { sq.focus = 'board'; sq.psel = 10; return true; }
      if (x >= TC.la - 6 && x < TC.la + 8) tacticChange(i, -1);
      else if (x >= ra - 6 && x < ra + 10) tacticChange(i, 1);
      else if (lastTap.row === i && sq.t - lastTap.t < 40) tacticChange(i, 1);
      lastTap = { tab: 'tactic', row: i, t: sq.t };
      return true;
    }
    return true;
  }

  // ---- drawing helpers ----
  function header(L) {
    const team = o.team, u = ui();
    panel(L, 0, 0, 319, 255, { border: u });
    drawText(L, foldAscii(team?.name || team?.code || '').toUpperCase().slice(0, 14), 6, 4, W);
    drawText(L, sq.tab === 'squad' ? '[SQUAD]' : ' SQUAD ', 104, 4, sq.tab === 'squad' ? u : G);
    drawText(L, sq.tab === 'tactic' ? '[TACTIC]' : ' TACTIC ', 148, 4, sq.tab === 'tactic' ? u : G);
    drawText(L, o.form, 212, 4, W);
    drawTextR(L, o.label || (o.side ? 'P2' : 'P1'), 313, 4, u);
    fillRect(L, 1, 13, 318, 13, BLACK);
  }
  function inkOf(v, u) { return v >= 8 ? u : v <= 4 ? G : W; }
  /** OVR = the player's best role suitability in his group (0..99). */
  function ovrOf(p) {
    const grp = p.pos === 'GK' ? 'GK' : p.pos;
    let best = 0;
    for (const i of api.dutiesForRole(grp)) best = Math.max(best, api.roleSuitability(p, i) | 0);
    return Math.min(99, best);
  }
  /** Shirt inks: [outfield, keeper] palette indices and the number inks over them. */
  function shirtInks() {
    const kit = o.kit || o.team?.kits?.home || {};
    const sh = hexToRgb(kit.q12?.shirt || kit.shirt || '#F0F0F0'), gk = hexToRgb(o.team?.gk?.q12 || o.team?.gk?.shirt || '#404040');
    const q = (c) => c.map((v) => clamp(Math.round(v / 16) * 16, 0, 240));
    const lum = (c) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
    return { shirt: ink(q(sh), W), gk: ink(q(gk), G), num: lum(sh) > 0.5 ? BLACK : W, gkNum: lum(gk) > 0.5 ? BLACK : W };
  }
  /** The board with the 11 starters; opts: { ring(k) → ink|-1, tag(k) → [text, ink]|null, dim(k), role: true, under(L) } */
  function drawBoard(L, opts = {}) {
    drawBoardPitch(L, BOARD);
    opts.under?.(L);
    const S = slots(), pos = slotPos(S), room = nameRoom(pos), inks = shirtInks();
    for (let k = 0; k < 11; k++) {
      const p = xi[k];
      if (!p || !pos[k]) continue;
      const [cx, cy] = pos[k], gk = S[k]?.role === 'GK';
      const tg = opts.tag?.(k) || null;
      drawToken(L, cx, cy, {
        num: p.num, name: upName(p), maxCh: room[k], role: api.duty(o.duty[k])?.id || S[k]?.tag,
        shirt: gk ? inks.gk : inks.shirt, numInk: gk ? inks.gkNum : inks.num,
        ring: opts.ring ? opts.ring(k) : -1, dim: opts.dim?.(k), roleInk: opts.roleInk?.(k) ?? BLACK,
        tag: tg?.[0], tagInk: tg?.[1],
      });
      opts.over?.(L, k, cx, cy);
    }
  }

  // ---- SQUAD tab ----
  function drawSquad(L) {
    const u = ui(), P = pause(), green = GREEN();
    const d = sq.drag?.active ? sq.drag : null;
    const src = d ? d.r : sq.pick, tgt = d ? d.over : sq.pick >= 0 ? sq.sel : -1;
    const preview = src >= 0 && tgt >= 0 && tgt !== src ? moveFits(src, tgt) : [];
    const refused = src >= 0 && tgt >= 0 && tgt !== src ? moveWhy(src, tgt) : '';
    const fitInk = (f) => (f.now > f.old ? green : f.now < f.old ? R : W);
    const fitInk2 = (f) => (!f || f.now < f.old ? R : green);
    const blink = (sq.t % 20) < 14;
    // ---- list header ----
    const hy = LS.head, uy = hy + 8;
    drawTextR(L, '#', LS.num, hy, G); drawText(L, 'NAME', LS.name, hy, G);
    drawText(L, 'ROLE', LS.role - 3, hy, G); drawTextR(L, 'OVR', LS.ovr, hy, G); drawTextR(L, P ? 'NRG' : 'FIT', LS.fit, hy, G);
    fillRect(L, LS.x0 + 2, uy, LS.x1 - 2, uy, BLACK);
    const row = (p, r, y, starter) => {
      if (!p) return;
      const selected = r === sq.sel, picked = r === src;
      const lock = P ? lockOf(p) : null;
      if (selected && !d) fillRect(L, LS.x0, y - 1, LS.x1, y + 7, BLACK);
      if (picked && (d || blink)) strokeRect(L, LS.x0, y - 2, LS.x1, y + 8, u);
      if (r === tgt && r !== src) { const pf = preview.find((f) => f.k === r) || preview[0]; strokeRect(L, LS.x0, y - 2, LS.x1, y + 8, refused || !pf ? R : fitInk2(pf)); }
      const nameInk = lock ? G : starter ? W : G;
      drawTextR(L, String(p.num), LS.num, y, nameInk);
      drawText(L, upName(p).slice(0, LS.nameCh), LS.name, y, nameInk);
      const ovr = ovrOf(p), pf0 = starter && P ? preview.find((f) => f.k === r) : null;
      // in a match the FIT column holds the energy: the preview fit replaces OVR while moving
      if (pf0) drawTextR(L, String(Math.min(99, pf0.now | 0)), LS.ovr, y, fitInk(pf0));
      else drawTextR(L, String(ovr), LS.ovr, y, ovr >= 75 ? u : ovr < 55 ? G : W);
      if (!starter) { drawText(L, lock || p.pos || '', LS.role, y, lock ? R : G); return; }
      drawText(L, api.duty(o.duty[r])?.id || '', LS.role, y, lock === 'RED' ? R : W);
      const pf = preview.find((f) => f.k === r);
      if (P && o.energy) {
        const e = clamp(o.energy(r) ?? 1, 0, 1), n = Math.round(e * 5);
        for (let k = 0; k < 5; k++) fillRect(L, LS.fit - 14 + 3 * k, y + 1, LS.fit - 13 + 3 * k, y + 5, k < n ? (n <= 1 ? R : u) : G);
      } else {
        const f = pf ? Math.min(99, pf.now | 0) : Math.min(99, suit[r] | 0);
        drawTextR(L, String(f), LS.fit, y, pf ? fitInk(pf) : f >= 70 ? u : f < 50 ? R : W);
      }
    };
    for (let k = 0; k < 11; k++) row(xi[k], k, LS.row0 + LS.rowH * k, true);
    // ---- bench ----
    const by = LS.benchHead;
    fillRect(L, LS.x0 + 2, by + 3, LS.x0 + 8, by + 3, G);
    const bt = P && o.subs ? `BENCH  SUBS LEFT ${Math.max(0, o.subsLeft)}` : 'BENCH';
    const bw = drawText(L, bt, LS.x0 + 12, by, P && o.subsLeft <= 0 ? R : G);
    fillRect(L, LS.x0 + 16 + bw, by + 3, LS.x1 - (bench.length > LS.benchVis ? 16 : 2), by + 3, G);
    if (bench.length > LS.benchVis) {
      // scroll arrows (tap the top / bottom half; ▲▼ follow the selection)
      const ax = LS.x1 - 9, up = sq.bscroll > 0, dn = sq.bscroll + LS.benchVis < bench.length;
      for (let i = 0; i < 3; i++) { fillRect(L, ax + 3 - i, by + i, ax + 3 + i, by + i, up ? W : BLACK); fillRect(L, ax + 3 - i, by + 7 - i, ax + 3 + i, by + 7 - i, dn ? W : BLACK); }
    }
    for (let j = 0; j < LS.benchVis && sq.bscroll + j < bench.length; j++) row(bench[sq.bscroll + j], 11 + sq.bscroll + j, LS.bench0 + LS.rowH * j, false);
    // ---- board ----
    drawBoard(L, {
      ring: (k) => (k === tgt && k !== src ? (refused ? R : fitInk2(preview.find((f) => f.k === k))) : k === src ? ((d || blink) ? u : -1) : k === sq.sel && src < 0 ? W : -1),
      dim: (k) => !!d && d.r === k,
      tag: (k) => { const f = preview.find((q) => q.k === k); return f ? [String(Math.min(99, f.now | 0)), fitInk(f)] : null; },
      roleInk: (k) => (k === sq.sel ? W : BLACK),
    });
    drawSmall(L, src >= 0 ? (refused ? refused.slice(0, 33) : 'DROP ON A PLAYER: SWAP / SUB') : 'DRAG A PLAYER ONTO ANOTHER', BOARD.x0 + 1, BOARD.y1 + 3, src >= 0 && refused ? R : G, { shadow: -1 });
    // U6-fix: the drop target gets a 2-px box (green = allowed and fit kept/up, red = refused or fit down)
    if (src >= 0 && tgt >= 0 && tgt !== src) {
      const tInk = refused ? R : fitInk2(preview.find((f) => f.k === tgt) || preview[0]);
      if (tgt < 11) {
        const [cx, cy] = slotPos(slots())[tgt] || [0, 0];
        strokeRect(L, cx - 14, cy - 13, cx + 14, cy + 13, BLACK);
        strokeRect(L, cx - 13, cy - 12, cx + 13, cy + 12, tInk); strokeRect(L, cx - 12, cy - 11, cx + 12, cy + 11, tInk);
      }
    }
    // ---- detail panel: the selected (or dragged) player's 10 stats ----
    const y0 = PANEL_Y;
    fillRect(L, 1, y0 - 3, 318, y0 - 3, BLACK);
    const pr = d ? d.r : sq.sel, p = playerAtRow(pr);
    if (p) {
      const starter = pr < 11, du = starter ? api.duty(o.duty[pr]) : null;
      let head = `${p.num} ${upName(p).slice(0, 12)}  ${p.pos}`;
      if (du) head += `  ${du.id} ${suit[pr]}%`;
      if (preview.length && !refused) {
        const f = preview[0], tp = playerAtRow(tgt);
        head = `${tgt < 11 && src < 11 ? 'SWAP' : 'SUB'} ${upName(playerAtRow(src)).slice(0, 9)} > ${upName(tp).slice(0, 9)}`;
        drawText(L, head, 6, y0, W);
        drawTextR(L, `FIT ${f.old}>${f.now}`, 313, y0, fitInk(f));
      } else {
        drawText(L, head, 6, y0, W);
        const grpRole = p.pos === 'GK' ? 'GK' : p.pos;
        const best = api.dutiesForRole(grpRole).map((i) => [api.duty(i).id, api.roleSuitability(p, i)]).sort((a, b) => b[1] - a[1]).slice(0, 2);
        drawTextR(L, `BEST ${best.map(([id, s]) => `${id} ${s}`).join(' ')}`, 313, y0, G);
      }
      ATTRS.forEach((a, i) => {
        const col = i < 5 ? 0 : 1, rr = i % 5, x = 6 + col * 157, y = y0 + 10 + 8 * rr, v = attrOf(p, a), ai = AI_ONLY.has(a);
        drawText(L, ATTR_WORD[a] || ATTR_SHORT[i], x, y, ai ? G : W);
        drawTextR(L, r100(v), x + 71, y, inkOf(v, u));
        let un = ai ? AI_ONLY_USE[a] || 'AI ONLY' : api.attrUnits(a, v) || '';
        if (un.length > 12) un = un.replace(/ (DEG|M\/S|M)$/, '$1');
        if (un) drawText(L, un.slice(0, 12), x + 79, y, G);
      });
    }
    const k = keyset(), touch = env.lastDevice?.() === 'touch';
    if (!touch) drawSmall(L, P ? SQUAD_LEGEND.pause : SQUAD_LEGEND.pick, 6, 239, G);
    const foot = touch ? (sq.pick >= 0 ? 'TAP ANOTHER PLAYER: MOVE' : 'DRAG OR TAP 2 PLAYERS  ROLE: NEXT')
      : sq.pick >= 0 ? `▲▼:TARGET  ${k.ok}:DROP  ${k.back}:CANCEL`
        : P ? `${k.ok}:PICK  ◀▶:ROLE  ${k.tab}:TACTIC  ${k.play}:APPLY`
          : `${k.ok}:PICK  ◀▶:ROLE  ${k.auto}:AUTO  ${k.tab}:TAB  ${k.play}:PLAY`;
    footer(L, foot, P ? 'APPLY' : 'PLAY', !P);
    // U6-fix: the dragged player is drawn LAST, above the finger / cursor (name on its own plate
    // above the shirt), so it never mixes with the labels of the tokens / rows under it
    if (d) {
      const p = playerAtRow(d.r), inks = shirtInks(), gk = p?.pos === 'GK';
      if (p) {
        const nm = `${p.num} ${upName(p)}`.slice(0, 12), w = smallWidth(nm);
        const cx = clamp(d.x, 8 + (w >> 1), 311 - (w >> 1)), cy = clamp(d.y - 18, 16, 250);
        drawToken(L, cx, cy, { num: p.num, name: '', role: '', shirt: gk ? inks.gk : inks.shirt, numInk: gk ? inks.gkNum : inks.num, ring: u });
        const nx = cx - (w >> 1), ny = cy - 14;
        fillRect(L, nx - 2, ny - 2, nx + w + 1, ny + 6, BLACK);
        drawSmall(L, nm, nx, ny, u, { shadow: -1 });
      }
    }
  }
  function footer(L, text, btn, autoBtn) {
    if (sq.t - sq.msgT < 120 && sq.msg) drawTextC(L, sq.msg, 246, R);
    else drawText(L, text, 6, 246, G);
    if (env.lastDevice?.() === 'touch') {
      if (autoBtn && sq.tab === 'squad') { panel(L, 222, 239, 264, 252); drawTextC(L, 'AUTO', 243, W, undefined, 243); }
      panel(L, 270, 239, 316, 252, { border: ui() }); drawTextC(L, btn, 243, W, undefined, 293);
    }
  }

  // ---- TACTIC tab ----
  function valueText(key) {
    if (key === 'preset') return api.presetName(o.rec.preset);
    if (key === 'formation') return o.form;
    if (key === 'auto') return o.rec.auto ? 'ON' : 'OFF';
    if (key === 'buildUp') return BUILD_NAMES[api.buildOf(o.rec)];
    return api.levelName(key, o.rec[key]);
  }
  /** Board overlay: the press zone (dither) and the back line (dashed red) of this tactic. */
  function tacticUnder(L) {
    const r = o.rec, B = BOARD, S = slots(), pos = slotPos(S);
    const top = B.y0 + 3, bot = B.y1 - 3, Ln = bot - top;
    // press zone: from our goal up to engageDepth·L (pressZone levels 0.35 / 0.55 / 0.75 / 1.0)
    const eng = [0.35, 0.55, 0.75, 1.0][clamp(r.pressZone, 0, 3)];
    const zy = bot - Math.round(eng * Ln);
    // sparse dots on the grass only (pitch lines stay whole)
    for (let y = Math.max(top + 1, zy); y < bot; y += 3) {
      for (let x = B.x0 + 4 + (((y - top) / 3) & 1) * 2; x < B.x1 - 3; x += 4) {
        const v = L.px[(y + L.oy) * L.w + x + L.ox];
        if (v === 1 || v === 3) fillRect(L, x, y, x, y, PANEL);
      }
    }
    // back line: the DF slots' mean depth ± block / line offsets (same schematic as U5)
    const dfs = S.map((s, k) => [s, k]).filter(([s]) => s.role === 'DF');
    if (!dfs.length) return;
    const dfY = dfs.reduce((a, [, k]) => a + pos[k][1], 0) / dfs.length;
    const shift = ([-14, -7, 0, 7, 14][clamp(r.block, 0, 4)] + [-8, -4, 0, 4, 8][clamp(r.line ?? 2, 0, 4)]) * (Ln / 105);
    const ly = clamp(Math.round(dfY - shift), top + 4, bot - 4);
    for (let x = B.x0 + 4; x < B.x1 - 3; x += 4) fillRect(L, x, ly, Math.min(B.x1 - 4, x + 1), ly, R);
  }
  /** Small arrows next to a shirt for its non-default orders (U colour). */
  function orderMarks(L, k, cx, cy) {
    const gs = groupsOf(k);
    let n = 0;
    for (const g of gs) {
      const v = api.instGet(o.inst[k], g.key);
      if (!v) continue;
      const dir = optDir(g.opts[v]?.id), x = cx + 7, y = cy - 4 + 4 * n, c = ui();
      if (dir === 'up') { fillRect(L, x + 1, y, x + 1, y + 3, c); fillRect(L, x, y + 1, x + 2, y + 1, c); }
      else if (dir === 'down') { fillRect(L, x + 1, y, x + 1, y + 3, c); fillRect(L, x, y + 2, x + 2, y + 2, c); }
      else if (dir === 'in' || dir === 'out') {
        const right = (dir === 'in') === (cx < (BOARD.x0 + BOARD.x1) >> 1);
        fillRect(L, x, y + 1, x + 3, y + 1, c); fillRect(L, right ? x + 2 : x + 1, y, right ? x + 2 : x + 1, y + 2, c);
      } else fillRect(L, x + 1, y + 1, x + 2, y + 2, c);
      if (++n >= 3) break;
    }
  }
  function drawTactic(L) {
    const u = ui(), rowsFocus = sq.focus === 'rows';
    TROWS.forEach((key, i) => {
      const y = TROW_Y[i], selected = i === sq.tsel && rowsFocus;
      if (key === 'play' || key === 'players') {
        const lab = key === 'players' ? 'PLAYER ORDERS ▶' : o.mode === 'pause' ? 'APPLY AND RESUME' : 'PLAY';
        if (selected) fillRect(L, LS.x0, y - 2, LS.x1, y + 8, BLACK);
        drawText(L, lab, TC.label + 10, y, selected ? u : key === 'players' && !rowsFocus ? u : W);
        if (selected && (sq.t % 30) < 20) drawText(L, '▶', TC.label, y, R);
        return;
      }
      if (selected) fillRect(L, LS.x0, y - 2, LS.x1, y + 8, BLACK);
      drawText(L, CTRL_LABEL[key], TC.label, y, selected ? W : G);
      const ra = key === 'preset' ? TC.raPreset : TC.ra;
      drawText(L, '◀', TC.la, y, selected ? R : G);
      drawText(L, '▶', ra, y, selected ? R : G);
      const trapOff = key === 'lineMode' && !o.offside;
      drawText(L, valueText(key), TC.val, y, key === 'preset' && o.rec.preset === PERSONAL ? G : u);
      if (CONTROLS.includes(key)) {
        const n = key === 'buildUp' ? 3 : api.nLevels(key), v = key === 'buildUp' ? api.buildOf(o.rec) : o.rec[key];
        for (let k = 0; k < n; k++) {
          const px = TC.pips + 5 * k, dead = trapOff && k === 2;
          if (dead) { strokeRect(L, px, y + 2, px + 3, y + 5, G); continue; }
          if (k <= v) fillRect(L, px, y + 2, px + 3, y + 5, u); else strokeRect(L, px, y + 2, px + 3, y + 5, selected ? G : BLACK);
        }
      }
      if (key === 'preset') drawText(L, fitWords(presetDesc(), 26), TC.label + 6, y + 9, G);
    });
    if (o.cpuInfo) drawText(L, `CPU ${o.cpuInfo.code}: ${String(o.cpuInfo.name || '')}`.slice(0, 27), TC.label, 174, G);
    else if (!o.offside) drawText(L, 'OFFSIDE OFF: NO TRAP', TC.label, 174, G);
    // board: press zone + back line under the shirts, orders marks, the selected player
    const ps = sq.focus === 'rows' ? -1 : sq.psel;
    drawBoard(L, {
      under: tacticUnder,
      ring: (k) => (k === ps ? (sq.focus === 'board' && (sq.t % 30) >= 20 ? -1 : W) : -1),
      roleInk: (k) => (k === ps ? W : BLACK),
      over: (LL, k, cx, cy) => orderMarks(LL, k, cx, cy),
    });
    drawSmall(L, '--- BACK LINE   ::: PRESS ZONE', BOARD.x0 + 1, BOARD.y1 + 3, G, { shadow: -1 });
    fillRect(L, 1, PANEL_Y - 3, 318, PANEL_Y - 3, BLACK);
    if (ps >= 0) drawOrders(L, ps);
    else drawTacticInfo(L);
    const k = keyset(), touch = env.lastDevice?.() === 'touch';
    const P = o.mode === 'pause';
    const foot = touch ? 'TAP ◀ ▶ TO CHANGE  TAP A SHIRT: ORDERS'
      : sq.focus === 'board' ? `ARROWS:PLAYER  ${k.ok}:ORDERS  ${k.back}:BACK`
        : sq.focus === 'instr' ? `▲▼:ORDER  ◀▶:CHANGE  ${k.back}:PLAYERS  ${k.play}:${P ? 'APPLY' : 'PLAY'}`
          : `▲▼:ROW  ◀▶:CHANGE  ${k.tab}:TAB  ${k.play}:${P ? 'APPLY' : 'PLAY'}  ${k.back}:BACK`;
    footer(L, foot, P ? 'APPLY' : 'PLAY', false);
  }
  /** Bottom panel with no player selected: help, what it needs, FIT and the team profile. */
  function drawTacticInfo(L) {
    const u = ui(), y0 = PANEL_Y;
    const h = TROWS[sq.tsel] === 'preset' ? [fitWords(presetDesc(), 52), HELP.preset[0]] : HELP[TROWS[sq.tsel]] || ['', ''];
    drawText(L, h[0], 6, y0, W);
    drawText(L, h[1], 6, y0 + 9, W);
    const need = needLine();
    if (need) drawText(L, need, 6, y0 + 18, u);
    // FIT bar + limit
    const fy = y0 + 29, f = fit?.fit ?? 0, nf = Math.round(f / 10);
    drawText(L, 'FIT', 6, fy, W);
    for (let k = 0; k < 10; k++) fillRect(L, 28 + 4 * k, fy + 1, 30 + 4 * k, fy + 5, k < nf ? (f >= 60 ? u : f < 40 ? R : W) : BLACK);
    drawText(L, `${f}%`, 72, fy, W);
    const lim = fit?.limit;
    if (lim) {
      const ai = ATTRS.indexOf(lim.attr);
      drawText(L, `LIMIT #${lim.num} ${foldAscii(String(lim.short)).toUpperCase().slice(0, 9)} ${ATTR_SHORT[ai] ?? lim.attr} ${r100(lim.v)}`, 102, fy, G);
    }
    if (prof) {
      let x = 6;
      for (const ix of Object.keys(IDX_LAB)) {
        const v = prof[ix];
        x += drawSmall(L, IDX_LAB[ix], x, fy + 11, G) + 3;
        x += drawSmall(L, typeof v === 'number' ? r100(v) : '-', x, fy + 11, v >= 7 ? u : v < 5 ? R : W) + 9;
      }
      drawSmall(L, 'TEAM PROFILE  CNT=COUNTER AIR=AERIAL', x + 4, fy + 11, G);
    }
  }
  const IP = { lab: 6, la: 76, va: 84, ra: 150, desc: 160 };
  /** Bottom panel for a selected player: his role and his orders (GAME's instruction groups). */
  function drawOrders(L, k) {
    const u = ui(), y0 = PANEL_Y, p = xi[k], du = api.duty(o.duty[k]), sl = slots()[k];
    const focus = sq.focus === 'instr';
    drawText(L, `#${p?.num ?? ''} ${upName(p).slice(0, 12)}`, 6, y0, W);
    drawText(L, `${sl?.tag || ''}  ${String(du?.label || du?.id || '').toUpperCase()}`.slice(0, 26), 112, y0, G);
    drawTextR(L, `FIT ${suit[k] | 0}`, 313, y0, (suit[k] | 0) >= 70 ? u : (suit[k] | 0) < 50 ? R : W);
    const gs = groupsOf(k);
    const rows = [{ label: 'ROLE', val: du?.id || '-', desc: String(du?.label || '').toUpperCase(), changed: false }]
      .concat(gs.map((g) => { const v = api.instGet(o.inst[k], g.key); return { label: g.label, val: g.opts[v]?.label || '-', desc: g.opts[v]?.desc || '', changed: v !== 0 }; }));
    rows.slice(0, 5).forEach((r, i) => {
      const y = y0 + 10 + 9 * i, sel = focus && i === sq.isel;
      if (sel) fillRect(L, 2, y - 1, 317, y + 7, BLACK);
      drawText(L, r.label.slice(0, 11), IP.lab, y, sel ? W : G);
      drawText(L, '◀', IP.la - 6, y, sel ? R : G);
      drawText(L, r.val.slice(0, 10), IP.va - 4, y, r.changed ? u : W);
      drawText(L, '▶', IP.ra, y, sel ? R : G);
      if (r.desc) drawSmall(L, r.desc.slice(0, 38), IP.desc, y + 1, G);
    });
    if (!gs.length) drawText(L, 'NO ORDERS FOR THIS ROLE YET', 6, y0 + 19, G);
  }
  function presetDesc() { return o.rec.preset === PERSONAL ? 'YOUR OWN MIX OF SETTINGS' : (api.presetList()[o.rec.preset]?.desc || ''); }
  /** The words of s that fit n characters (… when cut). */
  function fitWords(s, n) {
    if (s.length <= n) return s;
    let out = '';
    for (const w of s.split(' ')) { if ((out ? out.length + 1 : 0) + w.length > n - 1) break; out += (out ? ' ' : '') + w; }
    return `${out.replace(/[,:]$/, '')}…`;
  }
  /** What the current choice asks of the players (the index it leans on, §5.4). */
  function needLine(key = TROWS[sq.tsel]) {
    const r = o.rec;
    const v = (ix) => (prof && typeof prof[ix] === 'number' ? r100(prof[ix]) : '-');
    if ((key === 'block' || key === 'lineMode') && (r.block >= 3 || r.lineMode === 2)) return `NEEDS FAST DEFENDERS: HIGH LINE ${v('line')}`;
    if ((key === 'press' || key === 'pressZone' || key === 'afterLoss') && (r.press >= 3 || r.afterLoss >= 1)) return `NEEDS STAMINA + TACKLES: PRESS ${v('press')}`;
    if (key === 'buildUp' && api.buildOf(r) === 0) return `NEEDS PASSERS: POSSESSION ${v('poss')}`;
    if (key === 'buildUp' && api.buildOf(r) === 2) return `LONG BALLS LIKE BIG FORWARDS: AERIAL ${v('aerial')}`;
    if (key === 'block' && r.block <= 1) return `NEEDS TACKLERS + HEADERS: LOW BLOCK ${v('low')}`;
    return '';
  }

  function draw(L) {
    if (!o) return;
    sq.t++;
    L.dim = true;
    header(L);
    if (sq.tab === 'squad') drawSquad(L); else drawTactic(L);
  }

  Object.assign(sq, { open, handle, draw, result, refresh: () => o && refresh(), moveFits, moveWhy, move });
  /**
   * U21 S (D-U21-S-1): the v2 SQUAD / TACTIC screen (view/squad-ui.js) is a view over THIS state:
   * it reads the working copy and edits it only through these operations, so both screens give
   * the same result() / onDone / onBack for the same inputs.
   */
  sq.ops = {
    loadTactic, setTab, stepDuty, setDuty, tacticChange, instrChange, autoLineup, done, leave, dirty: () => !!o && dirty(),
    playerAtRow, squadRows, lockOf, ovrOf, pause: () => !!o && pause(), slots: () => slots(), groupsOf, valueText,
    presetDesc, needLine, formations, shirtInks, upName, fitWords,
    suit: () => suit, prof: () => prof, fit: () => fit, subsLeft: () => (o ? o.subsLeft : 0),
    TROWS, HELP, CTRL_LABEL, BUILD_NAMES, IDX_LAB, optDir,
  };
  Object.defineProperty(sq, 'cfg', { get: () => o });
  Object.defineProperty(sq, 'bench', { get: () => bench });
  Object.defineProperty(sq, 'xi', { get: () => xi });
  return sq;
}

/** localStorage persistence (§7.1): su.tac.<CODE> = { v: 1, preset, rec, duty, lineup, form, inst? (U6) }. */
export function loadSavedTactic(api, team, storage = globalThis.localStorage) {
  try {
    const s = JSON.parse(storage?.getItem(`su.tac.${team.tacKey || team.code}`) || 'null');
    if (!s || s.v !== 1) return null;
    const rec = api.decodeTac(s.rec);
    if (!api.validateTac(rec, s.duty)) return null;
    const nums = new Set((team.players || []).map((p) => p.num));
    if (!Array.isArray(s.lineup) || s.lineup.length !== 11 || !s.lineup.every((n) => nums.has(n)) || new Set(s.lineup).size !== 11) return null;
    if (typeof s.form !== 'string') return null;
    const inst = Array.isArray(s.inst) && api.validateInst(s.form, s.inst) ? s.inst.slice() : null;
    const zs = upgradeZones(s.zones), zones = validateZones(zs) && hasZones(zs) ? zs.slice() : null;   // U66
    return { rec, duty: s.duty.slice(), lineup: s.lineup.slice(), form: s.form, ...(inst ? { inst } : {}), ...(zones ? { zones } : {}) };
  } catch { return null; }
}
export function saveTactic(api, team, res, storage = globalThis.localStorage) {
  try { storage?.setItem(`su.tac.${team.tacKey || team.code}`, JSON.stringify({ v: 1, preset: res.rec.preset, rec: api.encodeTac(res.rec), duty: res.duty, lineup: res.lineup, form: res.form, ...(res.inst ? { inst: res.inst } : {}), ...(hasZones(res.zones) ? { zones: res.zones } : {}) })); } catch { /* private mode */ }
}
