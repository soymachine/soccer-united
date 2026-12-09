// input/index.js — one input hub for menus and play (S7): keyboard +
// gamepads + touch/pointer → menu nav events and per-player stick/buttons.
//
//   const inp = createInput({ getFrameRect, bindings });
//   inp.poll()                          // once per sim tick: gamepads, touch auto-release
//   inp.drainNav(fn)                    // fn({ type, ch?, x?, y?, text?, pad? }) since the last drain
//        types: up down left right fire back pause char paste tap zoomIn zoomOut (U2: +/− keys, wheel, pinch)
//               tabPrev tabNext auto (U5: Q/E/Tab, Y; pad LB/RB, Y)
//               pdown pmove pup pcancel { x, y, kind } (U6: menu pointer drag, frame px; a pup is followed by the tap)
//   inp.textEntry(on, { full })        // U6: full = any printable char, case kept (team editor names / URLs)
//   inp.player(slot, out)               // out = { dx, dy, fire, fire2, shoot } for human slot 0 / 1
//   inp.setMode('menu' | 'play')        // touch overlay only in play
//   inp.textEntry(on)                   // hidden <input> to raise the OS keyboard (room code, touch)
//   inp.secondDevice()                  // a 2nd pad is connected (local 2P hint)
//   inp.touchOnly                       // touch was used and no key/pad yet (local 2P disabled)
//
// Default bindings (KeyboardEvent.code): P1 arrows + Space = FIRE, X = SHOOT, Z = B;
// P2 WASD + F = FIRE, H = SHOOT, G = B (U7: SHOOT is a dedicated shot key; pad X/□ = SHOOT). Menus: arrows/WASD move, Enter/Space/X/F = FIRE,
// Esc/Backspace/Z/G = back, Esc/P = pause in play, P = pause/resume in menus.
//   inp.lastDevice()                    // 'key' | 'pad' | 'touch' | null: the device used last (menu hints)
// Pad 0 → P1, pad 1 → P2.

import { createKeyboard } from './keyboard.js';
import { createGamepads } from './gamepad.js';
import { createTouch } from './touch.js';

export const DEFAULT_BINDINGS = Object.freeze([
  { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], fire: ['Space'], fire2: ['KeyZ'], shoot: ['KeyX'] },
  { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], fire: ['KeyF'], fire2: ['KeyG'], shoot: ['KeyH'] },
]);

const NAV_KEYS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Enter: 'fire', NumpadEnter: 'fire', Space: 'fire', KeyX: 'fire', KeyF: 'fire',
  Escape: 'back', Backspace: 'back', KeyZ: 'back', KeyG: 'back',
  // U2 zoom (play only; the scene ignores them in menus): + / − on the main row and the keypad
  Equal: 'zoomIn', NumpadAdd: 'zoomIn', Minus: 'zoomOut', NumpadSubtract: 'zoomOut',
  // U5 SQUAD / TACTIC screen (tactics.md §7.2): Q/E/Tab change tab, Y = AUTO line-up
  // (A is WASD-left in the menus, D-U5-front-3); other screens ignore these
  KeyQ: 'tabPrev', KeyE: 'tabNext', Tab: 'tabNext', KeyY: 'auto',
};
const NAV_WASD = { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right' };

export function createInput({ getFrameRect, bindings = DEFAULT_BINDINGS, leftHanded = () => false } = {}) {
  const kb = createKeyboard(window);
  const pads = createGamepads();
  const queue = [];
  const push = (ev) => { if (queue.length < 64) queue.push(ev); };
  const touch = createTouch({
    getFrameRect, leftHanded,
    onTap: (x, y, kind) => push({ type: 'tap', x, y, kind }),
    onPause: () => push({ type: 'pause' }),
    onZoom: (d) => push({ type: d > 0 ? 'zoomIn' : 'zoomOut', src: 'pinch' }),
    // U6-front (D-U6-front-3): pointer press / move / release in frame px (menus: drag & drop).
    // Moves are coalesced (the last queued move is updated) so a drag never floods the queue.
    onPointer: (type, x, y, kind) => {
      if (mode !== 'menu') return;
      const last = queue[queue.length - 1];
      if (type === 'pmove' && last && last.type === 'pmove') { last.x = x; last.y = y; return; }
      push({ type, x, y, kind });
    },
  });
  // U2: mouse wheel / trackpad pinch (ctrl+wheel) → zoom steps (one step per ~100 px of wheel)
  let wheelAcc = 0, wheelT = 0;
  const onWheel = (e) => {
    if (e.ctrlKey) e.preventDefault?.();          // trackpad pinch: never the browser page zoom
    const now = performance.now();
    if (now - wheelT > 400) wheelAcc = 0;
    wheelT = now;
    wheelAcc += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY * (e.ctrlKey ? 8 : 1);
    if (wheelAcc <= -100) { wheelAcc = 0; push({ type: 'zoomIn', src: 'wheel' }); }
    else if (wheelAcc >= 100) { wheelAcc = 0; push({ type: 'zoomOut', src: 'wheel' }); }
  };
  window.addEventListener('wheel', onWheel, { passive: false });
  let mode = 'menu', textMode = false, wasdNav = true;
  let hidden = null;

  const onPaste = (e) => {
    const t = e.clipboardData?.getData('text') || '';
    if (t) push({ type: 'paste', text: t });
  };
  window.addEventListener('paste', onPaste);

  // event handlers hoisted (poll() runs every tick: no per-call closures)
  const onPadNav = (type, pad) => push({ type, pad });
  function onKey(e) {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (mode === 'play') { if (!e.repeat) push({ type: 'pause' }); return; }
      // menus: P toggles back out of the pause screen (menus.handle resumes on 'pause');
      // not while typing a room code (P is a code symbol)
      if (e.code === 'KeyP' && !textMode) { if (!e.repeat) push({ type: 'pause', code: e.code }); return; }
    }
    if (textMode === 'full' && e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { push({ type: 'char', ch: e.key }); return; }
    if (textMode && e.key && e.key.length === 1 && /[a-z0-9]/i.test(e.key)) { push({ type: 'char', ch: e.key.toUpperCase() }); return; }
    let t = NAV_KEYS[e.code] || (wasdNav && !textMode ? NAV_WASD[e.code] : undefined);
    if (textMode && (e.code === 'Space' || e.code === 'KeyX' || e.code === 'KeyF' || e.code === 'KeyZ' || e.code === 'KeyG' || e.code === 'KeyH')) t = undefined;
    if (!t) return;
    if (e.repeat && (t === 'fire' || t === 'back')) return;
    push({ type: t, code: e.code });
  }
  const anyDown = (list) => { for (let i = 0; i < list.length; i++) if (kb.isDown(list[i])) return true; return false; };

  const inp = {
    keyboard: kb, pads, touch,
    get touchOnly() { return touch.active && kb.lastUse === 0 && pads.lastUse === 0; },
    secondDevice: () => pads.count >= 2,
    /** The device used last: 'key' | 'pad' | 'touch' | null (none yet). Footer hints follow it. */
    lastDevice() {
      const k = kb.lastUse, p = pads.lastUse, t = touch.lastUse;
      if (!k && !p && !t) return null;
      return p >= k && p >= t ? 'pad' : t >= k ? 'touch' : 'key';
    },
    setMode(m) { mode = m; touch.setMode(m); },
    /** WASD as menu arrows (off while typing a room code: those letters are code symbols). */
    set wasdNav(v) { wasdNav = !!v; },
    textEntry(on, o = undefined) {
      textMode = on ? (o?.full ? 'full' : true) : false;
      if (on && touch.active) {
        if (!hidden) {
          hidden = document.createElement('input');
          Object.assign(hidden, { type: 'text', autocapitalize: 'characters', autocomplete: 'off', spellcheck: false });
          Object.assign(hidden.style, { position: 'fixed', left: '-100px', top: '0', width: '10px', opacity: '0' });
          hidden.addEventListener('input', () => {
            const v = hidden.value; hidden.value = '';
            if (v.length > 1) push({ type: 'paste', text: v });
            else for (const ch of v) push({ type: 'char', ch });
          });
          hidden.addEventListener('keydown', (e) => { if (e.key === 'Backspace') push({ type: 'back', code: 'Backspace' }); if (e.key === 'Enter') push({ type: 'fire' }); });
          document.body.appendChild(hidden);
        }
        hidden.focus();
      } else if (!on && hidden) { hidden.blur(); }
    },
    poll() {
      pads.poll(onPadNav);
      if (kb.lastUse > touch.lastUse || pads.lastUse > touch.lastUse) touch.hide();
      kb.drain(onKey);
      touch.update();
    },
    drainNav(fn) { for (let i = 0; i < queue.length; i++) fn(queue[i]); queue.length = 0; },
    clearNav() { queue.length = 0; },
    /** Per-player controls: keyboard binding + pad + (P1) touch. */
    player(slot, out) {
      const B = bindings[slot];
      let dx = (anyDown(B.right) ? 1 : 0) - (anyDown(B.left) ? 1 : 0), dy = (anyDown(B.down) ? 1 : 0) - (anyDown(B.up) ? 1 : 0);
      let fire = anyDown(B.fire), fire2 = anyDown(B.fire2), shoot = B.shoot ? anyDown(B.shoot) : false;
      const p = pads.state(slot);
      if (p.connected) { if (p.dx || p.dy) { dx = p.dx; dy = p.dy; } fire = fire || p.fire; fire2 = fire2 || p.fire2; shoot = shoot || p.shoot; }
      if (slot === 0 && touch.active) {
        if (touch.stick.mag > 0) { dx = touch.stick.dx; dy = touch.stick.dy; }
        fire = fire || touch.fire; fire2 = fire2 || touch.fire2;
      }
      out.dx = dx; out.dy = dy; out.fire = fire; out.fire2 = fire2; out.shoot = shoot;
      return out;
    },
    dispose() {
      kb.dispose(); touch.dispose();
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('wheel', onWheel);
      hidden?.remove();
    },
  };
  return inp;
}
