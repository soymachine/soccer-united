// squad.js — the SQUAD / TACTIC screen (docs/design/tactics.md §7.1–7.2), U5-front.
// Before a match (after CHOOSE TEAMS) each human side picks its starters, each starter's
// role (duty), the formation and the tactic; in the pause menu the same screen opens on
// TACTIC (no player changes; SQUAD shows the stats and the live energy, read-only).
// Drawn into the indexed HUD layer (320×256 layout, 5×7 font) like every menu; input =
// menu nav events (up down left right fire back pause tap + tabPrev tabNext auto).
//
//   const sq = createSquad({ T, api, env });          // api = view/tactics-api.js wrapApi
//   sq.open({ team, side, label, mode: 'pre'|'pause', form, lineup, duty, rec, offside,
//             cpu: { code, name, why } | null, energy: (k) => 0..1 | null, opp,
//             onDone(res), onBack() });               // res = { form, lineup, duty, rec }
//   sq.handle(ev) → true when taken;  sq.draw(L, t);  sq.tab ('squad' | 'tactic')
//
// Presentation only (menus): allocations are fine here (never per sim tick).

import { drawText, drawTextC, drawTextR, textWidth, fillRect, strokeRect, panel } from '../../engine/render/font.js';
import { ATTRS, ATTR_SHORT, AI_ONLY, CONTROLS, PERSONAL, attrOf, playersOf } from './tactics-api.js';

const W = 4, G = 8, R = 9, BLACK = 3, PANEL = 7, GRASS = 0, GRASS2 = 1;
// ---- SQUAD tab geometry (rows of 9 px) ----
// D-U5-fix-front-2: one header row of 3-letter titles over 19-px columns (2-px gaps), the digit
// alone (coloured), GK out of the grid (in OVR and the panel), POS/VIS (AI only) last, then OVR.
const SQ = { num: 13, name: 17, attr0: 97, col: 19, role: 280, fit: 316, row0: 32, bench0: 139, rowH: 9, head: 20 };
/** Grid columns: ATTRS indices (keeping = 4 is only in the panel and in OVR), then OVR. */
const GRID = [0, 1, 2, 3, 5, 8, 9, 6, 7];
// ---- TACTIC tab geometry ----
const TC = { label: 8, la: 70, val: 79, ra: 146, raPreset: 200, pips: 156, mp: { x: 208, y: 22, w: 60, h: 88 } };
const TROWS = ['preset', 'formation', ...CONTROLS, 'auto', 'play'];
const TROW_Y = [22, 42, 54, 65, 76, 87, 98, 109, 120, 131, 142, 158];
const CTRL_LABEL = { preset: 'PRESET', formation: 'FORMATION', block: 'BLOCK', lineMode: 'LINE', press: 'PRESS', pressZone: 'PRESS AT',
  afterLoss: 'AFTER LOSS', buildUp: 'BUILD-UP', tempo: 'TEMPO', widthIn: 'WIDTH', auto: 'AUTO ADJ' };
const BUILD_NAMES = ['SHORT', 'MIXED', 'DIRECT'];
/** One or two lines of help per TACTIC row (shown in the panel below; ASCII, ≤ 50 chars). */
const HELP = {
  preset: ['A WHOLE TACTIC. CHANGE ANY ROW AND IT IS PERSONAL', 'CPU TEAMS PICK ONE FROM THEIR PLAYERS'],
  formation: ['SHAPE WITHOUT THE BALL. ROLES FOLLOW THE SLOTS', 'ROLES: SQUAD TAB, LEFT/RIGHT ON A STARTER'],
  block: ['HOW HIGH THE TEAM DEFENDS WITHOUT THE BALL', 'LOW = DEFEND THE BOX  HIGH = SQUEEZE THEM'],
  lineMode: ['HOLD: FOLLOW THE BALL  DROP: BACK OFF A FREE', 'PASSER  TRAP: STEP UP TO CATCH THEM OFFSIDE'],
  press: ['HOW MANY CLOSE THE CARRIER AND HOW HARD', 'MORE PRESS = MORE FOULS AND MORE TIRED LEGS'],
  pressZone: ['WHERE THE TEAM STARTS TO PRESS THE CARRIER', 'OUTSIDE IT THE NEAREST MAN SCREENS THE PASS'],
  afterLoss: ['AFTER LOSING THE BALL: REGROUP, OR PRESS', 'HARD FOR 3 OR 5 SECONDS (COUNTER-PRESS)'],
  buildUp: ['SHORT: PASS IT OUT FROM THE BACK', 'DIRECT: LONG BALLS FORWARD, FEW BACK PASSES'],
  tempo: ['HOW FAST THE CARRIER DECIDES AND MATES RUN', ''],
  widthIn: ['HOW WIDE THE TEAM SPREADS WITH THE BALL', ''],
  auto: ['ON: THE TACTIC CHANGES WITH SCORE AND TIME', '(PROTECT A LEAD, CHASE THE GAME)'],
  play: ['', ''],
};
/** Profile index labels (§5.4). */
const IDX_LAB = { line: 'LINE', press: 'PRESS', poss: 'POSS', low: 'LOW', counter: 'CNT', aerial: 'AIR' };
const IDX_NAME = { line: 'HIGH LINE', press: 'PRESS', poss: 'POSSESSION', low: 'LOW BLOCK', counter: 'COUNTER', aerial: 'AERIAL' };
/**
 * U5b (D-U5b-front-3): the full word of every grid abbreviation (SPD SHT PAS TCK GK END POS VIS
 * HEA DRI), written in the selected player's panel, and what the two AI ONLY stats steer (the
 * sim reads them only when the computer moves the player: ai/shape.js, ai/roles.js, ai/carrier.js).
 */
export const ATTR_WORD = { speed: 'SPEED', shooting: 'SHOOTING', passing: 'PASSING', tackling: 'TACKLING', keeping: 'KEEPING',
  endurance: 'ENDURANCE', positioning: 'POSITION', vision: 'VISION', heading: 'HEADING', dribbling: 'DRIBBLING' };
export const AI_ONLY_USE = { positioning: 'AI LINE+MARK', vision: 'AI PASS PICK' };
/** Legend under the SQUAD panel (≤ 52 chars): the column titles that are not stats. */
export const SQUAD_LEGEND = { pick: 'OVR=BEST ROLE  FIT=IN HIS ROLE  POS/VIS=AI ONLY', pause: 'OVR=BEST ROLE  NRG=ENERGY LEFT  POS/VIS=AI ONLY' };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createSquad({ T, api, env = {} }) {
  const sq = { tab: 'tactic', sel: 0, tsel: 0, pick: -1, msg: '', msgT: -1e9, t: 0 };
  let o = null;               // open config + working copy
  let lastTap = { tab: '', row: -1, t: -1e9 };
  const U = () => env.ui?.() || [W, W];
  const keyset = () => {
    const d = env.lastDevice?.();
    return d === 'key' ? { ok: 'ENTER', back: 'ESC', tab: 'Q/E', auto: 'Y', play: 'P' }
      : d === 'touch' ? { ok: 'TAP', back: 'BACK', tab: 'TAP TAB', auto: 'AUTO', play: 'PLAY' }
        : { ok: 'A', back: 'B', tab: 'LB/RB', auto: 'Y', play: 'START' };
  };
  const formations = () => {
    const av = T.ai?.formations?.available;
    return Array.isArray(av) && av.length ? av : Object.keys(T.formations || { '4-4-2': 1 });
  };
  const slots = () => ((T.formations || {})[o.form] || (T.formations || {})['4-4-2'] || { slots: [] }).slots;

  // ---- open / result ----
  function open(cfg) {
    o = {
      ...cfg,
      form: cfg.form || cfg.team?.formation || '4-4-2',
      lineup: (cfg.lineup || api.defaultLineup(cfg.team, cfg.form)).slice(),
      rec: { ...(cfg.rec || api.makeTacRec(0)) },
    };
    o.duty = (cfg.duty || api.dutiesFor(o.form, o.rec.preset !== PERSONAL ? o.rec.preset : null)).slice();
    if (!o.offside && o.rec.lineMode === 2) o.rec.lineMode = 1;
    sq.tab = cfg.tab || (cfg.mode === 'pause' ? 'tactic' : 'squad');
    sq.sel = 0; sq.tsel = 0; sq.pick = -1; sq.msg = '';
    refresh();
  }
  function result() { return { form: o.form, lineup: o.lineup.slice(), duty: o.duty.slice(), rec: { ...o.rec } }; }

  // derived (recomputed on change): players by slot, bench, profile, fit, suitabilities, CPU line
  let xi = [], bench = [], prof = null, fit = null, suit = [];
  function refresh() {
    xi = playersOf(o.team, o.lineup);
    const inXI = new Set(o.lineup);
    bench = (o.team?.players || []).filter((p) => !inXI.has(p.num));
    prof = api.teamProfile(o.team, o.lineup, o.form);
    fit = api.tacticFit(prof, o.rec);
    suit = xi.map((p, k) => (p ? api.roleSuitability(p, o.duty[k]) : 0));
    o.cpuInfo = o.cpu?.refresh ? o.cpu.refresh(result()) : o.cpu;
  }
  function flash(s) { sq.msg = s; sq.msgT = sq.t; }

  // ---- edits ----
  function personal() { if (o.rec.preset !== PERSONAL) o.rec.preset = PERSONAL; }
  function stepPreset(d) {
    const list = api.presetList(), n = list.length;
    const cur = o.rec.preset === PERSONAL ? (d > 0 ? -1 : 0) : o.rec.preset;
    const i = (cur + d + n) % n;
    const auto = o.rec.auto;
    o.rec = api.makeTacRec(i); o.rec.auto = auto;
    if (!o.offside && o.rec.lineMode === 2) o.rec.lineMode = 1;    // no trap without the offside rule
    o.duty = api.dutiesFor(o.form, i);
  }
  function stepFormation(d) {
    const list = formations(), n = list.length;
    const i = (list.indexOf(o.form) + d + n) % n;
    o.form = list[i];
    o.duty = api.dutiesFor(o.form, o.rec.preset !== PERSONAL ? o.rec.preset : null);
  }
  function stepAxis(k, d) {
    if (k === 'buildUp') {
      const v = clamp(api.buildOf(o.rec) + d, 0, 2);
      if (v === api.buildOf(o.rec)) return;
      api.setBuild(o.rec, v); personal(); return;
    }
    const n = api.nLevels(k);
    let v = clamp(o.rec[k] + d, 0, n - 1);
    if (k === 'lineMode' && v === 2 && !o.offside) { flash('TRAP NEEDS OFFSIDE ON (OPTIONS)'); v = 1; }
    if (v === o.rec[k]) return;
    o.rec[k] = v; personal();
  }
  function tacticChange(row, d) {
    const key = TROWS[row];
    if (key === 'preset') stepPreset(d);
    else if (key === 'formation') stepFormation(d);
    else if (key === 'auto') o.rec.auto = o.rec.auto ? 0 : 1;
    else if (key === 'play') return;
    else stepAxis(key, d);
    refresh();
  }
  function squadRows() { return 11 + bench.length; }
  function playerAtRow(r) { return r < 11 ? xi[r] : bench[r - 11]; }
  function swap(a, b) {
    if (a === b) return;
    if (o.mode === 'pause') { flash('NO CHANGES OF PLAYERS IN A MATCH'); return; }
    if (a >= 11 && b >= 11) { flash('PICK A STARTER TO SWAP WITH'); return; }
    if (a >= 11) [a, b] = [b, a];
    const pa = xi[a], pb = playerAtRow(b);
    if (!pa || !pb) return;
    if (b < 11) { o.lineup[a] = pb.num; o.lineup[b] = pa.num; }
    else o.lineup[a] = pb.num;
    refresh();
  }
  function stepDuty(r, d) {
    if (r >= 11) return;
    const role = slots()[r]?.role || 'MF';
    const allowed = api.dutiesForRole(role);
    if (!allowed.length) return;
    const i = allowed.indexOf(o.duty[r]);
    o.duty[r] = allowed[(i + d + allowed.length) % allowed.length];
    refresh();
  }
  function autoLineup() {
    if (o.mode === 'pause') { flash('NO CHANGES OF PLAYERS IN A MATCH'); return; }
    o.lineup = api.defaultLineup(o.team, o.form, true, o.duty);
    refresh(); flash('AUTO: BEST PLAYER FOR EACH ROLE');
  }
  function done() { const r = result(); o.onDone?.(r); }
  function setTab(t) { if (t !== sq.tab) { sq.tab = t; sq.pick = -1; } }

  // ---- input ----
  function handle(ev) {
    if (!o) return false;
    const t = ev.type;
    if (t === 'tabPrev' || t === 'tabNext') { setTab(sq.tab === 'squad' ? 'tactic' : 'squad'); return true; }
    if (t === 'pause') { done(); return true; }
    if (t === 'auto') { autoLineup(); return true; }
    if (t === 'tap') return tap(ev);
    if (t === 'back') {
      if (sq.pick >= 0) { sq.pick = -1; return true; }
      o.onBack?.(); return true;
    }
    if (sq.tab === 'squad') {
      const n = squadRows();
      if (t === 'up') sq.sel = (sq.sel - 1 + n) % n;
      else if (t === 'down') sq.sel = (sq.sel + 1) % n;
      else if (t === 'left' || t === 'right') {
        if (o.mode === 'pause') flash('ROLES: CHANGE THEM BEFORE THE MATCH');
        else stepDuty(sq.sel, t === 'left' ? -1 : 1);
      } else if (t === 'fire') {
        if (o.mode === 'pause') { flash('NO CHANGES OF PLAYERS IN A MATCH'); return true; }
        if (sq.pick < 0) sq.pick = sq.sel;
        else { swap(sq.pick, sq.sel); sq.pick = -1; }
      }
      return true;
    }
    // tactic
    const n = TROWS.length;
    if (t === 'up') sq.tsel = (sq.tsel - 1 + n) % n;
    else if (t === 'down') sq.tsel = (sq.tsel + 1) % n;
    else if (t === 'left' || t === 'right') tacticChange(sq.tsel, t === 'left' ? -1 : 1);
    else if (t === 'fire') { if (TROWS[sq.tsel] === 'play') done(); else tacticChange(sq.tsel, 1); }
    return true;
  }
  /** Touch (layout px): tabs, rows (second tap on a squad row = swap pick), ◀/▶ zones, PLAY, AUTO. */
  function tap(ev) {
    const x = ev.x, y = ev.y;
    if (y >= 2 && y <= 13) {
      if (x >= 104 && x < 148) { setTab('squad'); return true; }
      if (x >= 148 && x < 196) { setTab('tactic'); return true; }
    }
    if (x >= 268 && y >= 238) { done(); return true; }                         // PLAY / APPLY button
    if (sq.tab === 'squad') {
      if (x >= 220 && x < 266 && y >= 238 && o.mode !== 'pause') { autoLineup(); return true; }   // AUTO button
      let r = -1;
      if (y >= SQ.row0 - 1 && y < SQ.row0 - 1 + 11 * SQ.rowH) r = Math.floor((y - SQ.row0 + 1) / SQ.rowH);
      else if (y >= SQ.bench0 - 1 && y < SQ.bench0 - 1 + bench.length * SQ.rowH) r = 11 + Math.floor((y - SQ.bench0 + 1) / SQ.rowH);
      if (r < 0) return true;
      if (r < 11 && x >= SQ.role - 4 && x < SQ.fit - 20) { sq.sel = r; handle({ type: 'right' }); return true; }   // tap ROLE = next role
      sq.sel = r;
      handle({ type: 'fire' });
      return true;
    }
    for (let i = 0; i < TROWS.length; i++) {
      const ry = TROW_Y[i];
      if (y < ry - 2 || y >= ry + 10) continue;
      sq.tsel = i;
      const ra = TROWS[i] === 'preset' ? TC.raPreset : TC.ra;
      if (TROWS[i] === 'play') { if (x < 200) done(); return true; }
      if (x >= TC.la - 6 && x < TC.la + 10) tacticChange(i, -1);
      else if (x >= ra - 6 && x < ra + 10) tacticChange(i, 1);
      else if (x < 200 && lastTap.row === i && sq.t - lastTap.t < 40) tacticChange(i, 1);
      lastTap = { tab: 'tactic', row: i, t: sq.t };
      return true;
    }
    return true;
  }

  // ---- drawing ----
  function header(L) {
    const team = o.team, u = U()[o.side] ?? W;
    panel(L, 0, 0, 319, 255, { border: u });
    drawText(L, (team?.name || team?.code || '').toUpperCase().slice(0, 14), 6, 4, W);
    drawText(L, sq.tab === 'squad' ? '[SQUAD]' : ' SQUAD ', 104, 4, sq.tab === 'squad' ? u : G);
    drawText(L, sq.tab === 'tactic' ? '[TACTIC]' : ' TACTIC ', 148, 4, sq.tab === 'tactic' ? u : G);
    drawText(L, o.form, 212, 4, W);
    drawTextR(L, o.label || (o.side ? 'P2' : 'P1'), 313, 4, u);
    fillRect(L, 1, 13, 318, 13, BLACK);
  }
  function inkOf(v, u) { return v >= 8 ? u : v <= 4 ? G : W; }
  /** Cell: the value alone, centred in its column, coloured by level. */
  function cell(L, v, cx, y, u) {
    const t = String(clamp(v | 0, 0, 10));
    drawTextC(L, t, y, inkOf(v, u), undefined, cx);
  }
  /** OVR = the player's best role suitability in his group (0..99; a keeper's = GK skill). */
  function ovrOf(p) {
    const grp = p.pos === 'GK' ? 'GK' : p.pos;
    let best = 0;
    for (const i of api.dutiesForRole(grp)) best = Math.max(best, api.roleSuitability(p, i) | 0);
    return Math.min(99, best);
  }
  function drawSquad(L) {
    const u = U()[o.side] ?? W, pause = o.mode === 'pause';
    // header: one row of 3-letter titles, each underlined on its own (columns 19 px, 2-px gaps)
    const hy = SQ.head, uy = hy + 8;
    drawTextR(L, '#', SQ.num, hy, G); drawText(L, 'NAME', SQ.name, hy, G);
    const colX = (j) => SQ.attr0 + SQ.col * j;
    const title = (s, cx, ink) => { drawTextC(L, s, hy, ink, undefined, cx); fillRect(L, cx - 8, uy, cx + 8, uy, G); };
    GRID.forEach((ai, j) => title(ATTR_SHORT[ai], colX(j), AI_ONLY.has(ATTRS[ai]) ? G : W));
    title('OVR', colX(GRID.length), W);
    drawText(L, 'ROL', SQ.role, hy, G); fillRect(L, SQ.role, uy, SQ.role + 16, uy, G);
    drawTextR(L, pause ? 'NRG' : 'FIT', SQ.fit, hy, G); fillRect(L, SQ.fit - 16, uy, SQ.fit, uy, G);
    const row = (p, r, y, starter) => {
      if (!p) return;
      const selected = r === sq.sel, picked = r === sq.pick;
      if (selected) fillRect(L, 2, y - 1, 317, y + 7, BLACK);
      if (picked && (sq.t % 20) < 14) strokeRect(L, 2, y - 2, 317, y + 8, u);
      const nameInk = starter ? W : G;
      drawTextR(L, String(p.num), SQ.num, y, nameInk);
      drawText(L, (p.shortAscii || p.short || '').toUpperCase().slice(0, 12), SQ.name, y, nameInk);
      GRID.forEach((ai, j) => cell(L, attrOf(p, ATTRS[ai]), colX(j), y, u));
      const ovr = ovrOf(p);
      drawTextC(L, String(ovr), y, ovr >= 75 ? u : ovr < 55 ? G : W, undefined, colX(GRID.length));
      if (!starter) { drawText(L, p.pos || '', SQ.role, y, G); return; }       // bench: position in the role column
      const d = api.duty(o.duty[r]);
      drawText(L, d?.id || '', SQ.role, y, W);
      if (pause && o.energy) {
        // energy: 5 segments (2×5 px) in the FIT column
        const e = clamp(o.energy(r) ?? 1, 0, 1), n = Math.round(e * 5);
        for (let k = 0; k < 5; k++) fillRect(L, SQ.fit - 14 + 3 * k, y + 1, SQ.fit - 13 + 3 * k, y + 5, k < n ? (n <= 1 ? R : u) : G);
      } else {
        const f = Math.min(99, suit[r] | 0);
        drawTextR(L, String(f), SQ.fit, y, f >= 70 ? u : f < 50 ? R : W);
      }
    };
    for (let k = 0; k < 11; k++) row(xi[k], k, SQ.row0 + SQ.rowH * k, true);
    fillRect(L, 4, SQ.bench0 - 5, 140, SQ.bench0 - 5, G); fillRect(L, 180, SQ.bench0 - 5, 315, SQ.bench0 - 5, G);
    drawTextC(L, 'BENCH', SQ.bench0 - 8, G);
    bench.forEach((p, j) => row(p, 11 + j, SQ.bench0 + SQ.rowH * j, false));
    // detail panel: the selected player's 10 stats as pixel bars, with units
    const p = playerAtRow(sq.sel);
    const y0 = 186;
    fillRect(L, 2, y0 - 3, 317, y0 - 3, BLACK);
    if (p) {
      const r = sq.sel, starter = r < 11;
      const d = starter ? api.duty(o.duty[r]) : null;
      let head = `${p.num} ${(p.shortAscii || p.short || '').toUpperCase()}  ${p.pos}`;
      if (d) head += `  ROLE ${d.id} ${suit[r]}%`;
      drawText(L, head, 6, y0, W);
      // best roles for this player in his group
      const grpRole = p.pos === 'GK' ? 'GK' : p.pos;
      const best = api.dutiesForRole(grpRole).map((i) => [api.duty(i).id, api.roleSuitability(p, i)]).sort((a, b) => b[1] - a[1]).slice(0, 2);
      drawTextR(L, `BEST ${best.map(([id, s]) => `${id} ${s}`).join(' ')}`, 313, y0, G);
      // U5b (D-U5b-front-3): full stat words (the grid's abbreviations spelled out), the value
      // coloured by level, then its game units; POS / VIS (grey) say what the AI uses them for
      ATTRS.forEach((a, i) => {
        const col = i < 5 ? 0 : 1, rr = i % 5, x = 6 + col * 157, y = y0 + 10 + 8 * rr, v = attrOf(p, a), ai = AI_ONLY.has(a);
        drawText(L, ATTR_WORD[a] || ATTR_SHORT[i], x, y, ai ? G : W);
        drawTextR(L, String(v), x + 71, y, inkOf(v, u));
        let un = ai ? AI_ONLY_USE[a] || 'AI ONLY' : api.attrUnits(a, v) || '';
        if (un.length > 12) un = un.replace(/ (DEG|M\/S|M)$/, '$1');
        if (un) drawText(L, un.slice(0, 12), x + 79, y, G);
      });
    }
    // legend for the non-stat column titles (the stat words are in the panel above)
    if (!(sq.t - sq.msgT < 120 && sq.msg)) drawText(L, pause ? SQUAD_LEGEND.pause : SQUAD_LEGEND.pick, 6, 237, G);
    const k = keyset(), touch = env.lastDevice?.() === 'touch';
    const foot = touch ? (pause ? 'TAP TACTIC: CHANGE IT' : sq.pick >= 0 ? 'TAP ANOTHER PLAYER: SWAP' : 'TAP 2 PLAYERS: SWAP  ROLE: NEXT') : pause ? `${k.tab}:TACTIC  ${k.back}:BACK  STATS + ENERGY` : sq.pick >= 0 ? `${k.ok}:SWAP WITH THIS  ${k.back}:CANCEL`
      : `${k.ok}:SWAP  ◀▶:ROLE  ${k.auto}:AUTO  ${k.tab}:TAB  ${k.play}:PLAY`;
    footer(L, foot, pause ? 'BACK' : 'PLAY', !pause);
  }
  function footer(L, text, btn, autoBtn) {
    if (sq.t - sq.msgT < 120 && sq.msg) drawTextC(L, sq.msg, 238, R);
    else drawText(L, text, 6, 246, G);
    if (env.lastDevice?.() === 'touch') {
      if (autoBtn && sq.tab === 'squad') { panel(L, 222, 239, 264, 252); drawTextC(L, 'AUTO', 243, W, undefined, 243); }
      panel(L, 270, 239, 316, 252, { border: U()[o.side] ?? W }); drawTextC(L, btn, 243, W, undefined, 293);
    }
  }

  // ---- TACTIC tab ----
  function valueText(key) {
    if (key === 'preset') return api.presetName(o.rec.preset);
    if (key === 'formation') return o.form;
    if (key === 'auto') return o.rec.auto ? 'ON' : 'OFF';
    if (key === 'buildUp') return BUILD_NAMES[api.buildOf(o.rec)];
    return api.levelName(key, o.rec[key]);
  }
  function drawTactic(L) {
    const u = U()[o.side] ?? W;
    TROWS.forEach((key, i) => {
      const y = TROW_Y[i], selected = i === sq.tsel;
      if (key === 'play') {
        const lab = o.mode === 'pause' ? 'APPLY AND RESUME' : 'PLAY';
        drawText(L, lab, TC.label + 10, y, selected ? u : W);
        if (selected && (sq.t % 30) < 20) drawText(L, '▶', TC.label, y, R);
        return;
      }
      if (selected) fillRect(L, 2, y - 2, 203, y + 8, BLACK);
      drawText(L, CTRL_LABEL[key], TC.label, y, selected ? W : G);
      const ra = key === 'preset' ? TC.raPreset : TC.ra;
      drawText(L, '◀', TC.la, y, selected ? R : G);
      drawText(L, '▶', ra, y, selected ? R : G);
      const trapOff = key === 'lineMode' && !o.offside;
      drawText(L, valueText(key), TC.val, y, key === 'preset' && o.rec.preset === PERSONAL ? G : u);
      if (CONTROLS.includes(key)) {
        const n = key === 'buildUp' ? 3 : api.nLevels(key), v = key === 'buildUp' ? api.buildOf(o.rec) : o.rec[key];
        for (let k = 0; k < n; k++) {
          const px = TC.pips + 7 * k, dead = trapOff && k === 2;
          if (dead) { strokeRect(L, px, y + 1, px + 4, y + 5, G); continue; }
          if (k <= v) fillRect(L, px, y + 1, px + 4, y + 5, u); else strokeRect(L, px, y + 1, px + 4, y + 5, selected ? G : BLACK);
        }
      }
      if (key === 'preset') drawText(L, fitWords(presetDesc(), 31), TC.label + 6, y + 9, G);
    });
    if (!o.offside) drawText(L, 'OFFSIDE OFF: NO TRAP', TC.label + 10, 170, G);
    drawMiniPitch(L, u);
    // FIT + limit + profile (§5.4)
    const fx = 208;
    drawText(L, 'FIT', fx, 116, W);
    const f = fit?.fit ?? 0, nf = Math.round(f / 10);
    for (let k = 0; k < 10; k++) fillRect(L, fx + 22 + 5 * k, 117, fx + 25 + 5 * k, 121, k < nf ? (f >= 60 ? u : f < 40 ? R : W) : BLACK);
    drawTextR(L, `${f}%`, 313, 116, W);
    const lim = fit?.limit;
    if (lim) {
      drawText(L, `LIMIT #${lim.num} ${String(lim.short).toUpperCase().slice(0, 8)}`, fx, 126, G);
      const ai = ATTRS.indexOf(lim.attr);
      drawText(L, `${ATTR_WORD[lim.attr] ?? ATTR_SHORT[ai] ?? lim.attr} ${lim.v} (${IDX_LAB[lim.index] || ''})`.slice(0, 18), fx, 135, G);
    }
    if (prof) {
      const ks = Object.keys(IDX_LAB);
      ks.forEach((ix, i) => {
        const x = fx + (i & 1) * 56, y = 147 + 9 * (i >> 1), v = prof[ix];
        drawText(L, IDX_LAB[ix], x, y, G);
        drawTextR(L, typeof v === 'number' ? v.toFixed(1) : '-', x + 50, y, v >= 7 ? u : v < 5 ? R : W);
      });
    }
    if (o.cpuInfo) {
      drawText(L, `CPU ${o.cpuInfo.code}:`, fx, 178, G);
      drawText(L, String(o.cpuInfo.name || '').slice(0, 18), fx, 187, W);
    }
    // help for the selected row (PRESET: its full description first)
    const h = TROWS[sq.tsel] === 'preset' ? [presetDesc(), HELP.preset[0]] : HELP[TROWS[sq.tsel]] || ['', ''];
    fillRect(L, 2, 197, 317, 197, BLACK);
    drawText(L, h[0], 6, 202, W);
    drawText(L, h[1], 6, 211, W);
    const need = needLine();
    if (need) drawText(L, need, 6, 222, U()[o.side] ?? W);
    // U5b (D-U5b-front-3): what FIT and the index labels mean
    if (!(sq.t - sq.msgT < 120 && sq.msg)) drawText(L, 'FIT: HOW THE XI SUITS IT  CNT COUNTER  AIR AERIAL', 6, 233, G);
    const k = keyset();
    const touch = env.lastDevice?.() === 'touch';
    footer(L, touch ? 'TAP ◀ ▶ TO CHANGE  TAP SQUAD: PLAYERS' : `▲▼:ROW  ◀▶:CHANGE  ${k.tab}:TAB  ${k.play}:${o.mode === 'pause' ? 'APPLY' : 'PLAY'}  ${k.back}:BACK`, o.mode === 'pause' ? 'APPLY' : 'PLAY', false);
  }
  function presetDesc() { return o.rec.preset === PERSONAL ? 'YOUR OWN MIX OF SETTINGS' : (api.presetList()[o.rec.preset]?.desc || ''); }
  /** The words of s that fit n characters (… when cut). */
  function fitWords(s, n) {
    if (s.length <= n) return s;
    let out = '';
    for (const w of s.split(' ')) { if ((out ? out.length + 1 : 0) + w.length > n - 1) break; out += (out ? ' ' : '') + w; }
    return `${out.replace(/[,:]$/, '')}…`;
  }
  /** What the current choice asks of the players (the index it leans on, §5.4). */
  function needLine() {
    const r = o.rec, key = TROWS[sq.tsel];
    const v = (ix) => (prof && typeof prof[ix] === 'number' ? prof[ix].toFixed(1) : '-');
    if ((key === 'block' || key === 'lineMode') && (r.block >= 3 || r.lineMode === 2)) return `NEEDS FAST DEFENDERS: HIGH LINE ${v('line')}`;
    if ((key === 'press' || key === 'pressZone' || key === 'afterLoss') && (r.press >= 3 || r.afterLoss >= 1)) return `NEEDS STAMINA + TACKLES: PRESS ${v('press')}`;
    if (key === 'buildUp' && api.buildOf(r) === 0) return `NEEDS PASSERS: POSSESSION ${v('poss')}`;
    if (key === 'buildUp' && api.buildOf(r) === 2) return `LONG BALLS LIKE BIG FORWARDS: AERIAL ${v('aerial')}`;
    if (key === 'block' && r.block <= 1) return `NEEDS TACKLERS + HEADERS: LOW BLOCK ${v('low')}`;
    return '';
  }

  /**
   * Mini pitch (60×88, our goal at the bottom): the shape WITHOUT the ball (filled dots, the
   * side's colour), WITH the ball (hollow 3×3 rings), the defensive line (dashed) and the press
   * zone (dither). A schematic of the tactic's levels over the formation slots (legacy 68×110
   * slot frame), not the sim's formationTarget.
   */
  function drawMiniPitch(L, u) {
    const M = TC.mp, x0 = M.x, y0 = M.y, x1 = x0 + M.w - 1, y1 = y0 + M.h - 1;
    fillRect(L, x0, y0, x1, y1, GRASS);
    for (let s = 0; s < 8; s++) if (s & 1) fillRect(L, x0, y0 + 11 * s, x1, Math.min(y1, y0 + 11 * s + 10), GRASS2);
    const r = o.rec;
    // press zone: from our goal up to engageDepth·L (pressZone levels 0.35 / 0.55 / 0.75 / 1.0)
    const eng = [0.35, 0.55, 0.75, 1.0][clamp(r.pressZone, 0, 3)];
    const zy = y1 - Math.round(eng * (M.h - 1));
    for (let y = zy; y <= y1; y++) for (let x = x0 + ((y & 1)); x <= x1; x += 2) fillRect(L, x, y, x, y, PANEL);
    strokeRect(L, x0, y0, x1, y1, W);
    fillRect(L, x0, y0 + (M.h >> 1), x1, y0 + (M.h >> 1), W);
    fillRect(L, x0 + 22, y1 - 7, x0 + 37, y1 - 7, W); fillRect(L, x0 + 22, y1 - 7, x0 + 22, y1, W); fillRect(L, x0 + 37, y1 - 7, x0 + 37, y1, W);
    fillRect(L, x0 + 22, y0 + 7, x0 + 37, y0 + 7, W); fillRect(L, x0 + 22, y0, x0 + 22, y0 + 7, W); fillRect(L, x0 + 37, y0, x0 + 37, y0 + 7, W);
    const S = slots();
    if (!S.length) return;
    const k110 = (M.h - 1) / 110, k68 = (M.w - 1) / 68;
    const px = (x) => x0 + Math.round(clamp(x, 1, 67) * k68);                   // +x = the team's right = screen right (our goal at the bottom)
    const py = (d) => y1 - Math.round(clamp(d, 1, 108) * k110);
    const dfs = S.filter((s) => s.role === 'DF'), dfAvg = dfs.reduce((a, s) => a + s.d, 0) / Math.max(1, dfs.length);
    // no ball: line at the measured 24 % (26.4 m of 110) ± block (±14 ref m → ×0.75) ± line offset
    const blockSh = [-14, -7, 0, 7, 14][clamp(r.block, 0, 4)] * 0.75, lineSh = [-8, -4, 0, 4, 8][clamp(r.line ?? 2, 0, 4)] * 0.75;
    const lineNB = clamp(26.4 + blockSh + lineSh, 8, 60);
    const cm = [1.15, 1, 0.75][clamp(r.compact ?? 1, 0, 2)];
    const wo = [0.8, 1, 1.1][clamp(r.widthOut ?? 1, 0, 2)], wi = [0.85, 1, 1.12][clamp(r.widthIn, 0, 2)];
    const IN_D = { IFB: 10, WB: 22, IN: 14, W: 8, WPM: 4, F9: -16, TM: -4, REG: -6 };
    const IN_X = { IFB: 0.55, F9: 0.1, WPM: 0.4 };
    for (let k = 0; k < S.length; k++) {
      const s = S[k];
      if (s.role === 'GK') continue;
      // without the ball
      let d = lineNB + (s.d - dfAvg) * cm;
      if (r.fwHold && s.role === 'FW') d = Math.max(d, 50);
      const x = 34 + (s.x - 34) * wo;
      fillRect(L, px(x), py(d), px(x) + 1, py(d) + 1, u);
      // with the ball (+22.5 m, duties: inD / inX)
      const du = api.duty(o.duty[k])?.id;
      let db = s.d + (s.role === 'DF' ? 13.5 : 22.5) + (IN_D[du] || 0) * 0.75;
      let xb = 34 + (s.x - 34) * wi;
      if (IN_X[du]) xb += (34 - xb) * IN_X[du];
      if (du === 'IN') xb = 34 + Math.sign(s.x - 34) * 68 * 0.22;
      if (du === 'W' || du === 'WB') xb = s.x > 34 ? 64 : 4;
      db = clamp(db, 4, 104);
      strokeRect(L, px(xb) - 1, py(db) - 1, px(xb) + 1, py(db) + 1, W);
    }
    // the defensive line (no ball): dashed
    const ly = py(lineNB);
    for (let x = x0 + 1; x < x1; x += 4) fillRect(L, x, ly, Math.min(x1 - 1, x + 1), ly, R);
    // legend
    fillRect(L, x1 + 4, y0 + 4, x1 + 5, y0 + 5, u); drawText(L, 'NO', x1 + 9, y0 + 1, G); drawText(L, 'BALL', x1 + 9, y0 + 9, G);
    strokeRect(L, x1 + 3, y0 + 21, x1 + 5, y0 + 23, W); drawText(L, 'BALL', x1 + 9, y0 + 19, G);
    fillRect(L, x1 + 3, y0 + 32, x1 + 6, y0 + 32, R); drawText(L, 'LINE', x1 + 9, y0 + 29, G);
    drawText(L, 'PRESS', x1 + 4, y0 + 41, G); drawText(L, 'ZONE', x1 + 4, y0 + 50, G);
    for (let y = y0 + 59; y < y0 + 65; y++) for (let x = x1 + 4 + (y & 1); x < x1 + 30; x += 2) fillRect(L, x, y, x, y, PANEL);
  }

  function draw(L) {
    if (!o) return;
    sq.t++;
    L.dim = true;
    header(L);
    if (sq.tab === 'squad') drawSquad(L); else drawTactic(L);
  }

  Object.assign(sq, { open, handle, draw, result, refresh: () => o && refresh() });
  Object.defineProperty(sq, 'cfg', { get: () => o });
  return sq;
}

/** localStorage persistence (§7.1): su.tac.<CODE> = { v: 1, preset, rec, duty, lineup, form }. */
export function loadSavedTactic(api, team, storage = globalThis.localStorage) {
  try {
    const s = JSON.parse(storage?.getItem(`su.tac.${team.code}`) || 'null');
    if (!s || s.v !== 1) return null;
    const rec = api.decodeTac(s.rec);
    if (!api.validateTac(rec, s.duty)) return null;
    const nums = new Set((team.players || []).map((p) => p.num));
    if (!Array.isArray(s.lineup) || s.lineup.length !== 11 || !s.lineup.every((n) => nums.has(n)) || new Set(s.lineup).size !== 11) return null;
    if (typeof s.form !== 'string') return null;
    return { rec, duty: s.duty.slice(), lineup: s.lineup.slice(), form: s.form };
  } catch { return null; }
}
export function saveTactic(api, team, res, storage = globalThis.localStorage) {
  try { storage?.setItem(`su.tac.${team.code}`, JSON.stringify({ v: 1, preset: res.rec.preset, rec: api.encodeTac(res.rec), duty: res.duty, lineup: res.lineup, form: res.form })); } catch { /* private mode */ }
}
