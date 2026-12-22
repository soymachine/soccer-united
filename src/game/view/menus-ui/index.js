// menus-ui/index.js — U21 G1: the v2 general menus (UI-U21.md §6.1 G1) over menus.js state.
// createMenusUi(m, api) → { screen(name) → module | null }; menus.js registers one provider per
// screen in MENUS_V2 (menus.v2Screen() → scenes/game.js bridge; `?ui=legacy` keeps the 320×256
// screens). Each module: { id, draw(ui, uctx), event?(ev, res) → consumed }.
// Title, pause, half / full time and DEBUG stay legacy (not listed here).

import { createPlay } from './play.js';
import { createFeats } from './feats.js';   // U80
import { createOptions } from './options.js';
import { createControls, createHowTo } from './controls.js';
import { createBall } from './ball.js';
import { createTeams } from './teams.js';
import { createPick } from './pick.js';
import { createRoomScreens } from './online.js';
import { createFocusMemory } from './common.js';

/** The screens served by the v2 general menus. */
export const MENUS_V2 = Object.freeze(['play', 'practice', 'feats', 'options', 'controls', 'howto', 'ball', 'teams', 'pickplayer', 'create', 'join', 'left']);

export function createMenusUi(m, api) {
  const fm = createFocusMemory();
  const room = createRoomScreens(m, api, fm);
  const screens = {
    play: createPlay(m, api),
    practice: createPlay(m, api, 'practice'),   // U78
    feats: createFeats(m),
    options: createOptions(m, api, fm),
    controls: createControls(m, api, fm),
    howto: createHowTo(m, api, fm),
    ball: createBall(m, api, fm),
    teams: createTeams(m, api, fm),
    pickplayer: createPick(m, api, fm),
    create: room.create,
    join: room.join,
    left: room.left,
  };
  /** Called every frame by the bridge (activeV2): a screen whose state changed outside an event
   *  (online peer, CPU walk, room status, blinking) asks its runtime for a redraw. */
  const last = new Map();
  function screen(name) {
    const s = screens[name];
    if (!s) return null;
    if (s.sig && s.ui) {
      const g = s.sig();
      if (last.get(name) !== g) { last.set(name, g); s.ui.dirty = true; }
    }
    return s;
  }
  return { screens, screen };
}
