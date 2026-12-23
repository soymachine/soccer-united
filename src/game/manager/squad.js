// manager/squad.js — U18 M2: the manager data (data/manager/<year>/{leagues,clubs,players}.json,
// D-U17-M1-5) as a runtime "world", and a club as a teams.json-shaped team the match engine,
// the SQUAD / TACTIC screens and the cup's condition code all understand. Pure: no DOM, no
// Math.random, no clock.
//
//   const world = indexWorld({ leagues, clubs, players })   // the three parsed files
//   world.leagues / leagueById / clubById / playerById / squadOf(clubId) / reservesOf(clubId)   (U61: `res` players are
//                                      in playerById but in no squad; world.rev = the data revision, leagues.json `rev`)
//   clubCodes(world, reserved?)      → { [clubId]: 'LON' }  unique 3-letter codes (HUD, saved tactics)
//   buildTeam(world, clubId, code)   → { code, name, short, kits, gk, formation '4-4-2', players:[...] } (memoised)
//   playerOvr(p) / teamOvr(team)     → 1..10 position-weighted rating / the XI's teamRating().ovr
//   ageOn(birth, year)               → age on 1 Sep of `year`
//
// Shirt numbers are fixed by the data (the best 4-4-2 XI gets 1..11, the bench 12.. by line
// and rating), so a career stores only player ids and numbers stay the same every match.

import { teamRating, asciiName } from '../cup.js';

export const ATTR_KEYS = Object.freeze(['speed', 'shooting', 'passing', 'tackling', 'keeping', 'endurance', 'positioning', 'vision', 'heading', 'dribbling']);
/** 4-4-2 slots (createMatch order) → classic shirt numbers. */
const SLOTS = Object.freeze([
  ['GK', 'GK', 1], ['DF', 'RB', 2], ['DF', 'CB', 4], ['DF', 'CB', 5], ['DF', 'LB', 3],
  ['MF', 'RM', 7], ['MF', 'CM', 6], ['MF', 'CM', 8], ['MF', 'LM', 11], ['FW', 'ST', 9], ['FW', 'ST', 10],
]);
const LINE = { GK: 0, DF: 1, MF: 2, FW: 3 };
/** Goalkeeper shirts tried in order (the one farthest from both outfield shirts wins). */
const GK_SHIRTS = ['#404040', '#30A030', '#F0E000', '#2050C0', '#F08000', '#A0A0A0'];

const a = (p, k) => (typeof p[k] === 'number' ? p[k] : 5);
/** Position-weighted overall (1..10), the cup's teamRating line formulas for one player. */
export function playerOvr(p) {
  switch (p.pos) {
    case 'GK': return 0.7 * a(p, 'keeping') + 0.3 * a(p, 'positioning');
    case 'DF': return 0.4 * a(p, 'tackling') + 0.3 * a(p, 'positioning') + 0.15 * a(p, 'heading') + 0.15 * a(p, 'speed');
    case 'FW': return 0.4 * a(p, 'shooting') + 0.25 * a(p, 'dribbling') + 0.2 * a(p, 'speed') + 0.15 * a(p, 'heading');
    default: return 0.35 * a(p, 'passing') + 0.25 * a(p, 'vision') + 0.15 * a(p, 'dribbling') + 0.1 * a(p, 'tackling') + 0.15 * a(p, 'endurance');
  }
}
export function teamOvr(team) { return teamRating(team).ovr; }

/** Age on 1 September of `year` from 'YYYY-MM-DD' (null when unknown). */
export function ageOn(birth, year) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birth || '');
  if (!m) return null;
  const y = +m[1], mo = +m[2];
  return year - y - (mo >= 9 ? 1 : 0);
}

/** Index the three data files. attrs arrays are expanded into named fields once. */
export function indexWorld(data) {
  const L = data.leagues, C = data.clubs, P = data.players;
  const keys = P.attrs || ATTR_KEYS;
  const leagues = (L.leagues || []).map((l) => ({ ...l, clubs: l.clubs.slice() }));
  const leagueById = new Map(leagues.map((l) => [l.id, l]));
  const clubById = new Map((C.clubs || []).map((c) => [c.id, c]));
  const playerById = new Map(), squads = new Map(), reserves = new Map();
  for (const raw of P.players || []) {
    const p = { ...raw };
    keys.forEach((k, i) => { p[k] = raw.attrs?.[i] ?? 5; });
    p.ovr = playerOvr(p);
    playerById.set(p.id, p);
    const by = p.res ? reserves : squads;
    if (!by.has(p.club)) by.set(p.club, []);
    by.get(p.club).push(p);
  }
  return {
    year: L.year ?? P.year ?? 1990, season: L.season || `${L.year}-${String((L.year + 1) % 100).padStart(2, '0')}`,
    rev: L.rev ?? 1,
    leagues, leagueById, clubById, playerById,
    squadOf: (id) => squads.get(id) || [],
    reservesOf: (id) => reserves.get(id) || [],
    cache: { teams: new Map() },
  };
}

// ---------------------------------------------------------------------------
// Club codes (3 letters; the HUD shows them, saved tactics are keyed by them)
// ---------------------------------------------------------------------------
function codeCandidates(name) {
  const words = asciiName(name).replace(/[^A-Z ]/g, '').split(' ').filter(Boolean);
  const w0 = words[0] || 'CLB', w1 = words[1] || '', rest = w0.slice(1);
  const out = [w0.slice(0, 3)];
  if (w1) out.push(w0[0] + w1.slice(0, 2), w0.slice(0, 2) + w1[0], w0[0] + w1[0] + (w1[1] || 'X'));
  const cons = rest.replace(/[AEIOU]/g, '');
  if (cons.length >= 2) out.push(w0[0] + cons.slice(0, 2));
  for (let i = 1; i < rest.length; i++) for (let j = i + 1; j < rest.length + 1; j++) out.push(w0[0] + rest[i - 1] + (rest[j - 1] || ''));
  return out.filter((c) => c.length === 3);
}
/**
 * Unique 3-letter codes for every club (first divisions first, data order: the big clubs get
 * the plain ones). `reserved` = codes to avoid (the national teams of data/teams.json).
 */
export function clubCodes(world, reserved = []) {
  const used = new Set(reserved), out = {};
  const order = world.leagues.slice().sort((x, y) => x.tier - y.tier);
  for (const l of order) for (const id of l.clubs) {
    const c = world.clubById.get(id);
    let code = codeCandidates(c?.short || c?.name || id).find((k) => !used.has(k));
    for (let n = 0; !code; n++) { const k = `${(c?.short || 'C')[0]}${String(n).padStart(2, '0')}`.toUpperCase(); if (!used.has(k)) code = k; }
    used.add(code); out[id] = code;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Club → team (teams.json shape)
// ---------------------------------------------------------------------------
const hex = (s) => { const v = parseInt(String(s || '#000000').slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
const dist = (x, y) => { const p = hex(x), q = hex(y); return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]); };
function keeperKit(kits) {
  const outs = [kits.home?.shirt, kits.home?.shorts, kits.away?.shirt].filter(Boolean);
  let best = GK_SHIRTS[0], bs = -1;
  for (const s of GK_SHIRTS) { const d = Math.min(...outs.map((o) => dist(s, o))); if (d > bs) { bs = d; best = s; } }
  return { shirt: best, q12: best, shorts: '#000000', socks: best, src: 'manager' };
}

/**
 * The best 4-4-2 XI of a list of players (expanded records), `skip` = ids not available.
 * Returns 11 players in slot order (GK, RB, CB, CB, LB, RM, CM, CM, LM, ST, ST); short lines
 * are filled from the nearest line (never a keeper outfield, an outfielder in goal only if
 * there is no keeper at all).
 */
export function bestXI(players, skip = null, rate = (p) => p.ovr) {
  const free = players.filter((p) => !skip?.has(p.id));
  const by = (pos) => free.filter((p) => p.pos === pos).sort((x, y) => rate(y) - rate(x) || (x.id < y.id ? -1 : 1));
  const used = new Set();
  const take = (pos, n, alt) => {
    const out = [];
    for (const list of [by(pos), ...alt.map(by)]) for (const p of list) { if (out.length >= n) break; if (!used.has(p.id)) { used.add(p.id); out.push(p); } }
    return out;
  };
  const gk = take('GK', 1, ['DF', 'MF', 'FW']);
  const df = take('DF', 4, ['MF', 'FW']), mf = take('MF', 4, ['DF', 'FW']), fw = take('FW', 2, ['MF', 'DF']);
  // full-backs: a left-footed defender plays LB; the two best in the air + tackling are the CBs
  const cbScore = (p) => a(p, 'heading') + a(p, 'tackling') + 0.5 * a(p, 'positioning') - 0.3 * a(p, 'speed');
  const dfs = df.slice().sort((x, y) => cbScore(y) - cbScore(x) || (x.id < y.id ? -1 : 1));
  const cbs = dfs.slice(0, 2), fbs = dfs.slice(2);
  fbs.sort((x, y) => (x.foot === 'L' ? 1 : 0) - (y.foot === 'L' ? 1 : 0));   // RB first, LB (left foot) second
  const wide = (p) => a(p, 'speed') + a(p, 'dribbling') - 0.5 * a(p, 'tackling');
  const mfs = mf.slice().sort((x, y) => wide(y) - wide(x) || (x.id < y.id ? -1 : 1));
  const wings = mfs.slice(0, 2).sort((x, y) => (x.foot === 'L' ? 1 : 0) - (y.foot === 'L' ? 1 : 0)), cms = mfs.slice(2);
  return [gk[0], fbs[0], cbs[0], cbs[1], fbs[1], wings[0], cms[0], cms[1], wings[1], fw[0], fw[1]].filter(Boolean);
}

/** Expanded player → teams.json player record (num, names, stats, look; plus mgr id/age). */
function teamPlayer(p, num, slot, year) {
  const rec = {
    num, id: p.id, name: p.name, short: p.short, ...(p.shortAscii ? { shortAscii: p.shortAscii } : {}),
    pos: p.pos, role: slot ? slot[1] : p.pos === 'GK' ? 'GK' : p.pos === 'DF' ? 'CB' : p.pos === 'MF' ? 'CM' : 'ST',
    starter: !!slot, look: p.look || { skin: 1, hairColor: 'brown', hairStyle: 'short', height: 1, facialHair: false },
    age: ageOn(p.birth, year), nat: p.nat, ...(p.src === 'gen' ? { gen: true } : {}),
  };
  for (const k of ATTR_KEYS) rec[k] = p[k];
  return rec;
}

/** A club as a teams.json team (memoised per world + code). */
export function buildTeam(world, clubId, code) {
  const key = `${clubId}:${code}`;
  const hit = world.cache.teams.get(key);
  if (hit) return hit;
  const c = world.clubById.get(clubId);
  const squad = world.squadOf(clubId);
  // U82: the numbers of the season's start (p.n0, manager/training.js): a man who improves keeps his shirt
  const view = squad.map((p) => { if (!p.n0) return p; const q = { ...p }; ATTR_KEYS.forEach((k, i) => { q[k] = p.n0[i] / 10; }); q.ovr = playerOvr(q); return q; }), real = new Map(squad.map((p) => [p.id, p]));
  const xi = bestXI(view).map((p) => real.get(p.id));
  const inXI = new Set(xi.map((p) => p.id));
  const players = xi.map((p, k) => teamPlayer(p, SLOTS[k][2], SLOTS[k], world.year));
  const bench = view.filter((p) => !inXI.has(p.id))
    .sort((x, y) => LINE[x.pos] - LINE[y.pos] || y.ovr - x.ovr || (x.id < y.id ? -1 : 1)).map((p) => real.get(p.id));
  bench.forEach((p, i) => players.push(teamPlayer(p, 12 + i, null, world.year)));
  const kits = { home: { ...c.kits.home }, away: { ...(c.kits.away || c.kits.home) } };
  const team = {
    code, name: c.name, short: asciiName(c.short || c.name), tier: c.reputation >= 8 ? 1 : c.reputation >= 5 ? 2 : 3,
    region: 'EUR', club: clubId, league: c.league, country: c.country, reputation: c.reputation,
    kits, gk: keeperKit(kits), formation: '4-4-2', players,
  };
  world.cache.teams.set(key, team);
  return team;
}
