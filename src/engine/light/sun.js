// sun.js — the light model for ground shadows (SYNTHESIS §2.5, DESIGN.md §2).
//
// One sun. `L` points TOWARD the sun (x right, y down the screen, z up);
// render.json light.sunDir = (−0.55, −0.21, 1.0), i.e. from the upper-left
// of the screen at about 58° elevation. A point at height z casts its ground
// shadow where the ray AWAY from the sun meets z = 0:
//
//     ground = (x − Lx/Lz·z, y − Ly/Lz·z)  =  (x + 0.55·z, y + 0.21·z)  metres
//     in world px: (+0.55·SX, +0.21·SY) px per metre of height = (+3.89, +1.11)
//
// A 1.8 m head therefore lands +7 px right and +2 px down of the feet, which
// matches the ref. The ref's goal shadow is longer than that sun allows
// (critic-r1 §3.1): `goalShadowScale` (a number, or [sx, sy] per axis)
// scales the shadow offset of the goal casters only (frame + nets); players,
// ball and corner flags always use the true sun. The shipped value is fitted
// to the ref goal rows 239–254 (DECISIONS D-S3-2).
//
// Night mode hook (§2.5 "extensible"): the shadow mask is RGBA8, one channel
// per light. Channel 0 (R) is the sun. `lights(cfg)` returns the active light
// list; each extra light (a floodlight) gets channel 1..3 and its own
// projection (a point light: rays from the light position). The shadow pass
// draws every caster once per light into that light's channel; the pitch
// pass counts the covered channels (see passes/pitch.js). v1 ships the sun
// only (`light.night` absent or false).
//
// Pure math (presentation side, no GL, no allocation in the per-frame helpers).

import { SX, SY } from '../render/projection.js';

/** Max lights = mask channels (RGBA8). */
export const MAX_LIGHTS = 4;

/**
 * Build the sun model from render.json `light`.
 * @param {{ sunDir:number[], goalShadowScale?:number, goalNetShadowZScale?:number }} cfg
 */
export function createSun(cfg = {}) {
  const d = cfg.sunDir || [-0.55, -0.21, 1.0];
  const n = Math.hypot(d[0], d[1], d[2]) || 1;
  const L = [d[0] / n, d[1] / n, d[2] / n];
  const GS = new Float64Array(2);   // goalPerMetrePx scratch
  if (!(L[2] > 1e-6)) throw new Error('sun must be above the horizon (sunDir z > 0)');
  // ground offset per metre of height (metres and world px)
  const kx = -L[0] / L[2], ky = -L[1] / L[2];
  const sun = {
    /** Unit vector toward the sun. */
    dir: L,
    /** Ground offset per metre of height, metres: (+0.55, +0.21) for the default sun. */
    perMetre: [kx, ky],
    /** Ground offset per metre of height, world px: (kx·SX, ky·SY). */
    perMetrePx: [kx * SX, ky * SY],
    /** Critic knob: multiplies the goal casters' shadow offset; a number or [sx, sy] (default 1). */
    goalShadowScale: cfg.goalShadowScale ?? 1,
    /** Calibration knob: the net's shadow height relative to its screen height (default 1). */
    goalNetShadowZScale: cfg.goalNetShadowZScale ?? 1,
    channel: 0,

    /** Ground point (metres) of the shadow of (x, y, z). */
    shadowPoint(x, y, z, out = [0, 0]) { out[0] = x + kx * z; out[1] = y + ky * z; return out; },
    /** Ground point (world px, unrounded) of the shadow of (x, y, z) metres. */
    shadowPx(x, y, z, out = [0, 0]) { out[0] = SX * (x + kx * z); out[1] = SY * (y + ky * z); return out; },
    /** Shadow offset (world px) of a point `z` metres above its ground point. */
    offsetPx(z, out = [0, 0]) { out[0] = kx * SX * z; out[1] = ky * SY * z; return out; },
    /** Goal-caster offset per metre of height (world px), goalShadowScale applied. */
    goalPerMetrePx(out = [0, 0]) {
      // per-axis scale through a Float64Array: a number|array phi boxed 2 doubles per call (B3/match-view)
      const s = sun.goalShadowScale;
      if (typeof s === 'number') { GS[0] = s; GS[1] = s; } else { GS[0] = s[0]; GS[1] = s[1]; }
      out[0] = kx * SX * GS[0]; out[1] = ky * SY * GS[1]; return out;
    },
    /** Toon level of a surface normal N (unit, world axes): ambient + kd·max(N·L, 0). */
    lambert(nx, ny, nz, ambient = 0.35, kd = 0.75) {
      const d2 = nx * L[0] + ny * L[1] + nz * L[2];
      return ambient + kd * (d2 > 0 ? d2 : 0);
    },
    /** Raw N·L (signed), e.g. for the goal frame threshold (light.frameThreshold). */
    ndotl(nx, ny, nz) { return nx * L[0] + ny * L[1] + nz * L[2]; },
  };
  return sun;
}

/**
 * The sun direction in a screen-aligned view frame for impostors (ball):
 * x = screen right, y = screen DOWN, z = toward the viewer. The oblique view
 * looks along −(0, SZ, SY) (normalised), so screen-down is (0, SY, −SZ)/|·|
 * in world (y, z) and toward-viewer is (0, SZ, SY)/|·|.
 */
export function sunInScreenFrame(L, SYv = SY, SZv = 7.2, out = [0, 0, 0]) {
  const n = Math.hypot(SYv, SZv);
  const dy = SYv / n, dz = -SZv / n;      // screen-down in world (y, z)
  const vy = SZv / n, vz = SYv / n;       // toward the viewer in world (y, z)
  let x = L[0], y = L[1] * dy + L[2] * dz, z = L[1] * vy + L[2] * vz;
  const m = Math.hypot(x, y, z) || 1;
  out[0] = x / m; out[1] = y / m; out[2] = z / m;
  return out;
}

/**
 * Active lights for the shadow pass (night-mode hook). Day: [sun on channel 0].
 * Night (`light.night.enabled`): the sun is replaced by up to MAX_LIGHTS
 * floodlights { kind: 'point', pos: [x, y, z] metres, channel }. Each light
 * casts its own projected shadow into its own mask channel.
 */
export function lights(lightCfg = {}, sun = createSun(lightCfg)) {
  const night = lightCfg.night;
  if (!night || !night.enabled || !Array.isArray(night.floodlights) || night.floodlights.length === 0) {
    sun.channel = 0;
    return [{ kind: 'sun', channel: 0, sun }];
  }
  const max = Math.min(MAX_LIGHTS, (lightCfg.maxExtraLights ?? 3) + 1);
  return night.floodlights.slice(0, max).map((f, i) => ({ kind: 'point', channel: i, pos: f.pos_m.slice(0, 3) }));
}

/**
 * Ground shadow of (x, y, z) metres from a point light at P (metres), for
 * night mode: the ray from P through the point, continued to z = 0. Returns
 * false when the point is at or above the light (no ground shadow).
 */
export function pointLightShadow(P, x, y, z, out = [0, 0]) {
  const h = P[2] - z;
  if (h <= 1e-6) return false;
  const t = P[2] / h;                    // P + t·(Q − P) has z = 0
  out[0] = P[0] + t * (x - P[0]); out[1] = P[1] + t * (y - P[1]);
  return true;
}
