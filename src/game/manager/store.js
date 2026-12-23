// manager/store.js — U18 M2: MANAGER data loading and saves (browser side; no game logic).
//
//   loadManagerData(year = 1990, fetchJson?) → Promise<{ leagues, clubs, players }> (memoised: players.json is
//                                              2 MB, fetched only when the user enters MANAGER)
//   createStore(backend?)                    → { load(), save(career), clear() }  (IndexedDB 'su-manager' /
//                                              object store 'saves' / key 'career'; localStorage fallback)
//   memoryBackend()                          → an in-memory backend (tests)
//   exportName(career)                       → 'soccer-united-manager-1990-91-md12.json'
//   pickFile()                               → Promise<string|null> (a file dialog; the text of the chosen file)
//
// Saves are the career JSON (manager/season.js serializeCareer, ~350 KB at the end of a season:
// too big to keep several in localStorage's ~5 MB, so IndexedDB first).
// U19 M3: careers are v2 (player overlay, money, board; ~310 KB after one season, ~550 KB after two);
// load() returns v1 saves upgraded in shape — season.js prepareCareer(c, data) builds the career
// world from the cached data (loadManagerData) and finishes the upgrade.
// U20 M4: careers are v3 and stored packed (manager/pack.js packCareer: columnar people, compact
// tables; the season's market log c.mkt is kept verbatim). Measured (Luton, 5 seasons): ~100 KB after
// one season, ~175 / 205 / 235 / 270 KB after 2-5 (c.mkt is 20-48 KB of that and is replaced each
// season). load() still reads v1 and v2 saves (unpacked JSON); they come back as v3 with an empty
// market for the current season.

import { serializeCareer, loadCareer, playedRounds } from './season.js';

const memo = new Map();
export function loadManagerData(year = 1990, fetchJson = null) {
  const key = String(year);
  if (memo.has(key)) return memo.get(key);
  const get = fetchJson || (async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.json(); });
  const base = `data/manager/${year}/`;
  const p = Promise.all(['leagues', 'clubs', 'players'].map((f) => get(`${base}${f}.json`)))
    .then(([leagues, clubs, players]) => ({ leagues, clubs, players }));
  p.catch(() => memo.delete(key));   // a failed load can be retried
  memo.set(key, p);
  return p;
}

export function memoryBackend() {
  const m = new Map();
  return { async get(k) { return m.has(k) ? m.get(k) : null; }, async set(k, v) { m.set(k, v); }, async del(k) { m.delete(k); }, kind: 'memory' };
}
function localBackend(storage) {
  return {
    async get(k) { return storage.getItem(`su.mgr.${k}`); },
    async set(k, v) { storage.setItem(`su.mgr.${k}`, v); },
    async del(k) { storage.removeItem(`su.mgr.${k}`); },
    kind: 'localStorage',
  };
}
function idbBackend(idb) {
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => {
    const rq = idb.open('su-manager', 1);
    rq.onupgradeneeded = () => { rq.result.createObjectStore('saves'); };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => { dbp = null; rej(rq.error); };
  }));
  const tx = async (mode, fn) => {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction('saves', mode), st = t.objectStore('saves'), rq = fn(st);
      t.oncomplete = () => res(rq?.result ?? null);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  };
  return {
    get: (k) => tx('readonly', (s) => s.get(k)),
    set: (k, v) => tx('readwrite', (s) => s.put(v, k)),
    del: (k) => tx('readwrite', (s) => s.delete(k)),
    kind: 'indexedDB',
  };
}
function defaultBackend() {
  try { if (globalThis.indexedDB) return idbBackend(globalThis.indexedDB); } catch { /* blocked */ }
  try { if (globalThis.localStorage) return localBackend(globalThis.localStorage); } catch { /* blocked */ }
  return memoryBackend();
}

/** One career in one drawer: `key` 'career' = the manager's, 'pro' = the player's (U81). */
export function createStore(backend = null, key = 'career') {
  let be = backend || defaultBackend();
  const fallback = async (fn) => {
    try { return await fn(be); } catch (e) {
      // IndexedDB refused (private mode, quota): try localStorage once, then memory
      if (be.kind === 'indexedDB' && globalThis.localStorage) { be = localBackend(globalThis.localStorage); return fn(be); }
      throw e;
    }
  };
  return {
    get kind() { return be.kind; },
    async load() { const s = await fallback((b) => b.get(key)); return s ? loadCareer(s) : null; },
    async save(career) { await fallback((b) => (career ? b.set(key, serializeCareer(career)) : b.del(key))); return true; },
    async clear() { await fallback((b) => b.del(key)); },
  };
}

export function exportName(c) {
  return `soccer-united-manager-${c.season}-md${playedRounds(c)}.json`;
}

/** A file dialog (browser): resolves with the chosen file's text, or null (cancelled / no DOM). */
export function pickFile(accept = '.json,application/json') {
  return new Promise((res) => {
    if (typeof document === 'undefined') { res(null); return; }
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept; inp.style.display = 'none';
    inp.addEventListener('change', () => {
      const f = inp.files?.[0];
      inp.remove();
      if (!f) { res(null); return; }
      f.text().then(res, () => res(null));
    });
    document.body.appendChild(inp);
    inp.click();
  });
}
