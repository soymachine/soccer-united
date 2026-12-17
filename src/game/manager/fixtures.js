// manager/fixtures.js — U18 M2: league fixtures. Pure and deterministic.
//
//   doubleRoundRobin(n, h) → rounds: [[[home, away], ...], ...]  (indexes 0..n-1; 2·(n−1) rounds for even n,
//                            2·n for odd n with one team resting each round). The order of teams is shuffled
//                            with the PRNG holder h ({ rngState }); the second half mirrors the first with home
//                            and away swapped (each pair meets twice, once at each ground; every team has
//                            exactly n−1 home matches).
//   calendarWeeks(R, G)    → week index of each of R rounds on a G-week calendar (G ≥ R; strictly increasing)

import { rand } from '../../engine/math/prng.js';

/**
 * Berger tables (circle method): in round r the fixed slot meets slot r (the fixed side alternates
 * home / away by round) and slots (r+i, r−i) mod (m−1) meet, home = r+i for odd i, else r−i.
 * Every team's first leg is home / away within one game of even and no run is longer than 2.
 */
export function singleRoundRobin(n, order) {
  const t = order.slice();
  if (t.length % 2) t.push(-1);                 // bye
  const m = t.length, M = m - 1, rounds = [];
  for (let r = 0; r < M; r++) {
    const pairs = [];
    for (let i = 0; i < m / 2; i++) {
      let h = (r + i) % M, a = i === 0 ? M : (M - i + r) % M;
      if (i === 0 ? r % 2 === 1 : i % 2 === 0) [h, a] = [a, h];
      const x = t[h], y = t[a];
      if (x < 0 || y < 0) continue;
      pairs.push([x, y]);
    }
    rounds.push(pairs);
  }
  return rounds;
}

export function doubleRoundRobin(n, h) {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand(h) * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const first = singleRoundRobin(n, order);
  return [...first, ...first.map((r) => r.map(([x, y]) => [y, x]))];
}

export function calendarWeeks(R, G) {
  return Array.from({ length: R }, (_, r) => Math.floor((r * G) / R));
}
