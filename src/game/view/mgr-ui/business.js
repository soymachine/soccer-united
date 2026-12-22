// mgr-ui/business.js — U62: the BUSINESS screen: SPONSORS (shirt, kit maker), BOARDS and EUROPE (U67: the pitch boards,
// the ladder of the country's advertisers, the exclusive European set), TV + TICKETS,
// STADIUM (new stands) and BANK (loans). Every choice has a default the board takes by itself (business.js).

import { UI, BOARD_INK } from '../../ui/palette.js';
import { T, TR, TC, tw, fit, pane, fillRect, meter, plot } from '../../ui/kit.js';
import { drawSmall } from '../../../engine/render/font3x5.js';
import { drawPanel, panelWidth } from '../../../engine/render/boards.js';   // U67
import { brandStyle } from '../../../engine/render/board-brands.js';
import { standing, prestige, euroCup, landOf, BO, LADDER, EURO, EURO_MIN, TIERS } from '../../manager/boards.js';
import { button, tabs } from '../../ui/widgets.js';
import { nextUserFixture, ordinal } from '../../manager/season.js';
import { fmtMoney, seasonIncome, ticketPrice } from '../../manager/finance.js';
import {
  BIZ, KIND_TEXT, TICKET_TEXT, boardOffer, signSponsor, sellBoard, bizPending, setAuto, onTv, tvFee, setTv, setTicket,
  groundNow, buildOptions, buildStand, bankTerms, loanQuote, takeLoan, payoffOf, payOffLoan, debtOf,
} from '../../manager/business.js';
import { section } from './common.js';

const C = UI;
const TABS = ['SPONSORS', 'BOARDS', 'EUROPE', 'TV + TICKETS', 'STADIUM', 'BANK'], PANEL = 20;   // PANEL = a board's height, as in the match

export function createBusiness(ms, api, shell) {
  const st = { tab: 0, part: 1, term: 1 };
  const done = (ui, lines) => { api.save(); ui.toast({ kind: 'done', lines }); ui.redraw?.(); };
  const no = (ui, lines) => ui.toast({ kind: 'info', lines });
  const until = (c, y) => (y > c.year ? `UNTIL JUNE ${y + 1}` : 'THIS SEASON');

  /** Lines of text inside a pane: [text, ink, right text, right ink] rows. */
  function rows(L, x0, x1, y, list) {
    for (const [a, ink, b, bi] of list) {
      T(L, fit(a, x1 - x0 - 12 - (b ? tw(b) + 6 : 0)), x0 + 6, y, ink ?? C.GR);
      if (b) TR(L, b, x1 - 6, y, bi ?? C.W);
      y += 10;
    }
    return y;
  }
  function dealRows(c, d) {
    return [
      [d.b, C.Y], ['A SEASON', C.GR, fmtMoney(d.base), C.W],
      d.bonus ? [d.goal === 1 ? 'IF CHAMPIONS' : `IF ${ordinal(d.goal)} OR BETTER`, C.GR, `+${fmtMoney(d.bonus)}`, C.GA] : d.sign ? ['ON SIGNING', C.GR, `+${fmtMoney(d.sign)}`, C.GA] : ['NO CONDITIONS', C.GR],
      [until(c, d.until), C.GR],
    ];
  }
  function slotPane(ui, x0, y0, x1, y1, slot, title) {
    const L = ui.layer, c = api.c(), b = c.biz, d = b[slot], offers = b.offers?.[slot];
    pane(L, x0, y0, x1, y1, { title, right: d ? 'SIGNED' : offers ? 'CHOOSE ONE' : null, rightInk: d ? C.GA : C.Y });
    if (d) { rows(L, x0, x1, y0 + 16, dealRows(c, d)); return; }
    if (!offers) { rows(L, x0, x1, y0 + 16, [['NEW OFFERS NEXT SEASON', C.GR]]); return; }
    const w = ((x1 - x0) / offers.length) | 0;
    offers.forEach((o, i) => {
      const a = x0 + i * w, z = a + w - 1;
      if (i) fillRect(L, a, y0 + 13, a, y1 - 2, C.HI);
      T(L, KIND_TEXT[o.kind], a + 6, y0 + 16, C.CY);
      rows(L, a, z, y0 + 27, dealRows(c, o));
      button(ui, `bz:${slot}:${i}`, z - 54, y1 - 16, 'SIGN', { w: 48, kind: 'primary', group: slot, disabled: c.finished,
        help: `SIGN ${o.b} - ${KIND_TEXT[o.kind]}`, fire: () => { if (signSponsor(c, slot, i).ok) done(ui, [`${o.b} SIGNED`, `${fmtMoney(o.base)} A SEASON`]); } });
    });
  }
  /** The brand's own board, as it stands by the pitch; cut at x1. → its width */
  function preview(L, x, y, x1, name, dim = false) {
    const w = Math.min(panelWidth(name), x1 - x + 1), g = brandStyle(name).g;   // locked: grey lettering on a dark board
    drawPanel((c, r, k) => { if (c >= x && c < x + w) plot(L, c, y + r, dim ? (r > PANEL - 3 ? C.K : k === g ? C.LO : C.GR) : BOARD_INK[k] ?? C.W); }, PANEL, x, name);
    return w;
  }
  const signed = (v) => `${v > 0 ? '+' : ''}${v}`;
  /** U67: the three boards of the ground and the ladder of the country's advertisers. */
  function boards(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), w = api.world(), b = c.biz, s = standing(c, w), lad = LADDER[landOf(w, c.user.club)];
    const row = Math.min(28, Math.floor((y1 - y0 - 36) / 7)), py = y0 + 14 + 3 * row + 3, name = lad ? `${TIERS[s.tier]} ADVERTISERS` : 'YOUR GROUND';
    pane(L, x0, y0, x1, py - 4, { title: 'YOUR THREE BOARDS', right: 'PRICES MOVE EVERY MATCHDAY', rightInk: C.GR });
    for (let i = 0; i < 3; i++) {
      const y = y0 + 15 + i * row, d = b.boards[i], o = d || (c.finished ? null : boardOffer(c, w, i)), ty = y + ((row - 10) >> 1);
      if (!o) { T(L, 'EMPTY', x0 + 6, ty, C.GR); continue; }
      preview(L, x0 + 6, y, x1 - 126, o.b);
      TR(L, fmtMoney(o.base), x1 - 62, ty, d ? C.Y : C.W);
      if (d) TR(L, 'SOLD', x1 - 6, ty, C.GA);
      else button(ui, `bz:board:${i}`, x1 - 54, ty - 3, 'SELL', { w: 48, group: 'boards', help: `SELL IT TO ${o.b} UNTIL THE SEASON ENDS, OR WAIT FOR A BETTER PRICE`, fire: () => { if (sellBoard(c, w, i).ok) done(ui, [`BOARD SOLD TO ${o.b}`]); } });
    }
    if (!lad) return;
    pane(L, x0, py, x1, y1, { title: 'ADVERTISERS OF YOUR COUNTRY', right: `YOUR STANDING ${s.v}: ${name}`, rightInk: C.Y });
    ui.region('bz:standing', x0, py, x1, py + 12, { focus: false, tip: () => ['YOUR STANDING', ...s.parts.map((p) => ({ s: `${p.s} ${signed(p.v)}`, ink: p.v > 0 ? C.P : p.v < 0 ? C.R : C.BR })), { s: s.next ? `${TIERS[s.tier + 1]} ADVERTISERS FROM ${s.next}` : 'THE HIGHEST STEP', ink: C.K }] });
    for (let t = 3; t >= 0; t--) {
      const y = py + 15 + (3 - t) * row, on = t === s.tier, ty = y + ((row - 10) >> 1);
      if (y + PANEL > y1) break;
      if (on) fillRect(L, x0 + 2, y - 1, x1 - 2, y + PANEL, C.HI);
      T(L, TIERS[t], x0 + 6, ty - 4, on ? C.Y : t < s.tier ? C.W : C.GR);
      drawSmall(L, `${t ? `FROM ${BO.at[t]}` : 'EVERYBODY'}  ${signed(Math.round(100 * BO.step * (t - s.base)))}%`, x0 + 6, ty + 6, on ? C.W : C.GR, { shadow: -1 });
      let x = x0 + 74;
      for (const n of lad[t]) { if (x + 40 > x1 - 5) break; x += preview(L, x, y, x1 - 5, n, t > s.tier) + 3; }
    }
  }
  /** U67: the exclusive set of the European nights: prestige, who opens at which step, the partner. */
  function europe(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), w = api.world(), b = c.biz, p = prestige(c, w), cup = euroCup(c), offers = b.offers?.euro, d = b.euro;
    const top = y0 + (y1 - y0 > 240 ? 78 : 62);
    pane(L, x0, y0, x1, top - 4, { title: 'EUROPEAN PARTNER', right: d ? 'SIGNED' : offers ? 'CHOOSE ONE' : null, rightInk: d ? C.GA : C.Y });
    if (d) { preview(L, x0 + 6, y0 + 16, x1 - 130, d.b); TR(L, `${fmtMoney(d.base)} A SEASON`, x1 - 6, y0 + 18, C.W); if (d.round) TR(L, `+${fmtMoney(d.round)} A ROUND`, x1 - 6, y0 + 28, C.GA); }
    else if (offers) offers.forEach((o, i) => {
      const h = Math.floor((top - y0 - 18) / 2), y = y0 + 15 + i * h, ty = y + ((h - 10) >> 1);
      preview(L, x0 + 6, y, x1 - 204, o.b);
      TR(L, o.round ? `${fmtMoney(o.base)} +${fmtMoney(o.round)} A ROUND` : `${fmtMoney(o.base)} FIXED`, x1 - 60, ty, C.W);
      button(ui, `bz:euro:${i}`, x1 - 54, ty - 3, 'SIGN', { w: 48, kind: 'primary', group: 'euro', help: `${o.b}: ${KIND_TEXT[o.kind]}`, fire: () => { if (signSponsor(c, 'euro', i).ok) done(ui, [`${o.b} SIGNED`, 'YOUR EUROPEAN PARTNER']); } });
    });
    else rows(L, x0, x1, y0 + 16, !cup ? [['YOU DO NOT PLAY IN EUROPE THIS SEASON', C.W], ['FINISH HIGH IN THE LEAGUE OR WIN THE NATIONAL CUP', C.GR]]
      : p.v < EURO_MIN ? [['NO EXCLUSIVE BRAND WANTS YOU YET', C.W], [`PRESTIGE ${p.v}: THEY START AT ${EURO_MIN}. YOUR EUROPEAN NIGHTS SHOW YOUR COUNTRY'S BOARDS`, C.GR]] : [['NEW OFFERS NEXT SEASON', C.GR]]);
    pane(L, x0, top, x1, y1, { title: 'ONLY ON EUROPEAN NIGHTS', right: `YOUR PRESTIGE ${p.v}`, rightInk: C.Y });
    const say = p.parts.map((q) => `${q.s} ${q.v}`).join('  +  ');
    T(L, fit(say, x1 - x0 - 12), x0 + 6, top + 15, C.CY);
    const mid = (x0 + x1) >> 1, n = Math.ceil(EURO.length / 2), step = Math.min(27, Math.floor((y1 - top - 28) / n));
    EURO.forEach(([name, min], i) => {
      const x = i < n ? x0 + 6 : mid + 3, y = top + 27 + (i % n) * step, open = p.v >= min, xx = i < n ? mid - 3 : x1 - 6;
      if (step >= PANEL + 1) { preview(L, x, y, xx - 24, name, !open); T(L, String(min), xx - 18, y + 7, open ? C.GA : C.GR); }
      else { fillRect(L, x, y + 1, x + 3, y + 6, open ? C.GA : C.LO); T(L, fit(name, xx - x - 32), x + 8, y, open ? C.W : C.GR); TR(L, String(min), xx, y, open ? C.GA : C.GR); }
    });
  }
  function sponsors(ui, x0, y0, x1, y1) {
    const h = y1 - y0, a = Math.round(h * 0.52);
    slotPane(ui, x0, y0, x1, y0 + a - 3, 'shirt', 'SHIRT SPONSOR');
    slotPane(ui, x0, y0 + a, x1, y1, 'kit', 'KIT MAKER');
  }

  function choice(ui, id, x0, y0, x1, y1, title, on, lines, o) {
    const L = ui.layer;
    pane(L, x0, y0, x1, y1, { title, right: on ? 'CHOSEN' : null, rightInk: C.Y, ...(on ? { band: C.P } : {}) });
    rows(L, x0, x1, y0 + 16, lines);
    if (!on) button(ui, id, x0 + 6, y1 - 16, 'CHOOSE', { w: 56, group: o.group, disabled: o.disabled, help: o.help, fire: o.fire });
  }
  function tvTickets(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), w = api.world(), b = c.biz, inc = seasonIncome(c, w), mid = (x0 + x1) >> 1;
    const hy = y0 + Math.round((y1 - y0) * 0.5), locked = (c.md | 0) > 0;
    section(L, locked ? 'TV RIGHTS - CHOOSE AGAIN NEXT SUMMER' : 'TV RIGHTS - CHOOSE BEFORE THE FIRST MATCH', x0, y0, x1);
    const f = nextUserFixture(c), tvh = { group: 'tv', disabled: locked || c.finished };
    choice(ui, 'bz:tv:share', x0, y0 + 12, mid - 3, hy - 5, 'LEAGUE SHARE', b.tv === 'share', [['ALL SEASON', C.GR, fmtMoney(inc.tv), C.W], ['THE SAME MONEY EVERY MATCHDAY', C.GR]],
      { ...tvh, help: 'SAFE MONEY, SHARED BY THE LEAGUE', fire: () => { if (setTv(c, 'share')) done(ui, ['TV: LEAGUE SHARE']); } });
    choice(ui, 'bz:tv:match', mid + 3, y0 + 12, x1, hy - 5, 'PER TV MATCH', b.tv === 'match', [['FIXED, ALL SEASON', C.GR, fmtMoney(inc.tv * BIZ.tv.fixed), C.W], ['EACH MATCH ON TV', C.GR, `+${fmtMoney(tvFee(c, w))}`, C.GA],
      f && b.tv === 'match' ? [onTv(c, w, f) ? 'NEXT MATCH: ON TV' : 'NEXT MATCH: NOT ON TV', onTv(c, w, f) ? C.Y : C.GR] : ['BIG CLUBS AND THE TOP ARE ON MORE', C.GR]],
      { ...tvh, help: 'PAYS WELL IF YOU ARE A BIG CLUB OR NEAR THE TOP', fire: () => { if (setTv(c, 'match')) done(ui, ['TV: PER MATCH']); } });
    section(L, 'TICKET PRICE', x0, hy, x1);
    const cw = ((x1 - x0) / 3) | 0, pr = ticketPrice(w.leagueById.get(c.user.league), w.clubById.get(c.user.club));
    const say = ['MORE PEOPLE, HAPPY FANS', 'THE USUAL CROWD', 'FEWER PEOPLE, ANGRY FANS'];
    for (let i = 0; i < 3; i++) choice(ui, `bz:tk:${i}`, x0 + i * cw, hy + 12, x0 + (i + 1) * cw - 5, y1 - 16, TICKET_TEXT[i], b.ticket === i,
      [['A TICKET', C.GR, (pr * BIZ.ticket.price[i]).toFixed(2), C.W], [say[i], C.GR]],
      { group: 'tk', disabled: c.finished, help: 'YOU CAN CHANGE THE PRICE AT ANY TIME', fire: () => { setTicket(c, i); done(ui, [`TICKETS: ${TICKET_TEXT[i]}`]); } });
    T(L, 'SUPPORTERS', x0, y1 - 9, C.GR);
    meter(L, x0 + 66, y1 - 10, Math.min(200, x1 - x0 - 110), b.fans / 100, b.fans < 30 ? C.R : b.fans > 65 ? C.GA : C.Y, 7);
    T(L, `${Math.round(b.fans)}%`, x0 + 72 + Math.min(200, x1 - x0 - 110), y1 - 9, C.W);
  }

  function ground(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), w = api.world(), g = groundNow(c, w), top = y0 + 62;
    pane(L, x0, y0, x1, top - 4, { title: 'YOUR GROUND', right: `BALANCE ${fmtMoney(c.fin.bal)}`, rightInk: C.Y });
    let y = rows(L, x0, x1, y0 + 16, [['SEATS', C.GR, String(g.full), C.W], ['BUILT BY YOU', C.GR, String(g.extra), C.W]]);
    if (g.work) {
      T(L, fit(`NEW STAND: ${g.work.seats} SEATS IN ${g.work.left} MATCHDAYS - ${g.full - g.cap} SEATS CLOSED`, x1 - x0 - 12), x0 + 6, y, C.OR);
      meter(L, x0 + 6, y + 10, x1 - x0 - 12, 1 - g.work.left / g.work.n, C.GA, 5);
    } else T(L, 'NO BUILDING WORKS', x0 + 6, y, C.GR);
    const cw = ((x1 - x0) / 3) | 0, names = ['SMALL STAND', 'NEW STAND', 'NEW END'];
    const why = { work: 'WORKS IN PROGRESS', max: 'NO ROOM TO GROW', money: 'NOT ENOUGH MONEY', season: 'WAIT FOR NEXT SEASON' };
    buildOptions(c, w).forEach((o, i) => {
      const a = x0 + i * cw, z = a + cw - 5, yb = Math.min(y1, top + 84);
      pane(L, a, top, z, yb, { title: names[i] });
      rows(L, a, z, top + 16, [['SEATS', C.GR, `+${o.seats}`, C.GA], ['COST', C.GR, fmtMoney(o.cost), C.W], ['WORKS', C.GR, `${o.len} MD`, C.W], ...(o.ok ? [] : [[why[o.why] || '', C.R]])]);
      button(ui, `bz:build:${i}`, a + 6, yb - 16, 'BUILD', { w: 56, group: 'build', kind: 'primary', disabled: !o.ok, help: 'PART OF THE GROUND CLOSES DURING THE WORKS',
        fire: () => ui.modal({ title: names[i], lines: [`${o.seats} SEATS FOR ${fmtMoney(o.cost)}?`, { s: 'PAID NOW - THERE IS NO WAY BACK', ink: C.GR }], def: 1,
          buttons: [{ label: 'BUILD', kind: 'primary', run: () => { if (buildStand(c, w, i).ok) done(ui, ['BUILDING WORKS START']); } }, { label: 'CANCEL', cancel: true }] }) });
    });
  }

  function bank(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), w = api.world(), b = c.biz, t = bankTerms(c, w), mid = x0 + Math.round((x1 - x0) * 0.5);
    pane(L, x0, y0, mid - 3, y1, { title: 'ASK FOR A LOAN', right: `LIMIT ${fmtMoney(t.limit)}`, rightInk: C.GR });
    const o = loanQuote(c, w, st.part, st.term), ax = x0 + 6;
    T(L, 'AMOUNT', ax, y0 + 17, C.GR);
    tabs(ui, 'bz:amt', ax, y0 + 27, BIZ.bank.parts.map((_, i) => fmtMoney(loanQuote(c, w, i, st.term).amt)), st.part, (i) => { st.part = i; }, { group: 'amt' });
    T(L, 'PAID BACK OVER', ax, y0 + 46, C.GR);
    tabs(ui, 'bz:yrs', ax, y0 + 56, BIZ.bank.years.map((n) => `${n} YEAR${n > 1 ? 'S' : ''}`), st.term, (i) => { st.term = i; }, { group: 'yrs' });
    const y = rows(L, x0, mid - 3, y0 + 76, [['INTEREST A YEAR', C.GR, `${(100 * o.rate).toFixed(1)}%`, C.W], ['EACH MATCHDAY', C.GR, `-${fmtMoney(o.pay)}`, C.R],
      ['YOU PAY BACK', C.GR, fmtMoney(o.amt + o.int), C.W], ['TRANSFER BUDGET', C.GR, `+${fmtMoney(o.amt * BIZ.bank.toBudget)}`, C.GA]]);
    button(ui, 'bz:loan', ax, y + 4, 'TAKE THE LOAN', { kind: 'primary', group: 'loan', disabled: !o.ok, help: b.frozen ? 'NO LOANS WHILE THE BOARD FREEZES SPENDING' : 'THE MONEY COMES AT ONCE',
      fire: () => { if (takeLoan(c, w, st.part, st.term).ok) { api.invalidate(); done(ui, [`LOAN OF ${fmtMoney(o.amt)}`]); } } });
    if (!o.ok) T(L, b.frozen ? 'SPENDING IS FROZEN' : b.loans.length >= BIZ.bank.max ? 'THREE LOANS AT MOST' : 'NO CREDIT LEFT', ax + 96, y + 7, C.R);
    pane(L, mid + 3, y0, x1, y1, { title: 'YOUR DEBT', right: fmtMoney(debtOf(c)), rightInk: debtOf(c) ? C.R : C.GR });
    let yy = y0 + 16;
    if (!b.loans.length) yy = rows(L, mid + 3, x1, yy, [['NO LOANS', C.GR]]);
    b.loans.forEach((l, i) => {
      rows(L, mid + 3, x1, yy, [[`LOAN OF ${fmtMoney(l.amt)}`, C.W, `${l.k} MD LEFT`, C.GR], ['EACH MATCHDAY', C.GR, `-${fmtMoney(l.pay)}`, C.R]]);
      button(ui, `bz:pay:${i}`, mid + 9, yy + 20, `CLOSE IT FOR ${fmtMoney(payoffOf(l))}`, { group: 'debt', disabled: c.fin.bal < payoffOf(l), help: 'PAY WHAT IS LEFT AND SAVE MOST OF THE INTEREST', fire: () => { if (payOffLoan(c, i).ok) { api.invalidate(); done(ui, ['LOAN PAID BACK']); } else no(ui, ['NOT ENOUGH MONEY']); } });
      yy += 40;
    });
    if (yy + 34 < y1) rows(L, mid + 3, x1, y1 - 32, c.fin.bal < 0
      ? [[`IN THE RED FOR ${b.red} MATCHDAYS`, C.R], [b.frozen ? 'TRANSFERS ARE FROZEN' : `AT ${BIZ.bank.freeze} THE BOARD FREEZES TRANSFERS`, C.R], [`AT ${BIZ.bank.sell} IT SELLS PLAYERS`, C.R]]
      : [['A NEGATIVE BALANCE COSTS MORE THAN', C.GR], ['A LOAN AND THE BOARD STOPS TRANSFERS', C.GR]]);
  }

  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'business'), c = api.c(), L = ui.layer;
    if (!c.biz) return;
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3, pend = bizPending(c);
    tabs(ui, 'bz:tab', X0, Y0, TABS.map((t, i) => ([['shirt', 'kit'], ['boards'], ['euro']][i]?.some((q) => pend.includes(q)) ? `${t} !` : t)), st.tab, (i) => { st.tab = i; }, { group: 'bztabs' });
    const lab = `${L.w < 560 ? 'AUTO' : 'BOARD DECIDES'}: ${c.biz.auto ? 'ON' : 'OFF'}`, bw = tw(lab) + 12;
    button(ui, 'bz:auto', X1 - bw, Y0, lab, { w: bw, group: 'bzauto', help: 'ON: THE BOARD SIGNS THE SAFE DEALS FOR YOU, EVERY SEASON', fire: () => { setAuto(c, api.world(), !c.biz.auto); api.save(); } });
    const y = Y0 + 17;
    [sponsors, boards, europe, tvTickets, ground, bank][st.tab](ui, X0, y, X1, Y1);
    void TC; void L;
  }
  return { id: 'biz', draw, event: (ev) => ev.type !== 'back', setTab: (i) => { st.tab = i; } };
}
