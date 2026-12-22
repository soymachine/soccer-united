// manager/boards.js — U67 (D-U67-4): what the pitch boards of a club are worth. Pure and deterministic.
//
//   standing(c, w)      the user's ground for the advertisers of his country: { v 0..100, tier 0..3, base, parts, next }
//                       reputation, the league position against what is expected, supporters, Europe
//   clubTier(w, id)     the same for a CPU club: by its reputation only
//   prestige(c, w, id)  the European one, 0..100: reputation, the squad, the European record of the last three seasons
//   euroOffers / signEuro / euroRound   the EURO PARTNER: one exclusive brand a season while the club plays in Europe
//   boardAds(c, w, f)   the texts around the pitch of fixture f
//
// Money: nothing here changes the board's budgets (finance.js neutral income). A better tier pays STEP more a step, a
// worse one STEP less; the partner is worth a tenth of a big club's commercial income.

import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp } from '../../engine/math/dmath.js';
import { seasonIncome, tableBefore } from './finance.js';
import { LADDER, EURO, EURO_MIN, TIERS, countryAds, euroAds, euroOpen, shuffled } from '../ads.js';

export const BO = Object.freeze({ at: [0, 28, 46, 60], step: 0.12, rep: 7, form: 1.2, formMax: 9, fans: 0.18, euro: { one: 8, two: 5 },
  pres: { rep: 6, squad: 0.5, squadMax: 15, rec: 25 }, partner: { share: 0.1, two: 0.7, rounds: 0.55, round: 0.22, jit: 0.05 } });
const q = (x) => Math.round(x / 1000) * 1000;
const repOf = (club) => clamp(club?.reputation ?? 3, 1, 10);
const tierAt = (v) => { let t = 0; while (t < 3 && v >= BO.at[t + 1]) t++; return t; };
export const landOf = (w, id) => w.clubById.get(id)?.country;
export const clubTier = (w, id) => tierAt(BO.rep * repOf(w.clubById.get(id)));
/** The European cup the club plays in this season ('one' | 'two') and whether it is still in it. */
export function euroCup(c, id = c.user.club) {
  for (const cup of c.cups?.list || []) if (cup.k !== 'nat' && cup.rounds[0]?.some((t) => t.h === id || t.a === id)) return cup;
  return null;
}
/** Rounds played in it (dates with a result). */
const euroPlayed = (cup, id) => cup.rounds.filter((r) => r.some((t) => t.r && (t.h === id || t.a === id))).length;

export function standing(c, w) {
  const club = w.clubById.get(c.user.club), rep = BO.rep * repOf(club), l = c.leagues.find((x) => x.id === c.user.league), parts = [{ s: 'REPUTATION', v: rep }];
  if ((c.md | 0) >= 3) {
    const t = tableBefore(c, w, l.id), pos = t.findIndex((r) => r.club === c.user.club) + 1, rk = (id) => repOf(w.clubById.get(id)), me = rk(c.user.club);
    const due = l.clubs.filter((id) => rk(id) > me).length + 1 + (l.clubs.filter((id) => rk(id) === me).length - 1) / 2;
    parts.push({ s: 'THE TABLE', v: clamp(BO.form * (due - pos), -BO.formMax, BO.formMax) * Math.min(1, (c.md | 0) / 8) });
  }
  if (c.biz) parts.push({ s: 'SUPPORTERS', v: BO.fans * ((c.biz.fans ?? 50) - 50) });
  const e = euroCup(c); if (e) parts.push({ s: 'EUROPE', v: BO.euro[e.k] || 0 });
  const v = clamp(Math.round(parts.reduce((s, p) => s + p.v, 0)), 0, 100), tier = tierAt(v);
  return { v, tier, base: tierAt(rep), parts: parts.map((p) => ({ s: p.s, v: Math.round(p.v) })), next: tier < 3 ? BO.at[tier + 1] : null };
}
/** Who asks for perimeter board i today → { b, k } (brand, price factor against the club's usual tier); null = a country without a ladder. */
export function boardBrand(c, w, i) {
  const land = landOf(w, c.user.club), L = LADDER[land]; if (!L) return null;
  const s = standing(c, w), md = c.md | 0, h = { rngState: seedFrom(`${c.seed}:${c.year}:biz:boardt:${i}:${md}`) }, x = rand(h);
  const tier = clamp(s.tier + (x < 0.15 ? -1 : x > 0.85 ? 1 : 0), 0, 3), order = shuffled(L[tier], { rngState: seedFrom(`${c.seed}:${c.year}:biz:boardb:${tier}`) });
  const taken = (c.biz?.boards || []).filter(Boolean).map((d) => d.b), free = order.filter((b) => !taken.includes(b));
  return { b: free[(i * 2 + md) % free.length], tier, k: 1 + BO.step * clamp(tier - s.base, -3, 3) };
}

// ---------------------------------------------------------------- Europe
/** Points of one season in Europe: taking part, every date survived, the title. */
export function euroPoints(c, id = c.user.club) {
  const cup = euroCup(c, id); if (!cup) return 0;
  return Math.round((cup.k === 'one' ? 1 : 0.7) * (3 + 1.2 * euroPlayed(cup, id) + (cup.win === id ? 8 : 0)));
}
/** Season end: the record of the last three seasons, newest first. */
export const nextRecord = (c) => [euroPoints(c), ...(c.euroRec || [])].slice(0, 3);
export function prestige(c, w, id = c.user.club) {
  const K = BO.pres, club = w.clubById.get(id), user = id === c.user.club, top = w.squadOf(id).map((p) => p.ovr || 0).sort((a, b) => b - a).slice(0, 14);
  const lvl = 10 * top.reduce((a, b) => a + b, 0) / Math.max(1, top.length);
  const rec = user ? clamp((c.euroRec || []).reduce((s, x, i) => s + x * [1, 0.6, 0.35][i], 0) + euroPoints(c), 0, K.rec) : clamp(2 * (repOf(club) - 5), 0, 12);
  const parts = [{ s: 'REPUTATION', v: K.rep * repOf(club) }, { s: 'YOUR BEST 14', v: clamp(K.squad * (lvl - 55), 0, K.squadMax) }, { s: 'EUROPEAN RECORD', v: rec }].map((p) => ({ s: p.s, v: Math.round(p.v) }));
  return { v: clamp(parts.reduce((s, p) => s + p.v, 0), 0, 100), parts, open: 0 };
}
/** Two offers for the season's European partner, or null (not in Europe, not enough prestige). */
export function euroOffers(c, w) {
  const cup = euroCup(c); if (!cup || !c.fin) return null;
  const p = prestige(c, w).v, open = euroOpen(p); if (!open.length) return null;
  const K = BO.partner, h = { rngState: seedFrom(`${c.seed}:${c.year}:biz:euro`) }, V = seasonIncome(c, w).comm * K.share * (cup.k === 'one' ? 1 : K.two) * (0.85 + 0.3 * (p - EURO_MIN) / (100 - EURO_MIN));
  const j = () => 1 + K.jit * (2 * rand(h) - 1), [a, b] = [open.at(-1), open.at(-2) || open.at(-1)];
  return [{ b: a, kind: 'safe', base: q(V * j()), until: c.year }, ...(b !== a ? [{ b, kind: 'rounds', base: q(V * K.rounds * j()), round: q(V * K.round * j()), until: c.year }] : [])];
}
/** The user went through a round: what the partner pays. */
export const euroRound = (c) => (c.biz?.euro?.round && euroCup(c) ? c.biz.euro.round : 0);

// ---------------------------------------------------------------- around the pitch
export function boardAds(c, w, f) {
  const b = c.biz, user = f.home === c.user.club, seed = `${c.seed}:${c.year}:${f.id}`;
  const europe = f.cup && f.cup !== 'nat';
  if (europe) {   // only the exclusive ones, the partner first
    const set = euroAds(prestige(c, w, f.home).v, seed), mine = user ? b?.euro?.b : null;
    if (set) return mine ? { top: [mine, ...set.top.filter((x) => x !== mine).slice(0, 5)], bottom: [mine, ...set.bottom.filter((x) => x !== mine).slice(0, 5)] } : set;
  }
  const set = countryAds(landOf(w, f.home), user ? standing(c, w).tier : clubTier(w, f.home), seed);
  const own = b && user ? [b.shirt?.b, b.kit?.b, ...(b.boards || []).map((x) => x?.b)].filter(Boolean) : [];
  if (!set) return null;
  const mix = (o, r) => { const l = r.filter((x) => !own.includes(x)).slice(0, o.length ? 3 : 6); return l.flatMap((x, i) => (o.length ? [o[i % o.length], x] : [x])); };
  return { top: mix(own, set.top), bottom: mix(own.slice().reverse(), set.bottom) };
}
export { TIERS, EURO, EURO_MIN, LADDER };
