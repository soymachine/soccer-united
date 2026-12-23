// menus-ui/play.js — U21 G1: the v2 mode select (PLAY). Same entries and actions as the legacy
// list (menus.js items('play'): the fire functions are reused), grouped in sections, with a
// description pane for the chosen / hovered mode and a START button. Full: one list + the pane;
// compact: two columns of rows, the description on the help line.
//
// Keyboard / pad keep the legacy model: menus.sel is the chosen row (▲▼ move it, skipping the
// disabled ones; FIRE runs it), so tests and code that set menus.sel and send FIRE still work.

import {
  C, chrome, menuHints, listRow, caption, centreX, wrap, T, TR, TC, fit, fillRect, icon, ICON, ROW,
} from './common.js';
import { pane, button as kButtonRaw, miniPitch } from '../../ui/kit.js';
import { button } from '../../ui/widgets.js';

/** Section of each legacy item (in the legacy order) + icon + description. */
const INFO = {
  'VS CPU': { sec: 'PLAY A MATCH', icon: ICON.ball, who: '1 PLAYER', text: 'A FRIENDLY AGAINST THE COMPUTER. PICK TWO TEAMS AND THEIR KITS, THEN YOUR LINE-UP AND TACTIC.' },
  'PLAYER MODE': { sec: 'PLAY A MATCH', icon: ICON.shirt, who: '1 PLAYER', text: 'YOU ARE ONE FOOTBALLER OF YOUR TEAM FOR THE WHOLE MATCH: CALL FOR THE BALL, KEEP YOUR SPOT IN THE SHAPE, SCORE.' },
  PRACTICE: { sec: 'PLAY A MATCH', icon: ICON.star, who: '1 PLAYER', text: 'TEN FREE KICKS, PENALTIES, CROSSES OR SHOTS TO SAVE FOR A SCORE AND A MEDAL. AND ONE DEFENDER TO DRIBBLE PAST, AS OFTEN AS YOU LIKE.' },
  'FREE KICKS': { sec: 'FOR A SCORE', icon: ICON.ball, who: '10 ATTEMPTS', text: 'TEN FREE KICKS OVER THE WALL. HOLD SHOOT FOR THE HEIGHT, AIM WITH THE STICK. THE NEARER TO A CORNER OF THE GOAL, THE MORE POINTS; GOALS IN A ROW ADD UP.' },
  PENALTIES: { sec: 'FOR A SCORE', icon: ICON.ball, who: '10 ATTEMPTS', text: 'TEN PENALTIES. A CORNER IS WORTH MORE THAN THE MIDDLE, AND A RUN OF GOALS ADDS UP.' },
  'FINISH THE CROSS': { sec: 'FOR A SCORE', icon: ICON.shirt, who: '10 ATTEMPTS', text: 'THE WINGER CROSSES, ONE DEFENDER MARKS YOU: GET THERE FIRST AND PRESS SHOOT FOR THE HEADER OR THE VOLLEY.' },
  GOALKEEPER: { sec: 'FOR A SCORE', icon: ICON.shirt, who: '10 ATTEMPTS', text: 'YOU ARE THE KEEPER. MOVE ALONG THE LINE, THEN THE STICK AND PASS FOR A LOW DIVE, LOB FOR A HIGH ONE. EVERY SHOT IS FASTER.' },
  DRIBBLE: { sec: 'FREE PRACTICE', icon: ICON.ball, who: '1 PLAYER', text: 'YOU AND THE BALL AGAINST ONE DEFENDER, AGAIN AND AGAIN. PAD: FLICK THE RIGHT STICK - AHEAD, SIDE, BACK, HALF CIRCLE, SIDE-SIDE.' },
  'INTERNATIONAL CUP': { sec: 'COMPETITIONS', icon: ICON.star, who: '1-2 PLAYERS OR ONLINE CO-OP', text: 'NATIONS IN GROUPS AND KNOCKOUT ROUNDS. TAKE YOURS TO THE TROPHY - ALONE, WITH A FRIEND, OR ONLINE.' },
  'PLAYER CAREER': { sec: 'COMPETITIONS', icon: ICON.shirt, who: '1 PLAYER', text: 'YOU ARE 17. WIN YOUR PLACE, TRAIN EVERY WEEK, MOVE TO BIGGER CLUBS AND PLAY FOR YOUR COUNTRY, UNTIL YOU HANG UP YOUR BOOTS.' },   // U81
  MANAGER: { sec: 'COMPETITIONS', icon: ICON.chart, who: '1 PLAYER', text: 'RUN A CLUB FROM 1990-91 IN FIVE LEAGUES: TRANSFERS, CONTRACTS, MONEY AND THE BOARD. PLAY OR SIMULATE EVERY MATCH.' },
  'LOCAL 2 PLAYERS': { sec: 'WITH FRIENDS', icon: ICON.swap, who: '2 PLAYERS, ONE SCREEN', text: 'TWO PLAYERS ON ONE SCREEN, ONE TEAM EACH: TWO PADS, OR KEYBOARD AND PAD, OR BOTH ON THE KEYBOARD.' },
  'ONLINE: CREATE ROOM': { sec: 'WITH FRIENDS', icon: ICON.mail, label: 'CREATE ONLINE ROOM', who: '2 PLAYERS, ONLINE', text: 'PLAY A FRIEND OVER THE INTERNET. YOU GET A 5-SYMBOL CODE AND A LINK TO SHARE.' },
  'ONLINE: CO-OP ROOM': { sec: 'WITH FRIENDS', icon: ICON.club, label: 'ONLINE CO-OP ROOM', who: '2 PLAYERS, ONLINE, SAME TEAM', text: 'YOU AND A FRIEND ON THE SAME TEAM AGAINST THE COMPUTER, OVER THE INTERNET.' },
  'ONLINE: JOIN ROOM': { sec: 'WITH FRIENDS', icon: ICON.search, label: 'JOIN ONLINE ROOM', who: '2 PLAYERS, ONLINE', text: 'TYPE OR PASTE THE CODE YOUR FRIEND SENT YOU (OR OPEN THE LINK).' },
  OPTIONS: { sec: 'MORE', icon: ICON.list, who: '', text: 'MATCH LENGTH, DIFFICULTY, PITCH AND WEATHER, SOUND, CONTROLS, BALL PHYSICS AND THE SIZE OF THESE MENUS.' },
  ACHIEVEMENTS: { sec: 'MORE', icon: ICON.star, who: '', text: 'WHAT YOU HAVE WON SO FAR, ON THE PITCH AND AS A MANAGER, AND WHAT IS LEFT TO DO.' },
  'TEAM EDITOR': { sec: 'MORE', icon: ICON.board, who: '', text: 'CREATE TEAMS, OR IMPORT REAL SQUADS FROM WIKIPEDIA OR A CSV FILE.' },
  DEBUG: { sec: 'MORE', icon: ICON.warn, who: '', text: 'LIVE TUNING AND THE POSE INSPECTOR (?DEBUG).' },
  BACK: { sec: 'MORE', icon: ICON.back, label: 'BACK TO TITLE', who: '', text: 'BACK TO THE TITLE SCREEN.' },
};
const infoOf = (it) => (it.info ? BACK : INFO[it.label]) || { sec: 'MORE', icon: null, who: '', text: '' };
const labelOf = (it) => infoOf(it).label || it.label;
const BACK = { sec: 'MORE', icon: ICON.back, who: '', text: 'BACK TO THE LIST OF MODES.' };
const KBD = (d) => d === 'key' || d === 'pad';

export function createPlay(m, api, screen = 'play') {     // U78: also the PRACTICE list
  let lastSel = -1;
  const pos = [];                 // per item: [x0, y0, x1, y1, column] of the last draw
  const id = (k) => `pl:i:${k}`;

  function choose(ui, k) {
    const its = m.items(), it = its[k];
    if (!it || it.disabled || m.screen !== screen) return;
    m.sel = k; lastSel = k;
    return it.fire?.();
  }
  /** ◀▶ in the two-column compact list: the nearest row of the other column. */
  function sideways(ui, dir) {
    const cur = pos[m.sel]; if (!cur) return false;
    const its = m.items();
    let best = -1, bd = Infinity;
    for (let k = 0; k < pos.length; k++) {
      const p = pos[k]; if (!p || its[k]?.disabled || p[4] === cur[4] || Math.sign(p[0] - cur[0]) !== dir) continue;
      const d = Math.abs(p[1] - cur[1]);
      if (d < bd) { bd = d; best = k; }
    }
    if (best < 0) return false;
    m.sel = best; ui.focus(id(best));
    return true;
  }
  function draw(ui, uctx) {
    const L = ui.layer, compact = uctx.mode === 'compact';
    const rect = chrome(ui, uctx, { crumbs: screen === 'play' ? ['PLAY'] : ['PLAY', 'PRACTICE'], back: () => m.handle({ type: 'back' }), hints: menuHints({ key: [['▲▼', 'CHOOSE']], pad: [['▲▼', 'CHOOSE', 'pad']] }) });
    const its = m.items();
    if (m.sel >= its.length) m.sel = 0;
    // keyboard focus ⇄ menus.sel (sel changed elsewhere → focus follows; focus moved → sel follows)
    const fk = ui.focusId && ui.focusId.startsWith('pl:i:') ? Number(ui.focusId.slice(5)) : -1;
    if (m.sel !== lastSel || !(ui.focusId && ui.focusId.startsWith('pl:'))) ui.focus(id(m.sel));
    else if (fk !== m.sel && its[fk] && !its[fk].disabled) m.sel = fk;
    lastSel = m.sel;
    const key = (ev) => {
      if (ev.type === 'up' || ev.type === 'down') { api.moveSel(ev.type === 'down' ? 1 : -1); ui.focus(id(m.sel)); lastSel = m.sel; return true; }
      if (compact && (ev.type === 'left' || ev.type === 'right')) return sideways(ui, ev.type === 'right' ? 1 : -1);
      return false;
    };
    const fire = (r) => choose(ui, KBD(ui.device) ? m.sel : r.index);
    const rowH = compact ? ROW.compact : ROW.full;
    pos.length = its.length;
    // ---- list (full: one pane on the left; compact: two columns)
    let cols;
    if (compact) {
      const [x0, x1] = centreX(rect, 470, 4), mid = (x0 + x1) >> 1;
      const split = its.findIndex((it) => infoOf(it).sec === 'MORE');
      cols = [{ x0, x1: mid - 4, from: 0, to: split < 0 ? its.length : split }, { x0: mid + 4, x1, from: split < 0 ? its.length : split, to: its.length }];
    } else {
      const [x0, x1] = centreX(rect, 600, 10);
      cols = [{ x0, x1: x0 + 270, from: 0, to: its.length, pane: true }];
      drawInfo(ui, uctx, its, [x0 + 282, rect.y0 + 10, x1, rect.y1 - 10]);
    }
    cols.forEach((col, ci) => {
      let y = rect.y0 + (compact ? 5 : 10);
      if (col.pane) { pane(L, col.x0, y, col.x1, rect.y1 - 10, { title: screen === 'play' ? 'GAME MODES' : 'PRACTICE', right: 'CHOOSE ONE' }); y += 15; }
      else { pane(L, col.x0 - 2, y - 3, col.x1 + 2, rect.y1 - 4); y += 1; }   // compact: a plain panel (legible over the demo)
      let sec = null;
      for (let k = col.from; k < col.to; k++) {
        const it = its[k], inf = infoOf(it);
        if (inf.sec !== sec) { sec = inf.sec; y = caption(L, sec, col.x0 + 6, y + (k === col.from ? 0 : 2), col.x1 - 6); }
        const sub = !compact && it.disabled && it.hint ? it.hint : null;
        const h = rowH + (sub ? 8 : 0);
        listRow(ui, id(k), col.x0 + 3, y, col.x1 - 3, y + h - 2, {
          label: labelOf(it), icon: inf.icon, sel: k === m.sel, off: !!it.disabled, sub, fire, key, index: k, group: 'modes',
          tip: it.disabled ? [labelOf(it), { s: it.hint || 'NOT AVAILABLE HERE', ink: C.R }] : null,
          help: compact ? (it.disabled && it.hint ? it.hint : wrap(inf.text, 2000)[0]) : (inf.who || labelOf(it)),
        });
        if (!it.disabled && it.hint && compact) TR(L, fit(it.hint, 120), col.x1 - 6, y + ((h - 8) >> 1), C.GR);
        pos[k] = [col.x0, y, col.x1, y + h - 2, ci];
        y += h;
      }
      // compact: the chosen (or hovered) mode's description under the last column
      if (compact && ci === cols.length - 1) {
        const hk = ui.device === 'mouse' && ui.hoverId && ui.hoverId.startsWith('pl:i:') ? Number(ui.hoverId.slice(5)) : m.sel;
        const it = its[hk] || its[0], inf = infoOf(it);
        y = caption(L, labelOf(it), col.x0 + 6, y + 6, col.x1 - 6, C.Y);
        if (inf.who) { T(L, inf.who, col.x0 + 6, y, C.CY); y += 11; }
        for (const line of wrap(inf.text, col.x1 - col.x0 - 12)) { if (y > rect.y1 - 16) break; T(L, line, col.x0 + 6, y, C.W); y += 10; }
      }
    });
  }
  /** Full layout: the description pane (hovered row with the mouse, else the chosen one) + START. */
  function drawInfo(ui, uctx, its, [x0, y0, x1, y1]) {
    const L = ui.layer;
    const k = ui.device === 'mouse' && ui.hoverId && ui.hoverId.startsWith('pl:i:') ? Number(ui.hoverId.slice(5)) : m.sel;
    const it = its[k] || its[0], inf = infoOf(it);
    pane(L, x0, y0, x1, y1, { title: labelOf(it), right: inf.who || null, rightInk: C.CY });
    // picture: a mini pitch with the mode icon big on it
    const py0 = y0 + 16, py1 = py0 + 84;
    miniPitch(L, x0 + 10, py0, x1 - 10, py1, { portrait: false });
    if (inf.icon) {
      const cx = (x0 + x1) >> 1, cy = (py0 + py1) >> 1;
      fillRect(L, cx - 20, cy - 20, cx + 20, cy + 20, C.K);
      fillRect(L, cx - 19, cy - 19, cx + 19, cy + 19, C.P);
      icon(L, inf.icon, cx - 14, cy - 14, it.disabled ? C.GR : C.Y, 4);
    }
    let y = py1 + 10;
    for (const line of wrap(inf.text, x1 - x0 - 20)) { T(L, line, x0 + 10, y, C.W); y += 10; }
    if (it.hint) { y += 4; T(L, fit(it.hint, x1 - x0 - 20), x0 + 10, y, it.disabled ? C.R : C.GR); y += 10; }
    const lab = it.label === 'BACK' ? 'BACK' : it.disabled ? 'NOT AVAILABLE' : 'START  ▶';
    const bw = 110, bx = x1 - 10 - bw, by = y1 - 22;
    button(ui, 'pl:go', bx, by, lab, {
      w: bw, kind: it.disabled ? 'normal' : 'primary', disabled: !!it.disabled, group: 'go',
      fire: () => choose(ui, k), help: it.disabled ? it.hint : `START ${labelOf(it)}`, ring: 'box',
    });
    void kButtonRaw; void TC;
  }
  return { id: screen, draw, event: () => false };
}
