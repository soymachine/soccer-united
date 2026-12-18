// board.js — the pitch board of the SQUAD / TACTIC screens (U6-front, D-U6-front-1): a
// portrait pitch (our goal at the bottom, attacking up) with one shirt token per starter at
// his formation slot: the shirt (kit colour) with his number, his short name under it and his
// role over it, in the 3×5 font. Hit tests for taps and drag & drop. Presentation only.
//
//   import { BOARD, slotPos, drawBoardPitch, drawToken, tokenAt } from './board.js';
//   const pos = slotPos(slots, BOARD);          // [[cx, cy] × 11] shirt centres (layout px)
//   drawBoardPitch(L, BOARD);  drawToken(L, cx, cy, tok);  tokenAt(pos, x, y) → k | -1

import { fillRect, strokeRect, plot } from '../../engine/render/font.js';
import { drawSmall, drawSmallC, smallWidth } from '../../engine/render/font3x5.js';
import { sin, cos, TAU } from '../../engine/math/dmath.js';

const W = 4, BLACK = 3, G = 8, GA = 0, GB = 2;
/** Board rectangle in the 320×256 layout (inclusive). */
export const BOARD = Object.freeze({ x0: 176, y0: 17, x1: 315, y1: 177 });
const SLOT_W = 68;

/** Shirt 11×8 ('#' = cloth): shoulders with a collar notch, sleeves on rows 1-2. */
export const SHIRT = ['####...####', '###########', '###########', '.#########.', '.#########.', '.#########.', '.#########.', '.#########.'];
export const SHIRT_W = 11, SHIRT_H = 8;
const PANEL = 7;

/**
 * Shirt centres of the 11 slots (slot frame: x 0..68 across, +x = the team's right = screen
 * right; d = metres from the own goal, 0..55). Depth is stretched so the forwards stand near
 * the top of the board (a tactics board, not a to-scale map).
 */
export function slotPos(slots, B = BOARD) {
  const top = B.y0 + 13, bot = B.y1 - 13, inX = 11;
  return slots.map((s) => {
    const cx = Math.round(B.x0 + inX + (s.x / SLOT_W) * (B.x1 - B.x0 - 2 * inX));
    const cy = Math.round(bot - (Math.max(0, s.d - 2) / 50) * (bot - top));
    return [cx, cy];
  });
}

/** The pitch: mowing stripes, lines, boxes, centre circle, goals. */
export function drawBoardPitch(L, B = BOARD) {
  const { x0, y0, x1, y1 } = B;
  fillRect(L, x0, y0, x1, y1, GA);
  const h = y1 - y0 + 1, n = 10, sh = h / n;
  for (let s = 1; s < n; s += 2) fillRect(L, x0, y0 + Math.round(s * sh), x1, y0 + Math.round((s + 1) * sh) - 1, GB);
  const lx0 = x0 + 3, lx1 = x1 - 3, ly0 = y0 + 3, ly1 = y1 - 3, cx = (lx0 + lx1) >> 1, cy = (ly0 + ly1) >> 1;
  strokeRect(L, lx0, ly0, lx1, ly1, W);
  fillRect(L, lx0, cy, lx1, cy, W);
  // centre circle (r ≈ 9.15/68 of the width) and spot
  const r = Math.round((lx1 - lx0) * 0.135);
  for (let a = 0; a < 64; a++) {
    const t = (a / 64) * TAU;
    plot(L, Math.round(cx + r * cos(t)), Math.round(cy + r * sin(t)), W);
  }
  plot(L, cx, cy, W);
  // boxes: penalty 40.3/68 wide × 16.5/105 deep, goal area 18.3 × 5.5, goal 7.3 wide
  const bw = Math.round((lx1 - lx0) * 0.296), bd = Math.round((ly1 - ly0) * 0.157);
  const gw = Math.round((lx1 - lx0) * 0.135), gd = Math.round((ly1 - ly0) * 0.052), nw = Math.round((lx1 - lx0) * 0.054);
  for (const [yy, dir] of [[ly0, 1], [ly1, -1]]) {
    const yb = yy + dir * bd, yg = yy + dir * gd;
    fillRect(L, cx - bw, yb, cx + bw, yb, W); fillRect(L, cx - bw, Math.min(yy, yb), cx - bw, Math.max(yy, yb), W); fillRect(L, cx + bw, Math.min(yy, yb), cx + bw, Math.max(yy, yb), W);
    fillRect(L, cx - gw, yg, cx + gw, yg, W); fillRect(L, cx - gw, Math.min(yy, yg), cx - gw, Math.max(yy, yg), W); fillRect(L, cx + gw, Math.min(yy, yg), cx + gw, Math.max(yy, yg), W);
    plot(L, cx, yy + dir * Math.round(bd * 0.67), W);
    // goal mouth outside the line
    fillRect(L, cx - nw, yy - dir * 2, cx + nw, yy - dir * 2, W);
    fillRect(L, cx - nw, Math.min(yy, yy - dir * 2), cx - nw, Math.max(yy, yy - dir * 2), W);
    fillRect(L, cx + nw, Math.min(yy, yy - dir * 2), cx + nw, Math.max(yy, yy - dir * 2), W);
  }
}

/** Shirt shape filled with ink, black drop shadow at +1,+1 (top-left at x, y). */
export function drawShirt(L, x, y, ink, shadow = BLACK) {
  if (shadow >= 0) for (let r = 0; r < SHIRT_H; r++) for (let c = 0; c < SHIRT_W; c++) if (SHIRT[r][c] === '#') plot(L, x + c + 1, y + r + 1, shadow);
  for (let r = 0; r < SHIRT_H; r++) for (let c = 0; c < SHIRT_W; c++) if (SHIRT[r][c] === '#') plot(L, x + c, y + r, ink);
}
/**
 * U21 S: shirt at scale k (the v2 board tokens: k = 2 full, 1 compact), black drop shadow at +k.
 * Works on any font.js layer (the UI layer shares the base palette indices).
 */
export function drawShirtK(L, x, y, ink, k = 1, shadow = BLACK) {
  for (const [dx, c] of shadow >= 0 ? [[k, shadow], [0, ink]] : [[0, ink]]) {
    for (let r = 0; r < SHIRT_H; r++) for (let q = 0; q < SHIRT_W; q++) if (SHIRT[r][q] === '#') fillRect(L, x + q * k + dx, y + r * k + dx, x + q * k + dx + k - 1, y + r * k + dx + k - 1, c);
  }
}

/**
 * U21 S: shirt centres of the 11 slots inside any rectangle B, portrait (own goal at the bottom,
 * attacking up; as slotPos) or landscape (own goal on the left, attacking right: the team's right
 * = screen down). ins = { x, top, bot } px kept free at the sides / ends for the token labels.
 */
export function slotPosIn(slots, B, { landscape = false, ins = {} } = {}) {
  const ix = ins.x ?? 11, it = ins.top ?? 13, ib = ins.bot ?? 13;
  return slots.map((s) => {
    const a = s.x / SLOT_W, d = Math.max(0, s.d - 2) / 50;
    if (!landscape) return [Math.round(B.x0 + ix + a * (B.x1 - B.x0 - 2 * ix)), Math.round(B.y1 - ib - d * (B.y1 - B.y0 - it - ib))];
    return [Math.round(B.x0 + ib + d * (B.x1 - B.x0 - it - ib)), Math.round(B.y0 + ix + a * (B.y1 - B.y0 - 2 * ix))];
  });
}

/** 1-px ring around the shirt (selection / drop target), 1 px outside its box. */
export function ringShirt(L, cx, cy, ink) {
  const x = cx - 5, y = cy - 4;
  strokeRect(L, x - 3, y - 3, x + SHIRT_W + 2, y + SHIRT_H + 2, BLACK);
  strokeRect(L, x - 2, y - 2, x + SHIRT_W + 1, y + SHIRT_H + 1, ink);
}

/**
 * One starter token. tok = { num, name, role, shirt (ink), numInk, ring (ink | -1), dim (bool),
 * maxCh (name chars), nameInk, roleInk, tag (small text right of the shirt, e.g. '+12'), tagInk }.
 */
export function drawToken(L, cx, cy, tok) {
  const x = cx - 5, y = cy - 4;
  if (tok.ring >= 0) ringShirt(L, cx, cy, tok.ring);
  drawShirt(L, x, y, tok.dim ? G : tok.shirt);
  const num = String(tok.num ?? '');
  if (num) drawSmallC(L, num, cx, y + 2, tok.dim ? BLACK : tok.numInk, { shadow: -1 });
  // name on a dark plate (crisp at every pixel scale), role in black over the grass
  const nm = String(tok.name || '').slice(0, tok.maxCh || 6);
  if (nm) {
    const w = smallWidth(nm), nx = cx - (w >> 1), ny = y + SHIRT_H + 2;
    fillRect(L, nx - 1, ny - 1, nx + w, ny + 5, tok.plate ?? PANEL);
    drawSmall(L, nm, nx, ny, tok.nameInk ?? W, { shadow: -1 });
  }
  if (tok.role) drawSmallC(L, tok.role, cx, y - 6, tok.roleInk ?? BLACK, { shadow: -1 });
  if (tok.tag) {
    const tx = x + SHIRT_W + 2, tw = smallWidth(String(tok.tag));
    fillRect(L, tx - 1, y, tx + tw, y + 6, BLACK);
    drawSmall(L, tok.tag, tx, y + 1, tok.tagInk ?? W, { shadow: -1 });
  }
}

/** Max name chars per token so neighbours on the same band do not overlap (3..7). */
export function nameRoom(pos) {
  return pos.map(([cx, cy], k) => {
    let gap = 99;
    pos.forEach(([x2, y2], j) => { if (j !== k && Math.abs(y2 - cy) < 9) gap = Math.min(gap, Math.abs(x2 - cx)); });
    return Math.max(3, Math.min(7, Math.floor((gap - 3) / 4)));
  });
}

/** Token under (x, y) (shirt box + name, generous for fingers), -1 if none. */
export function tokenAt(pos, x, y) {
  let best = -1, bd = 1e9;
  pos.forEach(([cx, cy], k) => {
    const dx = x - cx, dy = y - (cy + 2);
    if (Math.abs(dx) <= 12 && dy >= -10 && dy <= 12) { const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = k; } }
  });
  return best;
}

/** Name for a board token: the player's short name, ASCII, uppercase. */
export { smallWidth };
