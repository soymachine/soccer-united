// cup-ui/common.js — U21 G2: what the v2 INTERNATIONAL CUP and TEAM EDITOR screens share:
// the cup frame (frame.js drawFrame with a cup model: nation badge + name, stage, group position;
// rail / compact tabs = the cup's sections), a plain frame for the screens before a cup exists and
// for the editor (top bar + bottom help / hints, no rail), nation inks from kit colours, and a few
// drawing helpers. Screens are views over cup-screens.js / team-editor.js state (cs.v2 / ed.v2).

import { UI, nearestUI } from '../../ui/palette.js';
import { ICON } from '../../ui/icons.js';
import { drawFrame, HINTS } from '../../ui/frame.js';
import { T, TR, TC, tw, fit, fillRect, strokeRect, icon, miniBadge, hints as drawHints, hintsW, NS } from '../../ui/kit.js';
import { hexToRgb } from '../../../engine/math/oklab.js';
import { cupStage, cupStatus, groupOf, groupTable, cupPlayers, GROUP_LETTERS, ROUND_TITLES } from '../../cup.js';

export const C = UI;

/** Ordinal for group positions. */
export const ord = (n) => `${n}${n === 1 ? 'ST' : n === 2 ? 'ND' : n === 3 ? 'RD' : 'TH'}`;

/** [shirt, shorts|trim] UI inks of a kit ({ shirt, shirt2, shorts, socks } hex). */
export function kitInks(kit) {
  if (!kit) return [C.W, C.W];
  const a = nearestUI(hexToRgb(kit.shirt || '#F0F0F0'));
  let b = nearestUI(hexToRgb(kit.shorts || '#F0F0F0'));
  if (b === a) b = nearestUI(hexToRgb(kit.shirt2 || kit.socks || kit.shorts || '#F0F0F0'));
  if (b === a) b = a === C.W ? C.K : C.W;
  return [a, b];
}
/** Figure inks of a kit (kit.figure). */
export function kitFigure(kit) {
  if (!kit) return { shirt: C.W, shorts: C.W, socks: C.W };
  const h = (x, d) => nearestUI(hexToRgb(x || d));
  return { shirt: h(kit.shirt, '#F0F0F0'), shorts: h(kit.shorts, '#000000'), socks: h(kit.socks, '#F0F0F0') };
}

/** Nation inks from the team list (memo by code). */
export function nationInks(teams, code) {
  const t = teams.find((x) => x.code === code);
  return kitInks(t?.kits?.home);
}

/** Badge inks of a nation: [band, body] = [second colour, shirt] (the shield's body is the shirt). */
export function badgeInks(teams, code) {
  const [a, b] = nationInks(teams, code);
  return [b, a];
}

/** A small kit chip: 7×7 square in the two kit colours (flag stand-in; no federation marks). */
export function kitChip(L, x, y, a, b) {
  fillRect(L, x - 1, y - 1, x + 7, y + 7, C.K);
  fillRect(L, x, y, x + 6, y + 3, a);
  fillRect(L, x, y + 4, x + 6, y + 6, b);
}

/** Cup sections: the full rail (ids = cup screens, plus actions). */
export function cupNav(cs) {
  const g = cs.v2.guest();
  const status = cs.cup ? cupStatus(cs.cup) : null;
  return [
    { id: 'cuphub', icon: ICON.home, label: 'CUP HUB', help: 'NEXT MATCH, YOUR GROUP AND YOUR CUP' },
    ...(g || status !== 'playing' ? [] : [{ id: 'cupsquad', icon: ICON.shirt, label: 'SQUAD', help: 'FORM, FITNESS AND INJURIES' }]),
    { id: 'cupgroups', icon: ICON.list, label: 'GROUPS', help: 'THE 8 GROUP TABLES AND THEIR MATCHES' },
    { id: 'cupbracket', icon: ICON.chart, label: 'BRACKET', help: 'THE KNOCKOUT STAGE' },
    { id: 'cupresults', icon: ICON.ball, label: 'RESULTS', help: 'RESULTS ROUND BY ROUND' },
    { id: 'cupscorers', icon: ICON.star, label: 'SCORERS', help: 'THE TOP SCORERS OF THE CUP' },
    g ? { id: 'leave', icon: ICON.back, label: 'LEAVE CUP', help: 'LEAVE THE ONLINE CUP (THE HOST KEEPS IT)' }
      : status === 'playing' ? { id: 'save', icon: ICON.disk, label: 'SAVE + QUIT', help: 'SAVE THE CUP AND GO TO THE MAIN MENU' }
        : { id: 'newcup', icon: ICON.disk, label: 'NEW CUP', help: 'START A NEW CUP' },
    ...(g ? [] : [{ id: 'menu', icon: ICON.back, label: 'MAIN MENU', help: 'BACK TO THE MAIN MENU (THE CUP IS SAVED)' }]),
  ];
}
/** Compact tabs (w/5 each). */
export function cupTabs(cs) {
  const g = cs.v2.guest();
  const playing = cs.cup && cupStatus(cs.cup) === 'playing';
  return [
    { id: 'cuphub', icon: ICON.home, label: 'HUB', ids: ['cuphub'], help: 'NEXT MATCH AND YOUR GROUP' },
    g || !playing ? { id: 'cupscorers', icon: ICON.star, label: 'GOALS', ids: ['cupscorers'], help: 'TOP SCORERS' }
      : { id: 'cupsquad', icon: ICON.shirt, label: 'SQUAD', ids: ['cupsquad'], help: 'FORM, FITNESS AND INJURIES' },
    { id: 'cupgroups', icon: ICON.list, label: 'GROUPS', ids: ['cupgroups'], help: 'GROUP TABLES' },
    { id: 'cupbracket', icon: ICON.chart, label: 'CUP', ids: ['cupbracket'], help: 'THE KNOCKOUT BRACKET' },
    { id: 'more', icon: ICON.ball, label: 'MORE', ids: ['cupresults', 'cupscorers', 'save', 'menu', 'leave'], help: 'RESULTS, SCORERS, SAVE' },
  ];
}

/** The cup frame model (top bar). */
export function cupModel(cs) {
  const cup = cs.cup, teams = cs.v2.teams();
  if (!cup) return { club: 'INTERNATIONAL CUP', colours: [C.Y, C.W], window: { open: false, text: 'NO CUP' } };
  const status = cupStatus(cup), st = cupStage(cup);
  const g = groupOf(cup, cup.user);
  let pos = null, pts = null;
  if (st && !st.ko && g >= 0) {
    const t = groupTable(cup, g), i = t.findIndex((r) => r.code === cup.user);
    pos = `${ord(i + 1)} IN GROUP ${GROUP_LETTERS[g]}`; pts = `${t[i].pts} PTS`;
  }
  const stage = status === 'champion' ? 'CHAMPIONS' : status === 'eliminated' ? (cup.finished ? 'CUP OVER' : 'ELIMINATED') : st ? (st.ko ? st.title : `GROUP STAGE MD ${st.matchday}/3`) : 'CUP OVER';
  const net = cs.net;
  const pill = net ? { open: !!(net.role === 'guest' || net.connected), text: net.role === 'guest' ? 'ONLINE: GUEST' : net.connected ? 'ONLINE CO-OP' : 'WAITING FRIEND' }
    : { open: status === 'playing', text: cupPlayers(cup) === 2 ? '2 PLAYERS CO-OP' : status === 'playing' ? '1 PLAYER' : stage };
  return {
    club: cs.v2.tname(cup.user), colours: badgeInks(teams, cup.user), season: 'INTERNATIONAL CUP', md: stage, pos, pts,
    window: { ...pill, tip: [pill.text, { s: net ? 'THE HOST PLAYS AND SIMULATES; BOTH PLAY THE MATCHES' : 'PLAYERS: CHANGE IT ON THE HUB', ink: C.BR }] },
    badgeTip: [cs.v2.tname(cup.user), { s: status === 'playing' ? (st?.title || '') : stage, ink: C.BR }],
  };
}

/** Rail / tab action of the cup frame. */
export function cupNavGo(ui, cs, id, x = 0, y = 0) {
  const v = cs.v2;
  switch (id) {
    case 'cuphub': v.hub(); return;
    case 'cupsquad': v.to('cupsquad'); return;
    case 'cupgroups': cs.page = Math.max(0, Math.floor(groupOf(cs.cup, cs.cup.user) / 4)); v.to('cupgroups'); return;
    case 'cupbracket': v.to('cupbracket'); return;
    case 'cupresults':
      if (!cs.cup || (cs.cup.cur === 0 && !cs.cup.finished)) { ui.toast({ kind: 'info', lines: ['NO RESULTS YET', { s: 'PLAY OR SIMULATE THE FIRST MATCHDAY', ink: C.GR }] }); return; }
      v.showResults('cuphub'); return;
    case 'cupscorers': v.to('cupscorers'); return;
    case 'more': ui.popup([
      { label: 'RESULTS', run: () => cupNavGo(ui, cs, 'cupresults') },
      { label: 'TOP SCORERS', run: () => v.to('cupscorers') },
      '-',
      ...(v.guest() ? [{ label: 'LEAVE CUP', run: () => cupNavGo(ui, cs, 'leave') }]
        : cupStatus(cs.cup) === 'playing' ? [{ label: 'SAVE AND QUIT', run: () => cupNavGo(ui, cs, 'save') }]
          : [{ label: 'NEW CUP', run: () => cupNavGo(ui, cs, 'newcup') }, { label: 'MAIN MENU', run: () => cupNavGo(ui, cs, 'menu') }]),
    ], x, y - 60); return;
    case 'save':
      ui.modal({ title: 'SAVE AND QUIT', lines: ['THE CUP IS SAVED ON THIS DEVICE.', { s: 'CONTINUE IT LATER: PLAY > INTERNATIONAL CUP', ink: C.GR }],
        buttons: [{ label: 'SAVE AND QUIT', kind: 'primary', run: () => { v.save(); v.leaveOnline(); v.mainMenu(); } }, { label: 'CANCEL', cancel: true }], def: 0 });
      return;
    case 'menu': v.save(); v.leaveOnline(); v.mainMenu(); return;
    case 'newcup': newCupModal(ui, cs); return;
    case 'leave':
      ui.modal({ title: 'LEAVE THE CUP', lines: ['THE HOST KEEPS THE CUP.', { s: 'YOUR OWN SAVED CUP IS NOT TOUCHED.', ink: C.GR }],
        buttons: [{ label: 'LEAVE', kind: 'danger', run: () => { v.leaveOnline(); v.to('play'); } }, { label: 'STAY', cancel: true }], def: 1 });
      return;
    default: break;
  }
}

/** NEW CUP while a cup is saved: confirm (the draw replaces the saved cup). */
export function newCupModal(ui, cs) {
  const s = cs.cup || cs.saved;
  if (!s) { cs.v2.openMode(); return; }
  const name = cs.v2.tname(s.user) || s.user;
  ui.modal({
    title: 'NEW CUP', danger: true,
    lines: ['THE DRAW OF A NEW CUP REPLACES', `YOUR SAVED CUP (${fit(name, 120)}).`],
    buttons: [{ label: 'NEW CUP', kind: 'danger', run: () => cs.v2.openMode() }, { label: 'CANCEL', cancel: true }], def: 1,
  });
}

/** Draw the cup frame; returns the content rect. */
export function cupFrame(ui, uctx, cs, active) {
  const compact = (uctx?.mode || ui.mode) === 'compact';
  return drawFrame(ui, cupModel(cs), {
    active, mode: compact ? 'compact' : 'full', nav: cupNav(cs), tabs: cupTabs(cs),
    onNav: (it) => { const r = ui.rect('nav:' + it.id); cupNavGo(ui, cs, it.id, r ? r.x0 : 0, r ? r.y0 : 0); },
  });
}

// ---------------------------------------------------------------- plain frame
function hintItems(ui, hints) {
  const d = ui.device || 'mouse';
  if (typeof hints === 'function') return hints(d) || [];
  if (hints && hints[d]) return hints[d];
  return HINTS[d] || HINTS.mouse;
}
/**
 * A frame without rail / tabs (screens before a cup exists, the TEAM EDITOR): top bar with an
 * icon, a title and a right-hand note (+ optional badge), bottom bar with the help line and the
 * hints of the device in use. Returns the content rect (also ui.content).
 */
export function plainFrame(ui, uctx, { title, sub = null, right = null, rightInk = C.GR, ic = ICON.ball, colours = null, hints = null, pill = null } = {}) {
  const L = ui.layer, W = L.w, H = L.h;
  const compact = (uctx?.mode || ui.mode) === 'compact';
  const tb = compact ? 12 : 14;
  fillRect(L, 0, 0, W - 1, tb, C.LO);
  if (!compact) fillRect(L, 0, 15, W - 1, 15, C.HI);
  fillRect(L, 0, tb + (compact ? 1 : 2), W - 1, tb + (compact ? 1 : 2), C.K);
  let x = 4;
  if (colours) { miniBadge(L, compact ? 2 : 4, compact ? 1 : 2, colours[0], colours[1]); x = compact ? 16 : 19; }
  else { icon(L, ic, x, compact ? 3 : 4, C.Y); x += 11; }
  const ty = compact ? 3 : 4;
  T(L, title, x, ty, C.W);
  let xr = W - 4;
  if (pill) {
    const pw = tw(pill.text) + 8;
    fillRect(L, xr - pw + 1, ty - 1, xr, ty + 8, pill.on ? C.Y : C.HI);
    T(L, pill.text, xr - pw + 5, ty, pill.on ? C.K : C.GR, NS);
    xr -= pw + 8;
  }
  if (right) xr = TR(L, fit(right, xr - x - tw(title) - 20), xr, ty, rightInk) - 8;
  if (sub) T(L, fit(sub, xr - (x + tw(title) + 12)), x + tw(title) + 12, ty, C.GR);
  const hi = compact && ui.device === 'touch' ? [] : hintItems(ui, hints);
  const hw = hintsW(hi);
  let y1;
  if (compact) {
    const hy = H - 12;
    fillRect(L, 0, hy, W - 1, hy, C.HI); fillRect(L, 0, hy + 1, W - 1, H - 1, C.LO);
    if (hi.length) drawHints(L, hi, 0, hy + 1, { xr: W - 4 });
    const help = ui.help;
    if (help) T(L, fit(help, W - 8 - hw - 8), 4, hy + 2, C.W);
    y1 = hy - 1;
  } else {
    fillRect(L, 0, H - 14, W - 1, H - 14, C.HI); fillRect(L, 0, H - 13, W - 1, H - 1, C.LO);
    if (hi.length) drawHints(L, hi, 0, H - 11, { xr: W - 4 });
    const help = ui.help;
    if (help) { icon(L, ICON.ok, 4, H - 10, C.CY); T(L, fit(help, W - 4 - hw - 30), 14, H - 9, C.W); }
    y1 = H - 15;
  }
  const rect = { x0: 0, y0: tb + (compact ? 2 : 3), x1: W - 1, y1 };
  ui.content = rect;
  return rect;
}

// ---------------------------------------------------------------- helpers
/** Section caption (cyan) with a thin rule to x1. */
export function section(L, s, x, y, x1, ink = C.CY) {
  T(L, s, x, y, ink);
  const a = x + tw(s) + 4;
  if (a < x1) fillRect(L, a, y + 4, x1, y + 4, C.HI);
}
/** One-line inline message (status) with a coloured edge. */
export function answerLine(L, x0, y, x1, s, ink) {
  if (!s) return;
  fillRect(L, x0, y - 2, x1, y + 8, C.LO);
  fillRect(L, x0, y - 2, x0 + 1, y + 8, ink);
  T(L, fit(s, x1 - x0 - 8), x0 + 5, y, ink === C.GR ? C.W : ink);
}
/** "BRA 2-1 ARG" / "P4-3" / "AET" of a fixture. */
export function scoreText(f) {
  const r = f.res;
  if (!r) return 'V';
  return `${r.score[0]}-${r.score[1]}`;
}
export function noteText(f) {
  const r = f.res;
  if (!r) return '';
  if (r.pens) return `P${r.pens[0]}-${r.pens[1]}`;
  if (r.et) return 'AET';
  return '';
}
/** Rating 1..10 → stars 1..5 text. */
export const tierStars = (tier) => Math.max(1, 6 - (tier || 3));
/** Cup round titles (short). */
export const roundTitle = (k) => ROUND_TITLES[k] || k;

export { T, TR, TC, tw, fit, fillRect, strokeRect, icon, NS, ICON };
