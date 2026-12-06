// timer.js — per-pass GPU timing with EXT_disjoint_timer_query_webgl2
// (webgl.md §15). Results arrive 1–3 frames later and are smoothed per label.
// A silent no-op when the extension is missing (Firefox, some mobiles) or the
// timer is disabled, so callers never branch.
//
//   const timer = createGpuTimer(glc, { enabled: params.debug || params.bench });
//   timer.collect();               // once per frame, before begin()s
//   timer.begin('pitch'); ...draw...; timer.end();
//   timer.ms.pitch                 // smoothed GPU ms (undefined until a result arrives)
//   timer.enabled = false;         // stop timing (pending queries are dropped)
//   timer.dispose();               // delete every query
//
// Zero steady-state allocation: a fixed pool of `capacity` records
// { label, q } is built on first enable; queries are glc.resource()s, so they
// are deleted by dispose() and re-created after a context restore. Pending
// queries are a ring of record indices (Int16Array).
// Only one TIME_ELAPSED query can be active at a time, so passes are timed
// sequentially (begin/end must not nest). Timing is OFF by default: enable it
// for ?debug / ?bench only (reading query results costs a little per frame).

export function createGpuTimer(glc, { smoothing = 0.1, capacity = 48, enabled = false } = {}) {
  const gl = glc.gl;
  let ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let on = false;
  /** @type {Array<{label:string, res:{value:WebGLQuery|null, dispose():void}}>} */
  let recs = null;
  const free = new Int16Array(capacity);   // stack of free record indices
  let nFree = 0;
  const pending = new Int16Array(capacity); // FIFO of record indices with a query in flight
  let nPending = 0;
  let active = -1;
  const ms = {};        // label → smoothed ms

  function resetPool() {
    nFree = 0; nPending = 0; active = -1;
    if (recs) for (let i = recs.length - 1; i >= 0; i--) free[nFree++] = i;
  }
  function buildPool() {
    if (recs) return;
    recs = [];
    for (let i = 0; i < capacity; i++) {
      recs.push({
        label: '',
        res: glc.resource({ name: 'timerQuery', create: (g) => g.createQuery(), destroy: (g, q) => g.deleteQuery(q) }),
      });
    }
    resetPool();
  }

  // In-flight queries die with the context; the resources re-create them on restore.
  const offLost = glc.onLost(() => resetPool());
  const offRestore = glc.onRestore(() => {
    ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (on && ext) buildPool();
    resetPool();
  });

  const timer = {
    get available() { return !!ext && on; },
    get supported() { return !!ext; },
    get enabled() { return on; },
    set enabled(v) {
      v = !!v;
      if (v === on) return;
      on = v;
      if (on && ext) buildPool();
      else if (!on && recs) {
        if (active >= 0 && !glc.lost) gl.endQuery(ext.TIME_ELAPSED_EXT);
        resetPool();   // results in flight are simply ignored
      }
    },
    ms,
    begin(label) {
      if (!on || !ext || active >= 0 || glc.lost || nFree === 0) return;
      const i = free[--nFree], r = recs[i];
      gl.beginQuery(ext.TIME_ELAPSED_EXT, r.res.value);
      r.label = label;
      active = i;
    },
    end() {
      if (active < 0) return;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      pending[nPending++] = active;
      active = -1;
    },
    /** Harvest finished queries (call once per frame, outside begin/end). */
    collect() {
      if (!on || !ext || glc.lost || nPending === 0) return;
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
      let w = 0;
      for (let k = 0; k < nPending; k++) {
        const i = pending[k], r = recs[i], q = r.res.value;
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) { pending[w++] = i; continue; }
        if (!disjoint) {
          const v = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
          const old = ms[r.label];
          ms[r.label] = old === undefined ? v : old + (v - old) * smoothing;
        }
        free[nFree++] = i;
      }
      nPending = w;
    },
    /** Delete every query (pooled and in flight) and unhook from the context. */
    dispose() {
      if (active >= 0 && !glc.lost && ext) gl.endQuery(ext.TIME_ELAPSED_EXT);
      if (recs) for (const r of recs) r.res.dispose();
      recs = null; nFree = 0; nPending = 0; active = -1; on = false;
      offLost(); offRestore();
    },
  };
  timer.enabled = enabled;
  return timer;
}
