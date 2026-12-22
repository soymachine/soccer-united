// U6 (D-U6-game-7): custom / imported teams. Builds teams.json-schema team objects from a
// Wikipedia squad (wiki.js + estimate.js), from CSV, or from a pasted squad table (e.g. copied
// by hand from Transfermarkt — never scraped, see DECISIONS D-U6-game-7), validates and
// normalizes untrusted team data (localStorage, the online peer), packs it for the room setup
// and merges custom teams into the teams list.
//
// Policy (CLAUDE.md): shipped data/teams.json stays invented. Imported real teams are
// user-local only: localStorage key CUSTOM_KEY in the browser, git-ignored data/teams-custom/
// for the CLI. Nothing here touches window or the network.

import { parseWikitext, wikitextOf, yearOf, normPos, plain } from './wiki.js';
import { ATTRS, estimateAttrs, squadStrength, guessFormation, lookFor, fold, hash32 } from './estimate.js';

export { parseWikiRef, wikiApiUrl, parseWikitext, wikitextOf } from './wiki.js';
export { estimateAttrs, clubStrength, guessFormation, ATTRS } from './estimate.js';

export const CUSTOM_KEY = 'su.customTeams';
export const MAX_SQUAD = 26;
export const POSITIONS = Object.freeze(['GK', 'DF', 'MF', 'FW']);
const ROLE_OK = new Set(['GK', 'CB', 'RB', 'LB', 'SW', 'RWB', 'LWB', 'DM', 'CM', 'RCM', 'LCM', 'RM', 'LM', 'AM', 'CAM', 'RW', 'LW', 'ST', 'CF']);
const BENCH_ROLE = { GK: 'GK', DF: 'CB', MF: 'CM', FW: 'ST' };
const HAIR_COLORS = ['black', 'blond', 'brown', 'darkbrown', 'none', 'red'];
const HAIR_STYLES = ['afro', 'bald', 'curly', 'long', 'ponytail', 'short'];
const PATTERNS = ['plain', 'vstripes', 'hstripes', 'sleeves', 'checks', 'sash'];

// formation → counts + slot tags (fallback when no formations json is given)
const DEF_FORMS = {
  '4-4-2': ['GK', 'RB', 'CB', 'CB', 'LB', 'RM', 'CM', 'CM', 'LM', 'ST', 'ST'],
  '4-3-3': ['GK', 'RB', 'CB', 'CB', 'LB', 'CM', 'CM', 'CM', 'RW', 'ST', 'LW'],
  '5-3-2': ['GK', 'RB', 'CB', 'CB', 'CB', 'LB', 'CM', 'CM', 'CM', 'ST', 'ST'],
  '3-5-2': ['GK', 'CB', 'CB', 'CB', 'RM', 'CM', 'CM', 'CM', 'LM', 'ST', 'ST'],
  '4-2-3-1': ['GK', 'RB', 'CB', 'CB', 'LB', 'DM', 'DM', 'RM', 'AM', 'LM', 'ST'],
  '4-5-1': ['GK', 'RB', 'CB', 'CB', 'LB', 'RM', 'CM', 'CM', 'CM', 'LM', 'ST'],
};
const ROLE_POS = (tag) => (tag === 'GK' ? 'GK' : /^(RB|CB|LB|SW|RWB|LWB)$/.test(tag) ? 'DF' : /^(ST|CF|RW|LW)$/.test(tag) ? 'FW' : 'MF');

/** { name: { DF, MF, FW, tags: [11 slot tags] } } from data/formations.json (or T with .formations), or the built-in set. */
export function formationCounts(src) {
  const f = src?.formations?.formations ?? src?.formations ?? null;
  const out = {};
  if (f && typeof f === 'object') {
    for (const [name, v] of Object.entries(f)) {
      if (!Array.isArray(v?.slots) || v.slots.length !== 11) continue;
      const c = { DF: 0, MF: 0, FW: 0, tags: [] };
      for (const s of v.slots) { if (c[s.role] !== undefined) c[s.role]++; c.tags.push(s.tag); }
      out[name] = c;
    }
  }
  if (!Object.keys(out).length) {
    for (const [name, tags] of Object.entries(DEF_FORMS)) {
      const c = { DF: 0, MF: 0, FW: 0, tags };
      for (const t of tags) if (t !== 'GK') c[ROLE_POS(t)]++;
      out[name] = c;
    }
  }
  return out;
}

const PARTICLES = new Set(['de', 'da', 'do', 'dos', 'das', 'del', 'van', 'von', 'der', 'den', 'di', 'la', 'le', 'el', 'mac', 'st', 'ter', 'ten', 'bin', 'al']);
export function asciiUpper(s) { return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'SS').replace(/[^A-Za-z0-9 '.-]/g, '').toUpperCase(); }
/** Shirt name: the surname (with a leading particle), upper case, ≤ 12 chars. Single-name players keep it. */
export function shortName(name) {
  const w = String(name ?? '').replace(/\(.*?\)/g, '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '?';
  let k = w.length - 1;
  while (k > 0 && PARTICLES.has(w[k - 1].toLowerCase()) && w.length - k < 3) k--;
  if (k === 0 && w.length > 1) k = w.length - 1;
  return w.slice(k).join(' ').toUpperCase().slice(0, 12);
}

/**
 * U6-fix-game: shirt names must tell two players apart (HUD label, editor list): a repeated short name
 * gets the first-name initial ("J.ZANETTI" / "C.ZANETTI"), then a digit when the initials match too.
 * Idempotent (already distinct names are kept), so pack → unpack round trips stay exact.
 */
export function distinctShorts(players) {
  const key = (p) => p.shortAscii;
  const count = new Map();
  for (const p of players) count.set(key(p), (count.get(key(p)) ?? 0) + 1);
  for (const p of players) {
    if (count.get(key(p)) < 2) continue;
    const ini = asciiUpper(String(p.name).trim().split(/\s+/)[0] ?? '').slice(0, 1);
    if (!ini || p.short.startsWith(ini + '.')) continue;
    p.short = `${ini}.${p.short}`.slice(0, 12); p.shortAscii = asciiUpper(p.short).slice(0, 12);
  }
  const seen = new Set();
  for (const p of players) {
    let k = key(p), n = 2;
    while (seen.has(k)) { const base = p.shortAscii.slice(0, 11); p.shortAscii = `${base}${n}`; p.short = `${p.short.slice(0, 11)}${n}`; k = key(p); n++; }
    seen.add(k);
  }
  return players;
}

/** Country / team name out of a page title or a squad heading (en + es patterns). */
export function countryOf(title, heading) {
  const h = String(heading ?? '').trim();
  if (h && !/squad|plantilla|convocatoria|call-?ups|players|jugadores|current|actual|reciente|recent|^\d{4}$/i.test(h)) return h;
  const t = String(title ?? '').replace(/_/g, ' ');
  let m = /^(.+?) (?:men's )?national (?:association )?football team/i.exec(t);
  if (m) return m[1];
  m = /^Selección (?:masculina )?(?:de )?fútbol de (.+)$/i.exec(t) || /^Selección de (.+)$/i.exec(t);
  if (m) return m[1];
  return t.replace(/\b(18|19|20)\d\d\b.*$/, '').replace(/[-–(].*$/, '').trim() || 'Custom';
}

function hexOk(h) { return typeof h === 'string' && /^#[0-9A-Fa-f]{6}$/.test(h); }
const q12hex = (h) => '#' + [1, 3, 5].map((i) => { const n = Math.round(parseInt(h.slice(i, i + 2), 16) / 16); return (16 * (n > 15 ? 15 : n)).toString(16).padStart(2, '0'); }).join('').toUpperCase();
const KIT_COLOURS = ['#F0F0F0', '#000000', '#F00000', '#901020', '#F06020', '#F0E000', '#70B0F0', '#2040C0', '#000060', '#20A040', '#006030', '#8030A0'];
function kitOf(shirt, shirt2, shorts, socks, pattern = 'plain') {
  const k = { pattern: PATTERNS.includes(pattern) ? pattern : 'plain', shirt, shirt2, shorts, socks, src: 'custom' };
  k.q12 = { shirt: q12hex(shirt), shirt2: q12hex(shirt2), shorts: q12hex(shorts), socks: q12hex(socks) };
  return k;
}
function defaultKits(seed) {
  const h = hash32(`kit|${seed}`), a = KIT_COLOURS[h % KIT_COLOURS.length];
  let b = KIT_COLOURS[(h >>> 8) % KIT_COLOURS.length];
  if (b === a) b = a === '#F0F0F0' ? '#000060' : '#F0F0F0';
  return { home: kitOf(a, b, b, a), away: kitOf(b, a, a, b) };
}
const DEFAULT_GK = { shirt: '#30A030', q12: '#30A030', shorts: '#000000', socks: '#30A030', alt: '#909090', src: 'custom' };

/** A free 3-character code (custom codes carry a digit so they never shadow the shipped teams). */
export function makeCode(country, year, taken = []) {
  const used = new Set(taken.map((c) => String(c).toUpperCase()));
  const L = asciiUpper(country).replace(/[^A-Z]/g, '') || 'CUS';
  const yy = year ? String(year % 100).padStart(2, '0') : '00';
  const tries = [L[0] + yy, L.slice(0, 2) + yy[1], L[0] + L[L.length - 1] + yy[1]];
  for (let d = 0; d < 10; d++) tries.push(L.slice(0, 2) + d);
  for (const c of tries) if (c.length === 3 && !used.has(c)) return c;
  for (let n = 0; n < 1000; n++) { const c = 'X' + String(n).padStart(2, '0'); if (!used.has(c)) return c; }
  return 'X99';
}

/**
 * Wikipedia wikitext (or an API reply) → { team, squads: [{ heading, players }], squad, warnings }.
 * o: { title, lang, squad (index | heading text, default: the first squad, or the one named like
 *      o.country), year, code, name, team (0..1 strength; default from caps/clubs), maxPlayers (23),
 *      formations (data/formations.json), teamsJson (borrow kits of a shipped team with the same
 *      name), kits, taken (codes in use) }.
 */
export function importFromWikitext(text, o = {}) {
  const parsed = parseWikitext(wikitextOf(text), { title: o.title });
  const warnings = [];
  const squads = parsed.squads.map((s) => ({ heading: s.heading, players: s.players.length }));
  if (!parsed.squads.length) return { team: null, squads, squad: -1, warnings: ['no squad found on the page'] };
  let k = 0;
  if (typeof o.squad === 'number') k = o.squad;
  else if (o.squad) {
    const want = fold(o.squad);
    k = parsed.squads.findIndex((s) => fold(s.heading) === want);
    if (k < 0) k = parsed.squads.findIndex((s) => fold(s.heading).includes(want));
  }
  const sq = parsed.squads[k];
  if (!sq) return { team: null, squads, squad: -1, warnings: [`squad '${o.squad}' not found`] };
  const year = o.year ?? yearOf(o.title, sq.heading) ?? sq.players.find((p) => p.birth?.ref)?.birth.ref.y ?? null;
  const country = o.name ?? countryOf(o.title, sq.heading);
  const forms = formationCounts(o.formations);
  const team = buildTeam(sq.players, { ...o, year, country, forms, coach: sq.coach, warnings });
  return { team, squads, squad: k, warnings };
}

/** Parsed players → teams.json team (estimated attributes, starters for a guessed formation). */
export function buildTeam(players0, o) {
  const warnings = o.warnings ?? [];
  const forms = o.forms ?? formationCounts(o.formations);
  let players = players0.filter((p) => p && p.name && POSITIONS.includes(p.pos));
  if (players.length < players0.length) warnings.push(`${players0.length - players.length} players without a usable position skipped`);
  // de-duplicate by name (a page can list a player twice)
  const seen = new Set();
  players = players.filter((p) => { const f = fold(p.name); if (seen.has(f)) return false; seen.add(f); return true; });
  const maxCaps = players.reduce((m, p) => Math.max(m, p.caps ?? 0), 0);
  // team strength: given, else a first pass with team = 0.6 and the squad's mean quality
  let strength = o.team;
  if (strength === undefined) {
    const qs = players.map((p) => estimateAttrs(p, { year: o.year, team: 0.6, maxCaps }).q);
    strength = Math.min(1, Math.max(0.2, squadStrength(qs) * 1.15 - 0.05));
  }
  const est = players.map((p) => { const e = estimateAttrs(p, { year: o.year, team: strength, maxCaps }); return { p, a: e.attrs, q: e.q + (p.captain ? 0.03 : 0) }; });
  // squad size: ≤ maxPlayers, ≤ 3 keepers, best first
  const maxN = Math.min(MAX_SQUAD, o.maxPlayers ?? 23);
  est.sort((x, y) => y.q - x.q || (y.p.caps ?? 0) - (x.p.caps ?? 0) || (x.p.num ?? 99) - (y.p.num ?? 99));
  const pick = [];
  let gks = 0;
  for (const e of est) {
    if (pick.length >= maxN) break;
    if (e.p.pos === 'GK') { if (gks >= 3) continue; gks++; }
    pick.push(e);
  }
  if (!pick.some((e) => e.p.pos === 'GK')) {
    warnings.push('no goalkeeper on the page: the lowest-rated defender keeps goal');
    const d = pick.filter((e) => e.p.pos === 'DF').pop() ?? pick[pick.length - 1];
    if (d) { d.p = { ...d.p, pos: 'GK' }; d.a = estimateAttrs(d.p, { year: o.year, team: strength, maxCaps }).attrs; }
  }
  const formation = o.formation && forms[o.formation] ? o.formation : guessFormation(pick.map((e) => e.p), forms, o.year);
  const f = forms[formation] ?? formationCounts()[formation] ?? formationCounts()['4-4-2'];
  // starters: best GK, then best DF/MF/FW for the formation's counts
  const need = { GK: 1, DF: f.DF, MF: f.MF, FW: f.FW };
  const starters = new Set();
  for (const pos of POSITIONS) {
    const pool = pick.filter((e) => e.p.pos === pos);
    for (let n = 0; n < need[pos] && n < pool.length; n++) starters.add(pool[n]);
  }
  // fill missing slots (thin squads) with the best remaining outfield players, re-labelled
  for (const pos of ['DF', 'MF', 'FW']) {
    let have = [...starters].filter((e) => e.p.pos === pos).length;
    while (have < need[pos]) {
      const e = pick.find((x) => !starters.has(x) && x.p.pos !== 'GK');
      if (!e) break;
      e.p = { ...e.p, pos }; starters.add(e); have++;
      warnings.push(`${e.p.name} plays ${pos} to complete ${formation}`);
    }
  }
  // shirt numbers: page numbers when unique and 1..99, else the first free number
  const used = new Set(), out = [];
  const order = [...POSITIONS.flatMap((pos) => pick.filter((e) => starters.has(e) && e.p.pos === pos)), ...pick.filter((e) => !starters.has(e))];
  for (const e of order) { const n = e.p.num; e.num = Number.isInteger(n) && n >= 1 && n <= 99 && !used.has(n) ? n : 0; if (e.num) used.add(e.num); }
  let free = 1;
  for (const e of order) if (!e.num) { while (used.has(free)) free++; e.num = free; used.add(free); }
  // roles: starters take the formation's slot tags in order within their line; bench by position
  const tagsBy = { GK: ['GK'], DF: [], MF: [], FW: [] };
  for (const t of (f.tags ?? DEF_FORMS[formation] ?? DEF_FORMS['4-4-2']).slice(1)) tagsBy[ROLE_POS(t)]?.push(t);
  const cnt = { GK: 0, DF: 0, MF: 0, FW: 0 };
  for (const e of order) {
    const st = starters.has(e);
    const role = st ? (tagsBy[e.p.pos][cnt[e.p.pos]++] ?? BENCH_ROLE[e.p.pos]) : BENCH_ROLE[e.p.pos];
    const short = shortName(e.p.name);
    out.push({
      num: e.num, name: e.p.name.slice(0, 40), short, shortAscii: asciiUpper(short).slice(0, 12) || '?',
      pos: e.p.pos, role: ROLE_OK.has(role) ? role : BENCH_ROLE[e.p.pos], starter: st,
      ...e.a, look: lookFor(e.p.name),
      ...(e.p.caps !== null && e.p.caps !== undefined ? { caps: e.p.caps } : {}),
      ...(e.p.club ? { club: e.p.club.slice(0, 40) } : {}),
    });
  }
  const country = o.country ?? 'Custom';
  const name = (o.year ? `${country} ${o.year}` : country).slice(0, 32);
  const base = o.teamsJson?.teams?.find((t) => fold(t.name) === fold(country));
  const kits = o.kits ?? (base ? JSON.parse(JSON.stringify(base.kits)) : defaultKits(country));
  const gk = base ? JSON.parse(JSON.stringify(base.gk)) : { ...DEFAULT_GK };
  const shortT = (asciiUpper(country).slice(0, 7) + (o.year ? ` ${String(o.year % 100).padStart(2, '0')}` : '')).trim().slice(0, 10);
  return {
    code: o.code ? String(o.code).toUpperCase().slice(0, 3) : makeCode(country, o.year, [...(o.taken ?? []), ...(o.teamsJson?.teams ?? []).map((t) => t.code)]),
    name, short: shortT, tier: strength >= 0.72 ? 1 : strength >= 0.55 ? 2 : 3,
    custom: true, source: o.source ?? (o.title ? `wikipedia:${o.lang ?? 'en'}:${o.title}` : 'custom'),
    year: o.year ?? null, coach: o.coach ? String(o.coach).slice(0, 40) : undefined,
    kits, gk, formation, players: out,
  };
}

// ---------------------------------------------------------------------------
// validation / normalization (untrusted input: localStorage, files, the online peer)
// ---------------------------------------------------------------------------

/** { ok, errors: [...] } — what createMatch / the menus need from a team. */
export function validateTeam(team, o = {}) {
  const e = [];
  if (!team || typeof team !== 'object') return { ok: false, errors: ['not an object'] };
  if (!/^[A-Z0-9]{3}$/.test(team.code ?? '')) e.push('code must be 3 characters A-Z/0-9');
  if (typeof team.name !== 'string' || !team.name.trim()) e.push('name missing');
  const ps = Array.isArray(team.players) ? team.players : [];
  if (ps.length < 11) e.push('fewer than 11 players');
  if (ps.length > MAX_SQUAD) e.push(`more than ${MAX_SQUAD} players`);
  const nums = new Set();
  for (const p of ps) {
    if (!Number.isInteger(p.num) || p.num < 1 || p.num > 99) e.push(`bad shirt number ${p.num}`);
    else if (nums.has(p.num)) e.push(`duplicate shirt number ${p.num}`);
    nums.add(p.num);
    if (!POSITIONS.includes(p.pos)) e.push(`bad position for ${p.name}`);
    for (const k of ATTRS) if (!Number.isInteger(p[k]) || p[k] < 0 || p[k] > 10) { e.push(`${p.name}: ${k} must be 0..10`); break; }
  }
  const st = ps.filter((p) => p.starter);
  const forms = formationCounts(o.formations);
  const f = forms[team.formation];
  if (!f) e.push(`unknown formation ${team.formation}`);
  else {
    const c = { GK: 0, DF: 0, MF: 0, FW: 0 };
    for (const p of st) c[p.pos]++;
    if (st.length !== 11 || c.GK !== 1 || c.DF !== f.DF || c.MF !== f.MF || c.FW !== f.FW) e.push(`starters must be 1 GK + ${f.DF} DF + ${f.MF} MF + ${f.FW} FW for ${team.formation}`);
  }
  if (!hexOk(team.kits?.home?.shirt)) e.push('home kit shirt colour missing');
  return { ok: e.length === 0, errors: e };
}

const str = (v, n, d = '') => (typeof v === 'string' ? v : d).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const int10 = (v, d) => { const x = Math.round(10 * Number(v)) / 10; return Number.isFinite(x) ? (x < 0 ? 0 : x > 10 ? 10 : x) : d; };

function normKit(k, fb) {
  if (!k || typeof k !== 'object') return fb;
  const c = (x, d) => (hexOk(x) ? x.toUpperCase() : d);
  const shirt = c(k.shirt ?? k.q12?.shirt, fb.shirt);
  return kitOf(shirt, c(k.shirt2 ?? k.q12?.shirt2, shirt), c(k.shorts ?? k.q12?.shorts, fb.shorts), c(k.socks ?? k.q12?.socks, fb.socks), k.pattern);
}

/**
 * A safe copy of any team-like object: strings trimmed and stripped, numbers clamped, shirt numbers
 * made unique, look / kits sanitized, starters repaired for the formation. null when the team
 * cannot be fielded (< 11 players with a position, or no keeper).
 */
export function normalizeTeam(raw, o = {}) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.players)) return null;
  const forms = formationCounts(o.formations);
  const used = new Set();
  const players = [];
  for (const p of raw.players.slice(0, MAX_SQUAD)) {
    if (!p || typeof p !== 'object') continue;
    const pos = POSITIONS.includes(p.pos) ? p.pos : normPos(String(p.pos ?? ''));
    const name = str(p.name, 40);
    if (!pos || !name) continue;
    let num = Math.round(Number(p.num));
    if (!(num >= 1 && num <= 99) || used.has(num)) { num = 1; while (used.has(num)) num++; }
    used.add(num);
    const L = p.look && typeof p.look === 'object' ? p.look : lookFor(name);
    const short = str(p.short, 12) || shortName(name);
    const q = {
      num, name, short, shortAscii: asciiUpper(str(p.shortAscii, 12) || short).slice(0, 12) || '?', pos,
      role: ROLE_OK.has(p.role) && ROLE_POS(p.role) === pos ? p.role : BENCH_ROLE[pos], starter: !!p.starter,
    };
    for (const k of ATTRS) q[k] = int10(p[k], k === 'keeping' ? (pos === 'GK' ? 7 : 1) : 5);
    q.look = {
      skin: Math.max(0, Math.min(4, Math.round(Number(L.skin)) || 0)),
      hairColor: HAIR_COLORS.includes(L.hairColor) ? L.hairColor : 'black',
      hairStyle: HAIR_STYLES.includes(L.hairStyle) ? L.hairStyle : 'short',
      height: Math.max(0, Math.min(2, Math.round(Number(L.height)) || 0)),
      facialHair: !!L.facialHair,
    };
    if (Number.isInteger(p.caps) && p.caps >= 0) q.caps = Math.min(p.caps, 999);
    if (p.club) q.club = str(p.club, 40);
    players.push(q);
  }
  if (players.length < 11 || !players.some((p) => p.pos === 'GK')) return null;
  distinctShorts(players);
  const formation = forms[raw.formation] ? raw.formation : guessFormation(players, forms, raw.year);
  const f = forms[formation];
  // repair starters: keep flagged ones that fit the counts, top up in squad order, relabel if short
  const need = { GK: 1, DF: f.DF, MF: f.MF, FW: f.FW }, have = { GK: 0, DF: 0, MF: 0, FW: 0 };
  for (const p of players) { if (p.starter && have[p.pos] < need[p.pos]) have[p.pos]++; else p.starter = false; }
  for (const p of players) if (!p.starter && have[p.pos] < need[p.pos]) { p.starter = true; have[p.pos]++; }
  for (const pos of ['DF', 'MF', 'FW']) {
    while (have[pos] < need[pos]) {
      const p = players.find((x) => !x.starter && x.pos !== 'GK');
      if (!p) return null;
      p.pos = pos; p.role = BENCH_ROLE[pos]; p.starter = true; have[pos]++;
    }
  }
  const code = /^[A-Z0-9]{3}$/.test(String(raw.code ?? '').toUpperCase()) ? String(raw.code).toUpperCase() : makeCode(str(raw.name, 32) || 'Custom', raw.year, o.taken ?? []);
  const fbKits = defaultKits(code);
  const gk = raw.gk && typeof raw.gk === 'object' ? raw.gk : DEFAULT_GK;
  const gkShirt = hexOk(gk.shirt) ? gk.shirt.toUpperCase() : DEFAULT_GK.shirt;
  const name = str(raw.name, 32) || code;
  return {
    code, name, short: (asciiUpper(str(raw.short, 10)) || asciiUpper(name).slice(0, 10)).slice(0, 10),
    tier: [1, 2, 3].includes(raw.tier) ? raw.tier : 2, custom: true,
    source: str(raw.source, 120) || 'custom', year: Number.isInteger(raw.year) ? raw.year : null,
    kits: { home: normKit(raw.kits?.home, fbKits.home), away: normKit(raw.kits?.away, fbKits.away) },
    gk: { shirt: gkShirt, q12: q12hex(gkShirt), shorts: hexOk(gk.shorts) ? gk.shorts.toUpperCase() : '#000000', socks: hexOk(gk.socks) ? gk.socks.toUpperCase() : gkShirt, alt: hexOk(gk.alt) ? gk.alt.toUpperCase() : '#909090', src: 'custom' },
    formation, players,
  };
}

// ---------------------------------------------------------------------------
// CSV and pasted tables (manual route, e.g. a squad copied from Transfermarkt)
// ---------------------------------------------------------------------------

const CSV_COLS = ['num', 'name', 'short', 'pos', 'role', 'starter', ...ATTRS];

function csvCell(v) { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
function csvSplit(line, sep) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === sep) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** Team → CSV ("#key=value" meta lines, then a header and one row per player). */
export function teamToCsv(team) {
  const meta = [`#code=${team.code}`, `#name=${team.name}`, `#short=${team.short}`, `#formation=${team.formation}`, `#tier=${team.tier}`,
    `#home=${team.kits.home.shirt},${team.kits.home.shirt2},${team.kits.home.shorts},${team.kits.home.socks},${team.kits.home.pattern}`,
    `#away=${team.kits.away.shirt},${team.kits.away.shirt2},${team.kits.away.shorts},${team.kits.away.socks},${team.kits.away.pattern}`,
    `#gk=${team.gk.shirt},${team.gk.shorts},${team.gk.socks}`];
  if (team.year) meta.push(`#year=${team.year}`);
  const rows = team.players.map((p) => CSV_COLS.map((k) => csvCell(k === 'starter' ? (p.starter ? 1 : 0) : p[k])).join(','));
  return [...meta, CSV_COLS.join(','), ...rows].join('\n') + '\n';
}

/**
 * CSV (comma, semicolon or tab separated; the header names the columns, any order; "#key=value"
 * meta lines) → normalized team or null. Missing attributes are estimated from position (+ caps,
 * club, age columns if present). meta overrides: { code, name, formation, year, team }.
 */
export function teamFromCsv(text, meta = {}) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const m = { ...meta }, rows = [];
  let head = null, sep = ',';
  for (const l of lines) {
    if (!l.trim()) continue;
    const mm = /^#\s*(\w+)\s*=\s*(.*)$/.exec(l);
    if (mm) { if (m[mm[1]] === undefined) m[mm[1]] = mm[2].trim(); continue; }
    if (!head) {
      sep = l.includes('\t') ? '\t' : l.split(';').length > l.split(',').length ? ';' : ',';
      head = csvSplit(l, sep).map((h) => fold(h).replace(/ /g, ''));
      continue;
    }
    rows.push(csvSplit(l, sep));
  }
  if (!head) return null;
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const ix = { num: col('num', 'no', 'number', 'dorsal', 'n'), name: col('name', 'player', 'nombre', 'jugador'), short: col('short'), pos: col('pos', 'position', 'posicion'),
    role: col('role'), starter: col('starter', 'titular', 'xi'), caps: col('caps', 'pj'), goals: col('goals', 'goles'), club: col('club'), age: col('age', 'edad') };
  const players = [];
  for (const r of rows) {
    const g = (k) => (ix[k] >= 0 ? r[ix[k]] : undefined);
    const pos = normPos(g('pos') ?? '');
    const name = g('name');
    if (!pos || !name) continue;
    const caps = g('caps') !== undefined && g('caps') !== '' ? parseInt(g('caps'), 10) : null;
    const age = parseInt(g('age') ?? '', 10);
    const year = m.year ? parseInt(m.year, 10) : 2000;
    const est = estimateAttrs({ name, pos, caps, goals: g('goals') ? parseInt(g('goals'), 10) : null, club: g('club') ?? '', birth: Number.isFinite(age) ? { y: year - age, m: 1, d: 1 } : null },
      { year, team: m.team !== undefined ? Number(m.team) : 0.6 }).attrs;
    const p = { num: parseInt(g('num') ?? '', 10), name, short: g('short'), pos, role: g('role'), starter: /^(1|y|yes|true|x|si|sí)$/i.test(g('starter') ?? ''), ...est };
    for (const k of ATTRS) { const j = head.indexOf(k); if (j >= 0 && r[j] !== undefined && r[j] !== '') p[k] = Number(r[j]); }
    if (caps !== null && Number.isFinite(caps)) p.caps = caps;
    if (g('club')) p.club = g('club');
    players.push(p);
  }
  const kit = (s) => { const v = String(s ?? '').split(',').map((x) => x.trim()); return v.length >= 4 ? { shirt: v[0], shirt2: v[1], shorts: v[2], socks: v[3], pattern: v[4] || 'plain' } : undefined; };
  const gk = String(m.gk ?? '').split(',').map((x) => x.trim());
  return normalizeTeam({ code: m.code, name: m.name, short: m.short, formation: m.formation, tier: m.tier ? +m.tier : undefined, year: m.year ? +m.year : undefined,
    kits: { home: kit(m.home), away: kit(m.away) }, gk: gk[0] ? { shirt: gk[0], shorts: gk[1], socks: gk[2] } : undefined, players, source: 'csv' }, meta);
}

const TM_POS = /(goalkeeper|keeper|centre-back|center-back|left-back|right-back|defender|sweeper|defensive midfield|central midfield|attacking midfield|left midfield|right midfield|midfielder|left winger|right winger|centre-forward|center-forward|second striker|striker|forward|portero|defensa central|lateral izquierdo|lateral derecho|defensa|pivote|mediocentro ofensivo|mediocentro|interior derecho|interior izquierdo|mediocampista|centrocampista|extremo izquierdo|extremo derecho|mediapunta|delantero centro|delantero)/i;
/**
 * A squad table pasted as text (copied by the user from a site such as Transfermarkt, which we do
 * not fetch). One player per line: optional shirt number, a name, a position word (en/es); a market
 * value like "€80.00m" / "80,00 mill. €" feeds the strength estimate. → normalized team or null.
 */
export function teamFromPaste(text, meta = {}) {
  const players = [];
  let pending = null;
  for (const raw of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const l = raw.replace(/\s+/g, ' ').trim();
    if (!l) continue;
    const pm = TM_POS.exec(l);
    const val = /(?:€\s*([\d.,]+)\s*(m|k|bn)|([\d.,]+)\s*(mill|mil|mio|m)\.?\s*€?)/i.exec(l);
    const before = pm ? l.slice(0, pm.index).replace(/\t/g, ' ').trim() : l;
    const numM = /^(\d{1,2})\b\s*/.exec(before);
    let name = (numM ? before.slice(numM[0].length) : before).replace(/[\d€$£]+.*$/, '').trim();
    if (!pm) { if (/^\d{1,2}$/.test(l)) pending = +l; else if (!/[€$£]/.test(l) && /[A-Za-zÀ-ÿ]/.test(l) && l.length < 40) pending = pending ?? null; continue; }
    if (!name) continue;
    const pos = normPos(pm[1]);
    if (!pos) continue;
    let v = 0;
    if (val) { const n = parseFloat((val[1] ?? val[3]).replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')); const u = (val[2] ?? val[4] ?? 'm').toLowerCase(); v = u === 'k' ? n / 1000 : u === 'bn' ? n * 1000 : n; }
    name = name.replace(/\s{2,}.*$/, '');
    players.push({ num: numM ? +numM[1] : pending, name, pos, value: v });
    pending = null;
  }
  if (!players.length) return null;
  const maxV = players.reduce((a, p) => Math.max(a, p.value), 0);
  const ps = players.map((p) => {
    const club = maxV > 0 ? Math.min(1, 0.35 + 0.65 * Math.sqrt(p.value / maxV)) : 0.5;
    const e = estimateAttrs({ name: p.name, pos: p.pos, caps: Math.round(club * 60), goals: null, club: '', birth: null }, { team: meta.team ?? (maxV > 0 ? Math.min(1, 0.4 + maxV / 200) : 0.6) }).attrs;
    return { num: p.num, name: p.name, pos: p.pos, ...e, starter: false, _v: p.value };
  });
  const forms = formationCounts(meta.formations);
  const formation = forms[meta.formation] ? meta.formation : guessFormation(ps, forms, meta.year);
  const f = forms[formation], need = { GK: 1, DF: f.DF, MF: f.MF, FW: f.FW };
  for (const pos of POSITIONS) ps.filter((p) => p.pos === pos).sort((a, b) => b._v - a._v).slice(0, need[pos]).forEach((p) => { p.starter = true; });
  for (const p of ps) delete p._v;
  return normalizeTeam({ code: meta.code, name: meta.name ?? 'Custom', formation, year: meta.year, players: ps, source: 'paste', kits: meta.kits }, meta);
}

// ---------------------------------------------------------------------------
// teams list, storage, wire format
// ---------------------------------------------------------------------------

/** teams.json + custom teams (a custom team replaces any team with the same code). New object; inputs untouched. */
export function mergeTeams(teamsJson, custom) {
  const list = (custom ?? []).filter(Boolean);
  const codes = new Set(list.map((t) => t.code));
  return { ...teamsJson, teams: [...(teamsJson?.teams ?? []).filter((t) => !codes.has(t.code)), ...list] };
}

/** Custom teams from a Storage-like object ({ getItem }); invalid entries dropped. */
export function loadCustomTeams(storage, o = {}) {
  try {
    const v = JSON.parse(storage?.getItem?.(CUSTOM_KEY) ?? '[]');
    return Array.isArray(v) ? v.map((t) => normalizeTeam(t, o)).filter(Boolean) : [];
  } catch { return []; }
}
/** Save custom teams ({ setItem }). Returns the bytes written. */
export function saveCustomTeams(storage, teams) {
  const s = JSON.stringify((teams ?? []).filter(Boolean));
  storage?.setItem?.(CUSTOM_KEY, s);
  return s.length;
}

const ATTR_N = ATTRS.length;
/** Compact wire form for the room setup (arrays, no derived fields). */
export function packTeam(t) {
  const k = (x) => [x.shirt, x.shirt2, x.shorts, x.socks, x.pattern];
  return {
    v: 1, c: t.code, n: t.name, s: t.short, f: t.formation, r: t.tier, y: t.year ?? 0,
    k: [...k(t.kits.home), ...k(t.kits.away)], g: [t.gk.shirt, t.gk.shorts, t.gk.socks],
    p: t.players.map((p) => [p.num, p.name, p.short, p.pos, p.role, p.starter ? 1 : 0, ...ATTRS.map((a) => p[a]),
      p.look.skin, HAIR_COLORS.indexOf(p.look.hairColor), HAIR_STYLES.indexOf(p.look.hairStyle), p.look.height, p.look.facialHair ? 1 : 0]),
  };
}
/** Inverse of packTeam, through normalizeTeam (the peer's data is untrusted). null if unusable. */
export function unpackTeam(w, o = {}) {
  if (!w || w.v !== 1 || !Array.isArray(w.p) || !Array.isArray(w.k)) return null;
  const kit = (j) => ({ shirt: w.k[j], shirt2: w.k[j + 1], shorts: w.k[j + 2], socks: w.k[j + 3], pattern: w.k[j + 4] });
  const players = w.p.filter(Array.isArray).map((a) => {
    const p = { num: a[0], name: a[1], short: a[2], pos: a[3], role: a[4], starter: a[5] === 1 };
    ATTRS.forEach((k, j) => { p[k] = a[6 + j]; });
    const b = 6 + ATTR_N;
    p.look = { skin: a[b], hairColor: HAIR_COLORS[a[b + 1]], hairStyle: HAIR_STYLES[a[b + 2]], height: a[b + 3], facialHair: a[b + 4] === 1 };
    return p;
  });
  return normalizeTeam({ code: w.c, name: w.n, short: w.s, formation: w.f, tier: w.r, year: w.y || null, kits: { home: kit(0), away: kit(5) },
    gk: Array.isArray(w.g) ? { shirt: w.g[0], shorts: w.g[1], socks: w.g[2] } : null, players, source: 'peer' }, o);
}

export { plain as wikiPlain };
