// context.js — WebGL2 context wrapper: creation, capability probe, and a
// resource registry that rebuilds every GL object after a context loss.
//
// Every GL object the engine owns (programs, textures, render targets, VAOs,
// queries) is created through `glc.resource({ create, destroy })`. The
// registry keeps the `create` closures; when the browser restores a lost
// context, they are re-run in registration order, so render code never holds
// stale handles as long as it reads them through the resource object
// (`res.value`) or the wrapper objects in program.js / target.js.
//
//   const glc = createGLContext(canvas);          // null when WebGL2 is missing
//   const tex = glc.resource({ create: (gl) => gl.createTexture(), destroy: (gl, t) => gl.deleteTexture(t) });
//   tex.value                                      // current WebGLTexture
//   glc.onRestore(() => { ... });                  // extra hooks after rebuild
//   glc.lost                                       // true between lost and restored
//   glc.failed                                     // true when a restore could not rebuild everything
//   glc.onError((err, phase) => { ... });          // restore failures (phase 'restore')
//
// A restore that throws in a create() (e.g. a shader compile on a flaky,
// just-restored driver) does not abort the rebuild: every other resource is
// still re-created, failures are collected, `glc.failed` is set (so the
// renderer stays a no-op) and the error goes to the onError hooks (or the
// console when none is registered). Restore hooks only run after a clean
// rebuild. The next successful restore clears `failed`.
//
// SYNTHESIS §4.2 (gl/context.js), webgl.md §14 (robustness).

/** Context attributes from webgl.md §3.1: all 3D work happens in low-res targets. */
export const DEFAULT_ATTRIBS = Object.freeze({
  antialias: false, alpha: false, depth: false, stencil: false,
  premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance',
});

/**
 * Create (or wrap) a WebGL2 context.
 * @param {HTMLCanvasElement|OffscreenCanvas} canvas
 * @param {{ gl?: WebGL2RenderingContext, attribs?: object }} [opts]  pass `gl` to wrap an existing context
 * @returns {GLContext|null} null if WebGL2 is unavailable
 */
export function createGLContext(canvas, opts = {}) {
  const gl = opts.gl || canvas.getContext('webgl2', { ...DEFAULT_ATTRIBS, ...(opts.attribs || {}) });
  if (!gl) return null;

  /** @type {Array<{create:Function, destroy?:Function, value:any, name?:string}>} */
  const resources = [];
  const restoreHooks = [];
  const lostHooks = [];
  const errorHooks = [];
  const loseExt = gl.getExtension('WEBGL_lose_context');

  const glc = {
    gl, canvas,
    caps: probeCaps(gl),
    lost: false,
    /** True when the last restore failed to rebuild at least one resource (render nothing). */
    failed: false,
    /** Errors from the last restore: [{ name, error }]. */
    restoreErrors: [],
    /** Number of times the context has been restored (handy for tests). */
    restoreCount: 0,

    /**
     * Register a GL resource. `create(gl)` returns the GL object (or any value)
     * and is called now and again after every context restore.
     * @returns {{ value:any, name?:string, dispose():void }}
     */
    resource({ create, destroy, name }) {
      const r = { create, destroy, name, value: glc.lost ? null : create(gl), dispose() {
        const i = resources.indexOf(r);
        if (i >= 0) resources.splice(i, 1);
        if (r.value != null && r.destroy && !glc.lost) r.destroy(gl, r.value);
        r.value = null;
      } };
      resources.push(r);
      return r;
    },

    /** Hook run after all resources were re-created on restore. */
    onRestore(fn) { restoreHooks.push(fn); return () => remove(restoreHooks, fn); },
    /** Hook run when the context is lost (stop issuing GL calls). */
    onLost(fn) { lostHooks.push(fn); return () => remove(lostHooks, fn); },
    /** Hook for restore failures: fn(error, phase). */
    onError(fn) { errorHooks.push(fn); return () => remove(errorHooks, fn); },

    /** Number of registered resources (diagnostics). */
    get resourceCount() { return resources.length; },

    /**
     * For tests: simulate loss/restore through WEBGL_lose_context, if present.
     * The extension object must be fetched BEFORE the loss (getExtension
     * returns null on a lost context), so it is cached here.
     */
    debugLoseContext() { loseExt?.loseContext(); },
    debugRestoreContext() { loseExt?.restoreContext(); },

    /** Remove the event listeners and destroy every resource. */
    dispose() {
      canvas.removeEventListener?.('webglcontextlost', onLostEvt);
      canvas.removeEventListener?.('webglcontextrestored', onRestoredEvt);
      for (let i = resources.length - 1; i >= 0; i--) resources[i].dispose();
      restoreHooks.length = 0; lostHooks.length = 0; errorHooks.length = 0;
    },
  };

  function onLostEvt(e) {
    e.preventDefault(); // required, otherwise the browser never restores the context
    glc.lost = true;
    for (const r of resources) r.value = null;  // handles are dead; never delete them
    for (const fn of lostHooks) fn();
  }
  function report(err, phase) {
    if (errorHooks.length === 0) console.error(`[gl/context] ${phase}:`, err);
    for (const fn of errorHooks) { try { fn(err, phase); } catch (e) { console.error(e); } }
  }
  function onRestoredEvt() {
    glc.lost = false;
    const errors = [];
    try { glc.caps = probeCaps(gl); } catch (e) { errors.push({ name: 'caps', error: e }); }
    for (const r of resources) {
      try { r.value = r.create(gl); } catch (e) { r.value = null; errors.push({ name: r.name || 'resource', error: e }); }
    }
    glc.restoreCount++;
    glc.restoreErrors = errors;
    glc.failed = errors.length > 0;
    if (glc.failed) {
      const err = new Error(`WebGL context restore failed for ${errors.length} resource(s): ` +
        errors.map((x) => `${x.name}: ${x.error?.message || x.error}`).join('; '));
      report(err, 'restore');
      return;
    }
    for (const fn of restoreHooks) {
      try { fn(); } catch (e) { glc.failed = true; report(e, 'restore'); }
    }
  }
  canvas.addEventListener?.('webglcontextlost', onLostEvt, false);
  canvas.addEventListener?.('webglcontextrestored', onRestoredEvt, false);

  return glc;
}

function remove(arr, v) { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); }

/** Extension and limit probe. Extensions are re-fetched after a restore. */
function probeCaps(gl) {
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  return {
    timerQuery: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'),
    colorBufferFloat: !!gl.getExtension('EXT_color_buffer_float'),
    loseContext: !!gl.getExtension('WEBGL_lose_context'),
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    maxFragmentUniformVectors: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
    renderer: String(renderer || ''),
    /** Software rasteriser (SwiftShader/llvmpipe): perf numbers are relative only. */
    software: /swiftshader|llvmpipe|software/i.test(String(renderer || '')),
  };
}
