// critic-alloc.mjs — B1/physics-critic: steady-state heap allocation of the
// physics step. Run as a child: `node --expose-gc --min-semi-space-size=256
// --max-semi-space-size=256 critic-alloc.mjs <ball|movers>`. Warms up 100 000
// ticks (JIT settles), gc(), then measures heapUsed growth over 3 000 ticks
// with a semi-space big enough that no scavenge runs (gcs reported; a GC in
// the window would make the number an underestimate). Prints JSON.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PerformanceObserver } from 'node:perf_hooks';
import { makeTuning } from '../../src/game/tuning.js';
import { createMatch } from '../../src/game/state.js';
import { GOAL, CX, LENGTH } from '../../src/game/pitch.js';
import { makeBallParams, kickBall, applyAftertouch, createContacts } from '../../src/engine/physics/ball.js';
import { createGoals, stepBallTick } from '../../src/engine/physics/collide.js';
import { makeMoverParams, makeSeparationParams, stepMover, separateMovers } from '../../src/engine/physics/kinematic.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RAW = {};
for (const n of ['render', 'gameplay', 'ai', 'camera', 'anim']) RAW[n] = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tuning', `${n}.json`), 'utf8'));
const T = makeTuning(RAW), P = makeBallParams(T), G = createGoals(GOAL, CX, LENGTH), S = makeSeparationParams(T);
const st = createMatch({ seed: 5 }); const MP = st.players.map(() => makeMoverParams(T, 5)); const c = createContacts();
const mode = process.argv[2] || 'ball';

function tick(i) {
  if (mode === 'ball') {
    const b = st.ball;
    if (i % 60 === 0) { b.flags = 0; b.x = CX + ((i / 60) % 7 - 3); b.y = 12; b.z = 0; kickBall(b, ((i / 60) % 5 - 2) * 1.5, -28, 2 + (i / 60) % 3, 1, 3); }
    applyAftertouch(b, 1, 0.3, P, 1 / 60);
    stepBallTick(b, P, G, st.players, -1, 3, st, c);
  } else {
    for (let k = 0; k < 22; k++) stepMover(st.players[k], ((k * 7 + i) % 11) - 5, ((k * 3 + i) % 9) - 4, MP[k], 1 / 60);
    separateMovers(st.players, S, 1 / 60);
  }
}
// U65: 20 000 -> 100 000. V8 recompiles once in between (balls into the bigger net at 20 000; movers at 40 000 - 60 000,
// before U65 too) and allocates while it does; at 100 000 and 160 000 both modes stay under 7 B/tick.
for (let i = 0; i < 100000; i++) tick(i);
let gcs = 0; const obs = new PerformanceObserver((l) => { gcs += l.getEntries().length; }); obs.observe({ entryTypes: ['gc'] });
global.gc(); await new Promise((r) => setTimeout(r, 20)); gcs = 0;
const N = 3000, h0 = process.memoryUsage().heapUsed;
for (let i = 0; i < N; i++) tick(i);
const h1 = process.memoryUsage().heapUsed;
await new Promise((r) => setTimeout(r, 20)); obs.disconnect();
console.log(JSON.stringify({ mode, ticks: N, bytesPerTick: (h1 - h0) / N, gcs }));
