// manager/market.js — U20 M4 stream A: the user's transfer market (docs/design/MANAGER-M4.md §2).
// Search, the two-phase negotiation (fee with the club → personal terms with the player), free
// agents, loans in, the transfer / loan list of the user's own players. The shared rules (windows,
// foreign limit, seller stance, personal terms, overlay moves) are transfer.js.
//
// Every function mutates the career `c` (c.people, c.mkt, c.fin) and returns a result; none of
// them rebuilds the world: after a completed deal (`ok` with a `tx`) the caller runs
// people.js refreshWorld(world, c.people, c.year). Pure and deterministic: no DOM, no
// Math.random, no clock.
//
//   searchPlayers(c, world, filters)         → { rows, total, page, pages, per }
//   bidFee(c, world, id, fee)                → { ok, reason?, why?, fee?, counter?, asking?, talksLeft }
//   offerTerms(c, world, id, offer)          → { ok, reason?, counter?, talksLeft, tx?, fee?, wage?, years?, bonus?, until? }
//   bidLoan(c, world, id, { fee })           → { ok, reason?, why?, asked?, talksLeft, tx?, fee? }
//   listPlayer(c, world, id, on) / loanOut(c, world, id, on) → { ok, reason?, listed }
//   talkState(c, world, id)                  → the negotiation state of a player for the UI (see below)
//   loanFeeOf(p) / periodOf(c) / marketHousekeeping(c) → { dropped }
//
// Negotiation state, c.mkt.neg[id] = { per, free, club, phase: 'fee'|'terms', fee?, counter?,
//   talks (fee bids), tt (terms offers), lt (loan bids), w }. `per` is the market period the talks
// belong to ('summer', 'winter', or 'gap:<next window>' between windows): talks — and their counts
// (MAX_TALKS per phase) — last for one period; a closed window drops every talk but a free agent's.
//
// U20 M4-R, pre-Bosman retention: a RETAINED free agent (transfer.js retentionFee > 0) goes straight to
// terms like any free agent, but his last club's fixed compensation is paid on completion ({ k:
// 'transfer', amt: −fee }, the transfer budget, creditSale to the last club; tx kind 'trib'), the fee
// + sign-on fee must fit the transfer budget before an offer is used ('budget'), and it is a fee move:
// only in a window ('window'). Search rows / talkState expose `retained` and `owner` (the last club);
// the row's `asking` / the stance is the fee.

import { worthOf, feeFor, nowOf, dealBought } from './deals.js';   // U79
import { potOf } from '../r100.js';   // U65: ratings shown 1-100
import { seenOf } from './scouts.js';   // U62
import { ABROAD, isAbroad } from './prospects.js';   // U91
import { asciiName } from '../cup.js';
import { ageOn } from './squad.js';
import { MAX_TALKS, preferredYears } from './contracts.js';
import { wageBill, book } from './finance.js';
import {
  MKT, windowAt, isForeign, foreignClass, registerContext, registerWith, canRegister, sellerStance, termsNeed, signOnAsk,
  termsAnswer, marketState, creditSale, executeTransfer, executeLoan, retentionFee,
} from './transfer.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const round = (x, q) => Math.round(x / q) * q;

/** Market constants of the user's side (D-U20-A-*). */
export const UMKT = Object.freeze({
  per: 12,              // search rows per page (default)
  wageFloor: 0.8,       // a player never takes a wage below 80 % of his need, whatever the sign-on fee
  loanRound: 1000,      // loan fee asked = MKT.loanFeeK × value rounded to 1K
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
/** The market period of the career's current week: talks and their counts last one period. */
export function periodOf(c) {
  const win = windowAt(c);
  return win.open ? win.kind : `gap:${win.next?.kind || 'summer'}`;
}
/** The loan fee a club asks: MKT.loanFeeK × value (rounded to 1K, ≥ 0). */
export function loanFeeOf(p) { return Math.max(0, round(MKT.loanFeeK * (p?.value || 0), UMKT.loanRound)); }

const userClub = (c) => c.user?.club;
/** The user's player: at the club, or out on loan from it. */
const mine = (c, p) => !!p && (p.club === userClub(c) || p.loan?.from === userClub(c));
const isFree = (p) => !!(p && (p.free || !p.club) && !p.retired);
const nameOf = (p) => asciiName(p.shortAscii || p.short || p.name || p.id);
/** The club → league map of this season (promotion / relegation applied). */
function leagueMap(c, world) {
  const m = new Map();
  for (const l of c.leagues || world.leagues) for (const id of l.clubs) m.set(id, l.id);
  return m;
}

/** The user's open talks with `id` in the current period (stale ones are dropped). */
function negOf(c, world, id, create = false) {
  const m = marketState(c), per = periodOf(c), p = world.playerById.get(id);
  let n = m.neg[id];
  // stale: another period, or the player moved since (a free agent signed by a CPU club, …)
  if (n && (n.per !== per || (p && (p.club ?? null) !== n.club))) { delete m.neg[id]; n = null; }
  if (!n && create) n = m.neg[id] = { per, free: isFree(p), club: p?.club ?? null, phase: 'fee', talks: 0, tt: 0, lt: 0, w: c.week | 0 };
  return n;
}
const left = (n, k) => Math.max(0, MAX_TALKS - ((n && n[k]) | 0));

/** U20 M4-R: the compensation the user owes a retained free agent's last club (0 = a plain free agent). */
const retFeeOf = (c, world, p) => retentionFee(c, world, p, userClub(c));

/** Why the user cannot buy / sign `p` now (null = nothing in the way; the seller may still refuse). */
function blockOf(c, world, p, { win = windowAt(c), fee = 0, reg = null } = {}) {
  if (!p || p.retired) return 'gone';
  if (mine(c, p)) return 'own';
  if ((!isFree(p) || retFeeOf(c, world, p) > 0) && !win.open) return 'window';   // a retained free agent is a fee move
  if (fee > (c.fin?.budget?.transfer ?? Infinity)) return 'budget';
  const r = reg || canRegister(c, world, userClub(c), p);
  if (!r.ok) return r.reason;
  return null;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------
const SORTS = {
  ovr: (a, b) => b.ovr - a.ovr,
  pot: (a, b) => b.pot - a.pot || b.ovr - a.ovr,
  value: (a, b) => b.value - a.value,
  age: (a, b) => a.age - b.age || b.ovr - a.ovr,
  asking: (a, b) => a.asking - b.asking || b.ovr - a.ovr,
  wage: (a, b) => b.wage - a.wage,
};

/**
 * Search the world's players (the user's club and retired players excluded; free agents in).
 * filters = { pos?: 'GK'|'DF'|'MF'|'FW', ageMin?, ageMax?, ovrMin?, ovrMax?, potMin?, priceMax? (asking),
 *   league?: leagueId | 'free' (free agents only), country? (the club's country), nat?, listedOnly?,
 *   foreignOk? (false: hide players foreign to the user's club), forSaleOnly?, name? (substring),
 *   sort?: 'ovr'|'pot'|'value'|'age'|'asking'|'wage', desc? (reverses), page? (0-based), per? }
 * → { rows, total, page, pages, per }, rows = { id, name, pos, age, ovr, pot, value, wage, club,
 *   league, nat, foreign, free, listed, loan, asking, forSale, loanable, block, fcls, reg? }. U21: `foreign` follows the
 *   season's rules (EU nationals not foreign from Bosman), `fcls` = 'foreign' | 'assim' (UEFA 3+2) | null, `reg` = the
 *   canRegister refusal when `block` is 'foreign' (rule / cls / n / max; transfer.js foreignText). `asking` /
 *   `forSale` / `loanable` / `block` (blockOf + 'nfs' when the club will not sell) are computed for
 *   the returned page only, unless a price filter / sort / forSaleOnly needs them for every match.
 */
export function searchPlayers(c, world, filters = {}) {
  const f = filters || {}, me = userClub(c), year = c.year ?? world.year;
  const lg = leagueMap(c, world), m = marketState(c);
  const myCountry = world.clubById.get(me)?.country, dataYear = world.data?.leagues?.year ?? 1990;
  const pos = f.pos || null, lid = f.league || null, free = lid === 'free', away = lid === ABROAD;   // U91
  const num = (v, d) => (v == null || v === '' || Number.isNaN(+v) ? d : +v);
  const ageMin = num(f.ageMin, -Infinity), ageMax = num(f.ageMax, Infinity);
  const ovrMin = num(f.ovrMin, -Infinity), ovrMax = num(f.ovrMax, Infinity), potMin = num(f.potMin, -Infinity);
  const priceMax = num(f.priceMax, Infinity);
  const needStance = priceMax < Infinity || f.sort === 'asking' || !!f.forSaleOnly;
  const q = f.name ? String(f.name).toUpperCase() : null;
  const all = [];
  for (const p of world.playerById.values()) {
    if (p.retired || p.res || p.club === me || p.loan?.from === me) continue;
    const pf = isFree(p);
    if (free || away ? !pf || isAbroad(p) !== away : lid && lg.get(p.club) !== lid) continue;
    if (pos && p.pos !== pos) continue;
    if (f.country && (pf || world.clubById.get(p.club)?.country !== f.country)) continue;
    if (f.nat && p.nat !== f.nat) continue;
    const listed = !pf && m.listed[p.id] ? m.listed[p.id] : 0;
    if (f.listedOnly && !listed) continue;
    const fo = isForeign(p, myCountry, year);   // U21: EU nationals are not foreign from the Bosman ruling
    if (f.foreignOk === false && fo) continue;
    const seen = c.scout ? seenOf(c, world, p) : null;   // U62: what the scouts know (filters and sorts use it, never the truth)
    const ovr = seen ? seen.ovr : Math.round(p.ovr * 10) / 10;
    if (ovr < ovrMin || ovr > ovrMax) continue;
    const pot = seen ? seen.pot ?? 0 : potOf(p);
    if (pot < potMin) continue;
    const age = ageOn(p.birth, year) ?? 25;
    if (age < ageMin || age > ageMax) continue;
    if (q && !nameOf(p).includes(q)) continue;
    const rf = pf ? retFeeOf(c, world, p) : 0;
    all.push({ p, id: p.id, pos: p.pos, age, ovr, pot, value: p.value || 0, wage: p.contract?.wage || 0, club: p.club || null,
      league: pf ? 'free' : lg.get(p.club) || null, nat: p.nat, foreign: fo, free: pf, listed, loan: !!p.loan,
      fcls: fo ? foreignClass(p, myCountry, year, dataYear, world) : null,   // U21: 'foreign' | 'assim' (UEFA 3+2: ≥ 5 seasons here)
      retained: rf > 0, ...(seen ? { seen } : {}), ...(rf > 0 ? { owner: p.lc } : {}) });
  }
  const win = windowAt(c);
  const regCtx = registerContext(c, world, me);   // U21: the season's foreign rules (limit / UEFA 3+2 / Bosman), the squad cap
  const fill = (r) => {
    if (r.asking != null) return r;
    const st = sellerStance(c, world, r.id);
    r.asking = st.asking; r.forSale = st.forSale; r.loanable = !!st.loanable;
    const rg = registerWith(regCtx, r.p);
    if (!rg.ok && rg.reason === 'foreign') r.reg = rg;   // which limit (transfer.js foreignText)
    r.block = blockOf(c, world, r.p, { win, fee: r.asking, reg: rg }) || (st.forSale ? null : 'nfs');
    return r;
  };
  let rows = all;
  if (needStance) {
    // the cheapest an asking price can be (surplus, last year, listed): skip the stance above priceMax
    const kMin = Math.min(...Object.values(MKT.role)) * Math.min(...MKT.contract) * MKT.listed;
    if (priceMax < Infinity) rows = rows.filter((r) => r.free || r.value * kMin - MKT.priceRound / 2 <= priceMax);   // retained: asking = the fee, filtered below
    rows.forEach(fill);
    rows = rows.filter((r) => r.asking <= priceMax && (!f.forSaleOnly || r.forSale));
  }
  const cmp = SORTS[f.sort] || SORTS.ovr;
  rows.sort((a, b) => { const d = cmp(a, b); return (f.desc ? -d : d) || (a.id < b.id ? -1 : 1); });
  const per = clamp(num(f.per, UMKT.per) | 0, 1, 500), total = rows.length, pages = Math.max(1, Math.ceil(total / per));
  const page = clamp(num(f.page, 0) | 0, 0, pages - 1);
  const out = rows.slice(page * per, page * per + per).map((r) => {
    fill(r);
    const { p, ...row } = r;
    row.name = nameOf(p);
    return row;
  });
  return { rows: out, total, page, pages, per };
}

// ---------------------------------------------------------------------------
// Phase 1: the fee with the selling club
// ---------------------------------------------------------------------------
/**
 * Bid `fee` for `id` (another club's player). Needs an open window, the board's transfer budget
 * (fee ≤ c.fin.budget.transfer), room in the squad / the foreign limit. The club: ≥ asking (or ≥
 * its own last counter) → agreed (neg phase 'terms', the fee kept for this window); ≥ min →
 * counter (midpoint, 5K); below → 'low'; not for sale → 'nfs' (why = sellerStance reason).
 * MAX_TALKS bids per player per window; a refused precondition does not use a bid.
 * → { ok, reason?: 'gone'|'own'|'free'|'window'|'budget'|'foreign'|'full'|'agreed'|'talks'|'nfs'|'low'|'counter'|'fee',
 *     why?, fee?, counter?, talksLeft }
 */
export function bidFee(c, world, id, fee, how = null) {   // U79: `how` = { pay, extra } (deals.js); the seller weighs its worth in cash
  const p = world.playerById.get(id);
  fee = Math.round(+fee || 0);
  if (!p || p.retired) return { ok: false, reason: 'gone', talksLeft: 0 };
  if (mine(c, p)) return { ok: false, reason: 'own', talksLeft: 0 };
  if (isFree(p)) return { ok: false, reason: 'free', talksLeft: MAX_TALKS };   // no fee: go straight to terms
  let n = negOf(c, world, id);
  if (n?.phase === 'terms') return { ok: true, reason: 'agreed', fee: n.fee, talksLeft: left(n, 'talks') };
  if (fee <= 0) return { ok: false, reason: 'fee', talksLeft: left(n, 'talks') };
  const b = blockOf(c, world, p, { fee: nowOf(fee, how) }), val = p.value || 0, worth = worthOf(fee, how, val);
  if (b) return { ok: false, reason: b, talksLeft: left(n, 'talks') };
  if (left(n, 'talks') <= 0) return { ok: false, reason: 'talks', talksLeft: 0 };
  const st = sellerStance(c, world, id, { bid: worth });
  if (!st.forSale) return { ok: false, reason: 'nfs', why: st.reason, talksLeft: left(n, 'talks') };
  n = negOf(c, world, id, true);
  n.talks++; n.w = c.week | 0;
  const talksLeft = left(n, 'talks');
  if (worth >= st.asking || (n.counter && worth >= n.counter)) {
    n.phase = 'terms'; n.fee = fee; delete n.counter;
    if (how && (how.pay || how.extra)) n.how = { pay: how.pay | 0, extra: how.extra | 0 };
    return { ok: true, fee, talksLeft };
  }
  if (worth >= st.min) {
    n.counter = Math.max(worth, round((worth + st.asking) / 2, MKT.priceRound));   // in cash; the answer is in the user's own terms
    return { ok: false, reason: 'counter', counter: feeFor(n.counter, how, val), talksLeft };
  }
  return { ok: false, reason: 'low', talksLeft };
}

// ---------------------------------------------------------------------------
// Phase 2: personal terms with the player
// ---------------------------------------------------------------------------
/**
 * Offer `{ wage (monthly), years (1..5, 1 = this season only), bonus (signing-on fee) }` to `id`:
 * after an agreed fee (this window), or to a free agent at any time. Refused before using an offer
 * when the fee + sign-on fee pass the transfer budget ('budget'), the monthly wage bill would pass
 * the board's wage budget ('wages'), the squad is full / at the foreign limit. The player answers
 * with transfer.js termsAnswer (ok / 'counter' / 'low', counter = { wage, years, bonus }); a wage
 * below UMKT.wageFloor × his need is 'low' whatever the sign-on fee. MAX_TALKS offers per window.
 * On ok: executeTransfer, money booked ({ k: 'transfer', amt: −fee }, { k: 'signon', amt: −bonus }),
 * c.fin.budget.transfer −= fee + bonus, the seller credited (creditSale). The caller rebuilds the world.
 * → { ok, reason?, counter?, talksLeft, tx?, fee?, wage?, years?, bonus?, until? }
 */
export function offerTerms(c, world, id, { wage, years, bonus = 0 } = {}) {
  const p = world.playerById.get(id), me = userClub(c);
  if (!p || p.retired) return { ok: false, reason: 'gone', talksLeft: 0 };
  if (mine(c, p)) return { ok: false, reason: 'own', talksLeft: 0 };
  const free = isFree(p);
  let n = negOf(c, world, id);
  if (!free && n?.phase !== 'terms') return { ok: false, reason: 'fee', talksLeft: left(n, 'tt') };
  years = years | 0; wage = Math.round(+wage || 0); bonus = Math.max(0, Math.round(+bonus || 0));
  if (years < 1 || years > 5) return { ok: false, reason: 'years', talksLeft: left(n, 'tt') };
  if (wage <= 0) return { ok: false, reason: 'wage', talksLeft: left(n, 'tt') };
  const how = free ? null : n.how || null;   // U79
  const fee = free ? retFeeOf(c, world, p) : n.fee, now = nowOf(fee, how), val = p.value || 0;   // U20 M4-R: a retained free agent's compensation, fixed
  const b = blockOf(c, world, p, { fee: now + bonus });
  if (b) return { ok: false, reason: b, talksLeft: left(n, 'tt') };
  if (!free) {
    const st = sellerStance(c, world, id, { bid: worthOf(fee, how, val) });
    if (!st.forSale) { delete marketState(c).neg[id]; return { ok: false, reason: 'nfs', why: st.reason, talksLeft: 0 }; }
  }
  if (c.fin?.budget && wageBill(c, world) + wage > c.fin.budget.wage) return { ok: false, reason: 'wages', talksLeft: left(n, 'tt') };
  if (left(n, 'tt') <= 0) return { ok: false, reason: 'talks', talksLeft: 0 };
  n = negOf(c, world, id, true);
  n.tt++; n.w = c.week | 0;
  const talksLeft = left(n, 'tt');
  const a = termsAnswer(c, world, id, me, { wage, years, bonus });
  if (!a.ok || wage < UMKT.wageFloor * a.need) {
    const reason = a.ok ? 'low' : a.reason;
    return { ok: false, reason, counter: a.counter || { wage: a.need, years, bonus: a.ask }, talksLeft };
  }
  // the deal
  const from = free ? (fee ? p.lc : null) : p.club ?? null;
  const tx = executeTransfer(c, world, { id, to: me, fee, wage, years, kind: free ? (fee ? 'trib' : 'free') : 'buy' });
  const m = marketState(c);
  delete m.neg[id];
  delete m.listed[id];
  if (c.fin) {
    book(c, [{ k: 'transfer', amt: -now }, { k: 'signon', amt: -bonus }]);
    if (c.fin.budget) c.fin.budget.transfer = Math.max(0, c.fin.budget.transfer - now - bonus);
  }
  if (from && fee) creditSale(c, world, from, now);
  dealBought(c, { id, from, fee, how, value: val });   // U79: the later payments, the promises
  return { ok: true, tx, fee, wage, years, bonus, until: c.people.p[id].k.until, talksLeft };
}

// ---------------------------------------------------------------------------
// Loans in
// ---------------------------------------------------------------------------
/**
 * Borrow `id` for the rest of the season (back to his club at the season end): an open window,
 * the club lets him go on loan (sellerStance `loanable`), room in the squad / foreign limit, his
 * wage within the board's wage budget (the borrower pays the whole wage), the fee within the
 * transfer budget. The club asks loanFeeOf(p) (5 % of the value): fee ≥ asked → ok, else 'low'
 * (asked returned). MAX_TALKS bids per window. On ok: executeLoan, { k: 'loanfee', amt: −fee }
 * booked, the transfer budget −= fee, the lender credited. The caller rebuilds the world.
 */
export function bidLoan(c, world, id, { fee = null } = {}) {
  const p = world.playerById.get(id);
  if (!p || p.retired) return { ok: false, reason: 'gone', talksLeft: 0 };
  if (mine(c, p)) return { ok: false, reason: 'own', talksLeft: 0 };
  if (isFree(p)) return { ok: false, reason: 'free', talksLeft: MAX_TALKS };
  let n = negOf(c, world, id);
  const asked = loanFeeOf(p);
  fee = fee == null ? asked : Math.max(0, Math.round(+fee || 0));
  const b = blockOf(c, world, p, { fee });
  if (b) return { ok: false, reason: b, asked, talksLeft: left(n, 'lt') };
  const st = sellerStance(c, world, id);
  if (!st.forSale && st.reason !== 'key') return { ok: false, reason: 'nfs', why: st.reason, asked, talksLeft: left(n, 'lt') };
  if (!st.loanable) return { ok: false, reason: 'noloan', why: st.role, asked, talksLeft: left(n, 'lt') };
  if (c.fin?.budget && wageBill(c, world) + (p.contract?.wage || 0) > c.fin.budget.wage) return { ok: false, reason: 'wages', asked, talksLeft: left(n, 'lt') };
  if (left(n, 'lt') <= 0) return { ok: false, reason: 'talks', asked, talksLeft: 0 };
  n = negOf(c, world, id, true);
  n.lt++; n.w = c.week | 0;
  const talksLeft = left(n, 'lt');
  if (fee < asked) return { ok: false, reason: 'low', asked, talksLeft };
  const from = p.club;
  const tx = executeLoan(c, world, { id, to: userClub(c), fee });
  const m = marketState(c);
  delete m.neg[id];
  delete m.listed[id];
  if (c.fin && fee) {
    book(c, [{ k: 'loanfee', amt: -fee }]);
    if (c.fin.budget) c.fin.budget.transfer = Math.max(0, c.fin.budget.transfer - fee);
  }
  if (fee) creditSale(c, world, from, fee);
  return { ok: true, tx, fee, asked, talksLeft };
}

// ---------------------------------------------------------------------------
// The user's own players: transfer list, loan list
// ---------------------------------------------------------------------------
function ownCheck(c, world, id) {
  const p = world.playerById.get(id);
  if (!p || p.retired || p.free || p.club !== userClub(c)) return 'not-yours';
  if (p.loan) return 'loan';   // borrowed: not the user's to sell
  return null;
}
/**
 * Put the user's player on the transfer list (on = true / 1) or take him off (false / 0): CPU
 * clubs see him at MKT.listed × the asking price and bid more often (cpu-market.js).
 * → { ok, reason?, listed: 0|1|2 }
 */
export function listPlayer(c, world, id, on = true) {
  const bad = ownCheck(c, world, id), m = marketState(c);
  if (bad) return { ok: false, reason: bad, listed: m.listed[id] | 0 };
  if (on) m.listed[id] = 1; else delete m.listed[id];
  return { ok: true, listed: m.listed[id] | 0 };
}
/** The user's player available for loan (c.mkt.listed[id] = 2) or not. → { ok, reason?, listed } */
export function loanOut(c, world, id, on = true) {
  const bad = ownCheck(c, world, id), m = marketState(c);
  if (bad) return { ok: false, reason: bad, listed: m.listed[id] | 0 };
  if (on) m.listed[id] = 2; else delete m.listed[id];
  return { ok: true, listed: m.listed[id] | 0 };
}

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------
/**
 * Everything the PLAYER CARD needs about a player and the user's talks with him:
 * { id, own, free, window, phase: 'fee'|'terms'|'own'|'gone', fee (agreed), counter (the club's last
 *   counter), feeLeft, termsLeft, loanLeft, stance: sellerStance, loanFee, budget: { transfer, wage,
 *   bill }, terms: { wage, years, bonus } (what the player would take: termsNeed / signOnAsk at his
 *   preferred length), block: { buy, loan, terms } (the reason each action is refused now, or null) }
 */
export function talkState(c, world, id) {
  const p = world.playerById.get(id), me = userClub(c), win = windowAt(c);
  if (!p || p.retired) return { id, phase: 'gone', window: win };
  const budget = { transfer: c.fin?.budget?.transfer ?? 0, wage: c.fin?.budget?.wage ?? 0, bill: wageBill(c, world) };
  if (mine(c, p)) return { id, own: true, phase: 'own', window: win, listed: marketState(c).listed[id] | 0, budget, loan: p.loan || null };
  const free = isFree(p), n = negOf(c, world, id);
  const stance = sellerStance(c, world, id, n?.phase === 'terms' ? { bid: worthOf(n.fee, n.how, p.value || 0) } : {});
  const age = ageOn(p.birth, c.year) ?? 25, years = clamp(preferredYears(p, age), 1, 5);
  const terms = { wage: termsNeed(c, world, id, me, years), years, bonus: signOnAsk(c, world, id, me, years) };
  const rf = free ? retFeeOf(c, world, p) : 0;
  const fee = free ? rf : n?.phase === 'terms' ? n.fee : null;
  const reg = canRegister(c, world, me, p);
  const block = {
    buy: free ? 'free' : n?.phase === 'terms' ? 'agreed' : blockOf(c, world, p, { win, fee: n?.counter ?? stance.min, reg }) || (stance.forSale ? null : 'nfs') || (left(n, 'talks') ? null : 'talks'),
    loan: free ? 'free' : blockOf(c, world, p, { win, fee: loanFeeOf(p), reg }) || (stance.loanable ? null : 'noloan') || (budget.bill + (p.contract?.wage || 0) > budget.wage ? 'wages' : null) || (left(n, 'lt') ? null : 'talks'),
    terms: fee == null ? 'fee' : blockOf(c, world, p, { win, fee: nowOf(fee, n?.how), reg }) || (left(n, 'tt') ? null : 'talks'),
  };
  return {
    id, own: false, free, retained: rf > 0, owner: rf > 0 ? p.lc : null, window: win, phase: free || n?.phase === 'terms' ? 'terms' : 'fee',
    fee, how: n?.how ?? null, counter: n?.counter ?? null, feeLeft: left(n, 'talks'), termsLeft: left(n, 'tt'), loanLeft: left(n, 'lt'),
    stance, loanFee: loanFeeOf(p), budget, terms, block,
    reg: reg.ok ? null : reg,   // U21: the refused registration (transfer.js canRegister / foreignText: which limit)
  };
}

/**
 * Drop the talks that no longer hold (call on every week change): talks of a past period, and
 * every talk but a free agent's once the window is closed. → { dropped: [ids] }
 */
export function marketHousekeeping(c) {
  const m = marketState(c), per = periodOf(c), open = windowAt(c).open, dropped = [];
  for (const [id, n] of Object.entries(m.neg)) {
    if (n.per !== per || (!open && !n.free)) { delete m.neg[id]; dropped.push(id); }
  }
  return { dropped };
}
