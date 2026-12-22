// legs.js — U65: a tie over two legs. The one rule for the match engine (rules.js) and the manager (cups.js).
/**
 * Who is ahead with the score `s` = [home, away] of this match and the goals `f` = [h, a] the same two sides
 * scored in the first leg (null = a single match): 0 | 1, -1 = level. Away goals count double: today's home side
 * scored its first-leg goals away.
 */
export function aheadOf(s, f) {
  const x = s[0] + (f?.[0] ?? 0) - s[1] - (f?.[1] ?? 0) || (f ? f[0] - s[1] : 0);
  return x > 0 ? 0 : x < 0 ? 1 : -1;
}
