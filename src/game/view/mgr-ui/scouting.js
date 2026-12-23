// mgr-ui/scouting.js — U62: the SCOUTS screen: three scout slots (hire, send, dismiss), the reports (click a
// name = his card in the market), the boys they found, and what they say about the next rival.

import { r100 } from '../../r100.js';   // U65: ratings shown 1-100
import { UI } from '../../ui/palette.js';
import { T, TR, tw, fit, pane, fillRect } from '../../ui/kit.js';
import { button, stepper, table, link } from '../../ui/widgets.js';
import { nextUserFixture, clubName, signUserBoy } from '../../manager/season.js';
import { strengthOf, tacticFor, TACTIC_NAMES } from '../../manager/quicksim.js';
import { clubTeam } from '../../manager/season.js';
import { ageOn } from '../../manager/squad.js';
import { fmtMoney } from '../../manager/finance.js';
import { SCT, AGES, JOB_POS, hireScout, fireScout, setJob, seenOf, rivalReport, refuseBoy, scoutWages } from '../../manager/scouts.js';
import { reserveText } from '../../manager/reserves.js';
import { ABROAD, ABROAD_CODE, isAbroad } from '../../manager/prospects.js';   // U91
import { marketTabs } from './common.js';

const C = UI;
const LINE = { GK: 'GOALKEEPER', DF: 'DEFENCE', MF: 'MIDFIELD', FW: 'ATTACK' };

export function createScouting(ms, api, shell) {
  const toast = (ui, kind, ...lines) => ui.toast({ kind, lines });
  const lg = (id) => { if (id === ABROAD) return 'ABROAD'; const l = api.world().leagueById.get(id); return l ? `${l.country} DIV ${l.tier}` : '?'; };
  const stars = (q) => '*'.repeat(q) + '-'.repeat(5 - q);

  function slot(ui, x0, y0, x1, y1, i) {
    const L = ui.layer, c = api.c(), S = c.scout, s = S.staff[i];
    if (!s) {
      pane(L, x0, y0, x1, y1, { title: `SCOUT ${i + 1}`, right: 'FREE PLACE', rightInk: C.GR });
      if (i !== S.staff.length) { T(L, 'FILL THE OTHER PLACE FIRST', x0 + 6, y0 + 17, C.GR); return; }
      S.pool.forEach((o, k) => {
        const y = y0 + 16 + k * 17;
        if (y + 14 > y1) return;
        T(L, fit(o.name, 74), x0 + 6, y + 3, C.W); T(L, stars(o.q), x0 + 84, y + 3, C.Y);
        const wide = x1 - x0 > 215;
        if (wide) T(L, `${fmtMoney(o.wage)}/M`, x0 + 120, y + 3, C.GR);
        button(ui, `sc:hire:${k}`, x1 - 42, y, 'HIRE', { w: 36, group: `sc${i}`, kind: 'primary', disabled: !!c.biz?.frozen, tip: [o.name, { s: `${fmtMoney(o.wage)} A MONTH`, ink: C.BR }], help: `HIRE ${o.name}: ${fmtMoney(o.wage)} A MONTH`,
          fire: () => { if (hireScout(c, k).ok) { api.save(); toast(ui, 'done', `${o.name} HIRED`, 'SEND HIM TO WORK'); } } });
      });
      return;
    }
    pane(L, x0, y0, x1, y1, { title: s.name, right: stars(s.q), rightInk: C.Y });
    const job = s.job, leagues = [...c.leagues.map((l) => l.id), ABROAD], places = [null, ...leagues, 'youth'];
    const at = !job ? 0 : job.t === 'youth' ? places.length - 1 : job.t === 'league' ? places.indexOf(job.id) : -1;
    const set = (j) => { setJob(c, i, j); api.save(); };
    const move = (d) => () => { const v = places[((at < 0 ? 0 : at) + d + places.length) % places.length]; set(v === null ? null : v === 'youth' ? { t: 'youth' } : { t: 'league', id: v, pos: job?.pos ?? null, age: job?.age ?? 0 }); };
    let y = y0 + 16;
    const w = Math.min(84, x1 - x0 - 80);
    const row = (k, id, txt, dec, inc) => { T(L, k, x0 + 6, y + 3, C.GR); stepper(ui, `sc:${i}:${id}`, x0 + 38, y, txt, { w, group: `sc${i}`, onDec: dec, onInc: inc }); y += 16; };
    if (job?.t === 'player') { T(L, fit(`WATCHING ${api.pShort(api.world().playerById.get(job.id))}`, x1 - x0 - 12), x0 + 6, y + 3, C.W); y += 32; }
    else {
      row('AT', 'at', !job ? 'RESTING' : job.t === 'youth' ? 'BOYS' : lg(job.id), move(-1), move(1));
      if (job?.t === 'league') {
        const pi = JOB_POS.indexOf(job.pos ?? null), np = JOB_POS.length, na = AGES.length;
        row('POS', 'pos', job.pos || 'ANY', () => set({ ...job, pos: JOB_POS[(pi + np - 1) % np] }), () => set({ ...job, pos: JOB_POS[(pi + 1) % np] }));
        row('AGE', 'age', AGES[job.age | 0][0], () => set({ ...job, age: ((job.age | 0) + na - 1) % na }), () => set({ ...job, age: ((job.age | 0) + 1) % na }));
      }
    }
    T(L, fit(job ? `REPORT IN ${s.left} MD` : 'GIVE HIM A JOB', x1 - x0 - 66), x0 + 6, y1 - 12, job ? C.CY : C.OR);
    button(ui, `sc:fire:${i}`, x1 - 50, y1 - 16, 'SACK', { w: 44, group: `sc${i}`, help: `DISMISS ${s.name} (${fmtMoney(s.wage)} A MONTH)`, fire: () => ui.modal({ title: 'DISMISS HIM?', lines: [`${s.name} LEAVES THE CLUB`], def: 1,
      buttons: [{ label: 'DISMISS', kind: 'danger', run: () => { fireScout(c, i); api.save(); } }, { label: 'CANCEL', cancel: true }] }) });
  }
  function reports(ui, x0, y0, x1, y1) {
    const c = api.c(), w = api.world(), rows = [];
    c.scout.reports.forEach((r, a) => r.ids.forEach((id) => {
      const p = w.playerById.get(id);
      if (r.t === 'youth' || !p || p.retired) return;
      const s = seenOf(c, w, p);
      rows.push({ key: `${a}:${id}`, id, md: r.md, name: api.pShort(p), pos: p.pos, age: ageOn(p.birth, c.year) ?? 25, club: p.club ? c.codes[p.club] || '' : isAbroad(p) ? ABROAD_CODE : 'FREE', s, value: p.value || 0, by: r.by });
    }));
    const wide = x1 - x0 > 300, room = x1 - x0 - 24 - 24 - 28 - 26 - 30 - 28 - 24 - (wide ? 50 : 0);
    table(ui, 'sc:rep', [x0, y0, x1, y1], {
      columns: [{ key: 'md', label: 'MD', w: 24, align: 'r', ink: C.GR }, { key: 'name', label: ' REPORTS', w: Math.max(50, room), fmt: (r) => ` ${r.name}` }, { key: 'pos', label: 'POS', w: 28, ink: C.GR }, { key: 'age', label: 'AGE', w: 26, align: 'r', ink: C.GR },
        { key: 'ovr', label: 'OVR', w: 28, align: 'r', fmt: (r) => r.s.text }, { key: 'pot', label: 'POT', w: 24, align: 'r', fmt: (r) => r.s.potText, ink: (r) => ((r.s.pot || 0) >= 8 ? C.Y : C.GR) },
        { key: 'club', label: ' CLUB', w: 30, fmt: (r) => ` ${r.club}`, ink: C.GR }, ...(wide ? [{ key: 'value', label: 'VALUE', w: 50, align: 'r', fmt: (r) => fmtMoney(r.value), ink: C.GR }] : [])],
      rows, rowKey: (r) => r.key, selectOnFocus: false, empty: 'NO REPORTS YET', rowHelp: (r) => `${r.name}: FOUND BY ${r.by} - OPEN HIS CARD`, onFire: (r) => api.marketCard(r.id), onSelect: (r) => api.marketCard(r.id),
    });
  }
  function boys(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), B = c.scout.boys;
    pane(L, x0, y0, x1, y1, { title: 'BOYS FOR THE RESERVES', right: String(B.length), rightInk: C.Y });
    if (!B.length) T(L, fit('SEND A SCOUT TO LOOK FOR BOYS', x1 - x0 - 12), x0 + 6, y0 + 17, C.GR);
    B.forEach((b, i) => {
      const y = y0 + 15 + i * 16;
      if (y + 13 > y1) return;
      T(L, fit(`${b.pos} ${b.shortAscii || b.short}`, x1 - x0 - 152), x0 + 6, y + 3, C.W);
      TR(L, `${ageOn(b.birth, c.year) ?? 17}  POT ${r100(b.potential)}?`, x1 - 82, y + 3, b.potential >= 8 ? C.Y : C.GR);
      button(ui, `sc:boy:${i}`, x1 - 76, y, fmtMoney(b.fee), { w: 44, kind: 'primary', group: 'boys', help: `SIGN ${b.short} FOR THE RESERVES`, fire: () => {
        const r = signUserBoy(c, api.world(), i);
        if (r.ok) { api.invalidate(); api.save(); toast(ui, 'done', `${r.name} JOINS THE RESERVES`); } else toast(ui, 'bad', r.reason === 'money' ? 'NOT ENOUGH MONEY' : reserveText(r));
      } });
      button(ui, `sc:no:${i}`, x1 - 29, y, 'NO', { w: 24, group: 'boys', fire: () => { refuseBoy(c, i); api.save(); } });
    });
  }
  function rival(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), w = api.world(), f = nextUserFixture(c);
    pane(L, x0, y0, x1, y1, { title: 'NEXT RIVAL', right: f ? (f.userSide ? 'AWAY' : 'HOME') : null, rightInk: C.CY });
    if (!f) { T(L, 'THE SEASON IS OVER', x0 + 6, y0 + 17, C.GR); return; }
    const id = f.userSide ? f.home : f.away;
    if (!c.scout.staff.length) { T(L, fit(`${clubName(w, id)}: NO SCOUTS, NO REPORT`, x1 - x0 - 12), x0 + 6, y0 + 17, C.R); return; }
    const r = rivalReport(w, id), str = (k) => strengthOf(clubTeam(c, w, k)), tac = tacticFor(str(id), str(c.user.club), !!f.userSide);
    link(ui, 'sc:rival', x1 - 4 - tw('FULL REPORT') - 40, y0 + 2, 'FULL REPORT', { fire: () => api.openRival(), help: 'HOW THEY PLAY, WHO HURTS AND WHAT WOULD WORK', group: 'rival' });   // U86
    const rows = [['CLUB', clubName(w, id), C.W], ['DANGER MAN', `${api.pShort(r.danger)} ${r.danger.pos}`, C.R], ['STRONG IN', LINE[r.strong], C.OR], ['WEAK IN', LINE[r.weak], C.GA], ['WILL PLAY', TACTIC_NAMES[tac] || tac, C.W]];
    rows.forEach(([k, v, ink], i) => { const y = y0 + 16 + i * 10; if (y + 8 > y1) return; T(L, k, x0 + 6, y, C.GR); T(L, fit(v, x1 - x0 - 82), x0 + 76, y, ink); });
  }
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'scouts'), c = api.c(), compact = uctx.mode === 'compact';
    if (!c.scout) return;
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y1 = rect.y1 - 3, L = ui.layer;
    let Y0 = rect.y0 + 3;
    if (compact) { marketTabs(ui, api, X0, Y0, 'scouts'); Y0 += 15; }
    const h = 84, cw = ((X1 - X0) / SCT.max) | 0;
    for (let i = 0; i < SCT.max; i++) slot(ui, X0 + i * cw, Y0, i === SCT.max - 1 ? X1 : X0 + (i + 1) * cw - 4, Y0 + h, i);
    const y = Y0 + h + 4, mid = X0 + Math.round((X1 - X0) * (compact ? 0.54 : 0.58));
    reports(ui, X0, y, mid - 2, Y1);
    const my = compact ? y + ((Y1 - y) >> 1) : y + Math.min(90, (Y1 - y) >> 1);
    rival(ui, mid + 2, y, X1, my - 2);
    boys(ui, mid + 2, my + 2, X1, Y1);
    const bill = `SCOUTS ${fmtMoney(scoutWages(c))}/M`;
    if (compact) TR(L, bill, X1, Y0 - 12, C.GR);
    void fillRect; void tw;
  }
  return { id: 'scouts', draw, event: (ev) => ev.type !== 'back' };
}
