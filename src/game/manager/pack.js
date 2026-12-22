// manager/pack.js — U20 M4 stream C: compact save format for manager careers (docs/design/MANAGER-M4.md §4).
//
//   packCareer(c)    → a compact JSON-able object (`pk: 1`); c is not mutated. The packed object shares the
//                      sub-objects it keeps verbatim with c: JSON.stringify it (serializeCareer) before c changes.
//   unpackCareer(o)  → the runtime career: deep-equal to JSON.parse(JSON.stringify(c)) except the PRUNE rule;
//                      an object that is not packed (v1 / v2 saves) is returned unchanged.
//   isPacked(o)      → true for a packed career
//   PACK_FORMAT      → 1
//
// What changes (everything else is kept verbatim, unknown fields included: c.mkt, c.fin, c.board, c.report…):
//   • c.leagues[i].rounds / .weeks — omitted when createCareer's generator gives them back (one PRNG stream
//     `${seed}:${year}:fixtures` over the leagues in order, calendarWeeks over the longest league); checked on pack,
//     kept verbatim when they differ.
//   • c.leagues[i].res — one string per league (`r`): per fixture null | score, goals [minute·side·own, scorer];
//     scorer ids through the career's id table. Any unexpected shape keeps the league's res verbatim.
//   • c.people.p — one string (`e`) over the id table order: a presence mask, then club / fa / lc / a (10 fixed
//     chars) / k / pot / cy (U21) / ret / rt (U21). Fields outside that shape go to `x[id]` (merged back verbatim).
//   • c.people.add — one string (`a`): id, club, name, short (derived from the name when it can be), nat / pos /
//     foot / src / hair through a string table, birth, height, attrs, potential, look, youth, shortAscii, contract.
//     Fields outside that shape go to `ax[index]` (merged back).
//   • c.mkt.tx — U21: one string (`txp`, in tx's key position): week, player (id table), from / to (club table),
//     kind, fee in 5K units. Any unexpected move shape keeps the list verbatim.
//   • PRUNE: a generated player (people.add) whose overlay entry has `ret` is dropped (record and entry) when its id
//     is referenced nowhere else in the career (results, report, summary, mkt, news, …: every string and key outside
//     people.p / people.add, plus unknown fields of the overlay entries). Retired data players keep their marker
//     ({ ret: 1, lc } ≈ 6 chars: an id-list entry of the overlay string).
//
// Encoding: strings over a 92-symbol printable ASCII alphabet (no space, quote or backslash: nothing to escape in
// JSON); unsigned varints in base 46 (symbols 0..45 end a number, 46..91 continue it), zigzag for signed values,
// fixed one-symbol values 0..91 for attributes. Ids: one front-coded table (shared prefix length + suffix).
// Pure and deterministic; no DOM, no clock.

import { seedFrom } from '../../engine/math/prng.js';
import { doubleRoundRobin, calendarWeeks } from './fixtures.js';

export const PACK_FORMAT = 1;
export const isPacked = (o) => !!o && typeof o === 'object' && o.pk === PACK_FORMAT;

// ---------------------------------------------------------------------------
// Symbol stream
// ---------------------------------------------------------------------------
const ALPHA = (() => {
  let s = '';
  for (let i = 0x21; i <= 0x7e; i++) if (i !== 0x22 && i !== 0x5c) s += String.fromCharCode(i);
  return s;
})();
const NSYM = ALPHA.length;            // 92
const HALF = NSYM / 2;                // 46
const VAL = new Int16Array(128).fill(-1);
for (let i = 0; i < NSYM; i++) VAL[ALPHA.charCodeAt(i)] = i;

const isUint = (n) => Number.isSafeInteger(n) && n >= 0;
const isInt = (n) => Number.isSafeInteger(n);

class Writer {
  constructor() { this.parts = []; }
  u(n) {          // unsigned varint
    let s = '';
    while (n >= HALF) { s += ALPHA[HALF + (n % HALF)]; n = Math.floor(n / HALF); }
    this.parts.push(s + ALPHA[n]);
  }
  i(n) { this.u(n >= 0 ? n * 2 : -n * 2 - 1); }     // zigzag
  f(v) { this.parts.push(ALPHA[v]); }                // fixed 0..91
  str(s) { this.u(s.length); this.parts.push(s); }   // raw string, length-prefixed
  done() { return this.parts.join(''); }
}
class Reader {
  constructor(s) { this.s = s || ''; this.p = 0; }
  u() {
    let n = 0, m = 1;
    for (;;) {
      const v = VAL[this.s.charCodeAt(this.p++)];
      if (!(v >= 0)) throw new Error('pack: bad stream');
      if (v < HALF) return n + v * m;
      n += (v - HALF) * m; m *= HALF;
    }
  }
  i() { const z = this.u(); return z % 2 ? -(z + 1) / 2 : z / 2; }
  f() { const v = VAL[this.s.charCodeAt(this.p++)]; if (!(v >= 0)) throw new Error('pack: bad stream'); return v; }
  str() { const n = this.u(); if (this.p + n > this.s.length) throw new Error('pack: bad stream'); const s = this.s.slice(this.p, this.p + n); this.p += n; return s; }
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------
function idTable() {
  const list = [], at = new Map();
  return { list, at, add(id) { if (!at.has(id)) { at.set(id, list.length); list.push(id); } return at.get(id); } };
}
function packIds(list) {
  const w = new Writer();
  w.u(list.length);
  let prev = '';
  for (const id of list) {
    let k = 0;
    const m = Math.min(prev.length, id.length);
    while (k < m && prev.charCodeAt(k) === id.charCodeAt(k)) k++;
    w.u(k); w.str(id.slice(k));
    prev = id;
  }
  return w.done();
}
function unpackIds(s) {
  const r = new Reader(s), n = r.u(), out = new Array(n);
  let prev = '';
  for (let i = 0; i < n; i++) { const k = r.u(); prev = prev.slice(0, k) + r.str(); out[i] = prev; }
  return out;
}

// ---------------------------------------------------------------------------
// Fixtures (createCareer's generator)
// ---------------------------------------------------------------------------
function regenFixtures(c) {
  const h = { rngState: seedFrom(`${c.seed >>> 0}:${c.year}:fixtures`) };
  const rounds = c.leagues.map((l) => doubleRoundRobin(Array.isArray(l.clubs) ? l.clubs.length : 0, h));
  const G = Math.max(...rounds.map((r) => r.length));
  return rounds.map((r) => ({ rounds: r, weeks: calendarWeeks(r.length, G) }));
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------
const RES_KEYS = new Set(['s', 'g', 'u']);
function resOk(x) {
  if (x === null) return true;
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  for (const k of Object.keys(x)) if (!RES_KEYS.has(k) || x[k] === undefined) return false;
  if (!Array.isArray(x.s) || x.s.length !== 2 || !isUint(x.s[0]) || !isUint(x.s[1])) return false;
  if (!Array.isArray(x.g)) return false;
  if ('u' in x && x.u !== 1) return false;
  for (const g of x.g) {
    if (!Array.isArray(g) || (g.length !== 3 && g.length !== 4)) return false;
    if (g[0] !== 0 && g[0] !== 1) return false;
    if (g[1] !== null && typeof g[1] !== 'string') return false;
    if (!isUint(g[2])) return false;
    if (g.length === 4 && g[3] !== 1) return false;
  }
  return true;
}
function packRes(l, ids) {
  const res = l.res;
  if (!Array.isArray(res) || !Array.isArray(l.rounds) || res.length !== l.rounds.length) return null;
  for (let r = 0; r < res.length; r++) {
    if (!Array.isArray(res[r]) || !Array.isArray(l.rounds[r]) || res[r].length !== l.rounds[r].length) return null;
    for (const x of res[r]) if (!resOk(x)) return null;
  }
  const w = new Writer();
  for (const row of res) for (const x of row) {
    if (x === null) { w.u(0); continue; }
    w.u(x.u === 1 ? 2 : 1);
    w.u(x.s[0]); w.u(x.s[1]); w.u(x.g.length);
    for (const g of x.g) { w.u(g[2] * 4 + g[0] * 2 + (g.length === 4 ? 1 : 0)); w.u(g[1] === null ? 0 : ids.add(g[1]) + 1); }
  }
  return w.done();
}
function unpackRes(s, rounds, ids) {
  const r = new Reader(s);
  return rounds.map((row) => row.map(() => {
    const h = r.u();
    if (!h) return null;
    const out = { s: [r.u(), r.u()], g: [] };
    const n = r.u();
    for (let i = 0; i < n; i++) {
      const v = r.u(), id = r.u();
      const g = [(v >> 1) & 1, id ? ids[id - 1] : null, Math.floor(v / 4)];
      if (v & 1) g.push(1);
      out.g.push(g);
    }
    if (h === 2) out.u = 1;
    return out;
  }));
}

// ---------------------------------------------------------------------------
// Overlay entries (people.p)
// ---------------------------------------------------------------------------
const E = { a: 1, pot: 2, k: 4, ret: 8, lc: 16, club: 32, fa: 64, cy: 128, rt: 256, res: 512, pot10: 1024 };   // U65: pot10 = the potential in tenths
const isTenth = (v) => typeof v === 'number' && v >= 0 && v <= 10 && Math.round(v * 10) / 10 === v;   // U21: cy (spell start), rt (retention); U61: res (1 reserves, 0 first team)
const okK = (k) => k && typeof k === 'object' && !Array.isArray(k) && Object.keys(k).length === 2 && isInt(k.until) && isUint(k.wage);
const okA = (a) => Array.isArray(a) && a.length === 10 && a.every((v) => isInt(v) && v >= 10 && v <= 10 + NSYM - 1);

function packEntry(w, e, Y, clubs, extra) {
  let mask = 0;
  const x = {};
  for (const [key, v] of Object.entries(e)) {
    if (v === undefined) continue;
    let ok = false;
    switch (key) {
      case 'a': ok = okA(v); break;
      case 'pot': if (!isUint(v) && isTenth(v)) { mask |= E.pot10; continue; } ok = isUint(v); break;
      case 'k': ok = okK(v); break;
      case 'ret': ok = v === 1; break;
      case 'lc': ok = typeof v === 'string'; break;
      case 'club': ok = v === null || typeof v === 'string'; break;
      case 'fa': case 'cy': ok = isInt(v); break;
      case 'rt': ok = v === 1; break;
      case 'res': ok = v === 1 || v === 0; break;
      default: ok = false;
    }
    if (ok) mask |= E[key]; else x[key] = v;
  }
  w.u(mask);
  if (mask & E.club) w.u(e.club === null ? 0 : clubs.add(e.club) + 1);
  if (mask & E.fa) w.i(e.fa - Y);
  if (mask & E.lc) w.u(clubs.add(e.lc));
  if (mask & E.a) for (const v of e.a) w.f(v - 10);
  if (mask & E.k) { w.i(e.k.until - Y); w.u(e.k.wage); }
  if (mask & E.pot) w.u(e.pot);
  if (mask & E.pot10) w.u(Math.round(e.pot * 10));
  if (mask & E.cy) w.i(e.cy - Y);
  if (mask & E.res) w.u(e.res);
  if (Object.keys(x).length) extra(x);
}
function unpackEntry(r, Y, clubs) {
  const mask = r.u(), e = {};
  if (mask & E.club) { const c = r.u(); e.club = c ? clubs[c - 1] : null; }
  if (mask & E.fa) e.fa = Y + r.i();
  if (mask & E.lc) e.lc = clubs[r.u()];
  if (mask & E.a) { const a = new Array(10); for (let i = 0; i < 10; i++) a[i] = r.f() + 10; e.a = a; }
  if (mask & E.k) { const until = Y + r.i(); e.k = { until, wage: r.u() }; }
  if (mask & E.pot) e.pot = r.u();
  if (mask & E.pot10) e.pot = r.u() / 10;
  if (mask & E.cy) e.cy = Y + r.i();
  if (mask & E.res) e.res = r.u();
  if (mask & E.ret) e.ret = 1;
  if (mask & E.rt) e.rt = 1;
  return e;
}

// ---------------------------------------------------------------------------
// Generated players (people.add)
// ---------------------------------------------------------------------------
// presence bits (canonical key order of a youth record: names.js genPlayer + people.js seasonEndPeople)
const AF = ['club', 'name', 'short', 'nat', 'birth', 'pos', 'foot', 'heightCm', 'attrs', 'potential', 'look', 'src', 'youth', 'shortAscii', 'contract'];
const ABIT = Object.fromEntries(AF.map((k, i) => [k, 1 << i]));
const SHORT_DERIVED = 1 << AF.length;           // short = the name's surname in capitals (genName)
const FACIAL = 1 << (AF.length + 1);              // look.facialHair true
const A10 = 1 << (AF.length + 2), POT10 = 1 << (AF.length + 3);   // U65: attrs / potential in tenths
const LOOK_KEYS = ['skin', 'hairColor', 'hairStyle', 'height', 'facialHair'];
const STR_FIELDS = new Set(['nat', 'pos', 'foot', 'src']);
const BIRTH = /^(\d{4})-(\d{2})-(\d{2})$/;
const derivedShort = (name) => (name.length > 3 && name[1] === '.' && name[2] === ' ' ? name.slice(3) : name).toUpperCase().slice(0, 12);
const okLook = (l) => l && typeof l === 'object' && !Array.isArray(l) && Object.keys(l).length === 5
  && isUint(l.skin) && typeof l.hairColor === 'string' && typeof l.hairStyle === 'string' && isUint(l.height) && typeof l.facialHair === 'boolean';
const okBirth = (b) => {
  const m = typeof b === 'string' && BIRTH.exec(b);
  return !!m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 && +m[1] >= 1000;
};

function packAdd(w, rec, Y, ids, clubs, strs, extra) {
  let mask = 0;
  const x = {};
  for (const [key, v] of Object.entries(rec)) {
    if (key === 'id' || v === undefined) continue;
    let ok;
    switch (key) {
      case 'club': ok = v === null || typeof v === 'string'; break;
      case 'name': case 'short': case 'shortAscii': ok = typeof v === 'string'; break;
      case 'nat': case 'pos': case 'foot': case 'src': ok = typeof v === 'string'; break;
      case 'birth': ok = okBirth(v); break;
      case 'heightCm': ok = isUint(v); break;
      case 'potential': ok = isUint(v) || isTenth(v); if (ok && !isUint(v)) mask += POT10; break;
      case 'attrs': ok = Array.isArray(v) && v.length === 10 && v.every((a) => isInt(a) && a >= 0 && a < NSYM);
        if (!ok && Array.isArray(v) && v.length === 10 && v.every((a) => isTenth(a) && a >= 1)) { ok = true; mask += A10; }
        break;
      case 'look': ok = okLook(v); break;
      case 'youth': ok = v === 1; break;
      case 'contract': ok = okK(v); break;
      default: ok = false;
    }
    if (ok) mask += ABIT[key]; else x[key] = v;
  }
  if ((mask & ABIT.short) && (mask & ABIT.name) && rec.short === derivedShort(rec.name)) mask += SHORT_DERIVED;
  if ((mask & ABIT.look) && rec.look.facialHair) mask += FACIAL;
  w.u(ids.add(rec.id));
  w.u(mask);
  const has = (k) => Math.floor(mask / ABIT[k]) % 2 === 1;
  for (const k of AF) {
    if (!has(k)) continue;
    const v = rec[k];
    if (k === 'club') w.u(v === null ? 0 : clubs.add(v) + 1);
    else if (k === 'short') { if (Math.floor(mask / SHORT_DERIVED) % 2 === 0) w.str(v); }
    else if (k === 'name' || k === 'shortAscii') w.str(v);
    else if (STR_FIELDS.has(k)) w.u(strs.add(v));
    else if (k === 'birth') { const m = BIRTH.exec(v); w.i(+m[1] - Y); w.u(+m[2] * 32 + +m[3]); }
    else if (k === 'potential' && Math.floor(mask / POT10) % 2) w.u(Math.round(v * 10));
    else if (k === 'heightCm' || k === 'potential') w.u(v);
    else if (k === 'attrs' && Math.floor(mask / A10) % 2) for (const a of v) w.f(Math.round(a * 10) - 10);
    else if (k === 'attrs') for (const a of v) w.f(a);
    else if (k === 'look') { w.u(v.skin); w.u(strs.add(v.hairColor)); w.u(strs.add(v.hairStyle)); w.u(v.height); }
    else if (k === 'contract') { w.i(v.until - Y); w.u(v.wage); }
    // youth: presence only
  }
  if (Object.keys(x).length) extra(x);
}
const pad2 = (n) => String(n).padStart(2, '0');
function unpackAdd(r, Y, ids, clubs, strs) {
  const rec = { id: ids[r.u()] };
  const mask = r.u();
  const has = (k) => Math.floor(mask / ABIT[k]) % 2 === 1;
  for (const k of AF) {
    if (!has(k)) continue;
    if (k === 'club') { const c = r.u(); rec.club = c ? clubs[c - 1] : null; }
    else if (k === 'short') rec.short = Math.floor(mask / SHORT_DERIVED) % 2 ? derivedShort(rec.name) : r.str();
    else if (k === 'name' || k === 'shortAscii') rec[k] = r.str();
    else if (STR_FIELDS.has(k)) rec[k] = strs[r.u()];
    else if (k === 'birth') { const y = Y + r.i(), md = r.u(); rec.birth = `${y}-${pad2(Math.floor(md / 32))}-${pad2(md % 32)}`; }
    else if (k === 'potential' && Math.floor(mask / POT10) % 2) rec.potential = r.u() / 10;
    else if (k === 'heightCm' || k === 'potential') rec[k] = r.u();
    else if (k === 'attrs') { const a = new Array(10); const t = Math.floor(mask / A10) % 2; for (let i = 0; i < 10; i++) a[i] = t ? (r.f() + 10) / 10 : r.f(); rec.attrs = a; }
    else if (k === 'look') {
      const skin = r.u(), hairColor = strs[r.u()], hairStyle = strs[r.u()], height = r.u();
      rec.look = { skin, hairColor, hairStyle, height, facialHair: Math.floor(mask / FACIAL) % 2 === 1 };
    }
    else if (k === 'contract') { const until = Y + r.i(); rec.contract = { until, wage: r.u() }; }
    else if (k === 'youth') rec.youth = 1;
  }
  return rec;
}

// ---------------------------------------------------------------------------
// U21: the season's market moves (c.mkt.tx) — one string `txp`
// ---------------------------------------------------------------------------
// Per move { w, id, from, to, fee, t } (transfer.js executeTransfer / executeLoan): w, the player through
// the id table, from (0 = null, else club table + 1), to (club table), one head = kind · 2 + (fee not a
// multiple of 5K), fee / 5K or the fee. Any other shape (a key, a kind, a type) keeps the list verbatim.
const TX_KINDS = ['buy', 'free', 'loan', 'sell', 'trib'];
const TX_KEYS = ['w', 'id', 'from', 'to', 'fee', 't'];
const FEE_Q = 5000;
function txOk(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) return false;
  const ks = Object.keys(t);
  if (ks.length !== TX_KEYS.length || ks.some((k, i) => k !== TX_KEYS[i])) return false;
  return isUint(t.w) && typeof t.id === 'string' && (t.from === null || typeof t.from === 'string') && typeof t.to === 'string'
    && isUint(t.fee) && TX_KINDS.includes(t.t);
}
function packTx(tx, ids, clubs) {
  if (!Array.isArray(tx) || !tx.every(txOk)) return null;
  const w = new Writer();
  w.u(tx.length);
  for (const t of tx) {
    const q = t.fee % FEE_Q === 0;
    w.u(t.w); w.u(ids.add(t.id)); w.u(t.from === null ? 0 : clubs.add(t.from) + 1); w.u(clubs.add(t.to));
    w.u(TX_KINDS.indexOf(t.t) * 2 + (q ? 0 : 1)); w.u(q ? t.fee / FEE_Q : t.fee);
  }
  return w.done();
}
function unpackTx(s, ids, clubs) {
  const r = new Reader(s), n = r.u(), out = new Array(n);
  for (let i = 0; i < n; i++) {
    const w = r.u(), id = ids[r.u()], f = r.u(), to = clubs[r.u()], h = r.u(), fee = r.u();
    out[i] = { w, id, from: f ? clubs[f - 1] : null, to, fee: h & 1 ? fee : fee * FEE_Q, t: TX_KINDS[h >> 1] };
  }
  return out;
}

/** Codec internals for tests. */
export const _codec = { Writer, Reader, packIds, unpackIds, ALPHA };

// ---------------------------------------------------------------------------
// Prune
// ---------------------------------------------------------------------------
const E_KNOWN = new Set(Object.keys(E));
/** Ids of retired generated players that nothing outside their own records refers to. */
export function prunableIds(c) {
  const P = c.people;
  if (!P || !P.p || !Array.isArray(P.add)) return new Set();
  const cand = new Set();
  for (const rec of P.add) if (rec && typeof rec.id === 'string' && P.p[rec.id]?.ret) cand.add(rec.id);
  if (!cand.size) return cand;
  const seen = (s) => { if (cand.has(s)) cand.delete(s); };
  const walk = (v) => {
    if (typeof v === 'string') { seen(v); return; }
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) { for (const x of v) walk(x); return; }
    for (const k of Object.keys(v)) { seen(k); walk(v[k]); }
  };
  for (const k of Object.keys(c)) if (k !== 'people') { seen(k); walk(c[k]); }
  for (const k of Object.keys(P)) if (k !== 'p' && k !== 'add') { seen(k); walk(P[k]); }
  for (const e of Object.values(P.p)) if (e && typeof e === 'object') for (const k of Object.keys(e)) if (!E_KNOWN.has(k)) walk(e[k]);
  return cand;
}

// ---------------------------------------------------------------------------
// Career
// ---------------------------------------------------------------------------
const yearOf = (c) => (isInt(c.people?.y) ? c.people.y : isInt(c.year) ? c.year : 0);

/** The compact form of a career (see the header). */
export function packCareer(c) {
  const prune = prunableIds(c);
  const ids = idTable();
  const leagueClubs = [];
  for (const l of c.leagues || []) for (const id of l.clubs || []) if (typeof id === 'string') leagueClubs.push(id);
  const clubs = idTable();
  for (const id of leagueClubs) clubs.add(id);
  const nLeagueClubs = clubs.list.length;
  const strs = idTable();
  const o = { pk: PACK_FORMAT };

  // people first: the id table starts with the overlay's ids (no id written per entry)
  let people = c.people;
  if (people && people.p && typeof people.p === 'object' && Array.isArray(people.add)) {
    const Y = yearOf(c);
    const P = {};
    for (const k of Object.keys(people)) if (k !== 'p' && k !== 'add') P[k] = people[k];
    const we = new Writer(), x = {};
    let np = 0;
    for (const [id, e] of Object.entries(people.p)) {
      if (prune.has(id)) continue;
      ids.add(id); np++;
      if (!e || typeof e !== 'object' || Array.isArray(e)) { we.u(0); x[id] = { $v: e }; continue; }
      packEntry(we, e, Y, clubs, (xx) => { x[id] = xx; });
    }
    P.np = np; P.e = we.done();
    if (Object.keys(x).length) P.x = x;
    const wa = new Writer(), ax = {};
    let na = 0, i = 0;
    for (const rec of people.add) {
      if (rec && prune.has(rec.id)) continue;
      if (!rec || typeof rec !== 'object' || typeof rec.id !== 'string') { wa.u(0); ax[i] = { $v: rec }; i++; na++; continue; }
      wa.u(1);
      packAdd(wa, rec, Y, ids, clubs, strs, (xx) => { ax[i] = xx; });
      i++; na++;
    }
    P.na = na; P.a = wa.done();
    if (Object.keys(ax).length) P.ax = ax;
    people = P;
  } else people = undefined;

  // leagues
  let leagues = c.leagues;
  if (Array.isArray(c.leagues)) {
    let regen = null;
    try { regen = regenFixtures(c); } catch { regen = null; }
    leagues = c.leagues.map((l, i) => {
      const out = {};
      const same = regen && JSON.stringify(regen[i].rounds) === JSON.stringify(l.rounds) && JSON.stringify(regen[i].weeks) === JSON.stringify(l.weeks);
      const r = packRes(l, ids);
      for (const k of Object.keys(l)) {
        if ((k === 'rounds' || k === 'weeks') && same) continue;
        if (k === 'res' && r !== null) { out.r = r; continue; }
        out[k] = l[k];
      }
      return out;
    });
  }

  // U21: the season's market moves (c.mkt.tx → c.mkt.txp, same key position); other mkt fields verbatim
  let mkt = c.mkt;
  if (mkt && typeof mkt === 'object' && !Array.isArray(mkt) && !('txp' in mkt) && Array.isArray(mkt.tx)) {
    const t = packTx(mkt.tx, ids, clubs);
    if (t !== null) {
      mkt = {};
      for (const k of Object.keys(c.mkt)) if (k === 'tx') mkt.txp = t; else mkt[k] = c.mkt[k];
    }
  }

  for (const k of Object.keys(c)) {
    if (k === 'leagues') o.leagues = leagues;
    else if (k === 'mkt') o.mkt = mkt;
    else if (k === 'people') { if (people !== undefined) o.people = people; else o.people = c.people; }
    else if (k !== 'pk') o[k] = c[k];
  }
  o.ids = packIds(ids.list);
  if (clubs.list.length > nLeagueClubs) o.clx = clubs.list.slice(nLeagueClubs);
  if (strs.list.length) o.strs = strs.list;
  if (people !== undefined) o.pp = 1;    // people packed
  return o;
}

/** The runtime career from a packed one (anything not packed is returned as is). */
export function unpackCareer(o) {
  if (!isPacked(o)) return o;
  const ids = unpackIds(o.ids);
  const clubs = [];
  for (const l of o.leagues || []) for (const id of l.clubs || []) if (typeof id === 'string' && !clubs.includes(id)) clubs.push(id);
  if (Array.isArray(o.clx)) clubs.push(...o.clx);
  const strs = o.strs || [];
  const c = {};
  for (const k of Object.keys(o)) if (k !== 'pk' && k !== 'ids' && k !== 'clx' && k !== 'strs' && k !== 'pp') c[k] = o[k];

  if (Array.isArray(o.leagues)) {
    const need = o.leagues.some((l) => !('rounds' in l) || !('weeks' in l));
    const regen = need ? regenFixtures(c) : null;
    c.leagues = o.leagues.map((l, i) => {
      const out = {};
      for (const k of Object.keys(l)) {
        if (k === 'r') continue;
        out[k] = l[k];
      }
      if (!('rounds' in l)) out.rounds = regen[i].rounds;
      if (!('weeks' in l)) out.weeks = regen[i].weeks;
      if ('r' in l) out.res = unpackRes(l.r, out.rounds, ids);
      // canonical key order of createCareer: id, clubs, rounds, res, weeks, then the rest
      const ord = {};
      for (const k of ['id', 'clubs', 'rounds', 'res', 'weeks']) if (k in out) ord[k] = out[k];
      for (const k of Object.keys(out)) if (!(k in ord)) ord[k] = out[k];
      return ord;
    });
  }

  if (o.mkt && typeof o.mkt === 'object' && typeof o.mkt.txp === 'string') {
    const m = {};
    for (const k of Object.keys(o.mkt)) if (k === 'txp') m.tx = unpackTx(o.mkt.txp, ids, clubs); else m[k] = o.mkt[k];
    c.mkt = m;
  }

  if (o.pp === 1 && o.people) {
    const P = o.people, Y = isInt(P.y) ? P.y : isInt(c.year) ? c.year : 0;
    const people = {};
    for (const k of Object.keys(P)) if (!['np', 'e', 'x', 'na', 'a', 'ax'].includes(k)) people[k] = P[k];
    const p = {};
    const re = new Reader(P.e);
    for (let i = 0; i < P.np; i++) {
      const id = ids[i];
      let e = unpackEntry(re, Y, clubs);
      const xx = P.x?.[id];
      if (xx) e = '$v' in xx ? xx.$v : Object.assign(e, xx);
      p[id] = e;
    }
    const add = [];
    const ra = new Reader(P.a);
    for (let i = 0; i < P.na; i++) {
      const xx = P.ax?.[i];
      if (!ra.u()) { add.push(xx.$v); continue; }
      const rec = unpackAdd(ra, Y, ids, clubs, strs);
      add.push(xx ? Object.assign(rec, xx) : rec);
    }
    // key order of the overlay: y, p, add, then the rest
    const out = {};
    if ('y' in people) out.y = people.y;
    out.p = p; out.add = add;
    for (const k of Object.keys(people)) if (!(k in out)) out[k] = people[k];
    c.people = out;
  }
  return c;
}
