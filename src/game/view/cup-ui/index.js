// cup-ui/index.js — U21 G2: the v2 INTERNATIONAL CUP screens and the v2 TEAM EDITOR (UI-U21.md
// §6.1 row G2). Views over cup-screens.js (cs, cs.v2) and team-editor.js (ed, ed.v2) state: the
// legacy 320×256 screens stay as the fallback (?ui=legacy) and share every action.
//
//   for (const [screen, fn] of cupV2Providers(m, cup)) m.registerV2(screen, fn);   // menus.js
//
// Each module: { id, draw(ui, uctx), event?(ev, res) → consumed } (scenes/game.js bridge).
// Unconsumed events: BACK runs the legacy cup back (cs.handle), everything else is swallowed
// (the legacy items are not on screen, so a stray FIRE must not run one of them).

import { createCupHub } from './hub.js';
import { createCupGroups, createCupBracket, createCupResults, createCupScorers, createCupSquad } from './views.js';
import { createCupEntry, createCupMode, createCupWait, createCupDraw, createCupChamp } from './entry.js';
import { createCupPick } from './pick.js';
import { createEditorUi } from './editor.js';

const PTR = new Set(['tap', 'pdown', 'pmove', 'pup', 'pcancel', 'hover', 'wheel', 'ctx']);

/** Default focus on entering a screen (keys / pad: the ring is on the main action at once). */
const DEF_FOCUS = {
  cuphub: ['cup:play', 'cup:simend', 'cup:newcup'], cupresults: ['res:continue'], cupdraw: ['draw:continue'],
  cupchamp: ['champ:MAIN MENU', 'champ:NEW CUP'],
};

/** Wrap a cup view: its own event hook first, then the legacy BACK, then swallow. On entering
 *  the screen (an off-layer marker region was not in the last frame) the overlays of the last
 *  screen close (a context menu left open) and, one frame later, a focus left on a region of the
 *  last screen moves to the screen's main action. */
function wrapCup(scr, cs, name) {
  const mark = `g2:${name}`;
  let fix = false;
  return {
    id: scr.id, state: scr.state, rows: scr.rows, inner: scr,
    draw(ui, uctx) {
      const entered = !ui.rect(mark);
      if (entered) { ui.closeOverlays?.(); fix = true; ui.dirty = true; }
      else if (fix) {
        fix = false;
        const f = ui.focusId;
        if (f == null || !ui.rect(f)) {
          const id = (DEF_FOCUS[name] || []).find((k) => ui.rect(k));
          if (id) ui.focus(id);
        }
      }
      ui.region(mark, -9, -9, -8, -8, { focus: false });
      scr.draw(ui, uctx);
    },
    event(ev, res) {
      if (scr.event?.(ev, res)) return true;
      if (ev.type === 'back') { if (ev.code !== 'Backspace') cs.handle({ type: 'back' }); return true; }
      return !PTR.has(ev.type);
    },
  };
}

/** [[screen, () => module | null], ...] for menus.registerV2. */
export function cupV2Providers(m, cs) {
  let mods = null;
  const get = () => {
    if (!mods) {
      const w = (s) => wrapCup(s, cs, s.id);
      mods = {
        cup: w(createCupEntry(cs)), cupmode: w(createCupMode(cs)), cupwait: w(createCupWait(cs)), cupteam: w(createCupPick(cs)),
        cupdraw: w(createCupDraw(cs)), cuphub: w(createCupHub(cs, m)), cupgroups: w(createCupGroups(cs)), cupbracket: w(createCupBracket(cs)),
        cupresults: w(createCupResults(cs)), cupscorers: w(createCupScorers(cs)), cupsquad: w(createCupSquad(cs)), cupchamp: w(createCupChamp(cs)),
        editor: createEditorUi(() => m.editor),
      };
    }
    return mods;
  };
  const NEEDS_CUP = new Set(['cupdraw', 'cuphub', 'cupgroups', 'cupbracket', 'cupresults', 'cupscorers', 'cupsquad', 'cupchamp']);
  const out = [];
  for (const s of ['cup', 'cupmode', 'cupwait', 'cupteam', 'cupdraw', 'cuphub', 'cupgroups', 'cupbracket', 'cupresults', 'cupscorers', 'cupsquad', 'cupchamp']) {
    out.push([s, () => (NEEDS_CUP.has(s) && !cs.cup ? null : cs.v2 ? get()[s] : null)]);
  }
  out.push(['editor', () => (m.editor?.v2 ? get().editor : null)]);
  return out;
}
/** QA / tests: the module instances (created on first use). */
export { wrapCup };
