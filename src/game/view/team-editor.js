// team-editor.js — PLAY → TEAM EDITOR (owner item 4; U6-front, D-U6-front-6). Imports a squad
// from a Wikipedia page (national team or tournament squads, any language edition the GAME
// parser knows: en / es …) through the MediaWiki API from the browser (origin=*), or from a
// pasted CSV / JSON (the manual fallback, e.g. for Transfermarkt data copied by hand — the
// game never scrapes Transfermarkt), previews it, and edits names, numbers, positions, the
// starting XI, the ten stats (estimated by GAME, editable), the formation and the kit. Teams
// are saved in localStorage (GAME's CUSTOM_KEY) and appear at the end of CHOOSE TEAMS; EXPORT
// copies the JSON / CSV to the clipboard (and downloads it).
// Imported real names stay user-local data (never shipped, CLAUDE.md "invented names").
//
//   const ed = createTeamEditor({ T, env });   // env: ui() lastDevice() textEntry(on, o) copy(text)
//                                              //      download(name, text) fetchText(url) → Promise<text>
//                                              //      importer() → Promise<teamimport module> wiki() → Promise<wiki module>
//                                              //      customs() → team[]  saveCustoms(team[])  onBack()
//   ed.open();  ed.handle(ev);  ed.draw(L);  ed.mode ('list' | 'import' | 'pick' | 'edit')
//
// Presentation only (menus).

import { r100, tenth } from '../r100.js';   // U65: ratings shown 1-100
import { drawText, drawTextC, drawTextR, fillRect, strokeRect, panel } from '../../engine/render/font.js';
import { drawSmall, foldAscii } from '../../engine/render/font3x5.js';
import { hexToRgb } from '../../engine/math/oklab.js';
import { ATTRS, ATTR_SHORT } from './tactics-api.js';

const W = 4, G = 8, R = 9, BLACK = 3;
/** The 16 kit colours (data/teams.json kitPalette, Amiga q12 grid). */
export const KIT_COLOURS = [['WHITE', '#F0F0F0'], ['BLACK', '#000000'], ['RED', '#F00000'], ['MAROON', '#901020'], ['ORANGE', '#F06020'],
  ['YELLOW', '#F0E000'], ['AMBER', '#F0B000'], ['SKY', '#70B0F0'], ['ROYAL', '#2050C0'], ['NAVY', '#102050'], ['GREEN', '#00A040'],
  ['DARKGREEN', '#006030'], ['GREY', '#909090'], ['PURPLE', '#6030A0'], ['PINK', '#E050A0'], ['LIME', '#90E070']];
const KIT_PARTS = [['shirt', 'SHIRT'], ['shirt2', 'TRIM'], ['shorts', 'SHORTS'], ['socks', 'SOCKS']];
const POSS = ['GK', 'DF', 'MF', 'FW'];
const LANGS = ['en', 'es', 'de', 'fr', 'it', 'pt', 'nl'];
const LIST_VIS = 16, ROW0 = 44, RH = 9;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const up = (s) => foldAscii(String(s ?? '')).toUpperCase();
const nearestKit = (hex) => {
  const c = hexToRgb(hex || '#F0F0F0');
  let bi = 0, bd = 1e9;
  KIT_COLOURS.forEach(([, h], i) => { const k = hexToRgb(h), a = k[0] - c[0], b = k[1] - c[1], e = k[2] - c[2], d = a * a + b * b + e * e; if (d < bd) { bd = d; bi = i; } });
  return bi;
};

export function createTeamEditor({ T, env = {} }) {
  const ed = { mode: 'list', t: 0, sel: 0, status: '', statusInk: W, team: null, dirty: false, area: 'list', psel: 0, fsel: 0, scroll: 0, act: 0 };
  const imp = { url: '', lang: 'en', year: 0, sel: 0, busy: false, squads: [], text: '' };
  let edit = null;      // { field, buf } while typing into a text field
  let mod = null, wiki = null;
  const U = () => env.ui?.()?.[0] ?? W;
  const msg = (s, ink = W) => { ed.status = s; ed.statusInk = ink; ed.statusT = ed.t; };
  async function mods() {
    if (!mod) mod = await env.importer();
    if (!wiki) wiki = env.wiki ? await env.wiki() : mod;
    return mod;
  }
  const customs = () => env.customs?.() || [];
  /** GAME's validateTeam → { ok, errors } (an array of errors from older drafts). */
  const errsOf = (M, t) => { if (!t) return ['not a team']; const v = M.validateTeam ? M.validateTeam(t, { formations: T }) : []; return Array.isArray(v) ? v : v?.ok ? [] : (v?.errors || ['invalid']); };
  const norm = (M, t) => (M.normalizeTeam ? M.normalizeTeam(t, { formations: T }) : t);

  function open() { ed.mode = 'list'; ed.sel = 0; ed.status = ''; edit = null; text(false); mods().catch((e) => msg(`IMPORTER MISSING: ${String(e.message || e).slice(0, 30)}`, R)); }
  function text(on) { env.textEntry?.(on, { full: true }); }

  // ---------------------------------------------------------------- list
  const listRows = () => ['import', 'paste', ...customs().map((t, i) => i), 'back'];
  function listFire() {
    const r = listRows()[ed.sel];
    if (r === 'import') { ed.mode = 'import'; imp.sel = 0; text(true); edit = { field: 'url', buf: imp.url }; msg('PASTE A WIKIPEDIA LINK OR TYPE A PAGE TITLE'); }
    else if (r === 'paste') { msg('PASTE (CTRL+V) A CSV OR A TEAM JSON NOW', U()); ed.pasteWait = true; text(true); }
    else if (r === 'back') env.onBack?.();
    else if (typeof r === 'number') {
      const t = customs()[r];
      if (ed.act === 0) startEdit(JSON.parse(JSON.stringify(t)), r);
      else if (ed.act === 1) exportTeam(t, 'json');
      else if (ed.act === 2) exportTeam(t, 'csv');
      else if (ed.act === 3) {
        if (ed.confirmDel === r) { const all = customs().slice(); all.splice(r, 1); env.saveCustoms?.(all); ed.confirmDel = -1; ed.sel = Math.min(ed.sel, listRows().length - 1); msg('TEAM DELETED'); }
        else { ed.confirmDel = r; msg('FIRE AGAIN TO DELETE IT', R); }
      }
    }
  }
  async function pasted(textIn) {
    ed.pasteWait = false; text(false);
    try {
      const M = await mods();
      let team = null;
      const s = String(textIn || '').trim();
      if (s.startsWith('{') || s.startsWith('[')) {
        const j = JSON.parse(s);
        team = Array.isArray(j) ? j[0] : j.teams ? j.teams[0] : j;
        team = norm(M, team);
      } else {
        // a CSV (EXPORT CSV format, or a spreadsheet), else a squad table copied by hand from a
        // stats site (GAME's teamFromPaste: number, name, position, market value lines)
        try { team = M.teamFromCsv(s, { name: 'PASTED TEAM', formations: T }); } catch { team = null; }
        if ((!team || (team.players || []).length < 11) && M.teamFromPaste) team = M.teamFromPaste(s, { name: 'PASTED TEAM', formations: T }) || team;
      }
      const errs = errsOf(M, team);
      if (errs.length) { msg(`BAD TEAM: ${up(errs[0]).slice(0, 40)}`, R); return; }
      startEdit(team, -1);
      msg('PASTED: CHECK IT AND SAVE', U());
    } catch (e) { msg(`CANNOT READ IT: ${up(e.message || e).slice(0, 36)}`, R); }
  }

  // ---------------------------------------------------------------- import
  const IMP_ROWS = ['url', 'lang', 'year', 'fetch', 'back'];
  const impOpts = (ref, squad) => ({ lang: imp.lang, title: ref.title, squad, formations: T, teamsJson: env.shipped?.() || undefined, ...(imp.year ? { year: imp.year } : {}) });
  /** Build squad i of the fetched page (GAME parses once per pick; pure, fast). */
  async function pickSquad(i) {
    const M = await mods();
    const res = M.importFromWikitext(imp.text, impOpts(imp.ref || { title: imp.url }, i));
    if (!res.team) { msg(`SQUAD ${i + 1}: ${up((res.warnings || [])[0] || 'NOT READABLE').slice(0, 30)}`, R); return; }
    startEdit(res.team, -1);
    msg(`IMPORTED ${res.team.players.length} PLAYERS: CHECK AND SAVE`, U());
  }
  async function fetchPage() {
    if (imp.busy) return;
    try {
      const M = await mods();
      const ref = (wiki.parseWikiRef || M.parseWikiRef)(imp.url, imp.lang);
      if (!ref) { msg('NOT A WIKIPEDIA PAGE OR TITLE', R); return; }
      imp.lang = ref.lang || imp.lang;
      imp.busy = true; msg(`FETCHING ${up(ref.title).slice(0, 34)}...`);
      // GAME's wikiApiUrl(ref) → action=parse&prop=wikitext&origin=* (CORS-open, no proxy)
      const url = (wiki.wikiApiUrl || M.wikiApiUrl)({ ...ref, lang: imp.lang });
      const body = await env.fetchText(url);
      let j = null;
      try { j = JSON.parse(body); } catch { j = null; }
      if (j?.error) throw new Error(j.error.info || j.error.code || 'no page');
      const wt = (wiki.wikitextOf || M.wikitextOf) ? (wiki.wikitextOf || M.wikitextOf)(j ?? body) : (j?.parse?.wikitext?.['*'] ?? j?.parse?.wikitext);
      if (typeof wt !== 'string' || !wt) throw new Error('no page');
      imp.text = wt;
      imp.ref = ref;
      const res = M.importFromWikitext(wt, impOpts(ref, 0));
      imp.squads = (res.squads || []).map((q) => ({ heading: q.heading, n: q.players | 0 }));
      imp.busy = false;
      if (!imp.squads.length || !res.team) { msg('NO SQUAD FOUND ON THAT PAGE', R); return; }
      if (imp.squads.length === 1) { startEdit(res.team, -1); msg(`IMPORTED ${res.team.players.length} PLAYERS: CHECK AND SAVE`, U()); return; }
      ed.mode = 'pick'; imp.sel = 0; text(false);
      msg(`${imp.squads.length} SQUADS ON THE PAGE: PICK ONE`, U());
    } catch (e) {
      imp.busy = false;
      const s = String(e?.status || e?.message || e);
      msg(/429|rate|busy/i.test(s) ? 'WIKIPEDIA IS BUSY: TRY AGAIN IN A MINUTE' : /fetch|network|failed/i.test(s) ? 'NO CONNECTION TO WIKIPEDIA' : `IMPORT FAILED: ${up(s).slice(0, 32)}`, R);
    }
  }

  // ---------------------------------------------------------------- edit
  function startEdit(team, index) {
    ed.team = team; ed.index = index; ed.mode = 'edit'; ed.area = 'list'; ed.psel = 0; ed.fsel = 0; ed.scroll = 0; ed.dirty = index < 0; edit = null; text(false);
    team.kits = team.kits || {};
    team.kits.home = team.kits.home || { pattern: 'plain', shirt: '#F0F0F0', shirt2: '#F0F0F0', shorts: '#000000', socks: '#F0F0F0' };
  }
  const players = () => ed.team?.players || [];
  const TEAM_FIELDS = ['code', 'name', 'formation', 'shirt', 'shirt2', 'shorts', 'socks'];
  const PL_FIELDS = ['num', 'name', 'short', 'pos', 'starter', ...ATTRS];
  function teamFieldChange(f, d) {
    const t = ed.team;
    if (f === 'formation') {
      const fs = Object.keys(T.formations || { '4-4-2': 1 });
      t.formation = fs[(fs.indexOf(t.formation) + d + fs.length) % fs.length];
    } else if (KIT_PARTS.some(([k]) => k === f)) {
      const k = t.kits.home, i = (nearestKit(k[f]) + d + KIT_COLOURS.length) % KIT_COLOURS.length;
      k[f] = KIT_COLOURS[i][1]; delete k.q12; delete k.kit16;
    } else return;
    ed.dirty = true;
  }
  function playerFieldChange(p, f, d) {
    if (!p) return;
    if (f === 'num') { const used = new Set(players().map((q) => q.num)); let n = p.num; do n = clamp(n + d, 1, 99); while (used.has(n) && n > 1 && n < 99); if (!used.has(n)) p.num = n; }
    else if (f === 'pos') p.pos = POSS[(POSS.indexOf(p.pos) + d + 4) % 4];
    else if (f === 'starter') {
      const n = players().filter((q) => q.starter).length;
      if (p.starter) p.starter = false; else if (n < 11) p.starter = true; else { msg('11 STARTERS ALREADY: TAKE ONE OUT FIRST', R); return; }
    } else if (ATTRS.includes(f)) p[f] = tenth((p[f] ?? 5) + d / 10);
    else return;
    ed.dirty = true;
  }
  function beginText(field, cur) { edit = { field, buf: String(cur ?? '') }; text(true); }
  function commitText() {
    if (!edit) return;
    const v = edit.buf.trim(), f = edit.field, p = players()[ed.psel];
    if (f === 'url') imp.url = v;
    else if (f === 'code') ed.team.code = up(v).replace(/[^A-Z0-9]/g, '').slice(0, 3) || ed.team.code;
    else if (f === 'name') { if (ed.area === 'team') { ed.team.name = v || ed.team.name; ed.team.short = up(ed.team.name).slice(0, 12); } else if (p && v) { p.name = v; } }
    else if (f === 'short' && p && v) { p.short = up(v).slice(0, 12); p.shortAscii = p.short; }
    edit = null; ed.dirty = true;
    if (ed.mode !== 'import') text(false);
  }
  function ovr(p) { const ks = p.pos === 'GK' ? ['keeping', 'positioning', 'speed'] : p.pos === 'DF' ? ['tackling', 'positioning', 'heading', 'speed'] : p.pos === 'MF' ? ['passing', 'vision', 'dribbling', 'endurance'] : ['shooting', 'speed', 'dribbling', 'heading']; return Math.round(10 * ks.reduce((a, k) => a + (p[k] ?? 5), 0) / ks.length); }
  async function save() {
    try {
      const M = await mods();
      let t = norm(M, ed.team);
      const errs = errsOf(M, t);
      if (errs.length) { msg(`CANNOT SAVE: ${up(errs[0]).slice(0, 38)}`, R); return; }
      t = { ...t, custom: true };
      const all = customs().slice();
      if (ed.index >= 0 && ed.index < all.length) all[ed.index] = t; else { all.push(t); ed.index = all.length - 1; }
      env.saveCustoms?.(all);
      ed.team = JSON.parse(JSON.stringify(t)); ed.dirty = false;
      msg(`SAVED: ${up(t.name).slice(0, 20)} IS IN CHOOSE TEAMS`, U());
    } catch (e) { msg(`SAVE FAILED: ${up(e.message || e).slice(0, 36)}`, R); }
  }
  async function exportTeam(t, kind) {
    try {
      const M = await mods();
      const s = kind === 'csv' ? M.teamToCsv(t) : JSON.stringify(t, null, 1);
      const name = `${(t.code || 'team').replace(/[^A-Za-z0-9]/g, '')}-${(t.year || '')}.${kind}`;
      env.copy?.(s); env.download?.(name, s);
      msg(`${kind.toUpperCase()} COPIED (${s.length} BYTES) + DOWNLOADED`, U());
    } catch (e) { msg(`EXPORT FAILED: ${up(e.message || e).slice(0, 34)}`, R); }
  }
  const ACTIONS = ['SAVE', 'EXPORT JSON', 'EXPORT CSV', 'BACK'];
  function action(i) {
    if (i === 0) save();
    else if (i === 1) exportTeam(ed.team, 'json');
    else if (i === 2) exportTeam(ed.team, 'csv');
    else leaveEdit();
  }
  function leaveEdit() {
    if (ed.dirty && !ed.sureLeave) { ed.sureLeave = true; msg('NOT SAVED: BACK AGAIN TO DROP THE CHANGES', R); return; }
    ed.sureLeave = false; ed.mode = 'list'; ed.sel = 0; edit = null; text(false);
  }
  function keepVisible() { if (ed.psel < ed.scroll) ed.scroll = ed.psel; if (ed.psel >= ed.scroll + LIST_VIS) ed.scroll = ed.psel - LIST_VIS + 1; }

  // ---------------------------------------------------------------- input
  function handle(ev) {
    const t = ev.type;
    if (t === 'pdown' || t === 'pmove' || t === 'pup' || t === 'pcancel') return true;
    if (edit) {
      if (t === 'char') { edit.buf = (edit.buf + ev.ch).slice(0, 200); return true; }
      if (t === 'paste') { edit.buf = (edit.buf + ev.text).replace(/\s+/g, ' ').slice(0, 300); if (edit.field === 'url') { commitText(); fetchPage(); } return true; }
      if (t === 'back' && ev.code === 'Backspace') { edit.buf = edit.buf.slice(0, -1); return true; }
      if (t === 'fire' || (t === 'tap' && ed.mode !== 'import')) { commitText(); if (ed.mode === 'import' && imp.sel === 0) fetchPage(); return true; }
      if (t === 'back') { edit = null; if (ed.mode !== 'import') text(false); else { ed.mode = 'list'; text(false); } return true; }
      if (t !== 'tap' && t !== 'up' && t !== 'down') return true;
      commitText();
    }
    if (t === 'paste' && (ed.mode === 'list' || ed.pasteWait)) { pasted(ev.text); return true; }
    if (ed.mode === 'list') return listKey(ev);
    if (ed.mode === 'import') return importKey(ev);
    if (ed.mode === 'pick') return pickKey(ev);
    return editKey(ev);
  }
  function listKey(ev) {
    const t = ev.type, n = listRows().length;
    if (t === 'tap') {
      const i = Math.floor((ev.y - 40 + 2) / 11);
      if (i < 0 || i >= n) return true;
      if (typeof listRows()[i] === 'number' && ev.x >= 200) ed.act = clamp(Math.floor((ev.x - 200) / 29), 0, 3);
      if (ed.sel === i || typeof listRows()[i] !== 'number') { ed.sel = i; listFire(); } else ed.sel = i;
      return true;
    }
    if (t === 'up') { ed.sel = (ed.sel - 1 + n) % n; ed.confirmDel = -1; }
    else if (t === 'down') { ed.sel = (ed.sel + 1) % n; ed.confirmDel = -1; }
    else if (t === 'left' || t === 'right') { ed.act = (ed.act + (t === 'left' ? 3 : 1)) % 4; ed.confirmDel = -1; }
    else if (t === 'fire') listFire();
    else if (t === 'back') { if (ed.pasteWait) { ed.pasteWait = false; text(false); msg(''); } else env.onBack?.(); }
    return true;
  }
  function importKey(ev) {
    const t = ev.type, n = IMP_ROWS.length;
    if (t === 'tap') {
      const i = Math.floor((ev.y - 60 + 3) / 16);
      if (i < 0 || i >= n) return true;
      imp.sel = i; ev = { type: 'fire' };
    }
    const k = ev.type;
    if (k === 'up') imp.sel = (imp.sel - 1 + n) % n;
    else if (k === 'down') imp.sel = (imp.sel + 1) % n;
    else if (k === 'left' || k === 'right') {
      const d = k === 'left' ? -1 : 1;
      if (IMP_ROWS[imp.sel] === 'lang') imp.lang = LANGS[(LANGS.indexOf(imp.lang) + d + LANGS.length) % LANGS.length];
      if (IMP_ROWS[imp.sel] === 'year') imp.year = imp.year ? clamp(imp.year + d, 1930, 2030) : 2026 + Math.min(0, d);
    } else if (k === 'fire') {
      const r = IMP_ROWS[imp.sel];
      if (r === 'url') beginText('url', imp.url);
      else if (r === 'fetch') fetchPage();
      else if (r === 'back') { ed.mode = 'list'; text(false); }
      else if (r === 'year') imp.year = 0;
    } else if (k === 'back') { ed.mode = 'list'; text(false); }
    return true;
  }
  function pickKey(ev) {
    const t = ev.type, n = imp.squads.length;
    if (t === 'tap') { const i = Math.floor((ev.y - 44 + 2) / 9); if (i >= 0 && i < n) { imp.sel = i; pickSquad(i); } return true; }
    if (t === 'up') imp.sel = (imp.sel - 1 + n) % n;
    else if (t === 'down') imp.sel = (imp.sel + 1) % n;
    else if (t === 'fire') pickSquad(imp.sel);
    else if (t === 'back') { ed.mode = 'import'; text(true); }
    return true;
  }
  function editKey(ev) {
    const t = ev.type, P = players();
    if (t !== 'back') ed.sureLeave = false;
    if (t === 'tap') return editTap(ev);
    if (t === 'tabNext' || t === 'tabPrev') {
      const A = ['team', 'list', 'player', 'actions'];
      ed.area = A[(A.indexOf(ed.area) + (t === 'tabNext' ? 1 : 3)) % 4]; ed.fsel = 0; return true;
    }
    if (t === 'back') {
      if (ed.area === 'player' || ed.area === 'team' || ed.area === 'actions') { ed.area = 'list'; return true; }
      leaveEdit(); return true;
    }
    if (t === 'pause') { save(); return true; }
    if (ed.area === 'list') {
      if (t === 'up') ed.psel = (ed.psel - 1 + P.length) % P.length;
      else if (t === 'down') ed.psel = (ed.psel + 1) % P.length;
      else if (t === 'fire' || t === 'right') { ed.area = 'player'; ed.fsel = 0; }
      else if (t === 'left') { ed.area = 'team'; ed.fsel = 0; }
      keepVisible();
      return true;
    }
    if (ed.area === 'player') {
      const n = PL_FIELDS.length, f = PL_FIELDS[ed.fsel];
      if (t === 'up') { if (ed.fsel === 0) ed.area = 'list'; else ed.fsel--; }
      else if (t === 'down') ed.fsel = Math.min(n - 1, ed.fsel + 1);
      else if (t === 'left' || t === 'right') playerFieldChange(P[ed.psel], f, t === 'left' ? -1 : 1);
      else if (t === 'fire') { if (f === 'name' || f === 'short') beginText(f, P[ed.psel]?.[f === 'short' ? 'short' : 'name']); else playerFieldChange(P[ed.psel], f, 1); }
      return true;
    }
    if (ed.area === 'team') {
      const n = TEAM_FIELDS.length, f = TEAM_FIELDS[ed.fsel];
      if (t === 'up') ed.fsel = (ed.fsel - 1 + n) % n;
      else if (t === 'down') ed.fsel = (ed.fsel + 1) % n;
      else if (t === 'left' || t === 'right') teamFieldChange(f, t === 'left' ? -1 : 1);
      else if (t === 'fire') { if (f === 'code' || f === 'name') beginText(f, ed.team[f]); else teamFieldChange(f, 1); }
      return true;
    }
    // actions
    if (t === 'left' || t === 'up') ed.act = (ed.act + 3) % 4;
    else if (t === 'right' || t === 'down') ed.act = (ed.act + 1) % 4;
    else if (t === 'fire') action(ed.act);
    return true;
  }
  function editTap(ev) {
    const x = ev.x, y = ev.y;
    // team fields (y 18..36)
    if (y >= 16 && y < 26) { ed.area = 'team'; ed.fsel = x < 52 ? 0 : x < 200 ? 1 : 2; if (ed.fsel <= 1) beginText(TEAM_FIELDS[ed.fsel], ed.team[TEAM_FIELDS[ed.fsel]]); else teamFieldChange('formation', 1); return true; }
    if (y >= 26 && y < 37) { ed.area = 'team'; const i = clamp(Math.floor((x - 40) / 64), 0, 3); ed.fsel = 3 + i; teamFieldChange(KIT_PARTS[i][0], 1); return true; }
    if (y >= 230 && y < 242) { const i = clamp(Math.floor((x - 6) / 78), 0, 3); ed.area = 'actions'; ed.act = i; action(i); return true; }
    if (x < 152 && y >= ROW0 - 1 && y < ROW0 - 1 + LIST_VIS * RH) {
      const i = ed.scroll + Math.floor((y - ROW0 + 1) / RH);
      if (i < players().length) { ed.psel = i; ed.area = 'list'; }
      return true;
    }
    if (x >= 156 && y >= ROW0 - 1) {
      const i = Math.floor((y - ROW0 + 1) / RH);
      if (i >= 0 && i < PL_FIELDS.length) {
        ed.area = 'player'; ed.fsel = i;
        const f = PL_FIELDS[i], p = players()[ed.psel];
        if (f === 'name' || f === 'short') beginText(f, p?.[f]);
        else playerFieldChange(p, f, x < 236 ? -1 : 1);
      }
    }
    return true;
  }

  // ---------------------------------------------------------------- drawing
  function field(L, label, value, x, y, focus, lw = 40) {
    drawText(L, label, x, y, focus ? W : G);
    const typing = edit && focus;
    const v = typing ? `${up(edit.buf).slice(-24)}${(ed.t % 30) < 15 ? '_' : ' '}` : value;
    drawText(L, v, x + lw, y, typing ? W : U());
  }
  function draw(L) {
    ed.t++;
    L.dim = true;
    const u = U();
    panel(L, 2, 2, 317, 253, { border: u });
    if (ed.mode === 'edit') drawEdit(L, u);
    else if (ed.mode === 'import') drawImport(L, u);
    else if (ed.mode === 'pick') drawPick(L, u);
    else drawList(L, u);
    if (ed.status && ed.t - (ed.statusT ?? 0) < 600) drawTextC(L, ed.status.slice(0, 51), ed.mode === 'edit' ? 213 : 222, ed.statusInk);
  }
  function drawList(L, u) {
    drawTextC(L, 'TEAM EDITOR', 8, W, { scale: 2 });
    drawTextC(L, 'REAL SQUADS FROM WIKIPEDIA, OR YOUR OWN', 26, G);
    const rows = listRows();
    rows.forEach((r, i) => {
      const y = 40 + 11 * i, sel = i === ed.sel;
      if (y > 186) return;
      if (sel) fillRect(L, 4, y - 2, 315, y + 8, BLACK);
      if (sel && (ed.t % 30) < 20) drawText(L, '▶', 8, y, R);
      if (r === 'import') drawText(L, 'IMPORT FROM WIKIPEDIA', 18, y, sel ? u : W);
      else if (r === 'paste') drawText(L, 'PASTE A CSV OR TEAM JSON', 18, y, sel ? u : W);
      else if (r === 'back') drawText(L, 'BACK', 18, y, sel ? u : W);
      else {
        const t = customs()[r];
        drawText(L, `${up(t.code).slice(0, 3).padEnd(3)} ${up(t.name).slice(0, 18)}`, 18, y, W);
        drawSmall(L, `${t.players?.length || 0}P ${t.year || ''}`, 160, y + 1, G);
        ['EDIT', 'JSON', 'CSV', 'DEL'].forEach((a, k) => drawText(L, a, 200 + 29 * k, y, sel && ed.act === k ? (k === 3 ? R : u) : G));
      }
    });
    if (!customs().length) drawTextC(L, 'NO TEAMS YET', 40 + 11 * 3, G);
    drawSmall(L, 'IMPORTED NAMES STAY ON THIS DEVICE. TRANSFERMARKT CANNOT BE READ BY THE GAME:', 8, 200, G);
    drawSmall(L, 'COPY ITS SQUAD BY HAND AS CSV (NUM,NAME,POS,AGE,CAPS,GOALS,CLUB) AND PASTE IT.', 8, 207, G);
    const d = env.lastDevice?.();
    drawTextC(L, d === 'touch' ? 'TAP A ROW' : `▲▼ ROW  ◀▶ ACTION  ${d === 'key' ? 'ENTER' : 'A'}:OK  ${d === 'key' ? 'CTRL+V' : ''}`, 242, G);
  }
  function drawImport(L, u) {
    drawTextC(L, 'IMPORT FROM WIKIPEDIA', 10, W, { scale: 2 });
    drawTextC(L, 'NATIONAL TEAM OR TOURNAMENT SQUADS PAGE', 30, G);
    drawTextC(L, 'E.G. EN.WIKIPEDIA.ORG/WIKI/1986_FIFA_WORLD_CUP_SQUADS', 40, G);
    const rows = [
      ['PAGE', imp.url ? up(imp.url.replace(/^https?:\/\//, '')).slice(-38) : '(PASTE OR TYPE)'],
      ['LANGUAGE', imp.lang.toUpperCase()],
      ['YEAR', imp.year ? String(imp.year) : 'FROM THE PAGE'],
      ['FETCH', imp.busy ? `LOADING${'...'.slice(0, (ed.t >> 4) % 4)}` : ''],
      ['BACK', ''],
    ];
    rows.forEach(([lab, val], i) => {
      const y = 60 + 16 * i, sel = i === imp.sel;
      if (sel) fillRect(L, 4, y - 3, 315, y + 9, BLACK);
      if (lab === 'FETCH' || lab === 'BACK') { drawText(L, lab, 18, y, sel ? u : W); drawText(L, val, 60, y, G); if (sel && (ed.t % 30) < 20) drawText(L, '▶', 8, y, R); return; }
      if (i === 0) field(L, lab, val, 18, y, sel && !!edit, 60);
      else { drawText(L, lab, 18, y, sel ? W : G); drawText(L, val, 78, y, u); if (sel) { drawText(L, '◀', 68, y, R); drawText(L, '▶', 78 + 6 * val.length + 3, y, R); } }
    });
    drawSmall(L, 'THE GAME READS THE PAGE TEXT THROUGH THE WIKIPEDIA API (ONE REQUEST).', 8, 150, G);
    drawSmall(L, 'STATS ARE ESTIMATED FROM POSITION, AGE, CAPS, GOALS AND CLUB: EDIT THEM AFTER.', 8, 157, G);
    const d = env.lastDevice?.();
    drawTextC(L, edit ? 'TYPE OR PASTE  ENTER:FETCH  ESC:CANCEL' : d === 'touch' ? 'TAP PAGE TO TYPE' : '▲▼ ROW  ◀▶ CHANGE  ENTER:OK', 242, G);
  }
  function drawPick(L, u) {
    drawTextC(L, 'PICK A SQUAD', 10, W, { scale: 2 });
    drawTextC(L, `${imp.squads.length} SQUADS FOUND`, 30, G);
    const first = clamp(imp.sel - 8, 0, Math.max(0, imp.squads.length - 18));
    imp.squads.slice(first, first + 18).forEach((t, j) => {
      const i = first + j, y = 44 + 9 * j, sel = i === imp.sel;
      if (sel) fillRect(L, 4, y - 1, 315, y + 7, BLACK);
      drawText(L, up(t.heading || `SQUAD ${i + 1}`).slice(0, 34), 12, y, sel ? u : W);
      drawTextR(L, `${t.n}`, 300, y, G);
    });
    drawTextC(L, '▲▼ SQUAD  FIRE:EDIT  BACK', 242, G);
  }
  function drawEdit(L, u) {
    const t = ed.team, P = players(), tf = ed.area === 'team';
    // team row
    field(L, 'CODE', up(t.code).slice(0, 3), 6, 17, tf && ed.fsel === 0, 28);
    field(L, 'NAME', up(t.name).slice(0, 18), 58, 17, tf && ed.fsel === 1, 28);
    drawText(L, t.formation || '4-4-2', 270, 17, tf && ed.fsel === 2 ? W : u);
    if (tf && ed.fsel === 2) { drawText(L, '◀', 262, 17, R); drawText(L, '▶', 302, 17, R); }
    // kit row: 4 swatches with names
    drawText(L, 'KIT', 6, 28, G);
    KIT_PARTS.forEach(([k, lab], i) => {
      const x = 40 + 64 * i, hex = t.kits.home[k] || '#F0F0F0', sel = tf && ed.fsel === 3 + i;
      const ink = env.ink?.(hexToRgb(hex)) ?? W;
      fillRect(L, x, 28, x + 8, 34, ink >= 0 ? ink : W); strokeRect(L, x - 1, 27, x + 9, 35, sel ? W : BLACK);
      drawSmall(L, `${lab} ${KIT_COLOURS[nearestKit(hex)][0]}`, x + 12, 29, sel ? W : G);
    });
    fillRect(L, 3, 36, 316, 36, BLACK);
    // player list
    drawSmall(L, '#  NAME', 6, 37, G, { shadow: -1 }); drawSmall(L, 'POS OVR XI', 106, 37, G, { shadow: -1 });
    for (let j = 0; j < LIST_VIS && ed.scroll + j < P.length; j++) {
      const i = ed.scroll + j, p = P[i], y = ROW0 + RH * j, sel = i === ed.psel;
      if (sel) fillRect(L, 3, y - 1, 151, y + 7, ed.area === 'list' ? BLACK : 7);
      if (sel && ed.area !== 'list') strokeRect(L, 3, y - 1, 151, y + 7, G);
      drawTextR(L, String(p.num), 15, y, p.starter ? W : G);
      drawText(L, up(p.short || p.name).slice(0, 13), 19, y, p.starter ? W : G);
      drawText(L, p.pos, 100, y, G);
      const o = ovr(p);
      drawTextR(L, String(o), 133, y, o >= 75 ? u : o < 55 ? G : W);
      if (p.starter) fillRect(L, 140, y + 2, 143, y + 5, u);
    }
    if (P.length > LIST_VIS) drawSmall(L, `${ed.scroll + 1}-${Math.min(P.length, ed.scroll + LIST_VIS)} OF ${P.length}`, 100, ROW0 + RH * LIST_VIS + 1, G);
    drawSmall(L, `XI ${P.filter((p) => p.starter).length}/11`, 6, ROW0 + RH * LIST_VIS + 1, P.filter((p) => p.starter).length === 11 ? G : R);
    // player fields
    fillRect(L, 153, 39, 153, 218, BLACK);
    const p = P[ed.psel];
    if (p) {
      const pf = ed.area === 'player';
      PL_FIELDS.forEach((f, i) => {
        const y = ROW0 + RH * i, sel = pf && i === ed.fsel;
        if (sel) fillRect(L, 155, y - 1, 315, y + 7, BLACK);
        if (f === 'name' || f === 'short') { field(L, f === 'name' ? 'NAME' : 'SHORT', up(f === 'name' ? p.name : p.short).slice(0, 20), 158, y, sel, 38); return; }
        if (f === 'num' || f === 'pos' || f === 'starter') {
          drawText(L, f === 'num' ? 'NUMBER' : f === 'pos' ? 'POSITION' : 'STARTER', 158, y, sel ? W : G);
          drawText(L, f === 'num' ? String(p.num) : f === 'pos' ? p.pos : p.starter ? 'YES' : 'NO', 222, y, u);
          if (sel) { drawText(L, '◀', 212, y, R); drawText(L, '▶', 250, y, R); }
          return;
        }
        const ai = ATTRS.indexOf(f), v = p[f] ?? 5;
        drawText(L, ATTR_SHORT[ai], 158, y, sel ? W : G);
        for (let k = 0; k < 10; k++) fillRect(L, 186 + 5 * k, y + 1, 189 + 5 * k, y + 5, k < Math.round(v) ? (v >= 8 ? u : v <= 4 ? G : W) : BLACK);
        drawTextR(L, r100(v), 250, y, W);
        if (sel) { drawText(L, '◀', 176, y, R); drawText(L, '▶', 254, y, R); }
      });
      const info = [p.age ? `AGE ${p.age}` : '', p.caps != null ? `CAPS ${p.caps}` : '', p.goals != null ? `GOALS ${p.goals}` : ''].filter(Boolean).join('  ');
      if (info) drawSmall(L, info, 158, ROW0 + RH * PL_FIELDS.length + 1, G);
      if (p.club) drawSmall(L, `CLUB ${up(p.club).slice(0, 34)}`, 158, ROW0 + RH * PL_FIELDS.length + 8, G);
    }
    fillRect(L, 3, 227, 316, 227, BLACK);
    ACTIONS.forEach((a, i) => {
      const x = 6 + 78 * i, sel = ed.area === 'actions' && ed.act === i;
      if (sel) fillRect(L, x - 2, 229, x + 74, 239, BLACK);
      drawText(L, a, x, 231, sel ? u : i === 0 && ed.dirty ? u : W);
    });
    const d = env.lastDevice?.(), k = d === 'key' ? ['Q/E', 'ENTER', 'ESC', 'P'] : ['LB/RB', 'A', 'B', 'START'];
    drawText(L, d === 'touch' ? 'TAP A FIELD: ◀ LEFT HALF  ▶ RIGHT HALF' : `${k[0]}:AREA  ▲▼ FIELD  ◀▶ VALUE  ${k[1]}:EDIT  ${k[3]}:SAVE`, 6, 244, G);
    if (ed.dirty) drawSmall(L, 'NOT SAVED', 272, 5, R);
    drawSmall(L, t.source?.title ? `FROM ${up(t.source.lang || '')} WIKIPEDIA: ${up(t.source.title).slice(0, 40)}` : '', 6, 5, G);
  }

  Object.assign(ed, { open, handle, draw, startEdit, imp, save, fetchPage, pasted });
  /** U21 G2: what the v2 editor (view/cup-ui/editor.js) uses; the same state and actions as the legacy screen. */
  ed.v2 = {
    customs, players, msg, ovr, teamFieldChange, playerFieldChange, pickSquad, exportTeam, nearestKit,
    KIT_COLOURS, KIT_PARTS, POSS, LANGS, ATTRS, ATTR_SHORT,
    formations: () => Object.keys(T.formations || { '4-4-2': 1 }),
    u: up,
    /** Open the import page (no legacy text capture: v2 text boxes take the keys). */
    openImport() { ed.mode = 'import'; imp.sel = 0; edit = null; text(false); },
    /** Leave the editor screen (menus back). */
    back() { edit = null; text(false); env.onBack?.(); },
    /** Edit a copy of custom team i. */
    editTeam(i) { const t = customs()[i]; if (t) startEdit(JSON.parse(JSON.stringify(t)), i); },
    deleteTeam(i) {
      const all = customs().slice();
      if (i < 0 || i >= all.length) return false;
      const name = up(all[i].name);
      all.splice(i, 1); env.saveCustoms?.(all); ed.confirmDel = -1; ed.sel = Math.min(ed.sel, all.length + 2);
      msg(`TEAM DELETED: ${name.slice(0, 24)}`);
      return true;
    },
    /** Leave the edit page without saving (v2 asks first with a modal). */
    dropEdit() { ed.sureLeave = false; ed.dirty = false; ed.mode = 'list'; ed.sel = 0; edit = null; text(false); },
    /** Index of another custom team with the same code (save would add a second one), or -1. */
    clashIndex() {
      const code = up(ed.team?.code || '');
      if (!code || ed.index >= 0) return -1;
      return customs().findIndex((t) => up(t.code) === code);
    },
    setIndex(i) { ed.index = i; },
    /** Text fields (no legacy edit buffer): set the value directly. */
    setText(field, v) {
      const p = players()[ed.psel];
      v = String(v ?? '');
      if (field === 'url') { imp.url = v.slice(0, 300); return; }
      if (field === 'code') ed.team.code = up(v).replace(/[^A-Z0-9]/g, '').slice(0, 3);
      else if (field === 'name') { ed.team.name = v.slice(0, 40); ed.team.short = up(ed.team.name).slice(0, 12); }
      else if (field === 'pname' && p) p.name = v.slice(0, 40);
      else if (field === 'short' && p) { p.short = up(v).slice(0, 12); p.shortAscii = p.short; }
      ed.dirty = true;
    },
    get busy() { return imp.busy; },
  };
  return ed;
}
