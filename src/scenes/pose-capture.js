// scenes/pose-capture.js — CAPTURE POSES (pause menu, `?debug=true` only; scenes/game.js imports
// this module lazily, so without the flag nothing changes). Snapshots every visible figure of
// the paused match frame (scenes/pose-inspector.js captureFigures: joints, axes, yawStep, face,
// look, kit ramps as RGB, clip / time / speed, player), saves it in localStorage
// ('su.poseCaptures', newest 4) and opens the POSE INSPECTOR on it in a new tab
// (index.html?scene=poses&capture=<id>). A DOM box confirms it and offers OPEN (a real link, for
// browsers that block the automatic tab), DOWNLOAD JSON (import it on another device) and CLOSE.
//
//   capturePoses({ match, renderer, storage, download }) → { cap, saved, opened, url }

import { captureFigures, saveCapture } from './pose-inspector.js';

/** URL of the inspector for a capture id (keeps an explicit ?profile). */
export function inspectorUrl(id, loc = globalThis.location) {
  const q = new URLSearchParams(loc?.search || '');
  const out = new URLSearchParams({ scene: 'poses' });
  if (q.get('profile')) out.set('profile', q.get('profile'));
  if (id) out.set('capture', id);
  return `${loc?.pathname || 'index.html'}?${out}`;
}

export function capturePoses({ match, renderer, storage = globalThis.localStorage, download = null, open = true }) {
  const view = match.view;
  const cap = captureFigures({
    view, mv: match.mv, state: match.state, setup: match.setup, palette: renderer.palette,
    frame: [view.frameW || 320, view.frameH || 256],
  });
  const saved = saveCapture(storage, cap);
  const url = inspectorUrl(cap.id);
  let opened = false;
  if (open) { try { opened = !!globalThis.open?.(url, '_blank'); } catch { opened = false; } }
  showBox(cap, url, saved, opened, download);
  try { console.info(`[debug] pose capture ${cap.id}: ${cap.figures.length} figures`); } catch { /* no console */ }
  return { cap, saved, opened, url };
}

function showBox(cap, url, saved, opened, download) {
  if (typeof document === 'undefined') return;
  document.getElementById('su-pose-capture')?.remove();
  const box = document.createElement('div');
  box.id = 'su-pose-capture';
  Object.assign(box.style, {
    position: 'fixed', left: '50%', top: '12px', transform: 'translateX(-50%)', zIndex: '55', maxWidth: '94vw',
    background: 'rgba(0,0,0,0.92)', border: '2px solid #f00000', padding: '10px 12px', font: '13px/1.4 monospace', color: '#f0f0f0',
    display: 'flex', flexDirection: 'column', gap: '8px',
  });
  const msg = document.createElement('div');
  msg.textContent = `CAPTURED ${cap.figures.length} FIGURES (tick ${cap.tick ?? '-'})` +
    (saved.ok ? ' · saved in this browser' : ` · NOT saved (${saved.error}): use DOWNLOAD`) +
    (opened ? ' · opened in a new tab' : '');
  const bar = document.createElement('div');
  Object.assign(bar.style, { display: 'flex', gap: '8px', flexWrap: 'wrap' });
  const bs = { font: 'bold 14px monospace', padding: '10px 14px', background: '#f00000', color: '#fff', border: '2px solid #fff', textDecoration: 'none', cursor: 'pointer' };
  const a = document.createElement('a');
  a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'OPEN POSE INSPECTOR'; a.dataset.act = 'open';
  Object.assign(a.style, bs);
  const mk = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.dataset.act = label.toLowerCase().split(' ')[0]; Object.assign(b.style, bs); b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return b; };
  const dl = mk('DOWNLOAD JSON', () => download?.(`su-capture-${cap.id}.json`, JSON.stringify(cap)));
  const close = mk('CLOSE', () => box.remove());
  bar.append(a, dl, close);
  // the game listens on window (touch / pointer): keep the box's own events
  for (const t of ['pointerdown', 'pointerup', 'pointermove', 'pointercancel', 'touchstart', 'touchend', 'wheel', 'contextmenu']) box.addEventListener(t, (e) => e.stopPropagation());
  box.append(msg, bar);
  document.body.appendChild(box);
}
