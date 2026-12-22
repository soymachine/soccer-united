// cup-screens.js — INTERNATIONAL CUP front end (menus.js delegates the 'cup*'
// screens here): entry (continue / new), team pick (all teams + RANDOM, kit
// figures), the draw, the cup hub, group tables, bracket, round results, top
// scorers and the champions screen. Pixel UI on the 320×256 HUD layer in the
// menus' style (render/font.js). The tournament itself is game/cup.js (pure);
// this module owns only UI state and the localStorage save ('su.cup.v1').
//
//   const cs = createCupScreens({ m, env, list, go, drawItems, hintLine, keysOf, U, cursor, playMatch });
//   cs.has(screen)  cs.items(screen)  cs.handle(ev) → consumed?  cs.draw(L)
//   cs.open()                       Play → INTERNATIONAL CUP
//   cs.record(result, matchId)      full time of a cup match (scene) → result in, saved
//   cs.cup                          the cup in play (or null)
//   cs.online(room)                 a CUP co-op room is connected (menus' onReady): host → hub, guest → host's cup
//
// CO-OP: NEW CUP asks PLAYERS first (1 PLAYER / 2 PLAYERS CO-OP / ONLINE CO-OP); the hub toggles
// PLAYERS 1 / 2 (local: P1 + P2 both on the user's nation, saved as cup.players) and opens an
// ONLINE CO-OP room (menus' create screen). Online the host owns the cup (draw, results, save) and
// pushes it to the guest (room.sendCup) whenever it is saved; the guest's hub is a read-only mirror
// (never saved over the guest's own cup) and both play the user's matches on one team vs the CPU.

import { drawText, drawTextC, drawTextR, fillRect, strokeRect, panel } from '../../engine/render/font.js';
import { condLabel } from '../conditions.js';
import { IDX } from '../hud.js';
const formatCode = (c) => (c.length > 3 ? `${c.slice(0, 3)}-${c.slice(3)}` : c);
import {
  createCup, cupPlayers, setCupPlayers, cupStage, nextUserMatch, recordUserResult, simulateUserMatch, simulateToEnd,
  groupTable, bracket, topScorers, cupStatus, serializeCup, loadCup, roundFixtures, winnerOf,
  groupOf, teamRating, asciiName, GROUP_LETTERS, ROUND_TITLES, ROUND_SHORT,
  applyCupCondition, outText, setCupSquad,
} from '../cup.js';

export const CUP_KEY = 'su.cup.v1';
const SCREENS = new Set(['cup', 'cupmode', 'cupwait', 'cupteam', 'cupdraw', 'cuphub', 'cupgroups', 'cupbracket', 'cupresults', 'cupscorers', 'cupchamp', 'cupsquad']);
const W = IDX.WHITE, G = IDX.GREY, R = IDX.RED;
const REGION_NAMES = { EUR: 'EUROPE', SAM: 'SOUTH AMERICA', NCA: 'NORTH + CENTRAL AMERICA', AFR: 'AFRICA', ASI: 'ASIA + OCEANIA' };
/** Team pick grid: 6 columns × 9 visible rows (scrolls when the list is longer). */
const COLS = 6, ROWS = 9, GX = 14, GY = 32, CW = 50, RH = 13;
/** Hub: the online co-op status line (rows follow it 12 px below). */
const HUB_NET_Y = 85;

export function loadSavedCup(storage = globalThis.localStorage) {
  try { return loadCup(storage?.getItem(CUP_KEY) || null); } catch { return null; }
}
export function saveCup(cup, storage = globalThis.localStorage) {
  try { if (cup) storage?.setItem(CUP_KEY, serializeCup(cup)); else storage?.removeItem(CUP_KEY); return true; } catch { return false; }
}

export function createCupScreens({ m, env, list, go, drawItems, hintLine, keysOf, U, playMatch, createRoom }) {
  const cs = {
    cup: null, saved: null,
    pick: 0, scroll: 0,                // team pick (0 = RANDOM, k = list()[k - 1])
    page: 0,                           // groups page (0: A-D, 1: E-H)
    round: 0,                          // results: round index shown
    resultsNext: 'cuphub',             // where CONTINUE on the results screen goes
    note: null, noteT: -1e9,
    newMode: 1,                        // NEW CUP: 1 / 2 (local co-op) / 'online' (host a co-op room after the draw)
    net: null,                         // CUP co-op online: { room, role: 'host'|'guest', connected }
    waitText: '',                      // guest wait screen line
  };
  const teams = () => list();
  const has = (sc) => SCREENS.has(sc);
  const tname = (code) => cs.cup?.teams[code]?.name || teams().find((t) => t.code === code)?.name?.toUpperCase() || code || '';
  const isUser = (code) => !!cs.cup && code === cs.cup.user;
  const inkOf = (code, base = W) => (isUser(code) ? U()[0] : base);
  const guest = () => cs.net?.role === 'guest';
  const hosting = () => cs.net?.role === 'host';
  /** Save locally (never on the guest: its cup is the host's mirror) and push it to the online guest. */
  const save = () => {
    if (guest()) return;
    if (!saveCup(cs.cup)) note('SAVE FAILED: STORAGE OFF');
    if (hosting() && cs.cup) { try { cs.net.room.sendCup?.(serializeCup(cs.cup)); } catch (e) { console.warn('cup push', e); } }
  };
  function note(s) { cs.note = s; cs.noteT = m.t; }
  function to(screen) { go(screen, { replace: true }); m.prev.length = 0; m.prev.push('play'); }

  // ---- entry ----
  function open() {
    cs.saved = loadSavedCup();
    if (cs.saved) go('cup'); else openMode();     // a new cup: PLAYERS (1 / 2 co-op / online) first
  }
  /** NEW CUP: PLAYERS first (1 / 2 co-op / online co-op), then the nation. */
  function openMode() {
    env.actions('figures', []);
    to('cupmode');
    m.sel = cs.newMode === 2 ? 1 : cs.newMode === 'online' ? 2 : 0;
  }
  function openPick() {
    cs.pick = 0; cs.scroll = 0; cs.pickGen = (cs.pickGen | 0) + 1;   // U21 G2: the v2 pick screen re-enters
    const u = cs.cup?.user || cs.saved?.user;
    const i = u ? teams().findIndex((t) => t.code === u) : -1;
    if (i >= 0) cs.pick = i + 1;
    fixScroll();
    to('cupteam');
    figures();
  }
  function newCup(code) {
    const seed = (env.cupSeed?.() ?? (Math.imul(m.t + 101, 2654435761) >>> 0)) >>> 0;
    cs.cup = createCup({ teams: { teams: teams() }, userCode: code, seed, players: cs.newMode === 2 ? 2 : 1 });
    cs.pendingOnline = cs.newMode === 'online' && !cs.net;
    save();
    env.actions('figures', []);
    to('cupdraw');
  }
  function hub() {
    if (!cs.cup) { to('play'); return; }
    env.actions('figures', []);
    to(cupStatus(cs.cup) === 'champion' ? 'cupchamp' : 'cuphub');
    if (cs.pendingOnline) { cs.pendingOnline = false; hostOnline(); }
  }

  // ---- CO-OP online (host: a co-op room with cup: true; guest: joins with ONLINE: JOIN ROOM) ----
  function hostOnline() {
    if (cs.net || !createRoom) return;
    save();
    createRoom();          // menus: the CUP CO-OP ROOM CODE screen; its onReady calls cs.online(room)
  }
  function online(r) {
    const role = r.role === 'host' ? 'host' : 'guest';
    const net = cs.net = { room: r, role, connected: true };
    r.on?.('peer', (p) => { if (cs.net === net && role === 'host') net.connected = p?.state === 'joined' || p?.state === 'back'; });
    r.on?.('closed', (info) => {
      if (cs.net !== net) return;
      cs.net = null;
      if (role === 'host') { note(info?.reason === 'closed' ? 'ONLINE CO-OP CLOSED' : 'FRIEND LEFT: CUP IS OFFLINE'); return; }
      cs.cup = null;      // the host's cup leaves with the host (the guest's own save is untouched)
      cs.waitText = info?.reason === 'closed' ? 'YOU LEFT THE CUP' : 'THE HOST LEFT THE CUP';
      if (has(m.screen)) to('cupwait');
    });
    if (role === 'host') { save(); hub(); return; }
    cs.cup = null; cs.waitText = 'WAITING FOR THE HOST\'S CUP...';
    r.on?.('cup', (json) => receive(json));
    if (r.lastCup) receive(r.lastCup); else to('cupwait');
  }
  /** Guest: the host's cup arrived (whole JSON). */
  function receive(json) {
    if (!guest()) return;
    const c = loadCup(json);
    if (!c) return;
    const first = !cs.cup;
    cs.cup = c;
    if (m.screen === 'cupwait' || (first && !has(m.screen))) hub();
    else if (m.screen === 'cupresults') {
      cs.round = Math.max(0, c.finished ? c.rounds.length - 1 : c.cur - 1);
      cs.resultsNext = cupStatus(c) === 'champion' ? 'cupchamp' : 'cuphub';
    } else if (m.screen === 'cuphub' && cupStatus(c) === 'champion') to('cupchamp');
  }
  /** Leave the online cup (host: the cup stays, offline; guest: back to PLAY). */
  function leaveOnline() {
    const n = cs.net;
    if (!n) return;
    try { n.room.close?.(); } catch { /* closed */ }
    cs.net = null;
    if (n.role === 'guest') cs.cup = null;
  }
  function showResults(next = 'cuphub') {
    cs.round = Math.max(0, cs.cup.finished ? cs.cup.rounds.length - 1 : cs.cup.cur - 1);
    cs.resultsNext = next;
    to('cupresults');
  }
  function afterRound() {
    save();
    showResults(cupStatus(cs.cup) === 'champion' ? 'cupchamp' : 'cuphub');
  }

  // ---- team pick ----
  const pickCount = () => teams().length + 1;
  const pickCode = (k) => (k === 0 ? 'RANDOM' : teams()[k - 1]?.code);
  function fixScroll() {
    const row = Math.floor(cs.pick / COLS), maxRow = Math.max(0, Math.ceil(pickCount() / COLS) - ROWS);
    if (row < cs.scroll) cs.scroll = row;
    if (row >= cs.scroll + ROWS) cs.scroll = row - ROWS + 1;
    cs.scroll = Math.max(0, Math.min(maxRow, cs.scroll));
  }
  function figures() {
    const t = cs.pick > 0 ? teams()[cs.pick - 1] : null;
    env.actions('figures', t ? [{ side: 0, team: t, kit: 'home' }, ...(t.kits?.away ? [{ side: 1, team: t, kit: 'away' }] : [])] : []);
  }
  function movePick(dx, dy) {
    const n = pickCount();
    let k = cs.pick;
    if (dx) k = (k + dx + n) % n;
    if (dy) { k += dy * COLS; if (k < 0) k = Math.min(n - 1, k + Math.ceil(n / COLS) * COLS); if (k >= n) k = k % COLS; if (k >= n) k = n - 1; }
    cs.pick = k; fixScroll(); figures();
  }
  function pickInput(ev) {
    const t = ev.type;
    if (t === 'left') movePick(-1, 0);
    else if (t === 'right') movePick(1, 0);
    else if (t === 'up') movePick(0, -1);
    else if (t === 'down') movePick(0, 1);
    else if (t === 'fire' || t === 'pause') newCup(pickCode(cs.pick));
    else if (t === 'back') { env.actions('figures', []); go('cupmode', { replace: true }); }
    else if (t === 'tap') {
      const c = Math.floor((ev.x - GX + 4) / CW), r = Math.floor((ev.y - GY + 3) / RH);
      if (c >= 0 && c < COLS && r >= 0 && r < ROWS) {
        const k = (r + cs.scroll) * COLS + c;
        if (k < pickCount()) { if (k === cs.pick) newCup(pickCode(k)); else { cs.pick = k; figures(); } }
      }
    }
    return true;
  }

  // ---- items ----
  function items(screen) {
    const cup = cs.cup;
    switch (screen) {
      case 'cup': {
        const out = [];
        if (cs.saved) out.push({ label: 'CONTINUE CUP', fire: () => { cs.cup = loadSavedCup() || cs.saved; hub(); } });
        out.push({ label: 'NEW CUP', fire: () => openMode() });
        out.push({ label: 'BACK', fire: () => to('play') });
        out.forEach((it, i) => { it.x = 112; it.y = 120 + 14 * i; });
        return out;
      }
      case 'cupmode': {
        const touch = env.touchOnly?.();
        const hint2 = touch ? 'NEEDS 2 PADS OR KEYBOARD' : env.hasSecondDevice?.() ? 'P2: SECOND PAD' : 'P2: WASD + F (SEE CONTROLS)';
        const out = [
          { label: '1 PLAYER', fire: () => { cs.newMode = 1; openPick(); } },
          { label: '2 PLAYERS CO-OP', disabled: !!touch, hint: hint2, fire: () => { cs.newMode = 2; openPick(); } },
          { label: 'ONLINE CO-OP', hint: 'FRIEND: PLAY > ONLINE: JOIN ROOM', fire: () => { cs.newMode = 'online'; openPick(); } },
          { label: 'BACK', fire: () => { if (cs.saved) go('cup', { replace: true }); else to('play'); } },
        ];
        let y = 96;
        out.forEach((it) => { it.x = 96; it.y = y; y += 16 + (it.hint ? 6 : 0); });
        return out;
      }
      case 'cupwait':
        return [{ label: 'BACK', x: 140, y: 200, fire: () => { leaveOnline(); to('play'); } }];
      case 'cupdraw': return [{ label: 'CONTINUE', x: 136, y: 214, fire: () => hub() }];
      case 'cuphub': {
        if (!cup) return [];
        const out = [];
        const status = cupStatus(cup);
        if (guest()) {
          // online guest: the host's cup, read-only (the host plays / simulates; the match starts for both)
          out.push({ label: 'GROUPS', fire: () => { cs.page = Math.max(0, Math.floor(groupOf(cup, cup.user) / 4)); to('cupgroups'); } });
          out.push({ label: 'BRACKET', fire: () => to('cupbracket') });
          out.push({ label: 'RESULTS', disabled: cup.cur === 0 && !cup.finished, fire: () => showResults('cuphub') });
          out.push({ label: 'TOP SCORERS', fire: () => to('cupscorers') });
          out.push({ label: 'LEAVE CUP', fire: () => { leaveOnline(); to('play'); } });
          out.forEach((it, i) => { it.x = 104; it.y = HUB_NET_Y + 12 + 12 * i; });
          return out;
        }
        if (status === 'playing') {
          const wait = hosting() && !cs.net.connected;
          out.push({ label: 'PLAY MATCH', disabled: wait, fire: () => {
            const mt = nextUserMatch(cup);
            if (mt) playMatch({ ...mt, players: cs.net ? 1 : cupPlayers(cup), online: hosting() ? cs.net.room : null }, cup);
          } });
          out.push({ label: 'SIMULATE MATCH', fire: () => { simulateUserMatch(cup); afterRound(); } });
          if (!cs.net) {
            const touch = env.touchOnly?.();
            const flip = () => { setCupPlayers(cup, cupPlayers(cup) === 2 ? 1 : 2); save(); };
            out.push({ label: cupPlayers(cup) === 2 ? 'PLAYERS: 2 CO-OP' : 'PLAYERS: 1', disabled: !!touch && cupPlayers(cup) === 1, fire: flip, left: flip, right: flip });
            out.push({ label: 'ONLINE CO-OP', fire: () => hostOnline() });
          }
        } else if (!cup.finished) {
          out.push({ label: 'SIMULATE TO END', fire: () => { simulateToEnd(cup); save(); showResults('cuphub'); } });
        }
        if (status === 'playing') out.push({ label: 'SQUAD STATUS', fire: () => to('cupsquad') });   // U15: form, fatigue, injuries
        out.push({ label: 'GROUPS', fire: () => { cs.page = Math.max(0, Math.floor(groupOf(cup, cup.user) / 4)); to('cupgroups'); } });
        out.push({ label: 'BRACKET', fire: () => to('cupbracket') });
        out.push({ label: 'RESULTS', disabled: cup.cur === 0 && !cup.finished, fire: () => showResults('cuphub') });
        out.push({ label: 'TOP SCORERS', fire: () => to('cupscorers') });
        if (status === 'playing') out.push({ label: 'SAVE AND QUIT', fire: () => { save(); leaveOnline(); env.actions('mainMenu'); } });
        else {
          out.push({ label: 'NEW CUP', fire: () => openMode() });
          out.push({ label: 'MAIN MENU', fire: () => { save(); leaveOnline(); env.actions('mainMenu'); } });
        }
        // offline: up to 9 rows from 86 (10 px apart); online: the status line, then the rows
        const y0 = cs.net ? HUB_NET_Y + 12 : out.length > 7 ? 84 : 88, dy = out.length > 9 ? 9 : out.length > 7 ? 10 : cs.net ? 11 : 12;
        out.forEach((it, i) => { it.x = 104; it.y = y0 + dy * i; });
        return out;
      }
      case 'cupgroups': case 'cupbracket': case 'cupscorers': case 'cupsquad':
        return [{ label: 'BACK', x: 140, y: 226, fire: () => hub() }];
      case 'cupresults':
        return [{ label: 'CONTINUE', x: 136, y: 226, fire: () => to(cs.resultsNext) }];
      case 'cupchamp': {
        const out = [
          { label: 'BRACKET', fire: () => to('cupbracket') },
          { label: 'TOP SCORERS', fire: () => to('cupscorers') },
          ...(guest() ? [] : [{ label: 'NEW CUP', fire: () => openMode() }]),
          { label: 'MAIN MENU', fire: () => { leaveOnline(); env.actions('mainMenu'); } },
        ];
        out.forEach((it, i) => { it.x = 116; it.y = 180 + 12 * i; });
        return out;
      }
      default: return null;
    }
  }

  /** Cup-specific input; false → the menus' generic handling (up/down/fire/tap on items). */
  function handle(ev) {
    const s = m.screen, t = ev.type;
    if (s === 'cupteam') return pickInput(ev);
    if (t === 'back') {
      if (s === 'cup') to('play');
      else if (s === 'cupmode') { if (cs.saved) go('cup', { replace: true }); else to('play'); }
      else if (s === 'cupwait') { leaveOnline(); to('play'); }
      else if (s === 'cuphub') { save(); leaveOnline(); to('play'); }
      else if (s === 'cupdraw' || s === 'cupgroups' || s === 'cupbracket' || s === 'cupscorers' || s === 'cupsquad') hub();
      else if (s === 'cupresults') to(cs.resultsNext);
      else if (s === 'cupchamp') { leaveOnline(); env.actions('mainMenu'); }
      return true;
    }
    if (s === 'cupgroups' && (t === 'left' || t === 'right')) { cs.page = 1 - cs.page; return true; }
    if (s === 'cupresults' && (t === 'left' || t === 'right') && cs.cup) {
      const last = cs.cup.finished ? cs.cup.rounds.length - 1 : cs.cup.cur - 1;
      cs.round = Math.max(0, Math.min(last, cs.round + (t === 'left' ? -1 : 1)));
      return true;
    }
    return false;
  }

  /** Full time of a cup match: the result goes in (if it is the cup's next user match). */
  function record(result, matchId) {
    const cup = cs.cup;
    const mt = cup && nextUserMatch(cup);
    if (!mt || (matchId && mt.id !== matchId)) return false;
    recordUserResult(cup, result);
    save();
    return true;
  }

  // ---- drawing ----
  function drawGroupBox(L, g, x, y) {
    const cup = cs.cup;
    panel(L, x, y, x + 74, y + 62);
    drawTextC(L, `GROUP ${GROUP_LETTERS[g]}`, y + 5, W, undefined, x + 37);
    cup.groups[g].forEach((c, k) => {
      const yy = y + 18 + 11 * k;
      drawText(L, c, x + 5, yy, inkOf(c));
      drawText(L, tname(c).slice(0, 7), x + 27, yy, isUser(c) ? U()[0] : G, { shadow: -1 });
    });
  }
  function drawDraw(L) {
    drawTextC(L, 'THE DRAW', 6, W, { scale: 2 });
    for (let g = 0; g < 8; g++) drawGroupBox(L, g, 6 + 78 * (g % 4), 30 + 84 * (g >> 2));
    drawItems(L, items('cupdraw'));
    hintLine(L, `${keysOf()[0]}:CONTINUE`);
  }

  /** One group table: header + 4 rows (P W D L GD PTS); top two white, user yellow. */
  function drawTable(L, g, x, y, w = 140, title = true) {
    const t = groupTable(cs.cup, g);
    const cols = [['P', x + 52], ['W', x + 66], ['D', x + 80], ['L', x + 94], ['GD', x + 116], ['PTS', x + w - 2]];
    if (title) drawText(L, `GROUP ${GROUP_LETTERS[g]}`, x, y, W);
    for (const [h, xr] of cols) drawTextR(L, h, xr, y, G, { shadow: -1 });
    t.forEach((r, k) => {
      const yy = y + 11 + 10 * k, ink = isUser(r.code) ? U()[0] : k < 2 ? W : G;
      drawText(L, `${k + 1} ${r.code}`, x, yy, ink);
      const vals = [r.p, r.w, r.d, r.l, r.gd > 0 ? `+${r.gd}` : String(r.gd), r.pts];
      vals.forEach((v, i) => drawTextR(L, String(v), cols[i][1], yy, ink));
    });
  }
  function drawGroups(L) {
    drawTextC(L, 'GROUPS', 6, W, { scale: 2 });
    for (let i = 0; i < 4; i++) {
      const g = cs.page * 4 + i, x = 10 + 156 * (i % 2), y = 32 + 94 * (i >> 1);
      panel(L, x - 4, y - 5, x + 146, y + 52);
      drawTable(L, g, x, y);
    }
    drawItems(L, items('cupgroups'));
    hintLine(L, `◀▶ PAGE ${cs.page + 1}/2  ${keysOf()[1]}:BACK`);
  }

  function scoreTxt(f, side) { return f.res ? String(f.res.score[side]) : ''; }
  function drawBracket(L) {
    const cup = cs.cup, b = bracket(cup);
    drawTextC(L, 'KNOCKOUT STAGE', 6, W, { scale: 2 });
    panel(L, 1, 21, 318, 216);
    const COLX = [4, 50, 96, 140, 186, 232, 278];
    const BW = 38;
    const centres = { R16: [44, 90, 136, 182], QF: [67, 159], SF: [113], F: [113] };
    const line = (x0, y0, x1, y1) => fillRect(L, Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1), G);
    function box(f, x, cy) {
      const lines = [[f.home, 0], [f.away, 1]];
      lines.forEach(([code, side], k) => {
        const y = cy - 9 + 10 * k;
        const lose = f.winner && code !== f.winner;
        const ink = !code ? G : isUser(code) ? U()[0] : lose ? G : W;
        drawText(L, code || '---', x, y, ink, lose || !code ? { shadow: -1 } : undefined);
        let s = scoreTxt(f, side);
        if (f.res?.pens && f.winner === code) s += 'P';
        if (s) drawTextR(L, s, x + BW, y, ink, lose ? { shadow: -1 } : undefined);
      });
    }
    // left half: R16 0-3 → QF 0-1 → SF 0; right half mirrored: R16 4-7 → QF 2-3 → SF 1
    for (let side = 0; side < 2; side++) {
      const r16x = side ? COLX[6] : COLX[0], qfx = side ? COLX[5] : COLX[1], sfx = side ? COLX[4] : COLX[2];
      const out = (x) => (side ? x - 3 : x + BW + 3);
      for (let i = 0; i < 4; i++) box(b[0].fixtures[side * 4 + i], r16x, centres.R16[i]);
      for (let j = 0; j < 2; j++) {
        box(b[1].fixtures[side * 2 + j], qfx, centres.QF[j]);
        const a = centres.R16[2 * j], c = centres.R16[2 * j + 1], xo = out(r16x), xi = side ? qfx + BW + 3 : qfx - 3;
        const xm = (xo + xi) >> 1;
        line(xo, a, xm, a); line(xo, c, xm, c); line(xm, a, xm, c); line(xm, centres.QF[j], xi, centres.QF[j]);
      }
      box(b[2].fixtures[side], sfx, centres.SF[0]);
      {
        const a = centres.QF[0], c = centres.QF[1], xo = out(qfx), xi = side ? sfx + BW + 3 : sfx - 3, xm = (xo + xi) >> 1;
        line(xo, a, xm, a); line(xo, c, xm, c); line(xm, a, xm, c); line(xm, centres.SF[0], xi, centres.SF[0]);
      }
    }
    // final: centre column, below the semi-finals' line (links from both semis meet above it)
    const fx = COLX[3], fy = 160;
    line(COLX[2] + BW + 3, centres.SF[0], COLX[4] - 3, centres.SF[0]);
    line(160, centres.SF[0], 160, fy - 13);
    box(b[3].fixtures[0], fx + 1, fy);
    drawTextC(L, 'FINAL', fy + 13, R, undefined, 160);
    ['R16', 'QF', 'SF'].forEach((k, i) => { drawTextC(L, ROUND_SHORT[k], 24, G, { shadow: -1 }, COLX[i] + 19); drawTextC(L, ROUND_SHORT[k], 24, G, { shadow: -1 }, COLX[6 - i] + 19); });
    if (cup.champion) drawTextC(L, `CHAMPIONS: ${tname(cup.champion)}`, 202, inkOf(cup.champion, U()[0]));
    drawItems(L, items('cupbracket'));
    hintLine(L, `P = ON PENALTIES  ${keysOf()[1]}:BACK`);
  }

  function resultLine(f, ko) {
    const r = f.res;
    let s = `${f.home} ${r ? `${r.score[0]}-${r.score[1]}` : 'V '} ${f.away}`;
    if (r?.pens) s += ` P${r.pens[0]}-${r.pens[1]}`;
    else if (r?.et) s += ' AET';
    return ko ? s : `${GROUP_LETTERS[f.group]} ${s}`;
  }
  function drawResults(L) {
    const cup = cs.cup, rd = cup.rounds[cs.round];
    drawTextC(L, 'RESULTS', 6, W, { scale: 2 });
    if (!rd) { drawItems(L, items('cupresults')); return; }
    drawTextC(L, ROUND_TITLES[rd.key], 26, U()[0]);
    const fx = rd.fixtures, half = Math.ceil(fx.length / 2), two = fx.length > 4;
    fx.forEach((f, i) => {
      const col = two ? (i < half ? 0 : 1) : 0, row = two ? i % half : i;
      const x = two ? 12 + 154 * col : 100, y = 42 + 12 * row;
      const mine = f.home === cup.user || f.away === cup.user;
      drawText(L, resultLine(f, rd.ko), x, y, mine ? U()[0] : W);
    });
    // the user's match of this round: scorers
    const uf = fx.find((f) => f.home === cup.user || f.away === cup.user);
    if (uf?.res) {
      const y0 = 42 + 12 * (two ? half : fx.length) + 8;
      panel(L, 10, y0 - 4, 309, y0 + 64);
      drawTextC(L, `${tname(uf.home)} ${uf.res.score[0]}-${uf.res.score[1]} ${tname(uf.away)}`.slice(0, 48), y0, U()[0]);
      const sc = uf.res.scorers.slice(0, 10);
      if (!sc.length) drawTextC(L, 'NO GOALS', y0 + 14, G);
      sc.forEach((s, i) => {
        const x = 16 + 150 * (i % 2), y = y0 + 14 + 10 * (i >> 1);
        drawText(L, `${s.minute}' ${(s.team ? uf.away : uf.home)} ${s.name}${s.own ? ' OG' : ''}`.slice(0, 24), x, y, G);
      });
    }
    drawItems(L, items('cupresults'));
    const last = cup.finished ? cup.rounds.length - 1 : cup.cur - 1;
    hintLine(L, `◀▶ ROUND ${cs.round + 1}/${last + 1}  ${keysOf()[0]}:CONTINUE`);
  }

  function drawScorers(L) {
    drawTextC(L, 'TOP SCORERS', 6, W, { scale: 2 });
    const list = topScorers(cs.cup, 14);
    if (!list.length) drawTextC(L, 'NO GOALS YET', 100, G);
    drawText(L, 'PLAYER', 60, 30, G, { shadow: -1 }); drawTextR(L, 'GOALS', 279, 30, G, { shadow: -1 });
    list.forEach((s, i) => {
      const y = 42 + 12 * i, ink = isUser(s.code) ? U()[0] : W;
      drawTextR(L, `${i + 1}.`, 52, y, G);
      drawText(L, s.name.slice(0, 18), 60, y, ink);
      drawText(L, s.code, 180, y, ink);
      drawTextR(L, String(s.goals), 279, y, ink);
    });
    drawItems(L, items('cupscorers'));
    hintLine(L, `${keysOf()[1]}:BACK`);
  }

  /** U15: SQUAD STATUS — the user's squad with form (arrows), fitness (100 − fatigue %) and injuries. */
  function drawSquad(L) {
    const cup = cs.cup, team = list().find((t) => t.code === cup.user);
    drawTextC(L, 'SQUAD STATUS', 6, W, { scale: 2 });
    if (!team) { drawItems(L, items('cupsquad')); return; }
    setCupSquad(cup, team);
    const ct = applyCupCondition(cup, team), ps = ct.players.slice().sort((a, b) => a.num - b.num);
    const ARW = { '-2': '▼▼', '-1': '▼', 0: '-', 1: '▲', 2: '▲▲' };
    const n = ps.length, dy = n > 20 ? 8 : 9, y0 = 26;
    drawText(L, 'NO', 14, y0, G, { shadow: -1 }); drawText(L, 'NAME', 34, y0, G, { shadow: -1 }); drawText(L, 'POS', 150, y0, G, { shadow: -1 });
    drawText(L, 'FORM', 178, y0, G, { shadow: -1 }); drawText(L, 'FIT', 226, y0, G, { shadow: -1 }); drawText(L, 'STATUS', 258, y0, G, { shadow: -1 });
    ps.forEach((p, i) => {
      const y = y0 + 10 + dy * i, inj = p.cupInj > 0, fit = Math.round(100 * (1 - (p.cupFat || 0)));
      const ink = inj ? G : p.starter ? W : G;
      drawTextR(L, String(p.num), 26, y, ink);
      drawText(L, asciiName(p.shortAscii || p.short || p.name).slice(0, 18), 34, y, ink);
      drawText(L, String(p.pos || ''), 150, y, G);
      const f = p.cupForm | 0;
      drawText(L, ARW[f], 182, y, f > 0 ? U()[0] : f < 0 ? R : G);
      drawTextR(L, `${fit}%`, 248, y, fit < 70 ? R : fit < 85 ? U()[0] : W);
      if (inj) drawText(L, outText(p.cupInj, p.cupSus), 258, y, R);
    });
    drawItems(L, items('cupsquad'));
    hintLine(L, `${keysOf()[1]}:BACK  FORM ▲ GOOD ▼ POOR  FIT = FRESHNESS`);
  }

  function drawHub(L) {
    const cup = cs.cup;
    if (!cup) return;
    drawTextC(L, 'INTERNATIONAL CUP', 6, W, { scale: 2 });
    const status = cupStatus(cup), stage = cupStage(cup), mt = nextUserMatch(cup);
    if (status === 'playing' && mt) {
      drawTextC(L, stage.title, 28, U()[0]);
      const a = mt.home, b = mt.away;
      drawText(L, a, 160 - 30 - 36, 42, inkOf(a), { scale: 2 });
      drawTextC(L, 'VS', 46, R);
      drawText(L, b, 160 + 30, 42, inkOf(b), { scale: 2 });
      drawTextC(L, `${tname(a)} - ${tname(b)}`.slice(0, 50), 62, G);
      if (!(cs.note && m.t - cs.noteT < 180)) {
        // U11: the fixture's pitch + weather (random per fixture, conditions.cupConditions)
        const cl = mt.cond ? condLabel(mt.cond) : '';
        const base = mt.knockout ? (cl ? 'KO: EXTRA TIME + PENS' : 'KNOCKOUT: EXTRA TIME + PENALTIES') : `GROUP ${GROUP_LETTERS[mt.group]}`;
        // U15: news of the last match (injuries, form) take the line every other 2 s
        const news = cup.news || [];
        if (news.length && (m.t % 240) >= 120) drawTextC(L, news[((m.t / 240) | 0) % news.length].slice(0, 52), 74, R);
        else drawTextC(L, cl ? `${base} - ${cl}`.slice(0, 52) : base, 74, G);
      }
    } else {
      drawTextC(L, 'ELIMINATED', 28, R, { scale: 2 });
      const where = cup.out === 'G3' ? 'OUT IN THE GROUP STAGE' : `OUT IN THE ${ROUND_TITLES[cup.out] || ''}`;
      drawTextC(L, where, 50, G);
      drawTextC(L, cup.finished ? `CHAMPIONS: ${tname(cup.champion)}` : 'THE CUP GOES ON WITHOUT YOU', 64, cup.finished ? U()[0] : G);
    }
    drawItems(L, items('cuphub'));
    // bottom panel: the user's group table (group stage) or the user's knockout path
    const y0 = 186;
    panel(L, 40, y0 - 6, 279, 236);
    if (!cup.finished && stage && !stage.ko) drawTable(L, groupOf(cup, cup.user), 90, y0, 140);
    else {
      drawTextC(L, 'YOUR CUP', y0, W);
      const mine = [];
      for (const r of cup.rounds) for (const f of r.fixtures) if ((f.home === cup.user || f.away === cup.user) && f.res) mine.push([r, f]);
      mine.slice(-4).forEach(([r, f], i) => {
        const w = winnerOf(f);
        const ink = !r.ko ? W : w === cup.user ? W : G;
        drawText(L, ROUND_SHORT[r.key], 54, y0 + 11 + 10 * i, G);
        drawText(L, resultLine(f, true), 96, y0 + 11 + 10 * i, ink);
      });
    }
    if (cs.net) {
      const n = cs.net;
      const line = n.role === 'guest' ? 'ONLINE CO-OP: THE HOST STARTS THE MATCH'
        : n.connected ? `ONLINE CO-OP ${n.room.code ? `${formatCode(n.room.code)} ` : ''}- CONNECTED` : 'ONLINE CO-OP: WAITING FOR FRIEND';
      drawTextC(L, line, HUB_NET_Y, U()[1]);
    }
    // notes (save failed, friend left) take the line under the teams for 3 s
    if (cs.note && m.t - cs.noteT < 180) drawTextC(L, cs.note, 74, R);
    const k = keysOf(); hintLine(L, `${k[0]}:OK  ${k[1]}:${cs.net ? 'LEAVE' : 'BACK'}`);
  }

  function drawChamp(L) {
    const cup = cs.cup;
    // confetti: deterministic pixels falling (hash of index and menu tick)
    for (let i = 0; i < 90; i++) {
      const h = Math.imul(i + 1, 2654435761) >>> 0;
      const x = h % 320, y = ((h >>> 9) % 256 + ((m.t * (1 + (h >>> 20) % 3)) >> 1)) % 256;
      const ink = [U()[0], U()[1], R, W][(h >>> 4) & 3];
      fillRect(L, x, y, x + 1, y + 1, ink);
    }
    const pulse = (m.t % 40) < 30;
    drawTextC(L, 'CHAMPIONS!', 22, pulse ? U()[0] : W, { scale: 3 });
    drawTextC(L, tname(cup.user), 56, W, { scale: 2 });
    drawTextC(L, 'INTERNATIONAL CUP WINNERS', 78, G);
    // the trophy: cup, handles, stem, base (pixel shapes in P1 yellow)
    const Y = U()[0], cx = 160;
    fillRect(L, cx - 16, 96, cx + 15, 99, Y);
    fillRect(L, cx - 14, 100, cx + 13, 116, Y);
    fillRect(L, cx - 10, 117, cx + 9, 122, Y);
    fillRect(L, cx - 4, 123, cx + 3, 134, Y);
    fillRect(L, cx - 12, 135, cx + 11, 140, Y);
    fillRect(L, cx - 15, 141, cx + 14, 146, W);
    strokeRect(L, cx - 23, 101, cx - 17, 111, Y); strokeRect(L, cx + 16, 101, cx + 22, 111, Y);
    fillRect(L, cx - 9, 102, cx - 8, 114, W);   // highlight
    const f = cup.rounds[cup.rounds.length - 1]?.fixtures[0];
    if (f?.res) drawTextC(L, `FINAL: ${resultLine(f, true)}`, 156, W);
    const top = topScorers(cup, 1)[0];
    if (top) drawTextC(L, `TOP SCORER: ${top.name} (${top.code}) ${top.goals}`.slice(0, 50), 167, G);
    drawItems(L, items('cupchamp'));
  }

  function drawEntry(L) {
    drawTextC(L, 'INTERNATIONAL CUP', 24, W, { scale: 2 });
    drawTextC(L, '32 NATIONS - 8 GROUPS - ONE CHAMPION', 50, G);
    const s = cs.saved;
    if (s) {
      panel(L, 60, 70, 259, 106);
      drawTextC(L, 'SAVED CUP', 76, W);
      const st = cupStage(s);
      drawTextC(L, `${s.teams[s.user]?.name || s.user}`.slice(0, 30), 86, U()[0]);
      drawTextC(L, s.status === 'champion' ? 'CHAMPIONS!' : s.status === 'eliminated' ? 'ELIMINATED' : st?.title || '', 96, G);
    }
    drawItems(L, items('cup'));
    const k = keysOf(); hintLine(L, `${k[0]}:OK  ${k[1]}:BACK`);
  }

  function drawMode(L) {
    drawTextC(L, 'INTERNATIONAL CUP', 24, W, { scale: 2 });
    drawTextC(L, 'NEW CUP: PLAYERS', 56, U()[0]);
    drawTextC(L, 'CO-OP: BOTH PLAY YOUR NATION VS THE CPU', 70, G);
    drawItems(L, items('cupmode'));
    const k = keysOf(); hintLine(L, `${k[0]}:OK  ${k[1]}:BACK`);
  }
  function drawWait(L) {
    drawTextC(L, 'INTERNATIONAL CUP', 24, W, { scale: 2 });
    panel(L, 40, 80, 279, 150);
    drawTextC(L, 'ONLINE CO-OP', 94, U()[1]);
    drawTextC(L, cs.waitText || '', 114, cs.net ? W : R);
    if (cs.net && (m.t % 60) < 40) drawTextC(L, '...', 130, G);
    drawItems(L, items('cupwait'));
    hintLine(L, `${keysOf()[1]}:BACK`);
  }

  function drawPick(L) {
    drawTextC(L, 'CHOOSE YOUR NATION', 6, W, { scale: 2 });
    if (cs.newMode !== 1) drawTextC(L, cs.newMode === 2 ? '2 PLAYERS CO-OP' : 'ONLINE CO-OP', 22, U()[1]);
    const n = pickCount();
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const k = (r + cs.scroll) * COLS + c;
      if (k >= n) continue;
      const x = GX + CW * c, y = GY + RH * r, sel = k === cs.pick;
      const code = k === 0 ? 'RND' : teams()[k - 1].code;
      if (sel) strokeRect(L, x - 4, y - 3, x + 38, y + 9, (m.t % 30) < 20 ? R : W);
      const tier = k === 0 ? 0 : teams()[k - 1].tier || 3;
      drawText(L, code, x, y, sel ? W : G);
      // tier pips (1 = 3 pips)
      for (let p = 0; p < 4 - tier && k > 0; p++) fillRect(L, x + 21 + 4 * p, y + 3, x + 22 + 4 * p, y + 4, sel ? U()[0] : G);
    }
    // scroll marks
    const rows = Math.ceil(n / COLS);
    if (cs.scroll > 0) drawText(L, '▲', 304, GY, W);
    if (cs.scroll + ROWS < rows) drawText(L, '▼', 304, GY + RH * (ROWS - 1), W);
    // detail panel (the kit figures render under it: zoom windows in the right part)
    panel(L, 8, 152, 311, 236);
    const zoom = L.zoom;
    L.zoomN = 0;
    if (cs.pick === 0) {
      drawText(L, 'RANDOM', 16, 158, W, { scale: 2 });
      drawText(L, 'A NATION PICKED FOR YOU', 16, 178, G);
      drawText(L, 'BY THE LUCK OF THE DRAW', 16, 188, G);
    } else {
      const t = teams()[cs.pick - 1], rt = teamRating(t);
      drawText(L, asciiName(t.name).slice(0, 18), 16, 158, W, { scale: 2 });
      drawText(L, REGION_NAMES[t.region] || '', 16, 176, G);
      const pips = Math.max(1, 6 - (t.tier || 3));
      for (let k = 0; k < 5; k++) fillRect(L, 16 + 9 * k, 188, 21 + 9 * k, 192, k < pips ? U()[0] : G);
      [['ATT', rt.att], ['MID', rt.mid], ['DEF', rt.def], ['GK', rt.gk]].forEach(([lab, v], i) => {
        const x = 16 + 92 * (i % 2), y = 200 + 11 * (i >> 1);
        drawText(L, lab, x, y, G);
        fillRect(L, x + 24, y + 1, x + 24 + 50, y + 5, IDX.BLACK);
        fillRect(L, x + 24, y + 1, x + 24 + Math.round(v * 5), y + 5, v >= 7 ? U()[0] : W);
      });
      // kit figures (home / away), the real renderer zoomed ×2 (as the team select)
      const figs = t.kits?.away ? 2 : 1;
      for (let s = 0; s < figs; s++) {
        const zx = 200 + 54 * s, zy = 160;
        fillRect(L, zx, zy, zx + 41, zy + 37, -1);
        const b = s * 7, src = env.figureSrc?.(s);
        zoom[b] = zx + L.ox; zoom[b + 1] = zy + L.oy; zoom[b + 2] = 42; zoom[b + 3] = 38;
        zoom[b + 4] = src ? src[0] : zx + L.ox; zoom[b + 5] = src ? src[1] : zy + L.oy; zoom[b + 6] = 2;
        L.zoomN = s + 1;
        drawTextC(L, s ? 'AWAY' : 'HOME', 222, G, { shadow: -1 }, zx + 21);
      }
    }
    hintLine(L, `◀▶▲▼ NATION  ${keysOf()[0]}:PICK  ${keysOf()[1]}:BACK`);
  }

  function draw(L) {
    switch (m.screen) {
      case 'cup': drawEntry(L); break;
      case 'cupmode': drawMode(L); break;
      case 'cupwait': drawWait(L); break;
      case 'cupteam': drawPick(L); break;
      case 'cupdraw': if (cs.cup) drawDraw(L); break;
      case 'cuphub': drawHub(L); break;
      case 'cupgroups': if (cs.cup) drawGroups(L); break;
      case 'cupbracket': if (cs.cup) drawBracket(L); break;
      case 'cupresults': if (cs.cup) drawResults(L); break;
      case 'cupscorers': if (cs.cup) drawScorers(L); break;
      case 'cupsquad': if (cs.cup) drawSquad(L); break;
      case 'cupchamp': if (cs.cup) drawChamp(L); break;
      default: break;
    }
  }

  return Object.assign(cs, {
    has, items, handle, draw, open, record, hub, showResults, afterRound, openPick, openMode, newCup, online, leaveOnline,
    /** Online guest of a CUP co-op room (the hub is the host's cup, never saved here). */
    isGuest: () => guest(),
    /** The scene's full-time CONTINUE: the round's results, then the hub / champions. */
    continueAfterMatch() { if (cs.cup) afterRound(); else to('play'); },
    /** U21 G2: what the v2 screens (view/cup-ui/*) use; the same state and actions as the legacy screens. */
    v2: {
      teams, guest, hosting, save, to, hub, showResults, openPick, openMode, newCup, leaveOnline, hostOnline, note,
      pickCount, pickCode, isUser, tname,
      clearFigures: () => env.actions('figures', []),
      touchOnly: () => !!env.touchOnly?.(),
      mainMenu: () => env.actions('mainMenu'),
      /** Fire the legacy menu item `label` of `screen` (exact label, or a prefix with `*`): true when it ran. */
      fire(screen, label) {
        const its = items(screen) || [];
        const it = its.find((i) => (label.endsWith('*') ? i.label.startsWith(label.slice(0, -1)) : i.label === label));
        if (!it || it.disabled) return false;
        it.fire(); return true;
      },
      item(screen, label) { return (items(screen) || []).find((i) => (label.endsWith('*') ? i.label.startsWith(label.slice(0, -1)) : i.label === label)) || null; },
      REGION_NAMES,
    },
  });
}
