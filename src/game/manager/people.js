// manager/people.js — U19 M3 stream P: the career's player overlay (docs/design/MANAGER-M3.md §2–3).
// The data files never change; a career keeps what changed since the data year in `c.people`:
//
//   c.people = {
//     y?:     int,   // the season year the overlay is for (absent = the data year)
//     p:      { [playerId]: { a?:[10 ints, tenths 10..100], pot?:int, club?:clubId|null, k?:{ until, wage },
//                             ret?:1, fa?:year, lc?:clubId, ln?:{ from, y }, rt?:1 } },   // lc = last club of a free agent / retired player
//                                                                        // rt = U20 M4-R pre-Bosman retention (lc is owed a fee in season fa)
//                                                                        // ln = U20 M4 loan: club = the borrower, from = the parent club
//                                                                        // res = U61 1 in the club's reserves, 0 in the first team (over the data / add record's `res`)
//                                                                        // cy = U21 first season of the spell in his club's country (UEFA 3+2
//                                                                        //      assimilation; transfer.js spellStart estimates it when absent)
//     add:    [ generated players: players.json record shape (attrs ints 1..10), id `y<year>-<clubId>-<n>`, src:'gen', youth:1 ],
//     talks?: { [playerId]: n },   // renewal offers this season (contracts.js), cleared at the season end
//   }
//
//   emptyPeople()                         → { p:{}, add:[] }
//   applyPeople(data, people, year?)      → { leagues, clubs, players } with the overlay applied
//   careerWorld(data, people, year?)      → indexWorld(applyPeople(...)); free agents / retired out of squads,
//                                           still in playerById (club null, free / retired flags, lc); world.data = data
//   refreshWorld(world, people, year?)    → U20: the same world object rebuilt in place (M4 deals, CPU market)
//   seasonEndPeople(c, world, { minutes }) → { people, report }   (new overlay for c.year + 1; c is not mutated)
//   valueOf(p, year)                      → transfer value (build.mjs formula + a potential term for young players)
//   remapByNumber(rec, oldTeam, newTeam)  → shirt-number-keyed record (c.cond) moved to the new numbers by player id
//
// Pure and deterministic (prng.js rand / seedFrom on string keys); no DOM, no Math.random, no clock.

import { tenth } from '../r100.js';   // U65: ratings shown 1-100
import { rand, seedFrom } from '../../engine/math/prng.js';
import { pow } from '../../engine/math/dmath.js';
import { indexWorld, ageOn, bestXI, playerOvr } from './squad.js';
import { ATTRS, TARGET, genPlayer, fillPlan } from './names.js';
import { expireContracts, wageDemand, levelOf, ovrOf, tenthsOf } from './contracts.js';
import { returnLoans, MAX_SQUAD } from './transfer.js';
import { rulesFor } from './events.js';
import { settle } from './training.js';   // U82
import { CV, declineBase, peakAge, growthOf, careerCurve, seed0 } from './curve.js';   // U65
import { TAL, ABROAD, isAbroad, forgotten, comeOfAge, giveTalent, softPot, drift, onesToWatch } from './prospects.js';   // U91

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r01 = (key) => rand({ rngState: seedFrom(key) });

export function emptyPeople() { return { p: {}, add: [] }; }

// ---------------------------------------------------------------------------
// Value
// ---------------------------------------------------------------------------
/**
 * Transfer value (rounded to 1K): build.mjs valueOf (level^3.2 · 900 · ageK, ageK 1.2 < 24, 1 < 29,
 * 0.7 < 32, else 0.4) × (1 + 0.12 · (potential − overall)) for players under 24.
 */
export function valueOf(p, year) {
  const lvl = levelOf(p);
  const age = ageOn(p.birth, year) ?? 25;
  const ageK = age < 24 ? 1.2 : age < 29 ? 1 : age < 32 ? 0.7 : 0.4;
  const potK = age < 24 ? 1 + 0.12 * Math.max(0, (p.potential ?? 0) - ovrOf(p)) : 1;
  return Math.round((pow(lvl, 3.2) * 900 * ageK * potK) / 1000) * 1000;
}

// ---------------------------------------------------------------------------
// Overlay → data
// ---------------------------------------------------------------------------
/**
 * The three data objects with the overlay applied. Players without an overlay entry are passed
 * through unchanged while the overlay is still in the data year (so an empty overlay gives the
 * data's world exactly). From the next season on, every player's value is recomputed.
 */
export function applyPeople(data, people, year = null) {
  const L = data.leagues, C = data.clubs, P = data.players;
  const dataYear = L.year ?? P.year ?? 1990;
  const y = year ?? people?.y ?? dataYear;
  const ov = people?.p || {};
  const later = y !== dataYear;
  const out = [];
  const one = (base) => {
    const o = ov[base.id];
    if (!o && !later) { out.push(base); return; }
    const rec = { ...base };
    if (o) {
      if (o.a) { rec.a10 = o.a.slice(); rec.attrs = o.a.map((t) => clamp(t, 10, 100) / 10);   // U65: one decimal
        }
      if (people.n0?.[base.id]) rec.n0 = people.n0[base.id];   // U82: before this season's training
      if (o.pot != null) rec.potential = o.pot;
      if (o.k) rec.contract = { until: o.k.until, wage: o.k.wage };
      if (o.ln && !o.ret && o.club) rec.loan = { from: o.ln.from, y: o.ln.y };   // U20 M4: on loan at rec.club
      if (o.res === 1) rec.res = 1; else if (o.res === 0) delete rec.res;   // U61
      if (o.cy != null) rec.cy = o.cy;   // U21: spell start in the country (transfer.js spellStart)
      if (o.ret) { rec.club = null; rec.retired = true; rec.lc = o.lc ?? base.club; delete rec.contract; }
      else if (o.club === null) {
        rec.club = null; rec.free = true; rec.fa = o.fa ?? y; rec.lc = o.lc ?? base.club; delete rec.contract;
        if (o.rt && rec.fa === y) rec.retained = true;   // U20 M4-R: pre-Bosman, his last club keeps the registration this season
      }
      else if (o.club) rec.club = o.club;
    }
    if (later || o?.a || o?.pot != null || rec.value == null) rec.value = valueOf(rec, y);
    out.push(rec);
  };
  for (const base of P.players || []) one(base);
  for (const base of people?.add || []) one(base);
  let leagues = later ? { ...L, year: y, season: `${y}-${String((y + 1) % 100).padStart(2, '0')}` } : L;
  // U21: the season's points for a win (events.js: 3 from 1994–95 in Italy / France, 1995–96 in Spain / Germany)
  if (later && Array.isArray(L.leagues)) {
    leagues.leagues = L.leagues.map((l) => {
      const wp = rulesFor(y, l.country, { winPoints: l.winPoints }).winPoints;
      return wp === l.winPoints ? l : { ...l, winPoints: wp };
    });
  }
  // U62: the clubs' living reputation (business.js nextReputation, tenths); rep0 = the data's value
  const rp = people?.rep;
  const clubs = rp && Object.keys(rp).length ? { ...C, clubs: C.clubs.map((x) => (rp[x.id] ? { ...x, reputation: rp[x.id] / 10, rep0: x.reputation } : x)) } : C;
  return { leagues, clubs, players: { ...P, players: out } };
}

/**
 * The career's world: indexWorld of the data with the overlay applied (`people` may be a career with .people).
 * U20 M4: the world keeps `world.data` (runtime only) so it can be rebuilt in place (refreshWorld).
 */
export function careerWorld(data, people, year = null) {
  const pp = people && people.p ? people : people?.people || null;
  const w = indexWorld(applyPeople(data, pp, year ?? (people && !people.p ? people.year : null)));
  w.data = data;
  return w;
}
/**
 * U20 M4: rebuild `world` IN PLACE from its data and the overlay (`people` or a career): same object,
 * new maps / squads / cache, so every holder of the reference sees the change. → world
 */
export function refreshWorld(world, people, year = null) {
  if (!world?.data) throw new Error('refreshWorld: the world has no data (build it with careerWorld)');
  const w = careerWorld(world.data, people, year);
  for (const k of Object.keys(world)) if (!(k in w)) delete world[k];
  return Object.assign(world, w);
}

/** A shirt-number-keyed record (e.g. c.cond) moved to the numbers of `newTeam` by player id; dropped players vanish. */
export function remapByNumber(rec, oldTeam, newTeam) {
  const idOf = new Map(oldTeam.players.map((p) => [p.num, p.id]));
  const numOf = new Map(newTeam.players.map((p) => [p.id, p.num]));
  const out = {};
  for (const [n, v] of Object.entries(rec || {})) {
    const m = numOf.get(idOf.get(+n));
    if (m != null) out[m] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Season end (§3)
// ---------------------------------------------------------------------------
/** Retirement chance at age `age` (1 Sep of the new season): 0 below 32 (keepers 34), 0.25 at 32 rising to 1 at 38 (40). Better players later. */
export function retireChance(age, ovr, pos) {
  const shift = clamp((ovr - 5.5) * 0.5, -1, 1.5);         // ovr 7.5 → a year later; ovr 4 → 0.75 earlier
  const ae = age - (pos === 'GK' ? 2 : 0) - shift;
  if (age - (pos === 'GK' ? 2 : 0) < 32) return 0;
  return clamp((ae - 30) / 8, 0, 1);
}

export { declineBase };
/** Physical attributes first and fastest; keeping / positioning / vision / passing slowest. */
export const DECLINE_W = Object.freeze({ speed: 1.6, shooting: 0.7, passing: 0.4, tackling: 0.8, keeping: 0.5, endurance: 1.4, positioning: 0.3, vision: 0.3, heading: 0.8, dribbling: 1.0 });
const GROW_KEYS = {
  GK: new Set(['keeping', 'positioning', 'speed', 'endurance', 'passing', 'vision']),
  OUT: new Set(ATTRS.filter((k) => k !== 'keeping')),
};
/** Minutes of a CPU player by squad rank: XI 1.0, the next 7 (bench) 0.35, the rest 0.15 (any club's reserves 0.4). */
export const CPU_MINUTES = Object.freeze({ xi: 1, bench: 0.35, rest: 0.15, res: 0.4 });   // U61: res = the reserve league

/** Stochastic rounding of a tenths delta (seeded). */
const sround = (x, u) => { const f = Math.floor(x); return f + (u < x - f ? 1 : 0); };

/**
 * One player after a season (U65: along his career curve, curve.js): growth on the way to his potential until his
 * peak age, scaled by minutes `m` 0..1, training `k` and how the season went (`perf` -1..1); decline after it.
 * What he did not learn in time lowers what he can still become; a great season lifts it. → { t: tenths, pot }
 */
export function developSeason(p, age, m, key, { k = 1, perf = 0, type = 1, pk = null } = {}) {
  const t = tenthsOf(p).slice();
  const named = {};
  ATTRS.forEach((k, i) => { named[k] = t[i] / 10; });
  named.pos = p.pos;
  const ovr = playerOvr(named), pot0 = Math.max(p.potential ?? 0, ovr);
  const peak = pk ?? peakAge({ ovr, age, pot: pot0, pos: p.pos }, type);
  const luck = 0.8 + 0.4 * r01(`${key}:luck`), full = growthOf(ovr, age, pot0, peak);
  let g = full * (0.4 + 0.6 * clamp(m, 0, 1)) * luck * k * (1 + CV.perfGrow * perf);
  const miss = age >= peak ? pot0 - ovr : Math.max(0, full - g);
  let pot = pot0 - CV.lostPot * miss;
  const old = age - (p.pos === 'GK' ? CV.gk : 0);
  if (perf > 0.2) { g += CV.up * perf; if (old < 31) pot += CV.potUp * perf; }
  const db = declineBase(old - CV.fallShift * (type - 1)) * (1 - CV.perfFall * perf);
  const grow = p.pos === 'GK' ? GROW_KEYS.GK : GROW_KEYS.OUT;
  ATTRS.forEach((k, i) => {
    if (p.pos !== 'GK' && k === 'keeping') return;
    let d = 0;
    if (g > 0 && grow.has(k)) d += g * 10 * (0.6 + 0.8 * r01(`${key}:g:${k}`));
    if (db > 0) d -= db * DECLINE_W[k] * (0.7 + 0.6 * r01(`${key}:d:${k}`));
    if (d) t[i] = clamp(t[i] + sround(d, r01(`${key}:r:${k}`)), 10, 100);
  });
  return { t, pot: clamp(Math.round(10 * pot) / 10, 1, 10) };
}
/** U82: the player as he was before this season's training weeks (his own record without them). */
const untrained = (p) => { if (!p.n0) return p; const q = { ...p, a10: p.n0, attrs: p.n0.map((x) => x / 10) }; ATTRS.forEach((k, i) => { q[k] = p.n0[i] / 10; }); q.ovr = playerOvr(q); return q; };
export const developPlayer = (p, age, m, key, k = 1) => developSeason(p, age, m, key, { k }).t;

/** Mean ovr of a club's best XI (world players). */
function xiOf(squad) {
  const xi = bestXI(squad);
  let s = 0;
  for (const p of xi) s += p.ovr;
  return { xi, mean: xi.length ? s / xi.length : 4 };
}

const FOREIGN = { ENG: ['SCO', 'IRL', 'WAL'], FRA: ['CMR', 'SEN', 'ALG'], ESP: ['ARG', 'URU', 'POR'], ITA: ['BRA', 'ARG', 'YUG'], GER: ['AUT', 'YUG', 'DEN'] };

/**
 * Season-end player pass, season c.year → c.year + 1 (§3): contracts, retirements, ageing /
 * progression, youth fill, values. `world` = the career world of the season that ended
 * (careerWorld(data, c.people)); `minutes` = { playerId: fraction of the user's league minutes 0..1 }
 * for the user's club (absent → the CPU rule). Returns the new overlay (c is not mutated) and a report.
 */
export function seasonEndPeople(c, world, { minutes = null, club: uc = null } = {}) {
  const y = c.year ?? world.year, ny = y + 1, seed = c.seed >>> 0, user = c.user?.club;
  const old = c.people || emptyPeople();
  const people = { y: ny, p: {}, add: old.add.slice() };
  for (const [id, e] of Object.entries(old.p)) people.p[id] = { ...e };
  if (old.rsv) people.rsv = 1;   // U61: the user's reserves were set up (reserves.js ensureReserves)
  if (old.talks) people.talks = old.talks;   // read by expireContracts (user renewals report), removed below
  // U20 M4-R: last season's retention marks lapse (expireContracts marks this summer's leavers again)
  for (const e of Object.values(people.p)) delete e.rt;
  const key = (s) => `${seed}:${y}:people:${s}`;

  // 0. U20 M4: this season's loans go back to the parent clubs first (the player renews, ages and
  // is counted with his parent club); `wv` = the world with them back home, for the contract pass
  const borrower = new Map();
  for (const id of returnLoans(people, y)) { const p = world.playerById.get(id); if (p) borrower.set(id, p.club); }
  // U21: back from a loan abroad, a new spell starts in the parent club's country (UEFA 3+2 assimilation)
  for (const [id, b] of borrower) {
    const p = world.playerById.get(id), e = people.p[id], home = world.clubById.get(e?.club)?.country, away = world.clubById.get(b)?.country;
    if (!e || !home || !away || home === away) continue;
    if (p.nat !== home) e.cy = ny; else delete e.cy;
  }
  const wv = borrower.size ? loanView(world, people, borrower) : world;

  // club XIs (before the pass): CPU minutes and the level references
  const xiMean = {}, cpuMin = new Map();
  for (const id of world.clubById.keys()) {
    const squad = world.squadOf(id);
    const { xi, mean } = xiOf(squad);
    xiMean[id] = mean;
    const inXI = new Set(xi.map((p) => p.id));
    const rest = squad.filter((p) => !inXI.has(p.id)).sort((a, b) => b.ovr - a.ovr || (a.id < b.id ? -1 : 1));
    for (const p of xi) cpuMin.set(p.id, CPU_MINUTES.xi);
    rest.forEach((p, i) => cpuMin.set(p.id, i < 7 ? CPU_MINUTES.bench : CPU_MINUTES.rest));
  }
  const ovr0 = new Map();
  for (const p of world.playerById.values()) if (!p.retired) ovr0.set(p.id, p.n0 ? ovrOf(untrained(p)) : ovrOf(p));   // U82: the whole season, training weeks included

  // 1. contracts
  const k = expireContracts(people, wv, { year: y, userClub: c.pro ? null : user, seed, xiMean, keep: c.pro?.id });   // U81
  delete people.talks;

  // 2. retirements, 3. ageing / progression
  const retired = [], active = [];
  const clubNow = (p) => { const e = people.p[p.id]; return e && 'club' in e ? e.club : p.club; };
  for (const p of world.playerById.values()) {
    if (p.retired) continue;
    const e = people.p[p.id];
    const club = clubNow(p);
    const age = ageOn(p.birth, ny) ?? 25;
    let ret = false;
    const abroad = club === null && isAbroad(p, e);   // U91: he plays in a country outside the game
    if (abroad) ret = forgotten(world.data, p, ny);
    else if (club === null) {
      const fa = e?.fa ?? p.fa ?? ny;
      ret = age >= 33 || ny - fa >= 2;
    } else ret = r01(key(`ret:${p.id}`)) < retireChance(age, ovr0.get(p.id), p.pos);
    if (ret && p.id !== c.pro?.id) {   // U81: the user's man retires when he says so
      people.p[p.id] = { ret: 1, lc: club ?? e?.lc ?? p.lc ?? p.club };
      retired.push({ id: p.id, club: club ?? null, lc: people.p[p.id].lc });
      continue;
    }
    // minutes: the user's from `minutes`, CPU by rank, free agents none
    // (a returning loan: the minutes he had at the borrower)
    if (p.id === c.pro?.id) { active.push({ p, club, res: false, ovr0: ovr0.get(p.id), ovr1: ovrOf(p) }); continue; }   // U81: he grows week by week (pro.js)
    const mc = borrower.get(p.id) ?? club;
    const m = abroad ? TAL.minutes : club === null ? 0 : mc === user && minutes ? +minutes[p.id] || 0 : cpuMin.get(p.id) ?? (p.res ? CPU_MINUTES.res : CPU_MINUTES.rest);
    const ageNow = ageOn(p.birth, y) ?? 25;
    // U65: along his curve; the CPU players' seasons go well or badly by the seed
    const cv = careerCurve({ seed, history: c.history, people: old }, world, p.id), mine = uc && mc === user;
    const perf = mine && uc.perf ? uc.perf(p) : 0.9 * (r01(key(`perf:${p.id}`)) - 0.6);
    const sk = `dev:${p.id}`;
    const { t: dev, pot: pot1 } = developSeason(untrained(p), clamp(ageNow, 16, 45), m, key(sk), { k: mine ? uc.grow(p) : 1, perf, type: cv?.type ?? 1, pk: cv?.pk ?? null });
    const tr = mine && uc.train ? uc.train(p) : { given: 0, keep: null };   // U82: most of it came week by week
    const t = p.n0 || tr.keep ? settle(p.n0 || tenthsOf(p), tenthsOf(p), dev, tr, (x, i) => sround(x, r01(key(`${sk}:s:${i}`)))) : dev;
    const fg = uc && mc === user ? uc.focus(p) : null;   // U63: the individual plan
    if (fg) fg.up = Math.max(0, fg.up - tr.given);
    if (fg) { const i = ATTRS.indexOf(fg.k); t[i] = clamp(t[i] + fg.up, 10, 100); }
    const cur = tenthsOf(p);
    const ne = people.p[p.id] || {};
    if (ne.a || t.some((v, i) => v !== cur[i])) ne.a = t;
    const named = { pos: p.pos };
    ATTRS.forEach((kk, i) => { named[kk] = t[i] / 10; });
    const ovr1 = playerOvr(named);
    const pt = mine || Math.abs(pot1 - (p.potential ?? 1)) >= 0.25 ? pot1 : p.potential ?? 1;   // the others' small changes are not worth a line in the save
    const pot = Math.max(pt, Math.round(10 * ovr1) / 10);
    if (ne.pot != null || pot !== p.potential) ne.pot = pot;
    if (Object.keys(ne).length) people.p[p.id] = ne;
    active.push({ p, club, res: !!p.res, ovr0: ovr0.get(p.id), ovr1 });
  }

  // U91: the youngsters who come of age this summer: to the reserves of their first club, or abroad
  const come = comeOfAge(world.data, world, ny, seed0({ seed, history: c.history }));
  for (const { rec, club } of come) {
    if (!club) { rec.lc = ABROAD; people.add.push(rec); continue; }
    rec.club = club; rec.res = 1;
    rec.contract = { until: ny + 3, wage: wageDemand(rec, { age: ageOn(rec.birth, ny), year: ny, clubRep: world.clubById.get(club).reputation ?? 4 }) };
    people.add.push(rec);
    const o = ovrOf(rec);
    active.push({ p: rec, club, res: true, ovr0: o, ovr1: o, fresh: true });
  }
  const up0 = drift(world.data, world), off = (club) => TAL.brake * up0[world.leagueById.get(club.league)?.tier === 2 ? 2 : 1];
  const boys = [];   // the generated ones of this summer: some turn out to be talents (giveTalent)

  // 4. youth fill (the M1 rule), per club in data order
  const squads = new Map();
  const resBy = new Map();
  for (const a of active) if (a.club && a.res) { if (!resBy.has(a.club)) resBy.set(a.club, []); resBy.get(a.club).push(a); }
  for (const a of active) if (a.club && !a.res) { if (!squads.has(a.club)) squads.set(a.club, []); squads.get(a.club).push({ pos: a.p.pos, ovr: a.ovr1 }); }
  const youth = [], promoted = [], resLeft = [], intake = [];
  for (const [id, club] of world.clubById) {
    const sq = squads.get(id) || [];
    // U61: the club's reserves first — the best one of the line a gap needs; then the ones too old for the
    // reserves (22) join a squad with room (CPU, if they are good enough) or leave as free agents
    const res = (resBy.get(id) || []).sort((a, b) => b.ovr1 - a.ovr1 || (a.p.id < b.p.id ? -1 : 1));
    const up = (a) => {
      const e = people.p[a.p.id] || (people.p[a.p.id] = {}), named = { ...a.p, a10: e.a ?? tenthsOf(a.p), ovr: a.ovr1 };
      e.res = 0;
      e.k = { until: ny + 3, wage: wageDemand(named, { age: ageOn(a.p.birth, ny) ?? 18, year: ny, clubRep: club.reputation ?? 4 }) };
      sq.push({ pos: a.p.pos, ovr: a.ovr1 }); res.splice(res.indexOf(a), 1);
      promoted.push({ id: a.p.id, club: id });
    };
    // U91: a CPU club plays a reserve who is already as good as its bench
    if (id !== user) {
      const bench = sq.map((q) => q.ovr).sort((a, b) => b - a)[14] ?? 0;
      for (const a of res.slice()) if (sq.length < MAX_SQUAD - 2 && a.ovr1 >= bench && (a.p.potential ?? 0) >= 7) up(a);
    }
    const plan = [];
    for (const pos of fillPlan(sq, TARGET).slice(0, Math.max(0, MAX_SQUAD - sq.length))) {
      const a = res.find((q) => q.p.pos === pos);
      if (a) up(a); else plan.push(pos);
    }
    for (const a of res.slice()) {
      if ((ageOn(a.p.birth, ny) ?? 18) <= RESERVES.age) continue;
      const worst = sq.length ? Math.min(...sq.map((q) => q.ovr)) : 0;
      if (id !== user && sq.length + plan.length < TARGET.total + 2 && a.ovr1 >= worst) { up(a); continue; }
      const e = people.p[a.p.id] || (people.p[a.p.id] = {});
      e.club = null; e.fa = ny; e.lc = id; e.res = 0; delete e.k;
      res.splice(res.indexOf(a), 1);
      resLeft.push({ id: a.p.id, club: id });
    }
    // the user's reserves get up to RESERVES.intake new boys a season
    if (id === user && people.rsv) {
      const have = res.map((a) => ({ pos: a.p.pos })), n0 = Math.max(0, Math.min(RESERVES.intake, RESERVES.size - have.length));
      for (const rec of reserveIntake({ clubId: id, club, year: ny, seed, have, n: n0, off: off(club), level: (xiMean[id] ?? 4) + (uc?.lift || 0) / RESERVES.level })) { people.add.push(rec); intake.push({ id: rec.id, club: id }); boys.push({ rec, club: id, w: pull(club) * (1 + (uc?.lift || 0)) }); }
    }
    if (!plan.length) continue;
    const top = sq.map((q) => q.ovr).sort((a, b) => b - a).slice(0, 11);
    const xm = top.length ? top.reduce((s, v) => s + v, 0) / top.length : xiMean[id] ?? 4;
    const rep = club.reputation ?? 4;
    plan.forEach((pos, n) => {
      const pid = `y${ny}-${id}-${n}`;
      const sk = `${seed}:${pid}`;
      const age = 17 + Math.floor(r01(`${sk}:age`) * 3);
      const level = clamp(xm - YOUTH.below + (r01(`${sk}:lvl`) - 0.5) * YOUTH.spread, 2, 8);
      const potF = softPot(level - off(club) + YOUTH.potAge * (24 - age) + YOUTH.potRep * (rep - 5) + (r01(`${sk}:pot`) - 0.5) * YOUTH.potSpread);
      const xn = r01(`${sk}:nat`);
      const F = FOREIGN[club.country] || ['ENG'];
      const nat = xn < 0.92 ? club.country : F[Math.floor(((xn - 0.92) / 0.08) * F.length) % F.length];
      const g = genPlayer({ seedKey: sk, pos, nat, level, age, year: ny });
      const rec = { id: pid, club: id, ...g };
      rec.potential = tenth(Math.max(potF, ovrOf(rec)));
      rec.contract = { until: ny + 2 + Math.floor(r01(`${sk}:k`) * 2), wage: wageDemand(rec, { age, year: ny, clubRep: rep }) };
      people.add.push(rec);
      youth.push({ id: pid, club: id });
      boys.push({ rec, club: id, w: pull(club) });
    });
  }
  // U91: the summer's talents, and the names everybody talks about
  const born = giveTalent(boys, come.filter((x) => x.rec.potential >= TAL.from).length, `${seed}:${ny}:talent`);
  const watch = onesToWatch([...come, ...boys.filter((b) => born.includes(b.rec))]);

  // report (user club) + league-wide counts
  const risers = [], fallers = [];
  for (const a of active) {
    if (a.club !== user) continue;
    const d = Math.round((a.ovr1 - a.ovr0) * 10) / 10;
    if (d > 0) risers.push({ id: a.p.id, d }); else if (d < 0) fallers.push({ id: a.p.id, d });
  }
  risers.sort((a, b) => b.d - a.d || (a.id < b.id ? -1 : 1));
  fallers.sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1));
  const was = (id) => wv.playerById.get(id)?.club;
  const report = {
    year: y, next: ny,
    retired: retired.filter((r) => r.lc === user && was(r.id) === user).map((r) => r.id),
    left: k.userLeft.filter((id) => !retired.some((r) => r.id === id)),
    renewed: k.userRenewed,
    youth: youth.filter((x) => x.club === user).map((x) => x.id),
    promoted: promoted.filter((x) => x.club === user).map((x) => x.id),      // U61: reserves who joined the first team
    intake: [...come.filter((x) => x.club === user).map((x) => x.rec.id), ...intake.map((x) => x.id)], resLeft: resLeft.filter((x) => x.club === user).map((x) => x.id),
    risers: risers.slice(0, 5), fallers: fallers.slice(0, 5),
    ...(watch.length ? { watch } : {}),   // U91
    counts: {
      players: ovr0.size, retired: retired.length, retiredContracted: retired.filter((r) => r.club !== null).length,
      expired: k.left.length + k.renewed.length, left: k.left.length, renewed: k.renewed.length, youth: youth.length, promoted: promoted.length,
      free: active.filter((a) => a.club === null).length,
    },
  };
  return { people, report };
}

/**
 * U20 M4: `world` seen with the returning loans (`borrower` = Map id → borrowing club) back at their
 * parent clubs (overlay `people` after returnLoans): new playerById / squadOf, everything else shared.
 */
function loanView(world, people, borrower) {
  const moved = new Map();
  for (const id of borrower.keys()) {
    const p = world.playerById.get(id);
    if (!p) continue;
    const q = { ...p, club: people.p[id].club };
    delete q.loan;
    moved.set(id, q);
  }
  const playerById = new Map(world.playerById);
  for (const [id, q] of moved) playerById.set(id, q);
  const squads = new Map();
  const squadOf = (cid) => {
    if (!squads.has(cid)) {
      const sq = world.squadOf(cid).filter((p) => !moved.has(p.id));
      for (const q of moved.values()) if (q.club === cid) sq.push(q);
      squads.set(cid, sq);
    }
    return squads.get(cid);
  };
  return { ...world, playerById, squadOf };
}

/**
 * U61: reserves — at most `max` in a club, kept until 21 (`age`); the user's reserves are filled to `size`
 * when a career starts (or an older save is first loaded) and get up to `intake` boys of 16–18 a season.
 */
export const RESERVES = Object.freeze({ age: 21, size: 8, intake: 3, max: 12, level: 0.62, potSpread: 3 });
const RES_WANT = ['GK', 'DF', 'MF', 'FW', 'DF', 'MF', 'DF', 'MF', 'FW', 'GK', 'DF', 'MF'];
/** `n` generated boys for a club's reserves (people.add records with res: 1), the lines `have` lacks first. */
export function reserveIntake({ clubId, club, year, seed, have = [], n, level, off = 0, tag = 'r' }) {
  const count = {}, out = [];
  for (const q of have) count[q.pos] = (count[q.pos] || 0) + 1;
  const rep = club?.reputation ?? 4, seen = {}, names = new Set(have.map((q) => q.short));
  for (const pos of RES_WANT) {
    if (out.length >= n) break;
    seen[pos] = (seen[pos] || 0) + 1;
    if ((count[pos] || 0) >= seen[pos]) continue;
    const id = `y${year}-${clubId}-${tag}${out.length}`, sk = `${seed}:${id}`;
    const age = 16 + Math.floor(r01(`${sk}:age`) * 3);
    const lvl = clamp(level * RESERVES.level + (r01(`${sk}:lvl`) - 0.5) * YOUTH.spread, 2, 6);
    const xn = r01(`${sk}:nat`), F = FOREIGN[club?.country] || ['ENG'];
    const nat = xn < 0.94 ? club?.country ?? 'ENG' : F[Math.floor(((xn - 0.94) / 0.06) * F.length) % F.length];
    let g = genPlayer({ seedKey: sk, pos, nat, level: lvl, age, year });
    for (let k = 1; k < 6 && names.has(g.short); k++) g = genPlayer({ seedKey: `${sk}:${k}`, pos, nat, level: lvl, age, year });
    names.add(g.short);
    const rec = { id, club: clubId, ...g };
    const potF = softPot(lvl - off + YOUTH.potAge * (24 - age) + YOUTH.potRep * (rep - 5) + (r01(`${sk}:pot`) - 0.5) * RESERVES.potSpread);
    rec.potential = tenth(Math.max(potF, ovrOf(rec)));
    rec.contract = { until: year + 3, wage: wageDemand(rec, { age, year, clubRep: rep }) };
    rec.res = 1;
    out.push(rec);
  }
  return out;
}

/** U91: how much a club draws the summer's talents. */
const pull = (club) => 0.3 + 0.1 * (club.reputation ?? 4);
/** Youth intake tuning (D-U19-P-4). */
export const YOUTH = Object.freeze({ below: 1.6, spread: 1.0, potAge: 0.35, potRep: 0.15, potSpread: 1.2 });
