// mgr-ui/coaching.js — U63: the STAFF screen: STAFF (four posts + the club's two facilities), TRAINING (the week's theme, how
// hard, what every man learns, three individual plans: U82) and MORALE (who is unhappy, who wants to talk). Everything runs by itself if left alone.

import { r100, potOf } from '../../r100.js';   // U65: ratings shown 1-100
import { UI } from '../../ui/palette.js';
import { T, TR, tw, fit, pane, fillRect, meter } from '../../ui/kit.js';
import { button, tabs, stepper, table } from '../../ui/widgets.js';
import { fmtMoney } from '../../manager/finance.js';
import { ageOn } from '../../manager/squad.js';
import { roleOf } from '../../manager/transfer.js';
import { upgradeUserClub, answerUserTalk, clubTeam } from '../../manager/season.js';
import { ATTRS } from '../../manager/names.js';
import { tenthsOf } from '../../manager/contracts.js';
import { THEMES, themeOf, weekOf, setWeek, sharpness, startOf } from '../../manager/training.js';   // U82
import { charOf, captainOf, setCaptain } from '../../manager/character.js';   // U79
import {
  STF, ROLES, PLAN_TEXT, FOCUS_KEYS, hireStaff, fireStaff, levelQuote, setPlan, setFocus, moraleOf, moraleWord, staffWages,
} from '../../manager/staff.js';

const C = UI;
const stars = (q) => '*'.repeat(q) + '-'.repeat(5 - q);
const inkOf = (m) => (m >= STF.mor.happy ? C.GA : m >= STF.mor.low ? C.W : m >= STF.mor.angry ? C.OR : C.R);
const KEY_TEXT = { endurance: 'STAMINA', positioning: 'POSITION' }, short = (k) => KEY_TEXT[k] || k.toUpperCase();
const ROLE_TEXT = { key: 'KEY MAN', xi: 'STARTER', bench: 'SUB', surplus: 'RESERVE' };

export function createCoaching(ms, api, shell) {
  const st = { tab: 0, sel: null, sort: { key: 'mor', dir: 1 }, man: null, tsort: { key: 'pts', dir: -1 } };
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

  /** U82: the week's theme and how hard on the left; the men, what they have learnt and the individual plans on the right. */
  function training(ui, x0, y0, x1, y1) {
    const L = ui.layer, c = api.c(), w = api.world(), K = c.club, wide = x1 - x0 > 520, mid = x0 + (wide ? 200 : 172), cur = weekOf(c);
    const ph = 46, rh = Math.max(12, Math.min(20, ((y1 - y0 - ph - 32) / THEMES.length) | 0)), ty = y0 + 13 + rh * THEMES.length;
    pane(L, x0, y0, mid - 3, y1 - ph - 3, { title: 'THIS WEEK', right: K.wk?.run ? `WEEK ${K.wk.run + 1}` : '', rightInk: C.CY });
    THEMES.forEach(([k, name, , what], i) => {
      const y = y0 + 13 + i * rh, on = k === cur, s = ui.region(`st:wk:${k}`, x0 + 2, y, mid - 5, y + rh - 1, { group: 'week', ring: 'row', help: `${name}: ${what}`, fire: () => { setWeek(c, k); api.save(); } });
      if (on) { fillRect(L, x0 + 2, y, mid - 5, y + rh - 1, C.HI); fillRect(L, x0 + 2, y, x0 + 3, y + rh - 1, C.Y); } else if (s.hover) fillRect(L, x0 + 2, y, mid - 5, y + rh - 1, C.LO);
      T(L, name, x0 + 8, y + ((rh - 7) >> 1), on ? C.Y : C.W);
    });
    const sh = Math.round(10 * sharpness(c)), gain = cur === 'rest' ? 'TIRED LEGS RECOVER' : sh ? `NEXT MATCH: +${sh} IN` : 'NO EDGE, NO GAPS';
    if (ty + 8 < y1 - ph - 3) T(L, gain, x0 + 6, ty + 3, C.GA);
    if (ty + 17 < y1 - ph - 3) T(L, fit(cur === 'rest' ? 'LITTLE IS LEARNT' : themeOf(cur)[3], mid - x0 - 12), x0 + 6, ty + 12, sh ? C.GA : C.GR);
    const tired = clubTeam(c, w, c.user.club).players.filter((p) => (c.cond[p.num]?.fat || 0) > 0.15).length;
    pane(L, x0, y1 - ph, mid - 3, y1, { title: 'HOW HARD', right: `${tired} TIRED`, rightInk: tired > 5 ? C.R : C.GR });
    tabs(ui, 'st:plan', x0 + 6, y1 - ph + 15, PLAN_TEXT, K.plan, (i) => { setPlan(c, i); api.save(); }, { group: 'plan' });
    T(L, fit(['FRESH LEGS, LESS PROGRESS', 'THE USUAL WEEK', 'MORE PROGRESS, INJURIES'][K.plan], mid - x0 - 12), x0 + 6, y1 - 10, K.plan === 1 ? C.GR : C.OR);

    // the men
    const last = new Set((K.up || []).map((u) => u[0])), dh = 92, ry = y1 - dh;
    const rows = [...squad(), ...w.reservesOf(c.user.club)].map((p) => {
      const a0 = startOf(c.people, p), a = tenthsOf(p), x = K.xp?.[p.id], pl = K.focus.find((f) => f.id === p.id);
      let bi = -1; if (x) for (let i = 0; i < 10; i++) if (x[i] > 0 && (bi < 0 || x[i] > x[bi])) bi = i;
      return { id: p.id, p, name: api.pShort(p), pos: p.pos, age: ageOn(p.birth, c.year) ?? 25, ovr: p.ovr, pts: a.reduce((t, v, i) => t + v - a0[i], 0), next: bi < 0 ? '' : short(ATTRS[bi]), frac: bi < 0 ? 0 : x[bi], plan: pl ? short(pl.k) : '', res: !!p.res, last: last.has(p.id) };
    });
    const { key, dir } = st.tsort;
    rows.sort((a, b) => ((a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * dir) || b.ovr - a.ovr || (a.id < b.id ? -1 : 1));
    const at = Math.max(0, rows.findIndex((r) => r.id === st.man)), me = rows[at], nw = x1 - mid - 3 - 20;
    const cols = [{ key: 'name', label: 'NAME', w: Math.max(60, nw - (wide ? 284 : 196)), sort: 'asc', ink: (r) => (r.res ? C.GR : C.W) }, { key: 'pos', label: 'POS', w: 26, ink: C.GR }, { key: 'age', label: 'AGE', w: 28, align: 'r', sort: 'asc' }, { key: 'ovr', label: 'OVR', w: 28, align: 'r', sort: 'desc', fmt: (r) => r100(r.ovr) },
      { key: 'pts', label: 'LEARNT', w: 52, align: 'r', sort: 'desc', fmt: (r) => (r.pts ? `+${r.pts}` : '-'), ink: (r) => (r.last ? C.Y : r.pts ? C.GA : C.GR) },
      ...(wide ? [{ key: 'next', label: ' NEXT', w: 88, fmt: (r) => (r.next ? ` ${r.next} ${r.frac}%` : ' -'), ink: C.GR }] : []), { key: 'plan', label: ' PLAN', w: 60, sort: 'desc', fmt: (r) => ` ${r.plan}`, ink: C.CY }];
    table(ui, 'st:men', [mid + 1, y0, x1, ry - 4], { columns: cols, rows, selected: at, onSelect: (r) => { st.man = r.id; }, sort: st.tsort, onSort: (k, d) => { st.tsort = { key: k, dir: d }; }, rowKey: (r) => r.id, onFire: (r) => { st.man = r.id; },
      rowHelp: (r) => `${r.name}: ${r.pts ? `${r.pts} POINTS LEARNT THIS SEASON` : r.age > 29 ? 'TRAINING ONLY SLOWS HIS DECLINE' : r.ovr >= (r.p.potential ?? 0) ? 'HE IS AS GOOD AS HE CAN BE' : 'NOTHING NEW YET'}${r.res ? ' (RESERVES)' : ''}` });
    if (!me) return;
    const p = me.p, a0 = startOf(c.people, p), a = tenthsOf(p), x = K.xp?.[p.id], pl = K.focus.find((f) => f.id === p.id), keys = themeOf(cur)[2], cw = ((x1 - mid - 9) / 2) | 0;
    pane(L, mid + 1, ry, x1, y1, { title: `${me.name}, ${me.age}`, right: `LEVEL ${r100(p.ovr)} OF ${r100(potOf(p))}`, rightInk: C.Y });
    ATTRS.forEach((k, i) => {
      const bx = mid + 7 + (i >= 5 ? cw : 0), y = ry + 15 + (i % 5) * 11, d = a[i] - a0[i], just = (K.up || []).some((u) => u[0] === p.id && u[1] === i);
      T(L, short(k), bx, y, keys.includes(k) || pl?.k === k ? C.Y : C.GR); TR(L, String(a[i]), bx + 68, y, just ? C.Y : C.W);
      if (d) T(L, `+${d}`, bx + 72, y, just ? C.Y : C.GA);
      const mw = cw - 100; if (mw > 16) meter(L, bx + 90, y + 1, mw, (x?.[i] || 0) / 100, C.GA, 5);
    });
    const by = y1 - 16;
    if (p.pos === 'GK' || me.age > 29) { T(L, p.pos === 'GK' ? 'KEEPERS WORK WITH THEIR COACH' : 'OVER 29: NO INDIVIDUAL PLAN', mid + 7, by + 3, C.GR); return; }
    const all = [null, ...FOCUS_KEYS], ki = pl ? all.indexOf(pl.k) : 0, step = (d) => () => { const r = setFocus(c, p.id, all[(ki + d + all.length) % all.length]); if (r.ok) api.save(); else ui.toast({ kind: 'warn', lines: [`ONLY ${STF.focusMax} INDIVIDUAL PLANS`] }); };
    T(L, `OWN PLAN ${K.focus.length}/${STF.focusMax}`, mid + 7, by + 3, C.CY);
    stepper(ui, 'st:own', mid + 82, by, pl ? short(pl.k) : 'NONE', { w: 74, group: 'own', onDec: step(-1), onInc: step(1), help: 'EXTRA WORK ON ONE THING, ALL SEASON (UP TO 29 YEARS OLD)' });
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
