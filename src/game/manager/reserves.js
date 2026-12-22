// manager/reserves.js — U61: the reserve team of a club (docs/design/MANAGER-M4.md §7).
//
// A player with `res: 1` (data record, people.add record or overlay `res`) belongs to a club but not to its
// first team: world.reservesOf(club), never world.squadOf(club). Reserves do not count for the 26-man cap,
// the wage bill or the foreign limit, are not on the market, play their own league (people.js CPU_MINUTES.res)
// and stay until they are 21 (people.js RESERVES).
//
//   ensureReserves(c, world)        → true when the user's reserves were filled to RESERVES.size (once per career)
//   canPromote(c, world, id)        → { ok } | { ok: false, reason: 'not-yours'|'full'|'foreign'|'over' }
//   promotePlayer(c, world, id)     → the same + { wage, until }: into the first team on a three-year contract
//   canSendDown(c, world, id)       → { ok } | { ok: false, reason: 'not-yours'|'loan'|'age'|'squad'|'gk'|'resfull' }
//   sendDown(c, world, id)          → the same
//   squadOver(c, world)             → how many players the user's first team has over MAX_SQUAD (0 = fine)
//   squadRoles(c, world)            → Map id → 'STARTER' | 'SUB' | 'YOUTH' (the squad screen)
//   reserveText(r)                  → the UI line of a refusal
//
// Overlay only: the caller rebuilds the world (season.js promoteUserPlayer / demoteUserPlayer). Pure, no clock.

import { ageOn, bestXI } from './squad.js';
import { wageDemand } from './contracts.js';
import { MAX_SQUAD, registerContext, registerWith, canLeave } from './transfer.js';
import { RESERVES, reserveIntake } from './people.js';

export const ROLE_ORDER = Object.freeze(['STARTER', 'SUB', 'YOUTH']);
/**
 * The first team's roles: Map id → 'STARTER' (at least half of the league's games: the real season's in the data
 * year, last season's minutes c.prevMin later; without a record, a place in the best XI), 'YOUTH' (20 or under)
 * or 'SUB'.
 */
export function squadRoles(c, world) {
  const sq = world.squadOf(c.user.club), xi = new Set(bestXI(sq).map((p) => p.id)), out = new Map();
  const real = c.year === (world.data?.leagues?.year ?? world.year ?? 1990);
  // a man whose games the source does not give, in a club where it does: one of the 11 best is a starter
  const top = real && sq.some((p) => p.apps > 0) ? new Set(sq.slice().sort((a, b) => b.ovr - a.ovr || (a.id < b.id ? -1 : 1)).slice(0, 11).map((p) => p.id)) : xi;
  for (const p of sq) {
    const home = world.data?.leagues?.leagues?.find((l) => l.clubs.includes(p.loan?.from ?? p.club));
    const games = home ? 2 * (home.clubs.length - 1) : 38;
    const share = real ? (p.apps != null ? p.apps / games : null) : c.prevMin?.[p.id] ?? null;
    const start = share != null ? share >= 0.5 : top.has(p.id);
    out.set(p.id, start ? 'STARTER' : (ageOn(p.birth, c.year) ?? 25) <= 20 ? 'YOUTH' : 'SUB');
  }
  return out;
}

const mine = (c, p) => !!p && p.club === c.user.club && !p.retired && !p.free;

export function ensureReserves(c, world) {
  const people = c.people;
  if (!people || people.rsv) return false;
  people.rsv = 1;
  const id = c.user.club, have = world.reservesOf(id), n = Math.max(0, RESERVES.size - have.length);
  if (!n) return false;
  const xi = bestXI(world.squadOf(id)), level = xi.length ? xi.reduce((s, p) => s + p.ovr, 0) / xi.length : 4;
  people.add.push(...reserveIntake({ clubId: id, club: world.clubById.get(id), year: c.year, seed: c.seed >>> 0, have, n, level, tag: 's' }));
  return true;
}

export function canPromote(c, world, id) {
  const p = world.playerById.get(id);
  if (!mine(c, p) || !p.res) return { ok: false, reason: 'not-yours' };
  return registerWith(registerContext(c, world, c.user.club), p);
}
export function promotePlayer(c, world, id) {
  const r = canPromote(c, world, id);
  if (!r.ok) return r;
  const p = world.playerById.get(id), e = c.people.p[id] || (c.people.p[id] = {});
  const wage = wageDemand(p, { year: c.year, clubRep: world.clubById.get(c.user.club)?.reputation ?? 5 });
  e.res = 0;
  e.k = { until: Math.max(p.contract?.until ?? 0, c.year + 3), wage };
  return { ok: true, wage, until: e.k.until };
}

export function canSendDown(c, world, id) {
  const p = world.playerById.get(id);
  if (!mine(c, p) || p.res) return { ok: false, reason: 'not-yours' };
  if (p.loan) return { ok: false, reason: 'loan' };
  if ((ageOn(p.birth, c.year) ?? 25) > RESERVES.age) return { ok: false, reason: 'age' };
  if (world.reservesOf(c.user.club).length >= RESERVES.max) return { ok: false, reason: 'resfull' };
  return canLeave(world, c.user.club, p);
}
export function sendDown(c, world, id) {
  const r = canSendDown(c, world, id);
  if (!r.ok) return r;
  const e = c.people.p[id] || (c.people.p[id] = {});
  e.res = 1;
  if (c.mkt?.listed?.[id]) delete c.mkt.listed[id];
  if (c.mkt?.inbox) c.mkt.inbox = c.mkt.inbox.filter((b) => b.id !== id);
  return { ok: true };
}

export const squadOver = (c, world) => Math.max(0, world.squadOf(c.user.club).length - MAX_SQUAD);

export function reserveText(r) {
  switch (r?.reason) {
    case 'full': return `THE FIRST TEAM IS FULL (${MAX_SQUAD})`;
    case 'foreign': return 'FOREIGN PLAYER LIMIT REACHED';
    case 'loan': return 'HE IS ON LOAN HERE';
    case 'age': return `RESERVES ARE FOR ${RESERVES.age} AND UNDER`;
    case 'resfull': return `THE RESERVES ARE FULL (${RESERVES.max})`;
    case 'squad': return 'THE SQUAD IS TOO SMALL';
    case 'gk': return 'YOU NEED TWO KEEPERS';
    case 'not-yours': return 'NOT YOUR PLAYER';
    default: return '';
  }
}
