// mgr-ui/common.js — U21 B-MKT: what the v2 manager screens share: the frame (top bar, rail /
// compact tabs, bottom bar) from the career, the rail's actions (v2 screens or the legacy
// 320×256 screens through manager-screens.js), the SAVE modal, the toasts for new CPU bids,
// and a few drawing helpers.

import { UI } from '../../ui/palette.js';
import { ICON } from '../../ui/icons.js';
import { drawFrame, NAV_ITEMS } from '../../ui/frame.js';
import { T, TR, tw, fit, fillRect, strokeRect, pane } from '../../ui/kit.js';
import { frameModel } from './model.js';
import { clubName } from '../../manager/season.js';
import { fmtMoney } from '../../manager/finance.js';

const C = UI;

/** The rail: frame.js NAV_ITEMS + TRANSFERS after OFFERS. */
export const MGR_NAV = Object.freeze([
  ...NAV_ITEMS.slice(0, 5),
  { id: 'transfers', icon: ICON.chart, label: 'TRANSFERS', help: "THIS SEASON'S MOVES" },
  ...NAV_ITEMS.slice(5),
]);

/** Short labels for compact panes. */
export const yes = (b) => !!b;

/**
 * shell = createShell(ms, api): the frame + navigation shared by the v2 screens.
 *   shell.frame(ui, uctx, active, { badgeDrop }) → content rect
 *   shell.nav(ui, id, x, y)  (rail / tab action)
 */
export function createShell(ms, api) {
  const st = ms.v2 || (ms.v2 = { seenBids: null, toasted: 0 });

  function saveModal(ui) {
    ui.modal({
      title: 'SAVE',
      lines: ['THE CAREER SAVES ITSELF AFTER EVERY', 'MATCHDAY AND EVERY DEAL.', { s: 'EXPORT: A FILE YOU CAN IMPORT LATER', ink: C.GR }],
      buttons: [
        { label: 'EXPORT FILE', kind: 'normal', run: () => { api.exportSave(); ui.toast({ kind: 'done', lines: ['SAVE EXPORTED'] }); } },
        { label: 'SAVE AND QUIT', kind: 'primary', run: () => api.saveAndQuit() },
        { label: 'CANCEL', cancel: true },
      ],
      def: 2,
    });
  }

  /** Popups of the compact tabs that stand for several screens. */
  const TAB_MENUS = {
    squad: () => [
      { label: 'SQUAD STATUS', run: () => api.openSquadStatus() },
      { label: 'SQUAD + TACTIC', disabled: !api.hasTactics(), run: () => api.tactics() },
    ],
    club: (ui) => [
      { label: 'CONTRACTS', run: () => api.openContracts() },
      { label: 'FINANCES', run: () => api.openFinances() },
      { label: 'THE BOARD', run: () => api.openBoard() },
      '-',
      { label: 'SAVE...', run: () => saveModal(ui) },
    ],
    league: (ui) => [
      { label: 'LEAGUE TABLE', run: () => api.openTable() },
      { label: 'RESULTS', run: () => { if (!api.openResults()) ui.toast({ kind: 'info', lines: ['NO RESULTS YET'] }); } },
      { label: 'TOP SCORERS', run: () => api.openScorers() },
      { label: 'NEWS', run: () => api.openNews() },
    ],
  };

  /** A rail item / compact tab: v2 screens, legacy screens, popups. */
  function nav(ui, id, x = 0, y = 0) {
    const compact = ui.mode === 'compact';
    if (compact && TAB_MENUS[id]) { ui.popup(TAB_MENUS[id](ui), x, y - 60); return; }
    switch (id) {
      case 'hub': api.hub(); return;
      case 'squad': api.openSquadStatus(); return;
      case 'tactics': if (api.hasTactics()) api.tactics(); return;
      case 'market': api.openMarket(); return;
      case 'offers': api.openOffers(); return;
      case 'transfers': api.openTrf(); return;
      case 'contracts': api.openContracts(); return;
      case 'finances': api.openFinances(); return;
      case 'board': api.openBoard(); return;
      case 'league': api.openTable(); return;
      case 'results': if (!api.openResults()) ui.toast({ kind: 'info', lines: ['NO RESULTS YET', 'PLAY OR SIMULATE THE FIRST MATCHDAY'] }); return;
      case 'news': api.openNews(); return;
      case 'save': saveModal(ui); return;
      default: break;
    }
  }

  /** New CPU bids since the last look → a toast each (newest 2), click = OFFERS. */
  function bidToasts(ui) {
    const c = api.c(), w = api.world(), inbox = c?.mkt?.inbox || [];
    if (st.career !== c) { st.career = c; st.seenBids = null; }   // another career: seed again, no toasts
    const keys = inbox.map((b) => `${c.year}:${b.id}:${b.from}:${b.fee | 0}:${b.loan ? 1 : 0}`);
    if (!st.seenBids) { st.seenBids = new Set(keys); return; }
    const fresh = inbox.filter((b, i) => !st.seenBids.has(keys[i]));
    for (const k of keys) st.seenBids.add(k);
    for (const b of fresh.slice(-2)) {
      const p = w.playerById.get(b.id);
      ui.toast({ kind: 'offer', lines: [b.loan ? `LOAN BID: ${fit(clubName(w, b.from), 130)}` : `BID RECEIVED: ${fit(clubName(w, b.from), 100)} ${fmtMoney(b.fee)}`, { s: `FOR ${api.pShort(p)} - ANSWER IN OFFERS`, ink: C.GR }], go: () => api.openOffers() });
    }
  }

  function frame(ui, uctx, active, opts = {}) {
    const c = api.c(), w = api.world();
    const model = frameModel(c, w, { offers: c?.mkt?.inbox?.length || 0, expiring: api.expiryWarning() });
    if (opts.badgeDrop) model.badgeDrop = opts.badgeDrop;
    bidToasts(ui);
    return drawFrame(ui, model, {
      active, mode: uctx.mode, nav: MGR_NAV,
      onNav: (it) => { const r = ui.rect('nav:' + it.id); nav(ui, it.id, r ? r.x0 : 0, r ? r.y0 : 0); },
    });
  }

  return { frame, nav, saveModal, state: st };
}

// ---------------------------------------------------------------- drawing helpers
/** A key / value row: grey label, value in `ink` (fit to w). */
export function kv(L, x, y, k, v, { kw = 48, w = 200, ink = C.W } = {}) {
  T(L, k, x, y, C.GR);
  T(L, fit(String(v), w - kw), x + kw, y, ink);
}
/** Section caption (cyan) with a thin rule to x1. */
export function section(L, s, x, y, x1, ink = C.CY) {
  T(L, s, x, y, ink);
  const a = x + tw(s) + 4;
  if (a < x1) fillRect(L, a, y + 4, x1, y + 4, C.HI);
}
/** A one-line inline message box (answers): coloured edge + text. */
export function answerLine(L, x0, y, x1, s, ink) {
  if (!s) return;
  fillRect(L, x0, y - 2, x1, y + 8, C.LO);
  fillRect(L, x0, y - 2, x0 + 1, y + 8, ink);
  T(L, fit(s, x1 - x0 - 8), x0 + 5, y, ink === C.GR ? C.W : ink);
}
/** The tab row of the compact market group (MARKET | OFFERS | TRANSFERS). */
export function marketTabs(ui, api, x, y, active) {
  const c = api.c(), n = c?.mkt?.inbox?.length || 0;
  const labels = ['MARKET', n ? `OFFERS ${n}` : 'OFFERS', 'TRANSFERS'];
  const ids = ['market', 'offers', 'trf'];
  const L = ui.layer;
  let tx = x;
  for (let i = 0; i < 3; i++) {
    const on = ids[i] === active, wdt = tw(labels[i]) + 12;
    const r = ui.region('mtab:' + ids[i], tx, y, tx + wdt, y + 12, { group: 'mtabs', ring: 'box', fire: on ? null : () => (i === 0 ? api.openMarket() : i === 1 ? api.openOffers() : api.openTrf()) });
    fillRect(L, tx, y, tx + wdt, y + 12, on ? C.P : r.hover ? C.HI : C.LO);
    strokeRect(L, tx, y, tx + wdt, y + 12, on ? C.W : C.HI);
    T(L, labels[i], tx + 6, y + 3, on ? C.Y : C.W);
    tx += wdt + 2;
  }
  return tx - x;
}
export { pane, T, TR, fit, tw, fillRect, strokeRect };
