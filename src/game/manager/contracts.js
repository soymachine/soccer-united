// manager/contracts.js — U19 M3 stream P: wages, renewals, releases, contract expiry
// (docs/design/MANAGER-M3.md §4). Pure and deterministic: no DOM, no Math.random, no clock.
//
// Money: one neutral unit. `contract.wage` is MONTHLY (data: 2.4K–34K, median 8K).
// A contract `until` Y ends on 30 June of Y. The career's season `c.year` = Y runs Jul Y → Jun Y+1,
// so a contract is "expiring" this season when until <= c.year + 1.
//
//   wageDemand(p, { age, clubRep, year })  → monthly wage the player asks for (rounded to 10)
//   contractStatus(c, world, id)           → { until, wage, demand, expiring, value, talks, talksLeft, free, retired, club }
//   offerRenewal(c, world, id, { wage, years }) → { ok, reason?, until?, wage?, counter?:{ wage, years }, talksLeft }
//                                            (mutates c.people: k + talks)
//   releasePlayer(c, world, id)            → { ok, cost, months, reason? } (mutates c.people: the player becomes a free agent)
//   releaseCost(c, p)                      → { cost, months }
//   expireContracts(people, world, { year, userClub, seed, xiMean }) → { left:[ids], renewed:[ids], userLeft:[ids], userRenewed:[ids] }
//                                            (season end; mutates `people`, the NEW overlay)
//   levelOf(p) / tenthsOf(p) / MAX_TALKS / MIN_SQUAD / MIN_GK

import { rand, seedFrom } from '../../engine/math/prng.js';
import { ageOn, playerOvr } from './squad.js';
import { ATTRS, attrMean } from './names.js';
import { bosmanYear } from './events.js';
import { askFactor } from './character.js';   // U79

export const MAX_TALKS = 3;
export const MIN_SQUAD = 16;
export const MIN_GK = 2;
/**
 * U20 M4-R: the first season of the Bosman ruling (1995–96); before it, clubs keep out-of-contract players'
 * registration (transfer.js MKT.bosmanYear). U21: from the events table (events.js bosmanYear).
 */
export const BOSMAN_YEAR = bosmanYear();
/** Release settlement: the rest of the contract × this share. */
export const RELEASE_SHARE = 0.5;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r01 = (key) => rand({ rngState: seedFrom(key) });

/** Attributes in tenths (10..100) of a world / data player record. */
export function tenthsOf(p) {
  if (Array.isArray(p.a10)) return p.a10;
  if (Array.isArray(p.attrs)) return p.attrs.map((v) => Math.round(v * 10));
  return ATTRS.map((k) => Math.round((typeof p[k] === 'number' ? p[k] : 5) * 10));
}
/** Named float attributes (tenths / 10). */
export function namedOf(p) {
  const t = tenthsOf(p), o = { pos: p.pos };
  ATTRS.forEach((k, i) => { o[k] = t[i] / 10; });
  return o;
}
/** build.mjs level: mean of the attributes that matter for the position (float, from tenths). */
export function levelOf(p) { return attrMean(namedOf(p), p.pos); }
/** Position-weighted overall from tenths (float). */
export function ovrOf(p) { return playerOvr(namedOf(p)); }

/**
 * Monthly wage the player asks for. Data scale (build.mjs contractOf: ≈ 400·level² + 500):
 * × age (young 0.8 … peak 1.05 at 26–29 … 0.85 at 33+) × club reputation (0.95 at rep 2 … 1.15 at rep 10)
 * × star premium (+8 % per level point above 7). Rounded to 10, at least 1,000.
 */
export function wageDemand(p, { age = null, clubRep = 5, year = 1990 } = {}) {
  const lvl = levelOf(p);
  const ag = age ?? ageOn(p.birth, year) ?? 25;
  const ageF = ag <= 19 ? 0.8 : ag <= 22 ? 0.9 : ag <= 25 ? 1.0 : ag <= 29 ? 1.05 : ag <= 32 ? 0.95 : 0.85;
  const repF = 0.9 + 0.025 * clamp(clubRep ?? 5, 1, 10);
  const star = lvl > 7 ? 1 + 0.08 * (lvl - 7) : 1;
  return Math.max(1000, Math.round(((400 * lvl * lvl + 500) * ageF * repF * star) / 10) * 10);
}

/** The player's preferred length (years): older players want long deals, young stars short ones. */
export function preferredYears(p, age) {
  if (age >= 31) return 4;
  if (age >= 28) return 3;
  if (age <= 23 && (p.potential ?? 0) >= 7) return 2;
  return 3;
}
/** Demand multiplier for a deal of `years`: +6 % per year away from the preferred length. */
export function yearsFactor(p, age, years) { return 1 + 0.06 * Math.abs(years - preferredYears(p, age)); }

function clubRepOf(world, id) { return world.clubById.get(id)?.reputation ?? 5; }

/** U64: an unhappy player of the user's asks for more (up to +15 %), a happy one for a little less (−6 %). 1 = no morale. */
export function moodFactor(c, p) {
  if (p.club !== c.user?.club || !c.club) return 1;   // U79: × his character
  const m = c.club.mor?.[p.id];
  return askFactor(p) * (m == null ? 1 : m < 60 ? 1 + 0.15 * (60 - m) / 60 : 1 - 0.06 * (m - 60) / 40);
}
export function contractStatus(c, world, id) {
  const p = world.playerById.get(id);
  if (!p) return null;
  const year = c.year ?? world.year;
  const club = p.club ?? null;
  const talks = c.people?.talks?.[id] | 0;
  const until = p.contract?.until ?? null, wage = p.contract?.wage ?? 0;
  return {
    club, until, wage,
    demand: Math.round(wageDemand(p, { year, clubRep: clubRepOf(world, p.loan?.from ?? club ?? p.lc) }) * moodFactor(c, p)),   // U20 M4: on loan → the parent club
    expiring: until != null && until <= year + 1,
    value: p.value ?? 0, talks, talksLeft: Math.max(0, MAX_TALKS - talks),
    free: !!p.free, retired: !!p.retired,
  };
}

function entry(people, id) { return people.p[id] || (people.p[id] = {}); }

/**
 * The user's renewal offer. New contract until 30 June of c.year + 1 + years (years 1..5, so a
 * 1-year deal covers next season). Accepted when wage ≥ demand·yearsFactor; otherwise refused
 * with a counter-offer ('counter' between 85 % and 100 %, 'low' below 85 %). At most MAX_TALKS
 * offers per player per season ('talks': "won't talk until the summer").
 */
export function offerRenewal(c, world, id, { wage, years } = {}) {
  const p = world.playerById.get(id);
  // U20 M4: a player the user loaned out can be renewed; one borrowed from another club cannot (his contract is theirs)
  const out = !!p?.loan && p.loan.from === c.user.club;
  if (!p || (p.club !== c.user.club && !out) || p.free || p.retired) return { ok: false, reason: 'not-yours' };
  if (p.loan && !out) return { ok: false, reason: 'loan' };
  years |= 0;
  if (years < 1 || years > 5) return { ok: false, reason: 'years' };
  c.people = c.people || { p: {}, add: [] };
  const talks = c.people.talks?.[id] | 0;
  if (talks >= MAX_TALKS) return { ok: false, reason: 'talks', talksLeft: 0 };
  const until = c.year + 1 + years;
  if (p.contract && until < p.contract.until) return { ok: false, reason: 'shorter', talksLeft: MAX_TALKS - talks };
  c.people.talks = c.people.talks || {};
  c.people.talks[id] = talks + 1;
  const talksLeft = MAX_TALKS - talks - 1;
  const age = ageOn(p.birth, c.year) ?? 25;
  const need = wageDemand(p, { age, year: c.year, clubRep: clubRepOf(world, c.user.club) }) * moodFactor(c, p) * yearsFactor(p, age, years);
  const w = Math.round(+wage || 0);
  if (w >= need) {
    entry(c.people, id).k = { until, wage: w };
    return { ok: true, until, wage: w, talksLeft };
  }
  const counter = { wage: Math.ceil(need / 10) * 10, years: preferredYears(p, age) };
  return { ok: false, reason: w >= 0.85 * need ? 'counter' : 'low', counter, talksLeft };
}

/** Months still to pay (to 30 June of `until`) at the career's current week; the season runs Jul..Jun. */
export function monthsLeft(c, until) {
  const G = c.G || 46;
  const now = c.finished ? 1 : clamp(Math.round(11 - (10 * (c.week | 0)) / G), 1, 11);
  return Math.max(0, now + 12 * (until - (c.year + 1)));
}
export function releaseCost(c, p) {
  if (!p?.contract) return { cost: 0, months: 0 };
  const months = monthsLeft(c, p.contract.until);
  return { cost: Math.round((months * p.contract.wage * RELEASE_SHARE) / 10) * 10, months };
}

/**
 * Release a player of the user's club: pays RELEASE_SHARE of the rest of his contract (`cost`;
 * the integration books it in the finance ledger). Refused below MIN_SQUAD players or MIN_GK
 * keepers. The player becomes a free agent (overlay club null, fa = c.year, lc = old club).
 * The caller must rebuild the world (careerWorld) and remap the shirt-number records.
 */
export function releasePlayer(c, world, id) {
  const p = world.playerById.get(id);
  if (!p || p.club !== c.user.club || p.free || p.retired || p.res) return { ok: false, cost: 0, reason: 'not-yours' };
  if (p.loan) return { ok: false, cost: 0, reason: 'loan' };   // U20 M4: a borrowed player is not the user's to release
  const squad = world.squadOf(c.user.club);
  if (squad.length - 1 < MIN_SQUAD) return { ok: false, cost: 0, reason: 'squad' };
  if (p.pos === 'GK' && squad.filter((q) => q.pos === 'GK').length - 1 < MIN_GK) return { ok: false, cost: 0, reason: 'gk' };
  const { cost, months } = releaseCost(c, p);
  c.people = c.people || { p: {}, add: [] };
  const e = entry(c.people, id);
  e.club = null; e.fa = c.year; e.lc = p.club;
  delete e.k; delete e.rt;   // U20 M4-R: a released player is free for anyone (the club gave up his registration)
  return { ok: true, cost, months };
}

/**
 * CPU renewal probability: by age and the player's level against his club's XI mean
 * (young / good kept, old / poor let go). ≈ 80 % of expiring CPU contracts are renewed.
 */
export function renewChance(age, ovr, xiMean) {
  let pr = age <= 23 ? 0.93 : age <= 29 ? 0.9 : age === 30 ? 0.8 : age === 31 ? 0.68 : age === 32 ? 0.5 : age === 33 ? 0.35 : 0.2;
  const gap = ovr - xiMean;
  if (gap >= -0.5) pr += 0.05;
  else if (gap < -1.5) pr -= 0.2;
  return clamp(pr, 0.02, 0.98);
}

/**
 * Season end (year y → y+1): every contract with until <= y + 1 ends. The user's club: players
 * the user did not renew leave (free agents, fa = y + 1). CPU clubs renew by renewChance, new
 * until y+2..y+5, wage = demand. Mutates `people` (the new overlay).
 * U20 M4-R: before the Bosman ruling (y + 1 < BOSMAN_YEAR) the leavers are RETAINED (`rt: 1`): their
 * last club keeps the registration for season y + 1 and is owed a fee (transfer.js retentionFee).
 * `xiMean` = { [clubId]: mean ovr of the club's best XI }.
 */
export function expireContracts(people, world, { year, userClub, seed = 1, xiMean = {}, bosmanYear = BOSMAN_YEAR, keep = null }) {
  const out = { left: [], renewed: [], userLeft: [], userRenewed: [] };
  const retain = year + 1 < bosmanYear;
  for (const p of world.playerById.values()) {
    if (p.free || p.retired || p.res || !p.club || !p.contract || p.id === keep) continue;   // U61: reserves: people.js
    const e0 = people.p[p.id];
    if (e0 && (e0.ret || e0.club === null)) continue;
    const until = p.contract.until;
    if (until > year + 1) continue;
    const age = ageOn(p.birth, year + 1) ?? 25;
    let renew = false;
    if (p.club !== userClub) renew = r01(`${seed}:${year}:renew:${p.id}`) < renewChance(age, ovrOf(p), xiMean[p.club] ?? 5);
    const e = entry(people, p.id);
    if (renew) {
      const n = 1 + Math.floor(r01(`${seed}:${year}:renewy:${p.id}`) * 4);
      e.k = { until: year + 1 + n, wage: wageDemand(p, { age, year: year + 1, clubRep: world.clubById.get(p.club)?.reputation }) };
      out.renewed.push(p.id);
    } else {
      e.club = null; e.fa = year + 1; e.lc = p.club;
      delete e.k;
      if (retain) e.rt = 1; else delete e.rt;
      out.left.push(p.id);
      if (p.club === userClub) out.userLeft.push(p.id);
    }
  }
  // the user's renewals this season (an accepted offer used a talk and left a later `until`; report only)
  for (const p of world.squadOf(userClub)) if (people.talks?.[p.id] && people.p[p.id]?.k?.until > year + 1) out.userRenewed.push(p.id);
  return out;
}
