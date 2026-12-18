// menus-ui/controls.js — U21 G1: the v2 CONTROLS (keyboard remap) and HOW TO PLAY screens.
// CONTROLS: the P1 / P2 key table (click or FIRE on a cell → "PRESS A KEY" capture: menus.js
// controlsInput takes the raw keycap, swaps a key that was in use, refuses reserved keys), RESET
// KEYS (confirmed by a modal), HOW TO PLAY, and the fixed pad / touch buttons beside it.
// HOW TO PLAY: both pages side by side (full) or as two tabs (compact); keys as in the legacy
// screen (◀▶ page, FIRE / BACK leave).

import { C, chrome, menuHints, centreX, T, TR, TC, fit, fillRect, strokeRect, tw, NS } from './common.js';
import { pane, keycap, keycapW } from '../../ui/kit.js';
import { button, tabs } from '../../ui/widgets.js';

/** Pad buttons (fixed mapping; input/gamepad.js) and touch buttons (input/touch.js). */
export const PAD_ROWS = Object.freeze([
  ['A', 'PASS / SWITCH'], ['B', 'LOFTED PASS / CALL'], ['X', 'SHOOT (HOLD = POWER)'], ['Y', 'THROUGH BALL'],
  ['RT', 'SPRINT'], ['LT+RT', 'TAKE THE KEEPER'], ['LB RB', 'SWITCH PLAYER'], ['L3', 'LOOK AT THE BALL'], ['START', 'PAUSE'],
]);
export const TOUCH_ROWS = Object.freeze([
  ['A', 'PASS'], ['B', 'LOFT'], ['X', 'SHOOT'], ['Y', 'THROUGH'], ['S', 'SPRINT'], ['D', 'DRIBBLE MOVE'], ['G', 'KEEPER'], ['❚', 'PAUSE'],
]);

export function createControls(m, api, fm) {
  const ctl = api.ctl;
  const cellId = (a, c) => `ct:${a}:${c}`;
  function capture(row, col) {
    if (m.screen !== 'controls') return;
    const same = ctl.wait && m.sel === row && ctl.col === col;
    if (ctl.wait) api.stopCapture();
    if (same) return;
    m.sel = row; ctl.col = col;
    api.startCapture();
  }
  function resetModal(ui) {
    ui.modal({
      title: 'RESET KEYS?', lines: ['P1 AND P2 KEYS BACK TO THE DEFAULTS', { s: 'P1: ARROWS, SPACE, X ...   P2: WASD, F ...', ink: C.GR }],
      buttons: [{ label: 'RESET', kind: 'danger', run: () => { api.setKeys(api.DEFAULT_BINDINGS); api.note('KEYS RESET'); ui.toast({ kind: 'done', lines: ['KEYS RESET TO THE DEFAULTS'] }); } }, { label: 'CANCEL', cancel: true }],
      def: 1,
    });
  }

  function draw(ui, uctx) {
    const L = ui.layer, compact = uctx.mode === 'compact';
    const rect = chrome(ui, uctx, {
      crumbs: ['OPTIONS', 'CONTROLS'], back: () => m.handle({ type: 'back' }),
      hints: ctl.wait ? () => [['ANY KEY', 'SET'], ['ESC', 'CANCEL']] : menuHints({ key: [['ENTER', 'CHANGE KEY']] }),
    });
    fm.sync(ui, 'controls', 'ct:', cellId(api.KEY_ROWS[0][0], 0));
    const [x0, x1] = centreX(rect, compact ? 620 : 600, compact ? 2 : 10);
    const top = rect.y0 + (compact ? 3 : 8), bot = rect.y1 - (compact ? 3 : 8);
    const tw0 = compact ? Math.min(300, ((x1 - x0) * 0.62) | 0) : 360;
    const tx1 = x0 + tw0;
    const rowH = compact ? 13 : 16;
    const b = api.keys();
    // ---- key table
    pane(L, x0, top, tx1, bot, { title: 'KEYBOARD', right: 'CLICK A KEY TO CHANGE IT' });
    const cA = x0 + 8, c1 = x0 + (compact ? 128 : 164), cw = compact ? 76 : 88, c2 = c1 + cw + (compact ? 8 : 14);
    let y = top + 15;
    T(L, 'ACTION', cA, y, C.GR); T(L, 'P1', c1 + 2, y, C.Y); T(L, 'P2', c2 + 2, y, C.CY);
    y += 11;
    api.KEY_ROWS.forEach(([a, label], i) => {
      T(L, fit(label, c1 - cA - 6), cA, y + ((rowH - 8) >> 1) + 1, m.sel === i && ctl.wait ? C.W : C.W);
      for (let c = 0; c < 2; c++) {
        const cx = c ? c2 : c1, on = ctl.wait && m.sel === i && ctl.col === c;
        const kname = api.keyLabel(b[c][a]?.[0]);
        const st = ui.region(cellId(a, c), cx, y, cx + cw, y + rowH - 3, {
          group: 'keys', fire: () => capture(i, c), ring: 'box',
          tip: [`P${c + 1} ${label}: ${kname}`, { s: 'CLICK, THEN PRESS THE NEW KEY', ink: C.GR }],
          help: on ? 'PRESS THE NEW KEY - ESC CANCELS' : `P${c + 1} ${label} - ENTER OR CLICK TO CHANGE`,
        });
        const fill = on ? C.Y : st.hover ? C.GA : C.LO;
        fillRect(L, cx, y, cx + cw, y + rowH - 3, fill);
        strokeRect(L, cx, y, cx + cw, y + rowH - 3, on ? C.W : st.hover || st.focus ? C.W : C.HI);
        const txt = on ? (((ui.tick >> 4) & 1) ? 'PRESS A KEY' : '') : kname;
        TC(L, fit(txt, cw - 4), cx + (cw >> 1) + 1, y + ((rowH - 9) >> 1), on ? C.K : c ? C.CY : C.Y, on ? NS : undefined);
      }
      y += rowH;
    });
    y += 2;
    T(L, fit('ONLINE: YOU PLAY WITH THE P1 KEYS', tx1 - cA - 6), cA, y, C.GR); y += 11;
    const note = m.t - ctl.noteT < 240 && ctl.note;
    if (note) T(L, fit(ctl.note, tx1 - cA - 6), cA, y, C.Y);
    const by = bot - 18;
    let bx = cA;
    bx += button(ui, 'ct:reset', bx, by, 'RESET KEYS', { group: 'acts', disabled: api.defaultKeys(), fire: () => resetModal(ui), tip: ['ALL KEYS BACK TO THE DEFAULTS'] }) + 6;
    button(ui, 'ct:howto', bx, by, 'HOW TO PLAY', { group: 'acts', fire: () => { if (m.screen === 'controls') api.go('howto'); }, tip: ['WHAT EVERY BUTTON DOES IN A MATCH'] });
    // ---- pad / touch
    const px0 = tx1 + (compact ? 6 : 12);
    const half = compact ? bot : ((top + bot) >> 1) + 18;
    pane(L, px0, top, x1, half - (compact ? 0 : 3), { title: compact ? 'PAD' : 'GAMEPAD', right: compact ? null : 'FIXED' });
    let py = top + 16;
    const kx = px0 + 6, lx = kx + Math.max(...PAD_ROWS.map(([k]) => keycapW(k))) + 5;
    const lh = compact ? 11 : 12;
    for (const [k, t] of PAD_ROWS) {
      if (py + lh > half - 4) break;
      keycap(L, kx, py - 1, k, 'pad'); T(L, fit(t, x1 - lx - 4), lx, py, C.W); py += lh;
    }
    if (!compact) {
      pane(L, px0, half + 3, x1, bot, { title: 'TOUCH', right: 'SEE TOUCH LAYOUT' });
      let ty = half + 19;
      const colW = ((x1 - px0 - 12) / 2) | 0;
      TOUCH_ROWS.forEach(([k, t], i) => {
        const cx = px0 + 6 + (i % 2) * colW, cy = ty + ((i / 2) | 0) * 12;
        keycap(L, cx, cy - 1, k, 'touch'); T(L, fit(t, colW - 20), cx + 14, cy, C.W);
      });
      ty += 4 * 12 + 2;
      T(L, fit('STICK ON THE OTHER SIDE', x1 - px0 - 12), px0 + 6, ty, C.GR);
    }
    void TR; void tw;
  }
  // keycap events reach menus.handle (controlsInput) through the bridge (the runtime does not use them)
  return { id: 'controls', draw, event: () => false };
}

export function createHowTo(m, api) {
  function section(L, rows, x0, y0, x1) {
    let y = y0;
    for (const [sec, line] of rows) {
      if (sec) { y += 3; T(L, sec, x0 + 6, y, C.Y); fillRect(L, x0 + 6 + tw(sec) + 4, y + 4, x1 - 6, y + 4, C.HI); y += 11; }
      T(L, fit(line, x1 - x0 - 22), x0 + 14, y, C.W); y += 9;
    }
    return y;
  }
  function draw(ui, uctx) {
    const L = ui.layer, compact = uctx.mode === 'compact';
    const rect = chrome(ui, uctx, {
      crumbs: ['CONTROLS', 'HOW TO PLAY'], back: () => m.handle({ type: 'back' }),
      hints: menuHints(compact ? { key: [['◀▶', 'PAGE']], pad: [['◀▶', 'PAGE', 'pad']] } : {}),
    });
    const [x0, x1] = centreX(rect, compact ? 620 : 620, compact ? 2 : 6);
    const top = rect.y0 + (compact ? 3 : 6), bot = rect.y1 - (compact ? 3 : 6);
    if (compact) {
      tabs(ui, 'ht:tab', x0, top, ['HOW TO PLAY', 'PLAYER MODE'], api.howPage, (i) => { api.howPage = i; }, { h: 12 });
      const pY = top + 14;
      pane(L, x0, pY, x1, bot, {});
      section(L, api.howPage ? api.HOW2 : api.HOW, x0, pY + 1, x1);
      button(ui, 'ht:back', x1 - 50, bot - 17, 'BACK', { w: 44, fire: () => m.handle({ type: 'back' }), focus: false });
      return;
    }
    const mid = (x0 + x1) >> 1;
    pane(L, x0, top, mid - 4, bot, { title: 'HOW TO PLAY', right: 'A MATCH' });
    section(L, api.HOW, x0, top + 13, mid - 4);
    pane(L, mid + 4, top, x1, bot, { title: 'PLAYER MODE', right: 'ONE FOOTBALLER' });
    const y = section(L, api.HOW2, mid + 4, top + 13, x1);
    if (y < bot - 30) {
      T(L, 'THE KEYS OF EACH ACTION:', mid + 10, bot - 28, C.GR);
      T(L, 'OPTIONS / CONTROLS', mid + 10, bot - 18, C.CY);
    }
    void TR; void TC;
  }
  return { id: 'howto', draw, event: () => false };
}
