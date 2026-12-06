// scene.js — render-side registry of renderables (SYNTHESIS §4.2: the
// engine's "ecs" is only this). Gameplay state lives in MatchState, never here.
//
// A renderable is any object { kind, id, ... }. Ids are unique numbers or
// strings; iteration is always in ascending id order (numbers before
// strings), regardless of insertion order, so render submission order and QA
// captures are stable. Iteration allocates nothing.

const cmpId = (a, b) => {
  const ta = typeof a, tb = typeof b;
  if (ta !== tb) return ta === 'number' ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

export function createScene() {
  const byId = new Map();
  const list = [];             // sorted by id
  const kinds = new Map();     // kind → sorted array

  function insertSorted(arr, obj) {
    let lo = 0, hi = arr.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cmpId(arr[mid].id, obj.id) < 0) lo = mid + 1; else hi = mid; }
    arr.splice(lo, 0, obj);
  }
  function removeFrom(arr, obj) { const i = arr.indexOf(obj); if (i >= 0) arr.splice(i, 1); }

  const scene = {
    /** Add (or replace) a renderable. Returns it. */
    add(obj) {
      if (obj == null || obj.id == null || obj.kind == null) throw new Error('scene.add: needs {kind, id}');
      if (byId.has(obj.id)) scene.remove(obj.id);
      byId.set(obj.id, obj);
      insertSorted(list, obj);
      let k = kinds.get(obj.kind);
      if (!k) kinds.set(obj.kind, (k = []));
      insertSorted(k, obj);
      return obj;
    },
    /** Remove by id. Returns the removed object or undefined. */
    remove(id) {
      const obj = byId.get(id);
      if (!obj) return undefined;
      byId.delete(id); removeFrom(list, obj);
      const k = kinds.get(obj.kind); if (k) removeFrom(k, obj);
      return obj;
    },
    get(id) { return byId.get(id); },
    has(id) { return byId.has(id); },
    /** All renderables (sorted array; do not mutate). */
    all() { return list; },
    /** Renderables of one kind (sorted array; do not mutate). */
    ofKind(kind) { return kinds.get(kind) ?? EMPTY; },
    /** Call fn(obj, i) for each renderable (optionally of one kind) in id order. */
    each(fn, kind) { const arr = kind === undefined ? list : scene.ofKind(kind); for (let i = 0; i < arr.length; i++) fn(arr[i], i); },
    clear() { byId.clear(); list.length = 0; kinds.clear(); },
    get size() { return list.length; },
  };
  return scene;
}
const EMPTY = Object.freeze([]);
