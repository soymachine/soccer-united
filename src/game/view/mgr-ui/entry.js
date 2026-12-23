// mgr-ui/entry.js — U21 C: the v2 screens before a career: MANAGER entry (continue / new / import),
// the league pick and the club pick. No career → no rail: the bare frame (common.js bareFrame).
// The legacy club pick showed the 3D kit figures through zoom windows; here the kits are UI figures
// (kit.js figure ×3 in the club's home / away colours, nearestUI inks) and a two-colour badge
// (D-U21-C-3), so nothing of the pitch scene is needed.

import { r100 } from '../../r100.js';   // U65: ratings shown 1-100
import { UI, nearestUI } from '../../ui/palette.js';
import { T, TR, TC, tw, fit, fillRect, pane, badge, figure, meter, POS_INK } from '../../ui/kit.js';
import { button, table } from '../../ui/widgets.js';
import { asciiName } from '../../cup.js';
import { clubName } from '../../manager/season.js';
import { strengthOf } from '../../manager/quicksim.js';
import { ICON } from '../../ui/icons.js';
import { bareFrame, section } from './common.js';
import { clubInks, hexRGB } from './model.js';

const C = UI;
const COUNTRY = { ENG: 'ENGLAND', ESP: 'SPAIN', ITA: 'ITALY', GER: 'WEST GERMANY', FRA: 'FRANCE' };

/** Two inks of a kit ({ shirt, shorts, socks } hex) for a UI figure. */
function kitInks(k) {
  if (!k) return { shirt: C.W, shorts: C.W, socks: C.W };
  return { shirt: nearestUI(hexRGB(k.shirt)), shorts: nearestUI(hexRGB(k.shorts)), socks: nearestUI(hexRGB(k.socks || k.shirt)) };
}
const seasonOf = (w) => String(w?.season || '1990-91').replace(/[^0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------------------------------------------------------------- MANAGER entry
export function createEntry(ms, api) {
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = bareFrame(ui, uctx, 'MANAGER', { right: `SEASON ${seasonOf(api.world())} - FIVE NATIONS - TEN LEAGUES`, ic: ICON.star });
    const L = ui.layer, compact = uctx.mode === 'compact';
    const cx = (rect.x0 + rect.x1) >> 1;
    let y = rect.y0 + (compact ? 8 : 18);
    TC(L, 'MANAGER', cx, y, C.Y, { scale: compact ? 2 : 3 }); y += compact ? 20 : 28;
    TC(L, 'PICK A CLUB, PLAY OR SIMULATE EVERY MATCHDAY', cx, y, C.GR); y += 10;
    TC(L, 'CONTRACTS, TRANSFERS, THE BOARD, NEW RULES EVERY SEASON', cx, y, C.GR); y += compact ? 12 : 18;
    if (api.loading()) {
      const err = api.loadErr();
      TC(L, err || 'LOADING 1990-91 DATA...', cx, y + 20, err ? C.R : C.W);
      if (!err && (ui.tick % 60) < 40) TC(L, '...', cx, y + 32, C.GR);
      button(ui, 'en:back', cx - 30, rect.y1 - 22, 'BACK', { w: 60, group: 'entry', fire: () => api.toPlay(), help: 'BACK TO THE GAME MODES' });
      return;
    }
    const pw = Math.min(300, rect.x1 - rect.x0 - 20), px0 = cx - (pw >> 1), px1 = px0 + pw;
    const saved = api.saved(), rows = api.slots() || [], pick = api.slotNow(), some = rows.some(Boolean), full = api.slotsFull();
    if (some) {   // U85: the careers side by side
      const rh = compact ? 14 : 22, ph = 17 + rows.length * rh;
      pane(L, px0, y, px1, y + ph, { title: 'YOUR CAREERS', right: `${rows.filter(Boolean).length} OF ${rows.length}`, rightInk: C.GR });
      rows.forEach((s, i) => {
        const ry = y + 15 + i * rh, on = s && i + 1 === pick;
        if (!s) { T(L, `${i + 1}`, px0 + 6, ry + (compact ? 3 : 7), C.GR); T(L, 'FREE', px0 + 40, ry + (compact ? 3 : 7), C.GR); return; }
        const r = ui.region(`en:slot:${i + 1}`, px0 + 2, ry, px1 - 2, ry + rh - 2, { group: 'slots', ring: 'box', fire: () => (on ? api.continueCareer() : api.pickSlot(i + 1)), help: on ? 'CARRY ON WITH THIS CAREER' : 'CHOOSE THIS CAREER' });
        if (on || r.hover) fillRect(L, px0 + 2, ry, px1 - 2, ry + rh - 2, on ? C.HI : C.LO);
        const [a, b] = s.kit ? s.kit.map((h) => nearestUI(hexRGB(h))) : [C.W, C.GR];
        T(L, `${i + 1}`, px0 + 6, ry + (compact ? 3 : 7), on ? C.Y : C.GR);
        badge(L, px0 + 15, ry + (compact ? -1 : 2), s.code, a, b, 1);
        const right = `${s.season}`, tx = px0 + 40;
        if (compact) { TR(L, `${s.st}  ${right}`, px1 - 6, ry + 3, on ? C.W : C.GR); T(L, fit(s.name, px1 - tx - 12 - tw(`${s.st}  ${right}`)), tx, ry + 3, on ? C.Y : C.W); return; }
        T(L, fit(s.name, px1 - tx - 60), tx, ry + 2, on ? C.Y : C.W); TR(L, right, px1 - 6, ry + 2, on ? C.W : C.GR);
        T(L, fit(`${s.league} - ${s.st}${s.pos ? ` - POSITION ${s.pos}` : ''}`, px1 - tx - 8), tx, ry + 11, s.st === 'SACKED' ? C.R : C.GR);
      });
      y += ph + 4;
      const nm = rows[pick - 1]?.name || '';
      const w0 = button(ui, 'en:continue', px0, y, 'CONTINUE CAREER', { kind: 'primary', group: 'entry', disabled: !saved, fire: () => api.continueCareer(), help: `CARRY ON WITH ${nm}` });
      void w0;
      button(ui, 'en:del', px1 - 60, y, 'DELETE', { w: 60, group: 'entry', kind: 'danger', disabled: !pick, help: `DELETE ${nm}`, fire: () => ui.modal({ title: 'DELETE THIS CAREER?', danger: true, lines: [nm, { s: 'IT CANNOT BE UNDONE. EXPORT IT FIRST', ink: C.GR }, { s: 'FROM ITS SAVE MENU TO KEEP A COPY.', ink: C.GR }], def: 1,
        buttons: [{ label: 'DELETE', kind: 'danger', run: () => { api.deleteSlot(pick); } }, { label: 'KEEP IT', cancel: true }] }) });
      y += 18;
    }
    // no empty place left: a new career takes the chosen one's, but only after asking
    const ask = (go) => () => { if (!full) { go(); return; } ui.modal({ title: 'ALL PLACES ARE TAKEN', danger: true, lines: [`IT WILL REPLACE PLACE ${pick}:`, { s: rows[pick - 1]?.name || '', ink: C.Y }], def: 1, buttons: [{ label: 'REPLACE IT', kind: 'danger', run: go }, { label: 'NO', cancel: true }] }); };
    const bw = Math.min(140, (pw - 8) >> 1);
    button(ui, 'en:new', px0, y, 'NEW CAREER', { w: bw, kind: some ? 'normal' : 'primary', group: 'entry', fire: ask(() => api.newCareer()),
      tip: ['NEW CAREER', { s: 'CHOOSE A LEAGUE, THEN A CLUB', ink: C.BR }, ...(some ? [{ s: full ? `IT REPLACES PLACE ${pick}` : 'THE OTHERS ARE KEPT', ink: full ? C.OR : C.BR }] : [])], help: 'START A NEW CAREER: A LEAGUE, THEN A CLUB' });
    button(ui, 'en:import', px1 - bw, y, 'IMPORT SAVE', { w: bw, group: 'entry', fire: ask(() => api.importSave()), tip: ['IMPORT SAVE', { s: 'LOAD A CAREER FILE YOU EXPORTED', ink: C.BR }], help: 'LOAD A CAREER FROM AN EXPORTED FILE' });
    y += 18;
    button(ui, 'en:back', cx - 30, y, 'BACK', { w: 60, group: 'entry', fire: () => api.toPlay(), help: 'BACK TO THE GAME MODES' });
    const note = api.noteNow();
    if (note) TC(L, note, cx, Math.min(rect.y1 - 10, y + 18), C.R);
    // FIRE straight away runs the main button (CONTINUE CAREER when there is a save)
    const want = saved ? 'en:continue' : 'en:new';   // (the save loads after the first frame)
    if (!/^en:/.test(ui.focusId || '') || ms.v2entryWant !== want) { ui.focus(want); ms.v2entryWant = want; }
  }
  return { id: 'entry', draw, event: (ev) => ev.type !== 'back' };
}

// ---------------------------------------------------------------- league pick
export function createLeaguePick(ms, api) {
  function draw(ui, uctx) {
    ms.v2rt = ui;
    const rect = bareFrame(ui, uctx, 'NEW CAREER', { right: '1 - CHOOSE A LEAGUE', rightInk: C.CY, ic: ICON.list });
    const L = ui.layer, w = api.world(), compact = uctx.mode === 'compact';
    const ls = api.leagues();
    ms.league = Math.max(0, Math.min(ls.length - 1, ms.league | 0));
    const X0 = rect.x0 + 6, X1 = rect.x1 - 6, Y0 = rect.y0 + 5, Y1 = rect.y1 - 4;
    const dw = compact ? 0 : 200;
    const tx1 = X1 - (dw ? dw + 6 : 0);
    const rows = ls.map((l, i) => ({ i, l, country: COUNTRY[l.country] || l.country, name: asciiName(l.name), n: l.clubs.length, tier: l.tier }));
    table(ui, 'lp:list', [X0, Y0, tx1, Y1 - 20], {
      columns: [
        { key: 'country', label: 'COUNTRY', w: compact ? 84 : 96, ink: (r) => (r.i === ms.league ? C.Y : C.W) },
        { key: 'tier', label: 'DIV', w: 30, ink: C.GR },
        { key: 'name', label: 'LEAGUE', w: Math.max(80, tx1 - X0 - (compact ? 84 : 96) - 28 - 50 - 30), fmt: (r) => `${r.name}${r.l.synthetic ? ' *' : ''}` },
        { key: 'n', label: 'CLUBS', w: 40, align: 'r', ink: C.GR },
      ],
      rows, selected: ms.league, rowKey: (r) => r.l.id, rowH: compact ? 10 : 13,
      onSelect: (r) => { ms.league = r.i; }, onFire: (r) => api.openClubs(r.i),
      rowHelp: (r) => `${r.country} - ${r.name}: ${r.n} CLUBS${r.l.synthetic ? ' (INVENTED)' : ''} - CLICK AGAIN / ENTER: CHOOSE A CLUB`,
      rowTip: (r) => (r.l.synthetic ? ['SECOND DIVISION', { s: 'INVENTED CLUBS AND PLAYERS', ink: C.BR }] : null),
    });
    if (!/^lp:/.test(ui.focusId || '')) ui.focus(`lp:list:r:${ls[ms.league]?.id}`);
    T(L, fit('* SECOND DIVISIONS: INVENTED CLUBS AND PLAYERS', tx1 - X0 - 186), X0, Y1 - 12, C.GR);
    let bx = tx1 - 60;
    button(ui, 'lp:back', bx, Y1 - 15, 'BACK', { w: 60, group: 'acts', fire: () => api.toEntry() });
    bx -= 116;
    button(ui, 'lp:go', bx, Y1 - 15, 'CHOOSE A CLUB', { w: 110, kind: 'primary', group: 'acts', fire: () => api.openClubs(ms.league), help: 'THE CLUBS OF THIS LEAGUE' });
    if (dw) {
      const l = ls[ms.league];
      if (!l) return;
      const x0 = X1 - dw;
      pane(L, x0, Y0, X1, Y1, { title: COUNTRY[l.country] || l.country, right: `DIV ${l.tier}`, rightInk: C.CY });
      let y = Y0 + 16;
      T(L, fit(asciiName(l.name), dw - 10), x0 + 6, y, C.Y); y += 14;
      const kv = (k, v, ink = C.W) => { T(L, k, x0 + 6, y, C.GR); TR(L, fit(String(v), dw - 90), X1 - 6, y, ink); y += 10; };
      kv('CLUBS', l.clubs.length);
      kv('POINTS', `${l.winPoints ?? 2} A WIN`);
      kv(l.tier > 1 ? 'PROMOTION' : 'RELEGATION', l.tier > 1 ? `TOP ${l.promote || 0}` : `LAST ${l.relegate || 0}`);
      kv('FOREIGNERS', `${l.foreignLimit ?? 3} A SQUAD`);
      kv('DATA', l.synthetic ? 'INVENTED' : 'REAL 1990-91', l.synthetic ? C.OR : C.W);
      y += 6;
      section(L, 'BEST CLUBS', x0 + 6, y, X1 - 6); y += 12;
      const best = l.clubs.map((id) => w.clubById.get(id)).filter(Boolean).sort((a, b) => (b.reputation || 0) - (a.reputation || 0)).slice(0, Math.max(1, ((Y1 - y - 6) / 10) | 0));
      for (const cl of best) {
        const [a, b] = clubInks(w, cl.id);
        fillRect(L, x0 + 6, y, x0 + 9, y + 6, a); fillRect(L, x0 + 10, y, x0 + 13, y + 6, b);
        T(L, fit(asciiName(cl.name), dw - 60), x0 + 18, y, C.W);
        TR(L, `REP ${cl.reputation ?? '-'}`, X1 - 6, y, C.GR);
        y += 10;
      }
    }
  }
  return { id: 'leaguePick', draw, event: (ev) => ev.type !== 'back' };
}

// ---------------------------------------------------------------- club pick
export function createClubPick(ms, api) {
  let memo = null;
  /** Ratings of the league's clubs (buildTeam is not free: once per league). */
  function clubRows() {
    const l = api.pickLeague();
    if (memo && memo.l === l) return memo.rows;
    const rows = api.pickClubs().map((cl, i) => {
      const t = api.pickTeam(cl);
      return { i, cl, t, code: t.code, name: asciiName(cl.name), ovr: api.rating10(t), rep: cl.reputation || 0, syn: !!cl.synthetic };
    });
    memo = { l, rows };
    return rows;
  }
  let figsOff = null;

  function detail(ui, x0, y0, x1, y1, r, compact) {
    const L = ui.layer, w = api.world();
    const cl = r.cl, t = r.t, st = strengthOf(t), sq = w.squadOf(cl.id);
    pane(L, x0, y0, x1, y1, { title: fit(asciiName(cl.name), x1 - x0 - 60), right: r.code, rightInk: C.CY });
    const [a, b] = clubInks(w, cl.id);
    let y = y0 + 16;
    const k = compact ? 2 : 3;
    badge(L, x0 + 8, y, r.code, a, b, compact ? 1 : 2);
    // kits: UI figures (D-U21-C-3)
    const fx = x0 + 8 + 21 * (compact ? 1 : 2) + 14;
    const hk = kitInks(cl.kits?.home), ak = kitInks(cl.kits?.away);
    const gap = compact ? 20 : 10;
    figure(L, fx, y, k, hk); figure(L, fx + 7 * k + gap, y, k, ak);
    TC(L, 'HOME', fx + ((7 * k) >> 1), y + 12 * k + 3, C.GR); TC(L, 'AWAY', fx + 7 * k + gap + ((7 * k) >> 1), y + 12 * k + 3, C.GR);
    const rx = fx + 2 * 7 * k + gap + 12;
    T(L, `OVR ${r.ovr}`, rx, y, C.Y, compact ? undefined : { scale: 2 });
    const ry = y + (compact ? 11 : 18);
    T(L, 'REP', rx, ry, C.GR);
    for (let s = 0; s < 5; s++) fillRect(L, rx + 22 + 7 * s, ry + 1, rx + 26 + 7 * s, ry + 5, s < Math.round(r.rep / 2) ? C.Y : C.HI);
    if (!compact) T(L, cl.synthetic ? 'INVENTED CLUB' : `REPUTATION ${r.rep}/10`, rx, ry + 11, C.GR);
    y += 12 * k + 14;
    const bars = [['ATTACK', st.att], ['MIDFIELD', st.mid], ['DEFENCE', st.def], ['KEEPER', st.gk]];
    const bw = x1 - x0 - 100;
    for (const [lab, v] of bars) {
      T(L, lab, x0 + 8, y, C.GR);
      meter(L, x0 + 62, y + 1, bw, v / 10, v >= 7 ? C.Y : C.W);
      TR(L, r100(v), x1 - 6, y, C.W);
      y += 10;
    }
    y += 3;
    const ages = t.players.map((p) => p.age).filter((x) => x != null);
    T(L, `SQUAD ${sq.length}`, x0 + 8, y, C.GR);
    T(L, `AVERAGE AGE ${ages.length ? (ages.reduce((s2, v) => s2 + v, 0) / ages.length).toFixed(1) : '-'}`, x0 + 80, y, C.GR);
    y += 10;
    const ld = w.leagueById.get(api.pickLeague().id);
    if (y + 8 < y1 - 18 && ld) { T(L, fit(`${ld.winPoints ?? 2} PTS A WIN - ${ld.tier > 1 ? `TOP ${ld.promote} GO UP` : `LAST ${ld.relegate} GO DOWN`}`, x1 - x0 - 12), x0 + 8, y, C.GR); y += 14; }
    // the best players (as much as fits)
    const n = Math.min(10, ((y1 - 24 - y - 12) / 9) | 0);
    if (n >= 3) {
      section(L, 'BEST PLAYERS', x0 + 8, y, x1 - 6); y += 12;
      const best = sq.slice().sort((p, q) => q.ovr - p.ovr || (p.id < q.id ? -1 : 1)).slice(0, n);
      const half = compact ? 0 : (n > 5 ? Math.ceil(n / 2) : 0);
      best.forEach((p, i) => {
        const col = half && i >= half ? 1 : 0, yy = y + 9 * (col ? i - half : i), xx = x0 + 8 + col * (((x1 - x0) / 2) | 0);
        const cw = half ? ((x1 - x0) / 2 | 0) - 12 : x1 - x0 - 16;
        T(L, p.pos, xx, yy, POS_INK[p.pos] ?? C.GR);
        T(L, fit(asciiName(p.shortAscii || p.short || p.name), cw - 50), xx + 18, yy, C.W);
        TR(L, r100(p.ovr), xx + cw, yy, p.ovr >= 8 ? C.Y : C.W);
      });
    }
    button(ui, 'cp:start', x0 + 8, y1 - 18, 'START CAREER', { kind: 'primary', group: 'acts', fire: () => api.startCareer(cl.id), help: `MANAGE ${asciiName(cl.name)}`,
      tip: ['START CAREER', { s: `${asciiName(cl.name)} - ${seasonOf(w)}`, ink: C.BR }] });
    button(ui, 'cp:back', x1 - 66, y1 - 18, 'BACK', { w: 58, group: 'acts', fire: () => { api.clearFigures(); api.go('mgrleague', { replace: true }); api.m.sel = ms.league; }, help: 'BACK TO THE LEAGUES' });
  }

  function draw(ui, uctx) {
    ms.v2rt = ui;
    const l = api.pickLeague();
    // the legacy screen put 3D figures behind the panels: none here (UI figures)
    if (figsOff !== l) { figsOff = l; api.clearFigures(); }
    const rect = bareFrame(ui, uctx, 'NEW CAREER', { right: `2 - CHOOSE YOUR CLUB - ${COUNTRY[l.country] || l.country} DIV ${l.tier}`, rightInk: C.CY, ic: ICON.club });
    const compact = uctx.mode === 'compact';
    const rows = clubRows();
    ms.club = Math.max(0, Math.min(rows.length - 1, ms.club | 0));
    const X0 = rect.x0 + 6, X1 = rect.x1 - 6, Y0 = rect.y0 + 5, Y1 = rect.y1 - 4;
    const tw0 = compact ? Math.min(220, ((X1 - X0) * 0.48) | 0) : Math.min(300, ((X1 - X0) * 0.52) | 0);
    const tx1 = X0 + tw0;
    table(ui, 'cp:list', [X0, Y0, tx1, Y1], {
      columns: [
        { key: 'code', label: '', w: 24, ink: (r) => (r.i === ms.club ? C.Y : C.GR) },
        { key: 'name', label: 'CLUB', w: tw0 - 24 - 36 - (compact ? 0 : 40) - 16, ink: (r) => (r.i === ms.club ? C.Y : C.W) },
        { key: 'ovr', label: 'OVR', w: 36, align: 'r', ink: (r) => (r.ovr >= 70 ? C.Y : C.W) },
        ...(compact ? [] : [{ key: 'rep', label: 'REP', w: 40, align: 'r', ink: C.GR, fmt: (r) => `${r.rep}/10` }]),
      ],
      rows, selected: ms.club, rowKey: (r) => r.cl.id, rowH: rows.length * 12 <= Y1 - Y0 - 16 ? 12 : 9,
      onSelect: (r) => { ms.club = r.i; }, onFire: (r) => api.startCareer(r.cl.id),
      rowHelp: (r) => `${r.name} - OVR ${r.ovr} - CLICK AGAIN / ENTER: START THE CAREER`,
      rowTip: (r) => (r.syn ? [r.name, { s: 'INVENTED CLUB AND SQUAD', ink: C.BR }] : null),
    });
    if (!/^cp:/.test(ui.focusId || '')) ui.focus(`cp:list:r:${rows[ms.club]?.cl.id}`);
    if (rows[ms.club]) detail(ui, tx1 + 6, Y0, X1, Y1, rows[ms.club], compact);
    void tw;
  }
  return {
    id: 'clubPick', draw,
    event(ev) {
      if (ev.type === 'back') { api.clearFigures(); api.go('mgrleague', { replace: true }); api.m.sel = ms.league; return true; }
      return true;
    },
  };
}
