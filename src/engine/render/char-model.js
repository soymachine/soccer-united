// char-model.js — which character model new renderers use: 'v3' (default since D-U69-2), 'v2' (`?model=v2`,
// passes/characters-v2.js + data/model/body-v2.json) or 'v1' (the original look of
// passes/characters.js, `?model=v1`). setDefaultCharModel() overrides the query (tests / tools).
// v3 = the anatomical body with exact per-pixel occlusion (data/model/body-anat.json, loadAnatDef(); without it: v2).
// v2 needs the body definition loaded before a renderer switches to it (main.js awaits
// engine/model/body-v2.js loadBodyDef() unless ?model=v1); without it renderers keep v1.

let override = null;

/** 'v1' | 'v2' | 'v3' for a new renderer. */
export function defaultCharModel() {
  if (override) return override;
  try {
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('model') : null;
    return q === 'v1' || q === 'v2' ? q : 'v3';
  } catch { return 'v3'; }
}
/** Override the default ('v1' | 'v2' | 'v3' | null = back to the query). */
export function setDefaultCharModel(m) { override = m === 'v3' || m === 'v2' || m === 'v1' ? m : null; }
