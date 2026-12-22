// view/challenge-hud.js — U78: the panel of a PRACTICE challenge (game/challenge.js info) in the HUD layer.
import { drawText, drawTextC, drawTextR, fillRect, strokeRect } from '../../engine/render/font.js';

const MEDAL = [['NO MEDAL', 8], ['BRONZE MEDAL', 9], ['SILVER MEDAL', 4], ['GOLD MEDAL', 11]];
const BIG = { scale: 2 };

/** d = the challenge (match.drill); the bar at the top left always, the last result big, the final board when the series is over. */
export function drawChallenge(L, d, tick) {
  const f = d.info, cx = L.w >> 1, y = 17, w = 196, x0 = 3;
  fillRect(L, x0, y, x0 + w - 1, y + 10, 3);
  drawText(L, f.title, x0 + 4, y + 2, 4);
  drawTextC(L, `${f.n}/${f.of}`, y + 2, 4, undefined, x0 + 126);
  drawTextR(L, `${f.pts} PTS`, x0 + w - 4, y + 2, 4);
  if (f.over) {
    const h = 70, y0 = (L.h >> 1) - 40, xa = cx - 90, m = MEDAL[f.medal];
    fillRect(L, xa, y0, xa + 179, y0 + h, 3); strokeRect(L, xa, y0, xa + 179, y0 + h, 4);
    drawTextC(L, f.title, y0 + 6, 4, undefined, cx);
    drawTextC(L, `${f.pts} PTS`, y0 + 18, 4, BIG, cx);
    drawTextC(L, m[0], y0 + 38, m[1] === 11 ? 4 : m[1], undefined, cx);
    drawTextC(L, f.record ? 'NEW BEST!' : `BEST ${f.best}`, y0 + 48, 4, undefined, cx);
    if (tick % 60 < 42) drawTextC(L, 'ANY BUTTON: AGAIN', y0 + 60, 4, undefined, cx);
    return;
  }
  if (f.last && d.mode === 'result') {
    drawTextC(L, f.last, (L.h >> 1) - 58, 4, BIG, cx);
    if (f.lastPts) drawTextC(L, `+${f.lastPts}`, (L.h >> 1) - 38, 4, undefined, cx);
  } else if (f.n <= 2 && (d.mode === 'aim' || d.mode === 'ready')) { fillRect(L, x0, y + 11, x0 + w - 1, y + 21, 3); drawText(L, f.hint, x0 + 4, y + 13, 8); };
}
