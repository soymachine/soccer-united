// cup-ui/entry.js — U21 G2: the v2 cup screens around the tournament: INTERNATIONAL CUP entry
// (saved cup card, CONTINUE / NEW CUP with a confirm modal / BACK), NEW CUP: PLAYERS (1 / 2 co-op /
// online co-op as option cards), the online guest's wait screen, THE DRAW (8 groups with kit chips)
// and the CHAMPIONS screen (trophy, confetti, final). Actions are the legacy items' own fires.

import { r100 } from '../../r100.js';   // U65: ratings shown 1-100
import { pane, badge } from '../../ui/kit.js';
import { button } from '../../ui/widgets.js';
import { cupStage, topScorers, GROUP_LETTERS } from '../../cup.js';
import { C, T, TC, tw, fit, fillRect, strokeRect, icon, ICON, plainFrame, cupFrame, nationInks, badgeInks, kitChip, newCupModal, scoreText, noteText } from './common.js';
import { trophy } from './views.js';

const PRE_HINTS = null;

/** Centred column of option cards: [{ id, title, lines, ic, disabled, fire, help }]. */
function optionCards(ui, opts, x0, y0, x1, { h = 34, gap = 6, group = 'opts' } = {}) {
  const L = ui.layer;
  let y = y0;
  for (const o of opts) {
    const off = !!o.disabled;
    const st = ui.region(o.id, x0, y, x1, y + h - 1, { group, ring: 'box', fire: off ? null : o.fire, focus: off ? false : undefined, help: o.help || null, tip: o.tip || null, autofocus: !!o.autofocus });
    fillRect(L, x0, y, x1, y + h - 1, st.hover && !off ? C.HI : C.P);
    strokeRect(L, x0, y, x1, y + h - 1, off ? C.HI : st.hover || st.focus ? C.W : C.GR);
    fillRect(L, x0 + 1, y + 1, x0 + 3, y + h - 2, off ? C.HI : o.edge ?? C.Y);
    icon(L, o.ic || ICON.ball, x0 + 10, y + 5, off ? C.HI : C.Y, 2);
    T(L, o.title, x0 + 30, y + 5, off ? C.GR : C.W);
    (o.lines || []).forEach((s, i) => T(L, fit(s, x1 - x0 - 36), x0 + 30, y + 16 + 9 * i, off ? C.HI : C.GR));
    if (!off) T(L, '▶', x1 - 10, y + ((h - 7) >> 1), st.hover || st.focus ? C.Y : C.HI);
    y += h + gap;
  }
  return y;
}

/** The common title block of the pre-cup screens. */
function heading(ui, x0, x1, y, sub) {
  const L = ui.layer, cx = (x0 + x1) >> 1;
  trophy(L, cx, y, C.Y, 1);
  TC(L, 'INTERNATIONAL CUP', cx, y + 22, C.W, { scale: 2 });
  if (sub) TC(L, sub, cx, y + 40, C.GR);
  return y + 52;
}

export function createCupEntry(cs) {
  const v = cs.v2;
  function draw(ui, uctx) {
    const r = plainFrame(ui, uctx, { title: 'INTERNATIONAL CUP', sub: 'PLAY > CUP', hints: PRE_HINTS });
    const L = ui.layer, compact = uctx.mode === 'compact';
    const cx = (r.x0 + r.x1) >> 1, w = compact ? 250 : 300, x0 = cx - (w >> 1), x1 = cx + (w >> 1);
    let y = heading(ui, x0, x1, r.y0 + (compact ? 4 : 16), '32 NATIONS - 8 GROUPS - ONE CHAMPION');
    const s = cs.saved;
    if (s) {
      const h = 38;
      pane(L, x0, y, x1, y + h, { title: 'SAVED CUP', right: s.players === 2 ? '2 PLAYERS CO-OP' : '1 PLAYER', rightInk: C.CY });
      const [a, b] = badgeInks(v.teams(), s.user);
      badge(L, x0 + 6, y + 15, s.user, a, b, 1);
      const st = cupStage(s);
      T(L, fit(s.teams[s.user]?.name || s.user, w - 40), x0 + 34, y + 15, C.Y);
      T(L, s.status === 'champion' ? 'CHAMPIONS!' : s.status === 'eliminated' ? 'ELIMINATED' : st?.title || '', x0 + 34, y + 25, s.status === 'eliminated' ? C.R : C.GR);
      y += h + 10;
    } else y += 4;
    const bw = 120;
    if (s) { button(ui, 'cup:continue', cx - (bw >> 1), y, 'CONTINUE CUP', { w: bw, kind: 'primary', group: 'main', fire: () => v.fire('cup', 'CONTINUE CUP'), help: 'BACK TO YOUR SAVED CUP', ring: 'box' }); y += 20; }
    button(ui, 'cup:new', cx - (bw >> 1), y, 'NEW CUP', { w: bw, kind: s ? 'normal' : 'primary', group: 'main', fire: () => (s ? newCupModal(ui, cs) : v.openMode()), help: s ? 'A NEW CUP (REPLACES THE SAVED ONE AFTER THE DRAW)' : 'PLAYERS, YOUR NATION, THEN THE DRAW', ring: 'box' }); y += 20;
    button(ui, 'cup:back', cx - (bw >> 1), y, 'BACK', { w: bw, group: 'main', fire: () => v.to('play'), help: 'BACK TO PLAY', ring: 'box' });
  }
  return { id: 'cup', draw };
}

export function createCupMode(cs) {
  const v = cs.v2;
  function draw(ui, uctx) {
    const r = plainFrame(ui, uctx, { title: 'INTERNATIONAL CUP', sub: 'NEW CUP: 1 PLAYERS  2 NATION  3 THE DRAW' });
    const compact = uctx.mode === 'compact';
    const cx = (r.x0 + r.x1) >> 1, w = compact ? 300 : 340, x0 = cx - (w >> 1), x1 = cx + (w >> 1);
    let y = compact ? r.y0 + 6 : heading(ui, x0, x1, r.y0 + 10, 'NEW CUP: HOW MANY PLAY?');
    if (compact) { TC(ui.layer, 'NEW CUP: HOW MANY PLAY?', cx, y, C.Y); y += 14; }
    const touch = v.touchOnly();
    const it2 = v.item('cupmode', '2 PLAYERS CO-OP');
    const cur = cs.newMode === 2 ? 'mode:2' : cs.newMode === 'online' ? 'mode:online' : 'mode:1';
    y = optionCards(ui, [
      { id: 'mode:1', title: '1 PLAYER', lines: ['YOU AGAINST THE CPU'], ic: ICON.shirt, fire: () => v.fire('cupmode', '1 PLAYER'), help: 'PLAY THE CUP ALONE', autofocus: cur === 'mode:1' },
      { id: 'mode:2', title: '2 PLAYERS CO-OP', lines: [touch ? 'NEEDS 2 PADS OR A KEYBOARD' : 'P1 + P2 PLAY YOUR NATION VS THE CPU', it2?.hint || ''], ic: ICON.shirt, disabled: touch, fire: () => v.fire('cupmode', '2 PLAYERS CO-OP'), help: 'CO-OP ON ONE DEVICE', autofocus: cur === 'mode:2' },
      { id: 'mode:online', title: 'ONLINE CO-OP', lines: ['A FRIEND JOINS WITH A ROOM CODE', 'FRIEND: PLAY > ONLINE: JOIN ROOM'], ic: ICON.swap, edge: C.CY, fire: () => v.fire('cupmode', 'ONLINE CO-OP'), help: 'CO-OP ON TWO DEVICES: YOU HOST THE CUP', autofocus: cur === 'mode:online' },
    ], x0, y, x1, { h: compact ? 30 : 34, gap: compact ? 4 : 6 });
    button(ui, 'mode:back', x0, y + 2, 'BACK', { group: 'back', fire: () => v.fire('cupmode', 'BACK'), help: 'BACK' });
  }
  return { id: 'cupmode', draw };
}

export function createCupWait(cs) {
  const v = cs.v2;
  function draw(ui, uctx) {
    const r = plainFrame(ui, uctx, { title: 'INTERNATIONAL CUP', sub: 'ONLINE CO-OP', pill: { text: cs.net ? 'CONNECTED' : 'OFFLINE', on: !!cs.net } });
    const L = ui.layer, cx = (r.x0 + r.x1) >> 1, w = 280, x0 = cx - (w >> 1), x1 = cx + (w >> 1);
    const y = heading(ui, x0, x1, r.y0 + 14, null);
    pane(L, x0, y, x1, y + 60, { title: 'ONLINE CO-OP', band: C.CY, titleInk: C.K });
    TC(L, cs.waitText || '', cx, y + 22, cs.net ? C.W : C.R);
    if (cs.net) TC(L, '...', cx, y + 36, C.GR);
    button(ui, 'wait:back', cx - 40, y + 70, 'BACK', { w: 80, group: 'main', fire: () => v.fire('cupwait', 'BACK'), help: cs.net ? 'LEAVE THE ONLINE CUP' : 'BACK TO PLAY', ring: 'box' });
  }
  return { id: 'cupwait', draw };
}

export function createCupDraw(cs) {
  const v = cs.v2;
  function draw(ui, uctx) {
    const cup = cs.cup;
    const r = plainFrame(ui, uctx, { title: 'THE DRAW', sub: cup ? `YOU: ${v.tname(cup.user)}` : '', colours: cup ? badgeInks(v.teams(), cup.user) : null });
    if (!cup) return;
    const L = ui.layer, compact = uctx.mode === 'compact', teams = v.teams();
    const X0 = r.x0 + 4, X1 = r.x1 - 4, Y0 = r.y0 + 4;
    const by = r.y1 - 18;
    const w = ((X1 - X0 - 9) / 4) | 0, h = ((by - 6 - Y0 - 5) / 2) | 0;
    for (let g = 0; g < 8; g++) {
      const gx = X0 + (g % 4) * (w + 3), gy = Y0 + (g >> 2) * (h + 5);
      const mine = cup.groups[g].includes(cup.user);
      pane(L, gx, gy, gx + w - 1, gy + h, { title: `GROUP ${GROUP_LETTERS[g]}`, band: mine ? C.Y : C.HI, titleInk: mine ? C.K : C.W, border: mine ? C.Y : C.W });
      const rh = Math.min(compact ? 11 : 16, ((h - 16) / 4) | 0);
      cup.groups[g].forEach((code, k) => {
        const y = gy + 15 + rh * k, [a, b] = nationInks(teams, code);
        kitChip(L, gx + 6, y, a, b);
        T(L, code, gx + 17, y, v.isUser(code) ? C.Y : C.W);
        if (!compact || w > 100) T(L, fit(v.tname(code), w - 48), gx + 41, y, v.isUser(code) ? C.Y : C.GR);
        ui.region(`draw:${code}`, gx + 2, y - 1, gx + w - 3, y + 8, { focus: false, tip: [v.tname(code), { s: `RATING ${r100(cup.teams[code]?.rating?.ovr ?? 0)}`, ink: C.BR }] });
      });
    }
    const bw = 100;
    button(ui, 'draw:continue', ((X0 + X1) >> 1) - (bw >> 1), by, 'CONTINUE', { w: bw, kind: 'primary', group: 'main', fire: () => v.fire('cupdraw', 'CONTINUE'), help: 'TO THE CUP HUB', ring: 'box' });
  }
  return { id: 'cupdraw', draw };
}

export function createCupChamp(cs) {
  const v = cs.v2;
  function draw(ui, uctx) {
    const cup = cs.cup;
    const r = cupFrame(ui, uctx, cs, 'cuphub');
    if (!cup) return;
    const L = ui.layer, compact = uctx.mode === 'compact';
    // confetti (deterministic: a hash of the index; still, so the screen needs no 60 Hz redraw)
    const W = r.x1 - r.x0, H = r.y1 - r.y0;
    for (let i = 0; i < 70; i++) {
      const h = Math.imul(i + 1, 2654435761) >>> 0;
      const x = r.x0 + (h % W), y = r.y0 + ((h >>> 9) % H);
      fillRect(L, x, y, x + 1, y + 1, [C.Y, C.CY, C.R, C.W][(h >>> 4) & 3]);
    }
    const cx = (r.x0 + r.x1) >> 1;
    let y = r.y0 + (compact ? 4 : 12);
    TC(L, 'CHAMPIONS!', cx, y, C.Y, { scale: compact ? 2 : 3 }); y += compact ? 18 : 26;
    TC(L, v.tname(cup.user), cx, y, C.W, { scale: 2 }); y += 18;
    TC(L, 'INTERNATIONAL CUP WINNERS', cx, y, C.GR); y += 12;
    trophy(L, cx, y, C.Y, compact ? 2 : 3); y += compact ? 40 : 58;
    const f = cup.rounds[cup.rounds.length - 1]?.fixtures[0];
    if (f?.res) { TC(L, `FINAL: ${f.home} ${scoreText(f)} ${f.away} ${noteText(f)}`.trim(), cx, y, C.W); y += 10; }
    const top = topScorers(cup, 1)[0];
    if (top) { TC(L, fit(`TOP SCORER: ${top.name} (${top.code}) ${top.goals}`, r.x1 - r.x0 - 10), cx, y, C.GR); y += 10; }
    y += 4;
    const its = v.item ? ['BRACKET', 'TOP SCORERS', 'NEW CUP', 'MAIN MENU'].map((l) => v.item('cupchamp', l)).filter(Boolean) : [];
    let tot = -6; for (const it of its) tot += tw(it.label) + 16;
    let bx = cx - (tot >> 1);
    for (const it of its) {
      bx += button(ui, 'champ:' + it.label, bx, y, it.label, { kind: it.label === 'MAIN MENU' ? 'primary' : 'normal', group: 'main', fire: () => (it.label === 'NEW CUP' ? newCupModal(ui, cs) : it.fire()) }) + 6;
    }
  }
  return { id: 'cupchamp', draw };
}
