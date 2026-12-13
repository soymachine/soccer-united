// weather.js — render pass P1d 'particles' (U11, SYNTHESIS §4.4 optional particles slot):
// falling rain streaks, snowflakes and wind-blown specks over the whole frame, plus
// ball-landing splashes (wet: water, snow: powder, mud: clods), drawn procedurally
// into the G-buffer after the characters (so the resolve pass colours them from the
// palette and the HUD stays on top). One fullscreen draw, no particle buffers, no
// per-frame allocation; nothing at all is drawn when view.weather is absent or idle
// (kind 0 and no live splash), so the default frame is unchanged.
//
// view.weather (game/view/weather.js) = {
//   kind: 0 none | 1 rain | 2 snow | 3 wind specks,  density 0..1,
//   time (presentation frames; its own clock, not the sim), drift [px/frame x, y] (wind),
//   rampRain, rampFlake (ramp ids; level 0 = main colour, 1 = dim),
//   splash: Float32Array(4 × 8) [world px x, world px y, age frames (<0 = off), kind 1 water / 2 snow / 3 mud],
//   rampSplash: [water, snow, mud] ramp ids
// }
// The pattern lives in world px (+ the time offset), so it scrolls with the pitch when the
// camera moves and never swims; the integer hash gives the same picture on every GPU.

import { createProgram } from '../../gl/program.js';
import '../gbuffer.js';

const N_SPLASH = 8;
const NO_SPLASH = new Float32Array(4 * N_SPLASH).fill(-1);

const FS = `
#include "gbuffer"
uniform ivec2 uCam;
uniform int uTargetH;
uniform int uKind;
uniform float uDensity;
uniform float uTime;
uniform vec2 uDrift;
uniform int uRampMain;
uniform ivec3 uRampSplash;
uniform vec4 uSplash[${N_SPLASH}];
out uvec4 oG;

uint ihash(ivec2 q) {
  uvec2 p = uvec2(q + ivec2(1 << 20));
  uint h = p.x * 374761393u + p.y * 668265263u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return h ^ (h >> 16);
}
float h01(ivec2 q) { return float(ihash(q) & 65535u) / 65535.0; }

// rain: lanes along the streak direction (sheared by the wind), one drop per lane period
int rain(vec2 p, int layer, float speed, float len, float period) {
  float slope = uDrift.x / max(uDrift.y + speed, 1.0);
  float u = p.x - slope * p.y;
  float lane = floor(u / 3.0);
  ivec2 li = ivec2(int(lane), layer * 911);
  float h = h01(li);
  if (h > uDensity) return -1;
  if (int(floor(u)) - int(lane) * 3 != int(h01(li + ivec2(7, 3)) * 3.0)) return -1;
  float y = p.y - uTime * speed + h01(li + ivec2(1, 5)) * period;
  float m = y - period * floor(y / period);
  if (m >= len) return -1;
  return m > len - 1.5 ? 0 : 1;                 // the leading end is the bright pixel
}
// snow: one flake per cell (some cells empty), swaying, drifting with the wind
int flake(vec2 p, int layer, float cell, float fall, int size) {
  vec2 q = p + vec2(-uDrift.x * uTime, -fall * uTime);
  ivec2 c = ivec2(floor(q / cell));
  ivec2 ci = c + ivec2(layer * 577, layer * 313);
  float h = h01(ci);
  if (h > uDensity) return -1;
  float sway = sin(uTime * 0.05 + h * 6.283) * 2.0;
  vec2 f = vec2(c) * cell + vec2(1.0 + h01(ci + ivec2(3, 1)) * (cell - 3.0) + sway, 1.0 + h01(ci + ivec2(1, 9)) * (cell - 3.0));
  vec2 d = floor(q) - floor(f);
  if (size == 1) return (d.x == 0.0 && d.y == 0.0) ? 0 : -1;
  if (d.x >= 0.0 && d.x <= 1.0 && d.y >= 0.0 && d.y <= 1.0) return (d.x + d.y < 1.5) ? 0 : 1;
  return -1;
}
// wind specks: short horizontal dashes racing with the wind
int speck(vec2 p) {
  vec2 q = p - uDrift * uTime * 6.0;
  ivec2 c = ivec2(floor(q / vec2(24.0, 9.0)));
  float h = h01(c + ivec2(17, 23));
  if (h > uDensity) return -1;
  vec2 f = vec2(c) * vec2(24.0, 9.0) + vec2(h01(c) * 20.0, h01(c + ivec2(2, 2)) * 7.0);
  vec2 d = floor(q) - floor(f);
  vec2 dir = normalize(uDrift + vec2(1e-4, 0.0));
  float along = d.x * dir.x + d.y * dir.y, side = abs(d.x * dir.y - d.y * dir.x);
  return (side < 0.5 && along >= 0.0 && along < 3.0) ? (along < 1.0 ? 0 : 1) : -1;
}

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec2 w = vec2(targetToWorld(t, uTargetH, uCam)) + 0.5;
  // splashes first (they sit on the ground under the falling weather)
  for (int i = 0; i < ${N_SPLASH}; i++) {
    vec4 s = uSplash[i];
    if (s.z < 0.0) continue;
    vec2 d = w - s.xy;
    if (abs(d.x) > 14.0 || abs(d.y) > 14.0) continue;
    float a = s.z;                                  // age (frames), 0..24
    float r = 1.5 + a * 0.45;
    // 8 droplets thrown out on a flattened ring, rising then falling (arc in screen y)
    for (int k = 0; k < 8; k++) {
      float ang = float(k) * 0.7854 + 0.4;
      vec2 o = vec2(cos(ang), sin(ang) * 0.55) * r;
      o.y -= (a * 0.55 - a * a * 0.022) * (s.w == 2.0 ? 0.6 : 1.0);
      if (abs(d.x - o.x) < 0.5 && abs(d.y - o.y) < 0.5) {
        int rs = s.w == 1.0 ? uRampSplash.x : s.w == 2.0 ? uRampSplash.y : uRampSplash.z;
        oG = uvec4(uint(rs), a < 10.0 ? 0u : 1u, 0u, 0u);
        return;
      }
    }
  }
  int lv = -1;
  if (uKind == 1) {
    lv = rain(w, 0, 5.0, 5.0, 60.0);                // near, fast (U14: shorter, sparser)
    if (lv < 0) lv = rain(w + vec2(1.0, 0.0), 1, 3.5, 3.0, 48.0);   // far, slower, short
    if (lv == 1 && uDensity < 0.3) lv = -1;         // very light rain: heads only (U14: was < 0.5)
  } else if (uKind == 2) {
    lv = flake(w, 0, 13.0, 0.55, 2);
    if (lv < 0) lv = flake(w, 1, 9.0, 0.32, 1);
  } else if (uKind == 3) {
    lv = speck(w);
  }
  if (lv < 0) discard;
  oG = uvec4(uint(uRampMain), uint(lv), 0u, 0u);
}`;

export function createWeatherPass(glc, { margin = 1 } = {}) {
  const gl = glc.gl;
  const prog = createProgram(glc, { name: 'weather', fs: FS, defines: { MARGIN: margin } });
  return {
    name: 'particles',
    draw(fc) {
      const { view, targets } = fc;
      const W = view.weather;
      if (!W) return;
      let live = false;
      const sp = W.splash;
      if (sp) for (let i = 0; i < N_SPLASH; i++) if (sp[i * 4 + 2] >= 0) { live = true; break; }
      if (!W.kind && !live) return;
      prog.use();
      const u = prog.u;
      gl.uniform2i(u.uCam, view.camPx[0], view.camPx[1]);
      gl.uniform1i(u.uTargetH, targets.gbuf.h);
      gl.uniform1i(u.uKind, W.kind | 0);
      gl.uniform1f(u.uDensity, W.density || 0);
      gl.uniform1f(u.uTime, W.time || 0);
      gl.uniform2f(u.uDrift, W.drift ? W.drift[0] : 0, W.drift ? W.drift[1] : 0);
      gl.uniform1i(u.uRampMain, W.rampMain | 0);
      gl.uniform3i(u.uRampSplash, W.rampSplash ? W.rampSplash[0] : 0, W.rampSplash ? W.rampSplash[1] : 0, W.rampSplash ? W.rampSplash[2] : 0);
      gl.uniform4fv(u.uSplash, sp || NO_SPLASH);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      fc.drawFullscreen();
      gl.depthMask(true);
    },
    dispose() { prog.dispose(); },
  };
}
