// menus-ui/online.js — U21 G1: the v2 online room screens over menus.js `room` state.
// CREATE: the room code big in a well, the share link + COPY LINK (toast), MODE TEAM / PLAYER
// (menus.js toggleSolo), the live status (waiting dots, connected, errors), CANCEL.
// JOIN: five code boxes in one text region (type, paste, Backspace; pad: ▲▼ symbol, ▶ next,
// ◀ delete — the legacy handlers through menus.handle), PASTE (clipboard), JOIN.
// LEFT: the other side quit — score, MAIN MENU.

import { C, chrome, menuHints, centreX, T, TR, TC, tw, fit, fillRect, strokeRect, NS } from './common.js';
import { pane } from '../../ui/kit.js';
import { button, tabs } from '../../ui/widgets.js';

export function createRoomScreens(m, api, fm) {
  const room = api.room;
  const sig = () => `${room.code},${room.status},${room.statusInk},${room.connected},${room.joining},${room.solo},${room.entry},${room.pending},${m.t - room.copiedT < 60},${(m.t >> 4) & 3}`;

  // ---------------------------------------------------------------- CREATE
  const create = { id: 'create', ui: null, sig, event: () => false };
  create.draw = (ui, uctx) => {
    create.ui = ui;
    const L = ui.layer, compact = uctx.mode === 'compact';
    const rect = chrome(ui, uctx, { crumbs: ['PLAY', room.cup ? 'CUP CO-OP ROOM' : room.coop ? 'CO-OP ROOM' : 'ONLINE ROOM'], back: () => m.handle({ type: 'back' }), hints: menuHints() });
    fm.sync(ui, 'create', 'oc:', 'oc:copy');
    const [x0, x1] = centreX(rect, compact ? 440 : 470, 8);
    const top = rect.y0 + (compact ? 6 : 16), bot = Math.min(rect.y1 - 6, top + (compact ? 230 : 300));
    pane(L, x0, top, x1, bot, { title: room.cup ? 'CUP CO-OP ROOM CODE' : room.coop ? 'CO-OP ROOM CODE' : 'ROOM CODE', right: 'SEND IT TO A FRIEND' });
    const cx = (x0 + x1) >> 1;
    let y = top + (compact ? 18 : 24);
    const wellH = compact ? 34 : 44;
    fillRect(L, x0 + 40, y, x1 - 40, y + wellH, C.K); strokeRect(L, x0 + 39, y - 1, x1 - 39, y + wellH + 1, C.HI);
    if (room.code) TC(L, api.formatCode(room.code), cx + 2, y + ((wellH - 7 * (compact ? 3 : 4)) >> 1), C.Y, { scale: compact ? 3 : 4, shadow: -1 });
    else TC(L, '.....'.slice(0, 1 + ((m.t >> 4) % 5)), cx, y + (wellH >> 1) - 6, C.GR, { scale: 2, shadow: -1 });
    y += wellH + (compact ? 8 : 12);
    if (room.cup) { TC(L, 'YOUR FRIEND: PLAY > JOIN ONLINE ROOM', cx, y, C.GR); y += 12; }
    const link = room.code ? api.joinLink(room.code) : '';
    T(L, 'SHARE LINK', x0 + 12, y, C.GR);
    fillRect(L, x0 + 10, y + 10, x1 - 10, y + 22, C.LO);
    T(L, fit(link || 'CREATING THE ROOM...', x1 - x0 - 30), x0 + 14, y + 13, link ? C.W : C.GR, NS);
    y += 28;
    const copied = m.t - room.copiedT < 60;
    button(ui, 'oc:copy', x0 + 12, y, copied ? 'COPIED ✓' : 'COPY LINK', {
      w: 96, kind: 'primary', disabled: !room.code, group: 'oc',
      fire: () => { if (m.screen !== 'create') return; api.copyLink(); ui.toast({ kind: 'done', lines: ['LINK COPIED', { s: 'PASTE IT IN A MESSAGE TO YOUR FRIEND', ink: C.GR }] }); },
      tip: ['COPY THE LINK TO THE CLIPBOARD', { s: 'YOUR FRIEND OPENS IT TO JOIN', ink: C.GR }],
    });
    if (!room.cup) {
      T(L, 'MODE', x0 + 130, y + 3, C.GR);
      tabs(ui, 'oc:mode', x0 + 162, y, ['TEAM', 'PLAYER'], room.solo ? 1 : 0, (i) => { if (m.screen === 'create' && (i === 1) !== !!room.solo) api.toggleSolo(); }, {
        h: 12, group: 'oc', tips: [['TEAM: EACH OF YOU PLAYS A WHOLE TEAM'], ['PLAYER: EACH OF YOU IS ONE FOOTBALLER']],
      });
    }
    y += compact ? 22 : 30;
    // status
    let st = room.status || '';
    if (st === 'WAITING FOR FRIEND') st += '...'.slice(0, (m.t >> 4) % 4);
    const ink = room.statusInk === api.U()[0] ? C.Y : room.statusInk === 9 ? C.R : C.W;
    fillRect(L, x0 + 10, y - 3, x1 - 10, y + 10, C.LO);
    TC(L, st, cx, y, ink);
    button(ui, 'oc:cancel', x1 - 12 - 70, bot - 19, 'CANCEL', { w: 70, group: 'oc2', fire: () => m.handle({ type: 'back' }), tip: ['CLOSE THE ROOM'] });
    T(L, fit(room.solo ? 'PLAYER MODE: PICK YOUR FOOTBALLER AFTER THE TEAMS' : 'THE MATCH STARTS WHEN BOTH TEAMS ARE READY', x1 - x0 - 110), x0 + 12, bot - 15, C.GR);
  };

  // ---------------------------------------------------------------- JOIN
  const join = { id: 'join', ui: null, sig, event: () => false };
  const codeKey = (ev) => {
    // pad entry (legacy): ▲▼ cycles the pending symbol, ▶ commits it, ◀ deletes
    const t = ev.type;
    if (t === 'up' || t === 'down') { if (room.entry.length >= api.CODE_LEN) return false; m.handle(ev); return true; }
    if (t === 'right') { if (room.pending == null) return false; m.handle(ev); return true; }
    if (t === 'left') { if (!room.entry.length) return false; m.handle(ev); return true; }
    return false;
  };
  join.draw = (ui, uctx) => {
    join.ui = ui;
    const L = ui.layer, compact = uctx.mode === 'compact';
    const rect = chrome(ui, uctx, {
      crumbs: ['PLAY', 'JOIN ONLINE ROOM'], back: () => m.handle({ type: 'back', code: 'Escape' }),
      hints: menuHints({ key: [['A-Z 2-9', 'TYPE'], ['CTRL+V', 'PASTE']], pad: [['▲▼', 'SYMBOL', 'pad'], ['▶', 'NEXT', 'pad']] }),
    });
    fm.sync(ui, 'join', 'oj:', 'oj:code');
    const [x0, x1] = centreX(rect, compact ? 440 : 470, 8);
    const top = rect.y0 + (compact ? 6 : 16), bot = Math.min(rect.y1 - 6, top + (compact ? 220 : 280));
    pane(L, x0, top, x1, bot, { title: 'ENTER THE ROOM CODE', right: 'FROM YOUR FRIEND' });
    const cx = (x0 + x1) >> 1;
    let y = top + (compact ? 20 : 28);
    const bw = compact ? 30 : 38, bh = compact ? 36 : 46, gap = compact ? 6 : 8, dash = 12;
    const total = 5 * bw + 4 * gap + dash;
    const bx0 = cx - (total >> 1);
    const st = ui.region('oj:code', bx0 - 4, y - 4, bx0 + total + 4, y + bh + 4, {
      group: 'oj', ring: 'box', key: codeKey,
      text: {
        onChar: (ch) => m.handle({ type: 'char', ch }),
        onPaste: (s) => m.handle({ type: 'paste', text: s }),
        onBack: () => m.handle({ type: 'back', code: 'Backspace' }),
      },
      fire: () => { if (room.entry.length >= api.CODE_LEN) api.joinRoom(); },
      tip: ['TYPE THE 5 SYMBOLS, OR PASTE THE LINK', { s: 'LETTERS A-Z (NO I, O) AND 2-9', ink: C.GR }],
      help: 'TYPE OR PASTE THE CODE - BACKSPACE DELETES', cursor: 'hand',
    });
    for (let i = 0; i < api.CODE_LEN; i++) {
      const x = bx0 + i * (bw + gap) + (i >= 3 ? dash : 0), cur = i === room.entry.length;
      fillRect(L, x, y, x + bw - 1, y + bh - 1, C.K);
      strokeRect(L, x, y, x + bw - 1, y + bh - 1, cur && st.focus ? C.Y : room.entry[i] ? C.W : C.HI);
      const ch = room.entry[i] || (cur && room.pending != null ? api.CODE_ALPHABET[room.pending] : '');
      if (ch) TC(L, ch, x + (bw >> 1) + 1, y + ((bh - 7 * (compact ? 3 : 4)) >> 1), cur ? C.GR : C.W, { scale: compact ? 3 : 4, shadow: -1 });
      if (cur && st.focus && ((ui.tick >> 4) & 1) === 0) fillRect(L, x + 4, y + bh - 6, x + bw - 5, y + bh - 4, C.Y);
    }
    fillRect(L, bx0 + 3 * bw + 2 * gap + 3, y + (bh >> 1), bx0 + 3 * bw + 2 * gap + dash + gap - 4, y + (bh >> 1) + 1, C.W);
    y += bh + (compact ? 12 : 18);
    let bx = cx - 110;
    const paste = globalThis.navigator?.clipboard?.readText ? () => {
      globalThis.navigator.clipboard.readText().then((s) => { if (m.screen === 'join') { m.handle({ type: 'paste', text: s }); if (join.ui) join.ui.dirty = true; } }).catch(() => { join.ui?.toast({ kind: 'bad', lines: ['NO ACCESS TO THE CLIPBOARD', { s: 'PRESS CTRL+V INSTEAD', ink: C.GR }] }); });
    } : null;
    bx += button(ui, 'oj:paste', bx, y, 'PASTE', { w: 70, group: 'oj', disabled: !paste || room.joining, fire: paste, tip: ['PASTE THE CODE OR THE LINK', { s: 'FROM THE CLIPBOARD', ink: C.GR }] }) + 8;
    bx += button(ui, 'oj:clear', bx, y, 'CLEAR', { w: 62, group: 'oj', disabled: !room.entry.length || room.joining, fire: () => { while (room.entry.length) m.handle({ type: 'back', code: 'Backspace' }); room.pending = null; } }) + 8;
    button(ui, 'oj:join', bx, y, room.joining ? 'JOINING...' : 'JOIN  ▶', {
      w: 84, kind: 'primary', group: 'oj', disabled: room.entry.length < api.CODE_LEN || room.joining, fire: () => { if (m.screen === 'join') api.joinRoom(); },
      tip: room.entry.length < api.CODE_LEN ? ['THE CODE HAS 5 SYMBOLS'] : ['JOIN THE ROOM'],
    });
    y += compact ? 24 : 32;
    if (room.status) {
      const ink = room.statusInk === api.U()[0] ? C.Y : room.statusInk === 9 ? C.R : C.W;
      fillRect(L, x0 + 10, y - 3, x1 - 10, y + 10, C.LO); TC(L, room.status, cx, y, ink);
    }
    T(L, fit('OR OPEN THE LINK YOUR FRIEND SENT: IT JOINS BY ITSELF', x1 - x0 - 24), x0 + 12, bot - 14, C.GR);
    void TR; void tw;
  };

  // ---------------------------------------------------------------- LEFT
  const left = { id: 'left', ui: null, event: () => false };
  left.draw = (ui, uctx) => {
    left.ui = ui;
    const L = ui.layer, compact = uctx.mode === 'compact';
    const rect = chrome(ui, uctx, { crumbs: ['ONLINE'], hints: menuHints() });
    fm.sync(ui, 'left', 'ol:', 'ol:menu');
    const [x0, x1] = centreX(rect, 320, 8);
    const midY = (rect.y0 + rect.y1) >> 1;
    const top = midY - (compact ? 50 : 60), bot = midY + (compact ? 50 : 60);
    pane(L, x0, top, x1, bot, { title: 'MATCH ABANDONED', border: C.R });
    const cx = (x0 + x1) >> 1;
    TC(L, m.leftWhy === 'host-left' ? 'HOST LEFT' : 'OPPONENT LEFT', cx, top + 22, C.W, { scale: 2 });
    const st = api.env.state?.(), h = api.env.hud?.();
    if (st && h) TC(L, h.scoreText(st), cx, top + 46, C.GR);
    TC(L, 'THE CONNECTION IS CLOSED', cx, top + 58, C.GR);
    button(ui, 'ol:menu', cx - 50, bot - 22, 'MAIN MENU', { w: 100, kind: 'primary', group: 'ol', fire: () => api.env.actions('mainMenu') });
  };

  return { create, join, left };
}
