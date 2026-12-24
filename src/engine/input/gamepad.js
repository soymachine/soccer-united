// gamepad.js — standard-mapping gamepads (S7 input): per-pad stick/buttons and
// menu edge events with auto-repeat on held directions.
//
//   const gp = createGamepads();
//   gp.poll(dtTicks = 1, onNav)   // once per frame/tick: onNav(type, padIndex) for edges
//   gp.state(i)                    // { connected, dx, dy, fire, fire2, start } (reused object)
//   gp.count                       // connected pads
//   gp.map / gp.setMap(m) / gp.capture(on)   // U24: remappable in-match buttons (PAD_ACTIONS), raw capture
//
// Mapping (W3C standard): left stick / d-pad = direction, A (0) = FIRE,
// B (1) = B / fire2 (U9: lofted pass with the ball, switch without), X (2) = SHOOT (U7), Y (3) = THRU (U9:
// through pass with the ball, switch without), LB (4) / RB (5) = sw (U9: switch only), RT (7) = SPRINT (U10, held),
// LT (6) + RT (7) pressed together = keeper (U11: select / leave the goalkeeper), L3 (10) = look (U17 J2, held),
// LT alone, held = guard (U92; together with RT only when both go down within KEEPER_GAP polls = keeper), LB / RB = also
// askRun / askNear (U92: what they ask for with the ball, or while guarding, game/duel.js). Start (9) = pause. U56 (D-U56-2): the right stick (axes 2 / 3) + R3 (11) = dribble gestures (rstick.js) →
// state(i).skReq while gp.rstick is on (OPTIONS / CONTROLS, saved as 'su.rstick'; default on). Nav types: up down left right fire back pause
// (U5: LB (4) / RB (5) = tabPrev / tabNext, Y (3) = auto — SQUAD / TACTIC screen).
// U21 (UI-U21.md §2): X (2) = ctx, SELECT/BACK (8) = info, LT (6) / RT (7) = pageUp / pageDown.
// These four are emitted always; input/index.js passes them on only in menu mode (in play
// X stays SHOOT and RT SPRINT: the per-player state above is unchanged).

const DEAD = 0.25;
const KEEPER_GAP = 9;                       // polls: LT and RT pressed this close = the keeper combo, else guard + sprint (U92)
const LT_STUCK = 360;                        // polls LT may stay half down without its value moving: beyond that it is a trigger that does not rest at 0 (U93)
const RESCAN = 30;                           // polls between two looks for a pad whose 'gamepadconnected' was missed (U93)
const REPEAT_FIRST = 18, REPEAT_EVERY = 6;   // ticks

// ---- U24 (D-U24-6, owner: "change the actions to other buttons"): the in-match pad buttons are remappable ----
// Map: action → button indices (W3C standard). keeper [] = LT + the SPRINT button(s) together (U11). The
// menu navigation keeps the physical layout (A = OK, B = back, d-pad / stick); SELECT (8), START (9) and the
// d-pad (12-15) are reserved. Saved as 'su.pad'.
import { createStickGestures } from './rstick.js';

/** U56: right-stick dribbles on / off (saved; default on). */
export function loadRstick(storage = globalThis.localStorage) { try { return storage?.getItem('su.rstick') !== '0'; } catch { return true; } }
export function saveRstick(on, storage = globalThis.localStorage) { try { storage?.setItem('su.rstick', on ? '1' : '0'); } catch { /* private mode */ } }

export const PAD_ACTIONS = Object.freeze(['fire', 'fire2', 'shoot', 'thru', 'sw', 'sprint', 'look', 'keeper', 'guard']);
export const DEFAULT_PAD_MAP = Object.freeze({ fire: [0], fire2: [1], shoot: [2], thru: [3], sw: [4, 5], sprint: [7], look: [10], keeper: [], guard: [6] });
export const PAD_RESERVED = new Set([8, 9, 12, 13, 14, 15]);
const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'SELECT', 'START', 'L3', 'R3', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'HOME'];
/** A button's name (standard layout: Xbox letters). */
export const padLabel = (k) => (k >= 0 && k < PAD_NAMES.length ? PAD_NAMES[k] : k >= 0 ? `B${k}` : '-');
/** Names of an action's buttons ('LT+RT' style for the default keeper combo). */
export function padActionLabel(map, a) {
  const v = map[a] || [];
  if (a === 'keeper' && !v.length) return `LT+${(map.sprint || []).map(padLabel).join('/') || '-'}`;
  return v.length ? v.map(padLabel).join(' ') : '-';
}
export const copyPadMap = (m) => Object.fromEntries(PAD_ACTIONS.map((a) => [a, (m[a] || []).slice()]));
/** Saved pad map, checked (bad entries → defaults). */
export function loadPadMap(storage = globalThis.localStorage) {
  const out = copyPadMap(DEFAULT_PAD_MAP);
  try {
    const s = JSON.parse(storage?.getItem('su.pad') || 'null');
    if (s && typeof s === 'object') for (const a of PAD_ACTIONS) {
      const v = s[a];
      if (Array.isArray(v) && v.length <= 2 && v.every((k) => Number.isInteger(k) && k >= 0 && k < 20 && !PAD_RESERVED.has(k))) out[a] = v.slice();
    }
    // U92: a map saved before GUARD keeps LT for whatever had it
    if (s && typeof s === 'object' && !Array.isArray(s.guard)) for (const a of PAD_ACTIONS) if (a !== 'guard' && out[a].includes(6)) out.guard = [];
  } catch { /* defaults */ }
  return out;
}
export function savePadMap(m, storage = globalThis.localStorage) {
  try { storage?.setItem('su.pad', JSON.stringify(copyPadMap(m))); } catch { /* private mode */ }
}
/**
 * Button k for action a (a new map). An action that had k gets a's old first button (a swap), so no button
 * drives two actions; the keeper combo is the exception (LT stays shared with it).
 */
export function rebindPad(m, a, k) {
  const out = copyPadMap(m), old = out[a].slice();
  for (const b of PAD_ACTIONS) {
    if (b === a || !out[b].includes(k)) continue;
    const rest = out[b].filter((x) => x !== k);
    out[b] = rest.length || !old.length ? rest : [old[0]];
  }
  out[a] = [k];
  return out;
}

/** A pad nobody holds (forSlot). */
const NO_PAD = Object.freeze({ connected: false });

export function createGamepads(nav = typeof navigator !== 'undefined' ? navigator : null, now = () => performance.now()) {
  const pads = [0, 1, 2, 3].map(() => ({ connected: false, dx: 0, dy: 0, skReq: 0, guard: false, askRun: false, askNear: false, ltT: 0, rtT: 0, ltOk: false, ltV: 0, ltS: 0, gest: createStickGestures(), fire: false, fire2: false, shoot: false, thru: false, sw: false, sprint: false, keeper: false, look: false, start: false,
    prev: { u: false, d: false, l: false, r: false, a: false, b: false, s: false, lb: false, rb: false, y: false, x: false, sel: false, lt: false, rt: false },
    cur: { u: false, d: false, l: false, r: false, a: false, b: false, s: false, lb: false, rb: false, y: false, x: false, sel: false, lt: false, rt: false },
    hold: 0, lastUse: 0 }));
  let seen = false, scan = 0, mainPad = 0, map = copyPadMap(DEFAULT_PAD_MAP), capture = false, rstick = loadRstick();
  if (typeof window !== 'undefined') window.addEventListener('gamepadconnected', () => { seen = true; });
  // pads connected before this page loaded show up on the first button press as a gamepadconnected event too
  const gp = {
    count: 0,
    lastUse: 0,
    /** U56: right-stick dribble gestures on / off. */
    get rstick() { return rstick; },
    setRstick(on) { rstick = !!on; saveRstick(rstick); for (const p of pads) { p.gest.reset(); p.skReq = 0; } },
    state: (i) => pads[i],
    /**
     * U93: the pad of human slot `slot`. The browser gives a pad any of its four ports (it keeps the old one
     * after a reconnection, a virtual device may hold the first), so the port is not the player. alone = the only
     * human here: the pad used last. Otherwise the slot-th connected pad.
     */
    forSlot(slot, alone = false) {
      if (alone) {
        let m = pads[mainPad];
        for (let i = 0; i < 4; i++) { const p = pads[i]; if (p.connected && (!m.connected || p.lastUse > m.lastUse)) { m = p; mainPad = i; } }
        return m;
      }
      for (let i = 0, n = 0; i < 4; i++) if (pads[i].connected && n++ === slot) return pads[i];
      return pads[slot].connected ? NO_PAD : pads[slot];
    },
    /** U24: the in-match button map in use / replace it. */
    get map() { return map; },
    setMap(m) { map = copyPadMap(m); },
    /** U24: report the next button press raw as onNav('padcap', pad, button) (no other nav meanwhile). */
    capture(on) { capture = !!on; for (const p of pads) p.capPrev = null; },
    poll(onNav) {
      // getGamepads() returns a fresh array per call: skip it until a pad ever connected
      // (U93: but look now and then: the event may have come before this module was listening)
      if (!seen) {
        gp.count = 0;
        if (scan++ % RESCAN) return;
        const l = nav?.getGamepads ? nav.getGamepads() : null;
        for (let i = 0; l && i < l.length; i++) if (l[i] && l[i].connected) seen = true;
        if (!seen) return;
      }
      const list = nav?.getGamepads ? nav.getGamepads() : null;
      gp.count = 0;
      for (let i = 0; i < 4; i++) {
        const p = pads[i], g = list && list[i];
        if (!g || !g.connected) { p.connected = false; p.dx = p.dy = 0; p.skReq = 0; p.gest.reset(); p.fire = p.fire2 = p.shoot = p.thru = p.sw = p.sprint = p.keeper = p.look = p.start = p.guard = p.askRun = p.askNear = false; p.ltT = p.rtT = 0; p.ltOk = false; p.ltS = 0; continue; }
        p.connected = true; gp.count++;
        const btn = (k) => !!(g.buttons[k] && (g.buttons[k].pressed || ((k === 6 || k === 7) && g.buttons[k].value > 0.3)));   // triggers: analog > 30 %
        const any = (ks) => { for (let j = 0; j < ks.length; j++) if (btn(ks[j])) return true; return false; };
        if (capture && onNav) {   // U24: CONTROLS pad remap: the first newly pressed button (not reserved)
          const prev = p.capPrev || (p.capPrev = new Uint8Array(20));
          let got = -1;
          for (let k = 0; k < 20; k++) { const on = btn(k); if (on && !prev[k] && got < 0) got = k; prev[k] = on ? 1 : 0; }
          if (got >= 0) onNav('padcap', i, got);
          p.dx = p.dy = 0; p.fire = p.fire2 = p.shoot = p.thru = p.sw = p.sprint = p.keeper = p.look = p.start = p.guard = p.askRun = p.askNear = false;
          p.skReq = 0; p.gest.reset();
          continue;
        }
        let dx = g.axes[0] || 0, dy = g.axes[1] || 0;
        if (Math.hypot(dx, dy) < DEAD) { dx = 0; dy = 0; }
        if (btn(14)) dx = -1; if (btn(15)) dx = 1; if (btn(12)) dy = -1; if (btn(13)) dy = 1;
        // in-match actions through the map (U24; defaults: A FIRE, B fire2, X SHOOT (U7), Y THRU (U9), LB/RB switch,
        // RT SPRINT (U10), LT + RT KEEPER (U11), L3 LOOK (U17 J2)); START = pause (fixed)
        p.dx = dx; p.dy = dy; p.fire = any(map.fire); p.fire2 = any(map.fire2); p.shoot = any(map.shoot); p.start = btn(9);
        p.thru = any(map.thru); p.sw = any(map.sw); p.sprint = any(map.sprint);
        // U11 / U92: LT and SPRINT pressed together = the keeper; LT on its own (or well after / before SPRINT) = guard
        // U93: LT counts once it has been seen released, and not while it sits down with the very same value for LT_STUCK polls
        const lt = btn(6), lv = g.buttons[6] ? g.buttons[6].value : 0;
        if (!lt) { p.ltOk = true; p.ltS = 0; } else if (lv !== p.ltV) p.ltS = 0; else if (lv < 0.99 && ++p.ltS > LT_STUCK) p.ltOk = false;
        p.ltV = lv;
        p.ltT = lt && p.ltOk ? p.ltT + 1 : 0; p.rtT = p.sprint ? p.rtT + 1 : 0;
        const both = p.ltT > 0 && p.rtT > 0 && !map.sprint.includes(6) && Math.abs(p.ltT - p.rtT) <= KEEPER_GAP;
        p.keeper = map.keeper.length ? any(map.keeper) : both;
        p.guard = any(map.guard) && !p.keeper && (p.ltOk || !map.guard.includes(6));
        p.askRun = map.sw.length > 0 && btn(map.sw[0]); p.askNear = map.sw.length > 1 && btn(map.sw[1]);
        p.look = any(map.look);
        // U56: right-stick gestures (R3 = button 11 unless the map gave it to an action)
        let r3 = btn(11);
        if (r3) for (const a of PAD_ACTIONS) if (map[a].includes(11)) { r3 = false; break; }
        p.skReq = rstick ? p.gest.update(g.axes[2] || 0, g.axes[3] || 0, r3) : 0;
        // (U21: a reused object per pad; was a fresh literal per poll)
        const cur = p.cur;
        // menus: the physical layout, whatever the in-match map (U24)
        cur.u = dy < -0.5; cur.d = dy > 0.5; cur.l = dx < -0.5; cur.r = dx > 0.5; cur.a = btn(0); cur.b = btn(1); cur.s = p.start;
        cur.lb = btn(4); cur.rb = btn(5); cur.y = btn(3);   // U5: LB/RB tabs, Y = AUTO (SQUAD / TACTIC)
        cur.x = btn(2); cur.sel = btn(8); cur.lt = btn(6); cur.rt = btn(7);   // U21
        const used = dx !== 0 || dy !== 0 || p.fire || p.fire2 || p.shoot || p.thru || p.sw || p.sprint || p.guard || p.start || cur.a || cur.b || cur.x || cur.y || cur.sel || cur.lt || cur.rt;
        if (used) { p.lastUse = now(); gp.lastUse = p.lastUse; }
        if (onNav) {
          const dir = cur.u ? 'up' : cur.d ? 'down' : cur.l ? 'left' : cur.r ? 'right' : null;
          const pdir = p.prev.u ? 'up' : p.prev.d ? 'down' : p.prev.l ? 'left' : p.prev.r ? 'right' : null;
          if (dir && dir !== pdir) { onNav(dir, i); p.hold = 0; }
          else if (dir) { p.hold++; if (p.hold >= REPEAT_FIRST && (p.hold - REPEAT_FIRST) % REPEAT_EVERY === 0) onNav(dir, i); }
          if (cur.a && !p.prev.a) onNav('fire', i);
          if (cur.b && !p.prev.b) onNav('back', i);
          if (cur.s && !p.prev.s) onNav('pause', i);
          if (cur.lb && !p.prev.lb) onNav('tabPrev', i);
          if (cur.rb && !p.prev.rb) onNav('tabNext', i);
          if (cur.y && !p.prev.y) onNav('auto', i);
          if (cur.x && !p.prev.x) onNav('ctx', i);          // U21 (menus only, input/index.js)
          if (cur.sel && !p.prev.sel) onNav('info', i);
          if (cur.lt && !p.prev.lt) onNav('pageUp', i);
          if (cur.rt && !p.prev.rt) onNav('pageDown', i);
        }
        Object.assign(p.prev, cur);
      }
    },
  };
  return gp;
}
