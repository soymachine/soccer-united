// palette.js — U21 UI layer colours (UI-U21.md §1.3, §4).
//
// The UI layer is an indexed layer like the HUD (src/engine/render/font.js): every pixel is a
// palette index. The indices below are the SAME in every renderer because each renderer
// registers its colours in a fixed order:
//   0..10  the 11 reference colours (data/tuning/render.json palette.base, in order)
//   11     U1 yellow  (src/scenes/game.js mkR: palette.add('ui:U1', hud.js UI_COLOURS.U1))
//   12     U2 cyan    (mkR: palette.add('ui:U2', UI_COLOURS.U2))
//   13     ui:HI      (UI_RGB[0], registered right after U1/U2 — B-ENG)
//   14     ui:LO      (UI_RGB[1])
// tests/u21-ui-kit.test.mjs checks this table against render.json and hud.js, so a change in
// either place fails loudly. The match HUD never uses HI / LO.

/** New palette slots for the UI, registered in this order after U1/U2: [name, rgb]. */
export const UI_RGB = Object.freeze([
  Object.freeze(['ui:HI', Object.freeze([16, 80, 16])]),   // header bands, hover rows, raised buttons
  Object.freeze(['ui:LO', Object.freeze([0, 32, 0])]),     // wells, top/bottom bars, zebra rows
]);

/** U67: the four pitch-board colours the UI does not have (board-brands.js COLOURS); menu renderers only, after UI_RGB. */
export const BOARD_RGB = Object.freeze([['ad:blue', [16, 64, 176]], ['ad:yellow', [240, 208, 0]], ['ad:teal', [0, 144, 128]], ['ad:sky', [112, 192, 240]]].map((c) => Object.freeze(c)));
/** Board colour name → UI palette index (the board previews of the manager). */
export const BOARD_INK = Object.freeze({ white: 4, black: 3, red: 9, green: 7, grey: 8, orange: 5, brown: 6, wine: 10, blue: 15, yellow: 16, teal: 17, sky: 18 });

/**
 * Palette indices for drawing calls (font.js drawText / fillRect / plot take an index).
 * Short names follow the mockup kit (tools/ui-proposals/kit.js C table); long aliases too.
 */
export const UI = Object.freeze({
  GA: 0, GD: 1, GB: 2, K: 3, W: 4, OR: 5, BR: 6, P: 7, GR: 8, R: 9, DK: 10, Y: 11, CY: 12, HI: 13, LO: 14,
  GRASS: 0, BLACK: 3, WHITE: 4, ORANGE: 5, BROWN: 6, PANEL: 7, GREY: 8, RED: 9, DARK_RED: 10,
  YELLOW: 11, CYAN: 12, PANEL_HI: 13, PANEL_LO: 14,
});

/** Index → rgb of every colour the UI may draw (base 11 + U1/U2 + HI/LO): node PNG shots. */
export const PAL_NODE = Object.freeze([
  [112, 144, 0], [96, 144, 0], [144, 144, 0], [0, 0, 0], [240, 240, 240], [240, 112, 16], [160, 64, 0],
  [0, 48, 0], [144, 144, 144], [240, 0, 0], [112, 32, 16],
  [240, 224, 64], [64, 192, 240],
  [16, 80, 16], [0, 32, 0],
].map((c) => Object.freeze(c)));

const GREYS = [UI.W, UI.GR, UI.K];
const HUES = [UI.R, UI.OR, UI.Y, UI.GA, UI.CY];

/**
 * UI palette index for a club colour (badges, kit chips). Greys (max − min < 60) → white / grey /
 * black; saturated colours are brightened (max channel → 240) and matched to red, orange, yellow,
 * green or cyan, so navy and sky blue both read as the UI's blue. Pure, no allocation.
 */
export function nearestUI(rgb) {
  const r = rgb[0], g = rgb[1], b = rgb[2];
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const grey = mx - mn < 60;
  const k = grey || mx === 0 ? 1 : 240 / mx;
  const choices = grey ? GREYS : HUES;
  let best = choices[0], bd = Infinity;
  for (let i = 0; i < choices.length; i++) {
    const c = PAL_NODE[choices[i]];
    const dr = c[0] - r * k, dg = c[1] - g * k, db = c[2] - b * k;
    const d = dr * dr + dg * dg + db * db;
    if (d < bd) { bd = d; best = choices[i]; }
  }
  return best;
}

/** Ink that reads on a fill (black on the light fills, white otherwise). */
export function inkOn(fill) {
  return fill === UI.W || fill === UI.Y || fill === UI.CY || fill === UI.GB || fill === UI.GA || fill === UI.GD || fill === UI.OR || fill === UI.GR ? UI.K : UI.W;
}
