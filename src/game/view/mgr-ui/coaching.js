// mgr-ui/coaching.js — U63: the STAFF screen: STAFF (four posts + the club's two facilities), TRAINING (how hard,
// three individual plans) and MORALE (who is unhappy, who wants to talk). Everything runs by itself if left alone.

import { r100 } from '../../r100.js';   // U65: ratings shown 1-100
import { UI } from '../../ui/palette.js';
import { T, TR, tw, fit, pane, fillRect, meter } from '../../ui/kit.js';
import { button, tabs, stepper, table } from '../../ui/widgets.js';
import { fmtMoney } from '../../manager/finance.js';
import { ageOn } from '../../manager/squad.js';
import { roleOf } from '../../manager/transfer.js';
import { upgradeUserClub, answerUserTalk, clubTeam } from '../../manager/season.js';
import { charOf, captainOf, setCaptain } from '../../manager/character.js';   // U79
import {
  STF, ROLES, PLAN_TEXT, FOCUS_KEYS, hireStaff, fireStaff, levelQuote, setPlan, setFocus, moraleOf, moraleWord, staffWages,
} from '../../manager/staff.js';

const C = UI;
const stars = (q) => '*'.repeat(q) + '-'.repeat(5 - q);
const inkOf = (m) => (m >= STF.mor.happy ? C.GA : m >= STF.mor.low ? C.W : m >= STF.mor.angry ? C.OR : C.R);
const KEY_TEXT = { endurance: 'STAMINA', positioning: 'POSITION' };
const ROLE_TEXT = { key: 'KEY MAN', xi: 'STARTER', bench: 'SUB', surplus: 'RESERVE' };

export function createCoaching(ms, api, shell) {
  const st = { tab: 0, sel: null, sort: { key: 'mor', dir: 1 } };
  const done = (ui, ...lines) => { api.save(); ui.toast({ kind: 'done', lines }); };
  const squad = () => api.world().squadOf(api.c().user.club);

  function posts(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), K = c.club, w2 = ((x1 - x0) / 2) | 0, fh = 50, h = Math.min(70, ((y1 - y0 - fh) / 2) | 0);
    ROLES.forEach(([role, name, what], i) => {
      const a = x0 + (i % 2) * w2, z = i % 2 ? x1 : a + w2 - 4, t = y0 + (i >> 1) * h, b = Math.min(t + h - 4, t + 66), m = K.men[role];
      pane(L, a, t, z, b, { title: name, right: m ? stars(m.q) : 'CLUB MAN', rightInk: m ? C.Y : C.GR });
      if (m) {
        T(L, fit(m.name, z - a - 100), a + 6, t + 17, C.W); TR(L, `${fmtMoney(m.wage)}/M`, z - 6, t + 17, C.GR); T(L, what, a + 6, t + 28, C.GA);
        button(ui, `st:fire:${role}`, z - 50, b - 16, 'SACK', { w: 44, group: role, help: `DISMISS ${m.name}`, fire: () => ui.modal({ title: 'DISMISS?', lines: [`${m.name} LEAVES THE CLUB`], def: 1, buttons: [{ label: 'DISMISS', kind: 'danger', run: () => { fireStaff(c, role); api.save(); } }, { label: 'CANCEL', cancel: true }] }) });
        return;
      }
      K.pool[role].forEach((o, k) => {
        const y = t + 15 + k * 16;
        T(L, fit(o.name, z - a - 136), a + 6, y + 3, C.W); T(L, stars(o.q), z - 122, y + 3, C.Y); TR(L, fmtMoney(o.wage), z - 48, y + 3, C.GR);
        button(ui, `st:hire:${role}:${k}`, z - 42, y, 'HIRE', { w: 36, kind: 'primary', group: role, disabled: !!c.biz?.frozen, help: `${what} - ${fmtMoney(o.wage)} A MONTH`, fire: () => { if (hireStaff(c, role, k).ok) done(ui, `${o.name} HIRED`, name); } });
      });
      if (b - t > 58) T(L, what, a + 6, b - 11, C.GR);
    });
    const fy = y0 + 2 * h; y1 = fy + fh - 2;
    [['train', 'TRAINING GROUND', 'ALL PLAYERS IMPROVE MORE'], ['youth', 'ACADEMY', 'BETTER BOYS EVERY SUMMER']].forEach(([k, name, what], i) => {
      const a = x0 + i * w2, z = i ? x1 : a + w2 - 4, q = levelQuote(c, api.world(), k), on = K.work?.k === k;
      pane(L, a, fy, z, y1, { title: name, right: `LEVEL ${K.level[k]}/${STF.level.max}`, rightInk: C.Y });
      T(L, on ? `LEVEL ${K.work.n} IN ${K.work.left} MATCHDAYS` : what, a + 6, fy + 17, on ? C.OR : C.GR);
      if (on) meter(L, a + 6, fy + 32, z - a - 12, 1 - K.work.left / STF.level.len, C.GA, 5);
      else if (q) {
        button(ui, `st:up:${k}`, a + 6, y1 - 16, `IMPROVE: ${fmtMoney(q.cost)}`, { group: 'ground', disabled: !!K.work || c.fin.bal < q.cost || !!c.biz?.frozen, help: `LEVEL ${q.to} AFTER ${q.len} MATCHDAYS OF WORKS`,
          fire: () => ui.modal({ title: name, lines: [`LEVEL ${q.to} FOR ${fmtMoney(q.cost)}?`, { s: `READY IN ${q.len} MATCHDAYS`, ink: C.GR }], def: 1, buttons: [{ label: 'BUILD', kind: 'primary', run: () => { if (upgradeUserClub(c, api.world(), k).ok) done(ui, 'THE WORKS START'); } }, { label: 'CANCEL', cancel: true }] }) });
        if (c.fin.bal < q.cost) TR(L, 'NOT ENOUGH MONEY', z - 6, y1 - 12, C.R);
      } else T(L, 'THE BEST IT CAN BE', a + 6, y1 - 12, C.GA);
    });
  }

  function training(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), K = c.club, mid = x0 + Math.round((x1 - x0) * 0.46);
    pane(L, x0, y0, mid - 3, y1, { title: 'HOW HARD WE TRAIN' });
    tabs(ui, 'st:plan', x0 + 6, y0 + 17, PLAN_TEXT, K.plan, (i) => { setPlan(c, i); api.save(); }, { group: 'plan' });
    const P = [['FRESH LEGS, FEW INJURIES', 'LESS FORM, LESS PROGRESS'], ['THE USUAL WEEK', 'NOTHING GAINED, NOTHING LOST'], ['MORE FORM, MORE PROGRESS', 'TIRED LEGS, MORE INJURIES']][K.plan];
    T(L, fit(P[0], mid - x0 - 15), x0 + 6, y0 + 38, K.plan === 1 ? C.W : C.GA); T(L, fit(P[1], mid - x0 - 15), x0 + 6, y0 + 48, K.plan === 1 ? C.GR : C.OR);
    const sq = squad(), tired = clubTeam(c, api.world(), c.user.club).players.filter((p) => (c.cond[p.num]?.fat || 0) > 0.15).length;
    T(L, 'TIRED PLAYERS', x0 + 6, y0 + 64, C.GR); T(L, String(tired), x0 + 96, y0 + 64, tired > 5 ? C.R : C.W);
    pane(L, mid + 3, y0, x1, y1, { title: 'INDIVIDUAL PLANS', right: `${K.focus.length}/${STF.focusMax}`, rightInk: C.Y });
    const list = [...sq, ...api.world().reservesOf(c.user.club)].filter((p) => p.pos !== 'GK' && (ageOn(p.birth, c.year) ?? 25) <= 29).sort((a, b) => (ageOn(a.birth, c.year) ?? 25) - (ageOn(b.birth, c.year) ?? 25) || (a.id < b.id ? -1 : 1));
    const free = () => list.filter((p) => !K.focus.some((f) => f.id === p.id));
    for (let i = 0; i < STF.focusMax; i++) {
      const y = y0 + 17 + i * 30, f = K.focus[i], w = x1 - mid - 60;
      if (y + 28 > y1) break;
      if (i) fillRect(L, mid + 6, y - 3, x1 - 3, y - 3, C.HI);
      if (!f) { if (i === K.focus.length) button(ui, 'st:add', mid + 9, y, '+ ADD A PLAYER', { group: 'focus', help: 'HE WORKS ON ONE THING ALL SEASON (UP TO 29 YEARS OLD)', fire: () => { const p = free()[0]; if (p) { setFocus(c, p.id, 'speed'); api.save(); } } }); continue; }
      const p = api.world().playerById.get(f.id), step = (d) => () => { const fr = free(); if (!fr.length) return; const at = list.indexOf(p); let q = at; do q = (q + d + list.length) % list.length; while (K.focus.some((g) => g.id === list[q].id) && q !== at); f.id = list[q].id; api.save(); };
      const ki = FOCUS_KEYS.indexOf(f.k), nk = FOCUS_KEYS.length;
      stepper(ui, `st:who:${i}`, mid + 9, y - 1, fit(`${api.pShort(p)} ${ageOn(p.birth, c.year) ?? ''}`, w - 34), { w: w - 30, group: `f${i}`, onDec: step(-1), onInc: step(1) });
      stepper(ui, `st:key:${i}`, mid + 9, y + 12, `${KEY_TEXT[f.k] || f.k.toUpperCase()} ${r100(p[f.k])}`, { w: w - 30, group: `f${i}`, onDec: () => { f.k = FOCUS_KEYS[(ki + nk - 1) % nk]; api.save(); }, onInc: () => { f.k = FOCUS_KEYS[(ki + 1) % nk]; api.save(); } });
      button(ui, `st:del:${i}`, x1 - 42, y - 1, 'STOP', { w: 36, group: `f${i}`, fire: () => { setFocus(c, f.id, null); api.save(); } });
    }
  }

  function morale(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), w = api.world(), K = c.club, mid = x0 + Math.round((x1 - x0) * 0.56);
    const cap = captainOf(c, w), y2 = y1 - 41;   // U79: the captain and what each player is like
    const rows = squad().map((p) => ({ id: p.id, name: `${api.pShort(p)}${p.id === cap?.id ? ' (C)' : ''}`, pos: p.pos, ovr: p.ovr, mor: moraleOf(c, p.id), role: roleOf(w, c.user.club, p.id), vow: K.vows[p.id], cap: p.id === cap?.id, ch: charOf(p), chn: charOf(p).name, loan: !!p.loan }));
    const big = mid - x0 > 380 ? 90 : 0;
    const cols = [{ key: 'name', label: 'NAME', w: Math.max(60, mid - x0 - 20 - 24 - 28 - 52 - 60 - big), sort: 'asc' }, { key: 'pos', label: 'POS', w: 24, ink: C.GR }, { key: 'ovr', label: 'OVR', w: 28, align: 'r', sort: 'desc', fmt: (r) => r100(r.ovr) },
      { key: 'role', label: ' ROLE', w: 52, fmt: (r) => ` ${ROLE_TEXT[r.role]}`, ink: C.GR }, ...(big ? [{ key: 'chn', label: ' CHARACTER', w: big, sort: 'asc', fmt: (r) => ` ${r.ch.name}`, ink: C.CY }] : []), { key: 'mor', label: ' MORALE', w: 60, sort: 'asc', fmt: (r) => ` ${r.vow ? `VOW ${r.vow.need}/${r.vow.left}` : moraleWord(r.mor)}`, ink: (r) => (r.vow ? C.CY : inkOf(r.mor)) }];
    const { key, dir } = st.sort;
    rows.sort((a, b) => ((a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * dir) || (a.id < b.id ? -1 : 1));
    const at = Math.max(0, rows.findIndex((r) => r.id === st.sel)), me = rows[at];
    table(ui, 'st:mor', [x0, y0, mid - 3, y2], { columns: cols, rows, selected: at, onSelect: (r) => { st.sel = r.id; }, sort: st.sort, onSort: (k, d) => { st.sort = { key: k, dir: d }; }, rowKey: (r) => r.id, onFire: (r) => api.openPlayerPanel(r.id), rowHelp: (r) => `${r.name}: ${moraleWord(r.mor)}${r.vow ? ` - YOU PROMISED ${r.vow.need} MORE GAMES IN THE NEXT ${r.vow.left}` : ''}` });
    if (me) {
      pane(L, x0, y2 + 4, mid - 3, y1, { title: `${me.name}: ${me.ch.name}`, right: me.cap ? (cap.auto ? "STAFF'S CHOICE" : 'YOUR CAPTAIN') : null, rightInk: C.Y });
      if (!me.cap && !me.loan) button(ui, 'st:cap', mid - 3 - 84, y1 - 16, 'MAKE CAPTAIN', { w: 78, group: 'cap', help: 'A GOOD CAPTAIN SOFTENS EVERY DEFEAT', fire: () => { if (setCaptain(c, w, me.id).ok) done(ui, `${me.name} IS THE CAPTAIN`); } });
      T(L, fit(me.ch.text, mid - 3 - x0 - (me.cap || me.loan ? 12 : 100)), x0 + 6, y1 - 12, C.GR);
    }
    pane(L, mid + 3, y0, x1, y1, { title: 'WANT TO TALK', right: String(K.talks.length), rightInk: K.talks.length ? C.R : C.GR });
    if (!K.talks.length) { ['NOBODY HAS COMPLAINED', 'WINS AND MINUTES KEEP THEM HAPPY'].forEach((s, i) => T(L, fit(s, x1 - mid - 14), mid + 9, y0 + 17 + i * 10, C.GR)); return; }
    const hw = x1 - mid - 14, act = (id, how) => (ui2) => { const p = w.playerById.get(id), r = answerUserTalk(c, w, id, how); if (r.ok) done(ui2 || ui, how === 'promise' ? `${api.pShort(p)} WILL PLAY` : how === 'list' ? `${api.pShort(p)} IS FOR SALE` : `${api.pShort(p)} IS NOT PLEASED`); };
    K.talks.forEach((t, i) => {
      const p = w.playerById.get(t.id), y = y0 + 17 + i * 38;
      if (!p || y + 34 > y1) return;
      T(L, fit(`${api.pShort(p)} WANTS TO PLAY MORE`, hw), mid + 9, y, C.W);
      T(L, fit(`ANSWER IN ${Math.max(1, STF.talk.wait - ((c.md | 0) - t.md))} MD`, hw), mid + 9, y + 9, C.GR);
      let x = mid + 9;
      for (const [how, lab, help] of [['promise', 'PROMISE', `HE PLAYS ${STF.talk.vowNeed} OF THE NEXT ${STF.talk.vowLen} GAMES`], ['list', 'SELL', 'PUT HIM ON THE TRANSFER LIST'], ['no', 'NO', 'HE STAYS AND STAYS ANGRY']]) x += button(ui, `st:${how}:${i}`, x, y + 19, lab, { group: `t${i}`, kind: how === 'promise' ? 'primary' : 'normal', help, fire: () => act(t.id, how)(ui) }) + 4;
    });
  }

  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = shell.frame(ui, uctx, 'staff'), c = api.c();
    if (!c.club) return;
    const X0 = rect.x0 + 3, X1 = rect.x1 - 4, Y0 = rect.y0 + 3, Y1 = rect.y1 - 3;
    tabs(ui, 'st:tab', X0, Y0, ['STAFF', 'TRAINING', c.club.talks.length ? 'MORALE !' : 'MORALE'], st.tab, (i) => { st.tab = i; }, { group: 'sttabs' });
    const bill = `STAFF ${fmtMoney(staffWages(c))}/M`;
    TR(ui.layer, bill, X1, Y0 + 3, C.GR); void tw;
    [posts, training, morale][st.tab](ui, X0, Y0 + 17, X1, Y1);
  }
  return { id: 'staff', draw, state: st, event: (ev) => ev.type !== 'back' };
}
