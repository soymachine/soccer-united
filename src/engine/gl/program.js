// program.js — GLSL ES 3.00 program helper: #include resolution, #define
// injection, compile/link with readable errors, uniform location cache, and a
// per-context cache so identical programs are linked once. Programs are GL
// resources (gl/context.js) and are rebuilt transparently after context loss.
//
//   registerInclude('bayer', 'float bayer2(ivec2 p) { ... }');
//   const prog = createProgram(glc, { name: 'pitch', vs, fs, defines: { MARGIN: 1 } });
//   prog.use();  prog.u.uCam  // WebGLUniformLocation (null if optimised out)
//   gl.uniform2i(prog.u.uCam, x, y);
//
// Shader sources start WITHOUT the `#version` line; it is added here (with
// default precisions) so includes and defines can go after it.

const includes = new Map();

/** Register a shared GLSL snippet usable as `#include "name"` in any shader. */
export function registerInclude(name, src) { includes.set(name, src); }

/** Shared fullscreen-triangle vertex shader (attributeless: uses gl_VertexID). */
export const FULLSCREEN_VS = `
void main() {
  // 3 vertices cover the viewport: (-1,-1) (3,-1) (-1,3)
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
precision highp sampler2D;
`;

/** Resolve `#include "name"` lines recursively (each include once per shader). */
export function resolveIncludes(src, seen = new Set()) {
  return src.replace(/^[ \t]*#include\s+"([^"]+)"[^\n]*$/gm, (_, name) => {
    if (seen.has(name)) return `// (include "${name}" already inlined)`;
    if (!includes.has(name)) throw new Error(`GLSL include "${name}" is not registered`);
    seen.add(name);
    return `// ---- include "${name}" ----\n${resolveIncludes(includes.get(name), seen)}\n// ---- end "${name}" ----`;
  });
}

/** Build the final source: header + defines + resolved body. */
export function buildSource(src, defines = {}) {
  let defs = '';
  for (const [k, v] of Object.entries(defines)) defs += `#define ${k} ${v === true ? 1 : v}\n`;
  return HEADER + defs + resolveIncludes(src);
}

const caches = new WeakMap(); // glc → Map(key → program wrapper)

/**
 * Create (or fetch from the cache) a linked program.
 * @param {object} glc  context from gl/context.js
 * @param {{ name?:string, vs?:string, fs:string, defines?:object }} desc  `vs` defaults to FULLSCREEN_VS
 * @returns {{ name:string, readonly program:WebGLProgram, u:Record<string, WebGLUniformLocation|null>, use():void, dispose():void }}
 */
export function createProgram(glc, desc) {
  const vsSrc = buildSource(desc.vs ?? FULLSCREEN_VS, desc.defines);
  const fsSrc = buildSource(desc.fs, desc.defines);
  const key = vsSrc + '\u0000' + fsSrc;
  let cache = caches.get(glc);
  if (!cache) caches.set(glc, (cache = new Map()));
  const hit = cache.get(key);
  if (hit) { hit.refs++; return hit; }

  const gl = glc.gl;
  const name = desc.name || 'program';
  const u = {};               // uniform name → location (refilled on restore)
  const res = glc.resource({
    name: `program:${name}`,
    create: (g) => {
      const p = link(g, name, vsSrc, fsSrc);
      for (const k of Object.keys(u)) delete u[k];
      const n = g.getProgramParameter(p, g.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const info = g.getActiveUniform(p, i);
        const base = info.name.replace(/\[0\]$/, '');
        u[base] = g.getUniformLocation(p, info.name);
      }
      return p;
    },
    destroy: (g, p) => g.deleteProgram(p),
  });

  const prog = {
    name, u, refs: 1,
    get program() { return res.value; },
    use() { gl.useProgram(res.value); },
    dispose() { if (--prog.refs === 0) { cache.delete(key); res.dispose(); } },
  };
  cache.set(key, prog);
  return prog;
}

function compile(gl, type, src, name) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`[${name}] ${type === gl.VERTEX_SHADER ? 'vertex' : 'fragment'} shader:\n${log}\n${numbered(src)}`);
  }
  return s;
}

function link(gl, name, vsSrc, fsSrc) {
  const vs = compile(gl, gl.VERTEX_SHADER, vsSrc, name);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc, name);
  const p = gl.createProgram();
  gl.attachShader(p, vs); gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs); gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`[${name}] link: ${gl.getProgramInfoLog(p)}`);
  }
  return p;
}

function numbered(src) { return src.split('\n').map((l, i) => `${String(i + 1).padStart(4)}| ${l}`).join('\n'); }
