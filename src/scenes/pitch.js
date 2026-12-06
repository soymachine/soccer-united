// pitch.js (scene) — `?scene=pitch`: the S1 renderer showing only the pitch,
// scrollable with the arrow keys (Shift = fast). The camera is a float in
// world px, clamped to the §2.8 view limits, and snapped to integer px
// (round) for rendering, so the grass and lines move as rigid pixel blocks.
//
// Query params:
//   ?cam=x,y      initial camera (world px of screen (0,0)); default = the ref
//                 frame's camera (73, 315)
//   ?view=<name>  debug view: none|ramp|level|mask|depth|ids|grid
//   ?markings=0   grass only
// Keys: arrows scroll, V cycles the debug view, M toggles markings.
// QA: __SU.scene.setCam(x, y) jumps the camera; __SU.renderer.readLowRes().

import { PX } from '../game/pitch.js';
import { DEBUG_VIEWS } from '../engine/render/passes/resolve.js';

export async function create(ctx) {
  const { renderer, T, params, FRAME_W, FRAME_H } = ctx;
  const C = T.camera.clampMargin_px;
  const lim = {
    x0: -C.side, x1: PX.width + C.side - (FRAME_W - 1),
    y0: -C.top, y1: PX.length + C.bottom - (FRAME_H - 1),
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const cam = { x: 73, y: 315, px: 0, py: 0 };   // current and previous (for interpolation)
  if (params.raw.cam) {
    const [x, y] = params.raw.cam.split(',').map(Number);
    if (Number.isFinite(x) && Number.isFinite(y)) { cam.x = x; cam.y = y; }
  }
  cam.x = clamp(cam.x, lim.x0, lim.x1); cam.y = clamp(cam.y, lim.y0, lim.y1);
  cam.px = cam.x; cam.py = cam.y;

  const view = {
    camPx: [Math.round(cam.x), Math.round(cam.y)],
    sun: T.render.light.sunDir,
    pitch: { tileOffset: PX.grassTileOffset, markings: params.raw.markings !== '0', type: 'normal' },
    goals: [], characters: [], ball: null, hud: [],
    debugView: DEBUG_VIEWS.includes(params.raw.view) ? params.raw.view : 'none',
  };

  const keys = new Set();
  const onDown = (e) => {
    if (e.key.startsWith('Arrow')) { keys.add(e.key); e.preventDefault(); }
    else if (e.key === 'Shift') keys.add('Shift');
    else if (e.key === 'v' || e.key === 'V') view.debugView = DEBUG_VIEWS[(DEBUG_VIEWS.indexOf(view.debugView) + 1) % DEBUG_VIEWS.length];
    else if (e.key === 'm' || e.key === 'M') view.pitch.markings = !view.pitch.markings;
  };
  const onUp = (e) => keys.delete(e.key.startsWith('Arrow') ? e.key : e.key === 'Shift' ? 'Shift' : '');
  const onBlur = () => keys.clear();
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', onBlur);

  return {
    view, cam, limits: lim,
    /** Jump the camera (no interpolation). */
    setCam(x, y) {
      cam.x = cam.px = clamp(x, lim.x0, lim.x1); cam.y = cam.py = clamp(y, lim.y0, lim.y1);
      view.camPx[0] = Math.round(cam.x); view.camPx[1] = Math.round(cam.y);
    },
    step(dt) {
      cam.px = cam.x; cam.py = cam.y;
      const v = keys.has('Shift') ? 720 : 240;   // px/s
      const dx = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
      const dy = (keys.has('ArrowDown') ? 1 : 0) - (keys.has('ArrowUp') ? 1 : 0);
      cam.x = clamp(cam.x + dx * v * dt, lim.x0, lim.x1);
      cam.y = clamp(cam.y + dy * v * dt, lim.y0, lim.y1);
    },
    render(alpha) {
      // Interpolate, then snap to the integer grid (§2.8 LOCK integer snapping).
      view.camPx[0] = Math.round(cam.px + (cam.x - cam.px) * alpha);
      view.camPx[1] = Math.round(cam.py + (cam.y - cam.py) * alpha);
      renderer.frame(view);
    },
    dispose() {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    },
  };
}
