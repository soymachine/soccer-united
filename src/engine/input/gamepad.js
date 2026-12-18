// gamepad.js — standard-mapping gamepads (S7 input): per-pad stick/buttons and
// menu edge events with auto-repeat on held directions.
//
//   const gp = createGamepads();
//   gp.poll(dtTicks = 1, onNav)   // once per frame/tick: onNav(type, padIndex) for edges
//   gp.state(i)                    // { connected, dx, dy, fire, fire2, start } (reused object)
//   gp.count                       // connected pads
//
// Mapping (W3C standard): left stick / d-pad = direction, A (0) = FIRE,
// B (1) = B / fire2 (U9: lofted pass with the ball, switch without), X (2) = SHOOT (U7), Y (3) = THRU (U9:
// through pass with the ball, switch without), LB (4) / RB (5) = sw (U9: switch only), RT (7) = SPRINT (U10, held),
// LT (6) + RT (7) pressed together = keeper (U11: select / leave the goalkeeper), L3 (10) = look (U17 J2, held),
// Start (9) = pause. Nav types: up down left right fire back pause
// (U5: LB (4) / RB (5) = tabPrev / tabNext, Y (3) = auto — SQUAD / TACTIC screen).
// U21 (UI-U21.md §2): X (2) = ctx, SELECT/BACK (8) = info, LT (6) / RT (7) = pageUp / pageDown.
// These four are emitted always; input/index.js passes them on only in menu mode (in play
// X stays SHOOT and RT SPRINT: the per-player state above is unchanged).

const DEAD = 0.25;
const REPEAT_FIRST = 18, REPEAT_EVERY = 6;   // ticks

export function createGamepads(nav = typeof navigator !== 'undefined' ? navigator : null, now = () => performance.now()) {
  const pads = [0, 1, 2, 3].map(() => ({ connected: false, dx: 0, dy: 0, fire: false, fire2: false, shoot: false, thru: false, sw: false, sprint: false, keeper: false, look: false, start: false,
    prev: { u: false, d: false, l: false, r: false, a: false, b: false, s: false, lb: false, rb: false, y: false, x: false, sel: false, lt: false, rt: false },
    cur: { u: false, d: false, l: false, r: false, a: false, b: false, s: false, lb: false, rb: false, y: false, x: false, sel: false, lt: false, rt: false },
    hold: 0, lastUse: 0 }));
  let seen = false;
  if (typeof window !== 'undefined') window.addEventListener('gamepadconnected', () => { seen = true; });
  // pads connected before this page loaded show up on the first button press as a gamepadconnected event too
  const gp = {
    count: 0,
    lastUse: 0,
    state: (i) => pads[i],
    poll(onNav) {
      // getGamepads() returns a fresh array per call: skip it until a pad ever connected
      if (!seen) { gp.count = 0; return; }
      const list = nav?.getGamepads ? nav.getGamepads() : null;
      gp.count = 0;
      for (let i = 0; i < 4; i++) {
        const p = pads[i], g = list && list[i];
        if (!g || !g.connected) { p.connected = false; p.dx = p.dy = 0; p.fire = p.fire2 = p.shoot = p.thru = p.sw = p.sprint = p.keeper = p.look = p.start = false; continue; }
        p.connected = true; gp.count++;
        const btn = (k) => !!(g.buttons[k] && g.buttons[k].pressed);
        let dx = g.axes[0] || 0, dy = g.axes[1] || 0;
        if (Math.hypot(dx, dy) < DEAD) { dx = 0; dy = 0; }
        if (btn(14)) dx = -1; if (btn(15)) dx = 1; if (btn(12)) dy = -1; if (btn(13)) dy = 1;
        p.dx = dx; p.dy = dy; p.fire = btn(0); p.fire2 = btn(1); p.shoot = btn(2); p.start = btn(9);   // U7: X (2) = SHOOT
        p.thru = btn(3); p.sw = btn(4) || btn(5);   // U9: Y = through pass, LB / RB = switch
        p.sprint = btn(7) || (g.buttons[7] ? g.buttons[7].value > 0.3 : false);   // U10: RT (R2) = SPRINT (analog trigger: > 30 %)
        p.keeper = p.sprint && (btn(6) || (g.buttons[6] ? g.buttons[6].value > 0.3 : false));   // U11: LT + RT together = KEEPER (select / leave)
        p.look = btn(10);   // U17 J2: L3 (left stick press) = LOOK at the play (held)
        // (U21: a reused object per pad; was a fresh literal per poll)
        const cur = p.cur;
        cur.u = dy < -0.5; cur.d = dy > 0.5; cur.l = dx < -0.5; cur.r = dx > 0.5; cur.a = p.fire; cur.b = p.fire2; cur.s = p.start;
        cur.lb = btn(4); cur.rb = btn(5); cur.y = btn(3);   // U5: LB/RB tabs, Y = AUTO (SQUAD / TACTIC)
        cur.x = p.shoot; cur.sel = btn(8); cur.lt = btn(6) || (g.buttons[6] ? g.buttons[6].value > 0.3 : false); cur.rt = p.sprint;   // U21
        const any = dx !== 0 || dy !== 0 || p.fire || p.fire2 || p.shoot || p.thru || p.sw || p.sprint || p.start || cur.sel || cur.lt;
        if (any) { p.lastUse = now(); gp.lastUse = p.lastUse; }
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
