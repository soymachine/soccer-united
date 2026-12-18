// menus-ui/ball.js — U21 G1: the v2 BALL PHYSICS screen over view/ball-physics.js (same options,
// same save / online lock, same preview with the real ball model). Six sliders (drag or click the
// track, wheel-free; ◀▶ keys on the focused one; the grey tick = default), RESET (modal), the
// explanation of the focused / hovered slider, and the side-view flight preview in a pane.

import { C, chrome, menuHints, centreX, T, TR, fit, fillRect, strokeRect, arrowBtn } from './common.js';
import { pane } from '../../ui/kit.js';
import { button } from '../../ui/widgets.js';
import { BALL_OPTS } from '../../tuning.js';
import { BALL_HELP } from '../ball-physics.js';

const fmt = (v) => `X${v.toFixed(2)}`;

export function createBall(m, api, fm) {
  const id = (k) => `bp:${k}`;
  let shown = 'speed';

  function resetModal(ui, bp) {
    ui.modal({
      title: 'RESET THE BALL?', lines: ['ALL SIX VALUES BACK TO X1.00', { s: 'THE BALL AS TUNED FOR THE GAME', ink: C.GR }],
      buttons: [{ label: 'RESET', kind: 'danger', run: () => { bp.reset(); ui.toast({ kind: 'done', lines: ['BALL PHYSICS RESET'] }); } }, { label: 'CANCEL', cancel: true }],
      def: 1,
    });
  }

  function draw(ui, uctx) {
    const L = ui.layer, compact = uctx.mode === 'compact';
    const bp = api.ballScreen();
    const lk = bp.locked();
    const rect = chrome(ui, uctx, {
      crumbs: ['OPTIONS', 'BALL PHYSICS'], back: () => m.handle({ type: 'back' }),
      hints: menuHints({ key: [['◀▶', 'CHANGE']], pad: [['◀▶', 'CHANGE', 'pad']], mouse: [['DRAG', 'SLIDER', 'mouse']] }),
    });
    fm.sync(ui, 'ball', 'bp:', id('speed'));
    const [x0, x1] = centreX(rect, compact ? 620 : 600, compact ? 2 : 10);
    const top = rect.y0 + (compact ? 3 : 8), bot = rect.y1 - (compact ? 3 : 8);
    const hov = ui.device === 'mouse' && ui.hoverId && ui.hoverId.startsWith('bp:') ? ui.hoverId.slice(3).split(':')[0] : null;
    const fk = ui.focusId && ui.focusId.startsWith('bp:') ? ui.focusId.slice(3).split(':')[0] : null;
    shown = (hov && BALL_HELP[hov] ? hov : null) || (fk && BALL_HELP[fk] ? fk : null) || shown;
    const sx1 = compact ? x1 : x0 + 290;
    const rowH = compact ? 15 : 19;
    const slH = 15 + BALL_OPTS.length * rowH + (compact ? 22 : 30);
    const sBot = compact ? top + slH : bot;
    pane(L, x0, top, sx1, sBot, { title: 'THE BALL', right: lk ? 'SET BY THE HOST' : 'X1.00 = AS TUNED', rightInk: lk ? C.R : C.GR });
    let y = top + 16;
    const labW = compact ? 92 : 96;
    const bx0 = x0 + 8 + labW + 16, bx1 = sx1 - (compact ? 60 : 64);
    BALL_OPTS.forEach((d, i) => {
      const v = bp.opts[d.key];
      const px = (val) => Math.round(bx0 + (bx1 - bx0) * (val - d.min) / (d.max - d.min));
      const valAt = (x) => d.min + (d.max - d.min) * Math.max(0, Math.min(1, (x - bx0) / (bx1 - bx0)));
      const set = (x) => { if (m.screen === 'ball') bp.set(d.key, valAt(x)); };
      const st = ui.region(id(d.key), x0 + 3, y - 2, sx1 - 3, y + rowH - 5, {
        group: 'sliders', ring: 'row', focus: true, tip: BALL_HELP[d.key].filter(Boolean), help: BALL_HELP[d.key][0],
        key: (ev) => { if (ev.type !== 'left' && ev.type !== 'right') return false; if (m.screen === 'ball') bp.step(i, ev.type === 'left' ? -1 : 1); return true; },
        onPress: lk ? null : (x) => { if (x >= bx0 - 6 && x <= bx1 + 6) set(x); }, onMove: lk ? null : (x) => set(x),
        cursor: lk ? 'arrow' : 'hand',
      });
      if (st.hover || st.focus || st.pressed) fillRect(L, x0 + 3, y - 2, sx1 - 3, y + rowH - 5, C.HI);
      const ty = y + ((rowH - 12) >> 1);
      T(L, fit(d.label, labW), x0 + 8, ty, lk ? C.GR : C.W);
      arrowBtn(ui, id(d.key) + ':dec', bx0 - 17, ty - 3, -1, () => bp.step(i, -1), { off: lk });
      arrowBtn(ui, id(d.key) + ':inc', bx1 + 4, ty - 3, 1, () => bp.step(i, 1), { off: lk });
      // track, default tick, fill from the default to the value, knob
      const cy = ty + 3;
      fillRect(L, bx0, cy - 1, bx1, cy + 1, C.K);
      const xd = px(d.def), xv = px(v);
      fillRect(L, Math.min(xd, xv), cy - 1, Math.max(xd, xv), cy + 1, lk ? C.GR : C.Y);
      fillRect(L, xd, cy - 4, xd, cy + 4, C.GR);
      fillRect(L, xv - 2, cy - 4, xv + 2, cy + 4, lk ? C.GR : st.pressed || st.hover ? C.W : C.Y); strokeRect(L, xv - 2, cy - 4, xv + 2, cy + 4, C.K);
      TR(L, fmt(v), sx1 - 8, ty, v === d.def ? C.W : C.Y);
      y += rowH;
    });
    const by = sBot - (compact ? 17 : 20);
    button(ui, id('reset'), x0 + 8, by, 'RESET TO DEFAULT', { group: 'acts', disabled: lk, fire: () => resetModal(ui, bp), tip: BALL_HELP.reset.filter(Boolean) });
    if (!compact) {
      const h = BALL_HELP[shown] || ['', ''];
      T(L, fit(h[0], sx1 - x0 - 16), x0 + 8, by - 24, C.W);
      if (h[1]) T(L, fit(h[1], sx1 - x0 - 16), x0 + 8, by - 14, C.GR);
    }
    // ---- preview
    const px0 = compact ? x0 : sx1 + 10, py0 = compact ? sBot + 5 : top;
    if (py0 + 40 < bot) {
      pane(L, px0, py0, x1, bot, { title: compact ? null : 'PREVIEW', right: compact ? null : 'A LOB AND A 20 M PASS' });
      const bx = { x0: px0 + 4, y0: py0 + (compact ? 4 : 15), x1: x1 - 4, y1: bot - 4 };
      bp.drawPreview(L, bx, C.Y);
    }
  }
  return { id: 'ball', draw, event: () => false };
}
