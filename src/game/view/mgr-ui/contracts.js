// mgr-ui/contracts.js — U21 C: the v2 CONTRACTS screen (the legacy mgrcontracts list + the mgrplayer
// panel in one screen) and CONTRACTS ENDING (mgrleave, the NEXT SEASON confirmation).
// CONTRACTS: the squad as a sortable table (expiring contracts in red, LIST / LOAN / LENT / BORROWED
// tags), the selected player's panel on the right (compact: a sub-view): contract, wage, what he
// asks, talks left, release cost; RENEW = WAGE / YEARS steppers + MAKE OFFER (answer inline +
// toast); TRANSFER LIST / LOAN LIST toggles; RELEASE... behind a danger modal with its cost.
// Right click / pad X on a row: RENEW / RELEASE / LIST / LOAN LIST / VIEW IN MARKET.
// The state and the rules stay in manager-screens.js (ms.offer, makeOffer, doRelease, toggleList).

import { traitTag } from '../../traits.js';   // U83
import { charOf } from '../../manager/character.js';   // U79
import { r100 } from '../../r100.js';   // U65: ratings shown 1-100
import { UI } from '../../ui/palette.js';
import { T, TR, TC, fit, pane, fillRect, POS_INK } from '../../ui/kit.js';
import { button, table, stepper, sortRows } from '../../ui/widgets.js';
import { contractStatus, releaseCost, preferredYears, MAX_TALKS } from '../../manager/contracts.js';
import { clubName, expiringPlayers, hasMarket, leagueOf } from '../../manager/season.js';
import { preBosman, foreignState, foreignLimits, MAX_SQUAD } from '../../manager/transfer.js';
import { fmtMoney, wageBill } from '../../manager/finance.js';
import { ageOn } from '../../manager/squad.js';
import { section, answerLine } from './common.js';
import { foreignLine, offerPct } from './model.js';

const C = UI;
const LINE = { GK: 0, DF: 1, MF: 2, FW: 3 };

export function createContracts(ms, api, shell) {
  const st = ms.v2ct || (ms.v2ct = { sel: null, sort: null, view: 'list' });
  let memo = null;
  const c = () => api.c(), w = () => api.world();

  /** The rows (conList order = by line, then overall; loaned-out last) with the contract facts. */
  function rows() {
    const cr = c(), wd = w();
    const list = api.conList();
    const key = `${cr.year}|${cr.week}|${cr.md}|${list.length}|${cr.mkt?.tx?.length}|${JSON.stringify(cr.mkt?.listed || {})}|${st.sort?.key}${st.sort?.dir}|${st.ver | 0}`;
    if (memo && memo.key === key && memo.w === wd) return memo.rows;
    const base = list.map((p, i) => {
      const s = contractStatus(cr, wd, p.id), kind = api.playerKind(p), lst = cr.mkt?.listed?.[p.id] | 0;
      return {
        i, id: p.id, p, name: api.pShort(p), pos: p.pos, line: LINE[p.pos] ?? 4, age: ageOn(p.birth, cr.year) ?? 0, ovr: p.ovr,
        wage: s?.wage || 0, until: kind === 'in' ? 0 : s?.until ?? 0, value: s?.value || 0, expiring: !!s?.expiring && kind !== 'in',
        kind, lst, tag: kind === 'out' ? 'LENT' : kind === 'in' ? 'LOANEE' : lst === 1 ? 'LIST' : lst === 2 ? 'LOAN' : '',
      };
    });
    memo = { key, w: wd, rows: st.sort ? sortRows(base, COLS, st.sort) : base };
    return memo.rows;
  }
  const COLS = [
    { key: 'name', label: 'NAME', w: 90, sort: 'asc', ink: (r) => (r.kind === 'in' ? C.GR : C.W) },
    { key: 'pos', label: 'POS', w: 26, sort: 'asc', value: (r) => r.line * 100 - r.ovr, ink: (r) => POS_INK[r.pos] ?? C.GR },
    { key: 'age', label: 'AGE', w: 26, align: 'r', sort: 'asc', ink: C.GR },
    { key: 'ovr', label: 'OVR', w: 30, align: 'r', sort: 'desc', fmt: (r) => r100(r.ovr), ink: (r) => (r.ovr >= 8 ? C.Y : C.W) },
    { key: 'wage', label: 'WAGE', w: 40, align: 'r', sort: 'desc', fmt: (r) => api.fmtWage(r.wage) },
    { key: 'until', label: 'UNTIL', w: 38, align: 'r', sort: 'asc', fmt: (r) => (r.kind === 'in' ? 'LOAN' : r.until ? String(r.until) : '-'), ink: (r) => (r.expiring ? C.R : r.kind === 'in' ? C.GR : C.W),
      tip: (r) => (r.expiring ? ['CONTRACT ENDS THIS SUMMER', { s: preBosman(c().year + 1) ? 'RENEW HIM - OR A BUYER PAYS A TRIBUNAL FEE' : 'RENEW HIM OR HE LEAVES FOR FREE', ink: C.BR }] : null) },
    { key: 'value', label: 'VALUE', w: 42, align: 'r', sort: 'desc', fmt: (r) => fmtMoney(r.value), ink: C.GR },
    { key: 'tag', label: '', w: 38, sort: 'asc', ink: (r) => (r.kind === 'out' || r.kind === 'in' ? C.CY : C.Y),
      tip: (r) => (r.tag === 'LIST' ? ['ON THE TRANSFER LIST', { s: 'CPU CLUBS BID MORE OFTEN', ink: C.BR }] : r.tag === 'LOAN' ? ['ON THE LOAN LIST', { s: 'CLUBS MAY ASK TO BORROW HIM', ink: C.BR }]
        : r.tag === 'LENT' ? ['OUT ON LOAN', { s: `AT ${clubName(w(), r.p.club)} UNTIL THE SUMMER`, ink: C.BR }] : r.tag === 'LOANEE' ? ['ON LOAN HERE', { s: `FROM ${clubName(w(), r.p.loan?.from)}`, ink: C.BR }] : null) },
  ];

  // ---------------------------------------------------------------- selection + actions
  function select(id, { view = null } = {}) {
    if (id == null) return;
    st.sel = id;
    if (!ms.offer || ms.offer.id !== id) api.offerInit(id);
    if (view) st.view = view;
  }
  const offerToast = (ui) => {
    const o = ms.offer; if (!o || !o.msg) return;
    ui.toast({ kind: o.ink === api.U()[0] ? 'done' : o.ink === C.R ? 'bad' : 'info', lines: [o.msg] });
  };
  function renew(ui) {
    api.makeOffer(); offerToast(ui); st.ver = (st.ver | 0) + 1; memo = null;
  }
  function releaseModal(ui, id) {
    select(id);
    const cr = c(), wd = w(), p = wd.playerById.get(id);
    if (!p) return;
    const rc = releaseCost(cr, p), bal = cr.fin?.bal ?? 0;
    ui.modal({
      title: `RELEASE ${api.pShort(p)}?`, danger: true,
      lines: [`PAY ${fmtMoney(rc.cost)} NOW`, { s: `${rc.months} MONTHS OF HIS WAGE AT HALF PAY`, ink: C.GR }, { s: 'HE LEAVES AS A FREE AGENT', ink: C.GR },
        { s: `BALANCE AFTER ${fmtMoney(bal - rc.cost)}`, ink: bal - rc.cost < 0 ? C.R : C.GR }],
      buttons: [{ label: 'RELEASE', kind: 'danger', run: () => release(ui, id) }, { label: 'CANCEL', cancel: true }],
      def: 1,
    });
  }
  function release(ui, id) {
    const p = w().playerById.get(id), name = api.pShort(p);
    if (!ms.offer || ms.offer.id !== id) api.offerInit(id);
    api.doRelease();
    if (ms.offer && ms.offer.id === id) { offerToast(ui); return; }    // refused (squad / keepers): the message stays
    ui.toast({ kind: 'done', lines: [`${name} RELEASED`, { s: api.noteNow() || 'HE IS A FREE AGENT NOW', ink: C.GR }] });
    st.sel = null; st.view = 'list'; memo = null;
  }
  function toggle(ui, id, mode) {
    select(id);
    api.toggleList(mode); offerToast(ui); memo = null;
  }
  function rowCtx(ui, r) {
    const mkt = hasMarket(c(), w()), own = r.kind === 'own';
    return [
      { label: 'RENEW...', disabled: r.kind === 'in', run: () => { select(r.id, { view: 'panel' }); ui.focus('ct:wage:inc'); } },
      { label: r.lst === 1 ? 'TAKE OFF THE TRANSFER LIST' : 'TRANSFER LIST', disabled: !own || !mkt, run: () => toggle(ui, r.id, 1) },
      { label: r.lst === 2 ? 'TAKE OFF THE LOAN LIST' : 'LOAN LIST', disabled: !own || !mkt, run: () => toggle(ui, r.id, 2) },
      { label: 'CAREER CURVE...', run: () => api.openCareer(r.id) },   // U65
      { label: 'VIEW IN MARKET', disabled: !mkt, run: () => api.marketCard(r.id) },
      '-',
      { label: 'RELEASE...', danger: true, disabled: !own, run: () => releaseModal(ui, r.id) },
    ];
  }

  // ---------------------------------------------------------------- the player panel
  function panel(ui, x0, y0, x1, y1, compact) {
    const L = ui.layer, cr = c(), wd = w(), o = ms.offer, p = o && wd.playerById.get(o.id);
    if (!p) { pane(L, x0, y0, x1, y1, { title: 'PLAYER' }); TC(L, 'CHOOSE A PLAYER', (x0 + x1) >> 1, y0 + 30, C.GR); return; }
    const s = contractStatus(cr, wd, p.id), kind = api.playerKind(p), age = ageOn(p.birth, cr.year) ?? 25;
    const loanClub = kind === 'out' ? p.club : kind === 'in' ? p.loan?.from : null;
    pane(L, x0, y0, x1, y1, { title: api.pShort(p) + traitTag(p), right: `${p.pos}  AGE ${age}  OVR ${r100(p.ovr)}`, rightInk: C.CY });
    const two = x1 - x0 >= 380;
    const cw = two ? ((x1 - x0) >> 1) - 4 : x1 - x0;
    const ax = x0 + 6, ax1 = (two ? x0 + cw : x1) - 6;
    let y = y0 + 15;
    const kv = (k, v, ink = C.W) => { T(L, k, ax, y, C.GR); T(L, fit(String(v), ax1 - ax - 62), ax + 62, y, ink); y += 10; };
    kv('CONTRACT', kind === 'in' ? `HIS CLUB'S, TO JUNE ${s.until}` : s.until != null ? `30 JUNE ${s.until}` : 'NONE', s.expiring && kind !== 'in' ? C.R : C.W);
    if (s.expiring && kind !== 'in') { T(L, 'ENDS THIS SUMMER', ax + 62, y, C.R); y += 10; }
    kv('WAGE', `${api.fmtWage(s.wage)} A MONTH`);
    const pref = preferredYears(p, age);
    kv('HE ASKS', kind === 'in' ? '-' : `${api.fmtWage(s.demand)} - ${pref} YEAR${pref > 1 ? 'S' : ''}`, C.Y);
    kv('TALKS', kind === 'in' ? 'HIS CLUB RENEWS HIM' : `${s.talksLeft} OF ${MAX_TALKS} LEFT THIS SEASON`, s.talksLeft || kind === 'in' ? C.W : C.R);
    const rc = releaseCost(cr, p);
    if (loanClub) kv('ON LOAN', `${kind === 'out' ? 'AT' : 'FROM'} ${clubName(wd, loanClub)}`, C.CY);
    else kv('RELEASE', `${fmtMoney(rc.cost)} (${rc.months} MONTHS)`);
    kv('VALUE', fmtMoney(s.value));
    if (kind !== 'in') kv('CHARACTER', charOf(p).name, C.CY);   // U79
    if (kind === 'in') {
      y += 4;
      T(L, fit(`ON LOAN UNTIL THE SUMMER, THEN BACK TO ${clubName(wd, loanClub)}`, x1 - x0 - 12), ax, y, C.GR);
      if (compact) button(ui, 'ct:list', ax, y1 - 18, '◀ LIST', { group: 'panel', fire: () => { st.view = 'list'; } });
      return;
    }
    // ---- renew
    let bx = ax, by = y + 4;
    if (two) { bx = x0 + cw + 6; by = y0 + 15; }
    section(L, 'RENEW', bx, by, x1 - 6); by += 12;
    const step = (lab, id, txt, onDec, onInc, tip) => {
      T(L, lab, bx, by + 3, C.GR);
      stepper(ui, id, bx + 44, by, txt, { w: 58, group: 'panel', onDec, onInc, tip });
      by += 16;
    };
    step('WAGE/M', 'ct:wage', api.fmtWage(o.wage), () => api.stepWage(-1), () => api.stepWage(1), ['MONTHLY WAGE OFFER', { s: `HE ASKS ${api.fmtWage(s.demand)}`, ink: C.BR }]);
    TR(L, `ASKS ${api.fmtWage(s.demand)}`, x1 - 6, by - 13, o.wage >= s.demand ? C.GA : C.OR);
    step('YEARS', 'ct:years', `${o.years} - ${cr.year + 1 + o.years}`, () => api.stepYears(-1), () => api.stepYears(1), ['CONTRACT LENGTH', { s: `UNTIL JUNE ${cr.year + 1 + o.years}`, ink: C.BR }, { s: `HE PREFERS ${pref} YEAR${pref > 1 ? 'S' : ''}`, ink: C.BR }]);
    TR(L, `PREFERS ${pref}`, x1 - 6, by - 13, o.years === pref ? C.GA : C.GR);
    const pct = offerPct(o.wage, s.demand);
    T(L, fit(`OFFER = ${pct}% OF WHAT HE ASKS`, x1 - bx - 6), bx, by, pct >= 100 ? C.GA : pct >= 85 ? C.OR : C.R); by += 11;
    button(ui, 'ct:offer', bx, by, 'MAKE OFFER', { kind: 'primary', group: 'panel', disabled: !s.talksLeft, fire: () => renew(ui),
      help: s.talksLeft ? `OFFER ${api.fmtWage(o.wage)} A MONTH UNTIL ${cr.year + 1 + o.years}` : "HE WON'T TALK AGAIN UNTIL THE SUMMER",
      tip: s.talksLeft ? ['MAKE THE OFFER', { s: `${s.talksLeft} OF ${MAX_TALKS} TALKS LEFT`, ink: C.BR }] : ['NO TALKS LEFT', { s: 'TRY AGAIN NEXT SEASON', ink: C.BR }] });
    by += 17;
    if (o.msg && by + 10 < y1 - 34) { answerLine(L, bx, by, x1 - 6, o.msg, o.ink === api.U()[0] ? C.Y : o.ink === C.R ? C.R : C.CY); by += 13; }
    // ---- status: lists / release
    const mkt = hasMarket(cr, wd), lst = cr.mkt?.listed?.[p.id] | 0;
    const sy = two ? Math.max(y + 4, by) : by;
    const sx = two ? ax : bx;
    section(L, 'STATUS', sx, sy, x1 - 6);
    let yy = sy + 12, xx = sx;
    if (kind === 'own') {
      xx += button(ui, 'ct:tlist', xx, yy, lst === 1 ? 'LISTED: ON' : 'TRANSFER LIST', { kind: lst === 1 ? 'primary' : 'normal', disabled: !mkt, group: 'panel', fire: () => toggle(ui, p.id, 1),
        tip: lst === 1 ? ['ON THE TRANSFER LIST', { s: 'CLICK: TAKE HIM OFF', ink: C.BR }] : ['TRANSFER LIST HIM', { s: 'CPU CLUBS BID MORE OFTEN', ink: C.BR }] }) + 4;
      xx += button(ui, 'ct:llist', xx, yy, lst === 2 ? 'LOAN: ON' : 'LOAN LIST', { kind: lst === 2 ? 'primary' : 'normal', disabled: !mkt, group: 'panel', fire: () => toggle(ui, p.id, 2),
        tip: lst === 2 ? ['ON THE LOAN LIST', { s: 'CLICK: TAKE HIM OFF', ink: C.BR }] : ['LOAN LIST HIM', { s: 'CLUBS MAY ASK TO BORROW HIM', ink: C.BR }] }) + 4;
      if (xx + 70 > x1 - 6) { xx = sx; yy += 17; }
      button(ui, 'ct:release', xx, yy, 'RELEASE...', { kind: 'danger', group: 'panel', fire: () => releaseModal(ui, p.id), help: `RELEASE HIM: ${fmtMoney(rc.cost)} NOW`,
        tip: ['RELEASE', { s: `COSTS ${fmtMoney(rc.cost)} (${rc.months} MONTHS AT HALF PAY)`, ink: C.BR }] });
    } else T(L, fit(`OUT ON LOAN AT ${clubName(wd, p.club)}: RENEW ONLY`, x1 - sx - 6), sx, yy + 2, C.GR);
    // ---- footer
    const bill = wageBill(cr, wd), bud = cr.fin?.budget?.wage || 0;
    T(L, fit(`WAGE BILL ${fmtMoney(bill)} / ${fmtMoney(bud)} - BALANCE ${fmtMoney(cr.fin?.bal ?? 0)}`, x1 - x0 - (compact ? 70 : 12)), ax, y1 - 11, bill > bud ? C.R : C.GR);
    if (compact) button(ui, 'ct:list', x1 - 52, y1 - 16, '◀ LIST', { group: 'panel', fire: () => { st.view = 'list'; ui.focus(`ct:list:r:${st.sel}`); } });
  }

  // ---------------------------------------------------------------- draw
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const m = api.m;
    if (m.screen === 'mgrplayer' && ms.offer) { st.sel = ms.offer.id; if (uctx.mode === 'compact') st.view = 'panel'; api.to('mgrcontracts'); }
    const rect = shell.frame(ui, uctx, 'contracts');
    const L = ui.layer, cr = c(), wd = w(), compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    const list = rows();
    if (st.sel == null || !list.some((r) => r.id === st.sel)) {
      const exp = api.expiryWarning() ? list.find((r) => r.expiring) : null;
      st.sel = (exp || list[0])?.id ?? null;
    }
    if (st.sel != null && (!ms.offer || ms.offer.id !== st.sel)) api.offerInit(st.sel);
    // header: count, wages, foreigners, expiring
    const fs = foreignState(wd, cr.user.club, cr.year), fl = foreignLimits(cr, wd, cr.user.club), fline = foreignLine(fs, fl);
    const nExp = list.filter((r) => r.expiring).length, bill = wageBill(cr, wd), bud = cr.fin?.budget?.wage || 0;
    { const n = wd.squadOf(cr.user.club).length; T(L, `SQUAD ${n}/${MAX_SQUAD}`, X0, Y0 + 2, n > MAX_SQUAD ? C.R : C.W); }
    T(L, `WAGES ${fmtMoney(bill)}/${fmtMoney(bud)}`, X0 + 74, Y0 + 2, bill > bud ? C.R : C.GR);
    if (!compact) T(L, fline.text, X0 + 200, Y0 + 2, fline.over ? C.R : C.GR);
    if (nExp) TR(L, `${nExp} ENDING IN JUNE ${cr.year + 1}`, X1, Y0 + 2, C.R);
    const ty0 = Y0 + 12;
    if (compact && st.view === 'panel') { panel(ui, X0, ty0, X1, Y1, true); return; }
    const pw = compact ? 0 : 236;
    const tx1 = compact ? X1 : X1 - pw - 6;
    const sel = list.findIndex((r) => r.id === st.sel);
    const cols = COLS.map((col) => (col.key === 'name' ? { ...col, w: Math.max(80, tx1 - X0 - 260 - 10) } : col));
    table(ui, 'ct:list', [X0, ty0, tx1, Y1], {
      columns: cols, rows: list, sort: st.sort, onSort: (k, d) => { st.sort = { key: k, dir: d }; memo = null; },
      selected: sel, rowKey: (r) => r.id,
      onSelect: (r) => select(r.id), onFire: (r) => { select(r.id, { view: 'panel' }); ui.focus(r.kind === 'in' ? `ct:list:r:${r.id}` : 'ct:offer'); },
      rowCtx: (r) => rowCtx(ui, r),
      rowHelp: (r) => `${r.name} - ${r.kind === 'in' ? 'ON LOAN HERE' : `UNTIL ${r.until}`} - ${compact ? 'TAP AGAIN: TALK' : 'R-CLICK: RENEW, LIST, RELEASE'}`,
      empty: 'NO PLAYERS',
    });
    if (sel >= 0 && !/^(ct|nav|mtab):/.test(ui.focusId || '')) ui.focus(`ct:list:r:${st.sel}`);
    if (!compact) panel(ui, tx1 + 6, ty0, X1, Y1, false);
    void leagueOf; void fillRect;
  }

  return {
    id: 'contracts', draw, state: st, rows, select, releaseModal, release, renew,
    event(ev) {
      if (ev.type === 'back' && st.view === 'panel' && ms.v2rt?.mode === 'compact') { st.view = 'list'; return true; }
      return ev.type !== 'back';
    },
  };
}

// ---------------------------------------------------------------- CONTRACTS ENDING (mgrleave)
export function createLeave(ms, api, shell) {
  function letGoModal(ui, n) {
    ui.modal({
      title: 'START THE NEXT SEASON?', danger: true,
      lines: [`${n} PLAYER${n === 1 ? '' : 'S'} WILL LEAVE`, { s: preBosman(api.c().year + 1) ? 'CLUBS THAT SIGN THEM PAY YOU A FEE' : 'AS FREE AGENTS - NO FEE', ink: C.GR }, { s: 'THIS CANNOT BE UNDONE', ink: C.R }],
      buttons: [{ label: 'LET THEM GO', kind: 'danger', run: () => api.nextSeason(true) }, { label: 'CANCEL', cancel: true }],
      def: 1,
    });
  }
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'contracts');
    const L = ui.layer, cr = api.c(), wd = api.world(), compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    const list = expiringPlayers(cr, wd);
    const pre = preBosman(cr.year + 1);
    pane(L, X0, Y0, X1, Y0 + 30, { title: 'CONTRACTS ENDING - BEFORE THE NEXT SEASON', band: C.Y, titleInk: C.K, right: `${list.length} PLAYER${list.length === 1 ? '' : 'S'}`, rightInk: C.K });
    T(L, fit(pre ? `${list.length} OUT OF CONTRACT - CLUBS MUST PAY YOU A FEE (PRE-BOSMAN)` : `${list.length} PLAYER${list.length === 1 ? '' : 'S'} LEAVE AS FREE AGENTS IF NOT RENEWED`, X1 - X0 - 12), X0 + 6, Y0 + 16, C.R);
    const rows = list.map((p) => { const s = contractStatus(cr, wd, p.id); return { id: p.id, p, name: api.pShort(p), pos: p.pos, age: ageOn(p.birth, cr.year) ?? 0, ovr: p.ovr, wage: p.contract?.wage || 0, value: p.value || 0, ask: s?.demand || 0, talks: s?.talksLeft ?? 0 }; });
    table(ui, 'lv:list', [X0, Y0 + 35, X1, Y1 - 22], {
      columns: [
        { key: 'name', label: 'PLAYER', w: compact ? 110 : 150 },
        { key: 'pos', label: 'POS', w: 30, ink: (r) => POS_INK[r.pos] ?? C.GR },
        { key: 'age', label: 'AGE', w: 30, align: 'r', ink: C.GR },
        { key: 'ovr', label: 'OVR', w: 36, align: 'r', fmt: (r) => r100(r.ovr), ink: (r) => (r.ovr >= 7 ? C.Y : C.W) },
        { key: 'wage', label: 'WAGE/M', w: 56, align: 'r', fmt: (r) => api.fmtWage(r.wage) },
        { key: 'ask', label: 'HE ASKS', w: 60, align: 'r', fmt: (r) => api.fmtWage(r.ask), ink: C.Y },
        { key: 'value', label: 'VALUE', w: 56, align: 'r', fmt: (r) => fmtMoney(r.value), ink: C.GR },
        ...(compact ? [] : [{ key: 'talks', label: 'TALKS LEFT', w: 70, align: 'r', fmt: (r) => `${r.talks} OF ${MAX_TALKS}`, ink: (r) => (r.talks ? C.W : C.R) }]),
      ],
      rows, rowKey: (r) => r.id, selectOnFocus: false, rowH: 11,
      onFire: (r) => api.openPlayerPanel(r.id),
      rowHelp: (r) => `${r.name}: CLICK TO RENEW HIM IN CONTRACTS`,
      rowCtx: (r) => [{ label: 'RENEW...', run: () => api.openPlayerPanel(r.id) }],
      empty: 'NO CONTRACTS END THIS SUMMER',
    });
    let bx = X0;
    const by = Y1 - 16;
    bx += button(ui, 'lv:renew', bx, by, 'RENEW CONTRACTS', { kind: 'primary', group: 'acts', fire: () => api.openContracts(), help: 'GO TO CONTRACTS AND OFFER NEW DEALS' }) + 6;
    bx += button(ui, 'lv:go', bx, by, compact ? 'LET THEM GO' : 'LET THEM GO - NEXT SEASON', { kind: 'danger', group: 'acts', fire: () => (list.length ? letGoModal(ui, list.length) : api.nextSeason(true)), help: 'START THE NEXT SEASON WITHOUT THEM (CONFIRM NEXT)' }) + 6;
    button(ui, 'lv:back', bx, by, 'BACK', { group: 'acts', fire: () => api.hub(), help: 'BACK TO THE HUB' });
    if (!/^(lv|nav):/.test(ui.focusId || '')) ui.focus('lv:renew');
  }
  return { id: 'leave', draw, letGoModal, event: (ev) => ev.type !== 'back' };
}
