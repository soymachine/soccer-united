// pose-notes.js — annotations and body-shape tweaks of the pose editor (scenes/poses.js, U59).
// Pure data helpers (no DOM, no GL): node-testable (tests/u59-pose-editor.test.mjs).
//
// NOTE   the owner selects one or several frames (clip key × facing) and writes what to improve;
//        a note keeps the frames, the body parts it is about, whether the match motion was on,
//        the shape tweaks in force, a strip of the pixel frames and a 3D snapshot (with his sketch).
//        localStorage 'su.poseNotes'; EXPORT = one JSON { format: 'su-pose-notes/1', notes }.
// SHAPE  multipliers on data/model/body-v2.json (girth, stature, the radius of part groups), applied
//        to a COPY of the definition in the editor only (the game keeps body-v2.json until the
//        developer applies the exported numbers). localStorage 'su.poseShape'.

export const NOTES_FORMAT = 'su-pose-notes/1';
export const NOTES_KEY = 'su.poseNotes';
export const SHAPE_KEY = 'su.poseShape';

/** Body parts a note can be about (id → label). */
export const NOTE_PARTS = Object.freeze([
  ['head', 'cabeza'], ['hair', 'pelo'], ['face', 'cara'], ['neck', 'cuello'], ['torso', 'torso'], ['shoulders', 'hombros'],
  ['arms', 'brazos'], ['hands', 'manos'], ['shorts', 'pantalón'], ['legs', 'piernas'], ['knees', 'rodillas'], ['feet', 'botas'],
  ['ball', 'balón'], ['turn', 'giro / desplazamiento'], ['timing', 'ritmo'], ['pixel', 'pixel art'],
]);

/**
 * Shape sliders. kind 'girth' | 'stature' = a top-level factor of body-v2.json; kind 'parts' = the
 * radius (r0, r1) of those parts × the value (head also scales head.r, the pixel pass's hair rule).
 */
export const SHAPE_GROUPS = Object.freeze([
  { id: 'girth.body', label: 'grosor del tronco', kind: 'girth', key: 'body' },
  { id: 'girth.limb', label: 'grosor de brazos y piernas', kind: 'girth', key: 'limb' },
  { id: 'stature.torso', label: 'largo del tronco', kind: 'stature', key: 'torso' },
  { id: 'stature.neck', label: 'largo del cuello', kind: 'stature', key: 'neck' },
  { id: 'stature.leg', label: 'largo de las piernas', kind: 'stature', key: 'leg' },
  { id: 'stature.arm', label: 'largo de los brazos', kind: 'stature', key: 'arm' },
  { id: 'stature.shoulderW', label: 'ancho de hombros', kind: 'stature', key: 'shoulderW' },
  { id: 'stature.hipW', label: 'ancho de cadera', kind: 'stature', key: 'hipW' },
  { id: 'part.head', label: 'cabeza', kind: 'parts', parts: ['head', 'jaw'], head: true },
  { id: 'part.neck', label: 'cuello (grosor)', kind: 'parts', parts: ['neck'] },
  { id: 'part.chest', label: 'pecho', kind: 'parts', parts: ['chest'] },
  { id: 'part.shoulders', label: 'hombros (volumen)', kind: 'parts', parts: ['shoulders', 'deltoidL', 'deltoidR'] },
  { id: 'part.upperArm', label: 'brazo y manga', kind: 'parts', parts: ['upperArmL', 'upperArmR', 'sleeveL', 'sleeveR'] },
  { id: 'part.forearm', label: 'antebrazo', kind: 'parts', parts: ['forearmL', 'forearmR'] },
  { id: 'part.hands', label: 'manos / guantes', kind: 'parts', parts: ['handL', 'handR', 'gloveL', 'gloveR'] },
  { id: 'part.shorts', label: 'pantalón', kind: 'parts', parts: ['shorts', 'shortsLegL', 'shortsLegR'] },
  { id: 'part.thigh', label: 'muslo y rodilla', kind: 'parts', parts: ['thighL', 'thighR', 'kneeL', 'kneeR'] },
  { id: 'part.calf', label: 'gemelo y media', kind: 'parts', parts: ['calfUpL', 'calfUpR', 'calfLoL', 'calfLoR'] },
  { id: 'part.boots', label: 'botas', kind: 'parts', parts: ['bootL', 'bootR', 'toeCapL', 'toeCapR', 'soleL', 'soleR'] },
]);
export const SHAPE_RANGE = Object.freeze([0.6, 1.6]);

const clampF = (v) => Math.min(SHAPE_RANGE[1], Math.max(SHAPE_RANGE[0], v));
const r3 = (v) => Math.round(v * 1000) / 1000;

/** Keep only known groups with a value ≠ 1 (rounded to 0.001, clamped to SHAPE_RANGE). */
export function cleanShape(mods = {}) {
  const out = {};
  for (const g of SHAPE_GROUPS) {
    const v = +mods[g.id];
    if (Number.isFinite(v) && Math.abs(v - 1) > 1e-6) out[g.id] = r3(clampF(v));
  }
  return out;
}

/** A deep copy of the body-v2 JSON with the shape multipliers applied (the input is not changed). */
export function applyShape(json, mods = {}) {
  const j = JSON.parse(JSON.stringify(json));
  const m = cleanShape(mods);
  for (const g of SHAPE_GROUPS) {
    const v = m[g.id];
    if (v === undefined) continue;
    if (g.kind === 'girth') { j.girth = j.girth || {}; j.girth[g.key] = r3((+j.girth[g.key] || 1) * v); }
    else if (g.kind === 'stature') {
      j.skeleton = j.skeleton || {}; j.skeleton.stature = j.skeleton.stature || {};
      j.skeleton.stature[g.key] = r3((+j.skeleton.stature[g.key] || 1) * v);
    } else {
      for (const p of j.parts) if (g.parts.includes(p.name) || (p.shape && g.id === `part.${p.shape}`)) { p.r0 = r3(p.r0 * v); p.r1 = r3(p.r1 * v); }
      if (g.head && j.head && Number.isFinite(+j.head.r)) j.head.r = r3(j.head.r * v);
    }
  }
  return j;
}

/** The resulting numbers per group (for the developer): { id: { factor, from, to } }. */
export function shapeReport(json, mods = {}) {
  const m = cleanShape(mods), out = {};
  const after = applyShape(json, m);
  for (const g of SHAPE_GROUPS) {
    if (m[g.id] === undefined) continue;
    if (g.kind === 'girth') out[g.id] = { factor: m[g.id], from: json.girth?.[g.key] ?? 1, to: after.girth[g.key] };
    else if (g.kind === 'stature') out[g.id] = { factor: m[g.id], from: json.skeleton?.stature?.[g.key] ?? 1, to: after.skeleton.stature[g.key] };
    else out[g.id] = { factor: m[g.id], parts: g.parts.filter((n) => json.parts.some((p) => p.name === n)) };
  }
  return out;
}

let nid = 0;
/** A note. frames = [{ yawStep, key, t, phase }]; parts = NOTE_PARTS ids. */
export function makeNote({ clip, frames = [], parts = [], text = '', motion = false, model = 'v2', shape = {}, speed = null, png = null, png3d = null, now = new Date(), id = null }) {
  nid = (nid + 1) % 1296;
  const known = new Set(NOTE_PARTS.map((p) => p[0]));
  return {
    id: id || `n${now.getTime().toString(36)}${nid.toString(36).padStart(2, '0')}`,
    date: now.toISOString(), clip: String(clip || ''), text: String(text || ''),
    frames: frames.map((f) => ({ yawStep: f.yawStep | 0, key: f.key ?? null, t: +(f.t ?? 0), phase: +(f.phase ?? 0) })),
    parts: [...new Set(parts)].filter((p) => known.has(p)),
    motion: !!motion, model, speed, shape: cleanShape(shape), png, png3d,
  };
}

export function validNote(n) {
  return !!n && typeof n.id === 'string' && typeof n.clip === 'string' && Array.isArray(n.frames) && typeof n.text === 'string';
}

/** One frame range label: "k3–k7 · E" etc. */
export function noteTitle(n, facingNames = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE']) {
  const keys = n.frames.map((f) => f.key).filter((k) => k !== null && k !== undefined);
  const faces = [...new Set(n.frames.map((f) => facingNames[f.yawStep] ?? f.yawStep))];
  const kr = keys.length ? (keys.length === 1 ? `k${keys[0]}` : `k${Math.min(...keys)}–k${Math.max(...keys)} (${keys.length})`) : `${n.frames.length} fotogramas`;
  return `${n.clip} · ${kr} · ${faces.join('/')}${n.motion ? ' · partido' : ''}`;
}

export function notesBundle(notes, { images = true, now = new Date() } = {}) {
  return { format: NOTES_FORMAT, date: now.toISOString(), notes: notes.map((n) => (images ? n : { ...n, png: null, png3d: null })) };
}

export function parseNotes(text) {
  const j = typeof text === 'string' ? JSON.parse(text) : text;
  if (!j || j.format !== NOTES_FORMAT || !Array.isArray(j.notes)) throw new Error('not a pose notes file (su-pose-notes/1)');
  const ok = j.notes.filter(validNote);
  return { notes: ok, skipped: j.notes.length - ok.length };
}

export function mergeNotes(list, add) {
  const ids = new Set(list.map((n) => n.id));
  return list.concat(add.filter((n) => !ids.has(n.id)));
}

export function loadNotes(storage) {
  try { const j = JSON.parse(storage.getItem(NOTES_KEY) || '[]'); return Array.isArray(j) ? j.filter(validNote) : []; } catch { return []; }
}
/** Save; when the storage is full, drop images from the oldest notes first. */
export function saveNotes(storage, list) {
  const copy = list.map((n) => ({ ...n }));
  for (let drop = 0; drop <= copy.length; drop++) {
    try { storage.setItem(NOTES_KEY, JSON.stringify(copy)); return { ok: true, trimmed: drop > 0 }; } catch (e) {
      if (drop === copy.length) return { ok: false, error: String(e?.name || e) };
      copy[drop] = { ...copy[drop], png: null, png3d: null };
    }
  }
  return { ok: false, error: 'unreachable' };
}
export function loadShape(storage) { try { return cleanShape(JSON.parse(storage.getItem(SHAPE_KEY) || '{}')); } catch { return {}; } }
export function saveShape(storage, mods) { try { storage.setItem(SHAPE_KEY, JSON.stringify(cleanShape(mods))); return true; } catch { return false; } }
