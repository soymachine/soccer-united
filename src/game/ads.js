// ads.js — U67 (D-U67-4): which advertisers stand around a pitch. Pure and deterministic. The brands and their looks:
// src/engine/render/board-brands-world.js; the manager's rules (standing, prestige, deals): manager/boards.js.
//
//   countryAds(country, tier, seed) → { top, bottom } for a ground of that country (tier 0..3), null for other countries
//   euroAds(prestige, seed)         → the exclusive English set a club of that prestige may show, null when it has no access
//   nationAds(code)                 → the same for a national team's match, null for other nations
//   tierOfBrand(name) → { land, tier } | null

import { rand, seedFrom } from '../engine/math/prng.js';
import { LADDER, EURO } from '../engine/render/board-brands-world.js';

export { LADDER, EURO };
export const TIERS = Object.freeze(['LOCAL', 'REGIONAL', 'NATIONAL', 'TOP']);
/** Prestige from which a club shows the European set. */
export const EURO_MIN = EURO[0][1];
export function shuffled(list, h) { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand(h) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
export function countryAds(land, tier, seed) {
  const L = LADDER[land]; if (!L) return null;
  const h = { rngState: seedFrom(`ads:${land}:${tier}:${seed}`) }, mine = shuffled(L[tier], h), low = shuffled(L[Math.max(0, tier - 1)], h);
  // the ground's own tier, and a couple of one step below (a big ground still has its old regional advertiser)
  const l = tier ? [...mine.slice(0, 6), ...low.slice(0, 2)] : mine, m = shuffled(l, h), n = m.length >> 1;
  return { top: m.slice(0, n), bottom: m.slice(n) };
}
/** A friendly or a cup of nations at that nation's ground: its big and national advertisers. */
export function nationAds(code) {
  if (!LADDER[code]) return null;
  const h = { rngState: seedFrom(`ads:nation:${code}`) }, l = shuffled([...LADDER[code][3], ...LADDER[code][2]], h);
  return { top: l.slice(0, 6), bottom: l.slice(6) };
}
export const euroOpen = (prestige) => EURO.filter(([, min]) => prestige >= min).map(([n]) => n);
export function euroAds(prestige, seed) {
  const open = euroOpen(prestige); if (!open.length) return null;
  const h = { rngState: seedFrom(`ads:euro:${seed}`) }, best = open.slice(-6);   // the most exclusive ones it may have
  const a = shuffled(best, h), b = shuffled(best, h);
  return { top: a, bottom: b };
}
const AT = new Map(); for (const [land, tiers] of Object.entries(LADDER)) tiers.forEach((l, tier) => l.forEach((n) => { AT.set(n, { land, tier }); }));
export const tierOfBrand = (name) => AT.get(name) || null;
