// manager/transfer.js — U20 M4 shared market rules (docs/design/MANAGER-M4.md §1): windows, the
// foreign-player limit, squad bounds, what a club asks for a player, what a player asks to move,
// and the overlay moves (transfer, loan, loan return). Used by market.js (the user's deals) and
// cpu-market.js (the CPU clubs). Pure and deterministic: no DOM, no Math.random, no clock.
//
//   MKT                                   constants (windows, prices, terms, kitties)
//   windowAt(c)                           → { open, kind, weeksLeft, next }
//   isForeign(p, country, year?) / foreignCount(world, clubId) / foreignLimitOf(c, world, clubId)
//   spellStart(p, dataYear?) / foreignClass(p, country, year) / foreignState(world, clubId, year?) / foreignLimits(c, world, clubId)
//   canRegister(c, world, clubId, p)      → { ok, reason?, rule?, cls?, n?, max? }   ('foreign' | 'full'); foreignText(r)
//   canLeave(world, clubId, p)            → { ok, reason? }   ('squad' | 'gk')
//   roleOf(world, clubId, id)             → 'key' | 'xi' | 'bench' | 'surplus'
//   sellerStance(c, world, id, { bid?, buyer? }) → { forSale, asking, min, loanable, role, reason? }
//   retentionFee(c, world, p, buyer?)     → pre-Bosman compensation owed to a free agent's last club (0 = none)
//   termsNeed(c, world, id, toClub, years) / signOnAsk(c, world, id, toClub, years) / termsValue(offer) / termsAnswer(...)
//   marketState(c) / kittyOf(c, world, clubId) / creditSale(c, clubId, fee)
//   executeTransfer(c, world, deal) / executeLoan(c, world, deal) / returnLoans(people, year)

import { rand, seedFrom } from '../../engine/math/prng.js';
import { ABROAD, isAbroad, abroadFee } from './prospects.js';   // U91
import { ageOn, bestXI } from './squad.js';
import { wageDemand, yearsFactor, MIN_SQUAD, MIN_GK, BOSMAN_YEAR } from './contracts.js';
import { rulesFor, isEU } from './events.js';

/** The registration cap: a first team has at most 26 players (U61, owner decision; 40 before). Reserves (`res`) do not count. */
export const MAX_SQUAD = 26;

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
  // U21 UEFA 3+2 (1991–92 to 1994–95): `assimYears` consecutive seasons in the country make a foreigner
  // "assimilated"; a club registers at most foreignLimit non-assimilated + assimExtra more foreigners
  assimYears: 5, assimExtra: 2,
  // U20 M4-R: before the Bosman ruling (season 1995–96) an out-of-contract player's last club keeps his
  // registration for one season: whoever signs him pays it a fixed compensation (a tribunal's fee)
  bosmanYear: BOSMAN_YEAR,   // 1995 (contracts.js ← U21 events.js bosmanYear)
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
/**
 * Foreign in a club of `country`: another nationality, except MKT.exempt (British / Irish in England).
 * U21: with `year` from the Bosman ruling (events.js), EU nationals are not foreign in an EU country.
 */
export function isForeign(p, country, year = null) {
  if (!p?.nat || !country || p.nat === country) return false;
  if ((MKT.exempt[country] || []).includes(p.nat)) return false;
  if (year != null && isEU(p.nat) && isEU(country) && rulesFor(year, country).bosman) return false;
  return true;
}
const countryOf = (world, clubId) => world.clubById.get(clubId)?.country;
const dataYearOf = (world) => world?.data?.leagues?.year ?? 1990;

/**
 * U21: the first season of the player's current spell in the country he plays in (assimilation, UEFA 3+2).
 * The overlay / world field `cy` when a move set it (executeTransfer / executeLoan: a move to another
 * country starts a new spell). Otherwise an estimate (the data has no join year): a youth record
 * (`y<year>-…`) joined in its intake year; a data player arrived k seasons before the data year,
 * k = floor(u² · (age − 18)), u a seeded draw on his id, age on 1 Sep of the data year (at most
 * age − 19 seasons: in 1991 nobody under 23, 15 % of the 23–25s, ≈ 40–50 % from 26; 28 % of the data
 * foreigners) — D-U21-E-MGR-1.
 */
const CY = new Map();
export function spellStart(p, dataYear = 1990) {
  if (p.cy != null) return p.cy;
  const key = `${dataYear}:${p.id}`;
  let v = CY.get(key);
  if (v !== undefined) return v;
  const m = /^y(\d{4})-/.exec(p.id || '');
  if (m) v = +m[1];
  else {
    const age = ageOn(p.birth, dataYear) ?? 25, u = rand({ rngState: seedFrom(`cy:${p.id}`) });
    v = dataYear - Math.floor(u * u * Math.max(0, age - 18));
  }
  if (CY.size < 20000) CY.set(key, v);
  return v;
}
/**
 * How `p` counts at a club of `country` in season `year`: null (not foreign), 'foreign' or 'assim' (UEFA 3+2,
 * ≥ 5 seasons in the country). With `world`, a player who plays (or, a free agent, last played) in another
 * country would start a new spell there: never assimilated.
 */
export function foreignClass(p, country, year, dataYear = 1990, world = null) {
  if (!isForeign(p, country, year)) return null;
  if (rulesFor(year, country).foreignRule !== '3+2') return 'foreign';
  if (world) {
    const cur = countryOf(world, p.club || p.lc);
    if (cur && cur !== country) return 'foreign';
  }
  return year - spellStart(p, dataYear) >= MKT.assimYears ? 'assim' : 'foreign';
}
/** A club's foreigners this season (world.year unless given): { rule, foreign (non-assimilated), assim }. */
export function foreignState(world, clubId, year = null) {
  const y = year ?? world.year, k = countryOf(world, clubId), dy = dataYearOf(world);
  const out = { rule: rulesFor(y, k).foreignRule, foreign: 0, assim: 0 };
  for (const p of world.squadOf(clubId)) {
    const cl = foreignClass(p, k, y, dy);
    if (cl) out[cl]++;
  }
  return out;
}
/** Foreign players counting against the club's limits this season (U21: assimilated included, EU nationals not from Bosman). */
export function foreignCount(world, clubId) { const s = foreignState(world, clubId); return s.foreign + s.assim; }
/** The club's league this season (career leagues: promotion / relegation applied). */
export function leagueOfClub(c, world, clubId) {
  const l = c.leagues?.find((x) => x.clubs.includes(clubId));
  return world.leagueById.get(l ? l.id : world.clubById.get(clubId)?.league) || null;
}
/**
 * U21: the limits this season: { rule, foreign: the cap on non-assimilated foreigners (leagues.json
 * foreignLimit, 3), total: the cap on all counted foreigners (+ MKT.assimExtra under UEFA 3+2) }.
 * 'limit' (1990–91): 3 foreigners; '3+2': 3 + 2 assimilated; 'bosman': 3 non-EU players.
 */
export function foreignLimits(c, world, clubId) {
  const lim = leagueOfClub(c, world, clubId)?.foreignLimit ?? 3;
  const rule = rulesFor(c?.year ?? world.year, countryOf(world, clubId)).foreignRule;
  return { rule, foreign: lim, total: rule === '3+2' ? lim + MKT.assimExtra : lim };
}
/** The cap on counted foreigners (foreignCount): leagues.json foreignLimit (+ 2 assimilated under UEFA 3+2). */
export function foreignLimitOf(c, world, clubId) { return foreignLimits(c, world, clubId).total; }

/**
 * The registration check of `p` against a prepared context (canRegister; market.js search reuses one
 * context for every row): ctx = { size, state: foreignState, lim: foreignLimits, country, year, dataYear, world }.
 */
export function registerWith(ctx, p) {
  if (ctx.size >= MAX_SQUAD) return { ok: false, reason: 'full', max: MAX_SQUAD };
  const cl = foreignClass(p, ctx.country, ctx.year, ctx.dataYear, ctx.world);
  if (!cl) return { ok: true };
  const { state: s, lim } = ctx, n = s.foreign + s.assim;
  if (cl === 'foreign' && s.foreign >= lim.foreign) return { ok: false, reason: 'foreign', rule: lim.rule, cls: 'foreign', n: s.foreign, max: lim.foreign };
  if (n >= lim.total) return { ok: false, reason: 'foreign', rule: lim.rule, cls: lim.rule === '3+2' ? 'total' : 'foreign', n, max: lim.total };
  return { ok: true, cls: cl };
}
export function registerContext(c, world, clubId) {
  const year = c?.year ?? world.year;
  return { size: world.squadOf(clubId).length, state: foreignState(world, clubId, year), lim: foreignLimits(c, world, clubId),
    country: countryOf(world, clubId), year, dataYear: dataYearOf(world), world };
}
/**
 * Can `clubId` register `p` now (squad cap, foreign rules of the season)? Grandfathered clubs keep, but cannot add.
 * → { ok, cls? } | { ok: false, reason: 'full', max } | { ok: false, reason: 'foreign', rule: 'limit'|'3+2'|'bosman',
 *   cls: 'foreign' (the non-assimilated / non-EU cap) | 'total' (3+2: all five places taken), n, max }
 */
export function canRegister(c, world, clubId, p) { return registerWith(registerContext(c, world, clubId), p); }
/** U21: the UI line of a refused registration (canRegister result), ≤ 36 chars. */
export function foreignText(r) {
  if (!r || r.ok) return '';
  if (r.reason === 'full') return `YOUR SQUAD IS FULL (${r.max ?? MAX_SQUAD} PLAYERS)`;
  if (r.reason !== 'foreign') return '';
  if (r.rule === 'bosman') return `NON-EU PLAYER LIMIT REACHED (${r.max})`;
  if (r.rule === '3+2') return r.cls === 'total' ? `3+2 RULE: ${r.max} FOREIGNERS ALREADY` : `3+2 RULE: ${r.max} NON-ASSIMILATED ALREADY`;
  return `FOREIGN PLAYER LIMIT REACHED (${r.max})`;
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
  if (!p || p.retired || p.club) return 0;
  const e = c.people?.p?.[p.id];
  if (isAbroad(p, e)) return abroadFee(p);   // U91: his club abroad, in any year
  if (!preBosman(c.year)) return 0;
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
  if (!p || p.retired || p.res) return { forSale: false, asking: 0, min: 0, loanable: false, role: null, reason: 'gone' };   // U61: reserves are not on the market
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
  if (clubId === ABROAD) return;   // U91: the money leaves the game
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
 * U21: a move from a club of country `from` (null = unknown) to `to` starts a new spell in `to` (overlay
 * `cy` = this season) for a player of another nationality; a player coming home drops it. → the new cy (undefined = none)
 */
function moveSpell(e, p, from, to, year) {
  if (!to || from === to) return e.cy;
  if (p.nat !== to) e.cy = year; else delete e.cy;
  return e.cy;
}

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
  if (p.res) e.res = 0;   // U61: a reserve who moves joins the first team
  e.club = to;
  e.k = { until: c.year + clamp(years | 0, 1, 5), wage: Math.round(wage) };
  delete e.fa;
  if (from) e.lc = from;
  moveSpell(e, p, countryOf(world, p.club ?? (c.people?.p?.[id]?.lc ?? p.lc ?? null)) ?? null, countryOf(world, to), c.year);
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
  // U21: a loan abroad starts a spell there; back home (people.js seasonEndPeople) the spell in the parent's country restarts
  const fk = countryOf(world, p.club), tk = countryOf(world, to);
  if (fk && tk && fk !== tk) moveSpell(e, p, fk, tk, c.year);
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
