// cup-ui/editor.js — U21 G2: the v2 TEAM EDITOR over view/team-editor.js state (ed, ed.v2):
//   list   — YOUR TEAMS table (kit chip, code, name, players, year, source; sort; row menu EDIT /
//            EXPORT JSON / EXPORT CSV / DELETE…) + NEW TEAM pane (IMPORT FROM WIKIPEDIA, PASTE).
//            DELETE asks with a modal. CTRL+V anywhere pastes a team (as the legacy screen).
//   import — PAGE text box (link or title; pasting a link fetches at once), LANGUAGE and YEAR
//            steppers, FETCH; PASTE box for a CSV / team JSON (READ button for typed text).
//   pick   — the squads found on the page (table); FIRE = edit that squad.
//   edit   — CODE / NAME text boxes, FORMATION stepper, 4 kit colours (stepper + colour menu),
//            kit preview; player table (sortable) + player pane (NAME / SHORT text boxes,
//            NUMBER / POSITION steppers, STARTER toggle, 10 attribute steppers with bars);
//            SAVE / EXPORT JSON / EXPORT CSV / BACK. BACK with changes and SAVE over a team with
//            the same code ask with modals.
// Messages (ed.msg) become toasts (+ an inline line on the import page).

import { r100 } from '../../r100.js';   // U65: ratings shown 1-100
import { pane, attrBar, figure, badge } from '../../ui/kit.js';
import { button, stepper, table, textBox, sortRows, link } from '../../ui/widgets.js';
import { hexToRgb } from '../../../engine/math/oklab.js';
import { nearestUI } from '../../ui/palette.js';
import { C, T, tw, fit, fillRect, strokeRect, plainFrame, kitInks, kitFigure, kitChip, answerLine, ICON } from './common.js';

const HINTS_EDIT = {
  key: [['ENTER', 'EDIT'], ['ESC', 'BACK'], ['TAB', 'PANEL'], ['P', 'SAVE']],
  pad: [['A', 'EDIT', 'pad'], ['B', 'BACK', 'pad'], ['X', 'MENU', 'pad'], ['START', 'SAVE', 'pad']],
  mouse: [['CLICK', 'SELECT', 'mouse'], ['R-CLICK', 'MENU', 'mouse'], ['WHEEL', 'SCROLL', 'mouse']],
  touch: [['TAP', 'SELECT', 'touch'], ['HOLD', 'MENU', 'touch']],
};
const HINTS_LIST = {
  key: [['ENTER', 'OK'], ['ESC', 'BACK'], ['CTRL+V', 'PASTE TEAM'], ['TAB', 'PANEL']],
  pad: [['A', 'OK', 'pad'], ['B', 'BACK', 'pad'], ['X', 'MENU', 'pad']],
  mouse: [['CLICK', 'SELECT', 'mouse'], ['R-CLICK', 'MENU', 'mouse'], ['CTRL+V', 'PASTE TEAM', 'mouse']],
  touch: [['TAP', 'SELECT', 'touch'], ['HOLD', 'MENU', 'touch']],
};

export function createEditorUi(getEd) {
  const st = {
    listSel: 0, sort: { key: null, dir: 1 }, psort: { key: null, dir: 1 }, pasteBuf: '', lastStatus: null, lastT: null,
    textWas: false, full: false, mode: null,
  };
  const ED = () => getEd();
  const V = () => ED().v2;

  // ---------------------------------------------------------------- shared
  function statusToasts(ui) {
    const ed = ED();
    if (!ed.status) { st.lastStatus = ''; return; }
    if (ed.status === st.lastStatus && ed.statusT === st.lastT) return;
    const first = st.lastStatus === null;
    st.lastStatus = ed.status; st.lastT = ed.statusT;
    if (first) return;
    const ink = ed.statusInk;
    ui.toast({ kind: ink === C.R ? 'bad' : ink === C.Y ? 'done' : 'info', lines: splitLine(ed.status) });
  }
  function splitLine(s) {
    if (s.length <= 34) return [s];
    const i = s.lastIndexOf(' ', 34);
    return [s.slice(0, i > 0 ? i : 34), { s: s.slice(i > 0 ? i + 1 : 34), ink: C.GR }];
  }
  /** The OS keyboard in "full" mode (any printable char, case kept) while a text box has the focus. */
  function textMode(ui, uctx) {
    const tf = !!ui.textFocus;
    if (tf && st.textWas && !st.full) { uctx.env?.textEntry?.(true, { full: true }); st.full = true; }
    if (!tf) st.full = false;
    if (tf && !st.textWas) ui.dirty = true;   // next frame: after the scene's own textEntry(true)
    st.textWas = tf;
  }
  const teamInks = (t) => kitInks(t?.kits?.home);

  // ---------------------------------------------------------------- list
  function drawList(ui, uctx, r) {
    const L = ui.layer, v = V(), compact = uctx.mode === 'compact';
    const X0 = r.x0 + 4, X1 = r.x1 - 4, Y0 = r.y0 + 4, Y1 = r.y1 - 3;
    const lw = compact ? 170 : 210, LX1 = X0 + lw;
    // NEW TEAM pane
    pane(L, X0, Y0, LX1, Y1, { title: 'NEW TEAM' });
    let y = Y0 + 16;
    const bw = lw - 12;
    button(ui, 'ed:import', X0 + 6, y, 'IMPORT FROM WIKIPEDIA', { w: bw, kind: 'primary', group: 'new', icon: ICON.search, fire: () => v.openImport(), help: 'A NATIONAL TEAM OR TOURNAMENT SQUADS PAGE', ring: 'box' }); y += 19;
    button(ui, 'ed:paste', X0 + 6, y, 'PASTE A CSV OR JSON', { w: bw, group: 'new', fire: () => { v.openImport(); ui.focus('ed:pastebox'); }, help: 'A SQUAD COPIED AS CSV (NUM,NAME,POS,AGE,CAPS,GOALS,CLUB) OR A TEAM JSON', ring: 'box' }); y += 22;
    const info = ['REAL SQUADS FROM WIKIPEDIA,', 'OR YOUR OWN.', '', 'IMPORTED NAMES STAY ON THIS', 'DEVICE.', '', 'TRANSFERMARKT CANNOT BE READ', 'BY THE GAME: COPY ITS SQUAD', 'BY HAND AS CSV AND PASTE IT', '(NUM,NAME,POS,AGE,CAPS,', 'GOALS,CLUB).', '', 'CTRL+V ON THIS PAGE PASTES', 'A TEAM.'];
    for (const s of info) { if (y + 8 > Y1 - 20) break; T(L, s, X0 + 6, y, s.startsWith('CTRL') || s === 'A TEAM.' ? C.CY : C.GR); y += 9; }
    button(ui, 'ed:back', X0 + 6, Y1 - 18, 'BACK', { w: 60, group: 'new', fire: () => v.back(), help: 'BACK TO PLAY', ring: 'box' });
    // YOUR TEAMS
    const RX0 = LX1 + 6;
    const all = v.customs().map((t, i) => ({ i, t, code: v.u(t.code).slice(0, 3), name: v.u(t.name), n: t.players?.length || 0, year: t.year || '', src: t.source?.title ? `${v.u(t.source.lang || '')} WIKI` : t.source ? 'PASTE' : '' }));
    const cols = [
      { key: 'kit', label: '', w: 12 },
      { key: 'code', label: 'CODE', w: 32, sort: 'asc' },
      { key: 'name', label: 'NAME', w: Math.max(80, X1 - RX0 - (compact ? 110 : 160)), sort: 'asc', ink: C.Y },
      { key: 'n', label: 'PL', w: 24, align: 'r', sort: 'desc', ink: C.GR, headTip: ['PLAYERS'] },
      { key: 'year', label: 'YEAR', w: 34, align: 'r', sort: 'desc', ink: C.GR },
      ...(compact ? [] : [{ key: 'src', label: 'FROM', w: 50, sort: 'asc', ink: C.GR }]),
    ];
    const rows = sortRows(all, cols, st.sort);
    st.listSel = Math.max(0, Math.min(rows.length - 1, st.listSel));
    const by = Y1 - 18;
    pane(L, RX0, Y0, X1, by - 5, { title: `YOUR TEAMS (${rows.length})`, right: 'IN CHOOSE TEAMS', rightInk: C.GR });
    const res = table(ui, 'ed:teams', [RX0, Y0 + 11, X1, by - 5], {
      frame: false, columns: cols, rows, rowKey: (x) => x.i, sort: st.sort, onSort: (k, d) => { st.sort = { key: k, dir: d }; },
      selected: rows.length ? st.listSel : -1, onSelect: (x, i) => { st.listSel = i; }, onFire: (x) => v.editTeam(x.i), group: 'teams',
      empty: 'NO TEAMS YET: IMPORT OR PASTE ONE',
      rowCtx: (x) => teamMenu(ui, x.i), rowHelp: () => 'CLICK: SELECT - AGAIN: EDIT - RIGHT CLICK: MENU',
      rowTip: (x) => [x.name, { s: `${x.n} PLAYERS${x.year ? ` - ${x.year}` : ''}`, ink: C.BR }, ...(x.t.source?.title ? [{ s: fit(v.u(x.t.source.title), 180), ink: C.BR }] : [])],
    });
    for (let k = 0; k < res.count; k++) {
      const x = rows[res.first + k], yy = Y0 + 11 + 13 + 2 + k * 9, [a, b] = teamInks(x.t);
      kitChip(L, RX0 + 6, yy, a, b);
    }
    const cur = rows[st.listSel];
    let bx = RX0;
    const off = !cur;
    bx += button(ui, 'ed:edit', bx, by, 'EDIT', { kind: 'primary', disabled: off, group: 'acts', fire: () => v.editTeam(cur.i), help: 'EDIT THE SELECTED TEAM' }) + 6;
    bx += button(ui, 'ed:json', bx, by, 'EXPORT JSON', { disabled: off, group: 'acts', fire: () => v.exportTeam(cur.t, 'json'), help: 'COPY + DOWNLOAD THE TEAM AS JSON' }) + 6;
    bx += button(ui, 'ed:csv', bx, by, 'EXPORT CSV', { disabled: off, group: 'acts', fire: () => v.exportTeam(cur.t, 'csv'), help: 'COPY + DOWNLOAD THE SQUAD AS CSV' }) + 6;
    button(ui, 'ed:del', bx, by, 'DELETE', { kind: 'danger', disabled: off, group: 'acts', fire: () => deleteModal(ui, cur.i), help: 'DELETE THE SELECTED TEAM (ASKS FIRST)' });
  }
  function teamMenu(ui, i) {
    const v = V(), t = v.customs()[i];
    return [
      { label: 'EDIT', run: () => v.editTeam(i) },
      { label: 'EXPORT JSON', run: () => v.exportTeam(t, 'json') },
      { label: 'EXPORT CSV', run: () => v.exportTeam(t, 'csv') },
      '-',
      { label: 'DELETE...', danger: true, run: () => deleteModal(ui, i) },
    ];
  }
  function deleteModal(ui, i) {
    const v = V(), t = v.customs()[i];
    if (!t) return;
    ui.modal({
      title: 'DELETE TEAM', danger: true,
      lines: [`DELETE ${fit(v.u(t.name), 160)}?`, { s: 'IT LEAVES CHOOSE TEAMS. EXPORT IT FIRST', ink: C.GR }, { s: 'IF YOU WANT TO KEEP A COPY.', ink: C.GR }],
      buttons: [{ label: 'DELETE', kind: 'danger', run: () => { v.deleteTeam(i); st.listSel = Math.max(0, st.listSel - 1); } }, { label: 'CANCEL', cancel: true }], def: 1,
    });
  }

  // ---------------------------------------------------------------- import
  function drawImport(ui, uctx, r) {
    const L = ui.layer, ed = ED(), v = V(), imp = ed.imp, compact = uctx.mode === 'compact';
    const X0 = r.x0 + 4, X1 = r.x1 - 4, Y0 = r.y0 + 4, Y1 = r.y1 - 3;
    const splitX = compact ? X1 : Math.round(X0 + (X1 - X0) * 0.6);
    const wy1 = compact ? Y0 + 118 : Y1 - 18;
    pane(L, X0, Y0, splitX, wy1, { title: 'IMPORT FROM WIKIPEDIA', right: 'ONE REQUEST', rightInk: C.GR });
    let y = Y0 + 15;
    T(L, 'NATIONAL TEAM OR TOURNAMENT SQUADS PAGE: A LINK OR A TITLE', X0 + 6, y, C.GR); y += 11;
    T(L, 'PAGE', X0 + 6, y + 3, C.W);
    const url = imp.url || '';
    const boxX0 = X0 + 40, boxX1 = splitX - 6;
    const maxCh = Math.max(8, ((boxX1 - boxX0 - 16) / 6) | 0);
    const shown = url.length > maxCh ? url.slice(-maxCh) : url;
    textBox(ui, 'ed:url', [boxX0, y, boxX1, y + 11], shown, {
      max: 300, group: 'imp', placeholder: 'EN.WIKIPEDIA.ORG/WIKI/...',
      onChar: (ch) => v.setText('url', (imp.url || '') + ch), onBack: () => v.setText('url', (imp.url || '').slice(0, -1)),
      onPaste: (s) => { v.setText('url', s.replace(/\s+/g, ' ').trim()); ed.fetchPage(); },
      tip: ['PAGE', { s: 'PASTE A WIKIPEDIA LINK (FETCHES AT ONCE)', ink: C.BR }, { s: 'OR TYPE A PAGE TITLE AND PRESS FETCH', ink: C.BR }],
      help: 'TYPE OR PASTE (CTRL+V) - ENTER: FETCH',
    });
    y += 15;
    T(L, 'E.G. EN.WIKIPEDIA.ORG/WIKI/1986_FIFA_WORLD_CUP_SQUADS', boxX0, y, C.HI); y += 13;
    T(L, 'LANGUAGE', X0 + 6, y + 3, C.GR);
    const LANGS = v.LANGS;
    const li = Math.max(0, LANGS.indexOf(imp.lang));
    stepper(ui, 'ed:lang', X0 + 66, y, imp.lang.toUpperCase(), { w: 30, group: 'imp', onDec: () => { imp.lang = LANGS[(li + LANGS.length - 1) % LANGS.length]; }, onInc: () => { imp.lang = LANGS[(li + 1) % LANGS.length]; },
      tip: ['LANGUAGE', { s: 'THE WIKIPEDIA EDITION (A LINK SETS IT)', ink: C.BR }] });
    const yx = X0 + 66 + 80;
    T(L, 'YEAR', yx, y + 3, C.GR);
    stepper(ui, 'ed:year', yx + 30, y, imp.year ? String(imp.year) : 'PAGE', { w: 34, group: 'imp',
      onDec: () => { imp.year = imp.year ? Math.max(1930, imp.year - 1) : 2026; }, onInc: () => { imp.year = imp.year ? Math.min(2030, imp.year + 1) : 2026; },
      tip: ['YEAR', { s: 'PAGE: THE YEAR FROM THE PAGE', ink: C.BR }, { s: 'A YEAR: AGES ON THAT YEAR', ink: C.BR }] });
    if (imp.year) link(ui, 'ed:yearclr', yx + 30 + 90, y + 3, 'FROM PAGE', { group: 'imp', fire: () => { imp.year = 0; }, help: 'TAKE THE YEAR FROM THE PAGE' });
    y += 20;
    const busy = v.busy;
    button(ui, 'ed:fetch', X0 + 6, y, busy ? `LOADING${'...'.slice(0, 1 + ((ui.tick >> 4) % 3))}` : 'FETCH', { w: 90, kind: 'primary', disabled: busy || !url.trim(), group: 'imp', fire: () => ed.fetchPage(), help: 'READ THE PAGE THROUGH THE WIKIPEDIA API', ring: 'box' });
    button(ui, 'ed:impback', X0 + 104, y, 'BACK', { w: 60, group: 'imp', fire: () => { ed.mode = 'list'; }, help: 'BACK TO YOUR TEAMS', ring: 'box' });
    y += 20;
    if (!compact) {
      T(L, 'STATS ARE ESTIMATED FROM POSITION, AGE, CAPS, GOALS', X0 + 6, y, C.GR); y += 9;
      T(L, 'AND CLUB: EDIT THEM AFTER THE IMPORT.', X0 + 6, y, C.GR); y += 14;
    }
    if (ed.status && (ed.t - (ed.statusT ?? 0) < 900 || busy)) answerLine(L, X0 + 6, Math.min(y, wy1 - 12), splitX - 6, ed.status, ed.statusInk === C.R ? C.R : ed.statusInk === C.Y ? C.Y : C.GR);
    // PASTE pane
    const px0 = compact ? X0 : splitX + 6, py0 = compact ? wy1 + 5 : Y0;
    pane(L, px0, py0, X1, Y1 - (compact ? 0 : 18), { title: 'OR PASTE A CSV / TEAM JSON' });
    let py = py0 + 15;
    if (!compact) {
      for (const s of ['COPY A SQUAD AS CSV:', 'NUM,NAME,POS,AGE,CAPS,GOALS,CLUB', 'OR A SQUAD TABLE / A TEAM JSON,', 'THEN CLICK THE BOX AND PRESS', 'CTRL+V (OR PASTE FROM THE', 'PHONE KEYBOARD).']) { T(L, s, px0 + 6, py, s.startsWith('NUM') ? C.CY : C.GR); py += 9; }
      py += 4;
    }
    const pb = st.pasteBuf;
    textBox(ui, 'ed:pastebox', [px0 + 6, py, X1 - 6, py + 11], pb.length > 40 ? pb.slice(-40) : pb, {
      max: 4000, group: 'paste', placeholder: 'CLICK HERE, THEN PASTE',
      onChar: (ch) => { st.pasteBuf = (st.pasteBuf + ch).slice(-4000); }, onBack: () => { st.pasteBuf = st.pasteBuf.slice(0, -1); },
      onPaste: (s) => { st.pasteBuf = ''; ed.pasted(s); },
      tip: ['PASTE BOX', { s: 'PASTE A CSV OR TEAM JSON HERE', ink: C.BR }], help: 'CTRL+V: PASTE AND READ IT - TYPED TEXT: PRESS READ',
    });
    py += 16;
    button(ui, 'ed:read', px0 + 6, py, 'READ', { group: 'paste', disabled: !st.pasteBuf.trim(), fire: () => { const s = st.pasteBuf; st.pasteBuf = ''; ed.pasted(s); }, help: 'READ THE TYPED TEXT AS A CSV' });
  }

  // ---------------------------------------------------------------- squads on the page
  function drawPick(ui, uctx, r) {
    const L = ui.layer, ed = ED(), v = V(), imp = ed.imp;
    const X0 = r.x0 + 4, X1 = r.x1 - 4, Y0 = r.y0 + 4, Y1 = r.y1 - 3;
    pane(L, X0, Y0, X1, Y1 - 20, { title: `PICK A SQUAD - ${imp.squads.length} SQUADS FOUND`, right: fit(v.u(imp.ref?.title || ''), 200) });
    const rows = imp.squads.map((q, i) => ({ i, h: v.u(q.heading || `SQUAD ${i + 1}`), n: q.n }));
    table(ui, 'ed:squads', [X0, Y0 + 11, X1, Y1 - 20], {
      frame: false, rows, rowKey: (x) => x.i, selected: imp.sel, onSelect: (x) => { imp.sel = x.i; }, onFire: (x) => { imp.sel = x.i; v.pickSquad(x.i); },
      columns: [{ key: 'h', label: 'SQUAD', w: X1 - X0 - 70 }, { key: 'n', label: 'PLAYERS', w: 52, align: 'r', ink: C.GR }],
      rowHelp: () => 'CLICK: SELECT - AGAIN OR ENTER: EDIT THIS SQUAD', group: 'squads',
    });
    let bx = X0;
    bx += button(ui, 'ed:pickgo', bx, Y1 - 15, 'EDIT SQUAD', { kind: 'primary', group: 'pact', fire: () => v.pickSquad(imp.sel) }) + 6;
    button(ui, 'ed:pickback', bx, Y1 - 15, 'BACK', { group: 'pact', fire: () => { ed.mode = 'import'; } });
  }

  // ---------------------------------------------------------------- edit
  function kitMenu(part) {
    const v = V(), ed = ED();
    return v.KIT_COLOURS.map(([name, hex]) => ({ label: name, run: () => { const k = ed.team.kits.home; k[part] = hex; delete k.q12; delete k.kit16; ed.dirty = true; } }));
  }
  function drawEdit(ui, uctx, r) {
    const L = ui.layer, ed = ED(), v = V(), t = ed.team, compact = uctx.mode === 'compact';
    const X0 = r.x0 + 4, X1 = r.x1 - 4, Y0 = r.y0 + 3, Y1 = r.y1 - 3;
    const P = v.players();
    // ---- team row
    let x = X0;
    T(L, 'CODE', x, Y0 + 3, C.GR); x += tw('CODE') + 4;
    const code = v.u(t.code || '');
    textBox(ui, 'ed:code', [x, Y0, x + 34, Y0 + 11], code, { max: 999, group: 'team', onChar: (ch) => v.setText('code', v.u(ed.team.code || '') + ch), onBack: () => v.setText('code', v.u(ed.team.code || '').slice(0, -1)), help: 'THE 3-LETTER CODE (SCORE BOARD, TABLES)' });
    x += 42;
    T(L, 'NAME', x, Y0 + 3, C.GR); x += tw('NAME') + 4;
    const nm = t.name || '';
    const nw = compact ? 110 : 150;
    textBox(ui, 'ed:name', [x, Y0, x + nw, Y0 + 11], v.u(nm), { max: 999, group: 'team', onChar: (ch) => v.setText('name', (ed.team.name || '') + ch), onBack: () => v.setText('name', (ed.team.name || '').slice(0, -1)), help: 'THE TEAM NAME' });
    x += nw + 8;
    const fs = v.formations();
    const fi = Math.max(0, fs.indexOf(t.formation));
    if (!compact) { T(L, 'FORMATION', x, Y0 + 3, C.GR); x += tw('FORMATION') + 4; }
    x += stepper(ui, 'ed:form', x, Y0 - 1, t.formation || fs[0] || '4-4-2', { w: 40, group: 'team', onDec: () => v.teamFieldChange('formation', -1), onInc: () => v.teamFieldChange('formation', 1), tip: ['FORMATION', { s: fs.join(' '), ink: C.BR }] }) + 8;
    if (ed.dirty) { const s = 'NOT SAVED'; const pw = tw(s) + 8; fillRect(L, X1 - pw, Y0, X1, Y0 + 10, C.R); T(L, s, X1 - pw + 4, Y0 + 2, C.W); }
    // ---- kit row
    const ky = Y0 + 16;
    T(L, 'KIT', X0, ky + 3, C.GR);
    let kx = X0 + 22;
    const kitW = compact ? 92 : 138;
    for (const [part, lab] of v.KIT_PARTS) {
      const hex = t.kits.home[part] || '#F0F0F0', ink = nearestUI(hexToRgb(hex));
      const ci = v.nearestKit(hex);
      if (!compact) { T(L, lab, kx, ky + 3, C.GR); }
      const sx = compact ? kx : kx + 38;
      const sw = ui.region('ed:sw:' + part, sx, ky, sx + 10, ky + 11, { group: 'kit', ring: 'box', fire: () => { const rr = ui.rect('ed:sw:' + part); ui.popup(kitMenu(part), rr ? rr.x0 : sx, (rr ? rr.y1 : ky + 11) + 2); }, tip: [`${lab}: ${v.KIT_COLOURS[ci][0]}`, { s: 'CLICK: PICK A COLOUR', ink: C.BR }] });
      fillRect(L, sx, ky, sx + 10, ky + 11, C.K); fillRect(L, sx + 1, ky + 1, sx + 9, ky + 10, ink);
      strokeRect(L, sx - 1, ky - 1, sx + 11, ky + 12, sw.hover ? C.W : C.GR);
      stepper(ui, 'ed:k:' + part, sx + 14, ky - 1, v.KIT_COLOURS[ci][0].slice(0, compact ? 5 : 7), { w: compact ? 30 : 44, group: 'kit',
        onDec: () => v.teamFieldChange(part, -1), onInc: () => v.teamFieldChange(part, 1), tip: [lab, { s: '◀ ▶ CHANGE THE COLOUR', ink: C.BR }] });
      kx += kitW;
    }
    // kit preview figure + badge (top right, under NOT SAVED)
    if (!compact) {
      const [a, b] = teamInks(t);
      badge(L, X1 - 22, Y0 + 14, code, b, a, 1);
      figure(L, X1 - 34, Y0 + 14, 1, kitFigure(t.kits.home));
    }
    fillRect(L, X0, ky + 15, X1, ky + 15, C.HI);
    // ---- player table (left) + player pane (right)
    const y0 = ky + 19, by = Y1 - 14;
    const lw = compact ? 196 : Math.round((X1 - X0) * 0.45);
    const nXI = P.filter((p) => p.starter).length;
    const prow = P.map((p, i) => ({ p, i, num: p.num, name: v.u(p.short || p.name), pos: p.pos, ovr: v.ovr(p), xi: p.starter ? 1 : 0 }));
    const cols = [
      { key: 'num', label: '#', w: 20, align: 'r', sort: 'asc', ink: (x) => (x.xi ? C.W : C.GR) },
      { key: 'name', label: 'NAME', w: Math.max(60, lw - 110), sort: 'asc', ink: (x) => (x.xi ? C.W : C.GR) },
      { key: 'pos', label: 'POS', w: 26, sort: 'asc', ink: C.GR, value: (x) => 'GKDFMFFW'.indexOf(x.pos) },
      { key: 'ovr', label: 'OVR', w: 28, align: 'r', sort: 'desc', ink: (x) => (x.ovr >= 75 ? C.Y : x.ovr < 55 ? C.GR : C.W) },
      { key: 'xi', label: 'XI', w: 20, sort: 'desc', fmt: (x) => (x.xi ? 'XI' : ''), ink: C.Y },
    ];
    const rows = sortRows(prow, cols, st.psort);
    const selRow = rows.findIndex((x) => x.i === ed.psel);
    table(ui, 'ed:pl', [X0, y0, X0 + lw, by - 4], {
      columns: cols, rows, rowKey: (x) => x.i, sort: st.psort, onSort: (k, d) => { st.psort = { key: k, dir: d }; },
      selected: selRow, onSelect: (x) => { ed.psel = x.i; }, onFire: (x) => { ed.psel = x.i; ui.focus('ed:pname'); }, group: 'players',
      rowCtx: (x) => [
        { label: x.p.starter ? 'TAKE OUT OF THE XI' : 'PUT IN THE XI', run: () => { ed.psel = x.i; v.playerFieldChange(x.p, 'starter', 1); } },
        { label: 'EDIT NAME', run: () => { ed.psel = x.i; ui.focus('ed:pname'); } },
      ],
      rowTip: (x) => [v.u(x.p.name), { s: `${x.pos} - OVR ${x.ovr}${x.p.club ? ` - ${v.u(x.p.club)}` : ''}`, ink: C.BR }],
      rowHelp: () => 'CLICK: SELECT - AGAIN: EDIT THE NAME - R-CLICK: XI',
    });
    T(L, `XI ${nXI}/11`, X0 + 2, by + 1, nXI === 11 ? C.GR : C.R);
    T(L, `${P.length} PLAYERS`, X0 + 60, by + 1, C.GR);
    // player pane
    const px0 = X0 + lw + 6, p = P[ed.psel];
    const cur = () => v.players()[ed.psel] || {};
    pane(L, px0, y0, X1, by - 4, { title: p ? `PLAYER ${p.num}` : 'PLAYER', right: p?.club ? fit(v.u(p.club), 140) : null });
    if (p) {
      let y = y0 + 15;
      const lx = px0 + 6, vx = px0 + 50;
      const pn = p.name || '', ps = p.short || '';
      T(L, 'NAME', lx, y + 3, C.GR);
      textBox(ui, 'ed:pname', [vx, y, X1 - 6, y + 11], v.u(pn), { max: 999, group: 'player', onChar: (ch) => v.setText('pname', (cur().name || '') + ch), onBack: () => v.setText('pname', (cur().name || '').slice(0, -1)), help: 'THE FULL NAME' });
      y += 15;
      T(L, 'SHORT', lx, y + 3, C.GR);
      textBox(ui, 'ed:pshort', [vx, y, vx + 90, y + 11], v.u(ps), { max: 999, group: 'player', onChar: (ch) => v.setText('short', (cur().short || '') + ch), onBack: () => v.setText('short', (cur().short || '').slice(0, -1)), help: 'THE NAME ON THE SCREEN (12 LETTERS)' });
      y += 16;
      T(L, 'NO', lx, y + 3, C.GR);
      let sx = vx + stepper(ui, 'ed:pnum', vx, y, String(p.num), { w: 20, group: 'player', onDec: () => v.playerFieldChange(p, 'num', -1), onInc: () => v.playerFieldChange(p, 'num', 1), tip: ['NUMBER', { s: 'NUMBERS IN USE ARE SKIPPED', ink: C.BR }] }) + 8;
      if (!compact) { T(L, 'POS', sx, y + 3, C.GR); sx += 22; }
      sx += stepper(ui, 'ed:ppos', sx, y, p.pos, { w: 18, group: 'player', onDec: () => v.playerFieldChange(p, 'pos', -1), onInc: () => v.playerFieldChange(p, 'pos', 1), tip: ['POSITION', { s: 'GK DF MF FW', ink: C.BR }] }) + 8;
      button(ui, 'ed:pxi', sx, y, p.starter ? 'IN THE XI' : 'SUBSTITUTE', { w: 70, kind: p.starter ? 'primary' : 'normal', group: 'player', fire: () => v.playerFieldChange(p, 'starter', 1), help: 'STARTER: IN OR OUT OF THE STARTING XI (11)' });
      y += 18;
      // attributes: two columns
      const colW = ((X1 - px0 - 12) / 2) | 0;
      const rowsN = 5, ah = compact ? 15 : Math.min(17, ((by - 8 - y - 18) / rowsN) | 0);
      v.ATTRS.forEach((a, i) => {
        const cx = px0 + 6 + (i >= rowsN ? colW : 0), yy = y + (i % rowsN) * ah;
        const val = p[a] ?? 5;
        T(L, v.ATTR_SHORT[i], cx, yy + 3, C.GR);
        stepper(ui, 'ed:a:' + a, cx + 24, yy, r100(val), { w: 18, group: 'attrs', onDec: () => v.playerFieldChange(p, a, -1), onInc: () => v.playerFieldChange(p, a, 1), tip: [v.ATTR_SHORT[i], { s: `${a.toUpperCase()}: 1-100`, ink: C.BR }] });
        if (cx + 24 + 67 + 44 < cx + colW) attrBar(L, cx + 24 + 67, yy + 4, val);
      });
      y += rowsN * ah + 2;
      const info = [`OVR ${v.ovr(p)}`, p.age ? `AGE ${p.age}` : '', p.caps != null ? `CAPS ${p.caps}` : '', p.goals != null ? `GOALS ${p.goals}` : ''].filter(Boolean).join('  ');
      if (y + 8 < by - 6) { T(L, info, px0 + 6, y, C.GR); y += 12; }
      // the XI's shape against the formation (what CHOOSE TEAMS will field)
      if (y + 8 < by - 6) {
        const n = { GK: 0, DF: 0, MF: 0, FW: 0 };
        for (const q of P) if (q.starter) n[q.pos] = (n[q.pos] | 0) + 1;
        const ok = n.GK === 1 && nXI === 11;
        T(L, 'XI SHAPE', px0 + 6, y, C.CY);
        T(L, `${n.GK} GK  ${n.DF} DF  ${n.MF} MF  ${n.FW} FW`, px0 + 60, y, ok ? C.W : C.R);
        if (!ok) T(L, n.GK !== 1 ? 'ONE GK IN THE XI' : 'PICK 11 STARTERS', px0 + 200, y, C.R);
      }
    }
    // ---- actions
    let bx = X0 + lw + 6;
    bx += button(ui, 'ed:save', bx, by - 1, 'SAVE', { kind: 'primary', group: 'actions', fire: () => saveAsk(ui), help: 'SAVE: THE TEAM APPEARS IN CHOOSE TEAMS (P / START)' }) + 6;
    bx += button(ui, 'ed:ejson', bx, by - 1, compact ? 'JSON' : 'EXPORT JSON', { group: 'actions', fire: () => v.exportTeam(ed.team, 'json'), help: 'COPY + DOWNLOAD AS JSON' }) + 6;
    bx += button(ui, 'ed:ecsv', bx, by - 1, compact ? 'CSV' : 'EXPORT CSV', { group: 'actions', fire: () => v.exportTeam(ed.team, 'csv'), help: 'COPY + DOWNLOAD AS CSV' }) + 6;
    button(ui, 'ed:eback', bx, by - 1, 'BACK', { group: 'actions', fire: () => leaveAsk(ui), help: 'BACK TO YOUR TEAMS' });
  }
  /** SAVE: an imported / pasted team with the code of a saved one asks REPLACE / SAVE AS NEW. */
  function saveAsk(ui) {
    const ed = ED(), v = V(), k = v.clashIndex();
    if (k < 0) { ed.save(); return; }
    const old = v.customs()[k];
    ui.modal({
      title: 'A TEAM WITH THIS CODE EXISTS', danger: true,
      lines: [`${v.u(old.code)} ${fit(v.u(old.name), 150)} IS SAVED ALREADY.`, { s: 'REPLACE IT, OR SAVE THIS ONE AS A NEW TEAM?', ink: C.GR }],
      buttons: [
        { label: 'REPLACE', kind: 'danger', run: () => { v.setIndex(k); ed.save(); } },
        { label: 'SAVE AS NEW', kind: 'normal', run: () => ed.save() },
        { label: 'CANCEL', cancel: true },
      ], def: 2,
    });
  }
  function leaveAsk(ui) {
    const ed = ED(), v = V();
    if (!ed.dirty) { v.dropEdit(); return; }
    ui.modal({
      title: 'NOT SAVED', danger: true,
      lines: ['DROP THE CHANGES TO THIS TEAM?'],
      buttons: [{ label: 'DROP CHANGES', kind: 'danger', run: () => v.dropEdit() }, { label: 'SAVE', kind: 'primary', run: () => saveAsk(ui) }, { label: 'KEEP EDITING', cancel: true }], def: 2,
    });
  }

  // ---------------------------------------------------------------- screen
  function draw(ui, uctx) {
    const ed = ED();
    st.ui = ui;
    ed.t = (ed.t | 0) + 1;
    const t = ed.team;
    const title = ed.mode === 'edit' ? 'TEAM EDITOR' : ed.mode === 'import' ? 'TEAM EDITOR - IMPORT' : ed.mode === 'pick' ? 'TEAM EDITOR - PICK A SQUAD' : 'TEAM EDITOR';
    const sub = ed.mode === 'edit' && t ? `${V().u(t.code || '')} ${V().u(t.name || '')}` : ed.mode === 'list' ? 'PLAY > TEAM EDITOR' : '';
    const right = ed.mode === 'edit' && t?.source?.title ? `FROM ${V().u(t.source.lang || '')} WIKIPEDIA` : null;
    const r = plainFrame(ui, uctx, { title, sub, right, ic: ICON.shirt, colours: ed.mode === 'edit' && t ? teamInks(t).reverse() : null, hints: ed.mode === 'edit' ? HINTS_EDIT : HINTS_LIST });
    if (st.mode !== ed.mode) { st.mode = ed.mode; ui.dirty = true; }
    statusToasts(ui);
    if (ed.mode === 'edit' && t) drawEdit(ui, uctx, r);
    else if (ed.mode === 'import') drawImport(ui, uctx, r);
    else if (ed.mode === 'pick') drawPick(ui, uctx, r);
    else drawList(ui, uctx, r);
    textMode(ui, uctx);
  }
  /** Unconsumed events: back (per page), pause (= SAVE), paste anywhere (list / import). */
  function event(ev) {
    const ed = ED(), v = V(), tp = ev.type, ui = st.ui;
    if (tp === 'paste' && (ed.mode === 'list' || ed.mode === 'import')) { ed.pasted(ev.text); return true; }
    if (tp === 'back') {
      if (ev.code === 'Backspace') return true;
      if (ed.mode === 'edit') { if (ui) leaveAsk(ui); else v.dropEdit(); return true; }
      if (ed.mode === 'import') { ed.mode = 'list'; return true; }
      if (ed.mode === 'pick') { ed.mode = 'import'; return true; }
      v.back(); return true;
    }
    if (tp === 'pause' && ed.mode === 'edit') { if (ui) saveAsk(ui); else ed.save(); return true; }
    return false;
  }
  return { id: 'editor', draw, event, state: st };
}
