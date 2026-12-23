// feats.js — U80: ACHIEVEMENTS. What you have done, kept in this browser (localStorage 'su.feats' = { id: day }).
// Two sources: a match as a human against the computer (createMatchFeats) the manager's career (careerFeats) and the player's (proFeats, U81).
// Pure but for the storage passed in; nothing here feeds the sim.

export const FEATS = Object.freeze([
  // [id, title, how, section]
  ['win', 'FIRST WIN', 'WIN A MATCH AGAINST THE COMPUTER', 'ON THE PITCH'],
  ['five', 'BY FIVE', 'WIN BY FIVE GOALS OR MORE', 'ON THE PITCH'],
  ['clean', 'NOTHING GETS PAST', 'WIN ON HARD WITHOUT CONCEDING', 'ON THE PITCH'],
  ['hat', 'HAT-TRICK', 'THREE GOALS BY ONE PLAYER', 'ON THE PITCH'],
  ['back', 'NEVER GIVE UP', 'WIN AFTER BEING TWO GOALS DOWN', 'ON THE PITCH'],
  ['late', 'AT THE DEATH', 'WIN WITH A GOAL IN THE 88TH MINUTE OR LATER', 'ON THE PITCH'],
  ['direct', 'OVER THE WALL', 'SCORE STRAIGHT FROM A FREE KICK', 'ON THE PITCH'],
  ['ten', 'TEN MEN', 'WIN WITH A PLAYER SENT OFF', 'ON THE PITCH'],
  ['pens', 'NERVES OF STEEL', 'WIN A PENALTY SHOOTOUT', 'ON THE PITCH'],
  ['gold', 'GOLD MEDAL', 'WIN A GOLD MEDAL IN PRACTICE', 'ON THE PITCH'],
  ['golds', 'ALL FOUR', 'GOLD IN THE FOUR CHALLENGES', 'ON THE PITCH'],
  ['league', 'CHAMPIONS', 'WIN A FIRST DIVISION AS A MANAGER', 'MANAGER'],
  ['up', 'GOING UP', 'WIN PROMOTION', 'MANAGER'],
  ['cup', 'SILVERWARE', 'WIN A CUP WITH YOUR CLUB', 'MANAGER'],
  ['double', 'THE DOUBLE', 'LEAGUE AND CUP IN ONE SEASON', 'MANAGER'],
  ['nation', 'NATIONAL HERO', 'WIN A SUMMER TOURNAMENT WITH A COUNTRY', 'MANAGER'],
  ['derby', 'BRAGGING RIGHTS', 'WIN BOTH DERBIES OF A SEASON', 'MANAGER'],
  ['run', 'UNSTOPPABLE', 'FIFTEEN MATCHES UNBEATEN', 'MANAGER'],
  ['hundred', 'A HUNDRED', 'A HUNDRED MATCHES IN CHARGE', 'MANAGER'],
  ['mgr', 'BEST OF ALL', 'BE THE MANAGER OF THE SEASON', 'MANAGER'],
  ['boot', 'SHARPSHOOTER', 'ONE OF YOUR MEN WINS THE GOLDEN BOOT', 'MANAGER'],
  ['boy', 'ONE OF OUR OWN', 'AN ACADEMY BOY PLAYS 20 GAMES IN A SEASON', 'MANAGER'],
  // U81
  ['debut', 'THE DEBUT', 'PLAY YOUR FIRST MATCH', 'PLAYER CAREER'],
  ['move', 'BIG MOVE', 'PLAY FOR ONE OF THE BIGGEST CLUBS', 'PLAYER CAREER'],
  ['capped', 'FOR YOUR COUNTRY', 'WIN YOUR FIRST CAP', 'PLAYER CAREER'],
  ['level', 'WORLD CLASS', 'REACH LEVEL 85', 'PLAYER CAREER'],
  ['medal', 'A MEDAL OF YOUR OWN', 'WIN A TITLE OR A CUP AS A PLAYER', 'PLAYER CAREER'],
  ['star', 'PLAYER OF THE SEASON', 'BE THE BEST OF YOUR LEAGUE', 'PLAYER CAREER'],
  ['games', 'THREE HUNDRED', 'PLAY 300 MATCHES IN ONE CAREER', 'PLAYER CAREER'],
  ['boots', 'HANGING THEM UP', 'END A CAREER AFTER TEN SEASONS', 'PLAYER CAREER'],
]);
const KEY = 'su.feats', IDS = new Set(FEATS.map((f) => f[0]));
export const featName = (id) => FEATS.find((f) => f[0] === id)?.[1] || '';

export function loadFeats(storage = globalThis.localStorage) {
  try { const o = JSON.parse(storage?.getItem(KEY) || '{}'), r = {}; for (const k of Object.keys(o || {})) if (IDS.has(k)) r[k] = 1; return r; } catch { return {}; }
}
/** Marks the ones not had yet → the new ones. */
export function earn(ids, storage = globalThis.localStorage) {
  const have = loadFeats(storage), out = [];
  for (const id of ids) if (IDS.has(id) && !have[id]) { have[id] = 1; out.push(id); }
  if (out.length) try { storage?.setItem(KEY, JSON.stringify(have)); } catch { /* private mode */ }
  return out;
}

/**
 * What the human side `team` does in a match against the computer. update(events, state, minute) every tick, done(state,
 * result) at the end → ids. `result` = rules.js matchResult.
 */
export function createMatchFeats({ team = 0, level = 'normal' } = {}) {
  const goals = new Map();
  let down = 0, last = null, kick = null, direct = false, phase = '';
  return {
    update(events, state, minute) {
      for (let i = 0; events && i < events.length; i++) {
        const e = events[i];
        if (e.kind === 'kick') kick = { by: e.by, fk: phase === 'freekick' };
        if (e.kind !== 'goal') continue;
        const them = state.score[1 - team] - state.score[team];
        if (them > down) down = them;
        last = { team: e.team, minute };
        if (e.team !== team || e.own) continue;
        const p = state.players[e.scorer];
        if (p) { const k = p.num; goals.set(k, (goals.get(k) || 0) + 1); }
        if (kick && kick.fk && kick.by === e.scorer) direct = true;
      }
      phase = state.phase;
    },
    done(state, result) {
      const s = result?.score || state.score, us = s[team], it = s[1 - team], win = us > it || result?.winner === team, out = [];
      if ([...goals.values()].some((g) => g >= 3)) out.push('hat');
      if (direct) out.push('direct');
      if (!win) return out;
      out.push('win');
      if (us - it >= 5) out.push('five');
      if (it === 0 && level === 'hard') out.push('clean');
      if (down >= 2) out.push('back');
      if (us - it === 1 && last && last.team === team && last.minute >= 88) out.push('late');
      if (state.players.some((p) => p.team === team && p.sentOff)) out.push('ten');
      if (result?.pens) out.push('pens');
      return out;
    },
  };
}
export const practiceFeats = (medals) => { const g = medals.filter((m) => m === 3).length; return g >= 4 ? ['gold', 'golds'] : g ? ['gold'] : []; };

/** What the manager's career shows now → ids (asked after every match; earn() keeps the new ones). */
export function careerFeats(c, world) {
  const out = [], U = c.user.club, me = c.summary?.user, h = c.hist, cups = (c.cups?.list || []).filter((x) => x.win === U).length;
  if (h) {
    if (h.mg[0] >= 100) out.push('hundred');
    if (h.rec?.run?.[1] >= 15) out.push('run');
  }
  if (cups) out.push('cup');
  if ((c.nat?.log || []).some((l) => l.far === 4)) out.push('nation');
  const der = Object.values(derbyWins(c)); if (der.some((n) => n >= 2)) out.push('derby');
  if (me && c.finished) {
    const first = world.leagueById.get(c.user.league)?.tier === 1;
    if (me.champion && first) out.push('league');
    if (me.champion && first && cups) out.push('double');
    if (me.promoted) out.push('up');
    if (c.awards?.mgr?.club === U) out.push('mgr');
    if (c.awards?.boot?.club === U) out.push('boot');
  }
  for (const [id, m] of Object.entries(c.min || {})) if (m >= 20 && /^y\d{4}-/.test(id)) { out.push('boy'); break; }
  return out;
}
/** What a player's career shows now (manager/pro.js) → ids. */
const PERSONAL = new Set(['GOLDEN BOOT', 'PLAYER OF THE SEASON', 'YOUNG PLAYER OF THE SEASON', 'TEAM OF THE SEASON']);
export function proFeats(c, world) {
  const P = c.pro, out = [], p = world.playerById.get(P.id);
  if (P.tot[0] > 0) out.push('debut');
  if (P.s.ap > 0 && (world.clubById.get(c.user.club)?.reputation || 0) >= 9) out.push('move');
  if (P.caps[0] > 0) out.push('capped');
  if (p && Math.round(p.ovr * 10) >= 85) out.push('level');
  if (P.hon.some(([, t]) => !PERSONAL.has(t))) out.push('medal');
  if (P.hon.some(([, t]) => t === 'PLAYER OF THE SEASON')) out.push('star');
  if (P.tot[0] >= 300) out.push('games');
  if (P.end && P.hist.length >= 10) out.push('boots');
  return out;
}
function derbyWins(c) {
  const U = c.user.club, n = {}, riv = new Set(Object.keys(c.hist?.d || {})), l = (c.leagues || []).find((x) => x.id === c.user.league);
  if (l) l.rounds.forEach((r, i) => r.forEach(([a, b], k) => {
    const res = l.res[i]?.[k], h = l.clubs[a], v = l.clubs[b], me = h === U ? 0 : v === U ? 1 : -1;
    if (!res || me < 0) return;
    const o = me ? h : v;
    if (riv.has(o) && res.s[me] > res.s[1 - me]) n[o] = (n[o] || 0) + 1;
  }));
  return n;
}
