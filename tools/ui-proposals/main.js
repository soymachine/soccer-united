// main.js — renders the UI-overhaul mockups (tools/ui-proposals). ?frame=<id>&scale=<k>
import { createLayer, present } from './kit.js';
import * as A from './prop-a.js';
const mods = { A };
const FRAMES = [
  ['propA_hub', 'A', 'hub', 'A · PANTALLA ANCHA — hub del manager'],
  ['propA_market', 'A', 'market', 'A · PANTALLA ANCHA — mercado: lista + ficha'],
  ['propA_squad', 'A', 'squad', 'A · PANTALLA ANCHA — plantilla y pizarra (arrastre en curso)'],
];
export async function addFrames(list, mod, key) { mods[key] = mod; FRAMES.push(...list); }
try { const B = await import('./prop-b.js'); mods.B = B; FRAMES.push(...B.FRAMES); } catch (e) { console.warn('B', e); }
try { const Cm = await import('./prop-c.js'); mods.C = Cm; FRAMES.push(...Cm.FRAMES); } catch (e) { console.warn('C', e); }
try { const X = await import('./widgets.js'); mods.X = X; FRAMES.push(...X.FRAMES); } catch (e) { console.warn('X', e); }

const q = new URLSearchParams(location.search);
const only = q.get('frame'), scale = Number(q.get('scale') || 2);
const out = document.getElementById('out'), nav = document.getElementById('nav');
for (const [id, mk, fn, title] of FRAMES) {
  if (only && id !== only) continue;
  const m = mods[mk];
  const L = createLayer(m.W, m.H);
  m[fn](L);
  const h = document.createElement('h2'); h.textContent = title; h.id = 'h_' + id;
  const c = document.createElement('canvas'); c.id = id;
  present(L, c, scale);
  out.append(h, c);
  const a = document.createElement('a'); a.href = '#h_' + id; a.textContent = id; nav.append(a);
}
document.body.dataset.ready = '1';
