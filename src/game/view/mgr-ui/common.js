// mgr-ui/common.js — U21 B-MKT: what the v2 manager screens share: the frame (top bar, rail /
// compact tabs, bottom bar) from the career, the rail's actions (v2 screens or the legacy
// 320×256 screens through manager-screens.js), the SAVE modal, the toasts for new CPU bids,
// and a few drawing helpers.

import { UI } from '../../ui/palette.js';
import { ICON } from '../../ui/icons.js';
import { drawFrame, NAV_ITEMS } from '../../ui/frame.js';
import { T, TR, TC, tw, fit, fillRect, strokeRect, pane, icon, hints as drawHints, hintsW, miniBadge, NS } from '../../ui/kit.js';
import { HINTS } from '../../ui/frame.js';
import { tabs } from '../../ui/widgets.js';
import { frameModel } from './model.js';
import { clubName } from '../../manager/season.js';
import { fmtMoney } from '../../manager/finance.js';
import { bizPending } from '../../manager/business.js';

const C = UI;

/** The rail: frame.js NAV_ITEMS + TRANSFERS after OFFERS + CONTROLS at the end (U24, D-U24-6). */
export const MGR_NAV = Object.freeze([
  ...NAV_ITEMS.slice(0, 6),
  { id: 'scouts', icon: ICON.search, label: 'SCOUTS', help: 'YOUR SCOUTS, THEIR REPORTS AND THE NEXT RIVAL' },   // U62
  { id: 'transfers', icon: ICON.chart, label: 'TRANSFERS', help: "THIS SEASON'S MOVES" },
  ...NAV_ITEMS.slice(6),
  { id: 'controls', icon: ICON.pad, label: 'CONTROLS', help: 'KEYS AND PAD BUTTONS FOR THE MATCHES' },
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
      { label: api.c().club?.talks.length ? 'STAFF + MORALE !' : 'STAFF + MORALE', disabled: !api.c().club, run: () => api.openStaff() },   // U63
      { label: 'SQUAD + TACTIC', disabled: !api.hasTactics(), run: () => api.tactics() },
    ],
    club: (ui) => [
      { label: 'CONTRACTS', run: () => api.openContracts() },
      { label: 'FINANCES', run: () => api.openFinances() },
      { label: api.c().biz && bizPending(api.c()).length ? 'BUSINESS !' : 'BUSINESS', disabled: !api.c().biz, run: () => api.openBusiness() },   // U62
      { label: 'THE BOARD', run: () => api.openBoard() },
      '-',
      { label: 'SAVE...', run: () => saveModal(ui) },
      { label: 'CONTROLS', run: () => api.openControls() },   // U24 (D-U24-6)
    ],
    league: (ui) => [
      { label: 'LEAGUE TABLE', run: () => api.openTable() },
      { label: 'RESULTS', run: () => { if (!api.openResults()) ui.toast({ kind: 'info', lines: ['NO RESULTS YET'] }); } },
      { label: 'CUPS', disabled: !api.c().cups, run: () => api.openCups() },   // U64
      { label: 'HISTORY', run: () => api.openHistory(0) }, { label: 'NATIONAL TEAMS', run: () => api.openHistory(3) },   // U77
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
      case 'cups': api.openCups(); return;
      case 'staff': api.openStaff(); return;
      case 'scouts': api.openScouts(); return;
      case 'transfers': api.openTrf(); return;
      case 'contracts': api.openContracts(); return;
      case 'finances': api.openFinances(); return;
      case 'business': api.openBusiness(); return;
      case 'board': api.openBoard(); return;
      case 'league': api.openTable(); return;
      case 'results': if (!api.openResults()) ui.toast({ kind: 'info', lines: ['NO RESULTS YET', 'PLAY OR SIMULATE THE FIRST MATCHDAY'] }); return;
      case 'news': api.openNews(); return;
      case 'save': saveModal(ui); return;
      case 'controls': api.openControls(); return;   // U24 (D-U24-6): the CONTROLS screen; BACK returns here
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
    const model = frameModel(c, w, { offers: c?.mkt?.inbox?.length || 0, expiring: api.expiryWarning(), business: bizPending(c).length, boys: c?.scout?.boys.length || 0, talks: c?.club?.talks.length || 0 });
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
  const labels = ['MARKET', n ? `OFFERS ${n}` : 'OFFERS', 'TRANSFERS', ...(c?.scout ? ['SCOUTS'] : [])];   // U62: SCOUTS
  const ids = ['market', 'offers', 'trf', 'scouts'];
  const L = ui.layer;
  let tx = x;
  for (let i = 0; i < labels.length; i++) {
    const on = ids[i] === active, wdt = tw(labels[i]) + 12;
    const r = ui.region('mtab:' + ids[i], tx, y, tx + wdt, y + 12, { group: 'mtabs', ring: 'box', fire: on ? null : () => (i === 0 ? api.openMarket() : i === 1 ? api.openOffers() : i === 2 ? api.openTrf() : api.openScouts()) });
    fillRect(L, tx, y, tx + wdt, y + 12, on ? C.P : r.hover ? C.HI : C.LO);
    strokeRect(L, tx, y, tx + wdt, y + 12, on ? C.W : C.HI);
    T(L, labels[i], tx + 6, y + 3, on ? C.Y : C.W);
    tx += wdt + 2;
  }
  return tx - x;
}

// ---------------------------------------------------------------- U21 C
/**
 * The chrome of the screens without a career (entry, league / club pick) and of a sacked career:
 * the frame's top bar (an icon + title | right text) and bottom bar (help line + the device's
 * hints), no rail / tabs. Returns the content rect (the whole width).
 */
export function bareFrame(ui, uctx, title, { right = null, rightInk = C.GR, ic = ICON.home, colours = null } = {}) {
  const L = ui.layer, W = L.w, H = L.h, compact = uctx.mode === 'compact';
  const tb = compact ? 12 : 14;
  fillRect(L, 0, 0, W - 1, tb, C.LO); fillRect(L, 0, tb + 1, W - 1, tb + 1, compact ? C.K : C.HI);
  if (!compact) fillRect(L, 0, tb + 2, W - 1, tb + 2, C.K);
  if (colours) miniBadge(L, 4, compact ? 1 : 2, colours[0], colours[1]);
  else icon(L, ic, 5, compact ? 3 : 4, C.Y);
  T(L, title, 19, compact ? 3 : 4, C.W);
  if (right) TR(L, fit(right, W - 40 - tw(title)), W - 5, compact ? 3 : 4, rightInk);
  const d = ui.device || 'mouse';
  const hi = HINTS[d] || HINTS.mouse;
  let y1;
  if (compact) {
    const hy = H - 12;
    fillRect(L, 0, hy, W - 1, hy, C.HI); fillRect(L, 0, hy + 1, W - 1, H - 1, C.LO);
    const items = d === 'touch' ? [] : hi, hw = hintsW(items);
    if (items.length) drawHints(L, items, 0, hy + 1, { xr: W - 4 });
    if (ui.help) T(L, fit(ui.help, W - 8 - hw - 8), 4, hy + 2, C.W);
    y1 = hy - 1;
  } else {
    fillRect(L, 0, H - 14, W - 1, H - 14, C.HI); fillRect(L, 0, H - 13, W - 1, H - 1, C.LO);
    const hw = hintsW(hi);
    drawHints(L, hi, 0, H - 11, { xr: W - 4 });
    if (ui.help) { icon(L, ICON.ok, 4, H - 10, C.CY); T(L, fit(ui.help, W - 4 - hw - 16 - 14), 14, H - 9, C.W); }
    y1 = H - 15;
  }
  const rect = { x0: 0, y0: compact ? tb + 2 : tb + 3, x1: W - 1, y1 };
  ui.content = rect;
  return rect;
}

/** The LEAGUE group's sub-tabs (TABLE / RESULTS / SCORERS): returns the width. */
export function leagueTabs(ui, api, x, y, active) {
  const labels = ['TABLE', 'RESULTS', 'SCORERS'], ids = ['table', 'results', 'scorers'];
  return tabs(ui, 'lgtab', x, y, labels, ids.indexOf(active), (i) => {
    if (ids[i] === active) return;
    if (i === 0) api.openTable();
    else if (i === 1) { if (!api.openResults()) ui.toast({ kind: 'info', lines: ['NO RESULTS YET', 'PLAY OR SIMULATE THE FIRST MATCHDAY'] }); }
    else api.openScorersOf();
  }, { group: 'lgtabs', tips: [['LEAGUE TABLES'], ['RESULTS BY MATCHDAY'], ['TOP SCORERS']] });
}
/** A title line for a screen's first row: white caption + grey sub text. */
export function header(L, x, y, title, sub = null, x1 = null) {
  T(L, title, x, y, C.W);
  if (sub) T(L, fit(sub, (x1 ?? L.w) - x - tw(title) - 12), x + tw(title) + 8, y, C.GR);
}
/** A signed money string (+1.2M / -300K / 0). */
export const signedMoney = (x) => `${x > 0 ? '+' : ''}${fmtMoney(x)}`;

export { pane, T, TR, TC, fit, tw, fillRect, strokeRect, NS };
