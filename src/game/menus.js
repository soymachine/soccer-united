// menus.js — front-end screens (docs/design/hud.md §3): title, mode select,
// online create/join room, team select, options, pause, half-time and
// full-time. Everything is drawn into the indexed HUD layer
// (engine/render/font.js) over the dimmed live pitch; input arrives as nav
// events from engine/input (up down left right fire back pause char paste tap).
// The menus hold UI state only; they ask the owning scene (scenes/game.js) to
// act through `actions` (start a match, resume, quit, ...).
//
//   const m = createMenus({ teams, options, env });
//   m.go('title');  m.handle(ev);  m.t();  m.draw(L, tick);
//   m.screen                          // current screen name
//   m.figures                         // team select: [{ team, kit, side }] for the ×3 kit figures
//   env = { actions(kind, data), hasSecondDevice(), touchOnly(), roomApi(), copy(text),
//           hud(), state(), stats(), isOnline(),
//           ui()          → [U1, U2] palette indices registered in every renderer (menus have no hud),
//           lastDevice()  → 'key' | 'pad' | 'touch' | null (footer hint wording),
//           soundHint()   → true: pad-only player with locked audio (title shows how to unlock) }
//
// Options persist in localStorage ('su.options'); loadOptions/saveOptions are
// exported for the scene. Original layouts and logo treatment (hud.md §3).

import { r100 } from './r100.js';   // U65: ratings shown 1-100
import {
  drawText, drawTextC, drawTextR, textWidth, fillRect, strokeRect, panel, INK,
} from '../engine/render/font.js';
import { IDX, BAND_NAMES, hudName } from './hud.js';
import { matchXI } from './state.js';
import { resolveKits } from './view/match.js';
import { PITCH_PRESETS, DEFAULT_PITCH_PRESET, pitchPreset } from './pitch.js';
import { startingLineup } from './teams.js';   // U76
import { createSquad, loadSavedTactic, saveTactic } from './view/squad.js';
import { createSquadUi } from './view/squad-ui.js';   // U21 S: the v2 SQUAD / TACTIC screen
import { createBallScreen, loadBallOpts, saveBallOpts } from './view/ball-physics.js';
import { createTeamEditor } from './view/team-editor.js';
import { createCupScreens } from './view/cup-screens.js';
import { cupV2Providers } from './view/cup-ui/index.js';   // U21 G2: v2 cup screens + team editor
import { applyCupCondition, setCupSquad } from './cup.js';
import { leagueNorms } from './tactics.js';   // U86
import { createManagerScreens } from './view/manager-screens.js';   // U18 M2: MANAGER mode
import { DEFAULT_BINDINGS, KEY_ACTIONS, RESERVED_KEYS, keyLabel, rebind } from '../engine/input/index.js';
import { DEFAULT_PAD_MAP, PAD_ACTIONS, PAD_RESERVED, padLabel, padActionLabel, rebindPad } from '../engine/input/gamepad.js';   // U24 (D-U24-6)
import { createProScreens } from './view/pro-ui.js';   // U81
import { FEATS, loadFeats, featName } from './feats.js';   // U80
import { CHALLENGES, loadBests } from './challenge.js';   // U78
import { GAME_VERSION } from '../version.js';
import { createMenusUi, MENUS_V2 } from './view/menus-ui/index.js';   // U21 G1: v2 general menus

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------
const ZOOM_VALUES = [-4, -3, -2, -1, 0, 1, 2, 3, 4];
export const OPTION_DEFS = [
  // U26 (D-U26-2): ARCADE (the game as it was) or SIMULATION (U94: any PITCH SIZE, real speeds,
  // halves of SIM LENGTH; gameplay.simulation); online the host's applies. v2 OPTIONS screen only.
  { key: 'mode', label: 'MODE', values: ['arcade', 'simulation'], names: ['ARCADE', 'SIMULATION'], v2: true },
  { key: 'simHalf', label: 'SIM LENGTH', values: [600, 1200, 2700], names: ['2×10 MIN', '2×20 MIN', '2×45 MIN'], v2: true },
  { key: 'halfLength', label: 'MATCH LENGTH', values: [150, 300, 600], names: ['2×2.5 MIN', '2×5 MIN', '2×10 MIN'] },
  { key: 'difficulty', label: 'DIFFICULTY', values: ['easy', 'normal', 'hard'] },
  { key: 'aftertouch', label: 'AFTERTOUCH', values: ['low', 'normal', 'high'] },
  // U11 (game/conditions.js): ground type + weather of the next match (RANDOM: a plausible pair; rain
  // wets a normal / dry pitch, snowfall covers it); online the host's apply; cup matches draw their own
  { key: 'pitchType', label: 'PITCH', values: ['normal', 'wet', 'snow', 'hard', 'muddy', 'random'], names: ['NORMAL', 'WET', 'SNOW', 'DRY', 'MUDDY', 'RANDOM'] },
  { key: 'weather', label: 'WEATHER', values: ['clear', 'overcast', 'rain', 'storm', 'snow', 'wind', 'random'], names: ['CLEAR', 'CLOUDY', 'RAIN', 'STORM', 'SNOW', 'WINDY', 'RANDOM'] },
  // U2 (D-U2-front-3): pitch size preset (game/pitch.js PITCH_PRESETS); online: the host's applies
  { key: 'pitchSize', label: 'PITCH SIZE', values: PITCH_PRESETS.map((p) => p.id), names: PITCH_PRESETS.map((p) => p.label) },
  { key: 'offside', label: 'OFFSIDE', values: [false, true], names: ['OFF', 'ON'] },
  { key: 'radar', label: 'RADAR', values: [false, true], names: ['OFF', 'ON'] },
  { key: 'quickRestarts', label: 'QUICK RESTARTS', values: [true, false], names: ['ON', 'OFF'] },
  // U9 (D-U9-3): player switching — MANUAL (only on a button) or ASSISTED (also when the opponent passes /
  // the ball comes loose, if the stick is not pushed hard); online the host's applies
  { key: 'switchAssist', label: 'SWITCH', values: ['off', 'assisted'], names: ['MANUAL', 'ASSISTED'] },
  // U17 J2 (D-U17-J2-1 / 6): PLAYER MODE aids — the keeper walks to his spot with the stick neutral and the ball far
  // (KEEPER ASSIST); a chalk ring at your tactical spot + an arrow when you are far from it (POSITION AID)
  { key: 'keeperAssist', label: '1P KEEPER ASSIST', values: [true, false], names: ['ON', 'OFF'] },
  { key: 'posAid', label: '1P POSITION AID', values: [true, false], names: ['ON', 'OFF'] },
  { key: 'sound', label: 'SOUND', values: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], bar: true },
  { key: 'music', label: 'MENU MUSIC', values: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], v2: true },   // U75
  { key: 'controls', label: 'CONTROLS', sub: 'controls' },
  // U6 (D-U6-front-5): ball physics sliders (view/ball-physics.js); online the host's ball applies
  { key: 'ballPhysics', label: 'BALL PHYSICS', sub: 'ball' },
  { key: 'touchLayout', label: 'TOUCH LAYOUT', values: ['right', 'left'], names: ['RIGHT', 'LEFT HANDED'] },
  // U2 (D-U2-front-1): zoom = offset from the screen's default level (− far: more pitch, + near).
  // Clamped to the levels the screen has; also +/- keys, mouse wheel, pinch. Replaces PIXEL SCALE.
  { key: 'zoom', label: 'ZOOM', values: ZOOM_VALUES, names: ZOOM_VALUES.map(zoomName) },
  // U21 G1 (D-U21-G1-2): the size of the v2 menus (scenes/game.js → uiLayout mode); only on the v2 OPTIONS
  // screen (v2: true) — the legacy 320×256 screens do not use it
  { key: 'uiSize', label: 'UI SIZE', values: ['auto', 'full', 'compact'], names: ['AUTO', 'FULL', 'COMPACT'], v2: true },
];
/** Rows of the legacy 320×256 OPTIONS screen (the v2-only rows are left out). */
const LEGACY_OPTS = OPTION_DEFS.filter((d) => !d.v2).length;
/** OPTIONS rows: first row y, row step (U17 J2: 18 rows + BACK, 10 px apart, so BACK stays above the hint line). */
const OPT_Y0 = 44, OPT_DY = 10;
/** Zoom names: 0 = NORMAL, −n = FAR n, +n = NEAR n. */
export function zoomName(z) { return z === 0 ? 'NORMAL' : z < 0 ? `FAR ${-z}` : `NEAR ${z}`; }
/** Options that can still change during an online match (hud.md §3.4). Zoom is local to each player. */
export const ONLINE_OPTIONS = new Set(['sound', 'music', 'touchLayout', 'zoom']);
/** U95: options read when a match starts: changed from the pause they wait for the next one (OPTIONS says so). */
export const NEXT_MATCH_OPTIONS = new Set(['mode', 'simHalf', 'halfLength', 'pitchType', 'weather', 'pitchSize', 'offside', 'switchAssist']);
export const NEXT_MATCH_NOTE = 'APPLIES TO THE NEXT MATCH';
export const DEFAULT_OPTIONS = Object.freeze({
  halfLength: 150, difficulty: 'normal', aftertouch: 'normal', pitchType: 'normal', weather: 'clear', offside: true, radar: true,
  quickRestarts: true, sound: 7, music: 3, touchLayout: 'right', zoom: 0, pitchSize: DEFAULT_PITCH_PRESET, switchAssist: 'off',
  keeperAssist: true, posAid: true,   // U17 J2
  uiSize: 'auto',   // U21 G1
  mode: 'arcade', simHalf: 1200,   // U26
});

/**
 * Stored-options schema version. 2 (U4, D-U4-fix-front-1): RADAR defaults to ON (the owner read the
 * 11v11 match as "fewer players": the view shows ~45x34 m, so most of the 22 are off screen; the
 * radar shows all of them). Options saved before v2 always carried radar OFF (the old default,
 * written by every save), so their radar value is dropped once and the new default applies; a
 * choice saved from v2 on is kept.
 */
// 3 (U5, D-U5-design-4 / D-U5-front-2): OFFSIDE defaults to ON (the rule now exists and the
// tactics lean on it). An OFF saved before v3 was only the old default (the option did nothing),
// so it is dropped once like RADAR in v2; a choice saved from v3 on is kept.
// 4 (U10, owner: "make the pitch bigger"): PITCH SIZE defaults to HUGE. A LARGE saved before v4 was
// the old default (every save wrote it), so it is dropped once; any other size, or a choice saved
// from v4 on, is kept.
export const OPTIONS_VERSION = 4;
export function loadOptions(storage = globalThis.localStorage) {
  const o = { ...DEFAULT_OPTIONS };
  try {
    const s = JSON.parse(storage?.getItem('su.options') || '{}');
    const old = !(s.ov >= 2), pre3 = !(s.ov >= 3), pre4 = !(s.ov >= 4);
    for (const d of OPTION_DEFS) {
      if (old && d.key === 'radar') continue;
      if (pre3 && d.key === 'offside') continue;
      if (pre4 && d.key === 'pitchSize' && s.pitchSize === 'large') continue;
      if (d.values && d.values.includes(s[d.key])) o[d.key] = s[d.key];
    }
  } catch { /* corrupt or unavailable storage: defaults */ }
  return o;
}
export function saveOptions(o, storage = globalThis.localStorage) {
  try { storage?.setItem('su.options', JSON.stringify({ ...o, ov: OPTIONS_VERSION })); } catch { /* private mode */ }
}
export function optionText(d, v) {
  if (d.names) return d.names[d.values.indexOf(v)] ?? String(v);
  return String(v).toUpperCase();
}

// ---------------------------------------------------------------------------
// Room codes (hud.md §3.2, §5): 5 symbols, no O / I / 0 / 1
// ---------------------------------------------------------------------------
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LEN = 5;
/** Filter typed/pasted text to code symbols (others are simply ignored, D-DL3). */
export function codeSymbols(text) {
  let out = '';
  const m = /#join=([A-Za-z0-9-]+)/.exec(text || '');
  const src = (m ? m[1] : text || '').toUpperCase();
  for (const ch of src) if (CODE_ALPHABET.includes(ch)) out += ch;
  return out;
}
/** 'K7MQX' → 'K7M-QX'. */
export const formatCode = (c) => (c.length > 3 ? `${c.slice(0, 3)}-${c.slice(3)}` : c);

/** Error code / message → the three player-facing errors (hud.md §3.2). */
export function roomErrorText(err) {
  const s = String(err?.code || err?.message || err || '').toLowerCase();
  if (s.includes('full')) return 'ROOM FULL';
  if ((s.includes('not') && s.includes('found')) || s.includes('bad-code') || s.includes('expire')) return 'ROOM NOT FOUND';
  return 'NETWORK BLOCKED - TRY AGAIN';
}

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------
const W = IDX.WHITE, G = IDX.GREY, R = IDX.RED, P = IDX.PANEL;
const ITEM_HIT = { x0: 40, x1: 279 };
/** Footer hint words per input device: [ok, back]. */
/** U5-fix-front: pause → TACTICAL VIEW hint row (inside the pause panel) and the keys that leave it. */
const VIEW_Y = 178, BOARD_EXIT = new Set(['fire', 'back', 'pause', 'tap', 'tabPrev', 'tabNext']);
const KEY_WORDS = ['ENTER', 'ESC'], PAD_WORDS = ['FIRE', 'B'], TOUCH_WORDS = ['TAP', 'BACK'];
/** U8 CONTROLS table: [action, label] rows and the layout (columns x, first row y, row step, menu items y). */
const KEY_ROWS = [['up', 'UP'], ['down', 'DOWN'], ['left', 'LEFT'], ['right', 'RIGHT'], ['fire', 'FIRE / PASS'], ['shoot', 'SHOOT / HEADER'], ['fire2', 'B / LOFT / TACKLE'], ['thru', 'Y / THROUGH'], ['sprint', 'SPRINT'], ['keeper', 'KEEPER'], ['look', 'LOOK AT BALL'], ['guard', 'CONTAIN / SHIELD'], ['askRun', 'ASK FOR A RUN'], ['askNear', 'ASK FOR SUPPORT']];   // U92: + the last three   // U17 J2: + LOOK (held, single-player camera)
const CT = { x: [36, 140, 222], y0: 53, dy: 8, items: 180 };   // U92: 14 rows, 8 px apart   // U9: 8 rows (THROUGH added); U10: 9 rows (SPRINT), 10 px apart; U11: 10 rows (KEEPER); U17 J2: 11 rows (LOOK), 9 px apart

export function createMenus({ teams, options, env }) {
  let list = teams?.teams || [];
  const m = {
    screen: 'title', prev: [], t: 0, idle: 0, sel: 0, msg: null,
    figures: [],
    options,
    leftWhy: null,                 // 'left' screen: closed reason ('host-left' | 'peer-left' | 'peer-timeout' | …)
  };
  // P1/P2 UI colours (hud.md §0): the scene registers ui:U1/ui:U2 in every renderer's
  // palette, so the menus have them with or without a match (B3-fix-ui; before, the
  // menus read them from the match HUD and fell back to white outside a match)
  const UW = [W, W];
  const U = () => env.ui?.() || env.hud?.()?.U || UW;

  // ---- per-screen state ----
  const room = { obj: null, code: '', status: '', statusInk: W, copiedT: -1e9, entry: '', joining: false, connected: false };
  const ts = {                     // team select
    idx: [0, 1], kit: ['home', 'home'], locked: [false, false], focus: 0, mode: 'cpu', solo: false,   // U16 J1: PLAYER MODE
    cpuAnim: 0, clashT: -1e9, online: null, remoteSel: null,   // U7: remoteSel = the peer's last team-select cursor { room, sel }
  };
  let lastTapItem = -1;
  let confirmQuit = false;
  let fullSel = 0, fullRat = false;   // U65: fullRat = the full-time panel shows the ratings
  const ratingsItem = () => ({ label: fullRat ? 'SUMMARY' : 'RATINGS', x: 176, y: 212, fire: () => { fullRat = !fullRat; } });

  const goalsItem = (x, y) => (env.goals?.()?.of ? [{ label: 'THE GOALS', x, y, fire: () => env.actions('goalsOn') }] : []);   // U80
  let notes = [];   // U80: achievements won in the match just over

  // ---- U6: BALL PHYSICS (view/ball-physics.js) ----
  m.ballOpts = env.ballOpts?.() || loadBallOpts();
  let ballScr = null;
  function ballScreen() {
    if (!ballScr) {
      ballScr = createBallScreen({ T: env.T?.() || {}, env: {
        ui: () => U(), lastDevice: () => env.lastDevice?.(),
        locked: () => !!env.isOnline?.(),
        onChange: (o) => { m.ballOpts = o; saveBallOpts(o); env.actions('ballOpts', o); },
        onBack: () => back(),
      } });
    }
    return ballScr;
  }

  // ---- U6: TEAM EDITOR (view/team-editor.js; owner item 4) ----
  let editor = null;
  function teamEditor() {
    if (!editor) {
      editor = createTeamEditor({ T: env.T?.() || {}, env: {
        ui: () => U(), lastDevice: () => env.lastDevice?.(), textEntry: (on, o) => env.textEntry?.(on, o),
        copy: (t) => env.copy?.(t), download: (n, t) => env.download?.(n, t), ink: (rgb) => env.ink?.(rgb) ?? -1,
        fetchText: (url) => env.fetchText(url), importer: () => env.importer(), wiki: env.wikiModule ? () => env.wikiModule() : null,
        shipped: () => env.shippedTeams?.() || null, customs: () => env.customTeams?.() || [], saveCustoms: (a) => env.saveCustomTeams?.(a),
        onBack: () => back(),
      } });
    }
    return editor;
  }

  // ---- U5: SQUAD / TACTIC (view/squad.js; docs/design/tactics.md §7) ----
  const api = () => env.tactics?.() || null;
  let squad = null, boardSel = 0;
  const sqEnv = { ui: () => U(), lastDevice: () => env.lastDevice?.(), ink: (rgb) => env.ink?.(rgb) ?? -1 };
  function squadScreen() { if (!squad && api()) squad = createSquad({ T: env.T?.() || {}, api: api(), env: sqEnv }); return squad; }
  /** Pre-match: queue of human sides still to pick; picks[side] = { form, lineup, duty, rec }. */
  const pre = { sel: null, queue: [], picks: [null, null], cpu: null, human: 0, cup: null, mgr: null };   // U18 M2: mgr = { teams:[home, away], fixture, edit? }
  // U15: in a cup match the user's nation carries its cup condition (form, fatigue, injuries; cup.applyCupCondition)
  let condMemo = null;
  function teamOf(side) {
    if (pre.mgr) return pre.mgr.teams[side];   // U18 M2: MANAGER fixtures bring their own club teams (not in the list)
    const t = list[ts.idx[side]], c = pre.cup && cup?.cup;
    if (!t || !c || t.code !== c.user) return t;
    if (!condMemo || condMemo.src !== t || condMemo.cup !== c || condMemo.cur !== c.cur) {
      setCupSquad(c, t);
      condMemo = { src: t, cup: c, cur: c.cur, team: applyCupCondition(c, t) };
    }
    return condMemo.team;
  }
  /** CPU side's tactic (tactics.md §6): autoTactic vs the human's current choice (hard reads it). */
  function cpuTactic(humanRes) {
    const a = api(); if (!a || ts.mode !== 'cpu') return null;
    // cup matches: the human may be the away side (pre.human = 1)
    const hs = pre.human | 0, cpu = teamOf(1 - hs), hum = teamOf(hs);
    const r = a.autoTactic(cpu, hum, { difficulty: options.difficulty, seed: pre.seed >>> 0, oppTac: humanRes?.rec, teamsJson: teams });
    return { ...r, code: cpu?.code || 'CPU', name: a.presetName(r.rec?.preset ?? 0) };
  }
  function openSquad(side) {
    const a = api(), sq = squadScreen(), team = teamOf(side);
    if (!a || !sq || !team) return false;
    let saved = loadSavedTactic(a, team);
    // U15: a saved lineup with a player now injured in the cup falls back to the fit XI (the team's starters)
    if ((pre.cup || pre.mgr) && saved?.lineup && saved.lineup.some((n) => team.players.find((p) => p.num === n)?.cupInj > 0)) saved = { ...saved, lineup: null };
    const rec = saved?.rec || a.makeTacRec(0);
    sq.open({
      team, side, mode: 'pre', label: ts.mode === 'local2' ? (side ? 'P2' : 'P1') : 'YOU',
      form: saved?.form || team.formation, lineup: saved?.lineup, duty: saved?.duty, inst: saved?.inst, zones: saved?.zones, rec,
      offside: !!options.offside, kit: team.kits?.[ts.kit[side]] || team.kits?.home,
      // U21 S: v2 screen labels (the legacy screen ignores them)
      doneLabel: pre.mgr?.edit ? 'SAVE' : 'PLAY', ctxLabel: pre.mgr?.edit ? 'TACTIC' : pre.mgr ? 'LEAGUE MATCH' : pre.cup ? 'CUP MATCH' : 'BEFORE THE MATCH',
      cpu: ts.mode === 'cpu' ? { refresh: (res) => cpuTactic(res) } : null,
      // U15: injured cup players cannot be picked (the screen locks them like a subbed-off player)
      ...(pre.cup || pre.mgr ? { lock: (num) => { const p = team.players.find((q) => q.num === num); return p?.cupInj > 0 ? (p.cupSus ? 'BAN' : 'INJ') : null; }, cupCond: true } : {}),
      onDone: (res) => {
        saveTactic(a, team, res);
        if (pre.mgr?.edit) { const ex = pre.mgr.onExit; pre.mgr = null; pre.human = 0; ex?.(); return; }   // U18 M2: SQUAD + TACTIC from the hub
        pre.picks[side] = res; nextSquad();
      },
      onBack: () => {
        if (pre.cup) { pre.cup = null; pre.human = 0; cup.hub(); return; }   // cup: back to the hub
        if (pre.mgr) { const ex = pre.mgr.onExit; pre.mgr = null; pre.human = 0; if (ex) ex(); else mgr.hub(); return; }   // U18 M2: back to the manager hub
        ts.locked = [false, false]; ts.focus = 0; ts.cpuAnim = 0; m.screen = 'teams'; m.sel = 0;
      },
    });
    go('squad', { replace: true });
    return true;
  }
  function nextSquad() {
    const side = pre.queue.shift();
    if (side != null && openSquad(side)) return;
    launch();
  }
  function launch() {
    const sel = pre.sel, picks = pre.picks;
    if (!sel) return;
    if (ts.mode === 'cpu' && api()) {
      const hs = pre.human | 0, c = cpuTactic(picks[hs]);
      if (c) picks[1 - hs] = { form: c.formation, rec: c.rec, duty: c.duty, lineup: pre.mgr?.start ? startingLineup(teamOf(1 - hs), c.formation, env.T()) : c.lineup || null, zones: c.zones || null };   // U76: the men who are on
    }
    // U15: the cup user's nation with its condition goes into the match (offline and to the co-op guest)
    const ov = pre.cup ? [0, 1].map((sd) => teamOf(sd)).find((t) => t && cup?.cup && t.code === cup.cup.user) : null;
    const data = {
      ...sel,
      ...(ov ? { teamOverride: ov } : {}),
      ...(pre.mgr ? { extraTeams: pre.mgr.teams.slice() } : {}),   // U18 M2: both club teams join the match's team list
      tactics: picks.map((p) => p?.rec || null), duties: picks.map((p) => p?.duty || null),
      insts: picks.map((p) => p?.inst || null), zones: picks.map((p) => p?.zones || null),   // U66
      lineups: picks.map((p) => p?.lineup || null), formations: picks.map((p, s) => p?.form || teamOf(s)?.formation || '4-4-2'),
      offside: !!options.offside,
    };
    // U16 J1 (D-U16-J1-5): PLAYER MODE — pick the footballer from the XI before the match starts
    if (ts.solo && !pre.cup && !sel.online) { openPick(data); return; }
    if (sel.online?.solo && !pre.cup) { openPick(data, sel.online); return; }   // U18 J3: online PLAYER MODE (host)
    env.actions('start', data);
    pre.cup = null; pre.human = 0; pre.mgr = null;
  }

  // ---- U16 J1: PLAYER MODE — CHOOSE YOUR PLAYER (the XI of the human side, by formation slot) ----
  // U18 J3 (D-U18-J3-2): online, each side picks from its own team (co-op: the shared team 0) and sends the
  // pick (room.playerPick); pick.locked = our sent pick, pick.remote = the other side's { player, locked }
  const pick = { data: null, xi: [], team: null, ovr: [], online: null, locked: -1, remote: null, note: '', noteT: -1e9 };
  function openPick(data, online = null) {
    if (online && m.screen === 'pickplayer' && pick.online === online) { if (data) pick.data = data; return; }   // U18 J3: already open
    const side = online && !online.coop ? mySide() : 0;
    const team = teamOf(side), a = api();
    pick.data = data; pick.team = team;
    pick.online = online; pick.locked = -1; pick.note = '';
    if (!online) pick.remote = null;
    pick.xi = matchXI(team, data?.lineups?.[side] || null) || [];   // U18 J3: the guest has no data (side = its team)
    pick.ovr = pick.xi.map((p) => playerOvr(a, p));
    go('pickplayer', { replace: true });
    m.sel = Math.min(9, Math.max(0, pick.xi.length - 2));   // a forward by default
  }
  /** OVR as the SQUAD screen shows it (best role suitability in his position group), else a plain mean. */
  function playerOvr(a, p) {
    if (a?.dutiesForRole && a?.roleSuitability) {
      let best = 0;
      try { for (const i of a.dutiesForRole(p.pos === 'GK' ? 'GK' : p.pos)) best = Math.max(best, a.roleSuitability(p, i) | 0); } catch { best = 0; }
      if (best > 0) return Math.min(99, best);
    }
    const ks = p.pos === 'GK' ? ['keeping'] : ['speed', 'shooting', 'passing', 'tackling', 'dribbling'];
    return Math.round(10 * ks.reduce((t, k) => t + (p[k] ?? 5), 0) / ks.length);
  }
  function pickItems() {
    const taken = pickTaken();   // U18 J3: co-op — the friend's locked player cannot be picked
    return pick.xi.map((p, k) => ({ label: `${p.pos.padEnd(3)}${String(p.num).padStart(2)}  ${hudName(p)}`, x: 64, y: 52 + 13 * k,
      disabled: k === taken, fire: () => startSolo(k) }));
  }
  // ---- U18 J3: online PLAYER MODE pick (both sides; the host starts when both picks are locked) ----
  function pickTaken() { return pick.online?.coop && pick.remote?.locked ? pick.remote.player : -1; }
  function pickLock(k) {
    const r = pick.online;
    if (pick.locked >= 0 || k === pickTaken()) return;
    const ok = r.playerPick?.({ player: k, gkAssist: options.keeperAssist !== false, locked: true });
    if (ok === false) { pick.note = 'TAKEN BY YOUR FRIEND'; pick.noteT = m.t; return; }
    pick.locked = k;
    pickTryStart();
  }
  function pickUnlock() {
    if (pick.locked < 0) return false;
    pick.online?.playerPick?.({ player: pick.locked, gkAssist: options.keeperAssist !== false, locked: false });
    pick.locked = -1;
    return true;
  }
  function pickTryStart() {
    const r = pick.online;
    if (!r || r.role !== 'host' || pick.locked < 0 || !pick.remote?.locked || !pick.data) return;
    const data = pick.data; pick.data = null;
    env.actions('start', data);   // room.start reads both picks (net/room.js config.solo)
  }
  function onRemotePick(r, p) {
    pick.remote = { player: p.player, locked: !!p.locked };   // kept also before our pick screen opens
    if (pick.online !== r) return;
    if (m.screen === 'pickplayer' && m.sel === pickTaken()) moveSel(1);
    pickTryStart();
  }
  function onPickRefused(r) {
    if (pick.online !== r) return;
    pick.locked = -1; pick.note = 'TAKEN BY YOUR FRIEND'; pick.noteT = m.t;
  }
  function startSolo(k) {
    if (pick.online) { pickLock(k); return; }   // U18 J3
    const data = pick.data;
    if (!data) return;
    pick.data = null;
    env.actions('start', { ...data, solo: { player: k } });
    pre.cup = null; pre.human = 0;
  }
  function pickBack() {
    if (pick.online) {   // U18 J3: back = unlock the pick, then back to the team select (our team unlocked)
      if (pickUnlock()) return;
      const r = pick.online;
      pick.data = null; pick.online = null;
      ts.locked[mySide()] = false; ts.focus = mySide();
      go('teams', { replace: true }); sendSel();
      if (ts.remoteSel?.room === r) applyRemoteSel(ts.remoteSel.sel);
      updateFigures();
      return;
    }
    pick.data = null;
    ts.locked = [false, false]; ts.focus = 0; ts.cpuAnim = 0;
    go('teams', { replace: true });
    updateFigures();
  }
  function drawPick(L) {
    drawTextC(L, 'CHOOSE YOUR PLAYER', 8, W, { scale: 2 });
    if (!pick.online) drawTextC(L, `${(pick.team?.name || pick.team?.code || '').toUpperCase()}  YOU PLAY ONE FOOTBALLER`, 30, G);
    drawText(L, 'POS NO  NAME', 64, 41, G); drawTextR(L, 'OVR', 262, 41, G);
    const its = pickItems();
    drawItems(L, its);
    its.forEach((it, k) => { const v = pick.ovr[k] ?? 0; drawTextR(L, String(v), 262, it.y, k === m.sel ? U()[0] : v >= 75 ? W : G); });
    // U18 J3: online — our locked pick, the co-op friend's pick, the other side's state
    if (pick.online) {
      const me = pick.online.role === 'host' ? 0 : 1, fr = pick.online.coop;
      if (pick.locked >= 0 && its[pick.locked]) drawText(L, 'YOU', 34, its[pick.locked].y, U()[me]);
      if (fr && pick.remote && its[pick.remote.player]) drawText(L, 'MATE', 270, its[pick.remote.player].y, pick.remote.locked ? U()[1 - me] : G);
      const who = fr ? 'FRIEND' : 'OPPONENT';
      const st = pick.locked >= 0 ? (pick.remote?.locked ? 'STARTING...' : `READY - WAITING FOR ${who}`) : pick.remote?.locked ? `${who} IS READY` : `${who} IS CHOOSING`;
      const note = m.t - pick.noteT < 150 && pick.note;   // the subtitle row: team + the pick state (the list fills 52..191)
      drawTextC(L, `${(pick.team?.code || '').toUpperCase()}  ${note ? pick.note : st}`, 30, note ? R : U()[me]);
    }
    const p = pick.xi[m.sel];
    if (p) {
      const a = (k) => r100(p[k] ?? 5);
      const line = p.pos === 'GK' ? `KEEPING ${a('keeping')}  SPEED ${a('speed')}  PASSING ${a('passing')}`
        : `SPD ${a('speed')} SHO ${a('shooting')} PAS ${a('passing')} TAC ${a('tackling')} DRI ${a('dribbling')}`;
      drawTextC(L, line, 202, W);
      drawTextC(L, p.pos === 'GK' ? 'A LOW DIVE  B MID DIVE  Y: CALL FOR A BACK PASS' : 'NO SWITCHING   B: CALL   Y: CALL INTO SPACE', 216, G);
      drawTextC(L, `HOLD ${keyLabel(keys()[0]?.look?.[0])} OR PAD L3: LOOK AT THE BALL`, 228, G);   // U17 J2
    }
    { const k = keysOf(); hintLine(L, pick.online ? (pick.locked >= 0 ? `${k[1]}:CHANGE` : `▲▼ PLAYER  ${k[0]}:READY  ${k[1]}:BACK`) : `▲▼ PLAYER  ${k[0]}:PLAY  ${k[1]}:BACK`); }   // U18 J3
  }
  /** INTERNATIONAL CUP: PLAY MATCH → the user's SQUAD / TACTIC screen, then the match (user home or away). */
  function playCupMatch(mt) {
    const ih = list.findIndex((t) => t.code === mt.home), ia = list.findIndex((t) => t.code === mt.away);
    if (ih < 0 || ia < 0) return;
    ts.mode = 'cpu'; ts.online = null; ts.idx = [ih, ia]; ts.locked = [true, true]; ts.cpuAnim = 0;
    ts.kit = resolveKits(list[ih], list[ia], ['home', 'home']).kits.slice();
    pre.human = mt.userSide | 0;
    pre.cup = { id: mt.id, round: mt.round, knockout: !!mt.knockout, userSide: mt.userSide | 0, ...(mt.cond ? { cond: mt.cond } : {}) };   // U11: the fixture's pitch + weather
    // CO-OP: local (mt.players 2: P1 + P2 on the user's nation) or online (mt.online: the cup room; host)
    pre.sel = { mode: 'cpu', home: mt.home, away: mt.away, kits: ts.kit.slice(), online: mt.online || null,
      knockout: !!mt.knockout, cup: pre.cup, humanSide: mt.userSide | 0, ...(mt.players === 2 && !mt.online ? { coop: true } : {}) };
    pre.picks = [null, null];
    pre.seed = (Math.imul(m.t + 13, 2654435761) >>> 0);
    pre.queue = [mt.userSide | 0];
    if (!api()) { launch(); return; }
    nextSquad();
  }
  // ---- U18 M2: MANAGER — play the user's fixture (club teams built by view/manager-screens.js) ----
  /** mt = nextUserFixture(career) + teams [home, away] (teams.json shape; the user's with its condition). */
  function playMgrMatch(mt) {
    const [th, ta] = mt.teams;
    ts.mode = 'cpu'; ts.online = null; ts.solo = false; ts.cpuAnim = 0;
    ts.kit = resolveKits(th, ta, ['home', 'home']).kits.slice();
    pre.human = mt.userSide | 0; pre.cup = null;
    pre.mgr = { teams: [th, ta], fixture: mt.id };
    pre.sel = { mode: 'cpu', home: th.code, away: ta.code, kits: ts.kit.slice(), online: null, humanSide: mt.userSide | 0, ...(mt.knockout ? { knockout: true, ...(mt.firstLeg ? { firstLeg: mt.firstLeg } : {}) } : {}),   // U64: a cup tie; U65: its first leg
      ...(mt.solo != null ? { solo: { player: mt.solo } } : {}),   // U81
      ...(mt.watch ? { watch: true } : {}),   // U88
      mgr: { id: mt.id, userSide: mt.userSide | 0, ...(mt.pro ? { pro: true } : {}), ...(mt.cond ? { cond: mt.cond } : {}), ...(mt.derby ? { derby: true } : {}), ...(mt.seats ? { seats: mt.seats } : {}) }, ...(mt.ads ? { ads: mt.ads } : {}), ...(mt.rules ? { rules: mt.rules } : {}), ...(mt.start ? { start: mt.start } : {}) };   // U21: season rules; U65: ads; U76: start
    pre.picks = [null, null];
    if (mt.direct) { pre.picks[mt.userSide | 0] = mt.pick || null; pre.mgr.start = !!mt.start; launch(); return; }   // U81: the coach names the eleven
    if (mt.start) { pre.picks[mt.userSide | 0] = mt.pick || null; pre.mgr.start = true; launch(); return; }   // U76: the men and the orders come from the bench
    pre.seed = (Math.imul(m.t + 29, 2654435761) >>> 0);
    pre.queue = [mt.userSide | 0];
    if (!api()) { launch(); return; }
    nextSquad();
  }
  /** Hub → SQUAD + TACTIC: the pre-match screen without a match (the pick is saved, then back to the hub). */
  function editMgrTactic({ team, opp, userSide = 0, onExit }) {
    const teamsLR = userSide ? [opp, team] : [team, opp];
    ts.mode = 'cpu'; ts.online = null; ts.solo = false;
    ts.kit = resolveKits(teamsLR[0], teamsLR[1], ['home', 'home']).kits.slice();
    pre.human = userSide | 0; pre.cup = null; pre.sel = null;
    pre.mgr = { teams: teamsLR, edit: true, onExit };
    if (!openSquad(userSide | 0)) { pre.mgr = null; onExit?.(); }
  }

  /** Pause → TACTICS for one local human team h = { team (0/1), label, side }. */
  function openPauseTactics(h) {
    const a = api(), sq = squadScreen(), st = env.state?.();
    if (!a || !sq || !st) return;
    const teamObj = env.matchTeams?.()?.[h.team];
    const lineup = st.players.slice(h.team * 11, h.team * 11 + 11).map((p) => p.num);
    const rec = st.tac?.[h.team] ? { ...st.tac[h.team] } : a.makeTacRec(0);
    // U6 (D-U6-front-1): substitutions + position swaps in the pause (GAME's rule: subs left,
    // subbed-off / sent-off players locked); the change goes to the sim with the tactic
    const subs0 = a.subInfo(st, h.team);
    // U6-fix: changes still queued for the next dead ball count as made (lineup, subs left, locks)
    const pend = env.pendingSquad?.(h.team) || [], pendOff = new Set();
    for (const c of pend) {
      if (c.kind === 'swap') { const i = lineup.indexOf(c.a), j = lineup.indexOf(c.b); if (i >= 0 && j >= 0) [lineup[i], lineup[j]] = [lineup[j], lineup[i]]; }
      else if (c.kind === 'sub') { const i = lineup.indexOf(c.out); if (i >= 0) lineup[i] = c.in; pendOff.add(c.out); }
    }
    const subs = { ...subs0, left: Math.max(0, subs0.left - pendOff.size), lock: (n) => subs0.lock(n) || (pendOff.has(n) ? 'OFF' : null) };
    const kitKey = env.matchKits?.()?.[h.team] || 'home';
    sq.open({
      team: teamObj, side: h.side ?? 0, mode: 'pause', label: h.label, tab: 'tactic',
      form: st.form?.[h.team], lineup, duty: st.duty?.[h.team] ? a.resolveDuty(st, h.team) : null, rec,
      inst: a.instOf(st, h.team), zones: a.zonesOf(st, h.team),
      offside: !!(st.aux?.offRule ?? options.offside), kit: teamObj?.kits?.[kitKey] || teamObj?.kits?.home,
      subs, lock: (num) => subs.lock(num),
      // U17 J2 (D-U17-J2-7): the single player of this team is never subbed off (teams.squadCheck 'solo' too)
      fixed: (num) => [0, 1].some((s) => st.ctl?.[s]?.solo && st.ctrlOf[s] >= 0 && st.players[st.ctrlOf[s]].team === h.team && st.players[st.ctrlOf[s]].num === num),
      energy: (k) => { const p = env.state?.()?.players[h.team * 11 + k]; return p ? p.stamina ?? 1 : 1; },
      onDone: (res) => {
        env.actions('setTactic', { team: h.team, form: res.form, rec: res.rec, duty: res.duty, inst: res.inst, zones: res.zones,
          ...(res.changes.length ? { lineup: res.lineup, changes: res.changes } : {}) });
        env.actions('resume');
      },
      // U6-fix: BACK keeps (applies) pending changes instead of dropping them silently
      onBack: (res) => {
        if (res) {
          env.actions('setTactic', { team: h.team, form: res.form, rec: res.rec, duty: res.duty, inst: res.inst, zones: res.zones,
            ...(res.changes.length ? { lineup: res.lineup, changes: res.changes } : {}) });
          m.pauseNote = res.changes.length ? `${res.changes.length} CHANGE${res.changes.length > 1 ? 'S' : ''} APPLIED` : 'TACTIC APPLIED';
          m.pauseNoteT = m.t;
        }
        m.screen = 'pause'; m.sel = 0;
      },
    });
    go('squad', { replace: true });
  }

  // ---- U8: CONTROLS — keyboard remap (owner: "remappable buttons, keyboard at least") ----
  const ctl = { col: 0, wait: false, padWait: null, note: '', noteT: -1e9, lastTap: -1 };
  const keys = () => env.bindings?.() || DEFAULT_BINDINGS;
  function setKeys(b) { env.setBindings?.(b); }
  const defaultKeys = () => { const b = keys(); return KEY_ACTIONS.every((a) => b[0][a]?.[0] === DEFAULT_BINDINGS[0][a][0] && b[1][a]?.[0] === DEFAULT_BINDINGS[1][a][0]); };
  function note(t) { ctl.note = t; ctl.noteT = m.t; }
  function startCapture() { ctl.wait = true; env.captureKey?.(true); }
  function stopCapture() { ctl.wait = false; env.captureKey?.(false); }
  // U24 (D-U24-6): the pad's in-match buttons (input/gamepad.js PAD_ACTIONS): the next button pressed
  const PAD_LABEL = { fire: 'PASS / SWITCH', fire2: 'LOFT / TACKLE', shoot: 'SHOOT / HEADER', thru: 'THROUGH', sw: 'SWITCH / ASK MATE', sprint: 'SPRINT', look: 'LOOK AT BALL', keeper: 'TAKE THE KEEPER', guard: 'CONTAIN / SHIELD' };   // U92: + guard
  const padMap = () => env.padMap?.() || DEFAULT_PAD_MAP;
  const defaultPad = () => PAD_ACTIONS.every((a) => padMap()[a].join() === DEFAULT_PAD_MAP[a].join());
  function setPadMap(mp) { env.setPadMap?.(mp); }
  const rstick = () => env.rstick?.() !== false;               // U56: right-stick dribbles
  function setRstick(on) { env.setRstick?.(on); }
  function startPadCapture(a) { if (ctl.wait) stopCapture(); ctl.padWait = a; env.capturePad?.(true); }
  function stopPadCapture() { ctl.padWait = null; env.capturePad?.(false); }
  function controlsInput(ev) {
    const t = ev.type;
    if (ctl.padWait) {
      if (t === 'padcap') {
        const a = ctl.padWait; stopPadCapture();
        if (PAD_RESERVED.has(ev.btn)) { note(`${padLabel(ev.btn)} IS RESERVED`); return; }
        const before = padMap(), other = PAD_ACTIONS.find((b) => b !== a && before[b].includes(ev.btn));
        setPadMap(rebindPad(before, a, ev.btn));
        note(other ? `PAD ${padLabel(ev.btn)}: ${PAD_LABEL[a]} (SWAPPED WITH ${PAD_LABEL[other]})` : `PAD ${PAD_LABEL[a]}: ${padLabel(ev.btn)}`);
      } else if (t === 'back' || t === 'fire' || t === 'keycap') stopPadCapture();   // a key cancels
      return;
    }
    if (ctl.wait) {
      if (t === 'keycap') {
        stopCapture();
        if (ev.code === 'Escape') return;
        if (RESERVED_KEYS.has(ev.code)) { note(`${keyLabel(ev.code)} IS RESERVED`); return; }
        const a = KEY_ROWS[m.sel][0], before = keys();
        let other = null;   // the action that had this key (it gets ours: a swap)
        for (let q = 0; q < 2; q++) for (const k of KEY_ACTIONS) if ((q !== ctl.col || k !== a) && before[q][k].includes(ev.code)) other = [q, k];
        setKeys(rebind(before, ctl.col, a, ev.code));
        note(other ? `SWAPPED WITH P${other[0] + 1} ${KEY_ROWS.find((r) => r[0] === other[1])[1]}` : `P${ctl.col + 1} ${KEY_ROWS[m.sel][1]}: ${keyLabel(ev.code)}`);
      } else if (ev.pad != null && (t === 'back' || t === 'fire')) stopCapture();   // a pad cancels
      return;
    }
    const its = items(), it = its[m.sel];
    if (t === 'up') moveSel(-1);
    else if (t === 'down') moveSel(1);
    else if ((t === 'left' || t === 'right') && it?.row) ctl.col = t === 'left' ? 0 : 1;
    else if (t === 'fire') it?.fire?.();
    else if (t === 'back') back();
    else if (t === 'tap') {
      for (let i = 0; i < its.length; i++) {
        const r = its[i];
        if (ev.y < r.y - 3 || ev.y >= r.y + 10 || ev.x < 20 || ev.x > 300) continue;
        const col = r.row && ev.x >= CT.x[2] - 6 ? 1 : 0;
        if (ctl.lastTap === i && m.sel === i && (!r.row || col === ctl.col)) { ctl.lastTap = -1; r.fire?.(); }
        else { m.sel = i; if (r.row) ctl.col = col; ctl.lastTap = i; }
        return;
      }
    }
  }

  // ---- generic item lists ----
  /** Items of the current screen: { label, x, y, disabled?, hint?, fire?(), left?(), right?(), value?() }. */
  function items() {
    switch (m.screen) {
      case 'play': {
        const touch = env.touchOnly?.();
        const hint2 = touch ? 'NEEDS 2 PADS OR KEYBOARD' : env.hasSecondDevice?.() ? null : defaultKeys() ? 'P2: WASD+F' : 'P2 KEYS: SEE CONTROLS';
        const out = [
          { label: 'VS CPU', fire: () => openTeams('cpu') },
          // U16 J1 (D-U16-J1-5): single-player mode — you are ONE footballer of your team for the whole match
          { label: 'PLAYER MODE', fire: () => openTeams('cpu', null, true) },
          { label: 'PRACTICE', fire: () => go('practice') },   // U56: one man to beat; U78: challenges with a score
          { label: 'INTERNATIONAL CUP', fire: () => cup.open() },
          { label: 'PLAYER CAREER', fire: () => pro.open() },   // U81
          { label: 'MANAGER', fire: () => mgr.open() },   // U18 M2: 1990-91 club seasons (view/manager-screens.js)
          { label: 'LOCAL 2 PLAYERS', disabled: !!touch, hint: hint2, fire: () => openTeams('local2') },
          { label: 'ONLINE: CREATE ROOM', fire: () => createRoom() },
          // U8 (owner: online with both players on the same team): co-op vs the CPU
          { label: 'ONLINE: CO-OP ROOM', fire: () => createRoom(true) },
          { label: 'ONLINE: JOIN ROOM', fire: () => go('join') },
          { label: 'OPTIONS', fire: () => go('options') },
          { label: 'ACHIEVEMENTS', fire: () => go('feats') },   // U80
          { label: 'TEAM EDITOR', fire: () => go('editor') },   // U6: real squads from Wikipedia / CSV
          ...(env.debugTune ? [{ label: 'DEBUG', fire: () => go('debug') }] : []),   // ?debug: view/debug-menu.js
          { label: 'BACK', fire: () => go('title') },
        ];
        let y = 64;
        const dy = out.length > 13 ? 12 : out.length > 11 ? 13 : 14;   // U18 M2: MANAGER row added (12 rows; 13 with ?debug)
        out.forEach((it) => { it.x = 88; it.y = y; y += dy + (it.hint ? 8 : 0); });
        return out;
      }
      case 'practice': {
        // U56 (D-U56-3): one man to beat, again and again (game/drill.js); U78: ten attempts with a score (game/challenge.js)
        const best = loadBests(), at = (drill) => () => env.actions('start', { mode: 'cpu', home: 'BRA', away: 'ARG', drill });
        const out = Object.keys(CHALLENGES).map((k) => ({ label: CHALLENGES[k].title, x: 60, hint: best[k] ? `BEST ${best[k]}` : null, fire: at(k) }));
        out.push({ label: 'DRIBBLE', x: 60, fire: at('dribble') }, { label: 'BACK', info: 1, x: 60, fire: () => back() });
        out.forEach((it, i) => { it.y = 76 + 22 * i; });
        return out;
      }
      case 'feats': return [{ label: 'BACK', x: 40, y: 236, fire: () => back() }];   // U80
      case 'goals': return [   // U80: the goals of the match, after it
        { label: (env.goals?.()?.n || 0) < (env.goals?.()?.of || 0) ? 'NEXT GOAL' : 'AGAIN', x: 56, y: 236, fire: () => env.actions('goalNext') },
        { label: 'BACK', x: 200, y: 236, fire: () => env.actions('goalsOff') },
      ];
      case 'options': {
        const online = env.isOnline?.();
        const out = OPTION_DEFS.filter((d) => !d.v2).map((d, i) => ({
          label: d.label, x: 40, y: OPT_Y0 + OPT_DY * i, def: d,
          disabled: online && !ONLINE_OPTIONS.has(d.key) && !d.sub,
          // online: PITCH SIZE shows the match's (the host's) pitch; ZOOM the level in use
          value: d.values ? () => (d.key === 'pitchSize' && online ? (env.matchPitch?.() || options.pitchSize)
            : (d.key === 'pitchType' || d.key === 'weather') && online && env.matchCond?.() ? env.matchCond()[d.key === 'pitchType' ? 'surface' : 'weather']   // U11: the host's
            : d.key === 'zoom' && env.zoomOffset ? env.zoomOffset() : options[d.key]) : null,
          fire: d.sub ? () => go(d.sub) : () => cycle(d, 1),
          left: d.values ? () => cycle(d, -1) : null,
          right: d.values ? () => cycle(d, 1) : null,
        }));
        out.push({ label: 'BACK', x: 40, y: OPT_Y0 + OPT_DY * out.length, fire: () => back() });
        return out;
      }
      case 'controls': {
        // U8: 7 key rows (U9: 8, U10: 9) (the table; drawn by drawControls) + RESET KEYS / HOW TO PLAY / BACK
        const out = KEY_ROWS.map(([a, label], i) => ({ label, key: a, x: CT.x[0], y: CT.y0 + CT.dy * i, row: true, fire: () => startCapture() }));
        out.push({ label: 'RESET KEYS', x: 40, y: CT.items, fire: () => { setKeys(DEFAULT_BINDINGS); note('KEYS RESET'); } });
        out.push({ label: 'HOW TO PLAY', x: 40, y: CT.items + 13, fire: () => go('howto') });
        out.push({ label: 'BACK', x: 40, y: CT.items + 26, fire: () => back() });
        return out;
      }
      case 'howto':
        return [{ label: 'BACK', x: 40, y: 224, fire: () => back() }];
      case 'create':
        // U18 J3 (D-U18-J3-2): MODE row — TEAM (the whole side, as before) or PLAYER (each human is one footballer)
        return [{ label: 'COPY LINK', x: 88, y: room.cup ? 160 : 152, fire: () => copyLink() },
          ...(room.cup ? [] : [{ label: `MODE: ${room.solo ? 'PLAYER' : 'TEAM'}`, x: 88, y: 165, fire: () => toggleSolo(), left: () => toggleSolo(), right: () => toggleSolo() }])];
      case 'join':
        return [{ label: 'JOIN', x: 88, y: 160, disabled: room.entry.length < CODE_LEN || room.joining, fire: () => joinRoom() }];
      case 'pause': {
        if (confirmQuit) return [];
        // U5: TACTICS (one row per local human team; local 2P: P1 and P2)
        const hum = env.humanTeams?.() || [];
        const out = [{ label: 'RESUME', x: 104, y: 112, fire: () => env.actions('resume') }];
        hum.forEach((h) => out.push({ label: hum.length > 1 ? `TACTICS ${h.label}` : 'TACTICS', x: 104, fire: () => openPauseTactics(h) }));
        out.push({ label: 'OPTIONS', x: 104, fire: () => go('options') });
        if (env.debugTune) out.push({ label: 'DEBUG', x: 104, fire: () => go('debug') });   // ?debug: live tuning
        if (env.capturePoses) out.push({ label: 'CAPTURE POSES', x: 104, fire: () => { env.capturePoses(); } });   // ?debug: POSE INSPECTOR
        out.push({ label: 'QUIT MATCH', x: 104, fire: () => { confirmQuit = true; } });
        // > 5 rows (local 2P / ?debug extras): a 10-px step keeps the last row above the TACTICAL VIEW hint (VIEW_Y)
        const dy = out.length > 5 ? 10 : 12;
        out.forEach((it, i) => { it.y = 112 + dy * i; });
        return out;
      }
      case 'pickplayer': return pickItems();   // U16 J1
      case 'left':
        return [{ label: 'MAIN MENU', x: 116, y: 160, fire: () => env.actions('mainMenu') }];
      case 'full':
        // INTERNATIONAL CUP match: CONTINUE (→ round results → hub) instead of REMATCH / NEW TEAMS
        if (env.cupMatch?.() || env.mgrMatch?.()) return [
          { label: 'CONTINUE', x: 56, y: 200, fire: () => env.actions(env.mgrMatch?.() ? 'mgrContinue' : 'cupContinue') },   // U18 M2: manager too
          { label: 'MAIN MENU', x: 176, y: 200, fire: () => env.actions('mainMenu') },
          ratingsItem(), ...goalsItem(56, 212),
        ];
        return [
          { label: 'REMATCH', x: 56, y: 200, fire: () => env.actions('rematch') },
          { label: 'NEW TEAMS', x: 176, y: 200, fire: () => env.actions('newTeams') },
          { label: 'MAIN MENU', x: 56, y: 212, fire: () => env.actions('mainMenu') },
          ratingsItem(), ...goalsItem(56, 224),
        ];
      default: return cup.items(m.screen) || mgr.items(m.screen) || [];   // U18 M2: + manager screens
    }
  }

  function cycle(d, dir) {
    if (!d.values) return;
    // zoom: step from the level in use (the stored offset may be clamped on this screen), no wrap
    if (d.key === 'zoom') { env.zoomStep?.(dir); return; }
    const i = d.values.indexOf(options[d.key]);
    const n = d.values.length;
    options[d.key] = d.values[d.bar ? Math.max(0, Math.min(n - 1, i + dir)) : (i + dir + n) % n];
    if (m.prev.includes('pause') && NEXT_MATCH_OPTIONS.has(d.key)) m.nextNote = d.key;   // U95
    env.actions('options', options);
  }

  // ---- navigation ----
  function go(name, opts = {}) {
    if (!opts.replace && m.screen !== name) m.prev.push(m.screen);
    if (name === 'options') m.nextNote = null;   // U95
    m.screen = name; m.sel = 0; m.idle = 0; lastTapItem = -1; confirmQuit = false;
    env.textEntry?.(name === 'join');
    if (name === 'ball') ballScreen().open(m.ballOpts);
    if (name === 'editor') teamEditor().open();
    if (name === 'debug') env.debugTune?.open({ back, go, menus: m });
    const its = items();
    while (m.sel < its.length && its[m.sel].disabled) m.sel++;
    if (m.sel >= its.length) m.sel = 0;
  }
  function back() {
    const s = m.screen;
    if (s === 'create' || s === 'join') closeRoom();
    if (s === 'pause') { env.actions('resume'); return; }
    if (s === 'half' || s === 'full' || s === 'left') return;
    const p = m.prev.pop();
    if (s === 'editor') env.textEntry?.(false);
    if (s === 'goals') { env.actions('goalsOff'); return; }
    if (s === 'practice') { go('play', { replace: true }); m.sel = 2; return; }
    if (s === 'controls' && ctl.wait) { stopCapture(); return; }
    if (s === 'controls' && ctl.padWait) { stopPadCapture(); return; }
    if (s === 'options' || s === 'controls' || s === 'ball' || s === 'howto') { m.screen = p || 'title'; m.sel = s === 'howto' ? KEY_ROWS.length + 1 : 0; env.textEntry?.(false); return; }
    go(p || 'title', { replace: true });
    if (m.screen === 'title') m.prev.length = 0;
  }
  function moveSel(dir) {
    const its = items(); if (!its.length) return;
    let i = m.sel;
    for (let k = 0; k < its.length; k++) {
      i = (i + dir + its.length) % its.length;
      if (!its[i].disabled) { m.sel = i; return; }
    }
  }

  // ---- team select ----
  function openTeams(mode, online = null, solo = false) {
    ts.mode = mode; ts.locked = [false, false]; ts.focus = 0; ts.online = online;
    ts.solo = !!solo && mode === 'cpu' && !online;   // U16 J1: PLAYER MODE (offline vs CPU only in v1)
    if (ts.idx[0] === ts.idx[1]) ts.idx[1] = (ts.idx[0] + 1) % list.length;
    ts.kit = ['home', 'home'];
    go('teams');
    if (online) {
      // U7 (owner: "online, the opponent should choose his team"): each side drives its own panel
      // (host left, guest right) and sends its cursor; the other side's arrives as 'teamsel'
      ts.focus = mySide();
      if (ts.remoteSel && ts.remoteSel.room === online) applyRemoteSel(ts.remoteSel.sel);
      sendSel();
    }
    updateFigures();
  }
  // ---- U7: online team select (net/room.js teamSel / 'teamsel') ----
  function mySide() { return ts.online && ts.online.role !== 'host' ? 1 : 0; }
  function sendSel() {
    const me = mySide();
    ts.online?.teamSel?.({ code: list[ts.idx[me]]?.code, kit: ts.kit[me], locked: ts.locked[me], team: list[ts.idx[me]] });
  }
  function onRemoteSel(r, sel) {
    ts.remoteSel = { room: r, sel };
    // U18 J3: the other side went back to the team select from the PLAYER MODE pick: so do we
    if (m.screen === 'pickplayer' && pick.online === r && !sel.locked) {
      pickUnlock(); pick.data = null; pick.online = null; pick.remote = null;
      ts.locked[mySide()] = false; ts.focus = mySide(); go('teams', { replace: true }); sendSel();
    }
    if (m.screen === 'teams' && ts.online === r) applyRemoteSel(sel);
  }
  /** U18 J3: both teams locked online — the host starts (PLAYER MODE: the pick first, both sides). */
  function onlineBothLocked() {
    if (!(ts.locked[0] && ts.locked[1])) return;
    if (ts.online.role === 'host') startFromTeams();
    else if (ts.online.solo) openPick(null, ts.online);
  }
  function applyRemoteSel(sel) {
    const other = 1 - mySide();
    let i = list.findIndex((t) => t.code === sel.code);
    if (i < 0 && sel.team) { list = list.concat([{ ...sel.team, remote: true }]); i = list.length - 1; }   // the peer's custom team (shown only)
    if (i < 0) return;
    ts.idx[other] = i; ts.kit[other] = sel.kit; ts.locked[other] = !!sel.locked;
    updateFigures();
    if (ts.online) onlineBothLocked();   // U18 J3 (was: host only)
  }
  function onlineTeamsInput(ev) {
    const side = mySide(), t = ev.type;
    if (t === 'left' || t === 'right') {
      if (ts.locked[side]) return;
      ts.idx[side] = (ts.idx[side] + (t === 'left' ? -1 : 1) + list.length) % list.length;
      ts.kit[side] = 'home';
      if (ts.idx[0] === ts.idx[1]) ts.idx[side] = (ts.idx[side] + (t === 'left' ? -1 : 1) + list.length) % list.length;
      updateFigures(); sendSel();
    } else if (t === 'up' || t === 'down') {
      if (ts.locked[side] || !list[ts.idx[side]]?.kits?.away) return;
      ts.kit[side] = ts.kit[side] === 'home' ? 'away' : 'home';
      updateFigures(); sendSel();
    } else if (t === 'fire' || t === 'pause') {
      if (ts.locked[side]) return;
      ts.locked[side] = true; sendSel();
      onlineBothLocked();   // U18 J3 (was: host only)
    } else if (t === 'back') {
      if (ts.locked[side]) { ts.locked[side] = false; sendSel(); return; }
      closeRoom(); go('play', { replace: true });
    }
  }
  function clashFix() {
    // same resolver (and OKLab threshold) as the match view, so the kits shown
    // here are the kits drawn in the match (B3-fix-render: shirt dE >= 0.20)
    const a = list[ts.idx[0]], b = list[ts.idx[1]];
    const k = resolveKits(a, b, ts.kit).kits;
    if (k[0] !== ts.kit[0] || k[1] !== ts.kit[1]) { ts.kit = k.slice(); ts.clashT = m.t; }
  }
  function updateFigures() {
    m.figures = [0, 1].map((side) => ({ side, team: list[ts.idx[side]], kit: ts.kit[side] }));
    env.actions('figures', m.figures);
  }
  function teamsInput(ev) {
    // local 2P: P2 keys / pad 1 drive the right panel
    const p2 = ts.mode === 'local2' && (ev.pad === 1 || /^Key[WASDFG]$/.test(ev.code || ''));
    const side = ts.mode === 'local2' ? (p2 ? 1 : 0) : ts.focus;
    const t = ev.type;
    if (ts.online) { onlineTeamsInput(ev); return; }   // U7: each side picks its own team
    // VS CPU: the CPU is still picking (cursor animation) — only BACK is taken, so a
    // quick second FIRE cannot confirm a team the screen never showed (B3-fix-ui)
    if (ts.mode === 'cpu' && ts.cpuAnim > 0 && t !== 'back') return;
    if (t === 'left' || t === 'right') {
      if (ts.locked[side]) return;
      ts.idx[side] = (ts.idx[side] + (t === 'left' ? -1 : 1) + list.length) % list.length;
      ts.kit[side] = 'home';
      if (ts.idx[0] === ts.idx[1]) ts.idx[side] = (ts.idx[side] + (t === 'left' ? -1 : 1) + list.length) % list.length;
      clashFix(); updateFigures();
    } else if (t === 'up' || t === 'down') {
      if (ts.locked[side] || !list[ts.idx[side]]?.kits?.away) return;
      ts.kit[side] = ts.kit[side] === 'home' ? 'away' : 'home';
      clashFix(); updateFigures();
    } else if (t === 'fire' || t === 'pause') {
      if (t === 'pause') ts.quick = true;              // U5: START = QUICK START (skip SQUAD/TACTIC)
      if (ts.locked[side]) { if (t === 'pause' && ts.locked[0] && ts.locked[1]) startFromTeams(); return; }
      ts.locked[side] = true;
      if ((ts.mode === 'cpu' || ts.online) && side === 0) {
        // CPU picks a random non-clashing team (cursor animates over 10 teams in 0.6 s); P1 can override.
        ts.focus = 1;
        if (ts.mode === 'cpu') ts.cpuAnim = 36;
      }
      if (ts.locked[0] && ts.locked[1]) startFromTeams();
    } else if (t === 'back') {
      if ((ts.mode === 'cpu' || ts.online) && side === 1 && ts.online?.role !== 'guest') { ts.locked[0] = false; ts.locked[1] = false; ts.focus = 0; ts.cpuAnim = 0; return; }
      if (ts.locked[side]) { ts.locked[side] = false; return; }
      if (ts.online) { closeRoom(); go('play', { replace: true }); return; }
      back();
    }
  }
  // ---- U21 G1: team select by pointer (v2 screen, view/menus-ui/teams.js) ----
  /** The side a local pointer may change now (or false): local 2P both, online our own, vs CPU the focused one. */
  function teamsCanEdit(side) {
    if (ts.locked[side]) return false;
    if (ts.online) return side === mySide();
    if (ts.mode === 'cpu' && ts.cpuAnim > 0) return false;
    return ts.mode === 'local2' || side === ts.focus;
  }
  /** Pick team i of the list for a side (the team list rows); the other side's team is skipped. */
  function pickTeam(side, i) {
    if (!teamsCanEdit(side) || i < 0 || i >= list.length || i === ts.idx[1 - side] || list[i]?.remote) return false;
    ts.idx[side] = i; ts.kit[side] = 'home';
    if (!ts.online) clashFix();
    updateFigures();
    if (ts.online) sendSel();
    return true;
  }
  /** A legacy team-select event for one side (pad 1 = P2 in local 2P; others use the focused side). */
  function teamsEv(side, type) { teamsInput({ type, pad: ts.mode === 'local2' ? side : undefined }); }
  function startFromTeams() {
    // U5: the SQUAD / TACTIC screen of each local human side first (vs CPU: P1; local 2P: P1
    // then P2; online host: his side), unless QUICK START (START on the team select).
    pre.sel = { mode: ts.mode, home: list[ts.idx[0]]?.code, away: list[ts.idx[1]]?.code, kits: ts.kit.slice(), online: ts.online };
    pre.picks = [null, null];
    pre.seed = (Math.imul(m.t + 13, 2654435761) >>> 0);
    const quick = ts.quick; ts.quick = false;
    if (quick || !api()) {
      // quick start: the last saved tactic of each human side (or the defaults)
      const a = api();
      if (a) for (const s of humanSides()) { const sv = loadSavedTactic(a, teamOf(s)); if (sv) pre.picks[s] = sv; }
      launch(); return;
    }
    pre.queue = humanSides();
    nextSquad();
  }
  // online: no SQUAD screen until net/room.js carries the picks (room.start keeps only its own
  // config fields, so a host-only pick would not reach the guest; D-U5-front-5)
  function humanSides() { return ts.online ? [] : ts.mode === 'local2' ? [0, 1] : [0]; }

  // ---- rooms ----
  async function createRoom(coop = false, cupMode = false) {
    go('create');
    Object.assign(room, { obj: null, code: '', status: 'WAITING FOR FRIEND', statusInk: W, connected: false, coop, cup: cupMode, solo: false });   // U18 J3: + solo (MODE row)
    try {
      const api = await env.roomApi();
      const r = await api.createRoom({ ...(env.roomOpts?.() || {}), ...(coop ? { coop: true } : {}), ...(cupMode ? { cup: true } : {}) });
      if (m.screen !== 'create') { r.close?.(); return; }
      room.obj = r; room.code = codeSymbols(r.code).slice(0, CODE_LEN) || r.code;
      if (room.solo) r.setSolo?.(true);   // U18 J3: MODE changed while the room was being registered
      wireRoom(r);
    } catch (e) { room.status = roomErrorText(e); room.statusInk = R; }
  }
  async function joinRoom() {
    if (room.entry.length < CODE_LEN || room.joining) return;
    room.joining = true; room.status = 'CONNECTING'; room.statusInk = W;
    try {
      const api = await env.roomApi();
      const r = await api.joinRoom(room.entry, env.roomOpts?.() || {});
      if (m.screen !== 'join') { r.close?.(); return; }
      room.obj = r; wireRoom(r);
      // joinRoom resolves after the handshake: its 'ready' may already have fired
      if (r.status === 'lobby' || r.status === 'playing' || r.peer) onReady(r);
    } catch (e) { room.status = roomErrorText(e); room.statusInk = R; room.joining = false; }
  }
  function wireRoom(r) {
    env.actions('room', r);
    r.on?.('peer', () => { room.status = 'CONNECTED!'; room.statusInk = U()[0]; });
    r.on?.('ready', () => onReady(r));
    r.on?.('teamsel', (sel) => onRemoteSel(r, sel));   // U7: the other side's team-select cursor
    r.on?.('playerpick', (p) => onRemotePick(r, p));      // U18 J3: PLAYER MODE picks
    r.on?.('playerpickNo', () => onPickRefused(r));
    r.on?.('error', (e) => { room.status = roomErrorText(e); room.statusInk = R; room.joining = false; });
    r.on?.('closed', () => { if (room.obj === r && !room.connected) { room.status = 'NETWORK BLOCKED - TRY AGAIN'; room.statusInk = R; } room.joining = false; });
    r.on?.('status', (s) => { if (typeof s === 'string' && !room.connected && /connect/i.test(s)) room.status = 'CONNECTING'; });
  }
  function onReady(r) {
    if (room.connected) return;
    room.status = 'CONNECTED!'; room.statusInk = U()[0]; room.connected = true;
    // CUP co-op rooms skip the team select: the host's cup hub (both sides; view/cup-screens.js)
    setTimeout(() => { if (room.obj === r && (m.screen === 'create' || m.screen === 'join')) { if (r.cupRoom) cup.online(r); else openTeams('online', r); } }, 600);
  }
  function toggleSolo() { room.solo = !room.solo; room.obj?.setSolo?.(room.solo); }   // U18 J3
  function closeRoom() {
    try { room.obj?.close?.(); } catch { /* already closed */ }
    room.obj = null; room.joining = false; room.connected = false;
  }
  function copyLink() {
    if (!room.code) return;
    env.copy?.(`${location.origin}${location.pathname}#join=${room.code}`).then?.(() => { room.copiedT = m.t; });
    room.copiedT = m.t;
  }

  // ---- input ----
  function handleTap(ev) {
    const its = items();
    for (let i = 0; i < its.length; i++) {
      const it = its[i];
      const x0 = m.screen === 'full' ? it.x - 12 : ITEM_HIT.x0, x1 = m.screen === 'full' ? it.x + 108 : ITEM_HIT.x1;
      if (ev.x >= x0 && ev.x <= x1 && ev.y >= it.y - 2 && ev.y < it.y + 10) {
        if (it.disabled) return true;
        if (lastTapItem === i && m.sel === i) { it.fire?.(); lastTapItem = -1; }
        else {
          // a tap on the value side of an option changes it directly
          if (it.def && it.right && ev.x > 200) { it.right(); }
          m.sel = i; lastTapItem = i;
        }
        return true;
      }
    }
    return false;
  }

  function handle(ev) {
    m.idle = 0;
    const s = m.screen;
    if (s === 'title') {
      if (m.attract) { m.attract = false; return; }
      if (ev.type === 'fire' || ev.type === 'tap' || ev.type === 'pause') go('play');
      return;
    }
    if (s === 'teams') {
      if (ev.type === 'tap') {
        // tap the arrows of a panel strip = left/right; tap the figure = FIRE
        const side = ev.x < 160 ? 0 : 1, px = side ? 168 : 8;
        if (ev.y >= 30 + 145 && ev.y <= 30 + 160) teamsInput({ type: ev.x - px < 72 ? 'left' : 'right', pad: side });
        else if (ev.y >= 30 + 18 && ev.y <= 30 + 73) teamsInput({ type: 'fire', pad: side });
        return;
      }
      teamsInput(ev); return;
    }
    if (s === 'squad') { squad?.handle(ev); return; }
    if (s === 'pickplayer' && ev.type === 'back') { pickBack(); return; }   // U16 J1: back to the team select
    if (cup.has(s) && cup.handle(ev)) return;
    if (mgr.has(s) && mgr.handle(ev)) return;   // U18 M2
    if (pro.has(s) && pro.handle(ev)) return;   // U81
    if (s === 'controls') { controlsInput(ev); return; }
    if (s === 'howto') {
      if (ev.type === 'left' || ev.type === 'right') { howPage = 1 - howPage; return; }   // U18 J3: page 2 = PLAYER MODE
      if (ev.type === 'fire' || ev.type === 'back' || ev.type === 'tap') { howPage = 0; back(); }
      return;
    }
    if (s === 'ball') { ballScreen().handle(ev); return; }
    if (s === 'debug') { env.debugTune?.handle(ev); return; }
    if (s === 'editor') { teamEditor().handle(ev); return; }
    if (s === 'half') { if (ev.type === 'fire' || ev.type === 'tap') env.actions('continue'); return; }
    if (s === 'pause' && confirmQuit) {
      if (ev.type === 'fire') env.actions('quit');
      else if (ev.type === 'back' || ev.type === 'pause') confirmQuit = false;
      return;
    }
    // U5-fix-front (D-U5-fix-front-3): pause ⇄ TACTICAL VIEW (Q/E, LB/RB, or tap the hint row)
    if (s === 'board') {
      if (BOARD_EXIT.has(ev.type)) { m.screen = 'pause'; m.sel = boardSel; }
      return;
    }
    if (s === 'pause' && (ev.type === 'tabPrev' || ev.type === 'tabNext' || (ev.type === 'tap' && ev.y >= VIEW_Y - 3 && ev.y < VIEW_Y + 10 && ev.x >= 80 && ev.x <= 239))) {
      if (env.state?.() && env.hud?.()?.drawBoard) { boardSel = m.sel; m.screen = 'board'; }
      return;
    }
    if (s === 'pause' && ev.type === 'pause') { env.actions('resume'); return; }
    if (s === 'join' && (ev.type === 'char' || ev.type === 'paste')) {
      const add = codeSymbols(ev.type === 'char' ? ev.ch : ev.text);
      if (ev.type === 'paste') room.entry = add.slice(0, CODE_LEN);
      else room.entry = (room.entry + add).slice(0, CODE_LEN);
      if (room.entry.length === CODE_LEN) { const it = items(); m.sel = 0; if (ev.type === 'paste') it[0].fire(); }
      return;
    }
    if (s === 'join' && ev.type === 'back' && room.entry.length && !room.joining && ev.code === 'Backspace') {
      room.entry = room.entry.slice(0, -1); return;
    }
    if (s === 'join' && (ev.type === 'up' || ev.type === 'down') && room.entry.length < CODE_LEN) {
      // pad entry: up/down cycles the symbol in the current box, right commits it
      const cur = room.pending ?? -1;
      room.pending = (cur + (ev.type === 'down' ? 1 : -1) + CODE_ALPHABET.length) % CODE_ALPHABET.length;
      return;
    }
    if (s === 'join' && ev.type === 'right' && room.pending != null && room.entry.length < CODE_LEN) {
      room.entry += CODE_ALPHABET[room.pending]; room.pending = null; return;
    }
    if (s === 'join' && ev.type === 'left' && room.entry.length) { room.entry = room.entry.slice(0, -1); room.pending = null; return; }
    if (s === 'full') {
      const its = items();
      if (ev.type === 'left' || ev.type === 'up') { fullSel = (fullSel + its.length - 1) % its.length; m.sel = fullSel; return; }
      if (ev.type === 'right' || ev.type === 'down') { fullSel = (fullSel + 1) % its.length; m.sel = fullSel; return; }
    }
    if (ev.type === 'tap') { handleTap(ev); return; }
    const its = items(), it = its[m.sel];
    switch (ev.type) {
      case 'up': moveSel(-1); break;
      case 'down': moveSel(1); break;
      case 'left': if (it && !it.disabled) it.left?.(); break;
      case 'right': if (it && !it.disabled) it.right?.(); break;
      case 'fire': if (it && !it.disabled) it.fire?.(); break;
      case 'back': if (s !== 'full' && s !== 'left') back(); break;
      default: break;
    }
  }

  function tick() {
    m.t++; m.idle++;
    if (m.screen === 'title' && m.idle >= 20 * 60) m.attract = true;
    if (m.screen === 'teams' && ts.mode === 'cpu' && ts.cpuAnim > 0) {
      ts.cpuAnim--;
      if (ts.cpuAnim % 4 === 0) {
        // random-looking walk: a hash of the menu tick (no Math.random in src/game, lint)
        let j = ((Math.imul(m.t + 7, 2654435761) >>> 0) >>> 8) % list.length;
        if (j === ts.idx[0]) j = (j + 1) % list.length;
        ts.idx[1] = j; ts.kit[1] = 'home'; clashFix(); updateFigures();
      }
      if (ts.cpuAnim === 0) ts.locked[1] = false;   // P1 may override (FIRE confirms)
    }
  }

  // ---- drawing ----
  function cursor(L, x, y) { if ((m.t % 30) < 20) drawText(L, '▶', x - 10, y, R); }
  function drawItems(L, its, off = 0) {
    its.forEach((it, i) => {
      const selected = i + off === m.sel;
      // U2-fix: disabled rows (online guest) in grey without the drop shadow: readable over the
      // pitch (the old panel-green ink had almost no contrast), still distinct from live rows
      const ink = selected && !it.disabled ? W : G;
      drawText(L, it.label, it.x, it.y, ink, it.disabled ? { shadow: -1 } : undefined);
      if (selected && !it.disabled) cursor(L, it.x, it.y);
      if (it.hint) drawText(L, it.hint, it.x, it.y + 9, G);
      if (it.value) {
        const d = it.def, v = it.value();
        if (d.bar) {
          for (let k = 0; k < 10; k++) fillRect(L, 279 - 2 * (9 - k), it.y + 1, 279 - 2 * (9 - k), it.y + 5, k < v ? U()[0] : G);
        } else {
          const txt = optionText(d, v);
          drawTextR(L, it.disabled && (d.key === 'pitchSize' || d.key === 'pitchType' || d.key === 'weather') ? `HOST: ${txt}` : txt, 279, it.y, it.disabled ? G : U()[0], it.disabled ? { shadow: -1 } : undefined);
        }
      }
    });
  }
  function hintLine(L, s) { drawTextC(L, s, 244, G); }
  /** Footer button words for the device used last (B3-fix-ui: 'B:' is pad wording). */
  function keysOf() {
    const d = env.lastDevice?.();
    return d === 'key' ? KEY_WORDS : d === 'touch' ? TOUCH_WORDS : PAD_WORDS;
  }

  function drawTitle(L) {
    if (m.attract) { if ((m.t % 60) < 40) drawText(L, 'DEMO', 6, 6, W); return; }
    L.dim = true;
    drawText(L, 'SOCCER', 90, 28, W, { scale: 4 });
    drawText(L, 'UNITED', 90, 64, W, { scale: 4 });
    fillRect(L, 90, 97, 229, 97, R);
    if ((m.t % 60) < 40) drawTextC(L, 'PRESS FIRE', 160, W);
    drawText(L, `V${GAME_VERSION}  AN ORIGINAL GAME`, 4, 246, G);
    // a gamepad press is not a browser user activation: pad-only players get no sound
    // until a click / key / tap (B3-fix-ui)
    if (env.soundHint?.()) drawTextC(L, 'CLICK OR PRESS A KEY FOR SOUND', 176, G);
  }

  function drawCreate(L) {
    panel(L, 40, 60, 279, 199);
    drawTextC(L, room.cup ? 'CUP CO-OP ROOM CODE' : room.coop ? 'CO-OP ROOM CODE' : 'ROOM CODE', 72, W);
    if (room.code) {
      drawTextC(L, formatCode(room.code), 90, W, { scale: 3 });
      if (room.cup) drawTextC(L, 'FRIEND: PLAY > ONLINE: JOIN ROOM', 117, G);   // CUP co-op
      drawTextC(L, 'SHARE LINK:', 130, G);
      drawTextC(L, `…#join=${room.code}`, 140, W);
    } else drawTextC(L, '.....', 100, G);
    drawItems(L, items());
    if (m.t - room.copiedT < 60) drawText(L, 'COPIED!', 88 + textWidth('COPY LINK') + 12, room.cup ? 160 : 152, U()[0]);   // U18 J3: y of the row
    let st = room.status;
    if (st === 'WAITING FOR FRIEND') st += '...'.slice(0, (Math.floor(m.t / 20) % 4));
    drawTextC(L, st, 182, room.statusInk);
    { const k = keysOf(); hintLine(L, `${k[0]}:OK  ${k[1]}:CANCEL`); }
  }

  function drawJoin(L) {
    panel(L, 40, 60, 279, 199);
    drawTextC(L, 'ENTER CODE', 72, W);
    for (let i = 0; i < CODE_LEN; i++) {
      const x = 101 + 24 * i, y = 92, cur = i === room.entry.length;
      strokeRect(L, x, y, x + 17, y + 23, cur ? W : G);
      const ch = room.entry[i] || (cur && room.pending != null ? CODE_ALPHABET[room.pending] : '');
      if (ch) drawText(L, ch, x + 4, y + 5, cur ? G : W, { scale: 2 });
      if (cur && (m.t % 30) < 20) fillRect(L, x + 3, y + 20, x + 14, y + 21, W);
    }
    drawText(L, '-', 168, 100, W);
    drawItems(L, items());
    if (room.status) drawTextC(L, room.status, 182, room.statusInk);
    hintLine(L, `TYPE THE CODE  ${keysOf()[1]}:BACK`);
  }

  function drawTeams(L) {
    drawTextC(L, ts.online?.solo ? (ts.online.coop ? 'CO-OP PLAYER MODE' : 'ONLINE PLAYER MODE') : ts.online?.coop ? 'CO-OP: CHOOSE TEAMS' : ts.solo ? 'PLAYER MODE' : 'CHOOSE TEAMS', 8, W, { scale: 2 });   // U18 J3
    const zoom = L.zoom;
    L.zoomN = 0;
    for (let side = 0; side < 2; side++) {
      const x = side ? 168 : 8, y = 30, team = list[ts.idx[side]];
      const locked = ts.locked[side];
      panel(L, x, y, x + 143, y + 185, { border: locked ? U()[side] : W });
      const coop = !!ts.online?.coop;   // U8: both players on the left team, the right one is the CPU (the guest picks it)
      const cpu = (ts.mode === 'cpu' || coop) && side === 1;
      const lab = coop ? (side ? 'CPU' : 'P1+P2') : cpu ? 'CPU' : side ? 'P2' : 'P1';
      if (ts.online && ts.online.role === (side ? 'guest' : 'host')) drawText(L, 'YOU', x + 118, y + 5, U()[side]);
      const blinkLab = ts.focus === side && ts.mode !== 'local2' && !locked && (m.t % 30) >= 20;   // focused panel: label blinks
      if (!blinkLab) drawText(L, lab, x + 6, y + 5, cpu ? G : U()[side]);
      // kit figure: the real renderer zoomed ×3 (the scene renders it under the panel; hud pass zoom window)
      const zx = x + 40, zy = y + 18;
      fillRect(L, zx, zy, zx + 63, zy + 55, -1);   // transparent: the zoom window shows through
      const b = side * 7;
      zoom[b] = zx + L.ox; zoom[b + 1] = zy + L.oy; zoom[b + 2] = 64;   // zoom windows are in frame px (U2: + menu origin)
      zoom[b + 3] = 56;
      const src = env.figureSrc?.(side);
      zoom[b + 4] = src ? src[0] : zx + L.ox; zoom[b + 5] = src ? src[1] : zy + L.oy; zoom[b + 6] = 2;   // U8: ×2 (the figures are 30 % taller)
      L.zoomN = side + 1;
      if (!team) continue;
      drawTextC(L, team.code, y + 82, W, { scale: 2 }, x + 72);
      drawTextC(L, team.name.toUpperCase().slice(0, 22), y + 100, G, undefined, x + 72);
      drawTextC(L, ts.kit[side] === 'home' ? 'HOME' : 'AWAY', y + 114, W, undefined, x + 72);
      const pips = Math.max(1, 6 - (team.tier || 3));
      for (let k = 0; k < 5; k++) { const px = x + 72 - 22 + 9 * k; fillRect(L, px, y + 128, px + 5, y + 132, k < pips ? W : G); }
      const n = list.length, i = ts.idx[side];
      const strip = [list[(i - 1 + n) % n].code, team.code, list[(i + 1) % n].code];
      drawText(L, '◀', x + 7, y + 150, G);
      strip.forEach((c, k) => drawText(L, c, x + 25 + 34 * k, y + 150, k === 1 ? W : G));
      drawText(L, '▶', x + 131, y + 150, G);
      if (locked) drawTextC(L, 'READY', y + 170, U()[side], undefined, x + 72);
      if (side === 1 && m.t - ts.clashT < 60) drawTextC(L, 'CHANGE KIT', y + 160, U()[0], undefined, x + 72);
    }
    drawText(L, 'VS', 148, 110, R, { scale: 2, outline: 3 });
    // U2: the pitch size of the coming match (OPTIONS → PITCH SIZE; online the host's choice)
    const guest = ts.online && ts.online.role !== 'host';
    // U11: + the pitch / weather choice when it is not NORMAL / CLEAR
    const pw = (options.pitchType || 'normal') !== 'normal' || (options.weather || 'clear') !== 'clear'
      ? `  ${optionText(OPTION_DEFS.find((d) => d.key === 'pitchType'), options.pitchType)} / ${optionText(OPTION_DEFS.find((d) => d.key === 'weather'), options.weather || 'clear')}` : '';
    drawTextC(L, guest ? 'PITCH SIZE: SET BY HOST' : `PITCH SIZE: ${pitchPreset(options.pitchSize).label}${pw}`, 226, G);
    const meLocked = ts.online && ts.locked[mySide()];
    hintLine(L, ts.online ? (meLocked ? (ts.locked[1 - mySide()] ? 'STARTING...' : `WAITING FOR ${ts.online.coop ? 'FRIEND' : 'OPPONENT'}  B:CHANGE`) : ts.online.coop && mySide() ? '◀▶ CPU TEAM  ▲▼ KIT  FIRE:READY' : '◀▶ TEAM  ▲▼ KIT  FIRE:READY') : ts.mode === 'local2' ? (defaultKeys() ? 'P1 ARROWS SPACE X  P2 WASD F H' : 'KEYS: OPTIONS > CONTROLS') : '◀▶ TEAM  ▲▼ KIT  FIRE:READY');
  }

  function drawOptions(L) {
    drawTextC(L, 'OPTIONS', 16, W, { scale: 2 });
    drawItems(L, items());
    if (env.isOnline?.()) drawTextC(L, 'ONLINE: GREY VALUES ARE LOCKED', OPT_Y0 + OPT_DY * (LEGACY_OPTS + 1) + 2, G, { shadow: -1 });   // U2-fix: why rows are greyed
    else if (m.nextNote) drawTextC(L, NEXT_MATCH_NOTE, OPT_Y0 + OPT_DY * (LEGACY_OPTS + 1) + 2, U()[0], { shadow: -1 });   // U95
    hintLine(L, `◀▶ CHANGE  ${keysOf()[1]}:BACK`);
  }
  function drawControls(L) {
    drawTextC(L, 'CONTROLS', 10, W, { scale: 2 });
    // U8 (owner: "more spacing and hierarchy, remappable keys"): a KEYBOARD panel with one row
    // per action and a P1 / P2 key cell each (FIRE on a cell, then the new key); the help text
    // moved to its own HOW TO PLAY screen
    const b = keys(), its = items();
    panel(L, 16, 34, 303, 167, { border: G });
    drawText(L, 'KEYBOARD', 26, 40, W);
    drawText(L, 'P1', CT.x[1], 40, U()[0]);
    drawText(L, 'P2', CT.x[2], 40, U()[1]);
    fillRect(L, 24, 50, 295, 50, G);
    KEY_ROWS.forEach(([a, label], i) => {
      const y = CT.y0 + CT.dy * i, rowSel = m.sel === i;
      drawText(L, label, CT.x[0], y, rowSel ? W : G);
      for (let c = 0; c < 2; c++) {
        const x = CT.x[c + 1], on = rowSel && ctl.col === c;
        const txt = on && ctl.wait ? ((m.t % 30) < 20 ? 'PRESS KEY' : '') : keyLabel(b[c][a]?.[0]);
        if (on) strokeRect(L, x - 4, y - 3, x + 66, y + 9, ctl.wait ? U()[c] : W);
        drawText(L, txt, x, y, on ? W : c ? U()[1] : U()[0]);
      }
      if (rowSel && !ctl.wait) cursor(L, CT.x[0], y);
    });
    drawText(L, 'ONLINE: YOU PLAY WITH THE P1 KEYS', 26, 170, G, { shadow: -1 });   // below the last row
    drawItems(L, its.slice(KEY_ROWS.length).map((it) => it), KEY_ROWS.length);
    if (m.t - ctl.noteT < 150 && ctl.note) drawTextC(L, ctl.note, 222, U()[0]);
    hintLine(L, ctl.wait ? 'PRESS THE NEW KEY  ESC: CANCEL' : `▲▼◀▶ SELECT  FIRE: CHANGE  ${keysOf()[1]}: BACK`);
  }
  /** U8: HOW TO PLAY (the help rows that were under the key table): [section, line] pairs. */
  const HOW = [
    // U9 (D-U9-1): pass on press, B lofted / Y through bars, SHOOT bar = power + height, NEXT arrow; U10: SPRINT, bar colours
    // U11 (D-U11-3): KEEPER section; 9-px lines (HOW_DY) so that four sections fit the panel
    ['WITH THE BALL', 'A/FIRE: QUICK PASS TO MATE IN STICK DIR'],
    ['', 'B: FREE LOB  Y: FREE THRU  BAR = LENGTH'],   // U24 (D-U24-5): B free too (U23 D-U23-1/3: Y free + aim line)
    ['', 'SHOOT: FAST BAR, POWER + HEIGHT (RED)'],   // U22 (D-U22-C1): the SHOOT bar fills in 0.4 s
    ['', 'AFTER A KICK: STICK BACK LOB, SIDE CURL'],
    // U16/R1 (D-U16-R1-2): double tap SPRINT = dribbling move by the stick; U17/R2 (D-U17-R2-1): + no stick =
    // stepover, back diagonal = roulette (spin), touch D button = the double tap
    ['', 'E/LT/HOLD D: SHIELD  LB RUN  RB NEAR'],   // U92
    ['', 'SPRINT X2 (TOUCH D): SIDE CUT FWD PUSH'],
    ['', 'BACK DRAG BACK-DIAG SPIN NONE ELASTICO'],   // U60: kind 4 = elastico
    ['WITHOUT THE BALL', 'FIRE: SWITCH, THE STICK PICKS WHO'],
    ['', 'B: SLIDE TACKLE  X NEAR THE BALL: STEAL'],   // U72: X at a carrier = standing steal   // U57 (controls.tackleOnB): B tackles, X heads, FIRE switches on the press
    ['', 'Y LB RB: SWITCH  AIR BALL: X EARLY=HEAD'],
    ['', 'E/LT/HOLD D: CONTAIN, X ON THE !'],   // U92
    ['', 'STICK AS IT COMES: FIRST TOUCH THAT WAY'],   // U92   // U22 (D-U22-B1): graded first touch by skill
    ['KEEPER', 'KEEPER KEY OR PAD LT+RT: TAKE/LEAVE HIM'],
    ['', 'A: LOW DIVE  B: MID DIVE  X: RUSH OUT'],
    ['MORE', 'RT: SPRINT  B/Y: DOTTED LINE = THE PASS'],   // U24: the aim line for B and Y (Y+RT no longer lofts)
    ['', 'P1 SPC X Z C SHIFT V B  ASK R Q'],   // U17 J2: + LOOK (B / U)
    ['', 'ESC/P PAUSE  PAUSE>TACTICS  +/-: ZOOM'],
  ];
  // U18 J3: page 2 (◀▶) — PLAYER MODE, offline and online
  const HOW2 = [
    ['PLAYER MODE', 'YOU ARE ONE FOOTBALLER ALL MATCH'],
    ['', 'LB RB OR TAP FIRE: CALL FOR THE BALL'],
    ['', 'Y: CALL INTO SPACE (A THROUGH BALL)'],
    ['', 'HOLD LOOK (KEY B, PAD L3): SEE THE PLAY'],
    ['', 'DOTTED RING: YOUR SPOT IN THE SHAPE'],
    ['AS KEEPER', 'STICK FREE + BALL FAR: WALKS TO SPOT'],
    ['', 'Y LB RB: CALL FOR A BACK PASS'],
    ['ONLINE', 'CREATE ROOM > MODE: PLAYER'],
    ['', 'VERSUS: EACH SIDE PICKS ITS PLAYER'],
    ['', 'CO-OP: ONE TEAM, ONE PLAYER EACH'],
    ['', 'LOOK AND THE RING: ONLY ON YOUR SCREEN'],
  ];
  let howPage = 0;
  const HOW_DY = 8;
  function drawHowTo(L) {
    drawTextC(L, howPage ? 'PLAYER MODE' : 'HOW TO PLAY', 10, W, { scale: 2 });   // U18 J3: two pages
    panel(L, 16, 32, 303, 219, { border: G });
    let y = 32;
    for (const [sec, line] of howPage ? HOW2 : HOW) {
      // U16/R1: 5 → 3 px before a section so the dribbling-move line fits the panel; U17/R2: 3 → 2 and the
      // header 13 → 12 px for the second dribbling line
      // U22: 2 → 1 px before a section and the header 12 → 11 px (the first-touch line)
      if (sec) { y += 1; drawText(L, sec, 26, y, U()[0]); fillRect(L, 26, y + 9, 293, y + 9, G); y += 11; }
      drawText(L, line, 36, y, W); y += HOW_DY;
    }
    drawItems(L, items());
    hintLine(L, `◀▶ PAGE ${howPage + 1}/2  ${keysOf()[0]} / ${keysOf()[1]}: BACK`);   // U18 J3
  }

  function drawPause(L) {
    panel(L, 80, 64, 239, 64 + Math.max(127, 52 + 12 * items().length));
    const st = env.state?.();
    drawTextC(L, env.pausedBy?.() || 'PAUSED', 72, W, { scale: 2 });
    if (st && env.hud?.()) drawTextC(L, `${env.hud().scoreText(st)}  ${env.hud().minuteOf(st)}'`, 96, W);
    if (confirmQuit) drawTextC(L, 'SURE? FIRE=YES B=NO', 134, W);
    else {
      drawItems(L, items());
      if (m.pauseNote && m.t - (m.pauseNoteT || 0) < 240) drawTextC(L, m.pauseNote, 104, U()[0]);
      if (st && env.hud?.()?.drawBoard) {
        const d = env.lastDevice?.();
        drawTextC(L, `${d === 'key' ? 'Q/E' : d === 'touch' ? 'TAP' : 'LB/RB'}: TACTICAL VIEW`, VIEW_Y, G);
      }
    }
  }
  /** TACTICAL VIEW (pause): both teams' tactic in words + the whole pitch (hud.drawBoard). */
  function drawBoardScreen(L) {
    const st = env.state?.(), h = env.hud?.(), a = api();
    if (!st || !h?.drawBoard) return;
    // U5b (D-U5b-front-2): the levels IN EFFECT (base rec ⊕ score band ⊕ red-card mods, the
    // sim's own applyBand), not the base levels; '*' marks a level the band / red card moved.
    const lines = [0, 1].map((t) => boardLines(a, st, t));
    const k = keysOf();
    h.drawBoard(L, st, { lines, hint: `${k[1]}: BACK` });
  }
  /** BUILD-UP word: the editor's (buildOf) for the base; a band moves only directness, so then by directness. */
  function buildWord(a, r, base) {
    if (r === base || r.directness === base.directness) return ['SHORT', 'MIXED', 'DIRECT'][a.buildOf(r)] || '';
    return r.directness >= 3 ? 'DIRECT' : r.directness <= 1 ? 'SHORT' : 'MIXED';
  }
  /** The ≤8 lines (≤25 chars) of team t on the TACTICAL VIEW (m.boardLines for tests). */
  function boardLines(a, st, t) {
    const base = st.tac?.[t];
    if (!base || !a) return [`FORMATION ${st.form?.[t] || ''}`];
    const adj = (t ? st.aux?.adj1 : st.aux?.adj0) | 0, band = adj & 7, mods = (adj >> 3) & 3;
    const r = band || mods ? (a.effective ? a.effective(base, band, mods) : base) : base;
    const star = (...ks) => (ks.some((k) => r[k] !== base[k]) ? '*' : '');
    const lv = (k) => `${a.levelName(k, r[k])}${star(k)}`;
    const why = [band > 0 ? BAND_NAMES[band] : '', mods & 1 ? 'MAN DOWN' : mods & 2 ? 'MAN UP' : ''].filter(Boolean).join(' ');
    const out = [a.presetName(base.preset), `${st.form?.[t] || ''}  BLOCK ${lv('block')}`, `PRESS ${lv('press')} AT ${lv('pressZone')}`,
      `LINE ${lv('lineMode')}${st.aux?.offRule ? '' : ' (NO OFFSIDE)'}`,
      `BUILD-UP ${buildWord(a, r, base)}${buildWord(a, r, base) !== buildWord(a, base, base) ? '*' : ''}`,
      `TEMPO ${lv('tempo')}`, `AFTER LOSS ${lv('afterLoss')}`];
    if (why) out.push(`* = ${why}`.slice(0, 25));
    return out;
  }

  /** Online: the other side quit or timed out (B3-fix-ui; before, the normal FULL TIME card showed). */
  function drawLeft(L) {
    panel(L, 40, 72, 279, 183);
    drawTextC(L, m.leftWhy === 'host-left' ? 'HOST LEFT' : 'OPPONENT LEFT', 88, W, { scale: 2 });
    const st = env.state?.(), h = env.hud?.();
    if (st && h) drawTextC(L, h.scoreText(st), 116, G);
    drawTextC(L, 'MATCH ABANDONED', 132, G);
    drawItems(L, items());
  }

  function draw(L) {
    switch (m.screen) {
      case 'title': drawTitle(L); break;
      case 'play':
        L.dim = true;
        drawTextC(L, 'PLAY', 24, W, { scale: 2 });
        drawItems(L, items());
        { const k = keysOf(); hintLine(L, `${k[0]}:OK  ${k[1]}:BACK`); }
        break;
      case 'practice':
        L.dim = true;
        drawTextC(L, 'PRACTICE', 24, W, { scale: 2 }); drawTextC(L, 'TEN ATTEMPTS, ONE SCORE', 52, W);
        drawItems(L, items());
        { const k = keysOf(); hintLine(L, `${k[0]}:OK  ${k[1]}:BACK`); }
        break;
      case 'feats': {   // U80 (?ui=legacy; the v2 screen is menus-ui/feats.js)
        L.dim = true; const have = loadFeats();
        drawTextC(L, 'ACHIEVEMENTS', 14, W);
        FEATS.forEach(([id, t], i) => drawText(L, `${have[id] ? '+' : '-'} ${t}`, i < 11 ? 24 : 170, 34 + 17 * (i % 11), have[id] ? U()[0] : W));
        drawItems(L, items());
        break;
      }
      case 'goals': {   // U80
        const g = env.goals?.();
        if (g?.now) {
          const a = `GOAL ${g.n}/${g.of}   ${g.codes[0]} ${g.now.score[0]}-${g.now.score[1]} ${g.codes[1]}`, b = `${g.now.name}${g.now.own ? ' (OWN GOAL)' : ''} ${g.now.minute}'`, w = 6 * Math.max(a.length, b.length) + 16;
          fillRect(L, 160 - (w >> 1), 8, 160 + (w >> 1), 31, 7);
          drawTextC(L, a, 11, W); drawTextC(L, b, 21, U()[0]);
        }
        fillRect(L, 40, 231, 279, 247, 7);
        drawItems(L, items());
        break;
      }
      case 'options': L.dim = true; drawOptions(L); break;
      case 'controls': L.dim = true; drawControls(L); break;
      case 'howto': L.dim = true; drawHowTo(L); break;
      case 'create': L.dim = true; drawCreate(L); break;
      case 'join': L.dim = true; drawJoin(L); break;
      case 'teams': L.dim = true; drawTeams(L); break;
      case 'pickplayer': L.dim = true; drawPick(L); break;   // U16 J1
      case 'pause': L.dim = true; drawPause(L); break;
      case 'squad': squad?.draw(L); break;
      case 'ball': ballScreen().draw(L); break;
      case 'debug': env.debugTune?.draw(L); break;
      case 'editor': teamEditor().draw(L); break;
      case 'board': L.dim = true; drawBoardScreen(L); break;
      case 'cup': case 'cupmode': case 'cupwait': case 'cupteam': case 'cupdraw': case 'cuphub': case 'cupgroups':
      case 'cupbracket': case 'cupresults': case 'cupscorers': case 'cupchamp': case 'cupsquad':   // U18 M2: + cupsquad (was missing: blank screen)
        L.dim = true; cup.draw(L); break;
      case 'left': L.dim = true; drawLeft(L); break;
      case 'half': {
        L.dim = true;
        const st = env.state?.(), h = env.hud?.();
        if (st && h) h.drawCard(L, 'half', st, m.t);
        break;
      }
      case 'full': {
        L.dim = true;
        const st = env.state?.(), h = env.hud?.();
        if (st && h) h.drawCard(L, fullRat ? 'ratings' : 'full', st, m.t, items().some((it) => it.y > 212) ? 12 : 0);
        m.sel = fullSel;
        drawItems(L, items());
        if (notes.length) {   // U80
          const s = `ACHIEVEMENT: ${featName(notes[((m.t / 120) | 0) % notes.length])}`;
          fillRect(L, 60, 26, 259, 37, 7); drawTextC(L, s, 28, U()[0]);
        }
        break;
      }
      default: if (mgr.has(m.screen)) { L.dim = true; mgr.draw(L); } break;   // U18 M2: MANAGER screens
    }
  }

  // ---- INTERNATIONAL CUP (view/cup-screens.js) ----
  const cup = createCupScreens({ m, env, list: () => list, go, drawItems, hintLine, keysOf, U, playMatch: (mt) => playCupMatch(mt),
    createRoom: () => createRoom(true, true) });
  // ---- U18 M2: MANAGER (view/manager-screens.js) ----
  const v2Providers = new Map();   // U21: screen → () => v2 module | null (registerV2)
  const legacyUi = typeof location !== 'undefined' && /[?&]ui=legacy\b/.test(location.search);   // U21: ?ui=legacy = the 320×256 screens only
  const mgr = createManagerScreens({ m, env, go, drawItems, hintLine, keysOf, U, playMatch: (mt) => playMgrMatch(mt), editTactic: (o) => editMgrTactic(o), norms: () => { const a = api(); return a ? leagueNorms(a.T, teams) : null; } });

  // U81: the player career (v2 screens only)
  const pro = createProScreens({ m, env, go, playMatch: (mt) => playMgrMatch(mt), ensureData: () => mgr.ensureData(), dataNow: () => mgr.dataBy[mgr.baseWorld?.rev] || null });

  // ---- U21 G1: the v2 general menus (view/menus-ui/*; UI-U21.md §6.1 G1) — views over this state ----
  const gapi = {
    env, U, moveSel, back, go, options, list: () => list,
    OPTION_DEFS, ONLINE_OPTIONS, NEXT_MATCH_OPTIONS, NEXT_MATCH_NOTE, optionText, cycle,
    // CONTROLS
    ctl, keys, setKeys, startCapture, stopCapture, controlsInput, KEY_ROWS, keyLabel, defaultKeys, note, DEFAULT_BINDINGS,
    padMap, setPadMap, startPadCapture, stopPadCapture, defaultPad, PAD_ACTIONS, PAD_LABEL, padActionLabel, DEFAULT_PAD_MAP,   // U24
    rstick, setRstick,   // U56
    // HOW TO PLAY
    HOW, HOW2, get howPage() { return howPage; }, set howPage(v) { howPage = v ? 1 : 0; },
    // BALL PHYSICS
    ballScreen,
    // team select
    ts, teamsCanEdit, pickTeam, teamsEv, mySide, keysOf,
    pitchLine() {
      if (ts.online && ts.online.role !== 'host') return 'PITCH SIZE: SET BY HOST';
      const pt = OPTION_DEFS.find((d) => d.key === 'pitchType'), wt = OPTION_DEFS.find((d) => d.key === 'weather');
      const pw = (options.pitchType || 'normal') !== 'normal' || (options.weather || 'clear') !== 'clear' ? `  ${optionText(pt, options.pitchType)} / ${optionText(wt, options.weather || 'clear')}` : '';
      return `PITCH SIZE: ${pitchPreset(options.pitchSize).label}${pw}`;
    },
    // PLAYER pick
    pick, pickItems, startSolo, pickBack, pickTaken, lookKey: () => keyLabel(keys()[0]?.look?.[0]),
    // online rooms
    room, copyLink, toggleSolo, joinRoom, CODE_LEN, CODE_ALPHABET, formatCode,
    joinLink: (code) => (typeof location !== 'undefined' ? `${location.origin}${location.pathname}#join=${code}` : `#join=${code}`),
  };
  const menusUi = createMenusUi(m, gapi);
  for (const sc of MENUS_V2) v2Providers.set(sc, () => menusUi.screen(sc));

  Object.assign(m, {
    go, back, handle, tick, draw, items, cup, playCupMatch,
    mgr, playMgrMatch,   // U18 M2
    pro,   // U81
    /** U21 B-MKT: the v2 screen module for the current screen (scenes/game.js bridge), or null (legacy 320×256). */
    // U21: the current screen's v2 module (scenes/game.js bridge). Manager screens via manager-screens.js;
    // every other migrated screen registers a provider with m.registerV2(screen, () => module | null).
    v2Screen: () => (pro.has(m.screen) ? pro.v2Screen() : legacyUi ? null : mgr.has(m.screen) ? mgr.v2Screen() : (v2Providers.get(m.screen)?.() ?? null)),
    registerV2(screen, fn) { v2Providers.set(screen, fn); },
    /** Pre-fill the join screen from a #join=CODE link and join at once. */
    joinFromLink(code) { go('play'); go('join'); room.entry = codeSymbols(code).slice(0, CODE_LEN); if (room.entry.length === CODE_LEN) joinRoom(); },
    openTeams,
    closeRoom,
    openSquad, openPauseTactics,
    /** U6: the team list changed (custom teams saved / deleted): teams.json + customs. */
    setTeams(t) { teams = t; list = t?.teams || []; ts.idx = ts.idx.map((i) => Math.min(i, Math.max(0, list.length - 1))); },
    room, ts,
    resetFull(won = []) { fullSel = 0; fullRat = false; m.sel = 0; notes = won; },
  });
  Object.defineProperty(m, 'squad', { get: () => squad });   // U5: the SQUAD / TACTIC screen (QA, tests)
  // U21 S: the v2 SQUAD / TACTIC screen (view/squad-ui.js), a view over the same squad state
  let squadV2 = null;
  m.registerV2('squad', () => (squad?.cfg && squad.ops && api() ? (squadV2 ||= createSquadUi({ sq: squad, api: api(), env: sqEnv })) : null));
  Object.defineProperty(m, 'squadV2', { get: () => squadV2 });
  /** Team-select kit figures are drawn on this screen (the scene renders them under it). */
  Object.defineProperty(m, 'figScreen', { get: () => m.screen === 'teams' || m.screen === 'cupteam' || m.screen === 'mgrclub' || m.screen === 'pronew' });   // U18 M2: + club pick
  Object.defineProperty(m, 'editor', { get: () => editor });        // U6 (QA, tests)
  for (const [s, fn] of cupV2Providers(m, cup)) m.registerV2(s, fn);   // U21 G2: v2 cup screens + TEAM EDITOR (view/cup-ui)
  Object.defineProperty(m, 'list', { get: () => list });           // U7: the team list (QA, tests; a peer's custom team is appended)
  Object.defineProperty(m, 'ballScreen', { get: () => ballScr });
  m.boardLines = (st, t) => boardLines(api(), st, t);
  return m;
}
