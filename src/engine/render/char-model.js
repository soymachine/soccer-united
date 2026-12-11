// char-model.js — which character model new renderers use: 'v1' (default, the locked look of
// passes/characters.js) or 'v2' (opt-in, passes/characters-v2.js + data/model/body-v2.json).
// The page query `?model=v2` selects v2; setDefaultCharModel() overrides it (tests / tools).
// v2 also needs the body definition loaded before a renderer switches to it (main.js awaits
// engine/model/body-v2.js loadBodyDef() when ?model=v2).

let override = null;

/** 'v1' | 'v2' for a new renderer. */
export function defaultCharModel() {
  if (override) return override;
  try {
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('model') : null;
    return q === 'v2' ? 'v2' : 'v1';
  } catch { return 'v1'; }
}
/** Override the default ('v1' | 'v2' | null = back to the query). */
export function setDefaultCharModel(m) { override = m === 'v2' || m === 'v1' ? m : null; }
