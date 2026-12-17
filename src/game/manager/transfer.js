// manager/transfer.js — U20 M4 shared market rules (docs/design/MANAGER-M4.md §1): windows, the
// foreign-player limit, squad bounds, what a club asks for a player, what a player asks to move,
// and the overlay moves (transfer, loan, loan return). Used by market.js (the user's deals) and
// cpu-market.js (the CPU clubs). Pure and deterministic: no DOM, no Math.random, no clock.
//
//   MKT                                   constants (windows, prices, terms, kitties)
//   windowAt(c)                           → { open, kind, weeksLeft, next }
//   isForeign(p, country) / foreignCount(world, clubId) / foreignLimitOf(c, world, clubId)
//   canRegister(c, world, clubId, p)      → { ok, reason? }   ('foreign' | 'full')
//   canLeave(world, clubId, p)            → { ok, reason? }   ('squad' | 'gk')
//   roleOf(world, clubId, id)             → 'key' | 'xi' | 'bench' | 'surplus'
//   sellerStance(c, world, id, { bid?, buyer? }) → { forSale, asking, min, loanable, role, reason? }
//   retentionFee(c, world, p, buyer?)     → pre-Bosman compensation owed to a free agent's last club (0 = none)
//   termsNeed(c, world, id, toClub, years) / signOnAsk(c, world, id, toClub, years) / termsValue(offer) / termsAnswer(...)
//   marketState(c) / kittyOf(c, world, clubId) / creditSale(c, clubId, fee)
//   executeTransfer(c, world, deal) / executeLoan(c, world, deal) / returnLoans(people, year)

import { ageOn, bestXI } from './squad.js';
import { wageDemand, yearsFactor, MIN_SQUAD, MIN_GK, BOSMAN_YEAR } from './contracts.js';

export const MAX_SQUAD = 35;

export const MKT = Object.freeze({
  // windows in weeks of the shared calendar (c.week = the next week to play; c.G weeks a season)
  summerWeeks: 4,             // pre-season + the first weeks (≈ August)
  winterAt: 0.48, winterWeeks: 4,   // ≈ January
  // asking price = value × role × contract × listed (rounded to 5K, ≥ 5K); min = minK × asking
  role: { key: 1.6, xi: 1.25, bench: 1.0, surplus: 0.8 },
  contract: [0.75, 0.9, 1],   // years left after this season: 0, 1, ≥ 2
  listed: 0.85,
  minK: 0.85,
  keyNfsK: 2,                 // a CPU club's key player: only for a bid ≥ keyNfsK × value
  priceRound: 5000, priceMin: 5000,
  // personal terms
  moveRep: 0.06,              // + per reputation point the player steps down
  moveTier: 0.12,             // + when the buyer plays in a lower tier
  freeK: 0.95,                // free agents ask a little less…
  bonusMonths: 2,             // signing-on fee a player expects = bonusMonths × need …
  freeBonusK: 1.5,            // … × 1.5 for a free agent (no fee was paid for him)
  bonusK: 1.25,               // a unit of signing-on fee is worth 1.25 units of wage to the player
  counterK: 0.9,              // terms between 90 % and 100 % of the need → counter
  loanFeeK: 0.05,             // loan fee asked = 5 % of the value
  saleShare: 0.75,            // share of a sale fee the board adds to the user's transfer budget
  // CPU transfer kitties at the season start: tier 1 base + sq·rep², tier 2 base2 + sq2·rep² (stream B may tune)
  kitty: { t1: 100000, t1sq: 50000, t2: 40000, t2sq: 20000, round: 10000 },
  // nationalities that do not count as foreign, by club country (1990: British and Irish players in England)
  exempt: { ENG: ['SCO', 'WAL', 'NIR', 'IRL'] },
  // U20 M4-R: before the Bosman ruling (season 1995–96) an out-of-contract player's last club keeps his
  // registration for one season: whoever signs him pays it a fixed compensation (a tribunal's fee)
  bosmanYear: BOSMAN_YEAR,   // 1995 (contracts.js)
  tribunal: [[23, 1.0], [27, 0.8], [30, 0.55], [Infinity, 0.3]],   // [age ≤, × value]
});

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const round = (x, q) => Math.round(x / q) * q;

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------
/** The transfer window at the career's current week. Free agents ignore it (kind 'free' deals). */
export function windowAt(c) {
  const G = c.G || 46, w = c.week | 0;
  const ws = Math.floor(MKT.winterAt * G), we = ws + MKT.winterWeeks;
  if (c.finished) return { open: false, kind: null, weeksLeft: 0, next: { kind: 'summer', week: 0 } };
  if (w < MKT.summerWeeks) return { open: true, kind: 'summer', weeksLeft: MKT.summerWeeks - w, next: null };
  if (w >= ws && w < we) return { open: true, kind: 'winter', weeksLeft: we - w, next: null };
  return { open: false, kind: null, weeksLeft: 0, next: w < ws ? { kind: 'winter', week: ws } : { kind: 'summer', week: 0 } };
}

// ---------------------------------------------------------------------------
// Foreign players, squad bounds
// ---------------------------------------------------------------------------
export function isForeign(p, country) {
  if (!p?.nat || !country || p.nat === country) return false;
  return !(MKT.exempt[country] || []).includes(p.nat);
}
const countryOf = (world, clubId) => world.clubById.get(clubId)?.country;
export function foreignCount(world, clubId) {
  const k = countryOf(world, clubId);
  return world.squadOf(clubId).filter((p) => isForeign(p, k)).length;
}
/** The club's league this season (career leagues: promotion / relegation applied). */
export function leagueOfClub(c, world, clubId) {
  const l = c.leagues?.find((x) => x.clubs.includes(clubId));
  return world.leagueById.get(l ? l.id : world.clubById.get(clubId)?.league) || null;
}
export function foreignLimitOf(c, world, clubId) { return leagueOfClub(c, world, clubId)?.foreignLimit ?? 3; }

/** Can `clubId` register `p` now (foreign limit, squad full)? Grandfathered clubs keep, but cannot add. */
export function canRegister(c, world, clubId, p) {
  if (world.squadOf(clubId).length >= MAX_SQUAD) return { ok: false, reason: 'full' };
  if (isForeign(p, countryOf(world, clubId)) && foreignCount(world, clubId) >= foreignLimitOf(c, world, clubId)) return { ok: false, reason: 'foreign' };
  return { ok: true };
}
/** Can `p` leave `clubId` without breaking its squad bounds (16 players, 2 keepers)? */
export function canLeave(world, clubId, p) {
  const sq = world.squadOf(clubId);
  if (sq.length - 1 < MIN_SQUAD) return { ok: false, reason: 'squad' };
  if (p.pos === 'GK' && sq.filter((q) => q.pos === 'GK').length - 1 < MIN_GK) return { ok: false, reason: 'gk' };
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Seller
// ---------------------------------------------------------------------------
/** The player's role at his club: the XI's top 3 'key', the rest of the XI 'xi', the next 7 'bench', others 'surplus'. */
export function roleOf(world, clubId, id) {
  world.cache.roles = world.cache.roles || new Map();
  let m = world.cache.roles.get(clubId);
  if (!m) {
    m = new Map();
    const sq = world.squadOf(clubId), xi = bestXI(sq);
    const inXI = new Set(xi.map((p) => p.id));
    xi.slice().sort((a, b) => b.ovr - a.ovr || (a.id < b.id ? -1 : 1)).forEach((p, i) => m.set(p.id, i < 3 ? 'key' : 'xi'));
    sq.filter((p) => !inXI.has(p.id)).sort((a, b) => b.ovr - a.ovr || (a.id < b.id ? -1 : 1))
      .forEach((p, i) => m.set(p.id, i < 7 ? 'bench' : 'surplus'));
    world.cache.roles.set(clubId, m);
  }
  return m.get(id) || 'surplus';
}

/** True when the player moved to his club this season (a club does not sell a new signing). */
export function joinedThisSeason(c, id, clubId) {
  return !!c.mkt?.tx?.some((t) => t.id === id && t.to === clubId);
}

/** True before the Bosman ruling: out-of-contract players stay registered with their last club. */
export const preBosman = (year) => (year | 0) < MKT.bosmanYear;
/**
 * U20 M4-R: the compensation (a tribunal's fixed fee) owed to the last club of a RETAINED free agent:
 * one whose contract ran out unrenewed at a season end before the Bosman ruling (overlay `rt`, world
 * `retained`), in his first free season (fa === c.year), while c.year < MKT.bosmanYear and his last
 * club (lc) still exists. fee = value × MKT.tribunal age factor (≤ 23 1.0, ≤ 27 0.8, ≤ 30 0.55, else
 * 0.3), rounded to 5K, ≥ 5K. 0 for anyone else, and for the last club itself (`buyer` === lc).
 */
export function retentionFee(c, world, p, buyer = null) {
  if (!p || p.retired || p.club || !preBosman(c.year)) return 0;
  const e = c.people?.p?.[p.id];
  const rt = e ? !!e.rt : !!p.retained;
  const fa = e && 'fa' in e ? e.fa : p.fa;
  const lc = (e && e.lc) ?? p.lc;
  if (!rt || fa !== c.year || !lc || !world.clubById.has(lc) || buyer === lc) return 0;
  const age = ageOn(p.birth, c.year) ?? 25;
  const k = MKT.tribunal.find(([a]) => age <= a)[1];
  return Math.max(MKT.priceMin, round((p.value || 0) * k, MKT.priceRound));
}

/**
 * What the player's club asks. `bid` (optional) lets a CPU club's key player go for ≥ 2 × value.
 * Free agents: for sale at 0 — but a RETAINED free agent (pre-Bosman, retentionFee) at his fixed
 * compensation, owed to his last club (`owner`), not negotiable; `buyer` (default the user's club)
 * pays nothing to re-sign his own former player.
 */
export function sellerStance(c, world, id, { bid = null, buyer = c.user?.club ?? null } = {}) {
  const p = world.playerById.get(id);
  if (!p || p.retired) return { forSale: false, asking: 0, min: 0, loanable: false, role: null, reason: 'gone' };
  if (p.free || !p.club) {
    const fee = retentionFee(c, world, p, buyer);
    if (fee) return { forSale: true, asking: fee, min: fee, loanable: false, role: null, free: true, retained: true, owner: p.lc ?? c.people?.p?.[id]?.lc };
    return { forSale: true, asking: 0, min: 0, loanable: false, role: null, free: true };
  }
  const club = p.club, role = roleOf(world, club, id);
  const left = p.contract ? p.contract.until - (c.year + 1) : 0;
  const listed = c.mkt?.listed?.[id] === 1;   // 2 = available for loan only (no discount)
  const asking = Math.max(MKT.priceMin, round((p.value || 0) * MKT.role[role] * MKT.contract[clamp(left, 0, 2)] * (listed ? MKT.listed : 1), MKT.priceRound));
  const min = round(asking * MKT.minK, MKT.priceRound);
  const age = ageOn(p.birth, c.year) ?? 25;
  const out = { forSale: true, asking, min, role, listed, loanable: !p.loan && (role === 'surplus' || (role === 'bench' && age <= 23)) };
  const leave = canLeave(world, club, p);
  if (!leave.ok) return { ...out, forSale: false, loanable: false, reason: leave.reason };
  if (p.loan) return { ...out, forSale: false, loanable: false, reason: 'loan' };
  if (joinedThisSeason(c, id, club)) return { ...out, forSale: false, loanable: false, reason: 'new' };
  if (role === 'key' && club !== c.user?.club && !listed && !(bid != null && bid >= MKT.keyNfsK * (p.value || 0))) return { ...out, forSale: false, reason: 'key' };
  return out;
}

// ---------------------------------------------------------------------------
// Personal terms
// ---------------------------------------------------------------------------
const repOf = (world, id) => clamp(world.clubById.get(id)?.reputation ?? 4, 1, 10);
/** Monthly wage `id` wants to join `toClub` for `years` (1..5). */
export function termsNeed(c, world, id, toClub, years) {
  const p = world.playerById.get(id);
  const age = ageOn(p.birth, c.year) ?? 25, repTo = repOf(world, toClub);
  let k = yearsFactor(p, age, clamp(years | 0, 1, 5));
  if (p.free || !p.club) k *= MKT.freeK;
  else {
    k *= 1 + MKT.moveRep * Math.max(0, repOf(world, p.club) - repTo);
    const tFrom = leagueOfClub(c, world, p.club)?.tier ?? 1, tTo = leagueOfClub(c, world, toClub)?.tier ?? 1;
    if (tTo > tFrom) k *= 1 + MKT.moveTier;
  }
  return Math.ceil((wageDemand(p, { age, year: c.year, clubRep: repTo }) * k) / 10) * 10;
}
/** The signing-on fee the player expects (on top of the wage). */
export function signOnAsk(c, world, id, toClub, years) {
  const p = world.playerById.get(id);
  return round(termsNeed(c, world, id, toClub, years) * MKT.bonusMonths * (p.free || !p.club ? MKT.freeBonusK : 1), 1000);
}
/** The monthly worth of an offer to the player: wage + bonusK · bonus spread over the months. */
export function termsValue({ wage = 0, years = 1, bonus = 0 }) { return (+wage || 0) + (MKT.bonusK * (+bonus || 0)) / (12 * clamp(years | 0, 1, 5)); }
/**
 * The player's answer to `{ wage, years, bonus }` for `toClub`: ok when termsValue ≥ need +
 * the expected sign-on fee's monthly worth; 'counter' from counterK of it; else 'low'.
 * counter = { wage: need, years, bonus: ask }.
 */
export function termsAnswer(c, world, id, toClub, offer) {
  const years = clamp(offer.years | 0, 1, 5);
  const need = termsNeed(c, world, id, toClub, years), ask = signOnAsk(c, world, id, toClub, years);
  const want = termsValue({ wage: need, years, bonus: ask });
  const got = termsValue({ ...offer, years });
  const counter = { wage: need, years, bonus: ask };
  if (got >= want) return { ok: true, need, ask };
  return { ok: false, reason: got >= MKT.counterK * want ? 'counter' : 'low', counter, need, ask };
}

// ---------------------------------------------------------------------------
// Market state, CPU kitties
// ---------------------------------------------------------------------------
export function marketState(c) {
  if (!c.mkt || c.mkt.y !== c.year) c.mkt = { y: c.year, tx: [], listed: {}, neg: {}, inbox: [], cpu: {}, last: -1 };
  return c.mkt;
}
/** A CPU club's transfer kitty this season (lazy: reputation and tier). */
export function kittyOf(c, world, clubId) {
  const m = marketState(c);
  if (m.cpu[clubId] == null) {
    const K = MKT.kitty, r = repOf(world, clubId), t = leagueOfClub(c, world, clubId)?.tier ?? 1;
    m.cpu[clubId] = round(t > 1 ? K.t2 + K.t2sq * r * r : K.t1 + K.t1sq * r * r, K.round);
  }
  return m.cpu[clubId];
}
/** A sale's money: a CPU club's kitty, or the user's transfer budget (saleShare of the fee). */
export function creditSale(c, world, clubId, fee) {
  if (clubId === c.user?.club) { if (c.fin?.budget) c.fin.budget.transfer = Math.round(c.fin.budget.transfer + MKT.saleShare * fee); }
  else { kittyOf(c, world, clubId); c.mkt.cpu[clubId] += fee; }
}
/** A purchase's money for a CPU club (the user's purchases are booked by market.js). */
export function debitKitty(c, world, clubId, amt) { kittyOf(c, world, clubId); c.mkt.cpu[clubId] -= amt; }

// ---------------------------------------------------------------------------
// Moves (overlay only: no money, no world rebuild)
// ---------------------------------------------------------------------------
const entry = (c, id) => { c.people = c.people || { p: {}, add: [] }; return c.people.p[id] || (c.people.p[id] = {}); };

/**
 * Transfer / free signing: club = to, a new contract until c.year + years (1 = this season only).
 * U20 M4-R: kind 'trib' = a retained free agent (the tx `from` is his last club, who got the fee).
 */
export function executeTransfer(c, world, { id, to, fee = 0, wage, years, kind = null }) {
  const p = world.playerById.get(id);
  const from = p.club ?? (kind === 'trib' ? (c.people?.p?.[id]?.lc ?? p.lc ?? null) : null), t = kind || (from ? 'buy' : 'free');
  const e = entry(c, id);
  if (e.ln) { delete e.ln; }
  delete e.rt;
  e.club = to;
  e.k = { until: c.year + clamp(years | 0, 1, 5), wage: Math.round(wage) };
  delete e.fa;
  if (from) e.lc = from;
  const tx = { w: c.week | 0, id, from, to, fee: Math.round(fee) || 0, t };
  marketState(c).tx.push(tx);
  return tx;
}
/** Loan: club = to, ln = { from, y }; the parent club keeps the contract, the borrower pays the wage. */
export function executeLoan(c, world, { id, to, fee = 0 }) {
  const p = world.playerById.get(id);
  const e = entry(c, id);
  e.club = to;
  e.ln = { from: p.club, y: c.year };
  const tx = { w: c.week | 0, id, from: p.club, to, fee: Math.round(fee) || 0, t: 'loan' };
  marketState(c).tx.push(tx);
  return tx;
}
/** Season end: loans of `year` (or earlier) go back to the parent club. Mutates `people`. → [ids] */
export function returnLoans(people, year) {
  const back = [];
  for (const [id, e] of Object.entries(people?.p || {})) {
    if (!e.ln || e.ln.y > year) continue;
    e.club = e.ln.from;
    delete e.ln;
    back.push(id);
  }
  return back;
}
