// char-model.js — which character model new renderers use: 'v2' (default since D-MV2-5,
// passes/characters-v2.js + data/model/body-v2.json) or 'v1' (the original look of
// passes/characters.js, `?model=v1`). setDefaultCharModel() overrides the query (tests / tools).
// v2 needs the body definition loaded before a renderer switches to it (main.js awaits
// engine/model/body-v2.js loadBodyDef() unless ?model=v1); without it renderers keep v1.

let override = null;

/** 'v1' | 'v2' for a new renderer. */
export function defaultCharModel() {
  if (override) return override;
  try {
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('model') : null;
    return q === 'v1' ? 'v1' : 'v2';
  } catch { return 'v2'; }
}
/** Override the default ('v1' | 'v2' | null = back to the query). */
export function setDefaultCharModel(m) { override = m === 'v2' || m === 'v1' ? m : null; }
