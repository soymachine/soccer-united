// mgr-ui/club.js — U21 C: the v2 FINANCES and THE BOARD screens.
// FINANCES: this season's rows, signed, adding up to NET, each with a bar (green in, red out; the
// longest = the pane's width); the club (balance, wage bill vs budget meter, transfer budget,
// stadium, last crowd, past seasons); the ledger (every entry, scrollable).
// THE BOARD: the target and where you stand, the confidence meter (zones: sacking risk < 25,
// concerned < 40, backing ≥ 65), the mood line, the board's messages (scrollable), and the verdict
// history (one row per past season + the season's budget).

import { UI } from '../../ui/palette.js';
import { T, TR, TC, tw, fit, pane, fillRect, meter, plot } from '../../ui/kit.js';
import { table, link } from '../../ui/widgets.js';
import { leagueTable, leagueOf, goalText, ordinal, clubName } from '../../manager/season.js';
import { goalLine, VERDICT_TEXT } from '../../manager/board.js';
import { fmtMoney, wageBill, stadium } from '../../manager/finance.js';
import { dealsTotal } from '../../manager/deals.js';
import { groundNow } from '../../manager/business.js';
import { section, signedMoney } from './common.js';
import { finRows, LEDGER_KIND, boardMood, careerRows, netByMd } from './model.js';

const C = UI;

// ---------------------------------------------------------------- FINANCES
export function createFinances(ms, api, shell) {
  function seasonPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, cr = api.c(), f = cr.fin;
    const fr = finRows(f);
    pane(L, x0, y0, x1, y1, { title: 'THIS SEASON', right: cr.season, rightInk: C.CY });
    const lx = x0 + 6, vx = x0 + 150, bx0 = vx + 8, bx1 = x1 - 6;
    const maxAbs = Math.max(1, ...fr.rows.map((r) => Math.abs(r.v)), Math.abs(fr.net));
    let y = y0 + 16;
    const wide = bx1 - bx0 > 30;
    const bar = (v, yy, ink) => {
      if (!wide || !v) return;
      const len = Math.max(1, Math.round((bx1 - bx0) * Math.abs(v) / maxAbs));
      fillRect(L, bx0, yy, bx0 + len - 1, yy + 5, ink);
    };
    const rowH = Math.max(10, Math.min(14, ((y1 - y0 - 46) / (fr.rows.length + 1)) | 0));
    for (const r of fr.rows) {
      const g = ui.region('fin:row:' + r.k, x0 + 2, y - 2, x1 - 2, y + rowH - 3, { focus: false, tip: [r.label, { s: r.tip, ink: C.BR }] });
      if (g.hover) fillRect(L, x0 + 1, y - 2, x1 - 1, y + rowH - 3, C.HI);
      T(L, r.label, lx, y, C.GR);
      TR(L, signedMoney(r.v), vx, y, r.v < 0 ? C.R : r.v > 0 ? C.W : C.GR);
      bar(r.v, y + 1, r.v < 0 ? C.R : C.GA);
      y += rowH;
    }
    fillRect(L, lx, y - 2, x1 - 6, y - 2, C.GR);
    y += 2;
    T(L, 'NET', lx, y, C.W);
    TR(L, signedMoney(fr.net), vx, y, fr.net < 0 ? C.R : C.Y);
    bar(fr.net, y + 1, fr.net < 0 ? C.R : C.Y);
    y += 14;
    T(L, fit(`IN ${fmtMoney(fr.in)} - OUT ${fmtMoney(fr.out)}`, x1 - x0 - 12), lx, y, C.GR);
    return fr;
  }
  function clubPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, cr = api.c(), w = api.world(), f = cr.fin;
    pane(L, x0, y0, x1, y1, { title: 'THE CLUB', right: 'BUDGETS', rightInk: C.GR });
    let y = y0 + 16;
    const kv = (k, v, ink = C.W, tip = null) => {
      if (tip) ui.region('fin:kv:' + k, x0 + 2, y - 2, x1 - 2, y + 7, { focus: false, tip });
      T(L, k, x0 + 6, y, C.GR); TR(L, fit(String(v), x1 - x0 - 90), x1 - 6, y, ink); y += 10;
    };
    kv('BALANCE', fmtMoney(f.bal), f.bal < 0 ? C.R : C.Y, ['BALANCE', { s: f.bal < 0 ? 'IN THE RED: THE BOARD IS WATCHING' : 'MONEY IN THE BANK', ink: C.BR }]);
    const bill = wageBill(cr, w), bud = f.budget?.wage || 0;
    kv('WAGE BILL', `${fmtMoney(bill)}/MONTH`, bill > bud ? C.R : C.W);
    kv('WAGE BUDGET', `${fmtMoney(bud)}/MONTH`, C.W, ['WAGE BUDGET', { s: 'SET BY THE BOARD EACH SUMMER', ink: C.BR }, { s: 'NO SIGNING MAY TAKE THE BILL OVER IT', ink: C.BR }]);
    meter(L, x0 + 6, y, x1 - x0 - 12, bud ? bill / bud : 0, bill > bud ? C.R : bill > 0.9 * bud ? C.OR : C.GA, 6);
    y += 11;
    TC(L, bill > bud ? 'OVER THE BUDGET: NO NEW SIGNINGS' : `ROOM FOR ${fmtMoney(bud - bill)} A MONTH`, (x0 + x1) >> 1, y, bill > bud ? C.R : C.GR);
    y += 13;
    kv('TRANSFERS', fmtMoney(f.budget?.transfer || 0), C.Y, ['TRANSFER BUDGET', { s: 'FEES AND SIGN-ON FEES COME OUT OF IT', ink: C.BR }]);
    const dt = dealsTotal(cr);   // U79: signings and sales paid in parts
    if (dt.owe + dt.bonus) kv('STILL TO PAY', fmtMoney(dt.owe + dt.bonus), C.OR, ['EARLIER SIGNINGS', { s: `${fmtMoney(dt.owe)} IN THE NEXT SUMMERS`, ink: C.BR }, { s: `${fmtMoney(dt.bonus)} IF THEY PLAY 20 GAMES`, ink: C.BR }]);
    if (dt.due) kv('STILL TO COME', fmtMoney(dt.due), C.GA, ['EARLIER SALES', { s: 'PAID NEXT SUMMER', ink: C.BR }]);
    const cap = cr.biz ? groundNow(cr, w).cap : stadium(w.clubById.get(cr.user.club), w).cap;
    kv('STADIUM', String(cap));
    const la = f.lastAtt;
    kv('LAST CROWD', la ? `${la.att} (${Math.round((100 * la.att) / cap)}%)` : '-');
    if (la) kv('', `MD${la.md} V ${cr.codes[la.opp] || '?'}`, C.GR);
    // net per matchday (a column chart from the ledger)
    const per = netByMd(f.log);
    if (per.length && y + 60 < y1) {
      y += 3;
      section(L, 'NET PER MATCHDAY', x0 + 6, y, x1 - 6); y += 11;
      const ch = Math.min(100, y1 - y - (f.hist?.length ? 50 : 8)), cy = y + (ch >> 1);
      const n = Math.min(per.length, Math.max(1, ((x1 - x0 - 12) / 5) | 0)), pts = per.slice(-n);
      const mx = Math.max(1, ...pts.map((p) => Math.abs(p.net)));
      fillRect(L, x0 + 6, cy, x1 - 6, cy, C.GR);
      const cw = Math.max(3, Math.min(10, ((x1 - x0 - 12) / n) | 0));
      pts.forEach((p, i) => {
        const xx = x0 + 6 + i * cw, hgt = Math.max(1, Math.round(((ch >> 1) - 1) * Math.abs(p.net) / mx));
        const g = ui.region('fin:md:' + p.md, xx, y, xx + cw - 2, y + ch, { focus: false, tip: [p.md ? `MATCHDAY ${p.md}` : 'PRE-SEASON', { s: signedMoney(p.net), ink: p.net < 0 ? C.R : C.GA }] });
        if (p.net >= 0) fillRect(L, xx, cy - hgt, xx + cw - 2, cy - 1, g.hover ? C.W : C.GA);
        else fillRect(L, xx, cy + 1, xx + cw - 2, cy + hgt, g.hover ? C.W : C.R);
      });
      y += ch + 4;
    }
    // past seasons
    const hist = (f.hist || []).slice(-4).reverse();
    if (hist.length && y + 22 < y1) {
      y += 2;
      section(L, 'PAST SEASONS', x0 + 6, y, x1 - 6); y += 11;
      for (const h of hist) {
        if (y + 8 > y1 - 2) break;
        T(L, h.season, x0 + 6, y, C.GR);
        TR(L, signedMoney(h.in - h.out), x1 - 70, y, h.in - h.out < 0 ? C.R : C.W);
        TR(L, fmtMoney(h.bal ?? 0), x1 - 6, y, C.GR);
        y += 10;
      }
    }
  }
  function ledger(ui, x0, y0, x1, y1) {
    const cr = api.c(), f = cr.fin;
    const rows = (f.log || []).map((e, i) => ({ i, md: e.md, k: LEDGER_KIND[e.k] || String(e.k).toUpperCase(), amt: e.amt }));
    table(ui, 'fin:log', [x0, y0, x1, y1], {
      columns: [
        { key: 'md', label: 'MD', w: 30, align: 'r', fmt: (r) => (r.md ? `MD${r.md}` : 'PRE'), ink: C.GR },
        { key: 'k', label: 'LATEST ENTRIES', w: Math.max(60, x1 - x0 - 30 - 70 - 12) },
        { key: 'amt', label: 'AMOUNT', w: 66, align: 'r', fmt: (r) => signedMoney(r.amt), ink: (r) => (r.amt < 0 ? C.R : C.GA) },
      ],
      rows, rowKey: (r) => r.i, selectOnFocus: false, empty: 'NO MATCHES PLAYED YET',
    });
  }
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'finances');
    const cr = api.c();
    if (!cr.fin) return;
    const compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    if (compact) {
      const mid = (X0 + X1) >> 1;
      seasonPane(ui, X0, Y0, mid - 3, Y1);
      const st = ms.v2fin || (ms.v2fin = { tab: 0 });
      const ty = Y0;
      link(ui, 'fin:t0', mid + 6, ty + 1, 'THE CLUB', { group: 'fintabs', ink: st.tab === 0 ? C.Y : C.CY, fire: () => { st.tab = 0; } });
      link(ui, 'fin:t1', mid + 66, ty + 1, 'LEDGER', { group: 'fintabs', ink: st.tab === 1 ? C.Y : C.CY, fire: () => { st.tab = 1; } });
      if (st.tab === 0) clubPane(ui, mid + 3, ty + 13, X1, Y1); else ledger(ui, mid + 3, ty + 13, X1, Y1);
      return;
    }
    const lw = Math.round((X1 - X0) * 0.55), LX1 = X0 + lw;
    const sh = Math.min(170, ((Y1 - Y0) * 0.5) | 0);
    seasonPane(ui, X0, Y0, LX1, Y0 + sh);
    ledger(ui, X0, Y0 + sh + 5, LX1, Y1);
    clubPane(ui, LX1 + 6, Y0, X1, Y1);
  }
  return { id: 'fin', draw, event: (ev) => ev.type !== 'back' };
}

// ---------------------------------------------------------------- THE BOARD
// centred text on up to two lines (breaks at ' - ' first, else at a word); returns the height used
function say2(L, text, cx, y, ink, maxw) {
  if (tw(text) <= maxw) { TC(L, text, cx, y, ink); return 10; }
  const parts = text.includes(' - ') ? text.split(' - ') : null;
  let a, b;
  if (parts && parts.length === 2) [a, b] = parts;
  else {
    const ws = text.split(' ');
    let k = ws.length - 1;
    while (k > 1 && tw(ws.slice(0, k).join(' ')) > maxw) k--;
    a = ws.slice(0, k).join(' '); b = ws.slice(k).join(' ');
  }
  TC(L, fit(a, maxw), cx, y, ink); TC(L, fit(b, maxw), cx, y + 9, ink);
  return 19;
}
export function createBoard(ms, api, shell) {
  function confPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, cr = api.c(), w = api.world(), b = cr.board;
    const ld = w.leagueById.get(cr.user.league), n = leagueOf(cr, cr.user.league).clubs.length;
    pane(L, x0, y0, x1, y1, { title: "THIS SEASON'S TARGET", right: cr.season, rightInk: C.CY });
    const cx = (x0 + x1) >> 1;
    let y = y0 + 16;
    TC(L, fit(goalText(b.goal, ld), x1 - x0 - 10), cx, y, C.Y, x1 - x0 > 300 ? { scale: 2 } : undefined);
    y += x1 - x0 > 300 ? 20 : 12;
    const pos = leagueTable(cr, w, cr.user.league).findIndex((r) => r.club === cr.user.club) + 1;
    const line = goalLine(b.goal, n, ld);
    const ok = pos <= line;
    y += 4 + say2(L, b.goal === 'up' ? `NOW ${ordinal(pos)} - THE TOP ${ld.promote || 3} GO UP` : line === 1 ? `NOW ${ordinal(pos)} - ONLY 1ST WILL DO`
      : `NOW ${ordinal(pos)} - THE TARGET IS ${ordinal(line)} OR BETTER`, cx, y, ok ? C.W : C.R, x1 - x0 - 10);
    // the confidence meter with its zones
    const conf = Math.round(b.conf), mx0 = x0 + 74, mx1 = x1 - 40, mw = mx1 - mx0;
    T(L, 'CONFIDENCE', x0 + 6, y + 1, C.GR);
    ui.region('bd:conf', mx0, y - 2, x1 - 4, y + 10, { focus: false, tip: ['BOARD CONFIDENCE', { s: 'UNDER 25%: YOUR JOB IS AT RISK', ink: C.BR }, { s: '65% AND MORE: FULL BACKING', ink: C.BR }] });
    meter(L, mx0, y, mw, conf / 100, conf < 25 ? C.R : conf < 40 ? C.OR : conf >= 65 ? C.GA : C.Y, 8);
    for (const z of [25, 40, 65]) { const zx = mx0 + Math.round((mw * z) / 100); for (let yy = y - 2; yy < y + 10; yy += 2) plot(L, zx, yy, C.W); }
    TR(L, `${conf}%`, x1 - 6, y + 1, conf < 25 ? C.R : C.W);
    y += 16;
    const [mood, k] = boardMood(b);
    y += 2 + say2(L, mood, cx, y, k === 'bad' ? C.R : k === 'good' ? C.Y : C.W, x1 - x0 - 10);
    if (y + 18 < y1) say2(L, `MATCHES IN CHARGE ${b.games | 0} - WAGE BUDGET ${fmtMoney(cr.fin?.budget?.wage || 0)}/MONTH`, cx, y, C.GR, x1 - x0 - 10);
  }
  function messages(ui, x0, y0, x1, y1) {
    const cr = api.c(), msgs = cr.board?.msgs || [];
    const rows = msgs.map((m, i) => ({ i, when: `${String(m.season || '').slice(2)} MD${m.md | 0}`, t: m.t || '' }));
    table(ui, 'bd:msgs', [x0, y0, x1, y1], {
      columns: [{ key: 'when', label: 'WHEN', w: 58, ink: C.GR }, { key: 't', label: 'MESSAGES FROM THE BOARD', w: Math.max(60, x1 - x0 - 70), ink: (r) => (r.i ? C.GR : C.W) }],
      rows, rowKey: (r) => r.i, selectOnFocus: false, empty: 'NO MESSAGES FROM THE BOARD',
      rowTip: (r) => ((r.t.length * 6) > x1 - x0 - 76 ? [r.t] : null), rowHelp: (r) => r.t,
    });
  }
  function history(ui, x0, y0, x1, y1) {
    const cr = api.c(), w = api.world(), b = cr.board;
    const rows = careerRows(cr).map((h, i) => ({ i, ...h, lg: (() => { const ld = w.leagueById.get(h.league); return ld ? `${ld.country} DIV ${ld.tier}` : String(h.league || '').toUpperCase(); })() })).reverse();
    table(ui, 'bd:hist', [x0, y0, x1, y1], {
      columns: [
        { key: 'season', label: 'SEASON', w: 50, ink: C.W },
        { key: 'lg', label: 'LEAGUE', w: 62, ink: C.GR },
        { key: 'pos', label: 'POS', w: 32, align: 'r', fmt: (r) => (r.pos ? ordinal(r.pos) : '-') },
        { key: 'pts', label: 'PTS', w: 30, align: 'r', ink: C.GR },
        { key: 'verdict', label: 'VERDICT', w: Math.max(50, x1 - x0 - 12 - 174 - 4), fmt: (r) => (r.verdict ? VERDICT_TEXT[r.verdict]?.replace('THE BOARD IS ', '') || r.verdict.toUpperCase() : '-'),
          ink: (r) => (r.verdict === 'sacked' || r.verdict === 'disappointed' ? C.R : r.verdict === 'delighted' ? C.Y : C.W) },
      ],
      rows, rowKey: (r) => r.i, selectOnFocus: false, empty: b?.last ? `${b.last.season}: ${VERDICT_TEXT[b.last.verdict]}` : 'YOUR FIRST SEASON IN CHARGE',
    });
  }
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'board');
    const cr = api.c();
    if (!cr.board) return;
    const compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    if (compact) {
      const mid = (X0 + X1) >> 1;
      confPane(ui, X0, Y0, mid - 3, Y1);
      const hy = Y0 + (((Y1 - Y0) * 0.5) | 0);
      messages(ui, mid + 3, Y0, X1, hy - 3);
      history(ui, mid + 3, hy + 2, X1, Y1);
      return;
    }
    const ch = 112;
    confPane(ui, X0, Y0, X1, Y0 + ch);
    const mid = X0 + Math.round((X1 - X0) * 0.47);
    messages(ui, X0, Y0 + ch + 5, mid - 3, Y1);
    history(ui, mid + 3, Y0 + ch + 5, X1, Y1);
    void clubName;
  }
  return { id: 'board', draw, event: (ev) => ev.type !== 'back' };
}
