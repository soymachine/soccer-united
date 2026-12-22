// manager/character.js — U79: what a player is like, and the captain. Both come from the player's id, so a save
// needs no new data for them; only a captain chosen by hand is stored (c.user.cap).
//
//   characterOf(p)            → key of CHARACTERS ('leader', 'pro', 'ambitious', 'loyal', 'hot', 'calm')
//   askFactor(p)              × what he asks to renew       growOf(p)  × how fast he improves
//   moodSwing(p, d, kind)     a change of mood seen through his character ('result' | 'miss' | 'play')
//   captainOf(c, world)       → { id, auto, weight }   setCaptain(c, world, id | null)
//   captainShare(c, world)    how much of a defeat's bad mood the captain takes away (0..0.5)

import { rand, seedFrom } from '../../engine/math/prng.js';
import { ageOn } from './squad.js';

export const CHARACTERS = Object.freeze({
  leader: { name: 'LEADER', text: 'LIFTS THE OTHERS AFTER A DEFEAT', p: 0.12, ask: 1, grow: 1, miss: 1, result: 1 },
  pro: { name: 'PROFESSIONAL', text: 'TRAINS HARD, RARELY COMPLAINS', p: 0.2, ask: 1, grow: 1.06, miss: 0.6, result: 0.8 },
  ambitious: { name: 'AMBITIOUS', text: 'WANTS TO PLAY AND TO EARN MORE', p: 0.16, ask: 1.08, grow: 1.03, miss: 1.4, result: 1.2 },
  loyal: { name: 'LOYAL', text: 'RENEWS FOR LESS, WAITS HIS TURN', p: 0.16, ask: 0.9, grow: 1, miss: 0.7, result: 1 },
  hot: { name: 'HOT-HEADED', text: 'UP AND DOWN WITH EVERY RESULT', p: 0.12, ask: 1.02, grow: 0.98, miss: 1.2, result: 2 },
  calm: { name: 'CALM', text: 'NOTHING BOTHERS HIM MUCH', p: 0.24, ask: 1, grow: 1, miss: 0.85, result: 0.6 },
});
const KEYS = Object.keys(CHARACTERS);
const memo = new Map();
export function characterOf(p) {
  if (!p?.id) return 'calm';
  let k = memo.get(p.id);
  if (k) return k;
  let u = rand({ rngState: seedFrom(`char:${p.id}`) });
  k = KEYS.find((q) => (u -= CHARACTERS[q].p) < 0) || 'calm';
  if (memo.size > 20000) memo.clear();
  memo.set(p.id, k);
  return k;
}
export const charOf = (p) => CHARACTERS[characterOf(p)];
export const askFactor = (p) => charOf(p).ask;
export const growOf = (p) => charOf(p).grow;
export function moodSwing(p, d, kind) { const C = charOf(p); return kind === 'miss' ? d * C.miss : kind === 'result' ? d * C.result : d; }

// ---------------------------------------------------------------- the captain
/** How good a captain he makes (0..1): his character first, then his years and his level. */
export function captainWeight(p, year) {
  const k = characterOf(p), age = ageOn(p.birth, year) ?? 25;
  const base = { leader: 0.6, pro: 0.4, loyal: 0.35, calm: 0.3, ambitious: 0.2, hot: 0.05 }[k];
  return Math.max(0, Math.min(1, base + 0.02 * Math.max(0, Math.min(10, age - 22)) + 0.03 * Math.max(0, Math.min(7, (p.ovr || 0) - 3))));
}
export function captainOf(c, world) {
  const sq = world.squadOf(c.user.club).filter((p) => !p.loan).sort((a, b) => b.ovr - a.ovr || (a.id < b.id ? -1 : 1));
  const own = c.user.cap && sq.find((p) => p.id === c.user.cap);
  let best = own || null, w = own ? captainWeight(own, c.year) : -1;
  if (!own) for (const p of sq.slice(0, 14))   // the staff's choice plays
     { const x = captainWeight(p, c.year); if (x > w || (x === w && best && p.id < best.id)) { w = x; best = p; } }
  return best ? { id: best.id, auto: !own, weight: w } : null;
}
/** A captain chosen by hand (null = let the staff choose). The one who loses the armband does not like it. */
export function setCaptain(c, world, id) {
  const was = captainOf(c, world);
  if (id && !world.squadOf(c.user.club).some((p) => p.id === id && !p.loan)) return { ok: false };
  if (id) c.user.cap = id; else delete c.user.cap;
  const now = captainOf(c, world);
  if (c.club && was && now && was.id !== now.id) {
    for (const [q, d] of [[was.id, -12], [now.id, 6]]) c.club.mor[q] = Math.max(0, Math.min(100, (c.club.mor[q] ?? 60) + d));
  }
  return { ok: true, was: was?.id ?? null, now: now?.id ?? null };
}
export const captainShare = (c, world) => 0.5 * (captainOf(c, world)?.weight ?? 0);
