// palette.js — the per-match palette and the ramp table (SYNTHESIS §2.1,
// webgl.md §4.2: index-first pipeline).
//
// Every material writes (rampId, level) into the G-buffer; the resolve pass
// looks the colour up in the ramp texture, so the output can only contain
// palette colours. A ramp is 4 palette indices, one per light level:
//   level 0..3 → ramp[level]           (stepped; the default)
//   flagged DITHER: G holds a continuous 0..255 level, resolve Bayer-dithers
//   between adjacent steps (net shadow, wet pitch, floodlight pools).
//
//   const pal = createPalette(T.render.palette);        // base 11 colours
//   const red = pal.add('kitRed', [240, 0, 0]);         // dedupes, enforces q12 + cap
//   const r = pal.defineRamp('shirt:red', [10, 10, red, red]);
//   pal.ramp('grass:normal')  → ramp id
//   pal.rampTexels()          → Uint8Array(4 × N × 4): RGB + palette index in A
//
// Pure data (no GL); renderer.js uploads rampTexels() whenever `version` changes.
//
// U11 grade (weather light: overcast, rain, storm, snowfall): pal.setGrade([mr, mg, mb, ar, ag, ab])
// remaps every colour c → round((c·m + a) / gridStep)·gridStep (clamped) in the RAMP TABLE only,
// like a 90s palette fade: the frame still has ≤ maxEntries colours, all on the 12-bit grid
// (pal.gradedColour(i) gives them); the HUD layer keeps the ungraded colours. null = no grade.

/** Ramp ids are stored in an 8-bit G-buffer channel. */
export const MAX_RAMPS = 256;
export const RAMP_LEVELS = 4;

/**
 * Built-in ramps (palette indices of the base 11). Ids are assigned in this
 * order, so they are stable: 0 void, 1 grass:normal, 2 shadow, 3 line.
 *  - void:   cleared G-buffer (never visible in a correct frame; black)
 *  - grass:  level = TILE64 index (0 grassA, 1 grassDark, 2 grassB); level 3 = shadow
 *  - shadow: flat index 7 for every level (§2.5: shadows replace the ground colour)
 *  - line:   level 0 white (lines, spot plus), level 1 grey (spot corners, "shaded white")
 */
export const STD_RAMPS = [
  ['void', [3, 3, 3, 3]],
  ['grass:normal', [0, 1, 2, 7]],
  ['shadow', [7, 7, 7, 7]],
  ['line', [4, 8, 4, 4]],
];
export const RAMP = Object.freeze({ VOID: 0, GRASS: 1, SHADOW: 2, LINE: 3 });

/** True if every channel is n·step (the 12-bit Amiga grid, §2.1). */
export const onGrid = (rgb, step = 16) => rgb.every((c) => Number.isInteger(c) && c >= 0 && c <= 255 && c % step === 0);

/**
 * @param {{ base:number[][], names?:string[], maxEntries?:number, gridStep?:number }} cfg  render.json palette block
 */
export function createPalette(cfg) {
  const colours = [];           // [r,g,b] per palette index
  const names = [];
  const byKey = new Map();      // 'r,g,b' → index
  const ramps = [];             // [i0,i1,i2,i3]
  const rampIds = new Map();    // name → id
  const noGrade = [];           // U11: per ramp, true = never graded ('wx:*' weather particles stay bright)
  const maxEntries = cfg.maxEntries ?? 48;
  const step = cfg.gridStep ?? 16;

  const pal = {
    /** Bumped on every change; the renderer re-uploads when it differs. */
    version: 0,
    get size() { return colours.length; },
    get rampCount() { return ramps.length; },
    colours, names,

    /** Add (or find) a colour; returns its palette index. */
    add(name, rgb) {
      const key = rgb.join(',');
      if (byKey.has(key)) return byKey.get(key);
      if (!onGrid(rgb, step)) throw new Error(`palette colour ${name} ${key} is off the ${step}-step grid`);
      if (colours.length >= maxEntries) throw new Error(`palette full (${maxEntries})`);
      colours.push([rgb[0], rgb[1], rgb[2]]); names.push(name);
      byKey.set(key, colours.length - 1);
      pal.version++;
      return colours.length - 1;
    },
    indexOf(rgb) { return byKey.get(rgb.join(',')) ?? -1; },
    /** U11: current grade [mr, mg, mb, ar, ag, ab] or null. */
    grade: null,
    setGrade(g) {
      const ng = g ? [g[0], g[1], g[2], g[3] ?? 0, g[4] ?? 0, g[5] ?? 0] : null;
      if (String(ng) === String(pal.grade)) return;
      pal.grade = ng; pal.version++;
    },
    /** U11: the frame colour of palette index i (its colour through the grade). */
    gradedColour(i, out = [0, 0, 0]) {
      const c = colours[i], g = pal.grade;
      for (let k = 0; k < 3; k++) {
        if (!g) { out[k] = c[k]; continue; }
        const v = Math.round((c[k] * g[k] + g[k + 3]) / step) * step;
        out[k] = v < 0 ? 0 : v > 240 ? 240 : v;
      }
      return out;
    },
    /** U11: index of the nearest existing colour (squared RGB distance). */
    nearest(rgb) {
      let best = 0, bd = Infinity;
      for (let i = 0; i < colours.length; i++) {
        const c = colours[i], d = (c[0] - rgb[0]) ** 2 + (c[1] - rgb[1]) ** 2 + (c[2] - rgb[2]) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      return best;
    },

    /** Define (or redefine) a named ramp of 1–4 palette indices; returns its id. */
    defineRamp(name, idx) {
      const r = [0, 1, 2, 3].map((i) => idx[Math.min(i, idx.length - 1)]);
      for (const i of r) if (!(i >= 0 && i < colours.length)) throw new Error(`ramp ${name}: bad palette index ${i}`);
      let id = rampIds.get(name);
      if (id === undefined) {
        if (ramps.length >= MAX_RAMPS) throw new Error('ramp table full');
        id = ramps.length; ramps.push(r); rampIds.set(name, id); noGrade.push(name.startsWith('wx:'));
      } else ramps[id] = r;
      pal.version++;
      return id;
    },
    ramp(name) {
      const id = rampIds.get(name);
      if (id === undefined) throw new Error(`unknown ramp '${name}'`);
      return id;
    },
    hasRamp(name) { return rampIds.has(name); },
    rampEntries(id) { return ramps[id]; },

    /** RGBA8 texels, 4 wide × rampCount high: RGB of the colour, A = palette index. */
    rampTexels(out) {
      const n = ramps.length * RAMP_LEVELS * 4;
      const t = out && out.length >= n ? out : new Uint8Array(n);
      const gc = pal.grade ? [0, 0, 0] : null;
      for (let r = 0; r < ramps.length; r++) {
        for (let l = 0; l < RAMP_LEVELS; l++) {
          const pi = ramps[r][l], c = gc && !noGrade[r] ? pal.gradedColour(pi, gc) : colours[pi], o = (r * RAMP_LEVELS + l) * 4;
          t[o] = c[0]; t[o + 1] = c[1]; t[o + 2] = c[2]; t[o + 3] = pi;
        }
      }
      return t;
    },
  };

  cfg.base.forEach((rgb, i) => pal.add(cfg.names?.[i] ?? `base${i}`, rgb));
  for (const [name, idx] of STD_RAMPS) pal.defineRamp(name, idx);
  return pal;
}
