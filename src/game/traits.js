// traits.js — U83 (D-U83-1): star players. The best men of the game have ONE trait, read from their own ratings (no
// extra data, nothing saved): it lifts what they are best at beyond the 1..10 scale while they are on the pitch, so
// p.attr.<x> > 10 in a match state means "star at x" (the keyframe's tenths carry it; the hash too). Pure.
//
//   traitOf(player)        → { id, name, desc, key } | null    player = a squad record with the named attributes
//   boostedAttr(player, a) → the attribute he plays with (state.createMatch, teams.applySub)
//   isStar(attrs)          → true when a match player's attributes carry a trait
//   starsOf(players)       → [{ p, trait }] best first

/** from = the rating he needs (1..10), add = what it is worth on the pitch; pos = who can have it. */
export const TRAITS = Object.freeze([
  { id: 'cat', key: 'keeping', from: 8.6, add: 1.8, name: 'THE CAT', desc: 'REACHES WHAT OTHERS DO NOT', pos: ['GK'] },
  { id: 'killer', key: 'shooting', from: 8.7, add: 2, name: 'GOALSCORER', desc: 'HARD AND STRAIGHT AT GOAL', pos: ['DF', 'MF', 'FW'] },
  { id: 'magician', key: 'dribbling', from: 8.5, add: 2, name: 'DRIBBLER', desc: 'NOBODY TAKES IT OFF HIM', pos: ['DF', 'MF', 'FW'] },
  { id: 'maestro', key: 'passing', from: 8.6, add: 2, name: 'PLAYMAKER', desc: 'THE BALL GOES WHERE HE LOOKS', pos: ['DF', 'MF', 'FW'] },
  { id: 'rocket', key: 'speed', from: 8.7, add: 1.5, name: 'ROCKET', desc: 'LEAVES THEM ALL BEHIND', pos: ['DF', 'MF', 'FW'] },
  { id: 'tower', key: 'heading', from: 8.8, add: 2, name: 'AIR POWER', desc: 'WINS EVERY HIGH BALL', pos: ['DF', 'MF', 'FW'] },
  { id: 'wall', key: 'tackling', from: 8.7, add: 2, name: 'THE WALL', desc: 'NOBODY GETS PAST', pos: ['DF', 'MF', 'FW'] },
].map(Object.freeze));

/** His trait: the one he passes by most (ties: the order above). */
export function traitOf(p) {
  if (!p) return null;
  let best = null, by = -1;
  for (const t of TRAITS) {
    const v = p[t.key];
    if (typeof v !== 'number' || v < t.from || !t.pos.includes(p.pos)) continue;
    const m = Math.round(10 * (v - t.from));
    if (m > by) { by = m; best = t; }
  }
  return best;
}
/** Attribute `a` as he plays it: his rating (tenths, 0..10) plus the trait's lift. */
export function boostedAttr(p, a, trait = traitOf(p)) {
  const v = Math.round(10 * p[a]) / 10, r = v < 0 ? 0 : v > 10 ? 10 : v;
  return trait && trait.key === a ? Math.round(10 * (r + trait.add)) / 10 : r;
}
/** ' - GOALSCORER' after a star's name in a card, '' for the others. */
export const traitTag = (p) => { const t = traitOf(p); return t ? ` - ${t.name}` : ''; };
/** A match player's attributes (state.players[i].attr) with a trait in them? */
export function isStar(A) {
  return !!A && (A.shooting > 10 || A.dribbling > 10 || A.passing > 10 || A.speed > 10 || A.heading > 10 || A.tackling > 10 || A.keeping > 10);
}
/** The stars among `players`, the clearest first. */
export function starsOf(players) {
  const out = [];
  for (const p of players || []) { const trait = traitOf(p); if (trait) out.push({ p, trait, m: p[trait.key] - trait.from }); }
  return out.sort((a, b) => b.m - a.m || a.p.num - b.p.num).map(({ p, trait }) => ({ p, trait }));
}
