// mgr-ui/index.js — U21 B-MKT: the v2 manager screens (UI-U21.md §5) over manager-screens.js
// state and actions. createMgrUi(ms, api) → { screens: { hub, market, offers, trf }, shell }.
// Each screen: { id, draw(ui, uctx), event?(ev, res) → consumed, action?(action, ev) } (the
// scenes/game.js bridge, menus.v2Screen()).

import { createShell } from './common.js';
import { createHub } from './hub.js';
import { createMarket } from './market.js';
import { createOffers } from './offers.js';
import { createTransfers } from './transfers.js';

export function createMgrUi(ms, api) {
  const shell = createShell(ms, api);
  const screens = {
    hub: createHub(ms, api, shell),
    market: createMarket(ms, api, shell),
    offers: createOffers(ms, api, shell),
    trf: createTransfers(ms, api, shell),
  };
  return { screens, shell };
}
