// U2 (D-U2-front-2): camera in a variable frame — setView keeps the centre, the
// clamp box follows the view, a view wider/taller than pitch + margins is
// centred on the pitch, and every pitch preset × frame size stays inside it in play.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { matchSetup } from '../src/game/teams.js';
import { createMatch } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { createCamera } from '../src/game/camera.js';
import { PX, PITCH_PRESETS, setPitchScale, PROFILES } from '../src/game/pitch.js';

const { T, teams } = loadData();
const FRAMES = [[320, 256], [960, 540], [320, 180], [234, 507], [844, 390]];

test('setView keeps the view centre and recomputes the clamp box', () => {
  setPitchScale(PROFILES.default.pitchScale);
  const st = createMatch(matchSetup(teams, { seed: 3, humans: [null, null] }));
  const cam = createCamera(T);
  cam.reset(st);
  const out = [0, 0];
  cam.snap(1, out);
  const c0 = [out[0] + 160, out[1] + 128];
  assert.equal(cam.setView(480, 270), true);
  assert.equal(cam.setView(480, 270), false);
  cam.snap(1, out);
  assert.ok(Math.abs(out[0] + 240 - c0[0]) <= 1 && Math.abs(out[1] + 135 - c0[1]) <= 1);
  assert.equal(cam.lim.x1, Math.ceil(PX.width + T.camera.clampMargin_px.side - 479));
});

test('every pitch preset × frame: the camera stays in its box; oversized views are centred', () => {
  for (const p of PITCH_PRESETS) {
    for (const [w, h] of FRAMES) {
      const st = createMatch(matchSetup(teams, { seed: 5, humans: [null, null], pitchScale: p.pitchScale }));
      const sim = createSim(T), cam = createCamera(T, { w, h });
      cam.reset(st);
      const out = [0, 0];
      for (let i = 0; i < 1200; i++) {
        sim.step(st, [null, null]); cam.update(st, 1 / 60); cam.snap(1, out);
        assert.ok(out[0] >= cam.lim.x0 && out[0] <= cam.lim.x1 && out[1] >= cam.lim.y0 && out[1] <= cam.lim.y1, `${p.id} ${w}x${h} tick ${i}`);
      }
      const M = T.camera.clampMargin_px;
      if (w > PX.width + 2 * M.side) assert.equal(cam.lim.x0, Math.round((PX.width - (w - 1)) / 2), `${p.id} ${w} centred x`);
    }
  }
  setPitchScale(PROFILES.default.pitchScale);
});
