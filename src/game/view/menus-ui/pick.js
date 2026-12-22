// menus-ui/pick.js — U21 G1: the v2 PLAYER MODE pick (CHOOSE YOUR PLAYER): the XI of your team as
// a table (POS, NO, NAME, OVR and the five skills; click a row = choose, again or FIRE = play),
// the chosen footballer on a big card with what the buttons do for that role, PLAY (offline) or
// READY / CHANGE (online: menus.js pickLock / pickUnlock; the co-op friend's pick is greyed).

import { r100 } from '../../r100.js';   // U65: ratings shown 1-100
import { C, chrome, menuHints, centreX, hexRGB, T, TR, TC, fit, fillRect, wrap } from './common.js';
import { pane, card, attrBar } from '../../ui/kit.js';
import { button, table } from '../../ui/widgets.js';
import { nearestUI } from '../../ui/palette.js';
import { hudName } from '../../hud.js';

export function createPick(m, api, fm) {
  const pick = api.pick;
  const mod = { id: 'pickplayer', draw, event: () => false, ui: null };
  mod.sig = () => `${pick.locked},${pick.remote?.player},${pick.remote?.locked},${m.t - pick.noteT < 150},${m.sel}`;
  const rowId = (k) => `pk:list:r:${k}`;

  function draw(ui, uctx) {
    mod.ui = ui;
    const L = ui.layer, compact = uctx.mode === 'compact';
    const online = pick.online;
    const rect = chrome(ui, uctx, {
      crumbs: ['PLAYER MODE', 'CHOOSE YOUR PLAYER'], back: () => m.handle({ type: 'back' }),
      hints: menuHints({ key: [['▲▼', 'PLAYER']], pad: [['▲▼', 'PLAYER', 'pad']] }),
      right: online ? { s: online.coop ? 'ONLINE CO-OP' : 'ONLINE', ink: C.CY } : null,
    });
    const its = api.pickItems();
    if (m.sel >= its.length) m.sel = Math.max(0, its.length - 1);
    fm.sync(ui, 'pickplayer', 'pk:', rowId(m.sel));
    const [x0, x1] = centreX(rect, compact ? 620 : 610, compact ? 2 : 8);
    const top = rect.y0 + (compact ? 3 : 8), bot = rect.y1 - (compact ? 3 : 8);
    const cardW = compact ? 170 : 230;
    const tx1 = x1 - cardW - 8;
    const team = pick.team;
    const me = online ? (online.role === 'host' ? 0 : 1) : 0;
    const taken = api.pickTaken();
    // ---- title line
    const note = m.t - pick.noteT < 150 && pick.note;
    let sub = `${(team?.name || team?.code || '').toUpperCase()} - YOU PLAY ONE FOOTBALLER`;
    if (online) {
      const who = online.coop ? 'FRIEND' : 'OPPONENT';
      sub = note ? pick.note : pick.locked >= 0 ? (pick.remote?.locked ? 'STARTING...' : `READY - WAITING FOR YOUR ${who}`) : pick.remote?.locked ? `YOUR ${who} IS READY` : `YOUR ${who} IS CHOOSING`;
    }
    T(L, fit(sub, tx1 - x0), x0 + 2, top, note ? C.R : online ? (api.U()[me] ?? C.Y) : C.GR);
    // ---- the XI
    const skill = (p, k) => r100(p[k] ?? 5);
    const cols = [
      { key: 'pos', label: 'POS', w: 26, fmt: (r) => r.p.pos, ink: C.GR },
      { key: 'num', label: 'NO', w: 20, align: 'r', fmt: (r) => String(r.p.num) },
      { key: 'name', label: ' NAME', w: compact ? 92 : 120, fmt: (r) => ' ' + hudName(r.p) + (r.k === pick.locked ? ' (YOU)' : r.k === taken ? ' (MATE)' : '') },
      { key: 'ovr', label: 'OVR', w: 26, align: 'r', fmt: (r) => String(pick.ovr[r.k] ?? 0), ink: (r) => ((pick.ovr[r.k] ?? 0) >= 75 ? C.Y : C.W) },
      ...[['speed', 'SPD'], ['shooting', 'SHO'], ['passing', 'PAS'], ['tackling', 'TAC'], ['dribbling', 'DRI'], ['keeping', 'KEE']]
        .slice(0, compact ? 3 : 6).map(([k, lab]) => ({ key: k, label: lab, w: 24, align: 'r', fmt: (r) => skill(r.p, k), ink: (r) => ((r.p[k] ?? 5) >= 8 ? C.Y : C.GR) })),
    ];
    const rows = pick.xi.map((p, k) => ({ p, k }));
    table(ui, 'pk:list', [x0, top + 11, tx1, bot], {
      columns: cols, rows, selected: m.sel, rowKey: (r) => r.k, rowH: compact ? 12 : 14,
      onSelect: (r) => { m.sel = r.k; }, onFire: (r) => { if (r.k !== taken && m.screen === 'pickplayer') { m.sel = r.k; api.startSolo(r.k); } },
      rowOff: (r) => r.k === taken, rowHelp: (r) => `${hudName(r.p)} - ${r.p.pos} - FIRE OR CLICK AGAIN: ${online ? 'READY' : 'PLAY'}`,
      empty: 'NO PLAYERS', zebra: true,
    });
    // ---- the chosen footballer
    const p = pick.xi[m.sel];
    const cx0 = tx1 + 8;
    pane(L, cx0, top, x1, bot, { title: 'YOUR FOOTBALLER', right: p ? p.pos : '' });
    if (!p) return;
    const kit = team?.kits?.[api.ts.kit[me]] || team?.kits?.home;
    const ink = (h, d) => (h ? nearestUI(hexRGB(h)) : d);
    const cw = 70;
    card(L, cx0 + 8, top + 16, {
      pos: p.pos === 'GK' ? 'GK' : p.pos, ovr: String(pick.ovr[m.sel] ?? ''), name: hudName(p), club: `NO ${p.num}`,
      shirt: ink(kit?.shirt, C.W), shorts: ink(kit?.shorts, C.W), socks: ink(kit?.socks, C.W), price: online && pick.locked === m.sel ? 'YOU' : null,
    }, { size: 'big', state: pick.locked === m.sel ? 'selected' : 'normal' });
    // the skills as bars beside the card
    const lx = cx0 + 8 + cw + 8;
    let y = top + 18;
    const SK = p.pos === 'GK' ? [['keeping', 'KEEPING'], ['speed', 'SPEED'], ['passing', 'PASSING']] : [['speed', 'SPEED'], ['shooting', 'SHOOTING'], ['passing', 'PASSING'], ['tackling', 'TACKLING'], ['dribbling', 'DRIBBLING']];
    for (const [k, lab] of SK) {
      T(L, fit(lab, x1 - lx - 8), lx, y, C.GR); y += 9;
      attrBar(L, lx, y, Math.max(0, Math.min(10, p[k] ?? 5))); y += compact ? 9 : 11;
    }
    y = Math.max(y, top + 16 + 104) + 8;
    const lines = p.pos === 'GK'
      ? [['A', 'LOW DIVE'], ['B', 'MID DIVE'], ['Y', 'CALL FOR A BACK PASS']]
      : [['', 'NO SWITCHING: YOU STAY HIM'], ['B', 'CALL FOR THE BALL'], ['Y', 'CALL INTO SPACE']];
    for (const [k, t] of lines) {
      if (y > bot - 34) break;
      if (k) { T(L, k, cx0 + 10, y, C.Y); T(L, fit(t, x1 - cx0 - 40), cx0 + 26, y, C.W); } else T(L, fit(t, x1 - cx0 - 20), cx0 + 10, y, C.CY);
      y += 10;
    }
    for (const w of wrap(`HOLD ${api.lookKey()} OR PAD L3: LOOK AT THE BALL`, x1 - cx0 - 20)) { if (y < bot - 30) { T(L, w, cx0 + 10, y, C.GR); y += 10; } }
    const by = bot - 18;
    if (online && pick.locked >= 0) {
      button(ui, 'pk:change', cx0 + 8, by, 'CHANGE', { group: 'acts', fire: () => m.handle({ type: 'back' }), tip: ['UNLOCK YOUR PICK'] });
      TR(L, 'READY', x1 - 8, by + 3, api.U()[me] ?? C.Y);
    } else {
      button(ui, 'pk:play', x1 - 8 - 96, by, online ? 'READY' : 'PLAY  ▶', {
        w: 96, kind: 'primary', group: 'acts', disabled: m.sel === taken,
        fire: () => { if (m.screen === 'pickplayer' && m.sel !== taken) api.startSolo(m.sel); }, help: online ? 'LOCK THIS FOOTBALLER' : `KICK OFF AS ${hudName(p)}`,
      });
    }
    void TC; void fillRect;
  }
  return mod;
}
