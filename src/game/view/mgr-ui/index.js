// mgr-ui/index.js — U21 B-MKT + C: the v2 manager screens (UI-U21.md §5, §6.1 C) over manager-screens.js
// state and actions. createMgrUi(ms, api) → { screens: { hub, market, offers, trf }, shell }.
// Each screen: { id, draw(ui, uctx), event?(ev, res) → consumed, action?(action, ev) } (the
// scenes/game.js bridge, menus.v2Screen()).

import { createShell } from './common.js';
import { createHub } from './hub.js';
import { createMarket } from './market.js';
import { createOffers } from './offers.js';
import { createTransfers } from './transfers.js';
import { createEntry, createLeaguePick, createClubPick } from './entry.js';   // U21 C
import { createContracts, createLeave } from './contracts.js';
import { createFinances, createBoard } from './club.js';
import { createCups, createJobs } from './cups.js';   // U64
import { createRatingsScreen, createCareerScreen } from './ratings.js';   // U65
import { createDugout } from './dugout.js';   // U76
import { createRival } from './rival.js';   // U86
import { createHistory } from './history.js';   // U77
import { createCoaching } from './coaching.js';   // U63
import { createScouting } from './scouting.js';   // U62
import { createBusiness } from './business.js';   // U62
import { createTable, createResults, createScorers } from './league.js';
import { createSquadStatus, createNews, createReport, createEnd, createSacked } from './info.js';

export function createMgrUi(ms, api) {
  const shell = createShell(ms, api);
  const screens = {
    hub: createHub(ms, api, shell),
    market: createMarket(ms, api, shell),
    offers: createOffers(ms, api, shell),
    trf: createTransfers(ms, api, shell),
    // U21 C: the rest of the manager
    entry: createEntry(ms, api, shell), leaguePick: createLeaguePick(ms, api, shell), clubPick: createClubPick(ms, api, shell),
    contracts: createContracts(ms, api, shell), leave: createLeave(ms, api, shell),
    fin: createFinances(ms, api, shell), board: createBoard(ms, api, shell), biz: createBusiness(ms, api, shell), scouts: createScouting(ms, api, shell), staff: createCoaching(ms, api, shell), cups: createCups(ms, api, shell), jobs: createJobs(ms, api, shell),
    table: createTable(ms, api, shell), results: createResults(ms, api, shell), scorers: createScorers(ms, api, shell),
    squad: createSquadStatus(ms, api, shell), news: createNews(ms, api, shell), report: createReport(ms, api, shell),
    ratings: createRatingsScreen(ms, api, shell), career: createCareerScreen(ms, api, shell),   // U65
    dugout: createDugout(ms, api, shell),   // U76
    rival: createRival(ms, api, shell),   // U86
    history: createHistory(ms, api, shell),   // U77
    end: createEnd(ms, api, shell), sacked: createSacked(ms, api, shell),
  };
  return { screens, shell };
}
