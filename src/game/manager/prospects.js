// manager/prospects.js — U91: the youngsters of every summer. Two sources:
//   • data/manager/prospects.json: outstanding youngsters of the seasons after 1990 (altered names, tools/data/manager/
//     prospects.mjs). Each one comes at 17-18, at his first club or abroad: { id 'w001', y (the summer he comes), club |
//     null, to? (the club that brings him from abroad), ty? (its summer), … a players.json record without contract }.
//   • generated boys (names.js genPlayer). Most of them have ordinary careers: `softPot` keeps their promise down, and a
//     yearly quota of talents (`giveTalent`) makes up what the summer's real ones leave, so the number of great players in
//     the world stays about what it was in 1990.
// A career id is `y<summer>-w001`: nothing else tells them apart, and no screen says which is which.
//
// ABROAD: a player with no club whose last club is 'abroad' plays in a country that is not in the game. He grows there,
// never signs for free (transfer.js retentionFee: abroadFee goes to his club) and in the summer `ty` goes to `to`
// unless somebody was faster. Pure and deterministic (prng.js on string keys).

import { rand, seedFrom } from '../../engine/math/prng.js';
import { log, pow } from '../../engine/math/dmath.js';
import { tenth } from '../r100.js';
import { playerOvr, ageOn } from './squad.js';
import { ATTRS } from './names.js';

export const ABROAD = 'abroad', ABROAD_CODE = 'ABR';
export const TAL = Object.freeze({
  quota: 13, least: 3, from: 8,           // talents (potential ≥ from) a summer, real ones included; at least `least` generated
  curve: 1.7, top: 2,                     // potential of a generated talent = from + top · u^curve
  knee: 6.8, slope: 0.35,                 // softPot: above the knee only a part of the promise is true
  brake: 1.6,                             // × what a division's teams have risen since the data year = off the new boys' promise (drift)
  short: 0.2, less: [0.5, 1.6], jitter: 0.3,   // one real youngster in five falls short, other ones in every career
  minutes: 0.8, leave: 29,                // season minutes abroad; nobody waits abroad longer than this
  own: 20,                                // the computer's clubs do not take a boy from abroad before this age: time for the user
  fee: 1.6, feeMin: 40000,                // his club abroad asks this × his value
});
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r01 = (k) => rand({ rngState: seedFrom(k) });
const ovrOfRec = (p) => { const n = { pos: p.pos }; ATTRS.forEach((k, i) => { n[k] = p.attrs[i]; }); return playerOvr(n); };

export const softPot = (x) => (x <= TAL.knee ? x : TAL.knee + TAL.slope * (x - TAL.knee));
const top11 = (L) => { const t = L.sort((a, b) => b - a).slice(0, 11); return t.length ? t.reduce((s, v) => s + v, 0) / t.length : 0; };
const starts = new WeakMap();
/**
 * How much the best elevens of every division have risen since the data year: { 1: d, 2: d } (never below 0). A generated
 * boy is made to the measure of his club as it is now, so without this brake the ordinary clubs get better for ever.
 */
export function drift(data, world) {
  if (!data?.players?.players) return { 1: 0, 2: 0 };
  let base = starts.get(data.players);
  if (!base) {
    base = new Map();
    for (const p of data.players.players) if (p.club) { if (!base.has(p.club)) base.set(p.club, []); base.get(p.club).push(ovrOfRec(p)); }
    for (const [id, L] of base) base.set(id, top11(L));
    starts.set(data.players, base);
  }
  const s = { 1: [0, 0], 2: [0, 0] };
  for (const [id, club] of world.clubById) {
    const t = s[world.leagueById.get(club.league)?.tier === 2 ? 2 : 1];
    if (base.has(id)) { t[0] += top11(world.squadOf(id).map((p) => p.ovr)) - base.get(id); t[1]++; }
  }
  return { 1: Math.max(0, s[1][0] / (s[1][1] || 1)), 2: Math.max(0, s[2][0] / (s[2][1] || 1)) };
}
/** Plays abroad (`e` = his overlay entry, optional)? */
export const isAbroad = (p, e = null) => !!p && !p.club && !p.retired && ((e && e.lc) ?? p.lc) === ABROAD;
export const abroadFee = (p) => Math.max(TAL.feeMin, Math.round((p.value || 0) * TAL.fee / 5000) * 5000);

const maps = new WeakMap();
/** The data record behind a career id, or null. */
export function prospectOf(data, id) {
  const L = data?.prospects?.players, m = /^y\d{4}-(w\d+)$/.exec(id);
  if (!L || !m) return null;
  let by = maps.get(L);
  if (!by) maps.set(L, by = new Map(L.map((p) => [p.id, p])));
  return by.get(m[1]) || null;
}
/** The youngsters of the summer `year` as career records (no contract yet): [{ rec, club | null }]. */
export function comeOfAge(data, world, year, seed) {
  const out = [];
  for (const d of data?.prospects?.players || []) {
    if (d.y !== year) continue;
    const { id: w, y, club, to, ty, ...p } = d, id = `y${year}-${w}`, k = `${seed}:${w}`;   // `seed` = the career's first seed
    const o = ovrOfRec(p), less = r01(`${k}:short`) < TAL.short ? TAL.less[0] + r01(`${k}:less`) * (TAL.less[1] - TAL.less[0]) : 0;
    const rec = { id, club: null, ...p, attrs: p.attrs.slice(), look: { ...p.look }, src: 'gen', youth: 1 };
    rec.potential = clamp(tenth(p.potential - less + (r01(`${k}:pot`) - 0.5) * TAL.jitter), tenth(o), 10);
    out.push({ rec, club: homeOf(world, club, k) });
  }
  return out;
}
/** His first club; 'XXX' (a country) or a club this world does not have → a second-division club of the country. */
function homeOf(world, club, key) {
  if (!club) return null;
  if (world.clubById.has(club)) return club;
  const cc = club.slice(0, 3).toUpperCase(), L = [...world.clubById.values()].filter((x) => x.country === cc && world.leagueById.get(x.league)?.tier === 2);
  return L.length ? L[Math.floor(r01(`${key}:home`) * L.length) % L.length].id : null;
}
/** This summer's quota: some of the generated boys (`boys` = [{ rec, w }], w = the pull of the club) turn out to be talents. → their records */
export function giveTalent(boys, real, key) {
  const n = Math.max(TAL.least, TAL.quota - real);
  const pick = boys.map((b) => [log(Math.max(1e-9, r01(`${key}:${b.rec.id}`))) / Math.max(0.05, b.w), b.rec]).sort((a, b) => b[0] - a[0] || (a[1].id < b[1].id ? -1 : 1)).slice(0, n).map((x) => x[1]);
  for (const rec of pick) {
    const u = r01(`${key}:${rec.id}:u`);
    rec.potential = clamp(tenth(Math.max(rec.potential, TAL.from + TAL.top * pow(u, TAL.curve))), 1, 10);
  }
  return pick;
}
/** The summer's best promises for the news: [{ id, club }], a mix of both kinds. */
export function onesToWatch(list, n = 3) {
  return list.slice().sort((a, b) => b.rec.potential - a.rec.potential || (a.rec.id < b.rec.id ? -1 : 1)).slice(0, n).map((x) => ({ id: x.rec.id, club: x.club }));
}
/** The men who leave a foreign club for `to` in the summer `year`: [{ p, to }]. */
export function comingHome(world, year) {
  const out = [];
  if (!world.data?.prospects) return out;
  for (const p of world.playerById.values()) {
    if (!isAbroad(p)) continue;
    const d = prospectOf(world.data, p.id);
    if (d?.to && d.ty <= year && world.clubById.has(d.to)) out.push({ p, to: d.to });
  }
  return out;
}
/** Still too young for the computer's clubs to go and get him (his real club, `comingHome`, may)? */
export const tooYoung = (p, year) => isAbroad(p) && (ageOn(p.birth, year) ?? 25) < TAL.own;
/** Too old to wait abroad for a transfer: he leaves the game's world. */
export const forgotten = (data, p, year) => (ageOn(p.birth, year) ?? 25) >= TAL.leave && !((prospectOf(data, p.id)?.ty ?? 0) >= year);
