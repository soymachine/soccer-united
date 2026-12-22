// skill-ball.js — U71: where the ball is DRAWN during a roulette. The sim keeps it lead_m ahead on the exit line
// (game/skills.js skillDribble); a real roulette stops it under the sole, drags it back while he turns over it and
// takes it out again with the other sole. This is that path, relative to him on the exit line. Presentation only:
// possession, tackles and the network use the sim's ball; both ends join it.
// Keyed from the owner's reference video together with data/anim/skill_roulette.json (tools/anim/specs/gen/u71_roulette.mjs).

/** [part of the move, ball ahead of him on the exit line (m)]. */
const PATH = [[0, 0.3], [0.17, 0.62], [0.28, 0.32], [0.39, -0.08], [0.5, -0.24], [0.61, -0.06], [0.72, 0.24], [0.83, 0.42], [1, 0.3]];

/** Ball ahead of him (m) at part x (0..1) of the move. */
export function rouletteLead(x) {
  let i = 0; while (i < PATH.length - 2 && x > PATH[i + 1][0]) i++;
  const a = PATH[i], b = PATH[i + 1]; let u = (x - a[0]) / (b[0] - a[0]); u = u < 0 ? 0 : u > 1 ? 1 : u; u = u * u * (3 - 2 * u);
  return a[1] + (b[1] - a[1]) * u;
}
/** How much of the drawn path replaces the sim's ball at x (0 at both ends). */
export function rouletteWeight(x) { const w = Math.min(x, 1 - x) / 0.14; return w < 0 ? 0 : w > 1 ? 1 : w; }
