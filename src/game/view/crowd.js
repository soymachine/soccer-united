// view/crowd.js — U96 (D-U96-5, owner: "drawings that start from the 3D models we have now, with other hair and colours, moving a
// little"): the people in the stands. The figures are the game's own characters: at the start of a match the characters pass draws
// one body in every facing, pose and haircut, and what it draws is kept as an atlas of PARTS (shirt, trousers, skin, hair, boots)
// instead of colours. The pitch pass (render/passes/pitch.js person) then dresses each spectator by his own hash.
//
//   const atlas = bakeCrowd(renderer, T);   // once per page, a few ms; null when the pass cannot draw it (the stands stay empty)
//   atlas = { data: Uint8Array(w * h), w, h }   texel 0 = nothing, else 1 + part * 4 + shade; part 5 = the dark line round him
// Cells: column = hair * FACES + facing (yaw step of 45 deg: 0 = +x, 2 = toward the viewer, 6 = away), row = pose.

import { createCharacterView } from './characters.js';

export const CROWD = Object.freeze({ W: 24, H: 38, FOOT: 35, FACES: 8, HAIRS: 3, POSES: 4 });
const HAIR = ['short', 'long', 'bald'];
// arms only (degrees, engine/anim/skeleton.js): hanging, hands in front, clapping, up in the air
const SH_L = 4, EL_L = 5, SH_R = 7, EL_R = 8, HEAD = 3;
const POSES = [
  { [SH_L]: [6, 8, 0], [EL_L]: [18, 0, 0], [SH_R]: [2, -8, 0], [EL_R]: [22, 0, 0] },
  { [SH_L]: [28, 10, 0], [EL_L]: [70, -20, 0], [SH_R]: [24, -10, 0], [EL_R]: [76, 20, 0], [HEAD]: [6, 0, 8] },
  { [SH_L]: [58, -6, 0], [EL_L]: [62, -22, 0], [SH_R]: [58, 6, 0], [EL_R]: [62, 22, 0] },
  { [SH_L]: [172, 16, 0], [EL_L]: [12, 0, 0], [SH_R]: [168, -20, 0], [EL_R]: [16, 0, 0], [HEAD]: [-10, 0, 0] },
];
const PARTS = ['shirt', 'shorts', 'skin', 'hair', 'boots'];
let kept = null;

export function bakeCrowd(renderer, T) {
  if (kept) return kept;
  const { W, H, FOOT, FACES, HAIRS } = CROWD, w = W * FACES * HAIRS, h = H * POSES.length, data = new Uint8Array(w * h);
  try {
    const pal = renderer.palette, gl = renderer.gl, cv = createCharacterView({ T, palette: pal }), ids = {}, part = new Int16Array(256).fill(-1);
    // a ramp per part (no new colours): the ramp number in the G-buffer says which part a pixel is
    PARTS.forEach((n, i) => { ids[n] = pal.hasRamp(`crowd:${n}`) ? pal.ramp(`crowd:${n}`) : pal.defineRamp(`crowd:${n}`, [0, 1, 2, 3]); part[ids[n]] = i; });
    const [fw, fh] = renderer.frameSize, m = 1, across = Math.floor(fw / W), rows = Math.floor(fh / H), batch = Math.min(across * rows, 24);
    if (batch < 1) return null;
    const jobs = [];
    for (let p = 0; p < POSES.length; p++) for (let k = 0; k < HAIRS; k++) for (let f = 0; f < FACES; f++) jobs.push([p, k, f]);
    const tw = fw + 2 * m, th = fh + 2 * m, px = new Uint8Array(tw * th * 4), rot = POSES.map((o) => { const r = new Float32Array(48); for (const j in o) r.set(o[j], j * 3); return r; });
    const cam = [400, 400], view = { camPx: cam, sun: T.render.light.sunDir, pitch: { markings: false, type: 'normal' }, goals: [], flags: false, characters: [], ball: null, hud: [], debugView: 'none', hudLayer: null };
    const draws = Array.from({ length: batch }, (_, i) => cv.createDraw(i));
    for (let at = 0; at < jobs.length; at += batch) {
      const set = jobs.slice(at, at + batch);
      view.characters = set.map(([p, k, f], i) => {
        const d = draws[i];
        d.objId = 40 + i; d.look.hairStyle = HAIR[k]; d.look.height = 1; d.armFree = true;
        d.ramps = { shirt: ids.shirt, shirt2: ids.shirt, shorts: ids.shorts, socks: ids.shorts, boots: ids.boots, skin: ids.skin, hair: ids.hair, glove: ids.skin };
        cv.pose(d, { face: f * Math.PI / 4, rot: rot[p], heightClass: 1, rootPx: [cam[0] + (i % across) * W + (W >> 1), cam[1] + Math.floor(i / across) * H + FOOT] });
        return d;
      });
      renderer.frame(view);
      renderer.targets.gbuf.bind();
      gl.readPixels(0, 0, tw, th, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, px);
      set.forEach(([p, k, f], i) => {
        const sx = m + (i % across) * W, sy = m + Math.floor(i / across) * H, ox = (k * FACES + f) * W, oy = p * H;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const o = ((th - 1 - (sy + y)) * tw + sx + x) * 4;
          if (px[o + 2] !== 40 + i) continue;                         // the grass
          const q = part[px[o]];
          data[(oy + y) * w + ox + x] = q < 0 ? 1 + 3 * 4 + 3 : 1 + q * 4 + Math.min(3, px[o + 1]);   // eyes: the darkest
        }
      });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // a dark line round each one, or neighbours in the same shirt melt together
    const at = (x, y, c) => (x < c * W || x >= (c + 1) * W ? 0 : data[y * w + x]), line = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (data[y * w + x]) continue;
      const c = (x / W) | 0, up = y % H > 0 ? at(x, y - 1, c) : 0, dn = y % H < H - 1 ? at(x, y + 1, c) : 0;
      if (at(x - 1, y, c) || at(x + 1, y, c) || up || dn) line.push(y * w + x);
    }
    for (const o of line) data[o] = 1 + 5 * 4;
    if (data.some((v) => v > 0)) kept = { data, w, h };
  } catch (e) { console.warn('crowd', e); }
  return kept;
}
