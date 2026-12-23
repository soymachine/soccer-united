// manager/cpu-market.js — U20 M4 stream B: the CPU clubs' transfer market (docs/design/MANAGER-M4.md §3).
// The 199 CPU clubs sign free agents, buy and sell between themselves, loan out young surplus
// players, list / release surplus, and bid for the user's players. Pure and deterministic
// (prng.js rand / seedFrom on string keys; no DOM, no Math.random, no clock).
//
//   cpuMarketWeek(c, world, { week? })   → { moves:[tx], released:[ids], news:[strings] }
//                                          one transfer-window week (nothing when the window is shut)
//   cpuSummerOpening(c, world)           → { moves, released, news }  the bulk summer business at the
//                                          start of a new season (free agents first); counts as week 0
//   cpuBidsForUser(c, world)             → { bids:[inbox items added], news:[strings] }
//   answerBid(c, world, index, 'accept'|'reject'|'counter') → { ok, reason?, tx?, fee?, bid?, raised? }
//   pruneInbox(c)                        → number of expired bids dropped
//   CPU                                  tuning constants
//
// All of them mutate c.people / c.mkt (transfer.js executeTransfer / executeLoan, kitties) and never
// rebuild the world: the caller runs people.js refreshWorld(world, c.people, c.year) afterwards. In a
// batch the module keeps its own view of the squads (a light copy of the world's maps, updated after
// every move), so every decision of the batch sees the earlier ones.

import { tooYoung } from './prospects.js';   // U91
import { rand, seedFrom } from '../../engine/math/prng.js';
import { ageOn } from './squad.js';
import { TARGET } from './names.js';
import { releaseCost } from './contracts.js';
import { book, fmtMoney } from './finance.js';
import { asciiName } from '../cup.js';
import { saleSplit, cutOf, dealSold } from './deals.js';   // U79
import {
  MKT, MAX_SQUAD, windowAt, canRegister, canLeave, sellerStance, termsNeed, marketState, kittyOf, debitKitty,
  creditSale, executeTransfer, executeLoan, leagueOfClub, retentionFee,
} from './transfer.js';

export const CPU = Object.freeze({
  // who acts
  weekActive: 0.3,           // share of the CPU clubs doing business in a window week
  winterActive: 0.2,         // … in a winter window week
  summerPasses: 4,           // passes over all clubs in the summer opening (pass 0: free agents only)
  tries: 2,                  // needs tried per club per pass
  // what a club wants (per line of its best 4-4-2 XI)
  upgrade: 0.35,             // a signing must beat the line's weakest starter by this (overall points)
  upChance: 0.55,            // chance a club looks for an upgrade at all in a pass / week (needs by size always)
  oldAge: 31,                // a starter this old is replaced by a younger player of about his level
  oldMaxAge: 28,             // … by a player at most this old
  depthBelow: 1.2,           // a depth signing (line below TARGET) may be this much below the weakest starter
  fillerSize: 23,            // under this size a club takes a free agent at bench level (≥ its fillerRank-th player)
  fillerRank: 18,
  reach: 1.5,                // a club looks no higher than its XI mean + reach
  scan: 40,                  // candidates scored per need (best overall first) …
  scanMax: 160,              // … out of at most this many looked at
  // squad bounds the CPU keeps (stricter than transfer.js: the season-end tests ask 18 / 5-5-3)
  keepMin: 19,               // a CPU seller keeps at least this many players
  lineMin: { GK: 2, DF: 5, MF: 5, FW: 3 },
  buyMax: 24,                // a club stops buying depth at this size (upgrades still, up to listAbove + 2)
  listAbove: 24,             // above this size the club lists its surplus (others pay × MKT.listed)
  releaseAbove: 26,          // above this size the club releases its worst surplus (pays releaseCost)
  // money
  feeShare: 0.65,            // at most this share of the kitty on one fee
  maxPay: 1.5,               // at most this × value (a key player: MKT.keyNfsK × value, see starRep)
  starRep: 3,                // a club this many reputation points above the seller may pay for his key player
  wageCap: 1.2,              // a club's monthly wage bill stays under wageCap × its data-year bill (startBill) …
  depthCap: 1.15,            // … × this for a signing a line below TARGET needs
  bill: { t1: 145000, t1r: 24000, t2: 60000, t2r: 37000 },   // refBill fitted to the 1990 data (fallback without world.data)
  // loans: a big club's young surplus to a smaller club
  loanRep: 6, loanAge: 21, loanChance: 0.25,
  outAge: 22, outSize: 20, outMax: 2, outRoom: 23,   // U61 loanOutPass: young surplus of a squad above outSize, ≤ outMax a club, to squads under outRoom
  // the user's players
  bidChance: { listed: 0.35, loan: 0.3, key: 0.06, xi: 0.05, bench: 0.03, surplus: 0.02 },
  bidLow: 0.8, bidHigh: 1.1,  // fee = asking × U(bidLow, bidHigh)
  raise: [0.08, 0.25],        // a countered bidder raises to fee × (1 + U(raise)) if he can, else walks away
  inboxMax: 8, bidsPerWeek: 2,
  newsMin: 1000000,          // any CPU fee this big is news; in the user's league from newsLeague
  newsLeague: 250000, newsMax: 4,
  // U20 M4-R: a retained free agent (pre-Bosman) costs his last club's tribunal fee
  tribBonus: 0.2,            // score bonus (a free agent gets +0.4): a tribunal fee is a bargain, but still a fee
  tribShare: 0.5,            // at most this share of the kitty on one tribunal fee (a fee: feeShare)
});

const LINES = ['GK', 'DF', 'MF', 'FW'];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r01 = (key) => rand({ rngState: seedFrom(key) });
/** Seeded noise in [0, 1) from a key hash and a player id (a hash of the id cached per batch). */
const ID_H = new Map();
function noise(h, id) {
  let x = ID_H.get(id);
  if (x === undefined) { x = seedFrom(id); if (ID_H.size < 50000) ID_H.set(id, x); }
  return rand({ rngState: (Math.imul(h ^ x, 0x9e3779b1) ^ (x >>> 13)) >>> 0 });
}
const round5k = (x) => Math.max(MKT.priceMin, Math.round(x / MKT.priceRound) * MKT.priceRound);
const repOf = (world, id) => world.clubById.get(id)?.reputation ?? 4;
const nameOf = (p) => asciiName(p.shortAscii || p.short || p.name || p.id);
const clubShort = (world, id) => { const k = world.clubById.get(id); return asciiName(k?.short || k?.name || id); };

/** Reference monthly wage bill of a club (fitted to the 1990 data by tier and reputation). */
export function refBill(c, world, clubId) {
  const K = CPU.bill, r = repOf(world, clubId), t = (world._lg?.get(clubId) || leagueOfClub(c, world, clubId))?.tier ?? 1;
  return t > 1 ? K.t2 + K.t2r * r : K.t1 + K.t1r * r;
}
/** Monthly wage bill of each club in the data year (the career's starting bills), per data object. */
const DATA_BILLS = new WeakMap();
export function startBill(c, world, clubId) {
  const d = world.data || world._world?.data;
  if (!d?.players?.players) return refBill(c, world, clubId);
  let m = DATA_BILLS.get(d);
  if (!m) {
    m = new Map();
    for (const p of d.players.players) if (p.club && p.contract) m.set(p.club, (m.get(p.club) || 0) + (p.contract.wage || 0));
    DATA_BILLS.set(d, m);
  }
  return m.get(clubId) || refBill(c, world, clubId);
}
/** The most a CPU club pays in wages a month: wageCap × its starting bill. */
export const wageCapOf = (c, world, clubId) => CPU.wageCap * startBill(c, world, clubId);
const billOf = (sq) => { let s = 0; for (const p of sq) s += p.contract?.wage || 0; return s; };

// ---------------------------------------------------------------------------
// The batch view: the world's maps + this batch's moves
// ---------------------------------------------------------------------------
function makeView(c, world) {
  const squads = new Map(), recs = new Map(), ages = new Map(), lg = new Map();
  for (const l of c.leagues || world.leagues) for (const id of l.clubs) lg.set(id, world.leagueById.get(l.id));
  return {
    year: world.year, season: world.season, leagues: world.leagues, leagueById: world.leagueById, clubById: world.clubById, data: world.data,
    playerById: { get: (id) => recs.get(id) || world.playerById.get(id), has: (id) => recs.has(id) || world.playerById.has(id) },
    squadOf: (id) => squads.get(id) || world.squadOf(id),
    cache: { roles: new Map(), teams: new Map() },
    _squads: squads, _recs: recs, _ev: new Map(), _world: world, _lg: lg,
    _age: (p) => { let a = ages.get(p.id); if (a === undefined) { a = ageOn(p.birth, c.year) ?? 25; ages.set(p.id, a); } return a; },
  };
}
/** Move `rec` (the player's new record) from `from` to `to` (null = free agents) in the view. */
function viewMove(v, rec, from, to) {
  const id = rec.id;
  if (from) { v._squads.set(from, v.squadOf(from).filter((q) => q.id !== id)); v.cache.roles.delete(from); v._ev.delete(from); }
  if (to) { v._squads.set(to, [...v.squadOf(to), rec]); v.cache.roles.delete(to); v._ev.delete(to); }
  v._recs.set(id, rec);
}

const byOvr = (a, b) => b.ovr - a.ovr || (a.id < b.id ? -1 : 1);
/**
 * squad.js bestXI's membership by line (the same greedy takes, each position sorted once):
 * { GK:[1], DF:[4], MF:[4], FW:[2] }. bestXI sorts a position list up to 13 times; this is the hot path.
 */
export function xiLines(sq, sorted = null) {
  const all = sorted || sq.slice().sort(byOvr);
  const by = { GK: [], DF: [], MF: [], FW: [] };
  for (const p of all) if (by[p.pos]) by[p.pos].push(p);   // each line best first (a filter keeps the order)
  const used = new Set();
  const take = (pos, n, alt) => {
    const out = [];
    for (const list of [by[pos], ...alt.map((x) => by[x])]) for (const p of list) { if (out.length >= n) break; if (!used.has(p.id)) { used.add(p.id); out.push(p); } }
    return out;
  };
  return { GK: take('GK', 1, ['DF', 'MF', 'FW']), DF: take('DF', 4, ['MF', 'FW']), MF: take('MF', 4, ['DF', 'FW']), FW: take('FW', 2, ['MF', 'DF']) };
}

/**
 * A club's lines: counts by position, the weakest / oldest starter of each line of the XI, the XI mean,
 * the wage bill, and the transfer.js roles (roleOf: the XI's top 3 'key', the rest 'xi', the next 7
 * 'bench', others 'surplus') from one sort of the squad — written into the view's role cache, which
 * sellerStance reads.
 */
function evalClub(c, v, id) {
  let ev = v._ev.get(id);
  if (ev) return ev;
  const sq = v.squadOf(id), sorted = sq.slice().sort(byOvr), xl = xiLines(sq, sorted), xi = [...xl.GK, ...xl.DF, ...xl.MF, ...xl.FW];
  const n = { GK: 0, DF: 0, MF: 0, FW: 0 };
  for (const p of sq) if (n[p.pos] != null) n[p.pos]++;
  const line = {};
  for (const L of LINES) line[L] = { weak: null, old: null, oldAge: 0 };
  let s = 0;
  const inXI = new Set();
  for (const L of LINES) for (const p of xl[L]) {
    s += p.ovr;
    inXI.add(p.id);
    const l = line[L];
    if (!l.weak || p.ovr < l.weak.ovr) l.weak = p;
    const age = v._age(p);
    if (age > l.oldAge || (age === l.oldAge && p.ovr < l.old.ovr)) { l.old = p; l.oldAge = age; }
  }
  const roles = new Map();
  let k = 0, b = 0;
  for (const p of sorted) {
    if (inXI.has(p.id)) roles.set(p.id, k++ < 3 ? 'key' : 'xi');
    else roles.set(p.id, b++ < 7 ? 'bench' : 'surplus');
  }
  v.cache.roles.set(id, roles);
  ev = { id, size: sq.length, n, line, mean: xi.length ? s / xi.length : 4, xi, roles, sorted, bill: billOf(sq), cap: wageCapOf(c, v, id), rep: repOf(v, id) };
  v._ev.set(id, ev);
  return ev;
}
const rolesOf = (c, v, id) => evalClub(c, v, id).roles;
/** Overall of the club's fillerRank-th best player (the bench level a squad filler must reach). */
function floorOf(v, ev) {
  return ev.sorted[Math.min(CPU.fillerRank - 1, ev.sorted.length - 1)]?.ovr ?? 3;
}

/** The club's needs, most urgent first: { pos, kind: 'depth'|'up'|'old'|'fill', min, maxAge?, pri }. */
function needsOf(c, v, ev, key, { freeOnly = false } = {}) {
  const out = [], kh = seedFrom(key);
  for (const L of LINES) {
    const l = ev.line[L], weak = l.weak ? l.weak.ovr : 3;
    if (ev.n[L] < TARGET[L]) out.push({ pos: L, kind: 'depth', min: Math.max(2, weak - CPU.depthBelow), pri: 5 + TARGET[L] - ev.n[L] });
    if (ev.size < MAX_SQUAD - 1 && noise(kh, L) < CPU.upChance) out.push({ pos: L, kind: 'up', min: weak + CPU.upgrade, pri: 1 + (ev.mean - weak) });
    if (l.old && l.oldAge >= CPU.oldAge && ev.size < MAX_SQUAD - 1) out.push({ pos: L, kind: 'old', min: l.old.ovr - 0.2, maxAge: CPU.oldMaxAge, pri: 1 + 0.3 * (l.oldAge - CPU.oldAge) });
  }
  if (freeOnly && ev.size < CPU.fillerSize) {
    // squad filler: the free agent who is the best value at bench level, any line under TARGET + 1
    for (const L of LINES) if (ev.n[L] < TARGET[L] + 1) out.push({ pos: L, kind: 'fill', min: floorOf(v, ev), pri: 0.5 + (TARGET[L] + 1 - ev.n[L]) * 0.2 });
  }
  out.sort((a, b) => b.pri - a.pri || LINES.indexOf(a.pos) - LINES.indexOf(b.pos) || (a.kind < b.kind ? -1 : 1));
  return out;
}

// ---------------------------------------------------------------------------
// The candidate pool (all players a CPU club could sign), by position, best first
// ---------------------------------------------------------------------------
/** The club the computer leaves alone: the user's; none in a player career (U81: his club is run like the others). */
const ownClub = (c) => (c.pro ? null : c.user?.club);
function makePool(c, v) {
  const user = ownClub(c), moved = new Set(marketState(c).tx.map((t) => t.id));
  if (c.pro) moved.add(c.pro.id);   // U81: a player career: the user's man decides for himself
  const by = { GK: [], DF: [], MF: [], FW: [] }, free = { GK: [], DF: [], MF: [], FW: [] };
  for (const p of v._world.playerById.values()) {
    if (p.retired || p.res || p.club === user || p.loan || moved.has(p.id) || !by[p.pos] || tooYoung(p, c.year)) continue;   // U91
    by[p.pos].push(p);
    if (!p.club) free[p.pos].push(p);
  }
  for (const L of LINES) { by[L].sort(byOvr); free[L].sort(byOvr); }
  return { by, free, taken: moved };
}
/** First index in a best-first list with ovr ≤ x. */
function firstAtMost(list, x) {
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].ovr > x) lo = m + 1; else hi = m; }
  return lo;
}
const yearsFor = (age) => (age >= 32 ? 1 : age >= 30 ? 2 : age <= 23 ? 4 : 3);

/** The keeper bounds a CPU seller keeps (stricter than canLeave). */
function sellerKeeps(c, v, clubId, p) {
  const ev = evalClub(c, v, clubId);
  if (ev.size - 1 < CPU.keepMin) return false;
  if (ev.n[p.pos] - 1 < CPU.lineMin[p.pos]) return false;
  return canLeave(v, clubId, p).ok;
}

/**
 * Best deal for `need` of club `ev`: free agents, players of clubs of lower or equal reputation,
 * listed / surplus players anywhere; loans of young surplus players of bigger clubs.
 * → { p, fee, wage, years, kind: 'free'|'buy'|'loan' } | null
 */
function findDeal(c, v, pool, ev, need, key, { freeOnly, kitty }) {
  const list = (freeOnly ? pool.free : pool.by)[need.pos];
  const top = ev.mean + CPU.reach;
  const user = ownClub(c), country = v.clubById.get(ev.id)?.country;
  const myLeague = v._lg.get(ev.id), kh = seedFrom(key);
  const cands = [];
  for (let i = firstAtMost(list, top), seen = 0; i < list.length && cands.length < CPU.scan && seen < CPU.scanMax; i++, seen++) {
    const p = list[i];
    if (p.ovr < need.min) break;
    if (pool.taken.has(p.id)) continue;
    const q = v.playerById.get(p.id);
    if (q.club === ev.id || q.club === user || q.retired || q.loan) continue;
    const age = v._age(q);
    if (need.maxAge && age > need.maxAge) continue;
    const free = !q.club;
    if (free && age >= 34) continue;
    if (freeOnly && !free) continue;
    const rf = free ? retentionFee(c, v, q, ev.id) : 0;   // U20 M4-R: a retained free agent's compensation
    if (rf > CPU.tribShare * kitty) continue;
    let s = (q.ovr - need.min) + 0.08 * clamp(29 - age, -5, 8);
    if (q.nat === country) s += 0.3;
    if (rf) s += CPU.tribBonus - 0.6 * rf / Math.max(1, kitty);
    else if (free) s += 0.4;
    else {
      const listed = !!c.mkt?.listed?.[q.id];
      const sr = repOf(v, q.club), role = rolesOf(c, v, q.club).get(q.id);
      if (sr > ev.rep && !listed && role !== 'surplus') {
        // a bigger club's player: only a young surplus / bench player on loan (below)
        if (!(sr >= CPU.loanRep && age <= CPU.loanAge && role === 'bench')) continue;
      }
      if (role === 'key' && !listed && ev.rep < sr + CPU.starRep) continue;
      if (!sellerKeeps(c, v, q.club, q)) continue;
      if (v._lg.get(q.club) === myLeague) s += 0.15;
      s -= 0.6 * (q.value || 0) / Math.max(1, kitty);
    }
    s += 0.25 * noise(kh, q.id);
    cands.push([s, q, age, free, rf]);
  }
  cands.sort((a, b) => b[0] - a[0] || (a[1].id < b[1].id ? -1 : 1));
  for (const [, q, age, free, rf] of cands) {
    if (!canRegister(c, v, ev.id, q).ok) continue;
    let fee = rf, kind = free ? (rf ? 'trib' : 'free') : 'buy';
    if (!free) {
      const sr = repOf(v, q.club);
      if (sr > ev.rep && !c.mkt?.listed?.[q.id] && rolesOf(c, v, q.club).get(q.id) !== 'surplus') {
        // loan of a big club's young player
        const st = sellerStance(c, v, q.id);
        if (!st.loanable || r01(`${key}:loan:${q.id}`) >= CPU.loanChance) continue;
        kind = 'loan';
      } else {
        let st = sellerStance(c, v, q.id);
        if (!st.forSale && st.reason === 'key' && ev.rep >= sr + CPU.starRep) {
          const bid = round5k(MKT.keyNfsK * (q.value || 0));
          st = sellerStance(c, v, q.id, { bid });
          if (st.forSale) st = { ...st, asking: bid, min: bid };
        }
        if (!st.forSale) continue;
        fee = round5k(st.min + r01(`${key}:fee:${q.id}`) * (st.asking - st.min));
        if (fee > CPU.feeShare * kitty) continue;
        if (fee > Math.max(CPU.maxPay, st.asking === st.min ? MKT.keyNfsK : 0) * Math.max(q.value || 0, MKT.priceMin)) continue;
      }
    }
    const years = yearsFor(age);
    const wage = kind === 'loan' ? (q.contract?.wage || 0) : termsNeed(c, v, q.id, ev.id, years);
    if (ev.bill + wage > ev.cap * (need.kind === 'depth' ? CPU.depthCap : 1)) continue;
    return { p: q, fee, wage, years, kind };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Execution in the view
// ---------------------------------------------------------------------------
function doDeal(c, v, pool, buyer, deal, out) {
  const p = deal.p, from = p.club || null;
  let tx, rec;
  if (deal.kind === 'loan') {
    tx = executeLoan(c, v, { id: p.id, to: buyer, fee: 0 });
    rec = { ...p, club: buyer, loan: { from, y: c.year } };
  } else {
    tx = executeTransfer(c, v, { id: p.id, to: buyer, fee: deal.fee, wage: deal.wage, years: deal.years, kind: deal.kind });
    rec = { ...p, club: buyer, contract: { until: c.year + clamp(deal.years, 1, 5), wage: Math.round(deal.wage) } };
    delete rec.free; delete rec.fa; delete rec.retained;
    if (from) rec.lc = from;
    if (deal.kind === 'trib') {
      // U20 M4-R: the retained player's last club gets the tribunal fee (the user's club: money + news)
      const lc = tx.from;
      rec.lc = lc;
      debitKitty(c, v, buyer, deal.fee);
      if (lc === c.user?.club) {
        if (c.fin) book(c, [{ k: 'transfer', amt: +deal.fee }]);
        creditSale(c, v, lc, deal.fee);
        out.userNews = out.userNews || [];
        out.userNews.push(`${clubShort(v, buyer)} PAY ${fmtMoney(deal.fee)} FOR ${nameOf(p)}`.slice(0, 52));
      } else creditSale(c, v, lc, deal.fee);
    } else if (deal.fee) { debitKitty(c, v, buyer, deal.fee); creditSale(c, v, from, deal.fee); }
  }
  // U21: the spell in the country (a move abroad sets the overlay `cy`, transfer.js spellStart reads it)
  const e = c.people?.p?.[p.id];
  if (e && e.cy != null) rec.cy = e.cy; else delete rec.cy;
  if (c.mkt.listed?.[p.id]) delete c.mkt.listed[p.id];
  pool.taken.add(p.id);
  viewMove(v, rec, from, buyer);
  out.moves.push(tx);
}

/** List surplus above listAbove; release the worst surplus above releaseAbove (the club pays releaseCost from its kitty). */
function trimSquad(c, v, clubId, out, { release }) {
  if (v.squadOf(clubId).length <= CPU.listAbove) return;
  const ev = evalClub(c, v, clubId);
  if (ev.size <= CPU.listAbove) return;
  const inXI = new Set(ev.xi.map((p) => p.id));
  const sq = v.squadOf(clubId).filter((p) => !inXI.has(p.id) && !p.loan && !p.free && p.id !== c.pro?.id);
  // worst first: overall, older first on ties
  sq.sort((a, b) => a.ovr - b.ovr || v._age(b) - v._age(a) || (a.id < b.id ? -1 : 1));
  let size = ev.size;
  const n = { ...ev.n };
  for (const p of sq) {
    if (size <= CPU.listAbove) break;
    if (n[p.pos] - 1 < TARGET[p.pos]) continue;
    if (release && size > CPU.releaseAbove) {
      const { cost } = releaseCost(c, p);
      const e = c.people.p[p.id] || (c.people.p[p.id] = {});
      e.club = null; e.fa = c.year; e.lc = clubId; delete e.k; delete e.ln; delete e.rt;
      if (c.mkt.listed?.[p.id]) delete c.mkt.listed[p.id];
      debitKitty(c, v, clubId, cost);
      const rec = { ...p, club: null, free: true, fa: c.year, lc: clubId };
      delete rec.contract;
      viewMove(v, rec, clubId, null);
      out.released.push(p.id);
      size--; n[p.pos]--;
    } else {
      c.mkt.listed[p.id] = 1;
      size--; n[p.pos]--;
    }
  }
}

function clubOrder(c, v, key) {
  const user = ownClub(c), ids = [];
  for (const l of c.leagues || v.leagues) for (const id of l.clubs) if (id !== user) ids.push(id);
  const h = seedFrom(`${key}:ord`);
  return ids.map((id) => [noise(h, id), id]).sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).map((x) => x[1]);
}

/** One pass over the clubs. `active` = share of clubs acting; `freeOnly` = only free agents. → deals done */
function pass(c, v, pool, key, out, { active = 1, freeOnly = false }) {
  let done = 0;
  const ah = seedFrom(`${key}:act`);
  for (const id of clubOrder(c, v, key)) {
    const k2 = `${key}:${id}`;
    if (active < 1 && noise(ah, id) >= active) continue;
    const ev = evalClub(c, v, id);
    if (ev.size >= MAX_SQUAD) continue;
    const kitty = kittyOf(c, v, id);
    const needs = needsOf(c, v, ev, k2, { freeOnly }).filter((n) => n.kind === 'depth' || n.kind === 'fill' || ev.size < CPU.buyMax || (n.kind !== 'depth' && ev.size < CPU.listAbove + 2));
    let t = 0;
    for (const need of needs) {
      if (!freeOnly && t++ >= CPU.tries) break;
      const deal = findDeal(c, v, pool, ev, need, `${k2}:${need.pos}:${need.kind}`, { freeOnly: freeOnly || need.kind === 'fill', kitty });
      if (deal) { doDeal(c, v, pool, id, deal, out); done++; break; }
    }
  }
  return done;
}

/**
 * U61: the young surplus goes out on loan — a player ≤ CPU.outAge outside the XI and the next 7 men
 * of a squad above CPU.outSize to a smaller club of his country (then anywhere) where he would play:
 * no worse than its weakest starter of the line − 0.4. Each club lends at most CPU.outMax a summer.
 */
function loanOutPass(c, v, pool, key, out) {
  const order = clubOrder(c, v, key);
  for (const id of order) {
    const ev = evalClub(c, v, id);
    if (ev.size <= CPU.outSize) continue;
    const roles = ev.roles, sq = ev.sorted.filter((p) => roles.get(p.id) === 'surplus' && !p.loan && v._age(p) <= CPU.outAge && !pool.taken.has(p.id));
    let n = 0;
    for (const p of sq.sort((a, b) => (b.potential ?? 0) - (a.potential ?? 0) || byOvr(a, b))) {
      if (n >= CPU.outMax) break;
      if (!sellerKeeps(c, v, id, p)) continue;
      let best = null;
      for (const to of order) {
        if (to === id || repOf(v, to) > ev.rep) continue;
        const sz = v.squadOf(to).length;
        if (sz >= CPU.outRoom) continue;
        const te = evalClub(c, v, to), l = te.line[p.pos], weak = l.weak ? l.weak.ovr : 0;
        if (p.ovr < weak - 0.4 || p.ovr > te.mean + CPU.reach) continue;
        const s = (v.clubById.get(to)?.country === v.clubById.get(id)?.country ? 1 : 0) + (p.ovr - weak) + 0.4 * noise(seedFrom(`${key}:${p.id}`), to);
        if (!best || s > best.s) best = { s, to };
      }
      if (!best || !canRegister(c, v, best.to, p).ok) continue;
      doDeal(c, v, pool, best.to, { p, kind: 'loan' }, out);
      n++;
    }
  }
}

function newsOf(c, v, out) {
  const user = c.user?.club, ul = c.user?.league;
  const inUL = (id) => id && leagueOfClub(c, v, id)?.id === ul;
  const items = out.moves.filter((t) => t.to !== user && t.from !== user && (t.fee >= CPU.newsMin || (t.fee >= CPU.newsLeague && (inUL(t.to) || inUL(t.from)))));
  items.sort((a, b) => b.fee - a.fee || (a.id < b.id ? -1 : 1));
  return items.slice(0, CPU.newsMax).map((t) => `${nameOf(v.playerById.get(t.id))} TO ${clubShort(v, t.to)} FOR ${fmtMoney(t.fee)}`.slice(0, 52));
}

/** Drop the user's inbox bids whose window has closed. → number dropped */
export function pruneInbox(c) {
  const m = marketState(c), open = windowAt(c).open, n = m.inbox.length;
  m.inbox = m.inbox.filter((b) => open && (c.week | 0) < b.until);
  return n - m.inbox.length;
}

/**
 * One window week of CPU business (`week` defaults to c.week; nothing when the window is shut there).
 * A share of the clubs (seeded) tries its most urgent needs; squads above the bounds list / release.
 */
export function cpuMarketWeek(c, world, { week = null } = {}) {
  const w = week ?? (c.week | 0);
  const m = marketState(c);
  const out = { moves: [], released: [], news: [] };
  const win = windowAt({ ...c, week: w });
  pruneInbox(c);
  if (!win.open) return out;
  m.last = Math.max(m.last, w);
  const v = makeView(c, world), pool = makePool(c, v), key = `${c.seed}:${c.year}:cpu:w${w}`;
  pass(c, v, pool, key, out, { active: win.kind === 'winter' ? CPU.winterActive : CPU.weekActive });
  for (const id of clubOrder(c, v, key)) trimSquad(c, v, id, out, { release: win.weeksLeft <= 1 });
  out.mine = out.userNews || [];   // the user's own sales: always shown (season.js caps the rest)
  out.news = [...out.mine, ...newsOf(c, v, out)];
  delete out.userNews;
  return out;
}

/**
 * The opening of a summer window (NEXT SEASON, before the first match): free agents first (pass 0),
 * then CPU.summerPasses − 1 passes of all business, then lists and releases. Counts as week 0.
 */
export function cpuSummerOpening(c, world) {
  const m = marketState(c);
  const out = { moves: [], released: [], news: [] };
  if (m.last >= 0) return out;   // once a season, before any window week has run
  const v = makeView(c, world), pool = makePool(c, v), key = `${c.seed}:${c.year}:cpu:open`;
  m.last = Math.max(m.last, c.week | 0);
  pass(c, v, pool, `${key}:f0`, out, { freeOnly: true });
  for (let i = 1; i < CPU.summerPasses; i++) pass(c, v, pool, `${key}:p${i}`, out, { active: 0.7 });
  loanOutPass(c, v, pool, `${key}:lo`, out);
  pass(c, v, pool, `${key}:f1`, out, { freeOnly: true });
  for (const id of clubOrder(c, v, key)) trimSquad(c, v, id, out, { release: true });
  out.mine = out.userNews || [];   // the user's own sales: always shown (season.js caps the rest)
  out.news = [...out.mine, ...newsOf(c, v, out)];
  delete out.userNews;
  return out;
}

// ---------------------------------------------------------------------------
// The user's players: CPU bids, the user's answers
// ---------------------------------------------------------------------------
/** The highest fee the bidder goes to when countered (deterministic per bid). */
function bidMax(c, world, b) {
  const p = world.playerById.get(b.id);
  const u = r01(`${c.seed}:${c.year}:bidmax:${b.id}:${b.from}:${b.w}`);
  const k = kittyOf(c, world, b.from);
  return Math.min(round5k(b.fee * (1 + CPU.raise[0] + u * (CPU.raise[1] - CPU.raise[0]))), Math.floor(CPU.feeShare * k / MKT.priceRound) * MKT.priceRound,
    round5k(MKT.keyNfsK * Math.max(p?.value || 0, MKT.priceMin)));
}

/**
 * CPU bids for the user's players on a window week: listed players (c.mkt.listed[id] 1) draw bids
 * more often, loan-listed ones (2) loan offers; good players now and then. A bidder must want the
 * player (an upgrade on its weakest starter of the line, or a line below TARGET), afford the fee
 * (≤ feeShare × kitty) and his wage (≤ wageCap × refBill) and be allowed to register him.
 * Adds { id, from, fee, w, until, loan? } to c.mkt.inbox (until = first week the window is shut).
 */
export function cpuBidsForUser(c, world) {
  const m = marketState(c), out = { bids: [], news: [] };
  pruneInbox(c);
  const win = windowAt(c);
  if (!win.open) return out;
  const user = c.user.club, w = c.week | 0, until = w + win.weeksLeft;
  const key = `${c.seed}:${c.year}:bids:w${w}`;
  const v = makeView(c, world);
  const want = [];
  for (const p of world.squadOf(user)) {
    if (m.inbox.some((b) => b.id === p.id) || p.loan) continue;
    const listed = m.listed[p.id] | 0;
    const st = sellerStance(c, world, p.id);
    if (!st.forSale) continue;   // squad bounds, a new signing, on loan
    const ch = listed === 1 ? CPU.bidChance.listed : listed === 2 ? CPU.bidChance.loan : CPU.bidChance[st.role] ?? 0.02;
    if (r01(`${key}:${p.id}`) >= ch) continue;
    want.push([p, st, listed]);
  }
  want.sort((a, b) => b[0].ovr - a[0].ovr || (a[0].id < b[0].id ? -1 : 1));
  for (const [p, st, listed] of want) {
    if (out.bids.length >= CPU.bidsPerWeek || m.inbox.length >= CPU.inboxMax) break;
    const age = ageOn(p.birth, c.year) ?? 25, loan = listed === 2;
    let best = null;
    for (const id of clubOrder(c, v, `${key}:${p.id}`)) {
      const ev = evalClub(c, v, id), l = ev.line[p.pos];
      const weak = l.weak ? l.weak.ovr : 0;
      if (!(p.ovr >= weak + (loan ? -0.3 : 0.2) || ev.n[p.pos] < TARGET[p.pos])) continue;
      if (p.ovr > ev.mean + CPU.reach + 0.5) continue;
      if (loan && ev.rep >= repOf(world, user) + 2) continue;
      if (!canRegister(c, world, id, p).ok) continue;
      const fee = loan ? 0 : round5k(st.asking * (CPU.bidLow + r01(`${key}:${p.id}:${id}:fee`) * (CPU.bidHigh - CPU.bidLow)));
      if (fee > CPU.feeShare * kittyOf(c, world, id)) continue;
      const wage = loan ? (p.contract?.wage || 0) : termsNeed(c, world, p.id, id, yearsFor(age));
      if (ev.bill + wage > ev.cap) continue;
      const s = (p.ovr - weak) + 0.1 * ev.rep + 0.3 * r01(`${key}:${p.id}:${id}:s`);
      if (!best || s > best.s) best = { s, id, fee };
    }
    if (!best) continue;
    const b = { id: p.id, from: best.id, fee: best.fee, w, until, ...(loan ? { loan: true } : {}) };
    m.inbox.push(b);
    out.bids.push(b);
    out.news.push((loan ? `${clubShort(world, best.id)} WANT ${nameOf(p)} ON LOAN` : `${clubShort(world, best.id)} BID ${fmtMoney(best.fee)} FOR ${nameOf(p)}`).slice(0, 52));
  }
  return out;
}

/**
 * The user's answer to inbox item `index`. accept → the sale (or loan): executeTransfer to the bidder
 * at his termsNeed wage, the fee booked { k: 'transfer', amt: +fee }, creditSale (the board's budget),
 * the bidder's kitty debited; refused when the player cannot leave (squad bounds) or the bidder can
 * no longer register / afford him. counter → the bidder raises once (bidMax) or walks away. reject →
 * dropped. The caller rebuilds the world (refreshWorld) after an accepted bid.
 */
export function answerBid(c, world, index, action, how = 0) {   // U79: `how` = SELL_HOW (deals.js)
  const m = marketState(c);
  const b = m.inbox[index];
  if (!b) return { ok: false, reason: 'gone' };
  const drop = () => { m.inbox = m.inbox.filter((x) => x !== b); };
  if (!windowAt(c).open || (c.week | 0) >= b.until) { drop(); return { ok: false, reason: 'expired' }; }
  const p = world.playerById.get(b.id), user = c.user.club;
  if (!p || p.club !== user) { drop(); return { ok: false, reason: 'gone' }; }
  if (action === 'reject') { drop(); return { ok: true, bid: b }; }
  if (action === 'counter') {
    const mx = b.loan || b.r ? 0 : bidMax(c, world, b);
    if (mx >= b.fee + MKT.priceRound) { b.fee = mx; b.r = 1; return { ok: true, raised: true, bid: b }; }
    drop();
    return { ok: false, reason: 'walked', bid: b };
  }
  if (action !== 'accept') return { ok: false, reason: 'action' };
  const leave = canLeave(world, user, p);
  if (!leave.ok) return { ok: false, reason: leave.reason, bid: b };
  if (!canRegister(c, world, b.from, p).ok) { drop(); return { ok: false, reason: 'register', bid: b }; }
  if (b.fee > kittyOf(c, world, b.from)) { drop(); return { ok: false, reason: 'money', bid: b }; }
  let tx;
  const split = b.loan ? null : saleSplit(b.fee, how), cut = b.loan ? 0 : cutOf(c, b.id, split.total);
  if (b.loan) tx = executeLoan(c, world, { id: b.id, to: b.from, fee: b.fee });
  else {
    const years = yearsFor(ageOn(p.birth, c.year) ?? 25);
    tx = executeTransfer(c, world, { id: b.id, to: b.from, fee: split.total, wage: termsNeed(c, world, b.id, b.from, years), years, kind: 'sell' });
  }
  if (b.fee) {
    const now = b.loan ? b.fee : split.now;
    book(c, [{ k: b.loan ? 'loanfee' : 'transfer', amt: now }, ...(cut ? [{ k: 'transfer', amt: -cut }] : [])]);
    creditSale(c, world, user, Math.max(0, now - cut));
    debitKitty(c, world, b.from, now);
  }
  if (split) dealSold(c, { id: b.id, to: b.from, split });
  m.inbox = m.inbox.filter((x) => x.id !== b.id);
  if (m.listed[b.id]) delete m.listed[b.id];
  return { ok: true, tx, fee: split ? split.total : b.fee, bid: b, ...(split ? { split, cut } : {}) };
}
