// loop.js — fixed-timestep main loop with render interpolation
// (Fiedler, "Fix Your Timestep"; SYNTHESIS §4.8, webgl.md §12.1).
//
//   const loop = createLoop({ step(dt, tick) {...}, render(alpha, frameDt) {...} });
//   loop.start();
//
// - step(dt, tick) runs at a fixed rate (default 60 Hz, dt = 1/60 s) zero or
//   more times per frame; `tick` is the index of the step being run.
// - render(alpha, frameDt) runs once per animation frame; alpha ∈ [0,1) is
//   how far real time is between the last two sim states (interpolate
//   positions; take discrete fields from the newer state).
// - Frame time is clamped (default 0.25 s) to avoid the spiral of death.
// - The sim pauses while the page is hidden (unless keepRunningHidden), and
//   can be paused explicitly. `speed` scales sim time (guest sync 0.98–1.02×,
//   slow-mo) without changing dt.
// - Clock and scheduler are injectable, so Node tests drive it with advance().
// - An exception in step/render does not silently freeze the game: the
//   real-time frame() catches it, records it in loop.error, calls
//   onError(err) and STOPS the loop (a half-applied sim step is not safe to
//   continue). Without onError the error is logged. advance()/stepN() (tests)
//   let exceptions propagate.

/**
 * @param {object} o
 * @param {(dt:number, tick:number)=>void} o.step
 * @param {(alpha:number, frameDt:number)=>void} [o.render]
 * @param {number} [o.hz=60]
 * @param {number} [o.maxFrame=0.25] seconds
 * @param {number} [o.maxStepsPerFrame=30] hard cap on catch-up steps
 * @param {()=>number} [o.now] ms clock (default performance.now)
 * @param {(cb:Function)=>any} [o.raf] scheduler (default requestAnimationFrame)
 * @param {(id:any)=>void} [o.caf]
 * @param {boolean} [o.keepRunningHidden=false]
 * @param {(err:any)=>void} [o.onError] called once when step/render throws in the RAF loop (the loop stops)
 */
export function createLoop(o) {
  const hz = o.hz ?? 60;
  const dt = 1 / hz;
  const maxFrame = o.maxFrame ?? 0.25;
  const maxSteps = o.maxStepsPerFrame ?? 30;
  const now = o.now ?? (() => performance.now());
  const raf = o.raf ?? ((cb) => requestAnimationFrame(cb));
  const caf = o.caf ?? ((id) => cancelAnimationFrame(id));
  const step = o.step, render = o.render ?? (() => {});

  let acc = 0, last = -1, rafId = null, running = false, paused = false;
  const stats = { tick: 0, frames: 0, steps: 0, lastFrameDt: 0, droppedTime: 0 };
  const api = {
    dt, hz, stats,
    /** Sim time multiplier (1 = real time). */
    speed: 1,
    get tick() { return stats.tick; },
    set tick(v) { stats.tick = v >>> 0; },
    get running() { return running; },
    get paused() { return paused; },
    /** The exception that stopped the real-time loop (null while healthy). */
    error: null,
    start() {
      if (running) return api;
      running = true; last = -1; acc = 0; api.error = null;
      rafId = raf(frame);
      return api;
    },
    stop() { running = false; if (rafId !== null) caf(rafId); rafId = null; return api; },
    pause() { paused = true; return api; },
    resume() { paused = false; last = -1; acc = 0; return api; },
    /** Run exactly n sim steps now (tests, bench, network catch-up). */
    stepN(n = 1) { for (let i = 0; i < n; i++) runStep(); return api; },
    /**
     * Advance the loop by `seconds` of real time as one frame (Node tests and
     * deterministic capture). Returns the number of sim steps run.
     */
    advance(seconds) { return doFrame(seconds); },
  };

  function runStep() { step(dt, stats.tick); stats.tick = (stats.tick + 1) >>> 0; stats.steps++; }

  function doFrame(ft) {
    if (ft > maxFrame) { stats.droppedTime += ft - maxFrame; ft = maxFrame; }
    if (ft < 0) ft = 0;
    stats.lastFrameDt = ft;
    let n = 0;
    if (!paused) {
      acc += ft * api.speed;
      while (acc >= dt && n < maxSteps) { runStep(); acc -= dt; n++; }
      if (n === maxSteps && acc >= dt) { stats.droppedTime += acc; acc = acc % dt; }
    }
    stats.frames++;
    render(paused ? 1 : acc / dt, ft);
    return n;
  }

  function frame() {
    if (!running) return;
    const t = now();
    const hidden = typeof document !== 'undefined' && document.hidden && !o.keepRunningHidden;
    const ft = last < 0 || hidden ? 0 : (t - last) / 1000;
    last = t;
    try {
      doFrame(ft);
    } catch (err) {
      api.error = err;
      api.stop();
      if (o.onError) o.onError(err); else console.error('[loop] stopped:', err);
      return;
    }
    rafId = raf(frame);
  }

  if (typeof document !== 'undefined' && !o.keepRunningHidden) {
    // Reset the frame clock when returning to the tab so no catch-up burst happens.
    document.addEventListener('visibilitychange', () => { last = -1; });
  }
  return api;
}
