// manager/quicksim.js — U18 M2: the fast statistical match engine for every fixture the user
// does not play (the full engine takes ~1 s a match; a season is ~3,900 fixtures). Pure and
// deterministic: each fixture draws from its own PRNG stream seeded by its id string.
//
// Goals are Poisson. Expected goals of side A against side D:
//   λ = BASE · exp(K · x) · venue · tactic,  x = z(attack(A)) − z(defence(D))
// with z = (value − league mean) / league spread (floored at sdMin)
// attack = 0.55·att + 0.45·mid, defence = 0.6·def + 0.25·mid + 0.15·gk (the cup's indexes from
// cup.teamRating of the XI); league means and spreads make the scale relative, so a generated
// second division (narrow ratings) is as open as a first one. Scorers: XI weighted by position × shooting² (+ heading for
// defenders), minutes uniform 1..90.
//
//   strengthOf(team)                     → { att, mid, def, gk, ovr, A, D, xi:[{ id, num, pos, w }] }
//   leagueNorm(strengths)                → { A, D, sA, sD } means and spreads
//   tacticFor(own, opp, home)            → 'ATT' | 'BAL' | 'DEF' (CPU choice)
//   expected(sh, sa, norm, tacH, tacA)   → [λhome, λaway]
//   (tacH / tacA: a name, or [own goals, conceded] factors: U67, the user's own tactic, manager/plan.js)
//   simMatch(seedKey, sh, sa, norm, tacH, tacA) → { s: [h, a], g: [[side, playerId, minute], ...] }

import { rand, seedFrom } from '../../engine/math/prng.js';
import { exp, clamp } from '../../engine/math/dmath.js';
import { teamRating, startersOf } from '../cup.js';

/** Calibrated in tests/manager-m2.test.mjs: mean goals ≈ 2.5, home wins ≈ 45 %, draws ≈ 27 %. */
export const QS = Object.freeze({
  base: 1.18, k: 0.22, home: 1.17, away: 0.87, sdMin: 0.25,
  // tactic multipliers: [own goals, conceded]
  tac: { ATT: [1.12, 1.1], BAL: [1, 1], DEF: [0.86, 0.86] },
  min: 0.12, max: 4.5,
});
export const TACTICS = Object.freeze(['BAL', 'ATT', 'DEF']);
export const TACTIC_NAMES = Object.freeze({ BAL: 'BALANCED', ATT: 'ATTACKING', DEF: 'DEFENSIVE' });
const POS_W = { GK: 0, DF: 0.3, MF: 1.1, FW: 3.4 };

export function strengthOf(team) {
  const r = teamRating(team);
  const xi = startersOf(team).map((p) => {
    const sh = typeof p.shooting === 'number' ? p.shooting : 5, hd = typeof p.heading === 'number' ? p.heading : 5;
    return { id: p.id, num: p.num, pos: p.pos, w: (POS_W[p.pos] ?? 1) * (sh * sh + (p.pos === 'DF' ? 0.5 * hd * hd : 0)) };
  });
  return { ...r, A: r.att * 0.55 + r.mid * 0.45, D: r.def * 0.6 + r.mid * 0.25 + r.gk * 0.15, xi };
}
export function leagueNorm(list) {
  const n = list.length || 1;
  let A = 0, D = 0, vA = 0, vD = 0;
  for (const s of list) { A += s.A; D += s.D; }
  A /= n; D /= n;
  for (const s of list) { vA += (s.A - A) * (s.A - A); vD += (s.D - D) * (s.D - D); }
  // spreads floored: a league of near-equal clubs must not blow tiny gaps up
  return { A, D, sA: Math.max(QS.sdMin, Math.sqrt(vA / n)), sD: Math.max(QS.sdMin, Math.sqrt(vD / n)) };
}
/** CPU approach: a clear favourite attacks, a clear underdog sits deep. */
export function tacticFor(own, opp, home) {
  const d = own.ovr - opp.ovr + (home ? 0.15 : -0.15);
  return d > 0.55 ? 'ATT' : d < -0.55 ? 'DEF' : 'BAL';
}
export function expected(sh, sa, norm, tacH = 'BAL', tacA = 'BAL') {
  const th = Array.isArray(tacH) ? tacH : QS.tac[tacH] || QS.tac.BAL, ta = Array.isArray(tacA) ? tacA : QS.tac[tacA] || QS.tac.BAL;
  const sA = norm.sA || 1, sD = norm.sD || 1;
  const xh = (sh.A - norm.A) / sA - (sa.D - norm.D) / sD, xa = (sa.A - norm.A) / sA - (sh.D - norm.D) / sD;
  const lh = QS.base * exp(QS.k * xh) * QS.home * th[0] * ta[1];
  const la = QS.base * exp(QS.k * xa) * QS.away * ta[0] * th[1];
  return [clamp(lh, QS.min, QS.max), clamp(la, QS.min, QS.max)];
}
/** U67: the user's SIM STYLE with his saved tactic on top (plan = { f, a }, manager/plan.js); no plan = the name. */
export function withPlan(name, plan) {
  if (!plan || !(plan.f > 0) || !(plan.a > 0)) return name;
  const t = QS.tac[name] || QS.tac.BAL;
  return [t[0] * clamp(plan.f, 0.75, 1.3), t[1] * clamp(plan.a, 0.75, 1.3)];
}
function poisson(lambda, h) {
  const L = exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rand(h); } while (p > L && k < 15);
  return k - 1;
}
function pickScorer(xi, h) {
  let tot = 0;
  for (const p of xi) tot += p.w;
  let x = rand(h) * tot;
  for (const p of xi) { x -= p.w; if (x < 0) return p; }
  return xi[xi.length - 1];
}
export function simMatch(seedKey, sh, sa, norm, tacH = 'BAL', tacA = 'BAL') {
  const h = { rngState: seedFrom(seedKey) };
  const [lh, la] = expected(sh, sa, norm, tacH, tacA);
  const s = [poisson(lh, h), poisson(la, h)], g = [];
  for (let side = 0; side < 2; side++) {
    const xi = side ? sa.xi : sh.xi;
    for (let i = 0; i < s[side]; i++) {
      const p = pickScorer(xi, h);
      g.push([side, p.id, 1 + Math.floor(rand(h) * 90)]);
    }
  }
  g.sort((x, y) => x[2] - y[2] || x[0] - y[0]);
  return { s, g };
}
