// menus-ui/feats.js — U80: the ACHIEVEMENTS screen (feats.js): what you have done and what is left, in two lists.

import { C, chrome, menuHints, centreX, T, TR, fit, fillRect, icon, ICON } from './common.js';
import { pane, meter } from '../../ui/kit.js';
import { FEATS, loadFeats } from '../../feats.js';

export function createFeats(m) {
  const secs = [...new Set(FEATS.map((f) => f[3]))];
  function draw(ui, uctx) {
    const L = ui.layer, compact = uctx.mode === 'compact', have = loadFeats(), n = FEATS.filter((f) => have[f[0]]).length;
    const rect = chrome(ui, uctx, { crumbs: ['PLAY', 'ACHIEVEMENTS'], back: () => m.handle({ type: 'back' }), hints: menuHints({ key: [], pad: [] }) });
    const [x0, x1] = centreX(rect, compact ? 480 : 640, 4), mid = (x0 + x1) >> 1, y0 = rect.y0 + (compact ? 4 : 10), y1 = rect.y1 - (compact ? 4 : 10);
    T(L, `${n} OF ${FEATS.length}`, x0, y0 + 1, C.Y); meter(L, x0 + 50, y0 + 2, x1 - x0 - 50, n / FEATS.length, C.GA, 5);
    secs.forEach((s, k) => {
      const a = k ? mid + 3 : x0, b = k ? x1 : mid - 3, list = FEATS.filter((f) => f[3] === s), t = y0 + 13;
      const room = y1 - t - 16, h = Math.max(18, Math.min(26, (room / list.length) | 0)), two = room / list.length >= 18;
      pane(L, a, t, b, y1, { title: s, right: `${list.filter((f) => have[f[0]]).length}/${list.length}`, rightInk: C.Y });
      list.forEach(([id, title, how], i) => {
        const y = t + 15 + i * (two ? h : (room / list.length) | 0), on = !!have[id];
        if (y + 8 > y1) return;
        icon(L, on ? ICON.star : ICON.ball, a + 5, y, on ? C.Y : C.LO === undefined ? C.GR : C.HI);
        T(L, fit(title, b - a - 24), a + 17, y, on ? C.Y : C.W);
        if (two) T(L, fit(how, b - a - 24), a + 17, y + 9, on ? C.GA : C.GR);
        else ui.region(`fe:${id}`, a + 2, y - 1, b - 2, y + 8, { focus: false, tip: [title, { s: how, ink: C.BR }] });
      });
    });
    void TR; void fillRect;
  }
  return { id: 'feats', draw, event: () => false };
}
