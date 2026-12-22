// mgr-ui/offers.js — U21 B-MKT: the v2 OFFERS screen: the CPU bids for the user's players as a
// table, the selected bid's facts, ACCEPT (confirmed by a modal; danger border for a key player) /
// REJECT / ASK FOR MORE (manager-screens.js doBid → season.js answerUserBid), answers as toasts.

import { r100 } from '../../r100.js';   // U65: ratings shown 1-100
import { UI } from '../../ui/palette.js';
import { T, TR, TC, fit, pane } from '../../ui/kit.js';
import { button, stepper, table } from '../../ui/widgets.js';
import { sellerStance, roleOf, windowAt } from '../../manager/transfer.js';
import { clubName } from '../../manager/season.js';
import { SELL_HOW, saleSplit, cutOf } from '../../manager/deals.js';   // U79
import { fmtMoney } from '../../manager/finance.js';
import { ageOn } from '../../manager/squad.js';
import { answerLine, marketTabs } from './common.js';

const C = UI;
const ROLE = { key: 'KEY PLAYER', xi: 'FIRST TEAM', bench: 'SQUAD PLAYER', surplus: 'SURPLUS' };

export function createOffers(ms, api, shell) {
  const c = () => api.c(), w = () => api.world();

  const st = { how: 0 };   // U79: how the sale is paid (SELL_HOW)
  function answer(ui, action, how = 0) {
    api.doBid(action, how); st.how = 0;
    const m = ms.oMsg;
    if (m) ui.toast({ kind: m[1] === api.U()[0] ? 'done' : m[1] === C.R ? 'bad' : 'info', lines: [m[0]] });
  }
  function acceptModal(ui, b) {
    const how = b.loan ? 0 : st.how, sp = b.loan ? null : saleSplit(b.fee, how), cut = sp ? cutOf(c(), b.id, sp.total) : 0;
    const wd = w(), p = wd.playerById.get(b.id), key = roleOf(wd, c().user.club, b.id) === 'key';
    ui.modal({
      title: b.loan ? 'LOAN HIM OUT?' : 'SELL HIM?',
      danger: key,
      lines: [b.loan ? `${api.pShort(p)} ON LOAN TO ${clubName(wd, b.from)}` : `${api.pShort(p)} TO ${clubName(wd, b.from)}`,
        b.loan ? { s: 'HE COMES BACK IN THE SUMMER', ink: C.GR } : { s: `FOR ${fmtMoney(sp.total)} (VALUE ${fmtMoney(p?.value || 0)})`, ink: C.GR },
        ...(how ? [{ s: sp.later ? `${fmtMoney(sp.now)} NOW, ${fmtMoney(sp.later)} NEXT SUMMER` : `PLUS ${sp.pct}% OF HIS NEXT SALE`, ink: C.CY }] : []),
        ...(cut ? [{ s: `${fmtMoney(cut)} OF IT GOES TO HIS OLD CLUB`, ink: C.OR }] : []),
        ...(key ? [{ s: 'HE IS ONE OF YOUR KEY PLAYERS', ink: C.R }] : [])],
      buttons: [{ label: b.loan ? 'LOAN HIM' : 'SELL', kind: key ? 'danger' : 'primary', run: () => answer(ui, 'accept', how) }, { label: 'CANCEL', cancel: true }],
      def: key ? 1 : 0,
    });
  }

  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'offers');
    const L = ui.layer, cr = c(), wd = w(), inbox = cr.mkt?.inbox || [];
    const compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y1 = rect.y1 - 3;
    let Y0 = rect.y0 + 3;
    if (compact) { marketTabs(ui, api, X0, Y0, 'offers'); Y0 += 15; }
    ms.oSel = Math.max(0, Math.min(inbox.length - 1, ms.oSel | 0));
    const b = inbox[ms.oSel];
    const detH = compact ? 76 : 100;
    const ty1 = Y1 - detH - 5;
    const rows = inbox.map((x, i) => ({ ...x, i, p: wd.playerById.get(x.id) }));
    const nameW = compact ? 76 : 96;
    table(ui, 'of:list', [X0, Y0, X1, ty1], {
      columns: [
        { key: 'name', label: 'PLAYER', w: nameW, fmt: (r) => api.pShort(r.p) },
        { key: 'pos', label: 'POS', w: 24, fmt: (r) => r.p?.pos || '', ink: C.GR },
        { key: 'age', label: 'AGE', w: 24, align: 'r', fmt: (r) => String(ageOn(r.p?.birth, cr.year) ?? '-'), ink: C.GR },
        { key: 'ovr', label: 'OVR', w: 32, align: 'r', fmt: (r) => (r.p ? r100(r.p.ovr) : ''), ink: (r) => ((r.p?.ovr || 0) >= 8 ? C.Y : C.W) },
        { key: 'from', label: 'FROM', w: compact ? 96 : 130, fmt: (r) => clubName(wd, r.from) },
        { key: 'fee', label: 'BID', w: 50, align: 'r', fmt: (r) => (r.loan ? 'LOAN' : fmtMoney(r.fee)), ink: (r) => (r.loan ? C.CY : C.Y) },
        { key: 'value', label: 'VALUE', w: 50, align: 'r', fmt: (r) => fmtMoney(r.p?.value || 0), ink: C.GR },
        { key: 'ends', label: 'ENDS', w: 40, align: 'r', fmt: (r) => `${Math.max(0, r.until - (cr.week | 0))} WK`, ink: (r) => (r.until - (cr.week | 0) <= 1 ? C.R : C.GR) },
      ],
      rows, selected: b ? ms.oSel : -1, rowKey: (r) => `${r.id}:${r.from}`,
      onSelect: (r) => { ms.oSel = r.i; ms.oMsg = null; st.how = 0; }, onFire: (r) => { ms.oSel = r.i; ui.focus('of:accept'); },
      rowHelp: (r) => (r.loan ? `${clubName(wd, r.from)} WANT HIM ON LOAN` : `${clubName(wd, r.from)} BID ${fmtMoney(r.fee)}${r.r ? ' - FINAL OFFER' : ''}`),
      rowCtx: (r) => [
        { label: r.loan ? 'ACCEPT THE LOAN...' : 'ACCEPT...', run: () => { ms.oSel = r.i; acceptModal(ui, inbox[r.i]); } },
        { label: 'REJECT', run: () => { ms.oSel = r.i; answer(ui, 'reject'); } },
        { label: 'ASK FOR MORE', disabled: !!(r.loan || r.r), run: () => { ms.oSel = r.i; answer(ui, 'counter'); } },
      ],
      empty: windowAt(cr).open ? 'NO OFFERS FOR YOUR PLAYERS' : 'NO OFFERS - THE WINDOW IS SHUT',
    });
    // the selected bid
    const dy0 = ty1 + 5;
    if (!b) {
      pane(L, X0, dy0, X1, Y1, { title: 'HOW TO GET OFFERS' });
      T(L, fit('PUT PLAYERS ON THE TRANSFER OR LOAN LIST IN CONTRACTS:', X1 - X0 - 12), X0 + 6, dy0 + 16, C.GR);
      T(L, fit('CPU CLUBS BID MORE OFTEN FOR LISTED PLAYERS', X1 - X0 - 12), X0 + 6, dy0 + 26, C.GR);
      button(ui, 'of:contracts', X0 + 6, Y1 - 18, 'CONTRACTS', { group: 'acts', fire: () => api.openContracts() });
      if (ms.oMsg) answerLine(L, X0 + 90, Y1 - 15, X1 - 6, ms.oMsg[0], ms.oMsg[1] === api.U()[0] ? C.Y : ms.oMsg[1] === C.R ? C.R : C.CY);
      return;
    }
    const p = wd.playerById.get(b.id), s = sellerStance(cr, wd, b.id), key = roleOf(wd, cr.user.club, b.id) === 'key';
    pane(L, X0, dy0, X1, Y1, { title: b.loan ? `${clubName(wd, b.from)} WANT ${api.pShort(p)} ON LOAN` : `${clubName(wd, b.from)} BID ${fmtMoney(b.fee)} FOR ${api.pShort(p)}`, right: b.r ? 'FINAL OFFER' : null, rightInk: C.OR });
    let y = dy0 + 15;
    const col = (x, k, v, ink = C.W) => { T(L, k, x, y, C.GR); T(L, v, x + 54, y, ink); };
    const cw = ((X1 - X0) / (compact ? 2 : 3)) | 0;
    col(X0 + 6, 'VALUE', fmtMoney(p?.value || 0)); col(X0 + 6 + cw, 'ASKING', fmtMoney(s.asking));
    if (!compact) col(X0 + 6 + 2 * cw, 'WAGE', `${api.fmtWage(p?.contract?.wage || 0)}/M`);
    y += 10;
    col(X0 + 6, 'CONTRACT', p?.contract ? `JUNE ${p.contract.until}` : '-'); col(X0 + 6 + cw, 'ROLE', ROLE[roleOf(wd, cr.user.club, b.id)] || '-', key ? C.R : C.W);
    if (!compact) { const wk = Math.max(0, b.until - (cr.week | 0)); col(X0 + 6 + 2 * cw, 'ENDS IN', `${wk} WEEK${wk === 1 ? '' : 'S'}`, wk <= 1 ? C.R : C.W); }
    y += 12;
    if (!b.loan) {   // U79: how they pay
      const S = SELL_HOW[st.how], sp = saleSplit(b.fee, st.how), n = SELL_HOW.length;
      const sw = stepper(ui, 'of:how', X0 + 6, y - 1, S.name, { w: 62, group: 'how', onDec: () => { st.how = (st.how + n - 1) % n; }, onInc: () => { st.how = (st.how + 1) % n; }, tip: ['HOW THEY PAY YOU'] });
      T(L, fit(`${fmtMoney(sp.total)} - ${S.text}`, X1 - X0 - sw - 18), X0 + 6 + sw + 6, y + 2, st.how ? C.CY : C.GR);
      y += 15;
    }
    if (ms.oMsg && y + 10 < Y1 - 20) answerLine(L, X0 + 6, y, X1 - 6, ms.oMsg[0], ms.oMsg[1] === api.U()[0] ? C.Y : ms.oMsg[1] === C.R ? C.R : C.CY);
    let bx = X0 + 6;
    const by = Y1 - 18;
    bx += button(ui, 'of:accept', bx, by, b.loan ? 'ACCEPT LOAN' : 'ACCEPT', { kind: key ? 'danger' : 'primary', group: 'acts', fire: () => acceptModal(ui, b), help: key ? 'A KEY PLAYER: THINK TWICE' : 'ACCEPT THE OFFER (CONFIRM NEXT)' }) + 6;
    bx += button(ui, 'of:reject', bx, by, 'REJECT', { group: 'acts', fire: () => answer(ui, 'reject'), help: 'TURN THE OFFER DOWN' }) + 6;
    button(ui, 'of:more', bx, by, 'ASK FOR MORE', { group: 'acts', disabled: !!(b.loan || b.r), fire: () => answer(ui, 'counter'), tip: b.r ? ['THEIR FINAL OFFER'] : b.loan ? ['NO HAGGLING OVER A LOAN'] : ['ASK FOR MORE', { s: 'THEY MAY RAISE IT - OR WALK AWAY', ink: C.BR }] });
    TR(L, `${inbox.length} OFFER${inbox.length === 1 ? '' : 'S'}`, X1 - 6, by + 3, C.GR);
    void TC;
  }

  return { id: 'offers', draw, event: () => false, acceptModal, answer };
}
