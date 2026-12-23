// mgr-ui/market.js — U21 B-MKT: the v2 TRANSFER MARKET (propA_market.png + propC's shortlist):
// filter chips + "+ ADD" dropdown, NAME box, result count; a sortable, scrolling table of
// market.js searchPlayers rows with a flag column (tooltips); right click / pad X → context menu;
// the right pane = the PLAYER CARD (attributes, contract, phase 1 fee: stepper + tricolour bar,
// phase 2 terms: wage / years / sign-on; MAKE BID / LOAN / SHORTLIST; answers inline + toasts);
// the SHORTLIST card strip (c.short) fed by dragging rows; a player dropped on the club badge of
// the top bar is selected with the bid focused. Compact: the card is a sub-view (◀ LIST).
// The legacy mgrcard screen maps here with its player selected (manager-screens.js v2Screen).

import { traitTag } from '../../traits.js';   // U83
import { BUY_PAY, BUY_EXTRA, worthOf, feeFor, nowOf, laterOf, bonusOf } from '../../manager/deals.js';   // U79
import { charOf } from '../../manager/character.js';
import { r100 } from '../../r100.js';   // U65: ratings shown 1-100
import { UI } from '../../ui/palette.js';
import { T, TR, TC, tw, fit, fillRect, strokeRect, pane, figure, attrBar } from '../../ui/kit.js';
import { button, chips, textBox, table, sortRows, slider, stepper, cardStrip, link } from '../../ui/widgets.js';
import { searchPlayers, talkState } from '../../manager/market.js';
import { sellerStance, MKT } from '../../manager/transfer.js';
import { clubName } from '../../manager/season.js';
import { fmtMoney } from '../../manager/finance.js';
import { ageOn } from '../../manager/squad.js';
import {
  marketDefaults, chipsOf, leagueOpts, searchFilters, sortOf, rowFlag, bidZones, bidZone,
  POS_OPTS, AGE_OPTS, OVR_OPTS, PRICE_OPTS, shortList, shortHas, shortAdd, shortDel, shortClean, SHORT_MAX, clubInks,
} from './model.js';
import { seenOf, seenAttr, watchPlayer, watched } from '../../manager/scouts.js';   // U62
import { isAbroad } from '../../manager/prospects.js';   // U91
import { section, answerLine, marketTabs } from './common.js';

const C = UI;
export const MK_PER = 500;            // rows per search page (the table scrolls; a pager beyond)
const ATTRS = [['SPEED', 'speed', 'SPEED'], ['SHOOT', 'shooting', 'SHOOTING'], ['PASSING', 'passing', 'PASSING'], ['TACKLE', 'tackling', 'TACKLING'], ['STAMINA', 'endurance', 'STAMINA'],
  ['HEADING', 'heading', 'HEADING'], ['DRIBBLE', 'dribbling', 'DRIBBLING'], ['VISION', 'vision', 'VISION'], ['POSITN', 'positioning', 'POSITIONING'], ['KEEPING', 'keeping', 'GOALKEEPING']];

export function createMarket(ms, api, shell) {
  const st = ms.v2mk || (ms.v2mk = marketDefaults());
  st.ver = st.ver || 0;
  let memo = null, pageMemo = null, shortMemo = null;

  const c = () => api.c(), w = () => api.world();
  const budget = () => c().fin?.budget?.transfer || 0;
  const leagues = () => c().leagues.map((l) => { const ld = w().leagueById.get(l.id); return { id: l.id, country: ld.country, tier: ld.tier }; });

  // ---------------------------------------------------------------- data
  function search() {
    const cr = c(), wd = w(), f = searchFilters(st, { budget: budget(), per: MK_PER }), m2 = cr.mkt || {};
    const key = `${JSON.stringify(f)}|${cr.year}|${cr.week}|${cr.md}|${m2.tx?.length}|${Object.keys(m2.listed || {}).length}|${budget()}|${st.ver}|${wd.squadOf(cr.user.club).length}|${cr.scout?.reports.length}`;
    if (memo && memo.key === key && memo.w === wd) return memo.r;
    const r = searchPlayers(cr, wd, f);
    if (r.page !== st.page) st.page = r.page;
    memo = { key, w: wd, r };
    return r;
  }
  /** The page's rows in the table's order (the search sorts what it can; name / pos / club here). */
  function rows() {
    const r = search();
    if (sortOf(st.sort.key, st.sort.dir)) return r.rows;
    if (pageMemo && pageMemo.r === r && pageMemo.k === `${st.sort.key}${st.sort.dir}` && pageMemo.cols === curCols) return pageMemo.rows;
    pageMemo = { r, k: `${st.sort.key}${st.sort.dir}`, rows: sortRows(r.rows, curCols, st.sort), cols: curCols };
    return pageMemo.rows;
  }
  const changed = () => { st.page = 0; memo = null; };
  const bump = () => { st.ver++; memo = null; shortMemo = null; api.invalidate(); };

  // ---------------------------------------------------------------- selection / card
  function select(id, { view = null } = {}) {
    if (id == null) return;
    st.sel = id;
    if (!ms.card || ms.card.id !== id) api.cardInit(id, 'mgrmarket');
    if (view) st.view = view;
  }
  /** The card's main action (MAKE BID / OFFER TERMS; else SHORTLIST): where FIRE on a row takes the focus. */
  function actionId() {
    const o = ms.card; if (!o) return 'card:short';
    const ts = talkState(c(), w(), o.id);
    return o.done || ts.own || ts.phase === 'gone' ? 'card:short' : ts.phase === 'fee' ? 'card:bid' : 'card:terms';
  }
  const cardPlayer = () => (ms.card ? w().playerById.get(ms.card.id) : null);
  /** A card answer → a toast (kind by its ink: user colour = done, red = bad, else info). */
  function answerToast(ui, extra = null) {
    const o = ms.card; if (!o || !o.msg) return;
    const kind = o.ink === api.U()[0] ? 'done' : o.ink === C.R || o.ink === 9 ? 'bad' : 'info';
    ui.toast({ kind, lines: extra ? [o.msg, { s: extra, ink: C.GR }] : [o.msg] });
  }
  function doBid(ui) {
    const o = ms.card; if (!o) return;
    api.cardBid();
    answerToast(ui);
    if (talkState(c(), w(), o.id).phase === 'terms') ui.focus('card:wage:inc');
    bump();
  }
  /** U79: the seller's figures in the user's own terms of payment. */
  const inTerms = (stc, how, p) => ({ ...stc, asking: feeFor(stc.asking, how, p?.value || 0), min: feeFor(stc.min, how, p?.value || 0) });
  const saidIn = (ts, how, p) => (ts.counter ? feeFor(ts.counter, how, p?.value || 0) : null);
  /** 'HALF NOW…': how the bid is paid, in a line ('' = all now, nothing else). */
  function payLine(o, p) {
    const E = BUY_EXTRA[o.how.extra], out = [];
    if (o.how.pay) out.push(`${fmtMoney(nowOf(o.fee, o.how))} NOW, ${laterOf(o.fee, o.how).length} MORE SUMMER${o.how.pay > 1 ? 'S' : ''}`);
    if (E.pct) out.push(`${E.pct}% OF HIS NEXT SALE`);
    if (E.bonus) out.push(`${fmtMoney(bonusOf(p.value || 0, o.how))} AFTER 20 GAMES`);
    return out.join(' + ');
  }
  function bidModal(ui) {
    const o = ms.card, p = cardPlayer(); if (!o || !p) return;
    const ts = talkState(c(), w(), o.id), z = bidZones(inTerms(ts.stance, o.how, p), saidIn(ts, o.how, p));
    const zone = bidZone(z, o.fee);
    const over = nowOf(o.fee, o.how) > budget(), pays = payLine(o, p);
    ui.modal({
      title: 'MAKE A BID?',
      lines: [`${fmtMoney(o.fee)} FOR ${api.pShort(p)}`, { s: `TO ${clubName(w(), p.club)}`, ink: C.GR }, ...(pays ? [{ s: pays, ink: C.CY }] : []),
        over ? { s: `OVER YOUR BUDGET (${fmtMoney(budget())})`, ink: C.R }
          : { s: zone === 'yes' ? 'THEY SHOULD ACCEPT' : zone === 'counter' ? 'THEY WILL PROBABLY COUNTER' : 'TOO LOW: THEY WILL REFUSE', ink: zone === 'yes' ? C.GA : zone === 'counter' ? C.OR : C.R },
        { s: `${ts.feeLeft} BID${ts.feeLeft === 1 ? '' : 'S'} LEFT THIS WINDOW`, ink: C.GR }],
      buttons: [{ label: 'BID', kind: 'primary', run: () => doBid(ui) }, { label: 'CANCEL', cancel: true }],
      def: 0,
    });
  }
  function loanModal(ui) {
    const o = ms.card, p = cardPlayer(); if (!o || !p) return;
    ui.modal({
      title: 'ASK FOR A LOAN?',
      lines: [`BORROW ${api.pShort(p)} UNTIL THE SUMMER`, { s: `LOAN FEE ${fmtMoney(o.loanFee)} TO ${clubName(w(), p.club)}`, ink: C.GR }, { s: 'YOU PAY HIS WAGES WHILE HE IS HERE', ink: C.GR }],
      buttons: [{ label: 'ASK', kind: 'primary', run: () => { api.cardLoan(); answerToast(ui); bump(); } }, { label: 'CANCEL', cancel: true }],
    });
  }
  function terms(ui) {
    const o = ms.card; if (!o) return;
    api.cardTerms();
    answerToast(ui);
    if (o.done) { shortClean(c(), w()); api.save(); }
    bump();
  }
  function toggleShort(ui, id, name) {
    const cr = c();
    if (shortHas(cr, id)) { shortDel(cr, id); ui.toast({ kind: 'info', lines: [`${name} OFF THE SHORTLIST`] }); }
    else {
      const r = shortAdd(cr, id);
      if (!r.ok) { ui.toast({ kind: 'bad', lines: [r.reason === 'full' ? `THE SHORTLIST IS FULL (${SHORT_MAX})` : `${name} IS ON IT ALREADY`] }); return; }
      ui.toast({ kind: 'done', lines: [`${name} ON THE SHORTLIST`] });
    }
    shortMemo = null;
    api.save();
  }

  // ---------------------------------------------------------------- table
  const flagCtx = { budget: 0, nfsWhy: (id) => sellerStance(c(), w(), id).reason, ownerCode: (id) => c().codes[id] || '' };
  const flagOf = (r) => { flagCtx.budget = budget(); return rowFlag(r, flagCtx); };
  const clubCode = (r) => (r.retained ? c().codes[r.owner] || '?' : r.free ? 'FREE' : c().codes[r.club] || '?');
  // U62: 7? = an estimate, ? = nobody knows (scouts.js seenOf)
  const seenTip = (s) => (!s || s.k >= 3 ? null : [s.k === 2 ? 'WELL KNOWN' : s.k ? 'ONLY ABOUT RIGHT' : 'A ROUGH IDEA', { s: 'SEND A SCOUT TO BE SURE', ink: C.BR }]);
  const COLS = [
    { key: 'name', label: 'NAME', w: 76, sort: 'asc', headTip: ['SORT BY NAME', { s: `WITHIN THE PAGE (${MK_PER} PLAYERS)`, ink: C.BR }], ink: (r) => (r.block && r.block !== 'budget' ? C.GR : C.W) },
    { key: 'pos', label: 'POS', w: 24, sort: 'asc', ink: C.GR, value: (r) => POS_OPTS.indexOf(r.pos) },
    { key: 'age', label: 'AGE', w: 24, align: 'r', sort: 'asc', ink: C.GR },
    { key: 'ovr', label: 'OVR', w: 28, align: 'r', sort: 'desc', fmt: (r) => r.seen?.text ?? r100(r.ovr), ink: (r) => ((r.seen?.k ?? 3) < 2 ? C.GR : r.ovr >= 8 ? C.Y : C.W), tip: (r) => seenTip(r.seen) },
    { key: 'pot', label: 'POT', w: 24, align: 'r', sort: 'desc', fmt: (r) => r.seen?.potText ?? r100(r.pot), ink: (r) => (r.pot >= 8 ? C.Y : C.GR), tip: (r) => seenTip(r.seen) },
    { key: 'club', label: 'CLUB', w: 30, sort: 'asc', headTip: ['SORT BY CLUB', { s: `WITHIN THE PAGE (${MK_PER} PLAYERS)`, ink: C.BR }], fmt: clubCode, value: clubCode, ink: (r) => (r.free && !r.retained ? C.CY : C.GR) },
    { key: 'price', label: 'PRICE', w: 48, align: 'r', sort: 'asc', fmt: (r) => (r.free && !r.retained ? '0' : fmtMoney(r.asking)), value: (r) => r.asking },
    { key: 'flag', label: '', w: 40, fmt: (r) => flagOf(r)?.code || '', ink: (r) => flagOf(r)?.ink ?? C.W, tip: (r) => flagOf(r)?.tip || null },
  ];
  const COLS_W = COLS.reduce((a, x) => a + x.w, 0);
  // U21 B-MKT: a wider table (compact: the whole width) shows more columns, in this order of value,
  // and spreads what is left over NAME (rather than an empty right half).
  const EXTRA = [
    { at: 'club', col: { key: 'nat', label: 'NAT', w: 28, sort: 'asc', ink: (r) => (r.foreign ? (r.fcls === 'assim' ? C.GR : C.OR) : C.GR),
      tip: (r) => (r.foreign ? (r.fcls === 'assim' ? ['ASSIMILATED FOREIGNER', { s: '5+ SEASONS IN THE COUNTRY (UEFA 3+2)', ink: C.BR }] : ['FOREIGN PLAYER', { s: 'COUNTS AGAINST THE FOREIGN LIMIT', ink: C.BR }]) : null) } },
    { at: 'price', col: { key: 'wage', label: 'WAGE/M', w: 46, align: 'r', sort: 'desc', fmt: (r) => (r.wage ? api.fmtWage(r.wage) : '-'), ink: C.GR } },
    { at: 'nat', col: { key: 'value', label: 'VALUE', w: 46, align: 'r', sort: 'desc', fmt: (r) => fmtMoney(r.value), ink: C.GR } },
  ];
  let colsMemo = null;
  /** The columns for a table `w` px wide (scroll bar and padding included). */
  function colsFor(wpx) {
    if (colsMemo && colsMemo.w === wpx) return colsMemo.cols;
    let cols = COLS.slice(), room = wpx - 16 - COLS_W;
    for (const e of EXTRA) {
      if (e.col.w > room) break;
      const i = cols.findIndex((x) => x.key === e.at);
      cols.splice(i < 0 ? cols.length - 1 : i + 1, 0, e.col);
      room -= e.col.w;
    }
    if (room > 0) cols = cols.map((x) => (x.key === 'name' ? { ...x, w: x.w + Math.min(room, 60) } : x));
    colsMemo = { w: wpx, cols };
    return cols;
  }
  let curCols = COLS;

  function rowCtx(ui, r) {
    const has = shortHas(c(), r.id);
    return [
      { label: 'VIEW CARD', key: 'ENTER', run: () => { select(r.id, { view: 'card' }); ui.focus(actionId()); } },
      { label: r.free ? 'TALK TERMS...' : 'BID...', disabled: r.block === 'own' || r.block === 'gone', run: () => { select(r.id, { view: 'card' }); ui.focus(r.free ? 'card:wage:inc' : 'card:fee:inc'); } },
      { label: 'LOAN...', disabled: !r.loanable, run: () => { select(r.id, { view: 'card' }); loanModal(ui); } },
      '-',
      { label: has ? 'REMOVE FROM SHORTLIST' : 'ADD TO SHORTLIST', key: 'S', run: () => toggleShort(ui, r.id, r.name) },
    ];
  }

  // ---------------------------------------------------------------- filter bar
  function addMenu(ui, x, y) {
    const lg = leagues();
    const sub = (items) => () => ui.popup(items, x, y);
    ui.popup([
      { label: 'POSITION...', run: sub(POS_OPTS.map((v) => ({ label: v, run: () => { st.pos = v; changed(); } }))) },
      { label: 'AGE...', run: sub(AGE_OPTS.map((a, i) => ({ label: a.label, run: () => { st.age = i; changed(); } }))) },
      { label: 'OVERALL...', run: sub(OVR_OPTS.map((v) => ({ label: `${10 * v}+`, run: () => { st.ovr = v; changed(); } }))) },
      { label: 'PRICE...', run: sub(PRICE_OPTS.map((p, i) => ({ label: p.v < 0 ? `IN BUDGET (${fmtMoney(budget())})` : `UP TO ${p.label}`, run: () => { st.price = i; changed(); } }))) },
      { label: 'LEAGUE...', run: sub(leagueOpts(lg).slice(2).map((o) => ({ label: o.label, run: () => { st.league = o.v; changed(); } }))) },
      '-',
      { label: 'FREE AGENTS', run: () => { st.league = 'free'; changed(); } },
      { label: 'TRANSFER LISTED', run: () => { st.league = 'listed'; changed(); } },
      ...(chipsOf(st, lg).length || st.name ? ['-', { label: 'CLEAR ALL', run: () => { Object.assign(st, { pos: null, age: null, ovr: null, price: null, league: null, name: '' }); changed(); } }] : []),
    ], x, y);
  }
  function filterBar(ui, x0, y0, x1, total) {
    const L = ui.layer;
    fillRect(L, x0, y0, x1, y0 + 16, C.LO); strokeRect(L, x0, y0, x1, y0 + 16, C.K);
    const compact = ui.mode === 'compact';
    let x = x0 + 5;
    if (!compact) { T(L, 'FILTER', x, y0 + 5, C.GR); x += 40; }
    const cnt = String(total), nbW = compact ? 92 : 132;
    const nbx1 = x1 - tw(cnt) - 10, nbx0 = nbx1 - nbW;
    const cl = chipsOf(st, leagues());
    // chips that do not fit collapse into "+n"
    let shown = cl, room = nbx0 - 8 - x - 46;
    let used = 0, k = 0;
    for (; k < cl.length; k++) { const cw = tw(cl[k].label) + 16 + 4; if (used + cw > room) break; used += cw; }
    if (k < cl.length) shown = cl.slice(0, k);
    chips(ui, 'mk:chips', x, y0 + 3, shown, {
      group: 'filters', onRemove: (ch) => { st[ch.key] = null; changed(); },
      onAdd: (ax, ay) => addMenu(ui, ax, ay), addLabel: k < cl.length ? `+${cl.length - k} ADD` : '+ ADD', addTip: ['ADD A FILTER', { s: 'POSITION, AGE, OVERALL, PRICE, LEAGUE', ink: C.BR }],
    });
    textBox(ui, 'mk:name', [nbx0, y0 + 3, nbx1, y0 + 13], st.name, {
      label: 'NAME:', group: 'filters', max: 12,
      onChar: (ch) => { if (/[A-Z0-9 .'-]/i.test(ch)) { st.name = (st.name + ch).toUpperCase(); changed(); } },
      onBack: () => { st.name = st.name.slice(0, -1); changed(); },
      tip: ['SEARCH BY NAME', { s: 'TYPE PART OF A NAME', ink: C.BR }],
    });
    TR(L, cnt, x1 - 4, y0 + 5, C.CY);
    ui.region('mk:count', x1 - tw(cnt) - 6, y0 + 2, x1 - 2, y0 + 14, { focus: false, tip: [`${total} PLAYERS MATCH`] });
  }

  // ---------------------------------------------------------------- the card pane
  function cardPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, cr = c(), wd = w(), o = ms.card, p = cardPlayer();
    if (!o || !p) {
      pane(L, x0, y0, x1, y1, { title: 'PLAYER CARD' });
      TC(L, 'SELECT A PLAYER IN THE LIST', (x0 + x1) >> 1, ((y0 + y1) >> 1) - 4, C.GR);
      return;
    }
    const ts = talkState(cr, wd, o.id), free = !!(p.free || !p.club), stc = ts.stance || {};
    const club = free ? (isAbroad(p) ? 'ABROAD' : 'FREE AGENT') : `${cr.codes[p.club] || clubName(wd, p.club)}`;
    pane(L, x0, y0, x1, y1, { title: api.pShort(p) + traitTag(p), right: `${club} - ${p.nat || ''}`, rightInk: free ? C.CY : C.CY });
    const wide = x1 - x0 >= 330;
    // figure + facts
    const fx = x0 + 6, fy = y0 + 15;
    fillRect(L, fx, fy, fx + 32, fy + 42, C.LO); strokeRect(L, fx, fy, fx + 32, fy + 42, C.HI);
    const [s0, s1] = free ? [C.GR, C.W] : clubInks(wd, p.club);
    figure(L, fx + 6, fy + 3, 3, { shirt: s0, shorts: s1, socks: s0, skin: (p.look?.skin | 0) >= 2 ? C.BR : C.OR, hair: C.K });
    const age = ageOn(p.birth, cr.year) ?? 25, seen = seenOf(cr, wd, p);   // U62
    const kx = fx + 40, vx = kx + 54;
    const facts = [
      ['POS', `${p.pos}${p.foot ? `  ${p.foot === 'L' ? 'LEFT' : p.foot === 'B' ? 'BOTH' : 'RIGHT'} FOOT` : ''}`, C.W],
      ['AGE', `${age}${seen.k >= 2 ? `  ${charOf(p).name}` : ''}`, C.W],
      ['OVR/POT', `${seen.k < 2 ? `${r100(seen.lo)}-${r100(seen.hi)}` : seen.text} / ${seen.potText}`, C.Y],
      ['VALUE', fmtMoney(p.value || 0), C.W],
      ['CONTRACT', p.contract ? `${p.contract.until}  ${api.fmtWage(p.contract.wage)}/M` : 'NONE', C.W],
    ];
    facts.forEach(([k, v, ink], i) => { T(L, k, kx, fy + 1 + i * 9, C.GR); T(L, fit(v, wide ? 150 - 54 : x1 - vx - 4), vx, fy + 1 + i * 9, ink); });
    // attributes: two columns of five (wide: beside the facts)
    const ax0 = wide ? x0 + 208 : x0 + 6, ay0 = wide ? fy : fy + 48;
    const colW = Math.min(108, wide ? ((x1 - ax0 - 10) / 2) | 0 : ((x1 - x0 - 18) / 2) | 0);
    ATTRS.forEach(([lab, k], i) => {
      const cx = ax0 + (i >= 5 ? colW + 6 : 0), y = ay0 + (i % 5) * 9, { v, sure } = seenAttr(cr, wd, p, k);
      T(L, lab, cx, y, C.GR);
      attrBar(L, cx + 44, y + 1, v);
      TR(L, sure ? r100(v) : `${r100(v)}?`, cx + colW - 4, y, !sure ? C.GR : v >= 8 ? C.Y : C.W);
    });
    let y = (wide ? fy + 48 : ay0 + 46) + 3;
    // ---- the talks
    const ph = o.done ? 'done' : ts.own ? 'own' : ts.phase;
    const head = ph === 'done' ? 'THE DEAL IS DONE' : ph === 'own' ? 'HE IS YOUR PLAYER' : ph === 'gone' ? 'NO LONGER AVAILABLE'
      : ph === 'fee' ? `PHASE 1  FEE WITH ${cr.codes[p.club] || 'HIS CLUB'}`
        : free && ts.retained ? `TERMS + ${fmtMoney(ts.fee)} TO ${cr.codes[ts.owner] || 'HIS CLUB'}`
          : free ? 'FREE AGENT  TERMS ONLY' : `PHASE 2  TERMS - FEE ${fmtMoney(ts.fee)} AGREED`;
    section(L, head, x0 + 6, y, x1 - 6, ph === 'done' ? C.Y : C.CY);
    y += 12;
    const bx = x0 + 6, by = y1 - 18;
    // U62: send a scout to see him
    const eye = watched(cr, o.id);
    const shortBtn = (xx) => { if (cr.scout && seen.k < 3 && ph !== 'gone') xx += button(ui, 'card:scout', xx, by, eye ? `${eye.left} MD` : 'SCOUT', { disabled: !!eye, group: 'card', fire: () => { const r = watchPlayer(cr, o.id); if (r.ok) api.save(); ui.toast(r.ok ? { kind: 'done', lines: [`${r.scout.name} GOES TO SEE HIM`, `REPORT IN ${r.scout.left} MATCHDAY${r.scout.left > 1 ? 'S' : ''}`] } : { kind: 'bad', lines: [r.reason === 'none' ? 'YOU HAVE NO SCOUTS' : 'ALL YOUR SCOUTS ARE BUSY'] }); }, help: 'SEND A SCOUT: HIS EXACT LEVEL AND POTENTIAL' }) + 6; return shortBtn0(xx); };
    if (ph !== 'gone' && !o.done) button(ui, 'card:cv', x1 - 52, by, 'CAREER', { w: 46, group: 'card', fire: () => api.openCareer(o.id), help: 'HIS CAREER CURVE: HOW FAR HE CAN GO' });   // U65
    const shortBtn0 = (xx) => button(ui, 'card:short', xx, by, cr.scout && seen.k < 3 ? (shortHas(cr, o.id) ? '- LIST' : '+ LIST') : shortHas(cr, o.id) ? '- SHORTLIST' : '+ SHORTLIST', { group: 'card', fire: () => toggleShort(ui, o.id, api.pShort(p)), help: 'KEEP AN EYE ON HIM: THE SHORTLIST UNDER THE LIST' });
    if (ph === 'fee') {
      T(L, 'ASKING', bx, y, C.GR);
      T(L, stc.forSale ? `${fmtMoney(stc.asking)}${stc.listed ? ' LISTED' : ''}` : 'NOT FOR SALE', bx + 48, y, stc.forSale ? C.W : C.R);
      TR(L, `${ts.feeLeft} BID${ts.feeLeft === 1 ? '' : 'S'} LEFT`, x1 - 6, y, ts.feeLeft ? C.GR : C.R);
      y += 12;
      T(L, 'YOUR BID', bx, y + 3, C.GR);
      stepper(ui, 'card:fee', bx + 54, y, fmtMoney(o.fee), { w: 58, group: 'card', onDec: () => api.stepCard('fee', -1), onInc: () => api.stepCard('fee', 1), tip: ['YOUR BID', { s: '◀ ▶ OR DRAG THE BAR', ink: C.BR }] });
      if (ts.counter) T(L, `THEY SAID ${fmtMoney(saidIn(ts, o.how, p))}`, bx + 54 + 96, y + 3, C.OR);
      y += 17;
      const z = bidZones(inTerms(stc, o.how, p), saidIn(ts, o.how, p));
      slider(ui, 'card:bar', [bx + 2, y, x1 - 8], { value: Math.max(z.min, Math.min(z.max, o.fee)), min: z.min, max: z.max, step: z.step, zones: z.zones, group: 'card',
        onChange: (v) => { o.fee = v; }, tip: ['RED: REFUSED - ORANGE: A COUNTER', { s: 'GREEN: THEY ACCEPT', ink: C.BR }] });
      y += 26;
      // U79: how it is paid
      const turn = (k, n, d) => () => { const f = worthOf(o.fee, o.how, p.value || 0); o.how = { ...o.how, [k]: (o.how[k] + d + n) % n }; o.fee = feeFor(f, o.how, p.value || 0); };
      const pw = stepper(ui, 'card:pay', bx, y, BUY_PAY[o.how.pay].name, { w: 56, group: 'card', onDec: turn('pay', 3, 2), onInc: turn('pay', 3, 1), tip: ['PAY IT IN PARTS', { s: 'THEY ASK FOR MORE IF THEY MUST WAIT', ink: C.BR }] });
      stepper(ui, 'card:extra', bx + pw + 4, y, BUY_EXTRA[o.how.extra].name, { w: 64, group: 'card', onDec: turn('extra', 4, 3), onInc: turn('extra', 4, 1), tip: ['A PROMISE LOWERS THE FEE', { s: 'A SHARE OF HIS NEXT SALE OR A BONUS', ink: C.BR }] });
      y += 16;
      const pays = payLine(o, p);
      if (pays) { T(L, fit(pays, x1 - bx - 6), bx, y, C.CY); y += 10; }
      const blk = ts.block?.buy;
      let warn = null;
      if (!stc.forSale) warn = stc.reason === 'key' ? `A KEY PLAYER: ONLY A BID OF ${fmtMoney(MKT.keyNfsK * (p.value || 0))}+` : api.reasonText({ reason: 'nfs', why: stc.reason });
      else if (blk && blk !== 'agreed' && blk !== 'budget' && blk !== 'nfs') warn = api.reasonText({ reason: blk, why: stc.reason, id: o.id, reg: ts.reg });
      else if (nowOf(o.fee, o.how) > budget()) warn = `BUDGET ${fmtMoney(budget())} - BID IS ${fmtMoney(nowOf(o.fee, o.how) - budget())} OVER`;
      if (warn) { T(L, fit(warn, x1 - bx - 6), bx, y, C.R); y += 10; }
      if (o.msg && y + 10 < by - 2) answerLine(L, bx, y + 1, x1 - 6, o.msg, o.ink === api.U()[0] ? C.Y : o.ink === C.W ? C.CY : C.R);
      const off = ts.feeLeft <= 0 || blk === 'window' || blk === 'full' || blk === 'foreign' || blk === 'talks';
      let xx = bx;
      xx += button(ui, 'card:bid', xx, by, 'MAKE BID', { kind: 'primary', disabled: off, group: 'card', fire: () => bidModal(ui), tip: off ? [api.reasonText({ reason: blk || 'talks', id: o.id, reg: ts.reg })] : null, help: 'BID THE FEE FOR HIM' }) + 6;
      if (stc.loanable || ts.block?.loan !== 'noloan') xx += button(ui, 'card:loan', xx, by, 'LOAN', { disabled: !stc.loanable || !!ts.block?.loan, group: 'card', fire: () => loanModal(ui), tip: ts.block?.loan ? [api.reasonText({ reason: ts.block.loan, id: o.id })] : ['BORROW HIM UNTIL THE SUMMER', { s: `THEY ASK ${fmtMoney(ts.loanFee)}`, ink: C.BR }] }) + 6;
      shortBtn(xx);
      return;
    }
    if (ph === 'terms') {
      const need = api.cardNeed(o.years), b = ts.budget || {};
      const row = (lab, id, txt, k, tip) => {
        T(L, lab, bx, y + 3, C.GR);
        stepper(ui, id, bx + 54, y, txt, { w: 58, group: 'card', onDec: () => api.stepCard(k, -1), onInc: () => api.stepCard(k, 1), tip });
        y += 15;
      };
      row('WAGE/M', 'card:wage', api.fmtWage(o.wage), 'wage', ['MONTHLY WAGE', { s: `HE ASKS ${api.fmtWage(need.wage)}`, ink: C.BR }]);
      TR(L, `ASKS ${api.fmtWage(need.wage)}`, x1 - 6, y - 12, o.wage >= need.wage ? C.GA : C.OR);
      row('YEARS', 'card:years', `${o.years} - ${cr.year + o.years}`, 'years', ['CONTRACT LENGTH', { s: `UNTIL JUNE ${cr.year + o.years}`, ink: C.BR }]);
      row('SIGN-ON', 'card:bonus', fmtMoney(o.bonus), 'bonus', ['SIGN-ON FEE', { s: `HE ASKS ${fmtMoney(need.bonus)}`, ink: C.BR }]);
      TR(L, `ASKS ${fmtMoney(need.bonus)}`, x1 - 6, y - 12, o.bonus >= need.bonus ? C.GA : C.OR);
      const over = (b.bill || 0) + o.wage > (b.wage || 0);
      T(L, fit(`WAGES ${fmtMoney((b.bill || 0) + o.wage)}/${fmtMoney(b.wage || 0)}  ${ts.termsLeft ?? 0} OFFERS LEFT`, x1 - bx - 6), bx, y, over ? C.R : C.GR);
      y += 10;
      if (ts.retained && ts.block?.terms && ts.block.terms !== 'talks') { T(L, fit(api.reasonText({ reason: ts.block.terms }), x1 - bx - 6), bx, y, C.R); y += 10; }
      if (o.msg && y + 10 < by - 2) answerLine(L, bx, y + 1, x1 - 6, o.msg, o.ink === api.U()[0] ? C.Y : o.ink === C.W ? C.CY : C.R);
      const off = !ts.termsLeft || (ts.block?.terms && ts.block.terms !== 'talks' && ts.block.terms !== 'fee' && ts.retained);
      const xx = bx + button(ui, 'card:terms', bx, by, 'OFFER TERMS', { kind: 'primary', disabled: !!off, group: 'card', fire: () => terms(ui), help: 'OFFER HIM THESE TERMS' }) + 6;
      shortBtn(xx);
      return;
    }
    // done / own / gone
    if (o.msg) answerLine(L, bx, y + 1, x1 - 6, o.msg, o.ink === api.U()[0] ? C.Y : C.R);
    if (ph === 'done' || ph === 'own') link(ui, 'card:squad', bx, by + 2, 'SEE HIM IN SQUAD STATUS', { group: 'card', fire: () => api.openSquadStatus() });
  }

  // ---------------------------------------------------------------- shortlist strip
  function shortCards() {
    const cr = c(), wd = w(), ids = shortList(cr);
    const key = `${ids.join(',')}|${cr.week}|${st.ver}|${budget()}`;
    if (shortMemo && shortMemo.key === key && shortMemo.w === wd) return shortMemo.cards;
    const cards = [];
    for (const id of ids) {
      const p = wd.playerById.get(id);
      if (!p || p.retired) continue;
      const free = !!(p.free || !p.club), s = free ? null : sellerStance(cr, wd, id);
      const [a, b] = free ? [C.GR, C.W] : clubInks(wd, p.club);
      cards.push({ key: id, id, pos: p.pos, ovr: seenOf(cr, wd, p).text, age: ageOn(p.birth, cr.year), name: api.pShort(p), club: free ? 'FREE' : cr.codes[p.club],
        price: free ? 'FREE' : fmtMoney(s.asking), priceInk: free ? C.CY : !s.forSale ? C.R : s.asking > budget() ? C.OR : C.Y, shirt: a, shorts: b, socks: a });
    }
    shortMemo = { key, w: wd, cards };
    return cards;
  }
  function shortStrip(ui, x0, y0, x1, y1, r) {
    const L = ui.layer, cards = shortCards();
    T(L, 'SHORTLIST', x0 + 2, y0, C.W); T(L, String(cards.length), x0 + 62, y0, C.Y);
    if (ui.mode !== 'compact') T(L, fit('DRAG PLAYERS HERE - DROP ONE ON YOUR BADGE TO BID', x1 - x0 - 200), x0 + 78, y0, C.GR);
    // pager (more results than one search page)
    if (r.pages > 1) {
      const txt = `PAGE ${r.page + 1}/${r.pages}`;
      stepper(ui, 'mk:page', x1 - 122, y0 - 3, txt, { w: 70, group: 'pager', onDec: () => { st.page = (r.page + r.pages - 1) % r.pages; memo = null; }, onInc: () => { st.page = (r.page + 1) % r.pages; memo = null; }, tip: ['RESULTS PAGE', { s: `${MK_PER} PLAYERS A PAGE`, ink: C.BR }] });
    }
    cardStrip(ui, 'mk:short', [x0, y0 + 10, x1, y1], cards, {
      onFire: (cd) => select(cd.id, { view: 'card' }),
      onRemove: (cd) => { shortDel(c(), cd.id); shortMemo = null; api.save(); },
      ctx: (cd) => [{ label: 'VIEW CARD', run: () => select(cd.id, { view: 'card' }) }, { label: 'REMOVE', run: () => { shortDel(c(), cd.id); shortMemo = null; api.save(); } }],
      drag: (cd) => ({ id: cd.id, name: cd.name }),
      tip: (cd) => [cd.name, { s: `${cd.pos} ${cd.ovr} - ${cd.club} - ${cd.price}`, ink: C.BR }],
      drop: {
        accept: (pl) => (!pl || pl.id == null ? false : shortHas(c(), pl.id) ? { ok: false, label: 'ON THE SHORTLIST ALREADY' } : shortList(c()).length >= SHORT_MAX ? { ok: false, label: `FULL (${SHORT_MAX})` } : { ok: true, label: `ADD ${pl.name} TO THE SHORTLIST` }),
        onDrop: (pl) => { shortAdd(c(), pl.id); shortMemo = null; api.save(); },
      },
      empty: 'DRAG PLAYERS HERE (OR R-CLICK: ADD TO SHORTLIST)',
    });
  }

  // ---------------------------------------------------------------- draw
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const m = api.m;
    if (m.screen === 'mgrcard' && ms.card) { st.sel = ms.card.id; if (uctx.mode === 'compact') st.view = 'card'; api.to('mgrmarket'); }
    const badgeDrop = {
      accept: (pl) => (pl && pl.id != null ? { ok: true, label: `BID FOR ${pl.name}?` } : false),
      onDrop: (pl) => { select(pl.id, { view: 'card' }); const free = !!w().playerById.get(pl.id)?.free; ui.focus(free ? 'card:wage:inc' : 'card:fee:inc'); },
    };
    const rect = shell.frame(ui, uctx, 'market', { badgeDrop });
    const compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4;
    let Y0 = rect.y0 + 3;
    const Y1 = rect.y1 - 3;
    if (compact) { marketTabs(ui, api, X0, Y0, 'market'); Y0 += 15; }
    if (!compact) curCols = COLS;
    else curCols = colsFor(X1 - X0);
    const r = search(), list = rows();
    if (st.sel == null && list.length) select(list[0].id);
    else if (st.sel != null && (!ms.card || ms.card.id !== st.sel)) select(st.sel);
    if (compact && st.view === 'card') {
      button(ui, 'mk:list', X0, Y0, '◀ LIST', { group: 'filters', fire: () => { st.view = 'list'; ui.focus(`mk:list:r:${st.sel}`); }, help: 'BACK TO THE RESULTS' });
      T(ui.layer, fit(`${r.total} PLAYERS - ${chipsOf(st, leagues()).map((x) => x.label).join(', ') || 'NO FILTERS'}`, X1 - X0 - 60), X0 + 52, Y0 + 3, C.GR);
      cardPane(ui, X0, Y0 + 17, X1, Y1);
      return;
    }
    filterBar(ui, X0, Y0, X1, r.total);
    const shortH = compact ? 58 : 62;
    const ly0 = Y0 + 20, ly1 = Y1 - shortH;
    const tw0 = COLS_W + 6 + 10;
    const lx1 = compact ? X1 : Math.min(X1 - 200, X0 + tw0);
    const sel = list.findIndex((x) => x.id === st.sel);
    table(ui, 'mk:list', [X0, ly0, lx1, ly1], {
      columns: curCols, rows: list, sort: st.sort, onSort: (k, d) => { st.sort = { key: k, dir: d }; changed(); },
      selected: sel, onSelect: (row) => select(row.id), onFire: (row) => { select(row.id, { view: 'card' }); ui.focus(actionId()); },
      rowKey: (row) => row.id, rowCtx: (row) => rowCtx(ui, row),
      rowDrag: (row) => ({ id: row.id, name: row.name }), rowDragLabel: (row) => `${row.pos} ${row.seen?.text ?? r100(row.ovr)} ${row.name}`,
      rowHelp: (row) => `${row.name} - ${clubCode(row)} - ${row.free && !row.retained ? 'FREE AGENT' : `ASKING ${fmtMoney(row.asking)}`}${compact ? '' : ' - R-CLICK: MENU, DRAG: SHORTLIST'}`,
      empty: 'NO PLAYERS MATCH THESE FILTERS',
    });
    if (sel >= 0 && !/^(mk|card|nav|mtab):/.test(ui.focusId || '')) ui.focus(`mk:list:r:${st.sel}`);   // keys / pad start on the list
    if (!compact) cardPane(ui, lx1 + 5, ly0, X1, ly1);
    shortStrip(ui, X0, ly1 + 5, X1, Y1, r);
  }

  return {
    id: 'market', draw, state: st, rows, search, select,
    /** QA: the card's bid modal / loan modal / terms (the screen's own buttons). */
    bidModal, loanModal, terms, toggleShort,
    event(ev, res) {
      if (ev.type === 'back') {
        const rt = ms.v2rt;
        if (rt && rt.textFocus) { rt.focus(st.sel != null ? `mk:list:r:${st.sel}` : 'mk:chips:add'); return true; }
        if (st.view === 'card' && rt && rt.mode === 'compact') { st.view = 'list'; return true; }
      }
      void res;
      return false;
    },
  };
}
