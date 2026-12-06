// target.js — render targets (FBO + colour texture [+ depth]), data textures
// and the attributeless-draw VAO. All are GL resources (gl/context.js), so
// they come back after a context loss; data textures re-upload their last
// CPU copy on restore.
//
//   const rt = createTarget(glc, { name: 'gbuf', w: 322, h: 258, color: 'rgba8ui', depth: 'texture' });
//   rt.bind();            // framebuffer + viewport (0,0,w,h)
//   rt.color / rt.depth   // WebGLTexture (current handles)
//   const dt = createDataTexture(glc, { w: 4, h: 64, format: 'rgba8', data });
//   dt.update(data);      // keeps the CPU copy for restore
//   const vao = createEmptyVAO(glc); gl.bindVertexArray(vao.value); gl.drawArrays(gl.TRIANGLES, 0, 3);
//
// SYNTHESIS §4.2 (gl/target.js): colour RGBA8 / R8 / RGBA8UI + depth24.

/** Internal format table: name → [internalFormat, format, type, isInteger]. */
function formatOf(gl, name) {
  switch (name) {
    case 'rgba8': return [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, false];
    case 'r8': return [gl.R8, gl.RED, gl.UNSIGNED_BYTE, false];
    case 'rgba8ui': return [gl.RGBA8UI, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, true];
    case 'r8ui': return [gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, true];
    case 'r32i': return [gl.R32I, gl.RED_INTEGER, gl.INT, true];
    case 'rgba32f': return [gl.RGBA32F, gl.RGBA, gl.FLOAT, false];
    default: throw new Error(`unknown texture format '${name}'`);
  }
}

/** Allocate a NEAREST/CLAMP texture of the given format (optionally with data). */
function makeTexture(gl, fmtName, w, h, data = null) {
  const [ifmt, fmt, type] = formatOf(gl, fmtName);
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return t;
}

/**
 * Off-screen render target.
 * @param {object} glc
 * @param {{ name?:string, w:number, h:number, color?:'rgba8'|'r8'|'rgba8ui', depth?:'none'|'texture'|'renderbuffer' }} o
 */
export function createTarget(glc, o) {
  const gl = glc.gl;
  const colorFmt = o.color || 'rgba8';
  const depthKind = o.depth || 'none';
  const integer = formatOf(gl, colorFmt)[3];
  const res = glc.resource({
    name: `target:${o.name || colorFmt}`,
    create: (g) => {
      const color = makeTexture(g, colorFmt, o.w, o.h);
      let depth = null;
      const fbo = g.createFramebuffer();
      g.bindFramebuffer(g.FRAMEBUFFER, fbo);
      g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, color, 0);
      if (depthKind === 'texture') {
        depth = g.createTexture();
        g.bindTexture(g.TEXTURE_2D, depth);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
        g.texImage2D(g.TEXTURE_2D, 0, g.DEPTH_COMPONENT24, o.w, o.h, 0, g.DEPTH_COMPONENT, g.UNSIGNED_INT, null);
        g.framebufferTexture2D(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.TEXTURE_2D, depth, 0);
        g.bindTexture(g.TEXTURE_2D, null);
      } else if (depthKind === 'renderbuffer') {
        depth = g.createRenderbuffer();
        g.bindRenderbuffer(g.RENDERBUFFER, depth);
        g.renderbufferStorage(g.RENDERBUFFER, g.DEPTH_COMPONENT24, o.w, o.h);
        g.framebufferRenderbuffer(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.RENDERBUFFER, depth);
      }
      const st = g.checkFramebufferStatus(g.FRAMEBUFFER);
      g.bindFramebuffer(g.FRAMEBUFFER, null);
      if (st !== g.FRAMEBUFFER_COMPLETE && !g.isContextLost()) throw new Error(`target ${o.name}: framebuffer incomplete (0x${st.toString(16)})`);
      return { fbo, color, depth };
    },
    destroy: (g, v) => {
      g.deleteFramebuffer(v.fbo); g.deleteTexture(v.color);
      if (v.depth) depthKind === 'texture' ? g.deleteTexture(v.depth) : g.deleteRenderbuffer(v.depth);
    },
  });
  return {
    name: o.name, w: o.w, h: o.h, format: colorFmt, integer, hasDepth: depthKind !== 'none',
    get fbo() { return res.value.fbo; },
    get color() { return res.value.color; },
    get depth() { return res.value.depth; },
    /** Bind as the draw framebuffer with a full viewport. */
    bind() { gl.bindFramebuffer(gl.FRAMEBUFFER, res.value.fbo); gl.viewport(0, 0, o.w, o.h); },
    dispose() { res.dispose(); },
  };
}

/**
 * Texture holding CPU data (ramp tables, tiles, limb records). The last data
 * is kept and re-uploaded after a context restore.
 * @param {{ name?:string, w:number, h:number, format:string, data?:ArrayBufferView }} o
 */
export function createDataTexture(glc, o) {
  const gl = glc.gl;
  let data = o.data || null;
  let w = o.w, h = o.h;
  // GL enums resolved once (update() runs every frame: no per-call array)
  const [ifmt, fmt, type] = formatOf(gl, o.format);
  const res = glc.resource({
    name: `data:${o.name || o.format}`,
    create: (g) => makeTexture(g, o.format, w, h, data),
    destroy: (g, t) => g.deleteTexture(t),
  });
  return {
    name: o.name, format: o.format,
    get w() { return w; }, get h() { return h; },
    get tex() { return res.value; },
    /** Replace the contents (same size, or a new size). */
    update(next, nw = w, nh = h) {
      data = next;
      if (glc.lost) { w = nw; h = nh; return; }
      gl.bindTexture(gl.TEXTURE_2D, res.value);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      if (nw !== w || nh !== h) { w = nw; h = nh; gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data); }
      else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, fmt, type, data);
      gl.bindTexture(gl.TEXTURE_2D, null);
    },
    dispose() { res.dispose(); },
  };
}

/** Empty vertex array for attributeless draws (gl_VertexID / gl_InstanceID). */
export function createEmptyVAO(glc) {
  return glc.resource({ name: 'vao:empty', create: (g) => g.createVertexArray(), destroy: (g, v) => g.deleteVertexArray(v) });
}

/** Bind a texture to a unit and point a sampler uniform at it. */
export function bindTexture(gl, unit, tex, loc) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  if (loc) gl.uniform1i(loc, unit);
}
