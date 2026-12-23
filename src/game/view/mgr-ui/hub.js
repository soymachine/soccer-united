// mgr-ui/hub.js — U21 B-MKT: the v2 manager HUB (propA_hub.png): next match (PLAY / SIMULATE /
// TACTIC / SIM STYLE; season over: SEASON SUMMARY / NEXT SEASON), the league table around the
// user's club, the inbox (news), the board and the money, and a bottom strip (contracts ending,
// else the last results). The rail replaces the legacy 2×10 menu (model.js HUB_ROWS_MAP).

import { r100 } from '../../r100.js';   // U65: ratings shown 1-100
import { UI } from '../../ui/palette.js';
import { T, TR, TC, tw, fit, fillRect, strokeRect, pane, badge, meter } from '../../ui/kit.js';
import { button, stepper, table, link } from '../../ui/widgets.js';
import { condLabel } from '../../conditions.js';
import {
  leagueTable, nextUserFixture, leagueOf, ordinal, clubName, goalText, expiringPlayers,
} from '../../manager/season.js';
import { TACTICS, TACTIC_NAMES } from '../../manager/quicksim.js';
import { VERDICT_TEXT } from '../../manager/board.js';
import { fmtMoney, wageBill } from '../../manager/finance.js';
import { onTv } from '../../manager/business.js';
import { jobOffers } from '../../manager/jobs.js';
import { TOPICS, answerPress } from '../../manager/press.js';
import { MAX_SQUAD } from '../../manager/transfer.js';
import { ageOn } from '../../manager/squad.js';
import { clubInks, tableWindow, lastResults, newsRows, windowPill } from './model.js';
import { kv } from './common.js';
import { offerModal } from './history.js';   // U77
import { derbyOf } from '../../manager/rivals.js';
import { THEMES, weekOf, setWeek } from '../../manager/training.js';   // U82

const C = UI;

/** U67: the saved tactic in a simulated match, as tip lines: +8 % goals, −3 % conceded, and why. */
export function planLines(p) {
  if (!p) return [{ s: 'NO TACTIC SAVED: A NEUTRAL ONE COUNTS', ink: C.BR }];
  const pc = (x) => { const v = Math.round(100 * (x - 1)); return `${v > 0 ? '+' : ''}${v}%`; };
  return [{ s: `YOUR TACTIC: GOALS ${pc(p.f)}, CONCEDED ${pc(p.a)}`, ink: C.K }, ...p.why.slice(0, 3).map((w) => ({ s: w.s, ink: w.v > 0 ? C.P : w.v < 0 ? C.R : C.BR }))];
}
export function createHub(ms, api, shell) {
  const st = { lgFor: null };

  function nextMatch(ui, x0, y0, x1, y1, compact) {
    const L = ui.layer, c = api.c(), w = api.world();
    const f = nextUserFixture(c), l = leagueOf(c, c.user.league);
    const t = leagueTable(c, w, c.user.league);
    const cx = (x0 + x1) >> 1;
    if (!f) {
      pane(L, x0, y0, x1, y1, { title: 'SEASON OVER', right: c.season, rightInk: C.GR });
      const s = c.summary?.user;
      let y = y0 + 18;
      TC(L, s ? `FINAL POSITION ${ordinal(s.pos)} - ${s.pts} PTS` : 'THE SEASON IS OVER', cx, y, C.W); y += 12;
      if (s) { TC(L, fit(`TARGET ${s.goalMet ? 'MET' : 'MISSED'}${s.verdict ? ` - ${VERDICT_TEXT[s.verdict]}` : ''}`, x1 - x0 - 10), cx, y, s.goalMet ? C.Y : C.R); y += 12; }
      const nExp = expiringPlayers(c, w).length;
      if (nExp && !api.natFixture()) TC(L, `${nExp} CONTRACT${nExp > 1 ? 'S END' : ' ENDS'} - RENEW BEFORE NEXT SEASON`, cx, y, C.OR);
      const by = y1 - 19;
      let bx = x0 + 8;
      bx += button(ui, 'hub:next', bx, by, 'NEXT SEASON', { kind: 'primary', group: 'match', fire: () => api.nextSeason(), tip: ['NEXT SEASON', { s: 'PROMOTIONS, NEW CONTRACTS, A NEW BUDGET', ink: C.BR }], help: 'START THE NEXT SEASON' }) + 8;
      if (api.natFixture()) bx += button(ui, 'hub:nat', bx, by - 16, `${c.nat.cup.name}: YOUR COUNTRY WAITS`, { kind: 'primary', group: 'match', fire: () => api.openHistory(3), help: 'YOUR NATIONAL TEAM PLAYS. NEXT SEASON SIMULATES WHAT IS LEFT' }) * 0;   // U77
      bx += button(ui, 'hub:summary', bx, by, 'SEASON SUMMARY', { group: 'match', fire: () => api.openSummary(), help: 'CHAMPIONS, PROMOTIONS, RELEGATIONS' }) + 8;
      const nj = c.mgr || c.cups ? jobOffers(c, w).length : 0;   // U64
      if (nj) button(ui, 'hub:jobs', bx, by, `JOB OFFERS ${nj}`, { group: 'match', fire: () => api.openJobs(), help: 'OTHER CLUBS WANT YOU' });
      return;
    }
    const away = f.userSide === 1;
    pane(L, x0, y0, x1, y1, { title: f.cup ? f.title : `NEXT MATCH - MATCHDAY ${f.round + 1}/${l.rounds.length}`, right: away ? 'AWAY' : 'HOME', rightInk: C.CY });
    const k = compact ? 1 : 2, bw = 21 * k;
    const ph = t.findIndex((r) => r.club === f.home) + 1, pa = t.findIndex((r) => r.club === f.away) + 1;
    const hx = x0 + ((x1 - x0) >> 2) - (bw >> 1), ax = x1 - ((x1 - x0) >> 2) - (bw >> 1), by = y0 + 15;
    const [h0, h1] = clubInks(w, f.home), [a0, a1] = clubInks(w, f.away);
    badge(L, hx, by, c.codes[f.home], h0, h1, k);
    badge(L, ax, by, c.codes[f.away], a0, a1, k);
    TC(L, 'VS', cx, by + (k === 2 ? 9 : 4), C.R, k === 2 ? { scale: 2 } : undefined);
    const ny = by + 16 * k + 4;
    const nm = (id, p) => `${fit(clubName(w, id), compact ? 84 : 110)}${p ? ` (${ordinal(p)})` : ''}`;
    TC(L, nm(f.home, ph), hx + (bw >> 1), ny, f.home === c.user.club ? C.Y : C.W);
    TC(L, nm(f.away, pa), ax + (bw >> 1), ny, f.away === c.user.club ? C.Y : C.W);
    const cl = condLabel(f.cond);
    TC(L, fit(`${away ? 'AWAY' : 'HOME'}${cl ? ` - ${cl}` : ''}${derbyOf(f.home, f.away) ? ` - ${derbyOf(f.home, f.away)}` : ''}${!f.cup && c.biz?.tv === 'match' && onTv(c, w, f) ? ' - ON TV' : ''}`, x1 - x0 - 10), cx, ny + 11, C.GR);
    // buttons
    const by2 = y1 - (compact ? 17 : 34);
    let bx = x0 + 8;
    bx += button(ui, 'hub:play', bx, by2, 'PLAY MATCH', { kind: 'primary', group: 'match', fire: () => api.play(), tip: ['PLAY MATCH', { s: 'PLAY IT ON THE PITCH', ink: C.BR }], help: 'PLAY THE MATCH YOURSELF' }) + 6;
    bx += button(ui, 'hub:watch', bx, by2, 'WATCH', { group: 'match', fire: () => api.play(true), tip: ['WATCH', { s: 'THE WHOLE MATCH, YOUR TEAM PLAYS ALONE.', ink: C.BR }, { s: 'PAUSE FOR CHANGES; SPEED X1, X2, X4', ink: C.BR }], help: 'WATCH THE WHOLE MATCH: YOU ONLY GIVE THE ORDERS' }) + 6;   // U88
    bx += button(ui, 'hub:dug', bx, by2, api.dugOpen() ? 'BACK TO BENCH' : 'BENCH', { group: 'match', fire: () => api.openDug(), tip: ['BENCH', { s: 'LIVE BY MINUTES: TALK, CHANGES, ORDERS.', ink: C.BR }, { s: "FROM 75' YOU CAN PLAY IT YOURSELF", ink: C.BR }], help: 'DIRECT THE MATCH FROM THE BENCH' }) + 6;   // U76
    bx += button(ui, 'hub:sim', bx, by2, 'SIMULATE', { group: 'match', fire: () => api.simulate(), tip: () => ['SIMULATE (S)', { s: 'INSTANT RESULT, NO MATCH', ink: C.BR }, ...planLines(api.simPlan?.())], help: 'SIMULATE: PLAY THE MATCH INSTANTLY, SEE ONLY THE RESULT' }) + 6;
    if (api.hasTactics()) bx += button(ui, 'hub:tactic', bx, by2, 'TACTIC', { group: 'match', fire: () => api.tactics(), help: 'SQUAD + TACTIC: LINE-UP AND FORMATION' }) + 6;
    if (c.press?.q) {   // U64: the press waits (no answer = NO COMMENT)
      const t = TOPICS[c.press.q.t], say = (i) => () => { answerPress(c, w, i); api.save(); };
      bx += button(ui, 'hub:press', bx, by2, 'PRESS !', { group: 'match', help: 'THE PRESS HAS A QUESTION. NO ANSWER = NO COMMENT', fire: () => ui.modal({
        title: 'THE PRESS', lines: [...t.ask, ...t.ans.map((a) => ({ s: `${a.label}: ${a.help}`, ink: C.GR }))], def: 0,
        buttons: [...t.ans.map((a, i) => ({ label: a.label, run: say(i) })), { label: 'NO COMMENT', run: say(-1) }] }) }) + 6;
    }
    if (c.nat?.offer) bx += button(ui, 'hub:nato', bx, by2, 'NATION !', { group: 'match', help: 'A NATIONAL TEAM WANTS YOU. NO ANSWER = NO', fire: () => offerModal(ui, api) }) + 6;   // U77
    button(ui, 'hub:rival', x1 - 86, compact ? by2 : by2 + 18, 'RIVAL REPORT', { w: 80, group: compact ? 'match' : 'style', fire: () => api.openRival(), help: 'HOW THEY PLAY, WHO HURTS AND WHAT WOULD WORK' });   // U86
    // SIM STYLE: beside the buttons (compact) or on its own row
    const tac = TACTIC_NAMES[c.user.tactic] || c.user.tactic;
    const sy = compact ? by2 : by2 + 18;
    const sx = compact ? bx + 4 : x0 + 8;
    if (!compact || sx + 130 < x1) {
      T(L, 'SIM STYLE', sx, sy + 3, C.GR);
      stepper(ui, 'hub:style', sx + 58, sy, tac, { w: 62, group: compact ? 'match' : 'style', onDec: () => { api.cycleTactic(-1); }, onInc: () => { api.cycleTactic(1); },
        tip: () => ['SIM STYLE', { s: 'ON TOP OF YOUR TACTIC, WHEN SIMULATED', ink: C.BR }, { s: TACTICS.map((x) => TACTIC_NAMES[x]).join(' / '), ink: C.BR }, ...planLines(api.simPlan?.())] });
      if (c.club && sx + 316 < x1) {   // U82: what we train this week
        const i = THEMES.findIndex((t) => t[0] === weekOf(c)), n = THEMES.length, turn = (d) => () => { setWeek(c, THEMES[(i + d + n) % n][0]); api.save(); };
        T(L, 'TRAINING', sx + 162, sy + 3, C.GR);
        stepper(ui, 'hub:week', sx + 214, sy, THEMES[i][1], { w: 86, group: 'style', onDec: turn(-1), onInc: turn(1), tip: () => ['TRAINING THIS WEEK', { s: THEMES[i][3], ink: C.BR }, { s: 'DETAILS IN STAFF + MORALE', ink: C.BR }] });
      }
    }
  }

  function leaguePane(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), w = api.world();
    const ld = w.leagueById.get(c.user.league);
    const t = leagueTable(c, w, c.user.league), me = t.findIndex((r) => r.club === c.user.club);
    const title = `${ld.country} DIV ${ld.tier}`;
    pane(L, x0, y0, x1, y1, { title, right: null });
    link(ui, 'hub:scorers', x1 - 4 - tw('SCORERS'), y0 + 2, 'SCORERS', { fire: () => api.openScorers(), help: 'TOP SCORERS OF THE LEAGUE', group: 'league' });
    const up = ld.tier > 1 ? ld.promote || 0 : 1, down = ld.tier === 1 ? ld.relegate || 0 : 0;
    const wide = x1 - x0 > 200;
    const cols = [
      { key: 'n', label: '#', w: 16, align: 'r', ink: (r) => (r.club === c.user.club ? C.Y : C.GR) },
      { key: 'name', label: 'CLUB', w: Math.max(60, x1 - x0 - (wide ? 110 : 80)), fmt: (r) => r.name, ink: (r) => (r.club === c.user.club ? C.Y : C.W) },
      { key: 'p', label: 'P', w: 20, align: 'r', ink: C.GR },
      ...(wide ? [{ key: 'gd', label: 'GD', w: 28, align: 'r', fmt: (r) => (r.gd > 0 ? `+${r.gd}` : String(r.gd)), ink: C.GR }] : []),
      { key: 'pts', label: 'PTS', w: 26, align: 'r', ink: (r) => (r.club === c.user.club ? C.Y : C.W) },
    ];
    const rows = t.map((r, i) => ({ ...r, n: i + 1 }));
    const res = table(ui, 'hub:lg', [x0, y0 + 11, x1, y1], {
      columns: cols, rows, selected: me, rowKey: (r) => r.club, frame: false, zebra: true,
      rowOff: () => false, onSelect: () => {}, onFire: () => api.openTable(), selectOnFocus: false,
      rowHelp: () => 'OPEN THE LEAGUE TABLE', rowTip: (r, i) => (i < up && ld.tier > 1 ? [`${r.name}`, { s: 'PROMOTION PLACE', ink: C.BR }] : i >= t.length - down ? [`${r.name}`, { s: 'RELEGATION PLACE', ink: C.BR }] : null),
    });
    // promotion / relegation marks
    const by0 = y0 + 11 + 13, vis = res.count;
    for (let k = 0; k < vis; k++) {
      const i = res.first + k, y = by0 + 2 + k * 9;
      if ((ld.tier > 1 && i < up) || (ld.tier === 1 && i === 0)) fillRect(L, x0 + 2, y, x0 + 3, y + 6, C.Y);
      if (i >= t.length - down) fillRect(L, x0 + 2, y, x0 + 3, y + 6, C.R);
    }
    // keep the user's row in view (once per matchday / size)
    const key = `${c.year}:${c.md}:${y1 - y0}`;
    if (st.lgFor !== key) {
      st.lgFor = key;
      const top = tableWindow(t.length, me, Math.max(1, vis)) * 9;
      const s = ui.scrollState('hub:lg:scroll');
      if (s) { s.top = Math.min(top, s.max); ui.dirty = true; }
    }
  }

  function inboxPane(ui, x0, y0, x1, y1) {
    const c = api.c();
    const rows = newsRows(c);
    const L = ui.layer;
    pane(L, x0, y0, x1, y1, {});
    table(ui, 'hub:news', [x0, y0, x1, y1], {
      columns: [{ key: 't', label: 'INBOX', w: x1 - x0 - 46, ink: (r) => (r.i < 3 ? C.W : C.GR) }, { key: 'md', label: 'MD', w: 26, align: 'r', fmt: (r) => (r.md ? String(r.md) : 'PRE'), ink: C.GR }],
      rows, rowKey: (r) => r.i, frame: false, selectOnFocus: false, empty: 'NO NEWS YET',
      rowTip: (r) => (r.t.length * 6 > x1 - x0 - 50 ? [r.t] : null), rowHelp: (r) => r.t, onFire: () => api.openNews(),
    });
    if (c.report && !c.md && !c.finished) link(ui, 'hub:report', x1 - 6 - tw('PRE-SEASON REPORT') - 34, y0 + 3, 'PRE-SEASON REPORT', { fire: () => api.openReport(), help: 'THE PRE-SEASON REPORT: NEW RULES, SIGNINGS, BUDGETS' });
  }

  function boardPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), w = api.world();
    const conf = Math.round(c.board?.conf ?? 0);
    const r = ui.region('hub:board', x0, y0, x1, y1, { group: 'side', fire: () => api.openBoard(), help: 'THE BOARD: EXPECTATIONS AND CONFIDENCE', ring: 'box' });
    pane(L, x0, y0, x1, y1, { title: 'THE BOARD', right: 'CONFIDENCE', band: r.hover ? C.GA : C.HI });
    T(L, 'EXPECTS', x0 + 5, y0 + 15, C.GR);
    T(L, fit(goalText(c.user.goal, w.leagueById.get(c.user.league)), x1 - x0 - 58), x0 + 52, y0 + 15, C.Y);
    meter(L, x0 + 5, y0 + 28, x1 - x0 - 44, conf / 100, conf < 25 ? C.R : conf < 40 ? C.GR : C.Y);
    TR(L, `${conf}%`, x1 - 5, y0 + 27, conf < 25 ? C.R : C.W);
  }

  function moneyPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), w = api.world();
    const r = ui.region('hub:money', x0, y0, x1, y1, { group: 'side', fire: () => api.openFinances(), help: 'FINANCES: BALANCE, WAGES AND BUDGETS', ring: 'box' });
    pane(L, x0, y0, x1, y1, { title: 'MONEY', band: r.hover ? C.GA : C.HI });
    const bal = c.fin?.bal ?? 0, bill = wageBill(c, w), bud = c.fin?.budget?.wage || 0;
    const kw = 70, ww = x1 - x0 - 10;
    let y = y0 + 15;
    { const n = w.squadOf(c.user.club).length; TR(L, `SQUAD ${n}/${MAX_SQUAD}`, x1 - 5, y0 + 2, n > MAX_SQUAD ? C.R : C.GR); }
    kv(L, x0 + 5, y, 'BALANCE', fmtMoney(bal), { kw, w: ww, ink: bal < 0 ? C.R : C.W }); y += 10;
    kv(L, x0 + 5, y, 'WAGES', `${fmtMoney(bill)} / ${fmtMoney(bud)}`, { kw, w: ww, ink: bill > bud ? C.R : C.W }); y += 10;
    kv(L, x0 + 5, y, 'TRANSFERS', fmtMoney(c.fin?.budget?.transfer || 0), { kw, w: ww, ink: C.Y }); y += 10;
    if (y + 8 < y1) { const wp = windowPill(c); kv(L, x0 + 5, y, 'WINDOW', wp.open ? wp.text : (wp.tip?.[1]?.s || 'SHUT'), { kw, w: ww, ink: wp.open ? C.Y : C.GR }); }
  }

  function bottomStrip(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), w = api.world();
    const nExp = api.expiryWarning();
    if (nExp) {
      const list = expiringPlayers(c, w);
      pane(L, x0, y0, x1, y1, { title: `CONTRACTS ENDING IN JUNE ${c.year + 1} (${list.length})`, band: C.Y, titleInk: C.K, right: 'RENEW OR LOSE THEM', rightInk: C.K });
      const n = Math.min(list.length, Math.max(1, ((x1 - x0) / 136) | 0)), cw = ((x1 - x0 - 6) / n) | 0;
      for (let i = 0; i < n; i++) {
        const p = list[i], x = x0 + 5 + i * cw;
        T(L, fit(api.pShort(p), cw - 60), x, y0 + 15, C.W);
        T(L, `${p.pos} ${ageOn(p.birth, c.year) ?? '-'} ${r100(p.ovr)}`, x, y0 + 25, C.GR);
        button(ui, 'hub:renew:' + p.id, x + cw - 56, y0 + 16, 'RENEW', { w: 48, group: 'strip', fire: () => api.openContracts(), help: `RENEW ${api.pShort(p)} IN CONTRACTS` });
      }
      return;
    }
    const res = lastResults(c, 6);
    pane(L, x0, y0, x1, y1, { title: 'LAST RESULTS', right: res.length ? null : 'NO MATCHES YET' });
    const n = Math.min(res.length, Math.max(1, ((x1 - x0) / 90) | 0)), cw = Math.min(104, ((x1 - x0 - 6) / Math.max(1, n)) | 0);
    for (let i = 0; i < n; i++) {
      const r = res[i], x = x0 + 4 + i * cw;
      const rg = ui.region('hub:res:' + r.round, x, y0 + 13, x + cw - 4, y1 - 3, { group: 'strip', ring: 'box', fire: () => { api.openResults(); }, help: `MATCHDAY ${r.round + 1}: ${clubName(w, r.opp)} ${r.home ? '(H)' : '(A)'}` });
      if (rg.hover) fillRect(L, x, y0 + 13, x + cw - 4, y1 - 3, C.HI);
      const ink = r.res === 'W' ? C.GA : r.res === 'L' ? C.R : C.GR;
      fillRect(L, x + 2, y0 + 16, x + 10, y0 + 24, ink);
      T(L, r.res, x + 4, y0 + 17, C.K, { shadow: -1 });
      T(L, `${r.gf}-${r.ga}`, x + 14, y0 + 17, C.W);
      T(L, fit(`${r.home ? 'V' : '@'} ${c.codes[r.opp] || ''}`, cw - 16), x + 14 + tw(`${r.gf}-${r.ga}`) + 5, y0 + 17, C.GR);
      T(L, `MD ${r.round + 1}`, x + 2, y0 + 27, C.GR);
    }
  }

  function draw(ui, uctx) {
    const rect = shell.frame(ui, uctx, 'hub');
    const compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    if (compact) {
      const nmH = Math.min(84, Math.max(70, ((Y1 - Y0) * 0.4) | 0));
      nextMatch(ui, X0, Y0, X1, Y0 + nmH, true);
      const y0 = Y0 + nmH + 5, mid = (X0 + X1) >> 1;
      const nExp = api.expiryWarning();
      let yb = Y1;
      if (nExp) {
        yb = Y1 - 14;
        button(ui, 'hub:renewAll', X0, yb + 2, `${nExp} CONTRACT${nExp > 1 ? 'S' : ''} ENDING - RENEW`, { kind: 'danger', group: 'strip', fire: () => api.openContracts() });
      }
      leaguePane(ui, X0, y0, mid - 3, yb - 2);
      inboxPane(ui, mid + 3, y0, X1, yb - 2);
      return;
    }
    const lw = Math.round((X1 - X0) * 0.56), LX1 = X0 + lw, RX0 = LX1 + 6;
    const nmH = 110;
    nextMatch(ui, X0, Y0, LX1, Y0 + nmH, false);
    const sy0 = Y1 - 40;
    inboxPane(ui, X0, Y0 + nmH + 5, LX1, sy0 - 5);
    const lgH = Math.min(136, Math.max(80, ((sy0 - 5 - Y0) * 0.5) | 0));
    leaguePane(ui, RX0, Y0, X1, Y0 + lgH);
    const by0 = Y0 + lgH + 5, rest = sy0 - 5 - by0;
    const bH = Math.min(42, (rest * 0.45) | 0);
    boardPane(ui, RX0, by0, X1, by0 + bH);
    moneyPane(ui, RX0, by0 + bH + 5, X1, sy0 - 5);
    bottomStrip(ui, X0, sy0, X1, Y1);
  }

  return { id: 'hub', draw, event: () => false };
}
