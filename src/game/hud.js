// hud.js — the in-play HUD (docs/design/hud.md §1–2, §3.6–3.7), drawn into
// the indexed HUD layer (engine/render/font.js) that the GL hud pass
// composites over the resolved frame. Presentation only: reads MatchState and
// sim events, never feeds the sim. All timings are in sim ticks (60 Hz, from
// state.tick) so the HUD is deterministic in replays and tests.
//
//   const hud = createHud({ T, setup, palette });   // setup = teams.matchSetup(...)
//   hud.update(state, events);                       // once per sim tick (stats, banner, blink clocks)
//   hud.draw(L, { state, prev, alpha, camPx, replay, paused, radar, quickRestarts, net });
//   hud.drawCard(L, 'half' | 'full', state, tick);   // half-time / full-time panel (menus add items)
//   hud.stats                                         // { shots, onTarget, poss, corners, fouls, scorers }
//
// Elements: ball-holder name box, clock (U24: + a compact score box left of it in play), score strip (stoppages), P1/P2
// controlled-player markers (solid yellow / hollow cyan, blink rules §2),
// off-screen edge arrows with the player digit, team-mate edge pips (U1),
// radar (option; U16 J1: always on in single-player mode), U16 J1 ball arrow + distance and the
// single player's raised hand while he calls for the ball, online link
// bars, GOAL! banner (wipe + letter drop, scorer line), set-piece captions,
// REPLAY tag. Pixel rules for the parts the mock defines (holder box, clock,
// markers, right-edge arrow) match ref/locked/hud_mock.png exactly
// (tests/hud.test.mjs).

import { PRESET_EN } from './view/tactics-api.js';   // U83
import {
  drawText, drawTextC, drawTextR, textWidth, fillRect, strokeRect, plot, panel, shape, drawShape,
  mirrorX, mirrorY, rotCCW, trim, INK, SHADOW,
} from '../engine/render/font.js';
import { hexToRgb, deltaE } from '../engine/math/oklab.js';
import { traitOf, isStar } from './traits.js';   // U83
import { createRatings, manOf, rateClass } from './ratings.js';   // U65
import { SX, SY, SZ, PX, WORLD_SCALE, PLAYER_SCALE, LENGTH, WIDTH, CX, GOAL, defendedEnd } from './pitch.js';
import { gameMinute, matchResult } from './rules.js';
import { addedMinute } from './live.js';   // U75
import { tapTarget, thruPlan, thruMeet, fkNear, fkPlan } from './actions.js';
import { fkFrac } from './control.js';   // U73
import { simTuning } from './sim.js';   // U26: SIMULATION tuning for the aim line
import { barFrac } from './kickplan.js';
import { makeBallParams, stepBallP, createContacts } from '../engine/physics/ball.js';
import { sin as dsin, cos as dcos } from '../engine/math/dmath.js';
import { humanSlotOf } from './common.js';
import { BALL_FLAGS } from './state.js';

/** UI palette slots (hud.md §0): P1 yellow, P2 cyan. */
export const UI_COLOURS = Object.freeze({ U1: [240, 224, 64], U2: [64, 192, 240] });
export const IDX = Object.freeze({ BLACK: 3, WHITE: 4, PANEL: 7, GREY: 8, RED: 9 });

// ---- shapes (hud.md §2) ----
export const MARK_SOLID = shape(['#######', '.#####.', '..###..', '...#...']);
export const MARK_HOLLOW = shape(['#######', '.#...#.', '..#.#..', '...#...']);
/** U9 (D-U9-2): NEXT-switch marker (the mate a switch gives now): a small 5×3 triangle, P1 solid / P2 hollow. */
export const NEXT_SOLID = shape(['#####', '.###.', '..#..']);
export const NEXT_HOLLOW = shape(['#####', '.#.#.', '..#..']);
// U92 (D-U92-1): the player who guards (contain / shield) has a bracket each side of his marker; while the ball is there
// to be won the marker turns white under a '!'
export const GUARD_L = shape(['##', '#.', '#.', '##']), GUARD_R = shape(['##', '.#', '.#', '##']);
export const STEAL_NOW = shape(['##', '##', '##', '..', '##']);
export const PUSH_UP = shape(['..#..', '.###.', '#####']);   // beside the score: this side has the wind behind (duel.pushOf)
// U15: raised hand over a CPU team-mate calling for the ball (winger run, sim ctx.aiw.call)
// U17 J2 (D-U17-J2-6): position aid — a dotted chalk ring on the grass at the solo player's tactical spot (the dots
// are part of the shape: it moves as one rigid sprite, never re-dithers) and a small arrow by his feet when he is far
export const AID_RING = shape(['...#.#.#...', '.#.......#.', '#.........#', '.#.......#.', '...#.#.#...']);
const AID_R = shape(['#...', '##..', '###.', '##..', '#...']);   // solid triangles: they read as arrows at 1×
const AID_UL = shape(['####', '###.', '##..', '#...']);
/** Position-aid arrows by octant (0 = right, counter-clockwise on screen: 1 = up-right, 2 = up, …). */
export const AID_ARROWS = [AID_R, mirrorX(AID_UL), rotCCW(AID_R), AID_UL, mirrorX(AID_R), mirrorY(AID_UL), mirrorY(rotCCW(AID_R)), mirrorX(mirrorY(AID_UL))];
export const CALL_HAND = shape(['#.#.#', '#####', '#####', '.###.', '..#..']);
/** U9 (D-U9-1): charge bar under the kicker's feet: 27×5 box (1-px black frame, 25×3 fill), zone ticks above / below. */
export const BAR = Object.freeze({ w: 25, h: 3, dy: 3 });
/** U10 (D-U10-2): sprint-energy gauge under the controlled player: 17×3 box (1-px black frame, 15×1 fill). */
export const SPRINT = Object.freeze({ w: 15 });
/** U83: a star player's mark (7 x 6). */
const STAR = shape(['...#...', '...#...', '#######', '.#####.', '..###..', '.##.##.']);
const ARROW_SOLID_R = shape(['#....', '##...', '###..', '####.', '###..', '##...', '#....']);
const ARROW_HOLLOW_R = shape(['#....', '##...', '#.#..', '#..#.', '#.#..', '##...', '#....']);
/** Edge arrows [solid, hollow] × { r, l, u, d }, trimmed to their ink (right: 4×7, up: 7×4). */
export const ARROWS = [ARROW_SOLID_R, ARROW_HOLLOW_R].map((a) => {
  const r = trim(a), u = trim(rotCCW(a));
  return { r, l: mirrorX(r), u, d: mirrorY(u) };
});

// ---- timings (ticks, hud.md) ----
export const T_HOLDER_AFTER = 60;        // holder box stays 1.0 s after a loss
export const T_SWITCH_BLINK = 24;        // 4 on / 4 off after a control switch
export const T_BANNER = 120;             // GOAL! banner holds 2.0 s
export const T_BANNER_LINE2 = 30;        // line 2/3 from 0.5 s
export const T_CAPTION = 48;             // set-piece captions 0.8 s
/** U5: OFFSIDE caption 1.5 s (also with quick restarts: it explains the whistle). */
export const T_OFFSIDE = 90;
/** U5: tactic notice (a CPU team's game-state band, a mid-match change) 1.5 s under the clock row. */
export const T_NOTICE = 90;
export const NOTICE_Y = 19;
/** U83: how long a side's style stays on screen, and a star's trait under his name the first time he has the ball. */
export const T_STYLE = 200, T_MEET = 150;
/** U5 game-state bands (tactics.md §6.4) as the notice names them. */
export const BAND_NAMES = ['NORMAL', 'PROTECT', 'CLOSE', 'CHASE', 'ALL IN'];
export const T_STOPPAGE_STRIP = 60;      // dead time ≥ 1 s shows the score strip
export const BANNER_ROWS = [96, 151];
/** U3 card banner: starts with the referee's card raise (gameplay referee.whistleHold_s), holds T_CARD ticks. */
export const T_CARD = 150;
export const CARD_ROWS = [176, 199];      // rows at 320×256 (+ dy in a variable frame); below the set-piece caption
export const CARD_YELLOW = [240, 224, 0];
const CARD_TITLE = { reckless: 'YELLOW CARD', tactical: 'YELLOW CARD', dogso: 'RED CARD', serious: 'RED CARD', second: 'SECOND YELLOW' };
export const CAPTION_ROWS = [112, 135];
// Boxes below are for the 320×256 frame; in a U2 variable frame (layer L.w × L.h)
// they keep their distance to the right / bottom edges (radarBox, arrowClamp).
export const RADAR = Object.freeze({ x0: 276, y0: 200, x1: 315, y1: 251 });
/** U57 (owner): fixed radar colours — grass, own team (white), rivals (orange): high contrast with each other and the grass. */
export const RADAR_RGB = Object.freeze({ grass: Object.freeze([32, 96, 32]), own: Object.freeze([240, 240, 240]), rival: Object.freeze([240, 112, 16]) });   // on the palette's 16-step grid
export const ARROW_CLAMP = Object.freeze({ x0: 2, x1: 317, y0: 18, y1: 253 });
/**
 * Radar box anchored bottom-right of a W×H frame (= RADAR at 320×256). U2-fix: k = 2 (an
 * 80×104 box, every radar px doubled) when the frame covers ≥ 1.8× 320×256 (far zoom), so the
 * radar keeps a readable on-screen size; k = 1 otherwise.
 */
export function radarBox(W, H, out = { x0: 0, y0: 0, x1: 0, y1: 0, k: 1 }) {
  const k = Math.min(W / 320, H / 256) >= 1.8 ? 2 : 1;
  out.k = k; out.x1 = W - 5; out.y1 = H - 5; out.x0 = out.x1 - (40 * k - 1); out.y0 = out.y1 - (52 * k - 1);
  return out;
}
/** Edge-arrow clamp box of a W×H frame (= ARROW_CLAMP at 320×256). */
export function arrowClamp(W, H, out = { x0: 0, y0: 0, x1: 0, y1: 0 }) { out.x0 = 2; out.x1 = W - 3; out.y0 = 18; out.y1 = H - 3; return out; }

/** Kick types that are shots when they are struck (others count only when they end in a save / goal). */
const SHOT_KICKS = new Set(['shot', 'volley', 'chip', 'penalty']);

const clampI = (v, a, b) => (v < a ? a : v > b ? b : v);
/** Live radar box (radarBox of the frame being drawn; RADAR at 320×256). */
const RB = radarBox(320, 256);
/**
 * U11 (owner, D-U11-radar-1): the pitch is inset in the 40×52 box (padX / padY px × k of panel around it) and
 * drawn w × h px (× k): 34 × 42 (≈ the same scale on both axes, 1082 × 1306 world px).
 */
export const RADAR_PITCH = Object.freeze({ padX: 3, padY: 5, w: 34, h: 42 });
/**
 * U11 (owner): the radar fades when the action is under it. Enter when the ball or a
 * human-controlled player is within `enter` px of the box (screen space), leave only beyond
 * `leave` px (hysteresis, no flicker); the fade steps one level per sim tick over `steps`
 * ticks: full panel → 50 % checkerboard panel → no panel, dithered lines (dots stay).
 */
export const RADAR_FADE = Object.freeze({ enter: 6, leave: 18, steps: 6 });
/** Radar px (D-DL3 / U11: pitch RADAR_PITCH.w × .h inset in the box, same scale on both axes). */
const radarX = (wx) => RB.x0 + RADAR_PITCH.padX * RB.k + Math.floor(wx * RADAR_PITCH.w * RB.k / PX.width);
const clampRX = (v) => clampI(v, RB.x0 + RB.k, RB.x1 - 2 * RB.k + 1);
const clampRY = (v) => clampI(v, RB.y0 + RB.k, RB.y1 - 2 * RB.k + 1);
const radarY = (wy) => RB.y0 + RADAR_PITCH.padY * RB.k + Math.floor(wy * RADAR_PITCH.h * RB.k / PX.length);

/** Starters in the sim's order (GK, DF, MF, FW, as state.createMatch picks them). */
export function startersOf(team) {
  if (!team || !Array.isArray(team.players)) return null;
  const st = team.players.filter((p) => p.starter);
  const by = (pos) => st.filter((p) => p.pos === pos);
  const order = [...by('GK'), ...by('DF'), ...by('MF'), ...by('FW')];
  return order.length >= 11 ? order.slice(0, 11) : null;
}

/** HUD-safe name: ASCII, uppercase, ≤ 12 chars. */
export function hudName(p) {
  const s = (p?.shortAscii || p?.short || p?.name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  return s.replace(/[^A-Z0-9 .'-]/g, '').slice(0, 12);
}

/**
 * @param {{ T:object, setup:object, palette?:object }} o
 *   setup: teams.matchSetup result ({ teams, kits }); palette: renderer palette
 *   (UI colours and shirt colours are registered in it).
 */
export function createHud({ T, setup, palette = null }) {
  const teams = setup?.teams || [null, null];
  const codes = teams.map((t, i) => (t?.code || (i ? 'AWY' : 'HOM')).slice(0, 3));
  const add = (name, rgb) => { try { return palette ? palette.add(name, rgb) : -1; } catch { return -1; } };
  const U = [add('ui:U1', UI_COLOURS.U1), add('ui:U2', UI_COLOURS.U2)];
  // U3 (D-U3-front-3): card colours (yellow falls back to the P1 yellow, red is base 9)
  const CARD_INK = { yellow: (() => { const i = add('ui:card:yellow', CARD_YELLOW); return i >= 0 ? i : (U[0] >= 0 ? U[0] : IDX.WHITE); })(), red: IDX.RED };
  const panelRGB = palette ? palette.colours[IDX.PANEL] : [0, 48, 0];
  const cardDelay = Math.round(((T.gameplay?.referee?.whistleHold_s) ?? 0.6) * 60);
  const CARD_WAIT = 8 * 60;             // U4: longest wait for the referee's raise (approach run)

  // per-player names / height classes and per-team shirt colours
  const traits = new Array(22).fill(null), met = new Uint8Array(22);   // U83: star players; met = already introduced
  const names = new Array(22).fill(''), heights = new Array(22).fill(1);
  const shirt = [IDX.WHITE, IDX.WHITE], holderInk = [IDX.WHITE, IDX.WHITE], gkShirt = [IDX.GREY, IDX.GREY];
  // U57 (owner): the radar uses fixed colours — grass, the human's team (P1's, else home) and the rivals — never
  // the kits, so two similar kits or a kit close to the grass cannot hide anyone.
  const ownTeam = setup?.own ?? setup?.humans?.[0]?.team ?? setup?.humans?.[1]?.team ?? 0;
  const RCOL = (() => {
    const g = add('radar:grass', RADAR_RGB.grass), o = add('radar:own', RADAR_RGB.own), r = add('radar:rival', RADAR_RGB.rival);
    return { grass: g >= 0 ? g : IDX.PANEL, own: o >= 0 ? o : IDX.WHITE, rival: r >= 0 ? r : 5 };
  })();
  const radarInk = (t) => (t === ownTeam ? RCOL.own : RCOL.rival);
  for (let t = 0; t < 2; t++) {
    const xi = startersOf(teams[t]);
    if (xi) xi.forEach((p, k) => { names[t * 11 + k] = hudName(p); heights[t * 11 + k] = p.look?.height ?? 1; });
    const kit = teams[t]?.kits?.[setup?.kits?.[t] || 'home'];
    const hex = kit?.q12?.shirt || kit?.shirt;
    if (hex) {
      const rgb = hexToRgb(hex), i = add(`kit:${codes[t]}:shirt`, rgb);
      if (i >= 0) { shirt[t] = i; if (deltaE(rgb, panelRGB) >= 0.25) holderInk[t] = i; }
    }
    const gk = teams[t]?.gk, gkHex = gk?.q12 || gk?.shirt;
    if (typeof gkHex === 'string') { const i = add(`gk:${codes[t]}:shirt`, hexToRgb(gkHex)); if (i >= 0) gkShirt[t] = i; }
  }

  const rat = createRatings();            // U65: match ratings (ratings.js)
  const posOf = (t, num) => (teams[t]?.players || []).find((p) => p.num === num)?.pos;
  /** U65: rows { team, num, pos, name, r, g, a, … } of everybody who played so far. */
  const ratings = () => rat.list(posOf).map((r) => { const p = (teams[r.team]?.players || []).find((q) => q.num === r.num); return { ...r, name: p ? hudName(p) : '' }; });
  const stats = {
    shots: [0, 0], onTarget: [0, 0], possTicks: [0, 0], corners: [0, 0], fouls: [0, 0],
    cards: [[0, 0], [0, 0]],            // U3: [team][yellow, red] (a second yellow counts as red)
    scorers: [],                        // { team (credited), id, name, min, own }
    poss() { const a = stats.possTicks[0], b = stats.possTicks[1], n = a + b; return n ? [Math.round(100 * a / n), 100 - Math.round(100 * a / n)] : [50, 50]; },
  };

  for (const g of setup?.start?.scorers || []) stats.scorers.push({ team: g.team, id: -1, name: g.name, min: g.min, own: false });   // U76: scored before the user took over

  // ---- tick-clock state ----
  const s = {
    tick: 0,
    lastOwner: -1, lostTick: -1e9,
    ctrl: [-1, -1], switchTick: [-1e9, -1e9],
    banner: null,                       // { t0, line2, line3 }
    card: null,                         // U3: { t0, color, title, line }
    caption: null,                      // { t0, text }
    notice: null,                       // U5: { t0, text } tactic notice
    offsideT: -1e9,                     // U5: tick of the last offside call (its free kick shows no FREE KICK caption)
    halfShown: 1,
    radarUnder: false, radarFade: 0, radarTick: -1,   // U11: radar fade (RADAR_FADE)
    ballArrow: { x: 0, y: 0, dir: '', d: 0, tick: -1 }, // U16 J1: the last ball arrow drawn (centre, direction r/l/u/d, metres; tests)
    posAid: { x: 0, y: 0, mark: false, dir: -1, tick: -1 },  // U17 J2: the last position aid drawn (mark centre on screen, arrow octant 0 = right, CCW; tests)
  };
  const offs = [0, 0];                  // U5: offsides per team (events; full-time row)
  // U5: names follow the shirt numbers in the state (a SQUAD lineup reorders the players)
  const numAt = new Int16Array(22).fill(-1);
  function syncNames(state) {
    for (let i = 0; i < 22; i++) {
      const p = state.players[i];
      if (!p || p.num === numAt[i]) continue;
      numAt[i] = p.num;
      const src = (teams[p.team]?.players || []).find((q) => q.num === p.num);
      if (src) { names[i] = hudName(src); heights[i] = src.look?.height ?? 1; traits[i] = traitOf(src); met[i] = 0; }
    }
  }
  const quickDefault = { throw: true, corner: true, goalkick: true, freekick: true };
  // shot bookkeeping: shotOpen[t] = team t's last kick was already counted as a shot
  const shotOpen = [false, false];
  let lastKickTeam = -1;
  /** A save / goal by team t: on target, and a shot if the kick that led to it was not counted yet. */
  function onTarget(t) {
    stats.onTarget[t]++;
    if (!(lastKickTeam === t && shotOpen[t])) stats.shots[t]++;
    shotOpen[t] = false;                 // one shot → at most one on-target (rebounds need a new kick)
  }
  let quickRestarts = true;

  function minuteOf(state) {
    const half = state.half || 1, gm = gameMinute(state, T), G = T.gameplay.match.gameMinutesPerHalf;
    // knockout: extra-time halves end at 105' / 120' (a shootout shows 120')
    const cap = half <= 2 ? half * G : 2 * G + (half >= 4 ? 2 : 1) * (G / 3);
    return Math.min(cap, Math.floor(gm) + 1);
  }

  const CAPTIONS = { penalty: 'PENALTY', freekick: 'FREE KICK', corner: 'CORNER', throw: 'THROW-IN', goalkick: 'GOAL KICK', offside: 'OFFSIDE' };

  /** Once per sim tick, after sim.step: events = the array step() returned. */
  let styleDue = setup?.start ? 2 : 0;
  function update(state, events) {
    s.tick = state.tick;
    syncNames(state);
    rat.update(state, events);
    const b = state.ball;
    if (b.owner >= 0) { s.lastOwner = b.owner; s.lostTick = 1e9; stats.possTicks[state.players[b.owner].team]++; }
    else if (s.lostTick === 1e9) s.lostTick = state.tick;
    for (let k = 0; k < 2; k++) {
      const c = state.ctrlOf[k];
      if (c !== s.ctrl[k]) { if (s.ctrl[k] >= 0 && c >= 0) s.switchTick[k] = state.tick; s.ctrl[k] = c; }
    }
    // U4 (D-U4-front-3): the card banner waits for the referee to raise the card (he runs to the
    // player first); without a referee (old replay states) or if he never raises it, it starts
    // cardDelay after the card event as in U3
    const C = s.card;
    if (C && C.pending) {
      const rf = state.referee;
      if (rf && (rf.act === 'yellow' || rf.act === 'red')) { C.t0 = state.tick; C.pending = false; }
      else if (!rf || state.tick - C.ev >= CARD_WAIT) { C.t0 = C.ev + cardDelay; C.pending = false; }
    }
    // U83: the first ten seconds of play tell how each CPU side plays (its style: tactics.styleOf)
    if (state.half === 1 && state.phase === 'play' && styleDue < 2 && !s.notice) {
      const t = styleDue++, tc = state.tac?.[t], P = tc && tc.auto ? T.tactics?.presets?.[tc.preset] : null;
      if (P) { notice(`${codes[t]}: ${PRESET_EN[P.id] || P.name}`, state.tick); s.notice.line2 = P.desc; s.notice.dur = T_STYLE; }
    }
    if (!events) return;
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      switch (e.kind) {
        case 'kick':
          // a shot-type kick counts at once; any other kick (header, free kick, pass…) that
          // ends in a save or a goal is counted then (onTarget), so ON TARGET ≤ SHOTS (B3-fix-ui)
          shotOpen[e.team] = SHOT_KICKS.has(e.type);
          if (shotOpen[e.team]) stats.shots[e.team]++;
          lastKickTeam = e.team;
          break;
        case 'save': onTarget(1 - e.team); break;
        case 'out': if (e.type === 'corner') stats.corners[e.team]++; break;
        case 'foul': if (e.by >= 0) stats.fouls[state.players[e.by].team]++; break;
        case 'card': {
          // U3: card banner from the moment the referee raises the card (after his whistle hold)
          const id = e.player, p = state.players[id];
          const title = CARD_TITLE[e.why] || (e.color === 'red' ? 'RED CARD' : 'YELLOW CARD');
          s.card = { t0: 1e9, ev: state.tick, pending: true, color: e.color === 'red' ? 'red' : 'yellow', title,
            line: p ? `${p.num} ${names[id] || ''} ${codes[p.team]}`.replace(/ +/g, ' ').trim() : '' };
          if (p && p.team >= 0) stats.cards[p.team][e.color === 'red' ? 1 : 0]++;
          break;
        }
        case 'goal': {
          const min = minuteOf(state), ad = addedMinute(state, T), mt = ad ? `${min}+${ad}` : `${min}`;   // U75
          const nm = names[e.scorer] || '';
          stats.scorers.push({ team: e.team, id: e.scorer, name: nm, min, ...(ad ? { add: ad } : {}), own: !!e.own });
          if (!e.own) onTarget(e.team);
          s.banner = {
            t0: state.tick,
            line2: `${codes[0]} ${state.score[0]}-${state.score[1]} ${codes[1]}${state.aux?.leg ? ` (${state.score[0] + state.aux.leg0}-${state.score[1] + state.aux.leg1})` : ''}`,
            line3: e.own ? `OWN GOAL ${nm}` : `${nm} ${mt}'`,
          };
          s.caption = null;
          break;
        }
        case 'phase': {
          // knockout: EXTRA TIME at the break after 90', PENALTIES as the shootout starts, the
          // winner at its end; no PENALTY caption for each shootout kick
          if (e.phase === 'halftime' && state.half === 2) { s.caption = { t0: state.tick, text: 'EXTRA TIME', long: true }; break; }
          if (e.phase === 'shootout' && (state.aux?.soN0 ?? 0) + (state.aux?.soN1 ?? 0) === 0) { s.caption = { t0: state.tick, text: 'PENALTIES', long: true }; break; }
          if (e.phase === 'end' && state.half >= 5) {
            const r = matchResult(state);
            if (r.winner >= 0 && r.pens) s.caption = { t0: state.tick, text: `${codes[r.winner]} WIN ${r.pens[0]}-${r.pens[1]}`, hold: true };
            break;
          }
          if (state.half >= 5) break;
          const txt = CAPTIONS[e.phase];
          // U5: the free kick of an offside call keeps the OFFSIDE caption
          if (e.phase === 'freekick' && state.tick - s.offsideT < T_OFFSIDE) break;
          if (txt && !(quickRestarts && quickDefault[e.phase])) s.caption = { t0: state.tick, text: txt };
          break;
        }
        case 'shootout': {
          // knockout: each shootout kick's result
          s.caption = { t0: state.tick, text: e.result === 'goal' ? 'GOAL!' : e.result === 'saved' ? 'SAVED!' : 'MISSED!', long: true };
          break;
        }
        case 'offside': {
          // U5 (tactics.md §7.3): OFFSIDE in place of FREE KICK, shown even with quick restarts
          s.offsideT = state.tick;
          s.caption = { t0: state.tick, text: 'OFFSIDE', long: true };
          if (e.team === 0 || e.team === 1) offs[e.team]++;
          break;
        }
        case 'tactic': {
          // U5: "ESP: PROTECT" (a game-state band) / "ESP: NEW TACTIC" (a change from the menu)
          const t = e.team === 1 ? 1 : 0;
          let what = 'NEW TACTIC';
          if (e.why === 'band' || (e.why == null && e.band != null)) {
            // band name; a red-card modifier alone (band NORMAL) as MAN DOWN / MAN UP (aux.adj = band | mods << 3)
            const mods = ((t ? state.aux?.adj1 : state.aux?.adj0) >> 3) & 3;
            what = e.band > 0 ? (BAND_NAMES[e.band] || 'NORMAL') : mods & 1 ? 'MAN DOWN' : mods & 2 ? 'MAN UP' : 'NORMAL';
          }
          notice(`${codes[t]}: ${what}`, state.tick);
          break;
        }
        // U75: advantage, added time, injuries
        case 'advantage': notice(`ADVANTAGE ${codes[e.team]}`, state.tick); break;   // (small: the ball is in play)
        case 'added': notice(`ADDED TIME: ${e.min} MIN`, state.tick); break;
        case 'whistle':                               // U78: why the referee stopped it
          if (e.why === 'hand') notice('HANDBALL!', state.tick);
          else if (e.why === 'indirect') notice('INDIRECT FREE KICK', state.tick);
          break;
        case 'injury': notice(`${codes[e.team]}: ${names[e.player] || state.players[e.player].num} INJURED`.slice(0, 26), state.tick); break;
        case 'sub': {
          // U6 (D-U6-game-0 'sub' event, shirt numbers): "BRA: 14 PIMENTEL ON" / "BRA: 2 <> 5 SWAP"
          const t = e.team === 1 ? 1 : 0;
          const nm = (n) => { const q = (teams[t]?.players || []).find((x) => x.num === n); return q ? hudName(q) : ''; };
          notice(e.kind === 'swap' ? `${codes[t]}: ${e.out} <> ${e.in} SWAP` : `${codes[t]}: ${e.in} ${nm(e.in)} ON`.slice(0, 26), state.tick);
          break;
        }
        default: break;
      }
    }
  }

  // ---- drawing helpers ----
  /** Screen position of player i (interpolated, root snapped like the figures). */
  const pos = [0, 0];
  let roots = null;   // optional CharacterDraws (view/match.js mv.draws): rootPx = the figure's snapped ground point
  function screenOf(state, prev, alpha, i, cam) {
    const d = roots && roots[i];
    if (d && d.rootPx) { pos[0] = d.rootPx[0] - cam[0]; pos[1] = d.rootPx[1] - cam[1]; return pos; }
    const p = state.players[i], o = prev ? prev.players[i] : p;
    const x = o.x + (p.x - o.x) * alpha, y = o.y + (p.y - o.y) * alpha;
    pos[0] = Math.round(SX * x) - cam[0];
    pos[1] = Math.round(SY * y) - cam[1];
    return pos;
  }

  const markerUp = Math.round(18 * WORLD_SCALE * PLAYER_SCALE);   // U8: above the scaled figure's head
  // ---- frame size (U2): the layer being drawn (320×256, or the variable fill frame) ----
  let FW = 320, FH = 256;
  const AC = arrowClamp(320, 256);
  function frameSize(w, h) {
    if (w === FW && h === FH) return;
    FW = w; FH = h;
    arrowClamp(w, h, AC); radarBox(w, h, RB);
    PIP.x1 = w - 5; PIP.y1 = h - 5;
  }
  /** Marker / arrow for human slot k (0 = P1 solid U1, 1 = P2 hollow U2). */
  function drawMarker(L, state, prev, alpha, cam, k, tick, open = null) {
    const id = state.ctrlOf[k];
    if (id < 0) return;
    const ink = U[k] >= 0 ? U[k] : IDX.WHITE;
    const p = state.players[id];
    if (p.sentOff && state.ctl?.[k]?.solo) return;      // U16 J1: a sent-off single player is gone (no edge arrow)
    const sp = screenOf(state, prev, alpha, id, cam), x = sp[0], gy0 = sp[1];
    const gy = gy0 - Math.round(((heights[id] ?? 1) - 1) * WORLD_SCALE * PLAYER_SCALE);   // height-class offset (±1 row ×worldScale)
    // (x, gy0 are copied out of the shared pos scratch before any other call)
    if (x < 0 || x > FW - 1 || gy0 < 8 || gy0 > FH - 1) { drawArrow(L, x, gy0, k, ink, tick); return; }
    if (p.sentOff) return;
    // U16 J1: the single player's call for the ball (PIDE): a raised hand over his marker, slot colour
    const cl = state.ctl?.[k];
    if (cl && cl.solo && cl.call > 0 && state.phase === 'play' && (tick % 12) < 8 && gy - markerUp - 7 >= 1) {
      drawShape(L, CALL_HAND, x - 1, gy - markerUp - 6, IDX.BLACK);
      drawShape(L, CALL_HAND, x - 2, gy - markerUp - 7, ink);
    }
    // blink rules (hud.md §2)
    const sw = tick - s.switchTick[k];
    const down = p.act === 'down' || p.act === 'getup' || p.act === 'roll';
    if (down && (tick & 15) >= 8) return;               // stunned: 8 on / 8 off (U4: also while getting up)
    if (!down && sw >= 0 && sw < T_SWITCH_BLINK && (sw & 7) >= 4) return;   // switch: 4 on / 4 off
    if (cl && cl.gd > 0 && state.phase === 'play' && gy - markerUp - 8 >= 1) {   // U92
      const now = open !== null && open[k] > 0, my = gy - markerUp;
      drawShape(L, GUARD_L, x - 7, my, now ? IDX.WHITE : ink); drawShape(L, GUARD_R, x + 6, my, now ? IDX.WHITE : ink);
      if (now) {
        fillRect(L, x - 2, my - 8, x + 1, my - 2, IDX.BLACK);
        drawShape(L, STEAL_NOW, x - 1, my - 7, IDX.WHITE);
        drawShape(L, MARK_SOLID, x - 3, my, IDX.WHITE);
        return;
      }
    }
    drawShape(L, k ? MARK_HOLLOW : MARK_SOLID, x - 3, gy - markerUp, ink);   // above the head: 18 px legacy, ×worldScale (U1)
  }

  /**
   * U9 (D-U9-1): the charge bar of human slot k (SHOOT / B lofted / Y through pass held: ctl.shootT /
   * loftT / thruT; on the guest the predicted ctl, so the bar follows the local button at once).
   * Fill = bar fraction (controls.barTime_s). U10 (D-U10-1, owner: "white / yellow / red by section"):
   * the whole fill takes the colour of the zone its end is in, for every bar: white below
   * controls.barZones[0], yellow up to barZones[1], red above. Ticks at the zone edges.
   */
  const BC = T.gameplay?.controls || {};
  const ZONES = BC.barZones || [0.33, 0.67];
  /** U10: charge-bar fill colour index for bar fraction f (white / yellow / red by zone). */
  function barInk(f) { return f < ZONES[0] ? IDX.WHITE : f < ZONES[ZONES.length - 1] ? CARD_INK.yellow : IDX.RED; }
  function chargeT(c) { return !c ? -1 : c.shootT >= 0 ? c.shootT : (c.loftT ?? -1) >= 0 ? c.loftT : (c.thruT ?? -1) >= 0 ? c.thruT : -1; }
  function drawCharge(L, state, prev, alpha, cam, k) {
    const id = state.ctrlOf[k], c = state.ctl?.[k];
    if (id < 0 || !c) return;
    const t = chargeT(c);
    if (t < 0) return;
    const f = c.shootT >= 0 && state.phase === 'freekick' && !state.aux?.sim && fkNear(T0, state, state.players[id].team) ? fkFrac(T0.gameplay.kicks.fkShot, t)   // U73
      : barFrac(BC, t, c.shootT >= 0);   // U22 (D-U22-C1): the SHOOT bar fills in controls.shotBarTime_s
    const sp = screenOf(state, prev, alpha, id, cam), x = sp[0], y = sp[1] + BAR.dy;
    if (x < 14 || x > FW - 15 || y < 8 || y > FH - 7) return;
    const x0 = x - (BAR.w >> 1) - 1, x1 = x0 + BAR.w + 1;
    fillRect(L, x0, y, x1, y + BAR.h + 1, IDX.BLACK);
    const n = Math.round(f * BAR.w);
    if (n > 0) fillRect(L, x0 + 1, y + 1, x0 + n, y + BAR.h, barInk(f));
    for (let z = 0; z < ZONES.length; z++) {
      const tx = x0 + 1 + Math.round(ZONES[z] * BAR.w);
      fillRect(L, tx, y - 1, tx, y - 1, IDX.WHITE); fillRect(L, tx, y + BAR.h + 2, tx, y + BAR.h + 2, IDX.WHITE);
    }
  }
  /**
   * U23 (D-U23-3, owner: "while the through-pass charge fills, a dotted line from the carrier to about
   * where it will go; with RT held it shows the height too"): while human slot k charges Y (ctl.thruT) with
   * the ball, the planned ball of actions.thruPlan (the kick's own plan: stick ctl.aim, bar f, lofted = SPRINT
   * held, ctl.prevSpr) is stepped with the live ball model (o.BP = the sim's, else from T) and drawn as a
   * dot in the slot colour every AIM.gap_m metres (black outline), the lofted arc lifted by its height. U24 (1b): it
   * follows the real path to the expected meeting point with the receiver (small cross on the grass), or to where
   * the ball stops / leaves the pitch when nobody meets it. View only: nothing here touches the sim.
   */
  const AIM = { gap_m: 2, max: 1200 }, aimPlan = new Float64Array(5);
  const aimBall = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, flags: 0 }, aimContacts = createContacts(4);
  let aimBP = null, aimSimT = null, aimSimSrc = null;
  const T0 = T;
  function aimDot(L, x, y, ink) {
    if (x < 1 || y < 1 || x > FW - 2 || y > FH - 2) return;
    fillRect(L, x - 1, y, x + 1, y, IDX.BLACK); fillRect(L, x, y - 1, x, y + 1, IDX.BLACK);
    fillRect(L, x, y, x, y, ink);
  }
  function drawAim(L, state, cam, k, BP) {
    const id = state.ctrlOf[k], c = state.ctl?.[k];
    if (id < 0 || !c) return;
    // U73 (owner): the line at free kicks (and corners) too, for the taker once he may kick
    const setP = (state.phase === 'freekick' || state.phase === 'corner') && state.restart?.takerId === id && !(state.aux.spWait > 0);
    if (!setP && (state.phase !== 'play' || state.ball.owner !== id)) return;
    // U26 (D-U26-2): a SIMULATION match plans with its own tuning (receiver speeds; sim.js simTuning)
    const T = state.aux?.sim ? (aimSimT && aimSimSrc === T0 ? aimSimT : (aimSimSrc = T0, aimSimT = simTuning(T0))) : T0;
    // U24 (D-U24-5): Y (ground, weighted) or B (free driven lob, kicks.loftPass.free)
    const K = T.gameplay?.kicks, thru = (c.thruT ?? -1) >= 0, loft = (c.loftT ?? -1) >= 0;
    const R = thru && K?.thruPass?.free ? K.thruPass : loft && K?.loftPass?.free ? K.loftPass : null;
    const P = BP || aimBP || (aimBP = makeBallParams(T));
    if (!R) { if (setP && fkNear(T, state, state.players[id].team)) drawFkAim(L, state, cam, k, T, P, id, c); return; }
    const hi = !thru, f = barFrac(BC, thru ? c.thruT : c.loftT), b = state.ball;
    const pl = thruPlan(T, P, state, id, c.aim, f, hi, aimPlan, R), tx = pl[0], ty = pl[1];   // (tx, ty) = the bar spot: aims the kick
    const ex = tx - b.x, ey = ty - b.y, D = Math.sqrt(ex * ex + ey * ey) || 1;
    // pl[2] is the real launch speed (the kick divides a ground pass by speedMul, actions.kick multiplies it
    // back; U24 fix: the line used to apply speedMul once more, too long with a BALL PHYSICS speed > 1)
    const nb = aimBall; nb.x = b.x; nb.y = b.y; nb.z = 0; nb.spin = 0; nb.flags = 0;
    nb.vx = (ex / D) * pl[2]; nb.vy = (ey / D) * pl[2]; nb.vz = pl[3];
    const ink = U[k] >= 0 ? U[k] : IDX.WHITE, j = pl[4], LN = K.thruPass.line || {};
    // U24 (1b): the ball's real path (past the bar spot, bounces included) up to where the planned receiver is
    // expected to meet it (actions.thruMeet): the X goes there; nobody meets it = the dots run until it stops
    // or leaves the pitch, no X
    const nMax = Math.min(AIM.max, Math.ceil((LN.maxT_s ?? 5) / P.dt));
    let lx = b.x, ly = b.y, mx = NaN, my = NaN;
    for (let n = 1; n <= nMax; n++) {
      aimContacts.n = 0;
      stepBallP(nb, P, aimContacts);
      if (thruMeet(T, state, j, n * P.dt, nb.x, nb.y, nb.z, tx, ty, R)) { mx = nb.x; my = nb.y; break; }
      if (nb.x < 0 || nb.x > WIDTH || nb.y < 0 || nb.y > LENGTH) break;
      if (nb.z <= 0 && nb.vx * nb.vx + nb.vy * nb.vy < 0.25) break;
      if ((nb.x - lx) * (nb.x - lx) + (nb.y - ly) * (nb.y - ly) < AIM.gap_m * AIM.gap_m) continue;
      lx = nb.x; ly = nb.y;
      aimDot(L, Math.round(SX * nb.x) - cam[0], Math.round(SY * nb.y - SZ * nb.z) - cam[1], ink);
    }
    if (mx !== mx) return;
    const cx = Math.round(SX * mx) - cam[0], cy = Math.round(SY * my) - cam[1];
    if (cx < 3 || cy < 3 || cx > FW - 4 || cy > FH - 4) return;
    for (let d = -2; d <= 2; d++) { fillRect(L, cx + d, cy + d, cx + d, cy + d, ink); fillRect(L, cx + d, cy - d, cx + d, cy - d, ink); }
  }
  /**
   * U73 (owner: "point the direction with the dotted line ... free kicks that can end in goal"): the shot of a free kick
   * near the goal. Before SHOOT: the direction on the grass to the goal line. While the bar fills: the first guide_m of the
   * ball's real arc (fkPlan, the kick's own) in the slot colour and its shadow on the grass.
   */
  const fkO = new Float64Array(2);
  function drawFkAim(L, state, cam, k, T, P, id, c) {
    const b = state.ball, F = T.gameplay.kicks.fkShot, ink = U[k] >= 0 ? U[k] : IDX.WHITE, team = state.players[id].team;
    const gy = defendedEnd(1 - team, state.half) === 1 ? LENGTH : 0, sy = dsin(c.aim), sx = dcos(c.aim), on = c.shootT >= 0;
    // 2 x 2 px in the slot colour with a black edge: readable on grass and on snow
    const at = (x, y, z, i) => {
      const px = Math.round(SX * x) - cam[0], py = Math.round(SY * y - SZ * z) - cam[1];
      if (px < 2 || py < 2 || px > FW - 4 || py > FH - 4) return;
      fillRect(L, px - 1, py, px + 2, py + 1, IDX.BLACK); fillRect(L, px, py - 1, px + 1, py + 2, IDX.BLACK); fillRect(L, px, py, px + 1, py + 1, i);
    };
    if (!on) {
      const D = sy * (gy - b.y) > 1e-6 ? Math.min(60, (gy - b.y) / sy) : 25;
      for (let d = 2; d < D; d += AIM.gap_m) at(b.x + sx * d, b.y + sy * d, 0, ink);
      drawTextC(L, 'STICK: AIM - HOLD SHOOT: HEIGHT', FH - 14, IDX.WHITE);
      return;
    }
    fkPlan(T, state, team, fkFrac(F, c.shootT), fkO);
    const nb = aimBall; nb.x = b.x; nb.y = b.y; nb.z = 0; nb.spin = 0; nb.flags = BALL_FLAGS.DIP; nb.vx = sx * fkO[0]; nb.vy = sy * fkO[0]; nb.vz = fkO[1];
    // only the start of the flight, to just past the wall: where it comes down is for the player to judge (U73, owner: a goal here must be hard)
    const x0 = b.x, y0 = b.y; let lx = b.x, ly = b.y;
    for (let n = 0; n < AIM.max; n++) {
      aimContacts.n = 0; stepBallP(nb, P, aimContacts);
      if ((nb.x - x0) * (nb.x - x0) + (nb.y - y0) * (nb.y - y0) > F.guide_m * F.guide_m || aimContacts.n > 0) return;
      if (nb.x < 0 || nb.x > WIDTH || nb.y < 0 || nb.y > LENGTH || nb.vx * nb.vx + nb.vy * nb.vy < 0.25) return;
      if ((nb.x - lx) * (nb.x - lx) + (nb.y - ly) * (nb.y - ly) < 2.25) continue;
      lx = nb.x; ly = nb.y;
      if (nb.z > 0.4) { const gx = Math.round(SX * nb.x) - cam[0], g2 = Math.round(SY * nb.y) - cam[1]; if (gx > 0 && g2 > 0 && gx < FW - 2 && g2 < FH - 1) fillRect(L, gx, g2, gx + 1, g2, IDX.BLACK); }
      at(nb.x, nb.y, nb.z, ink);
    }
  }
  /**
   * U10 (D-U10-2): sprint-energy gauge of human slot k under his feet (below the charge bar while one
   * charges): SPRINT.w × 1 px fill in the slot colour in a 1-px black frame, shown while the energy
   * (player.spr) is below full; empty = a blinking red frame (no boost until it recharges).
   */
  function drawSprint(L, state, prev, alpha, cam, k, tick) {
    const id = state.ctrlOf[k];
    if (id < 0 || state.phase === 'halftime' || state.phase === 'end') return;
    const p = state.players[id], e = p.spr ?? 1;
    if (!(e < 0.995) || p.sentOff) return;
    const sp = screenOf(state, prev, alpha, id, cam), x = sp[0];
    const y = sp[1] + BAR.dy + (chargeT(state.ctl?.[k]) >= 0 ? BAR.h + 4 : 0);
    if (x < 14 || x > FW - 15 || y < 8 || y > FH - 4) return;
    const x0 = x - (SPRINT.w >> 1) - 1, x1 = x0 + SPRINT.w + 1;
    const empty = e < 0.02;
    fillRect(L, x0, y, x1, y + 2, empty && (tick & 15) < 8 ? IDX.RED : IDX.BLACK);
    const n = Math.round(e * SPRINT.w);
    if (n > 0) fillRect(L, x0 + 1, y + 1, x0 + n, y + 1, U[k] >= 0 ? U[k] : IDX.WHITE);
    else fillRect(L, x0 + 1, y + 1, x1 - 1, y + 1, IDX.BLACK);
  }
  /** U9 (D-U9-2): NEXT marker over the mate a switch would give slot k now (o.swNext, sim ctx.swNext). */
  function drawNext(L, state, prev, alpha, cam, k, j, tick) {
    if (j < 0 || j === state.ctrlOf[k] || state.phase !== 'play') return;
    const q = state.players[j];
    if (q.sentOff || q.ctrl >= 0) return;
    if ((tick % 40) >= 30) return;                         // 30 on / 10 off: a hint, not a second marker
    const sp = screenOf(state, prev, alpha, j, cam), x = sp[0], gy0 = sp[1];
    if (x < 3 || x > FW - 4 || gy0 < 8 + markerUp || gy0 > FH - 1) return;
    const gy = gy0 - Math.round(((heights[j] ?? 1) - 1) * WORLD_SCALE * PLAYER_SCALE);
    drawShape(L, k ? NEXT_HOLLOW : NEXT_SOLID, x - 2, gy - markerUp + 1, U[k] >= 0 ? U[k] : IDX.WHITE);
  }

  /** U15: a raised hand over the CPU team-mates of a human who call for the ball (o.call = sim ctx.aiw.call). */
  /** U75: a small red cross over every injured player still on the pitch (aux.injMask). */
  function drawInjured(L, state, prev, alpha, cam, tick) {
    const m = state.aux?.injMask | 0;
    if (!m || state.phase === 'end') return;
    for (let i = 0; i < state.players.length; i++) {
      if (!((m >> i) & 1) || state.players[i].sentOff) continue;
      const sp = screenOf(state, prev, alpha, i, cam), x = sp[0], y = sp[1] - markerUp - 9;
      if (x < 5 || x > FW - 6 || y < 5 || y > FH - 6 || (tick & 31) >= 24) continue;
      fillRect(L, x - 3, y - 3, x + 3, y + 3, IDX.WHITE);
      fillRect(L, x - 2, y, x + 2, y, IDX.RED); fillRect(L, x, y - 2, x, y + 2, IDX.RED);
    }
  }
  function drawCalls(L, state, prev, alpha, cam, call, tick) {
    if (!call || state.phase !== 'play' || (tick % 20) >= 14) return;
    for (let j = 0; j < state.players.length; j++) {
      if (call[j] === 0) continue;
      const q = state.players[j];
      if (q.sentOff || q.ctrl >= 0 || humanSlotOf(state, q.team) < 0) continue;
      const sp = screenOf(state, prev, alpha, j, cam), x = sp[0], gy0 = sp[1];
      if (x < 3 || x > FW - 4 || gy0 < 10 + markerUp || gy0 > FH - 1) continue;
      const gy = gy0 - Math.round(((heights[j] ?? 1) - 1) * WORLD_SCALE * PLAYER_SCALE) - markerUp - 1;
      drawShape(L, CALL_HAND, x - 1, gy + 1, IDX.BLACK);
      drawShape(L, CALL_HAND, x - 2, gy, IDX.WHITE);
    }
  }

  /**
   * U16 J1 (D-U16-J1-3): single-player mode — while the ball is off screen, a white arrow on the screen edge on
   * the ray from the screen centre toward the ball (its ground point), with the distance from slot k's player
   * to the ball in metres ("37M") beside it, on the inner side; kept clear of the clock row and of the radar box.
   * Shown in play and while restarts are set up (not on the goal / half-time / full-time screens).
   */
  const BA = { x0: 3, x1: 316, y0: 19, y1: 252 };
  const baDist = new Array(200);
  function drawBallArrow(L, state, prev, alpha, cam, k, radar) {
    const id = state.ctrlOf[k], c = state.ctl?.[k];
    if (id < 0 || !c || !c.solo) return;
    const ph = state.phase;
    if (ph === 'goal' || ph === 'halftime' || ph === 'end' || state.half >= 5) return;
    const p = state.players[id];
    if (p.sentOff) return;
    const b = state.ball, ob = prev ? prev.ball : b;
    const wx = ob.x + (b.x - ob.x) * alpha, wy = ob.y + (b.y - ob.y) * alpha;
    const x = Math.round(SX * wx) - cam[0], y = Math.round(SY * wy) - cam[1];
    if (x >= 0 && x <= FW - 1 && y >= 8 && y <= FH - 1) return;   // the ball is on screen
    BA.x1 = FW - 4; BA.y1 = FH - 4;
    const mx = FW >> 1, my = FH >> 1, rx = x - mx, ry = y - my;
    let t = 1;
    if (rx > 0) t = Math.min(t, (BA.x1 - 3 - mx) / rx); else if (rx < 0) t = Math.min(t, (BA.x0 + 3 - mx) / rx);
    if (ry > 0) t = Math.min(t, (BA.y1 - 3 - my) / ry); else if (ry < 0) t = Math.min(t, (BA.y0 + 3 - my) / ry);
    let cx = clampI(Math.round(mx + rx * t), BA.x0 + 3, BA.x1 - 3), cy = clampI(Math.round(my + ry * t), BA.y0 + 3, BA.y1 - 3);
    if (radar && cx >= RB.x0 - 12 && cy >= RB.y0 - 12) {   // keep clear of the radar box (bottom-right)
      if (Math.abs(rx) * (FH - 1) > Math.abs(ry) * (FW - 1)) cy = RB.y0 - 12; else cx = RB.x0 - 12;
    }
    const A = ARROWS[0], horiz = Math.abs(rx) * FH >= Math.abs(ry) * FW;
    const dm = Math.round(Math.sqrt((b.x - p.x) * (b.x - p.x) + (b.y - p.y) * (b.y - p.y)));
    const dn = dm < 0 ? 0 : dm > 199 ? 199 : dm;
    const str = baDist[dn] || (baDist[dn] = `${dn}M`), tw = textWidth(str);
    const ink = IDX.WHITE;
    if (horiz) {
      const sh = rx > 0 ? A.r : A.l, ax = rx > 0 ? cx + 3 - (sh.w - 1) : cx - 3, ay = clampI(cy - (sh.h >> 1), BA.y0, BA.y1 - sh.h);
      drawShape(L, sh, ax + 1, ay + 1, IDX.BLACK); drawShape(L, sh, ax, ay, ink);
      const tx = rx > 0 ? ax - 2 - tw : ax + sh.w + 2;
      drawText(L, str, tx, clampI(cy - 3, BA.y0, BA.y1 - 7), ink);
    } else {
      const sh = ry > 0 ? A.d : A.u, ay = ry > 0 ? cy + 3 - (sh.h - 1) : cy - 3, ax = clampI(cx - (sh.w >> 1), BA.x0, BA.x1 - sh.w);
      drawShape(L, sh, ax + 1, ay + 1, IDX.BLACK); drawShape(L, sh, ax, ay, ink);
      const ty = ry > 0 ? ay - 2 - 7 : ay + sh.h + 2;
      drawText(L, str, clampI(cx - (tw >> 1), BA.x0, BA.x1 - tw), ty, ink);
    }
    const ba = s.ballArrow;
    ba.x = cx; ba.y = cy; ba.dir = horiz ? (rx > 0 ? 'r' : 'l') : (ry > 0 ? 'd' : 'u'); ba.d = dn; ba.tick = state.tick;
  }

  /**
   * U17 J2 (D-U17-J2-6): single-player position aid (o.posAid = { on, slot, x, y, d } from game/posaid.js, world m).
   * The ring: AID_RING centred on the spot, white dots, no shadow (faint; a rigid sprite, so nothing shimmers as the
   * view scrolls or the spot moves). The arrow: when he is more than
   * camera.posAid.far_m from the spot, a grey 5×5 arrow (black shadow) arrowGap_px from his feet toward it, in the
   * nearest of 8 directions. Hidden while he is down / sent off (posaid.js hides it off open play / with the ball).
   */
  const PA = (T.camera && T.camera.posAid) || {};
  function drawPosAid(L, state, prev, alpha, cam, a) {
    const id = state.ctrlOf[a.slot | 0];
    if (id < 0) return;
    const p = state.players[id];
    if (p.sentOff || p.act === 'down' || p.act === 'getup' || p.act === 'roll') return;
    const pa = s.posAid;
    pa.mark = false; pa.dir = -1; pa.tick = state.tick;
    const mx = Math.round(SX * a.x) - cam[0], my = Math.round(SY * a.y) - cam[1];
    const R = AID_RING, x0 = mx - (R.w >> 1), y0 = my - (R.h >> 1);
    if (x0 >= 0 && x0 + R.w <= FW && y0 >= 8 && y0 + R.h <= FH) {
      drawShape(L, R, x0, y0, IDX.WHITE, -1);
      pa.mark = true; pa.x = mx; pa.y = my;
    }
    if (!(a.d > (PA.far_m ?? 12))) return;
    const sp = screenOf(state, prev, alpha, id, cam), px = sp[0], py = sp[1];
    const vx = mx - px, vy = my - py;
    if (vx === 0 && vy === 0) return;
    // octant of the screen vector (y down): 0 right, 1 up-right, 2 up, … 7 down-right
    const avx = vx < 0 ? -vx : vx, avy = vy < 0 ? -vy : vy, T8 = 0.41421356;   // tan 22.5° (no trig: lint)
    const oct = avy <= avx * T8 ? (vx >= 0 ? 0 : 4) : avx <= avy * T8 ? (vy <= 0 ? 2 : 6) : vx >= 0 ? (vy <= 0 ? 1 : 7) : (vy <= 0 ? 3 : 5);
    // beside the figure, clear of his body, the head marker (markerUp above the feet) and the bars under his feet:
    // sideways at mid-body, straight up above the marker, diagonals by the shoulders / the feet, straight down
    const g = PA.gap_px ?? 13, d = (g * 0.7071 + 0.5) | 0;
    const A = AID_ARROWS[oct];
    const cx = px + [g, d, 0, -d, -g, -d, 0, d][oct];
    const sh = -((markerUp * 0.6) | 0);   // shoulder height, beside the head
    const cy = py + [-(markerUp >> 1), sh, -markerUp - 6, sh, -(markerUp >> 1), 2, 10, 2][oct];
    const ax = cx - (A.w >> 1), ay = cy - (A.h >> 1);
    if (ax < 1 || ax + A.w > FW - 1 || ay < 9 || ay + A.h > FH - 1) return;
    drawShape(L, A, ax, ay, IDX.WHITE, IDX.BLACK);
    pa.dir = oct;
  }

  /** Edge arrow + digit (hud.md §2, D-DL3): the 12×8 (or 8×14) box is clamped inside ARROW_CLAMP. */
  function drawArrow(L, x, y, k, ink, tick) {
    if ((tick % 45) >= 30) return;                      // 30 on / 15 off
    const A = ARROWS[k], digit = k ? '2' : '1', C = AC;
    const ox = x < 0 ? -x : x > FW - 1 ? x - (FW - 1) : 0;
    const oy = y < 8 ? 8 - y : y > FH - 1 ? y - (FH - 1) : 0;
    if (ox >= oy) {
      // horizontal edge: box = digit 5 + gap 2 + arrow 4 + shadow 1 = 12 wide, 8 tall
      const top = clampI(y - 3, C.y0, C.y1 - 7);
      if (x > FW - 1) {
        const ax = C.x1 - 1 - (A.r.w - 1);              // arrow ink ends at 316, shadow 317
        drawText(L, digit, ax - 2 - 5, top, ink);
        drawShape(L, A.r, ax, top, ink);
      } else {
        drawShape(L, A.l, C.x0, top, ink);
        drawText(L, digit, C.x0 + A.l.w + 2, top, ink);
      }
    } else {
      // vertical edge: box = arrow 4 + gap 2 + digit 7 + shadow 1 = 14 tall, 8 wide
      const left = clampI(x - 3, C.x0, C.x1 - 7);
      if (y > FH - 1) {
        const ay = C.y1 - 1 - (A.d.h - 1);
        drawText(L, digit, left + 1, ay - 2 - 7, ink);
        drawShape(L, A.d, left, ay, ink);
      } else {
        drawShape(L, A.u, left, C.y0, ink);
        drawText(L, digit, left + 1, C.y0 + A.u.h + 2, ink);
      }
    }
  }

  /**
   * U1 team-mate edge pips (D-U1-front-1): at the x1.5 scale the view shows only
   * ~30 x 32 m, so long-pass targets are usually off-screen. While human slot k's
   * player is on the pitch (U12: always, not only with the ball), every outfield
   * team-mate within pipRange_m who is off-screen gets a 5x5 pip on the screen
   * edge, on the ray from the screen centre toward him: 3x3 shirt colour in a
   * black ring; the mate a TAP would pass to now (actions.tapTarget along the
   * player's facing) gets an extra outer ring in the slot colour (7x7, P1
   * yellow / P2 cyan). A mate whose upper body is on screen gets no pip.
   */
  const tctx = { T };
  const pipR = (T.camera?.matePips?.range_m ?? T.gameplay?.controls?.passMax_m ?? 45);
  const pipOn = T.camera?.matePips?.enabled !== false;
  const PIP = { x0: 4, x1: 315, y0: 21, y1: 251 };   // pip centres: clear of the top text row (4..15); x1/y1 follow the frame (U2)
  const bodyUp = Math.round(6 * WORLD_SCALE);                       // aim the ray at the figure's body, not its feet
  let callArr = null;   // U15: o.call of the frame being drawn (sim ctx.aiw.call)
  function drawMates(L, state, prev, alpha, cam, k, radar) {
    const id = state.ctrlOf[k];
    if (id < 0) return;
    const p = state.players[id], b = state.ball, ph = state.phase;
    // U12 (owner): the pips show all the time a human controls a player (open play and restarts),
    // not only while he has the ball; hidden on the goal / half-time / full-time screens
    if (ph === 'goal' || ph === 'halftime' || ph === 'end') return;
    const tgt = ph === 'play' && b.owner === id && !(b.flags & 2) ? tapTarget(tctx, state, id, p.face) : -1;
    const ring = U[k] >= 0 ? U[k] : IDX.WHITE, R2 = pipR * pipR;
    for (let j = p.team * 11 + 1; j < p.team * 11 + 11; j++) {
      if (j === id) continue;
      const q = state.players[j];
      if (q.sentOff) continue;
      const dx = q.x - p.x, dy = q.y - p.y;
      if (dx * dx + dy * dy > R2) continue;
      const sp = screenOf(state, prev, alpha, j, cam), x = sp[0], gy = sp[1], y = gy - bodyUp;
      if (x >= -4 && x <= FW + 3 && gy >= 8 && gy <= FH - 1 + 2 * bodyUp) continue;   // upper body on screen: the figure shows
      // ray from the screen centre (160, 128 at 320×256) to the mate, cut at the pip box
      const mx = FW >> 1, my = FH >> 1, rx = x - mx, ry = y - my;
      let t = 1;
      if (rx > 0) t = Math.min(t, (PIP.x1 - mx) / rx); else if (rx < 0) t = Math.min(t, (PIP.x0 - mx) / rx);
      if (ry > 0) t = Math.min(t, (PIP.y1 - my) / ry); else if (ry < 0) t = Math.min(t, (PIP.y0 - my) / ry);
      let cx = clampI(Math.round(mx + rx * t), PIP.x0, PIP.x1), cy = clampI(Math.round(my + ry * t), PIP.y0, PIP.y1);
      if (radar && cx >= RB.x0 - 3 && cy >= RB.y0 - 3) {   // keep clear of the radar box (bottom-right)
        if (cy >= PIP.y1) cx = RB.x0 - 4; else cy = RB.y0 - 4;
      }
      if (j === tgt) fillRect(L, cx - 3, cy - 3, cx + 3, cy + 3, ring);   // tap target: 7x7, slot-colour outer ring
      else if (callArr && callArr[j] !== 0 && (state.tick % 20) < 14) fillRect(L, cx - 3, cy - 3, cx + 3, cy + 3, IDX.WHITE);   // U15: calling for the ball
      fillRect(L, cx - 2, cy - 2, cx + 2, cy + 2, IDX.BLACK);
      fillRect(L, cx - 1, cy - 1, cx + 1, cy + 1, shirt[q.team]);
    }
  }

  /** Box with 2-px padding around one line of text at (tx, 6): rows 4..15 (hud.md §1). */
  function textBox(L, str, tx, ink) {
    const w = textWidth(str);
    fillRect(L, tx - 2, 4, tx + w + 2, 15, IDX.PANEL);
    drawText(L, str, tx, 6, ink);
  }

  /** U83: a star beside the name of a man with a trait; the first time he has the ball, what he is known for under it. */
  function drawStarName(L, id, x, tick) {
    fillRect(L, x + 3, 4, x + 10, 15, IDX.PANEL);
    drawShape(L, STAR, x + 3, 7, CARD_INK.yellow);
    if (!met[id]) { met[id] = 1; metId = id; metT = tick; }
    if (metId !== id || tick - metT > T_MEET || tick < metT) return;
    const n = traits[id].name;
    fillRect(L, 4, 16, 8 + textWidth(n), 26, IDX.PANEL);
    drawText(L, n, 6, 18, CARD_INK.yellow);
  }
  let metId = -1, metT = -1e9;
  /** U83: the star over the head of a star player who has the ball. */
  function drawStars(L, state, prev, alpha, cam) {
    const i = state.ball.owner;
    if (i < 0 || state.phase !== 'play' || !isStar(state.players[i].attr)) return;
    const sp = screenOf(state, prev, alpha, i, cam), x = sp[0], y = sp[1] - markerUp - 9;
    if (x < 5 || x > FW - 6 || y < 5 || y > FH - 6) return;
    for (let d = -1; d <= 1; d += 2) { drawShape(L, STAR, x - 3 + d, y - 3, IDX.BLACK); drawShape(L, STAR, x - 3, y - 3 + d, IDX.BLACK); }
    drawShape(L, STAR, x - 3, y - 3, CARD_INK.yellow);
  }

  let scoreA = -1, scoreB = -1, scoreStr = '';
  function scoreText(state) {   // cached: rebuilt only when the score changes
    if (state.score[0] !== scoreA || state.score[1] !== scoreB) { scoreA = state.score[0]; scoreB = state.score[1]; scoreStr = `${codes[0]} ${scoreA}-${scoreB} ${codes[1]}`; }
    return scoreStr;
  }

  function stripShown(state, paused) {
    if (paused) return true;
    const ph = state.phase, dead = (state.phaseT || 0) * 60 >= T_STOPPAGE_STRIP;
    if (ph === 'halftime' || ph === 'end' || state.half >= 5) return true;   // + a knockout shootout
    if (ph === 'goal') return !s.banner || state.tick - s.banner.t0 >= T_BANNER;
    if (ph === 'throw' || ph === 'corner' || ph === 'goalkick' || ph === 'freekick' || ph === 'penalty' || ph === 'kickoff') return dead;
    return false;
  }

  let clockMin = -1, clockStr = '';
  function clockText(state) {
    if (state.phase === 'halftime') return state.half === 2 ? "90'" : state.half === 3 ? "105'" : 'HT';   // knockout breaks
    if (state.phase === 'end') return state.half >= 5 ? 'PENS' : state.half >= 3 ? 'AET' : 'FT';
    if (state.half >= 5) return 'PENS';
    const m = minuteOf(state);
    const ad = addedMinute(state, T), key = m * 100 + ad;   // U75: 90+2'
    if (key !== clockMin) { clockMin = key; clockStr = ad ? `${m}+${ad}'` : `${m}'`; }
    return clockStr;
  }
  let holderId = -1, holderStr = '';
  function holderText(id, state) {
    if (id !== holderId) { holderId = id; holderStr = `${state.players[id].num} ${names[id] || ''}`.trimEnd(); }
    return holderStr;
  }

  function drawBanner(L, state, tick) {
    const B = s.banner, t = tick - B.t0;
    if (t < 0 || t >= T_BANNER) return;
    // wipe: 32 px per tick from the centre outwards (5 ticks to full width)
    const mx = FW >> 1, dy = (FH >> 1) - 128;   // U2: centred in the frame (rows as at 320×256 + dy)
    const half = Math.min(mx, 32 * (t + 1)), x0 = mx - half, x1 = FW - mx - 1 + half;   // x1 = FW − 1 at full width (odd FW too)
    fillRect(L, x0, BANNER_ROWS[0] + dy, x1, BANNER_ROWS[1] + dy, IDX.PANEL);
    fillRect(L, x0, BANNER_ROWS[0] - 1 + dy, x1, BANNER_ROWS[0] - 1 + dy, SHADOW);
    fillRect(L, x0, BANNER_ROWS[1] + 1 + dy, x1, BANNER_ROWS[1] + 1 + dy, SHADOW);
    if (t < 5) return;
    // letters drop in one at a time, every 3 ticks (each falls 6 px over 3 ticks)
    const n = Math.min(5, 1 + Math.floor((t - 5) / 3));
    for (let i = 0; i < 5; i++) bannerDy[i] = 0;
    const last = n - 1, lt = (t - 5) - 3 * last;
    if (lt < 3) bannerDy[last] = -6 + 2 * lt;
    bannerOpts.limit = n;
    drawText(L, 'GOAL!', mx - 43, 102 + dy, IDX.WHITE, bannerOpts);
    if (t >= T_BANNER_LINE2) {
      drawTextC(L, B.line2, 130 + dy, IDX.WHITE, undefined, mx);
      drawTextC(L, B.line3, 140 + dy, IDX.WHITE, undefined, mx);
    }
  }
  const bannerDy = new Int8Array(5);
  const bannerOpts = { scale: 3, limit: 5, dy: bannerDy };
  const BIG2 = { scale: 2 };

  function drawCaption(L, tick) {
    const C = s.caption, t = tick - C.t0;
    if (t < 0 || (!C.hold && t >= (C.long ? T_OFFSIDE : T_CAPTION))) { s.caption = null; return; }
    const dy = (FH >> 1) - 128;
    fillRect(L, 0, CAPTION_ROWS[0] + dy, FW - 1, CAPTION_ROWS[1] + dy, IDX.PANEL);
    fillRect(L, 0, CAPTION_ROWS[0] - 1 + dy, FW - 1, CAPTION_ROWS[0] - 1 + dy, SHADOW);
    fillRect(L, 0, CAPTION_ROWS[1] + 1 + dy, FW - 1, CAPTION_ROWS[1] + 1 + dy, SHADOW);
    drawTextC(L, C.text, 117 + dy, IDX.WHITE, BIG2, FW >> 1);
  }

  /**
   * U3 card banner: a band under the set-piece caption with the card (6×8 px, its colour),
   * 'YELLOW CARD' / 'RED CARD' / 'SECOND YELLOW' and the player's number, name and team.
   * The band slides in from the left over 6 ticks.
   */
  function drawCardBanner(L, tick) {
    const C = s.card, t = tick - C.t0;
    if (t < 0) return;
    if (t >= T_CARD) { s.card = null; return; }
    const dy = (FH >> 1) - 128, y0 = CARD_ROWS[0] + dy, y1 = CARD_ROWS[1] + dy;
    const ink = CARD_INK[C.color];
    const w = Math.max(textWidth(C.title), textWidth(C.line)) + 26;
    const bx = (FW >> 1) - (w >> 1), slide = t < 6 ? Math.round((FW - bx) * (1 - t / 6)) : 0;
    const x0 = bx - slide;
    fillRect(L, x0 - 3, y0, x0 + w + 2, y1, IDX.PANEL);
    fillRect(L, x0 - 3, y0 - 1, x0 + w + 2, y0 - 1, SHADOW);
    fillRect(L, x0 - 3, y1 + 1, x0 + w + 2, y1 + 1, SHADOW);
    // the card (a second yellow: yellow behind, red in front)
    if (C.title === 'SECOND YELLOW') fillRect(L, x0 + 1, y0 + 4, x0 + 7, y0 + 13, CARD_INK.yellow);
    fillRect(L, x0 + 4, y0 + 7, x0 + 10, y0 + 16, ink);
    drawText(L, C.title, x0 + 18, y0 + 3, C.color === 'red' ? IDX.RED : ink);
    drawText(L, C.line, x0 + 18, y0 + 13, IDX.WHITE);
  }

  /**
   * U3: the card in the referee's raised hand (view/referee.js rv.card: world px of its centre),
   * 3×4 px in the card colour with a 1-px dark outline so it reads on any background.
   */
  function drawRefCard(L, rc, cam) {
    if (!rc || !rc.on) return;
    const x = rc.px[0] - cam[0], y = rc.px[1] - cam[1];
    if (x < 2 || y < 3 || x > FW - 4 || y > FH - 4) return;
    fillRect(L, x - 2, y - 3, x + 2, y + 2, IDX.BLACK);
    fillRect(L, x - 1, y - 2, x + 1, y + 1, CARD_INK[rc.color] ?? IDX.RED);
  }

  /**
   * Knockout shootout panel under the score strip: PENALTIES g0-g1 and one mark per kick per
   * team (white = scored, red cross = missed / saved, grey box = to come): the first five kicks,
   * then a window over the sudden-death kicks (≤ SO_SLOTS). Strings cached; no allocation per frame.
   */
  const SO_SLOTS = 8;
  let soKey = -1, soStr = '';
  function drawShootout(L, state) {
    const a = state.aux, n0 = a.soN0 | 0, n1 = a.soN1 | 0, g0 = a.soG0 | 0, g1 = a.soG1 | 0;
    const key = g0 * 64 + g1;
    if (key !== soKey) { soKey = key; soStr = `PENALTIES ${g0}-${g1}`; }
    const nm = n0 > n1 ? n0 : n1, slots = nm < 5 ? 5 : nm > SO_SLOTS ? SO_SLOTS : nm;
    const start = nm > slots ? nm - slots : 0;
    const rowW = textWidth(codes[0]) + 4 + slots * 7 - 2;
    const w = Math.max(textWidth(soStr), rowW), x = (FW >> 1) - (w >> 1), y = NOTICE_Y;
    fillRect(L, x - 3, y - 2, x + w + 2, y + 26, IDX.PANEL);
    fillRect(L, x - 3, y + 27, x + w + 2, y + 27, SHADOW);
    drawText(L, soStr, (FW >> 1) - (textWidth(soStr) >> 1), y, IDX.WHITE);
    const rx = (FW >> 1) - (rowW >> 1);
    for (let t = 0; t < 2; t++) {
      const ry = y + 10 + t * 9, n = t ? n1 : n0, bits = t ? a.soBits1 : a.soBits0;
      drawText(L, codes[t], rx, ry, holderInk[t]);
      const dx = rx + textWidth(codes[t]) + 4;
      for (let i = 0; i < slots; i++) {
        const j = start + i, px = dx + i * 7, py = ry + 1;
        if (j < n) {
          const back = n - 1 - j, scored = back < 30 && ((bits >> back) & 1) === 1;   // bits < 2^30
          if (scored) fillRect(L, px, py, px + 4, py + 4, IDX.WHITE);
          else for (let d = 0; d < 5; d++) { fillRect(L, px + d, py + d, px + d, py + d, IDX.RED); fillRect(L, px + 4 - d, py + d, px + 4 - d, py + d, IDX.RED); }
        } else strokeRect(L, px, py, px + 4, py + 4, IDX.GREY);
      }
    }
  }

  /** U5: a short notice under the clock row (tactic changes). tick = the state tick to start at. */
  function notice(text, tick = s.tick) { s.notice = { t0: tick, text }; }
  function drawNotice(L, tick) {
    const N = s.notice, t = tick - N.t0;
    if (t < 0 || t >= (N.dur || T_NOTICE)) { s.notice = null; return; }
    const w = textWidth(N.text), x = (FW >> 1) - (w >> 1), two = N.line2 ? 10 : 0;
    const wb = two ? Math.max(w, textWidth(N.line2)) : w, xb = (FW >> 1) - (wb >> 1);
    fillRect(L, xb - 3, NOTICE_Y - 2, xb + wb + 2, NOTICE_Y + 8 + two, IDX.PANEL);
    fillRect(L, xb - 3, NOTICE_Y + 9 + two, xb + wb + 2, NOTICE_Y + 9 + two, SHADOW);
    drawText(L, N.text, x, NOTICE_Y, two ? CARD_INK.yellow : IDX.WHITE);
    if (two) drawText(L, N.line2, (FW >> 1) - (textWidth(N.line2) >> 1), NOTICE_Y + 10, IDX.WHITE);
  }

  /**
   * U5 (tactics.md §7.3): offside line of team t (the line it attacks) in world y: the
   * second-last opponent (keeper included, not sent off), never in t's own half; the ball
   * when it is beyond it. Allocation-free.
   */
  function offsideLineY(state, t) {
    const o = 1 - t, e = defendedEnd(o, state.half || 1);     // the goal team o defends: 1 = y LENGTH, 0 = y 0
    let a = 1e9, b = 1e9;                                     // two smallest depths from o's goal line
    for (let j = o * 11; j < o * 11 + 11; j++) {
      const q = state.players[j];
      if (q.sentOff) continue;
      const d = e === 1 ? LENGTH - q.y : q.y;
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    let d = Math.min(b, LENGTH / 2);
    const bd = e === 1 ? LENGTH - state.ball.y : state.ball.y;
    if (bd < d) d = bd;
    return e === 1 ? LENGTH - d : d;
  }

  /**
   * U57 (owner): the offside replay overlay. The offside line of the attacking team (dashed, across the frame, at
   * this replayed frame's second-last defender), a mark and label over the passer (PASS) and over the offside
   * player (OFFSIDE, red), and while frozen on the pass a centred OFFSIDE caption. Presentation only.
   */
  function drawOffside(L, state, cam, ov) {
    const ly = Math.round(SY * offsideLineY(state, ov.team)) - cam[1], ink = U[0] >= 0 ? U[0] : IDX.WHITE;
    if (ly >= 0 && ly < FH) for (let x = 0; x < FW; x += 6) fillRect(L, x, ly, Math.min(FW - 1, x + 3), ly, ink);
    const lab = (id, text, col) => {
      if (id < 0) return;
      const sp = screenOf(state, null, 1, id, cam), x = sp[0], y = sp[1] - markerUp;
      if (x < -20 || x > FW + 20 || y < -10 || y > FH + 10) return;
      drawShape(L, MARK_SOLID, x - 3, y, col);
      const w = textWidth(text), tx = Math.max(1, Math.min(FW - w - 1, x - (w >> 1))), ty = Math.max(1, y - 9);
      fillRect(L, tx - 1, ty - 1, tx + w, ty + 7, IDX.BLACK);
      drawText(L, text, tx, ty, col);
    };
    lab(ov.passer, 'PASS', IDX.WHITE);
    lab(ov.by, 'OFFSIDE', IDX.RED);
    if (ov.hold) drawTextC(L, 'OFFSIDE', 22, IDX.RED, { scale: 2 }, FW >> 1);   // (the replayed tick is frozen: no blink)
  }

  /** Fill the inclusive rect with a 50 % checkerboard of idx (the other half stays as it is). */
  function ditherRect(L, x0, y0, x1, y1, idx, ph = 0) {
    for (let y = y0; y <= y1; y++) for (let x = x0 + ((x0 + y + ph) & 1); x <= x1; x += 2) plot(L, x, y, idx);
  }
  /** 1-px outline, 50 % checkerboard. */
  function ditherStroke(L, x0, y0, x1, y1, idx) {
    ditherRect(L, x0, y0, x1, y0, idx); ditherRect(L, x0, y1, x1, y1, idx);
    ditherRect(L, x0, y0 + 1, x0, y1 - 1, idx); ditherRect(L, x1, y0 + 1, x1, y1 - 1, idx);
  }
  /** Is screen point (x, y) within m px of the radar box? */
  const nearRadar = (x, y, m) => x >= RB.x0 - m && x <= RB.x1 + m && y >= RB.y0 - m && y <= RB.y1 + m;
  /**
   * U11: the action (the ball, drawn at its height, or a human-controlled player) is under the
   * radar → s.radarUnder (hysteresis RADAR_FADE.enter / .leave); s.radarFade steps one level
   * per sim tick toward RADAR_FADE.steps (under) or 0.
   */
  function radarFadeStep(state, prev, alpha, cam) {
    const m = s.radarUnder ? RADAR_FADE.leave : RADAR_FADE.enter;
    const b = state.ball, ob = prev ? prev.ball : b;
    const bx = ob.x + (b.x - ob.x) * alpha, by = ob.y + (b.y - ob.y) * alpha, bz = ob.z + (b.z - ob.z) * alpha;
    const sx = Math.round(SX * bx) - cam[0], sy = Math.round(SY * by) - cam[1];
    let under = nearRadar(sx, sy, m) || nearRadar(sx, sy - Math.round(SZ * (bz > 0 ? bz : 0)), m);
    for (let k = 0; k < 2 && !under; k++) {
      const id = state.ctrlOf[k];
      if (id < 0) continue;
      const sp = screenOf(state, prev, alpha, id, cam);
      under = nearRadar(sp[0], sp[1], m) || nearRadar(sp[0], sp[1] - markerUp, m);
    }
    s.radarUnder = under;
    const tick = state.tick;
    if (tick !== s.radarTick) {
      const n = Math.min(RADAR_FADE.steps, Math.abs(tick - s.radarTick));
      s.radarTick = tick;
      s.radarFade = under ? Math.min(RADAR_FADE.steps, s.radarFade + n) : Math.max(0, s.radarFade - n);
    }
    return s.radarFade;
  }

  /**
   * Radar (hud.md §1, D-DL3; U11): pitch RADAR_PITCH inset in the 40×52 panel, 1-px player dots
   * (keepers in their own kit), human-controlled players as a 3-px plus in the slot colour, the
   * ball 1 px white in a black ring. Fades (dither) while the action is under it (RADAR_FADE).
   */
  function drawRadar(L, state, prev, alpha, cam) {
    const R = RB, k = R.k;
    const f = radarFadeStep(state, prev, alpha, cam), full = f === 0, gone = f >= RADAR_FADE.steps;
    if (full) fillRect(L, R.x0, R.y0, R.x1, R.y1, IDX.PANEL);
    else if (!gone) ditherRect(L, R.x0, R.y0, R.x1, R.y1, IDX.PANEL);
    const px0 = R.x0 + RADAR_PITCH.padX * k, px1 = px0 + RADAR_PITCH.w * k - 1;
    const py0 = R.y0 + RADAR_PITCH.padY * k, py1 = py0 + RADAR_PITCH.h * k - 1, hy = py0 + (RADAR_PITCH.h >> 1) * k;
    const line = full ? strokeRect : ditherStroke;
    if (full) fillRect(L, px0, py0, px1, py1, RCOL.grass); else if (!gone) ditherRect(L, px0, py0, px1, py1, RCOL.grass);
    line(L, px0, py0, px1, py1, IDX.GREY);
    if (full) fillRect(L, px0, hy, px1, hy, IDX.GREY); else ditherRect(L, px0, hy, px1, hy, IDX.GREY);   // halfway line
    const rx = radarX, ry = radarY;
    // camera view rect
    const vx0 = rx(cam[0]), vy0 = ry(cam[1]), vx1 = rx(cam[0] + FW - 1), vy1 = ry(cam[1] + FH - 1);
    const cx0 = Math.max(R.x0, vx0), cx1 = Math.min(R.x1, vx1), cy0 = Math.max(R.y0, vy0), cy1 = Math.min(R.y1, vy1);
    if (cx0 <= cx1 && cy0 <= cy1) (gone ? ditherStroke : strokeRect)(L, cx0, cy0, cx1, cy1, IDX.WHITE);
    // U5: offside lines (under the dots) (rule on, in play): 1 px in each attacking team's shirt colour
    if (state.aux?.offRule && state.phase === 'play') {
      for (let t = 0; t < 2; t++) {
        const y = clampRY(ry(offsideLineY(state, t) * SY));
        if (gone) ditherRect(L, px0, y, px1, y + k - 1, radarInk(t)); else fillRect(L, px0, y, px1, y + k - 1, radarInk(t));
      }
    }
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i];
      if (p.sentOff || i === state.ctrlOf[0] || i === state.ctrlOf[1]) continue;
      const col = radarInk(p.team);
      const x = clampRX(rx(p.x * SX)), y = clampRY(ry(p.y * SY));
      fillRect(L, x, y, x + k - 1, y + k - 1, col);
    }
    for (let j = 0; j < 2; j++) {   // human-controlled players: a 3-px plus in the slot colour (P1 yellow, P2 cyan)
      const id = state.ctrlOf[j];
      if (id < 0 || state.players[id].sentOff) continue;
      const p = state.players[id], ink = U[j] >= 0 ? U[j] : IDX.WHITE;
      const x = clampRX(rx(p.x * SX)), y = clampRY(ry(p.y * SY));
      fillRect(L, x - k, y, x + 2 * k - 1, y + k - 1, ink);
      fillRect(L, x, y - k, x + k - 1, y + 2 * k - 1, ink);
    }
    const b = state.ball;
    const bx = clampRX(rx(b.x * SX)), by = clampRY(ry(b.y * SY));
    strokeRect(L, bx - k, by - k, bx + 2 * k - 1, by + 2 * k - 1, IDX.BLACK);
    fillRect(L, bx, by, bx + k - 1, by + k - 1, IDX.WHITE);
  }

  /**
   * U5-fix-front (D-U5-fix-front-3): pause → TACTICAL VIEW. The whole pitch (left, 230 px long,
   * same orientation as play) with both teams' dots, each team's outfield shape box (dotted) and
   * back line (dashed: the offside line the opponent plays against), and per team on the right
   * its tactic lines (info.lines[t], from the menus) + the measured shape: line height, length
   * and width (metres scaled to a 105 m pitch). Presentation only; called by menus.js.
   */
  function drawBoard(L, state, info = {}) {
    panel(L, 0, 0, 319, 255);
    const y0 = 14, H = 236, k = H / LENGTH, Wd = Math.round(WIDTH * k), x0 = 6, x1 = x0 + Wd, y1 = y0 + H;
    const bx = (x) => x0 + Math.round(x * k), by = (y) => y0 + Math.round(y * k);
    drawText(L, 'TACTICAL VIEW', 6, 3, IDX.WHITE);
    drawTextR(L, info.hint || '', 314, 3, IDX.GREY);
    for (let s8 = 0; s8 < 12; s8++) fillRect(L, x0, y0 + Math.round(s8 * H / 12), x1, Math.min(y1, y0 + Math.round((s8 + 1) * H / 12) - 1), s8 & 1 ? 1 : 0);
    strokeRect(L, x0, y0, x1, y1, IDX.WHITE);
    const hy = by(LENGTH / 2);
    fillRect(L, x0, hy, x1, hy, IDX.WHITE);
    const pbw = 40.3 * k * (LENGTH / 110), pbd = Math.round(16.5 * k * (LENGTH / 110)), cx = (x0 + x1) >> 1;
    strokeRect(L, Math.round(cx - pbw / 2), y0, Math.round(cx + pbw / 2), y0 + pbd, IDX.WHITE);
    strokeRect(L, Math.round(cx - pbw / 2), y1 - pbd, Math.round(cx + pbw / 2), y1, IDX.WHITE);
    const toM = 105 / LENGTH, half = state.half || 1, ps = state.players;
    const meas = [null, null];
    for (let t = 0; t < 2; t++) {
      // outfield shape box (dotted) in the team colour
      let ax = 1e9, bx2 = -1e9, ay = 1e9, by2 = -1e9;
      for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
        const q = ps[j]; if (!q || q.sentOff) continue;
        if (q.x < ax) ax = q.x; if (q.x > bx2) bx2 = q.x; if (q.y < ay) ay = q.y; if (q.y > by2) by2 = q.y;
      }
      if (ax > bx2) continue;
      const rx0 = bx(ax) - 2, rx1 = bx(bx2) + 2, ry0 = by(ay) - 2, ry1 = by(by2) + 2;
      for (let x = rx0; x <= rx1; x += 3) { fillRect(L, x, ry0, x, ry0, shirt[t]); fillRect(L, x, ry1, x, ry1, shirt[t]); }
      for (let y = ry0; y <= ry1; y += 3) { fillRect(L, rx0, y, rx0, y, shirt[t]); fillRect(L, rx1, y, rx1, y, shirt[t]); }
      // back line = the offside line the other team (1 - t) plays against
      const ly = offsideLineY(state, 1 - t), py = by(ly);
      for (let x = x0 + 1 + 3 * t; x < x1; x += 6) fillRect(L, x, py, Math.min(x1 - 1, x + 2), py, shirt[t]);
      const own = defendedEnd(t, half);
      const lineH = (own === 1 ? LENGTH - ly : ly) * toM;
      meas[t] = { line: lineH, len: (by2 - ay) * toM, wid: (bx2 - ax) * toM };
    }
    for (let i = 0; i < ps.length; i++) {
      const q = ps[i]; if (q.sentOff) continue;
      const x = bx(q.x), y = by(q.y), col = i % 11 === 0 ? gkShirt[q.team] : shirt[q.team];
      fillRect(L, x - 2, y - 2, x + 2, y + 2, IDX.BLACK);
      fillRect(L, x - 1, y - 1, x + 1, y + 1, col);
    }
    const b = state.ball, bxp = bx(b.x), byp = by(b.y);
    fillRect(L, bxp - 1, byp - 1, bxp + 1, byp + 1, IDX.BLACK); fillRect(L, bxp, byp, bxp, byp, IDX.WHITE);
    // right column: per team
    const tx = x1 + 8;
    for (let t = 0; t < 2; t++) {
      // the team that defends the top goal is listed first (reads like the pitch)
      const slot = defendedEnd(t, half) === 0 ? 0 : 1, ty = 18 + slot * 112;
      fillRect(L, tx, ty + 2, tx + 4, ty + 6, IDX.BLACK); fillRect(L, tx + 1, ty + 3, tx + 3, ty + 5, shirt[t]);
      drawText(L, `${codes[t]}  ${defendedEnd(t, half) === 0 ? 'DEFENDS TOP' : 'DEFENDS BOTTOM'}`, tx + 8, ty, IDX.WHITE);
      const lines = info.lines?.[t] || [];
      lines.slice(0, 8).forEach((s, i) => drawText(L, String(s).slice(0, 25), tx, ty + 11 + 9 * i, i === 0 ? shirt[t] : IDX.WHITE));
      const m = meas[t];
      if (m) {
        const yy = ty + 11 + 9 * Math.min(8, lines.length) + 3;   // U5b: ≤ 8 lines (in effect + band)
        drawText(L, `BACK LINE ${Math.round(m.line)} M FROM GOAL`, tx, yy, IDX.GREY);
        drawText(L, `SHAPE ${Math.round(m.len)} M LONG ${Math.round(m.wid)} WIDE`, tx, yy + 9, IDX.GREY);
      }
    }
    drawText(L, '- - BACK LINE  .:. SHAPE', tx, 236, IDX.GREY);
  }

  /** Online link bars (hud.md §1). net = { rtt (ms), stalledMs }. */
  function drawNet(L, net, tick) {
    const stalled = (net.stalledMs || 0) > 500;
    if (stalled && (tick & 31) >= 16) { /* blink off */ } else {
      const ink = net.rtt < 120 ? IDX.WHITE : net.rtt >= 250 ? IDX.RED : IDX.GREY;
      const b = FH - 5;
      fillRect(L, 4, b, 4, b, ink); fillRect(L, 6, b - 2, 6, b, ink); fillRect(L, 8, b - 4, 8, b, ink);
    }
    if (stalled) drawTextC(L, 'WAITING...', (FH >> 1) - 8, IDX.WHITE, undefined, FW >> 1);
  }

  /**
   * Draw the in-play HUD into layer L (does not clear it).
   * o = { state, prev, alpha, camPx, replay, paused, radar, quickRestarts, net, markers (default true),
   *       pips (team-mate edge pips, default true; camera.matePips),
   *       roots (CharacterDraw[] whose rootPx anchors the markers, as drawn),
   *       refCard (U3: view/referee.js rv.card, the card in the referee's hand),
   *       swNext (U9: [slot 0, slot 1] mate index a switch gives now, sim ctx.swNext; next: false hides),
   *       open (U92: [slot 0, slot 1] the ball is there to be won, sim ctx.open), push (U92: how much each side pushes, sim ctx.push) }
   */
  function draw(L, o) {
    const state = o.state, tick = state.tick, cam = o.camPx;
    frameSize(L.w, L.h);
    roots = o.roots || null;
    callArr = o.calls !== false ? o.call || null : null;
    quickRestarts = o.quickRestarts !== false;
    if (o.replay) {
      if (o.offside) drawOffside(L, state, cam, o.offside);   // U57: offside replay overlay
      if ((tick % 60) < 30) drawText(L, 'REPLAY', 6, 6, IDX.WHITE);
      drawTextR(L, 'FIRE:SKIP', FW - 6, 6, IDX.GREY);      // the clock's place (no clock in a replay; B3-fix-ui)
    } else {
      if (o.markers !== false) {
        if (pipOn && o.pips !== false) for (let k = 0; k < 2; k++) drawMates(L, state, o.prev, o.alpha ?? 1, cam, k, !!o.radar);
        if (o.posAid && o.posAid.on) drawPosAid(L, state, o.prev, o.alpha ?? 1, cam, o.posAid);   // U17 J2 (under the markers)
        drawInjured(L, state, o.prev, o.alpha ?? 1, cam, tick);
        drawStars(L, state, o.prev, o.alpha ?? 1, cam);   // U83
        for (let k = 0; k < 2; k++) drawMarker(L, state, o.prev, o.alpha ?? 1, cam, k, tick, o.open ?? null);
        for (let k = 0; k < 2; k++) drawBallArrow(L, state, o.prev, o.alpha ?? 1, cam, k, !!o.radar);   // U16 J1
        // U9: NEXT-switch markers and the charge bars
        if (o.swNext && o.next !== false) for (let k = 0; k < 2; k++) drawNext(L, state, o.prev, o.alpha ?? 1, cam, k, o.swNext[k], tick);
        if (o.call && o.calls !== false) drawCalls(L, state, o.prev, o.alpha ?? 1, cam, o.call, tick);   // U15
        for (let k = 0; k < 2; k++) drawAim(L, state, cam, k, o.BP || null);   // U23: through-pass aim line (under the bar)
        for (let k = 0; k < 2; k++) drawCharge(L, state, o.prev, o.alpha ?? 1, cam, k);
        for (let k = 0; k < 2; k++) drawSprint(L, state, o.prev, o.alpha ?? 1, cam, k, tick);   // U10
      }
      const strip = stripShown(state, o.paused);
      if (strip) {
        const str = scoreText(state), w = textWidth(str);
        textBox(L, str, (FW >> 1) - Math.floor(w / 2), IDX.WHITE);
      } else {
        const b = state.ball;
        const id = b.owner >= 0 ? b.owner : (tick - s.lostTick < T_HOLDER_AFTER ? s.lastOwner : -1);
        if (id >= 0) { const str = holderText(id, state); textBox(L, str, 6, holderInk[state.players[id].team]); if (traits[id]) drawStarName(L, id, 6 + textWidth(str), tick); }
        // U24 (D-U24-3, owner: the score always on screen while playing): a compact score box left of the clock
        if (o.score !== false) { const sc = scoreText(state); const sx = FW - 6 - textWidth(clockText(state)) - 8 - textWidth(sc); textBox(L, sc, sx, IDX.WHITE);
          // U92 (D-U92-6): an arrow under the side that is pushing
          const pu = o.push, t = pu ? (pu[0] >= pu[1] ? 0 : 1) : 0;
          if (pu && pu[t] >= 0.3 && state.phase === 'play') { const ax = t === 0 ? sx + 6 : sx + textWidth(sc) - 11; drawShape(L, PUSH_UP, ax + 1, 18, IDX.BLACK); drawShape(L, PUSH_UP, ax, 17, shirt[t]); } }
      }
      drawTextR(L, clockText(state), FW - 6, 6, IDX.WHITE);
    }
    if (o.radar) drawRadar(L, state, o.prev, o.alpha ?? 1, cam);
    // banner / captions are live-only: a replayed tick must not re-show them (director.js),
    // and the pause panel hides them (an undimmed empty band around it, B3-fix-ui)
    if (s.caption && !o.replay && !o.paused) drawCaption(L, tick);
    if (s.banner && !o.replay && !o.paused) drawBanner(L, state, tick);
    if (!o.replay) drawRefCard(L, o.refCard, cam);
    if (s.card && !o.replay && !o.paused) drawCardBanner(L, tick);
    if (state.half >= 5 && !o.replay) drawShootout(L, state);          // knockout shootout
    else if (s.notice && !o.replay && !o.paused) drawNotice(L, tick);
    if (o.net) drawNet(L, o.net, tick);
  }

  /** U65: the ratings page of the full-time panel: both teams, best of the match in yellow. */
  function drawRatings(L, state) {
    panel(L, 40, 40, 279, 223);
    drawTextC(L, 'RATINGS', 46, IDX.WHITE, { scale: 2 });
    const rows = ratings(), best = manOf(rows), INK = { 2: CARD_INK.yellow, 1: IDX.WHITE, 0: IDX.GREY, '-1': IDX.RED };
    if (best) drawTextC(L, `MAN OF THE MATCH: ${best.name} ${best.r.toFixed(1)}`.slice(0, 38), 64, U[0] >= 0 ? U[0] : IDX.WHITE);
    for (let t = 0; t < 2; t++) {
      const x0 = t ? 164 : 46, x1 = t ? 273 : 155, list = rows.filter((r) => r.team === t).slice(0, 13);
      drawText(L, codes[t], x0, 76, IDX.GREY); drawTextR(L, String(state.score[t]), x1, 76, IDX.WHITE);
      list.forEach((r, i) => {
        const y = 86 + 9 * i, tail = `${r.g ? (r.g > 1 ? `${r.g}G` : 'G') : ''}${r.a ? 'A' : ''}`;
        drawText(L, `${r.num}`.padStart(2), x0, y, IDX.GREY);
        drawText(L, r.name.slice(0, tail ? 9 : 11), x0 + 15, y, r === best ? INK[2] : IDX.WHITE);
        if (tail) drawTextR(L, tail, x1 - 22, y, IDX.GREY);
        drawTextR(L, r.r.toFixed(1), x1, y, INK[rateClass(r.r)]);
      });
    }
  }

  /** Half-time / full-time panel (hud.md §3.6, §3.7). Menus draw the items on top. */
  function drawCard(L, kind, state, tick, more = 0) {
    if (kind === 'ratings') { drawRatings(L, state); return; }
    panel(L, 40, 40, 279, kind === 'full' ? 223 + more : 215);   // full time: +8 rows so the 2nd item row (y 212) sits inside; U80: `more` = a third row
    const ko = state.aux?.ko && (state.half || 1) >= 2;
    drawTextC(L, kind === 'half' ? (ko && state.half === 2 ? 'EXTRA TIME' : 'HALF TIME') : 'FULL TIME', 48, IDX.WHITE, { scale: 2 });
    // knockout: after extra time / the shootout result under the title
    const lg = state.aux?.leg ? [state.score[0] + state.aux.leg0, state.score[1] + state.aux.leg1] : null;   // U65: the second leg
    if (lg && !(kind === 'full' && state.half >= 5)) {
      const w = kind === 'full' ? matchResult(state).winner : -1;
      drawTextC(L, `AGGREGATE ${lg[0]}-${lg[1]}${w >= 0 ? ` - ${codes[w]} ${lg[0] === lg[1] ? 'ON AWAY GOALS' : 'GO THROUGH'}` : ''}`, 64, IDX.GREY);
    } else if (kind === 'full' && (state.half || 1) >= 3) {
      const r = matchResult(state);
      drawTextC(L, r.pens && r.winner >= 0 ? `${codes[r.winner]} WIN ${r.pens[0]}-${r.pens[1]} ON PENALTIES` : 'AFTER EXTRA TIME', 64, IDX.GREY);
    }
    const sc = `${state.score[0]} - ${state.score[1]}`;
    drawTextC(L, sc, 72, IDX.WHITE, { scale: 3 });
    const scx = 160 - Math.floor(textWidth(sc, 3) / 2);
    drawText(L, codes[0], scx, 100, IDX.GREY);
    drawTextR(L, codes[1], scx + textWidth(sc, 3) - 1, 100, IDX.GREY);
    const poss = stats.poss();
    // U5: OFFSIDES row when there was any (the sim's aux.offs0/1, else the HUD's own count)
    const ox = [state.aux?.offs0 ?? offs[0], state.aux?.offs1 ?? offs[1]];
    const rows = kind === 'half'
      ? [['SHOTS', stats.shots], ['ON TARGET', stats.onTarget], ['POSSESSION %', poss], ['CORNERS', stats.corners], ['FOULS', stats.fouls]]
      : [['SHOTS', stats.shots], ['POSSESSION %', poss], ['FOULS', stats.fouls]];
    if (ox[0] + ox[1] > 0 && kind === 'full') rows.push(['OFFSIDES', ox]);
    const y0 = kind === 'half' ? 120 : 164, dyR = kind === 'full' && rows.length > 3 ? 9 : 12;
    rows.forEach(([lab, v], i) => {
      const y = y0 + dyR * i;
      drawTextR(L, String(v[0]), 120, y, IDX.WHITE);
      drawTextC(L, lab, y, IDX.GREY);
      drawText(L, String(v[1]), 200, y, IDX.WHITE);
    });
    if (kind === 'full') {
      for (let t = 0; t < 2; t++) {
        const list = stats.scorers.filter((g) => g.team === t);
        list.slice(0, list.length > 4 ? 3 : 4).forEach((g, i) => {
          const str = g.own ? `${g.name} OG ${g.min}${g.add ? `+${g.add}` : ''}'` : `${g.name} ${g.min}${g.add ? `+${g.add}` : ''}'`;
          if (t === 0) drawText(L, str, 48, 112 + 9 * i, IDX.WHITE); else drawTextR(L, str, 271, 112 + 9 * i, IDX.WHITE);
        });
        if (list.length > 4) {
          const more = `+${list.length - 3} MORE`;
          if (t === 0) drawText(L, more, 48, 112 + 27, IDX.GREY); else drawTextR(L, more, 271, 112 + 27, IDX.GREY);
        }
      }
    } else if ((tick % 60) < 40) drawTextC(L, 'PRESS FIRE', 200, IDX.WHITE);
  }

  return {
    update, draw, drawCard, drawBoard, ratings, stats, codes, names, U, shirt, notice, offsideLineY, offs,
    /** Marker for slot k at head column hx / snapped ground row gy (QA, mock check). */
    markerAt(L, k, hx, gy) { drawShape(L, k ? MARK_HOLLOW : MARK_SOLID, hx - 3, gy - 18, U[k] >= 0 ? U[k] : IDX.WHITE); },
    /** Edge arrow for slot k whose figure root is at screen (x, y) off-screen (QA). */
    arrowAt(L, k, x, y, tick = 0) { drawArrow(L, x, y, k, U[k] >= 0 ? U[k] : IDX.WHITE, tick); },
    /** Holder box / clock as drawn in play (QA, mock check). */
    holderAt(L, str, team = 0) { textBox(L, str, 6, holderInk[team]); },
    clockAt(L, str) { drawTextR(L, str, 314, 6, IDX.WHITE); },
    /** Internal clocks (tests). */
    _s: s,
    minuteOf,
    scoreText,
  };
}
