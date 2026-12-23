// manager/season.js — U18 M2: the manager season loop (MANAGER mode). Pure and deterministic:
// no DOM, no Math.random, no clock. A career is plain JSON (serializeCareer / loadCareer);
// the player data is NOT copied in (players.json is 2 MB): fixtures, results and scorers refer
// to club and player ids, and the runtime `world` (manager/squad.js indexWorld) is rebuilt
// from the data files when a career is loaded.
//
//   const c = createCareer(world, { clubId, seed, reserved? })   // reserved: codes to avoid (national teams)
//   nextUserFixture(c)              → { id, league, round, k, home, away, homeCode, awayCode, userSide, week, cond } | null
//   userTeam(c, world) / clubTeam(c, world, clubId) → teams.json-shaped team (user's with its condition applied)
//   recordUserResult(c, world, { score:[h,a], scorers:[{ team, num, minute, own? }], played? })
//                                   → the user's fixture in; the rest of the week simulated; news; maybe season end
//   simulateUserMatch(c, world, { lineup?, plan? })  → the quick engine plays the user's fixture too
//   leagueTable(c, world, leagueId) → rows sorted [{ club, code, name, p, w, d, l, gf, ga, gd, pts }]
//   topScorers(c, world, leagueId, n) → [{ id, name, club, code, goals }]
//   roundOf(c, leagueId, r)         → [{ home, away, res }]
//   seasonSummary(c, world)         → (after the last week) champions, promoted, relegated, the user's finish
//   nextSeason(c, world, data?)     → a new career for the next season (promotion / relegation applied;
//                                     with `data`, the M3 player pass: ageing, contracts, retirements, youth)
//   advanceSeason(c, world, data)   → { career, world } (the same, plus the new season's career world)
//   serializeCareer(c) / loadCareer(jsonOrObj) → string / career | null   (v1 saves are upgraded to v2)
//
// U19 M3 (career v2, docs/design/MANAGER-M3.md §7): c.people (people.js overlay), c.fin (finance.js),
// c.board (board.js), c.min (league minutes of the user's players by id, for the season-end pass),
// c.report (the last player pass, after NEXT SEASON). The career's world is careerWorld(data, c.people)
// — `worldFor(c, data)`; `prepareCareer(c, data)` also finishes a v1 → v2 upgrade (fin / board need
// the world). Sacked (c.board.sacked) = the career is over: the season is played out by the quick
// engine, no more fixtures, results, releases, renewals or seasons.
//   releaseUserPlayer(c, world, data, id) / renewUserPlayer(c, world, data, id, { wage, years })
//                                   → contracts.js result + { world } (the rebuilt world when it changed)
//
// U20 M4 (career v3, docs/design/MANAGER-M4.md §5): the transfer market runs inside the season when
// the world carries its data (people.js careerWorld; refreshWorld rebuilds that SAME object in place).
// c.mkt (transfer.js marketState) is fresh every season. advanceSeason runs the CPU's summer opening
// (not in the first career season); every user fixture runs the CPU's window weeks passed since
// c.mkt.last (cpu-market.js), the CPU bids for the user's players and the market housekeeping.
// The user's deals go through these wrappers (they rebuild the world in place, move c.cond to the new
// shirt numbers and return { oldTeam, newTeam } so the UI can move its saved lineup — remapLineup):
//   hasMarket(c, world)                     → true when the market runs (world.data, not sacked)
//   { market: false } on simulateUserMatch / recordUserResult / advanceSeason: no CPU market (tools that
//                                             drive cpu-market.js by hand, e.g. tools/qa/u20-cpu-measure.mjs)
//   marketTick(c, world)                    → { weeks, moves, bids, news } (finishUserFixture calls it)
//   bidUserFee(c, world, id, fee)           → market.js bidFee
//   signUserTerms(c, world, id, offer)      → market.js offerTerms (+ world refreshed, cond remapped, news)
//   loanUserIn(c, world, id, fee)           → market.js bidLoan (same)
//   answerUserBid(c, world, index, action)  → cpu-market.js answerBid (same on a sale)
//   listUserPlayer(c, world, id, mode)      → mode 0 off, 1 transfer list, 2 loan list
//   userLoanedOut(c, world) / expiringPlayers(c, world) → player records
//   refreshUserSquad(c, world, oldTeam)     → { oldTeam, newTeam } (the shared squad-change helper)
// Saves are v3: JSON of pack.js packCareer (v1 / v2 still load).
//
// Points: 2 for a win in 1990–91 everywhere except England (3), from leagues.json winPoints; U21: 3 from
// 1994–95 in Italy / France and 1995–96 in Spain / Germany (events.js rulesFor; people.js applyPeople
// writes the season's value into the world's league records, so board / finance / screens follow).
//
// U21 historical rules (events.js): matchRules(c, world?) → { maxSubs, backPass } for the user's
// fixtures this season; NEXT SEASON adds one news line per rule that starts that year and the
// pre-season report's `rules` (the same lines).
// Table order: points, goal difference, goals for, wins, then name (D-U18-M2-3).

import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp } from '../../engine/math/dmath.js';
import { pickConditions } from '../conditions.js';
import { asciiName, applyCupCondition, ensureCond, serveBan, redNews } from '../cup.js';
import { buildTeam, clubCodes, bestXI, playerOvr } from './squad.js';
import { doubleRoundRobin, calendarWeeks } from './fixtures.js';
import { strengthOf, leagueNorm, tacticFor, simMatch, withPlan, TACTICS } from './quicksim.js';
import { emptyPeople, careerWorld, refreshWorld, seasonEndPeople, remapByNumber } from './people.js';
import { releasePlayer, offerRenewal } from './contracts.js';
import { attendance, initFinance, matchdayLedger, seasonIncome, seasonEndLedger, book, fmtMoney } from './finance.js';
import { windowAt, marketState, MAX_SQUAD, MKT, canRegister, kittyOf, debitKitty, executeTransfer, termsNeed } from './transfer.js';
import { ABROAD, ABROAD_CODE, abroadFee, comingHome } from './prospects.js';   // U91
import { ensureReserves, promotePlayer, sendDown, squadOver } from './reserves.js';
import { bidFee, offerTerms, bidLoan, listPlayer, loanOut, marketHousekeeping } from './market.js';
import { cpuMarketWeek, cpuSummerOpening, cpuBidsForUser, answerBid, pruneInbox } from './cpu-market.js';
import { packCareer, unpackCareer, isPacked } from './pack.js';
import { rulesFor, eventsAt, newsFor } from './events.js';
import { homeGate, ensureBiz, newSeasonBiz, bizLedger, bizAfterMatch, bizSeasonEnd, ownersShare, nextReputation, openEuro } from './business.js';
import { nextRecord, euroRound } from './boards.js';   // U67
import { newCups, dueTie, simTie, settle, advanceCups, cupWinner, roundName, cupRep, CUPS, stageOf, decides, aggOf, howOf, prizeOf, groupTable, groupOut } from './cups.js';   // U64, U65
import { simRatings, manOf } from '../ratings.js';   // U65
import { perfOf, writeLog } from './curve.js';
import { ensurePress, pressAfterMatch } from './press.js';
import { jobOffers, repAfter, managerRep } from './jobs.js';
import { derbyOf } from './rivals.js';   // U77
import { ensureHistory, historyAfterMatch, historyDeal, historySeason, historyNewSeason } from './history.js';   // U77
import { nationClub, ensureNations, nationsAfterRound, newNatCup, advanceNat, calledUp, NAT, cupTitle } from './nations.js';   // U77
import { condFactors, moraleOf, moraleBump, moraleForm, growFactor, focusGain, youthLift, staffWages, staffAfterMatch, ensureStaff, newSeasonStaff, raiseLevel, answerTalk } from './staff.js';   // U63
import { sharpen, restFat, weekFat, trainWeek, seasonTraining } from './training.js';   // U82
import { ATTRS } from './names.js';
import { ensureScouts, newSeasonScouts, scoutsAfterMatch, scoutWages, signBoy } from './scouts.js';
import { giveAwards, awardRep } from './awards.js';   // U80
import { dealsAfterMatch, dealsMoves, dealsNewSeason } from './deals.js';   // U79
import { initBoard, boardAfterMatch, boardSeasonEnd, goalLine, goalTextFor, GOAL_TEXT, VERDICT_TEXT } from './board.js';

export const CAREER_VERSION = 3;   // U20 M4: packed saves (pack.js)
export const CAREER_KIND = 'su-manager';

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------
/**
 * New career. `comp` (optional) = { [leagueId]: [clubIds] } for a later season (promotion /
 * relegation applied); default = the data's leagues. `year` defaults to the data year.
 */
export function createCareer(world, { clubId, seed = 1, reserved = [], comp = null, year = null, codes = null, history = null, people = null, finFrom = null, boardFrom = null, biz = null }) {
  seed >>>= 0;
  const y = year ?? world.year;
  const h = { rngState: seedFrom(`${seed}:${y}:fixtures`) };
  const leagues = world.leagues.map((l) => {
    const clubs = (comp?.[l.id] || l.clubs).slice();
    const rounds = doubleRoundRobin(clubs.length, h);
    return { id: l.id, clubs, rounds, res: rounds.map((r) => r.map(() => null)) };
  });
  const G = Math.max(...leagues.map((l) => l.rounds.length));
  for (const l of leagues) l.weeks = calendarWeeks(l.rounds.length, G);
  const ul = leagues.find((l) => l.clubs.includes(clubId));
  if (!ul) throw new Error(`club ${clubId} is in no league`);
  const c = {
    kind: CAREER_KIND, v: CAREER_VERSION, dv: world.rev ?? 1, dataYear: world.year, year: y, seed,
    season: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    user: { club: clubId, league: ul.id, tactic: 'BAL' },
    codes: codes || clubCodes(world, reserved),
    G, week: 0, md: 0, leagues, cond: {}, news: [], finished: false,
    ...(history ? { history } : {}),
    people: people || emptyPeople(), min: {},
    ...(biz ? { biz } : {}),   // U62: the business (business.js), before the budgets
  };
  // U19 M3: money and the board (finance.js / board.js); the board's goal is the M2 rule with
  // 'safe' for the weaker half of a second division (D-U19-F-4)
  initFinance(c, world, { carryFrom: finFrom });
  initBoard(c, world, { carryFrom: boardFrom });
  c.user.goal = c.board.goal;
  marketState(c);   // U20 M4: a fresh market every season (c.mkt.y = c.year)
  pushNews(c, `WELCOME TO ${clubName(world, clubId)} - ${c.season} SEASON`);
  pushNews(c, `THE BOARD EXPECTS: ${goalTextFor(c.user.goal, world.leagueById.get(c.user.league))}`);
  pushNews(c, `WAGE BUDGET ${fmtMoney(c.fin.budget.wage)} A MONTH - BALANCE ${fmtMoney(c.fin.bal)}`);
  if (world.data) pushNews(c, `TRANSFER WINDOW OPEN - BUDGET ${fmtMoney(c.fin.budget.transfer)}`);
  return c;
}

/** U81: a player career has no board, no money of the club and no messages for a manager. */
export function asPlayer(c) { delete c.fin; delete c.board; delete c.biz; c.news = []; return c; }

/** The board's goal as text (`ld` = the league record: a second division's 'safe' is the bottom three). */
export function goalText(goal, ld = null) { return ld ? goalTextFor(goal, ld) : GOAL_TEXT[goal] || ''; }
/** True once the board has sacked the manager: the career is over. */
export const isSacked = (c) => !!c?.board?.sacked;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
export const leagueOf = (c, id) => c.leagues.find((l) => l.id === id);
export const clubName = (world, id) => asciiName((world.clubById.get(id) || nationClub(id))?.name || id);   // U77: 'nt:ENG'
const fixtureId = (lid, r, k) => `${lid}:${r}:${k}`;
function pushNews(c, text) {
  c.news.unshift({ md: c.md | 0, t: String(text).slice(0, 52) });
  if (c.news.length > 60) c.news.length = 60;
}
export function clubTeam(c, world, clubId) { return buildTeam(world, clubId, c.codes[clubId]); }
/** Runtime strength cache (not serialized): CPU clubs field their best XI every week. */
function strength(c, world, clubId) {
  const key = `${clubId}:${c.codes[clubId]}`;
  let s = world.cache.str?.get(key);
  if (!s) { world.cache.str = world.cache.str || new Map(); s = strengthOf(clubTeam(c, world, clubId)); world.cache.str.set(key, s); }
  return s;
}
function norm(c, world, l) {
  world.cache.norm = world.cache.norm || new Map();
  const key = `${l.id}:${l.clubs.join(',')}`;
  let n = world.cache.norm.get(key);
  if (!n) { n = leagueNorm(l.clubs.map((id) => strength(c, world, id))); world.cache.norm.set(key, n); }
  return n;
}

/** The condition adapter: the cup's form / fatigue / injury code keyed by shirt number (cup.js U15). */
function condCup(c, world) {
  const team = clubTeam(c, world, c.user.club);
  const cup = { seed: c.seed, user: team.code, cond: c.cond, squadNames: {}, teams: { [team.code]: { xi: [] } } };
  for (const p of team.players) cup.squadNames[p.num] = asciiName(p.shortAscii || p.short || p.name);
  ensureCond(cup, team.players.map((p) => p.num));
  return { cup, team };
}
/**
 * The user's club with its condition (form ±1, fatigue, injured players out of the XI: cup.applyCupCondition).
 * Players carry cupForm / cupFat / cupInj like a cup nation's.
 */
export function userTeam(c, world) {
  const { cup, team } = condCup(c, world);
  const tt = c.tt?.men?.length && c.tt.id === nextUserFixture(c)?.id ? new Set(c.tt.men) : null;   // U76: the talk before the match moves the form of a few men
  if (tt) { cup.cond = { ...cup.cond }; for (const p of team.players) if (tt.has(p.id) && cup.cond[p.num]) cup.cond[p.num] = { ...cup.cond[p.num], form: clamp((cup.cond[p.num].form | 0) + c.tt.e, -2, 2) }; }
  if (c.club && c.cond && restFat(c, 1) < 1) { cup.cond = { ...cup.cond }; for (const p of team.players) if (cup.cond[p.num]?.fat) cup.cond[p.num] = { ...cup.cond[p.num], fat: restFat(c, cup.cond[p.num].fat) }; }   // U82
  return applyCupCondition(cup, sharpen(c, team));
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------
/** The user's next fixture (null when the user's league is over): a cup tie that is due (U64: f.cup), else the league's. */
export function nextUserFixture(c) {
  const lf = nextLeagueFixture(c), d = lf && dueTie(c);
  if (!d) return lf;
  const { cup, r, k, tie } = d, id = `cup:${cup.k}:${r}:${k}`;
  return {
    id, cup: cup.k, title: `${cup.name} - ${roundName(cup, r)}`, league: c.user.league, round: lf.round, rounds: lf.rounds, k, cr: r, knockout: decides(cup, r), ...(tie.f ? { firstLeg: tie.f.slice() } : {}),
    home: tie.h, away: tie.a, homeCode: c.codes[tie.h], awayCode: c.codes[tie.a], userSide: tie.h === c.user.club ? 0 : 1, week: lf.week,
    cond: pickConditions(`${c.seed}:${c.year}:${id}:cond`),
  };
}
function nextLeagueFixture(c) {
  const l = leagueOf(c, c.user.league);
  for (let r = 0; r < l.rounds.length; r++) {
    const k = l.rounds[r].findIndex(([x, y]) => l.clubs[x] === c.user.club || l.clubs[y] === c.user.club);
    if (k < 0 || l.res[r][k]) continue;
    const [x, y] = l.rounds[r][k], home = l.clubs[x], away = l.clubs[y];
    const id = fixtureId(l.id, r, k);
    return {
      id, league: l.id, round: r, rounds: l.rounds.length, k, home, away, homeCode: c.codes[home], awayCode: c.codes[away],
      userSide: home === c.user.club ? 0 : 1, week: l.weeks[r],
      cond: pickConditions(`${c.seed}:${c.year}:${id}:cond`),
    };
  }
  return null;
}
/** Rounds of the user's league already played (complete). */
export function playedRounds(c, lid = c.user.league) {
  const l = leagueOf(c, lid);
  let n = 0;
  for (const r of l.res) if (r.every(Boolean)) n++; else break;
  return n;
}

function simFixture(c, world, l, r, k, override = null, plan = null) {
  const [x, y] = l.rounds[r][k], hid = l.clubs[x], aid = l.clubs[y];
  const sh = override?.[hid] || strength(c, world, hid), sa = override?.[aid] || strength(c, world, aid);
  const user = c.user.club;
  const mine = withPlan(c.user.tactic, plan);   // U67
  const tH = hid === user ? mine : tacticFor(sh, sa, true), tA = aid === user ? mine : tacticFor(sa, sh, false);
  return simMatch(`${c.seed}:${c.year}:${fixtureId(l.id, r, k)}`, sh, sa, norm(c, world, l), tH, tA);
}

/** Simulate every unplayed fixture of every league up to week `w` (the user's fixture excluded). */
function playWeeksTo(c, world, w) {
  for (const l of c.leagues) {
    for (let r = 0; r < l.rounds.length && l.weeks[r] <= w; r++) {
      for (let k = 0; k < l.rounds[r].length; k++) {
        if (l.res[r][k]) continue;
        const [x, y] = l.rounds[r][k];
        if (l.clubs[x] === c.user.club || l.clubs[y] === c.user.club) continue;
        l.res[r][k] = simFixture(c, world, l, r, k);
      }
    }
  }
}

/** The user's XI for a simulated match (a valid fit `lineup` of 11 numbers, else the best fit XI). */
function userStrength(c, world, lineup) {
  const t = userTeam(c, world);
  let players = t.players;
  const fit = (p) => !(p.cupInj > 0);
  if (Array.isArray(lineup) && lineup.length === 11) {
    const byNum = new Map(players.map((p) => [p.num, p]));
    const xi = lineup.map((n) => byNum.get(n));
    if (xi.every((p) => p && fit(p))) {
      const set = new Set(lineup);
      players = [...xi.map((p) => ({ ...p, starter: true })), ...players.filter((p) => !set.has(p.num)).map((p) => ({ ...p, starter: false }))];
      return { str: strengthOf({ ...t, players }), xi: lineup.slice() };
    }
  }
  const xi = bestXI(players.filter(fit), null, playerOvr);
  const nums = new Set(xi.map((p) => p.num));
  players = [...xi.map((p) => ({ ...p, starter: true })), ...players.filter((p) => !nums.has(p.num)).map((p) => ({ ...p, starter: false }))];
  return { str: strengthOf({ ...t, players }), xi: xi.map((p) => p.num) };
}

/**
 * Store the user's fixture result (res = { s, g, u? }), update the squad condition, simulate the
 * rest of the week, write the news; when the user's league is over, simulate everything left and
 * finish the season.
 */
/** U62: long in the red, the board lists the two most valuable players it can spare. */
function forcedSales(c, world) {
  if (!hasMarket(c, world)) return;
  const sq = world.squadOf(c.user.club).filter((p) => !p.loan).sort((a, b) => (b.value || 0) - (a.value || 0) || (a.id < b.id ? -1 : 1));
  for (const p of sq.slice(0, 2)) if (!(c.mkt?.listed?.[p.id])) listUserPlayer(c, world, p.id, 1);
}
/** U64: the user's cup tie: result, condition, money, the board, morale; then the rest of the round and the next draw. */
function finishCupTie(c, world, f, res, played) {
  const cup = c.cups.list.find((x) => x.k === f.cup), tie = cup.rounds[f.cr][f.k], U = c.user.club, K = CUPS[f.cup], stage = stageOf(cup, f.cr), final = decides(cup, f.cr);
  tie.r = res;
  const { cup: rec, team } = condCup(c, world), byId = new Map(team.players.map((p) => [p.id, p.num])), idOf = new Map(team.players.map((p) => [p.num, p.id])), goals = new Map();
  for (const g of res.g) if (g[0] === f.userSide && !g[3] && byId.has(g[1])) goals.set(byId.get(g[1]), (goals.get(byId.get(g[1])) || 0) + 1);
  const opp = f.userSide ? f.home : f.away, gf = res.s[f.userSide], ga = res.s[1 - f.userSide], pens = res.p ? ` (${res.p[f.userSide]}-${res.p[1 - f.userSide]} PENS)` : '';
  // U65: a first leg or a group match decides nothing yet: its own result counts for the mood
  const won = final && cupWinner(tie) === U, sign = final ? (won ? 1 : -1) : Math.sign(gf - ga);
  const outIds = new Set(team.players.filter((p) => c.cond[p.num]?.inj > 0).map((p) => p.id));
  const hurt = leagueCondition(c, team, rec.squadNames, `${c.year}:${f.id}`, played, goals, sign);
  countOut(c, outIds);
  const at = f.userSide ? 'AT' : 'V', name = clubName(world, opp);
  if (!final) pushNews(c, `${cup.name}: ${sign > 0 ? 'WIN' : sign < 0 ? 'DEFEAT' : 'DRAW'} ${gf}-${ga} ${at} ${name}${stage.md ? '' : ' (1ST LEG)'}`);
  else if (tie.f) { const g = aggOf(tie), how = howOf(tie) === 'AWAY GOALS' ? ' AWAY GOALS' : pens; pushNews(c, `${cup.name}: ${won ? 'THROUGH' : 'OUT'}, ${g[f.userSide]}-${g[1 - f.userSide]} ON AGGREGATE${how} ${at} ${name}`); }
  else pushNews(c, `${cup.name}: ${won ? 'THROUGH' : 'OUT'} ${gf}-${ga}${pens} ${at} ${name}`);
  for (const n of hurt) pushNews(c, n);
  if (c.fin) {
    const homes = leagueOf(c, c.user.league).rounds.length / 2, one = seasonIncome(c, world).gate / homes;
    const share = !stage || (final && !tie.f) ? CUPS.share * CUPS.gate[Math.min(CUPS.gate.length - 1, stage ? 4 : f.cr)] : f.userSide ? 0 : CUPS.legShare * (stage.md ? 1.1 : 1 + 0.1 * (f.cr >> 1));
    const prize = won ? prizeOf(cup, f.cr) : stage?.md && gf > ga ? CUPS.groupWin : 0;
    book(c, [...(share ? [{ k: 'gate', amt: Math.round(share * one) }] : []), ...(prize ? [{ k: 'prize', amt: prize }] : []), ...(won && f.cup !== 'nat' && euroRound(c) ? [{ k: 'sponsor', amt: euroRound(c) }] : [])]);   // U67: the European partner pays by rounds
  }
  const small = (world.leagueById.get(c.leagues.find((l) => l.clubs.includes(opp)).id)?.tier ?? 1) > (world.leagueById.get(c.user.league)?.tier ?? 1);
  if (c.board) c.board.conf = clamp(c.board.conf + (final ? (won ? K.conf : small ? CUPS.upsetConf : 0) : CUPS.drawConf * sign), 0, 100);
  if (c.club) staffAfterMatch(c, world, { onIds: new Set((played || []).filter((q) => q.frac > 0).map((q) => idOf.get(q.num))), outIds, outcome: sign, cup: true });
  pressAfterMatch(c, { diff: gf - ga, cup: true, out: final && !won });
  runCups(c, world);
  return res;
}
/** U64: the cup rounds due now without the user, their news. */
function runCups(c, world) {
  if (!c.cups) return;
  const U = c.user.club, inGroup = c.cups.list.filter((x) => stageOf(x, x.rounds.length - 1)?.md === 6 && x.groups.some((g) => g.includes(U)));
  const decided = advanceCups(c, world, (id) => strength(c, world, id));
  for (const cup of inGroup) {   // U65: the group stage is over
    if (stageOf(cup, cup.rounds.length - 1).md) continue;
    const i = cup.groups.findIndex((g) => g.includes(U)), pos = groupTable(cup, i).findIndex((r) => r.id === U) + 1, on = pos <= groupOut(cup);
    pushNews(c, `${cup.name}: ${ordinal(pos)} IN GROUP ${'ABCD'[i]} - YOU ARE ${on ? 'THROUGH' : 'OUT'}`);
    if (on && c.fin) book(c, [{ k: 'prize', amt: prizeOf(cup, cup.rounds.length - 2) }, ...(euroRound(c) ? [{ k: 'sponsor', amt: euroRound(c) }] : [])]);
    if (on && c.board) c.board.conf = clamp(c.board.conf + CUPS[cup.k].conf, 0, 100);
  }
  for (const { cup, win } of decided) {
    const mine = win === c.user.club;
    pushNews(c, mine ? `YOU WIN THE ${cup.name}!` : `${clubName(world, win)} WIN THE ${cup.name}`);
    if (mine && c.board) c.board.conf = clamp(c.board.conf + CUPS.winConf, 0, 100);
  }
}
/**
 * U65: the match ratings: kept for the user's last match (c.last, both sides), added to the season of his players
 * (c.rat[id] = [matches, sum in tenths, goals, assists, man of the match]) and felt in the dressing room.
 */
function keepRatings(c, world, f, res, rows, played) {
  if (!rows) {
    const mine = new Set(played.filter((q) => q.frac > 0).map((q) => q.num)), sides = [f.home, f.away].map((id) => {
      const lvl = (p) => ({ id: p.id, num: p.num, pos: p.pos, ovr: world.playerById.get(p.id)?.ovr ?? 5 });
      const xi = id === c.user.club ? clubTeam(c, world, id).players.filter((p) => mine.has(p.num)).map(lvl) : strength(c, world, id).xi.map(lvl);
      return { xi, ovr: xi.reduce((t, p) => t + p.ovr, 0) / Math.max(1, xi.length) };
    });
    rows = simRatings(`${c.seed}:${c.year}:${f.id}`, sides, res);
  }
  const best = manOf(rows);
  c.last = { id: f.id, t: f.cup ? f.title : `MATCHDAY ${f.round + 1}`, h: f.home, a: f.away, s: res.s.slice(), ...(res.p ? { p: res.p.slice() } : {}), r: rows.map((q) => [q.team, q.id, Math.round(10 * q.r), q.g | 0, q.a | 0, q === best ? 1 : 0]) };
  const S = c.rat || (c.rat = {});
  for (const [side, id, r, g, a, m] of c.last.r) {
    if (side !== f.userSide) continue;
    const x = S[id] || (S[id] = [0, 0, 0, 0, 0]);
    x[0]++; x[1] += r; x[2] += g; x[3] += a; x[4] += m;
    if (c.club && (r >= 80 || r < 50)) c.club.mor[id] = Math.round(10 * clamp(moraleOf(c, id) + (r >= 80 ? 1.5 : -1.5), 0, 100)) / 10;
  }
}
/** U65: matches missed through injury (curve.js perfOf). */
function countOut(c, ids) { const o = c.outs || (c.outs = {}); for (const id of ids) o[id] = (o[id] || 0) + 1; }
/** U65: how a player's season went, -1..1. */
export function seasonPerf(c, id) {
  const x = c.rat?.[id], top = c.finished && c.lastPos === 1 ? 1 : 0;
  const titles = top + (c.cups?.list || []).filter((q) => q.win === c.user.club).length;
  return perfOf({ rating: x?.[0] ? x[1] / x[0] / 10 : null, games: x?.[0] || 0, titles, morale: moraleOf(c, id), missed: c.outs?.[id] || 0 });
}
/** U77: the club's memory, what a derby means to the board and the men, the international weeks. */
const DERBY = Object.freeze({ board: 1.5, morale: 2 });
/** U79: transfer money that moves outside the window talks (bonuses, resale shares, later payments). */
function dealMoney(c, amt) {
  if (!c.fin || !amt) return;
  book(c, [{ k: 'transfer', amt }]);
  if (c.fin.budget) c.fin.budget.transfer = Math.max(0, Math.round(c.fin.budget.transfer + (amt > 0 ? MKT.saleShare * amt : amt)));
}
function resaleShares(c, world, moves) {
  for (const s of dealsMoves(c, moves)) { dealMoney(c, s.amt); pushNews(c, `${pName(world, s.id)} SOLD ON: YOUR SHARE IS ${fmtMoney(s.amt)}`); }
}
function afterAll(c, world, f, res, ids, o) {
  for (const b of dealsAfterMatch(c, ids)) { dealMoney(c, -b.amt); pushNews(c, `${pName(world, b.id)}: 20 GAMES, ${fmtMoney(b.amt)} BONUS PAID`); }
  for (const t of historyAfterMatch(c, world, f, res, ids, o)) pushNews(c, t);
  const sign = Math.sign(res.s[f.userSide] - res.s[1 - f.userSide]), derby = derbyOf(f.home, f.away);
  if (derby && sign) {
    if (c.board && !c.board.sacked) c.board.conf = clamp(Math.round(10 * (c.board.conf + DERBY.board * sign)) / 10, 0, 100);
    for (const id of ids) moraleBump(c, id, DERBY.morale * sign);
    pushNews(c, sign > 0 ? `${derby}: BRAGGING RIGHTS ARE YOURS` : `${derby}: A HARD ONE TO SWALLOW`);
  }
  if (f.cup || isSacked(c)) return;
  const r = nationsAfterRound(c, world, f.round + 1, f.rounds, managerRep(c, world));
  if (r.tired.length) {
    const num = new Map(clubTeam(c, world, c.user.club).players.map((p) => [p.id, p.num]));
    for (const id of r.tired) { const cd = c.cond[num.get(id)]; if (!cd) continue; cd.fat = clamp(Math.round(100 * (cd.fat + NAT.fat)) / 100, 0, 1); if (r.hurt.includes(id)) cd.inj = Math.max(cd.inj, 1); moraleBump(c, id, NAT.mor); }
  }
  for (const t of r.news) pushNews(c, t);
}
function finishUserFixture(c, world, f, res, played, market = true, rows = null) {
  keepRatings(c, world, f, res, rows, played);
  // U77: who played and the crowd, before the season moves on
  const nums = new Set((played || []).filter((q) => q.frac > 0).map((q) => q.num)), menIds = clubTeam(c, world, c.user.club).players.filter((p) => nums.has(p.num)).map((p) => p.id);
  const crowd = !f.cup && !f.userSide && c.fin ? (c.biz ? homeGate(c, world, f) : attendance(c, world, f)).att : 0;
  if (f.cup) {
    const out = finishCupTie(c, world, f, res, played), cup = c.cups.list.find((x) => x.k === f.cup), final = f.cr === cup.at.length - 1;
    afterAll(c, world, f, res, menIds, { cupWin: final && cup.win === c.user.club ? cup.name : null, final });
    return out;
  }
  const l = leagueOf(c, f.league);
  l.res[f.round][f.k] = res;
  // condition (fatigue, injuries, form) on shirt numbers, the cup's record shape (applyCupCondition reads it)
  const { cup, team } = condCup(c, world);
  const byId = new Map(team.players.map((p) => [p.id, p.num]));
  const goals = new Map();
  for (const g of res.g) if (g[0] === f.userSide && !g[3] && byId.has(g[1])) goals.set(byId.get(g[1]), (goals.get(byId.get(g[1])) || 0) + 1);
  const gf0 = res.s[f.userSide], ga0 = res.s[1 - f.userSide];
  const outIds = new Set(team.players.filter((p) => c.cond[p.num]?.inj > 0).map((p) => p.id));   // U63: injured before the match
  countOut(c, outIds);
  cup.news = leagueCondition(c, team, cup.squadNames, `${c.year}:${f.id}`, played, goals, gf0 > ga0 ? 1 : gf0 < ga0 ? -1 : 0);
  const win0 = windowAt(c);
  playWeeksTo(c, world, f.week);
  c.week = f.week + 1;
  c.md = (c.md | 0) + 1;
  runCups(c, world);   // U64
  addMinutes(c, team, played);
  // news: the result, the condition lines, the table position
  const opp = f.userSide ? f.home : f.away, gf = res.s[f.userSide], ga = res.s[1 - f.userSide];
  const word = gf > ga ? 'WIN' : gf < ga ? 'DEFEAT' : 'DRAW';
  pushNews(c, `MD ${f.round + 1}: ${word} ${gf}-${ga} ${f.userSide ? 'AT' : 'V'} ${clubName(world, opp)}`);
  for (const n of cup.news || []) pushNews(c, n);
  // U19 M3: the matchday's money (gate at home, TV, commercial, wages, costs), then the board
  if (c.fin) bookMatchday(c, world, f, res);
  let sacked = null;
  const bz = c.biz && c.fin ? bizAfterMatch(c, world, { f, res }) : null;   // U62: sponsors, works, loans, debts
  if (bz) {
    for (const n of bz.news) pushNews(c, n);
    if (bz.sell) forcedSales(c, world);
  }
  if (c.scout) for (const n of scoutsAfterMatch(c, world).news) pushNews(c, n);   // U62
  if (c.club) {   // U63: morale, talks, works
    const idOf = new Map(team.players.map((p) => [p.num, p.id])), onIds = new Set((played || []).filter((q) => q.frac > 0).map((q) => idOf.get(q.num)));
    const r = staffAfterMatch(c, world, { onIds, outIds, outcome: Math.sign(gf - ga) });
    for (const n of r.news) pushNews(c, n);
    const up = trainWeek(c, world, { onIds, outIds, rounds: l.rounds.length }).up;   // U82
    if (up.length) pushNews(c, trainingLine(c, world, 1));
    if (hasMarket(c, world)) for (const id of r.leave) if (!c.mkt?.listed?.[id]) listUserPlayer(c, world, id, 1);
  }
  if (c.board) {
    const b = boardAfterMatch(c, world, { fixture: f, res });
    for (const n of b.news) pushNews(c, n);
    if (bz?.sack && !b.sacked) {
      c.board.sacked = { md: c.md | 0, season: c.season, reason: 'money' };
      pushNews(c, 'YOU HAVE BEEN SACKED: THE CLUB IS BANKRUPT');
    }
    sacked = c.board.sacked || null;
  }
  const pos = leagueTable(c, world, f.league).findIndex((r) => r.club === c.user.club) + 1;
  c.lastPos = pos;
  afterAll(c, world, f, res, menIds, { att: crowd });   // U77
  if (sacked) { c.sackedAt = { pos, pts: leagueTable(c, world, f.league)[pos - 1].pts }; playOutSacked(c, world); }
  else if (!nextLeagueFixture(c)) finishSeason(c, world);
  else {
    if (pos === 1) pushNews(c, `TOP OF THE TABLE AFTER ${f.round + 1} MATCHES`);
    pressAfterMatch(c, { diff: gf - ga });   // U64
    if (!c.pro) expiryReminder(c, world, f);
    // U20 M4: the CPU market of the weeks passed, the window news
    if (market && hasMarket(c, world)) {
      const win1 = windowAt(c);
      if (win0.open && !win1.open) pushNews(c, 'THE TRANSFER WINDOW IS CLOSED');
      if (!win0.open && win1.open) pushNews(c, `THE ${win1.kind === 'winter' ? 'WINTER ' : ''}TRANSFER WINDOW IS OPEN`);
      marketTick(c, world);
    }
  }
  return res;
}

// ---------------------------------------------------------------------------
// U20 M4: the transfer market in the season
// ---------------------------------------------------------------------------
/** The market runs with a career world (world.data: careerWorld) for a manager still in the job. */
export const hasMarket = (c, world) => !!(world?.data && c && !isSacked(c));
/** At most this many CPU transfer lines a tick in the news (cpu-market.js already keeps the notable ones). */
const MKT_NEWS = 3;

/**
 * The CPU market up to the career's current week: cpuMarketWeek for every open window week since
 * c.mkt.last (the world rebuilt in place after a week with moves, so the next week sees them),
 * then the CPU bids for the user's players (on the refreshed world) and the housekeeping (talks of
 * a closed window, expired bids). CPU moves never touch the user's squad. → { weeks, moves, bids, news }
 */
export function marketTick(c, world) {
  const out = { weeks: [], moves: [], bids: [], news: [] };
  if (!hasMarket(c, world) || c.finished) return out;
  const t0 = c.pro ? clubTeam(c, world, c.user.club) : null;   // U81: his club buys and sells too
  const m = marketState(c), now = c.week | 0;
  const cpuNews = [], mine = [];
  for (let w = m.last + 1; w <= now; w++) {
    if (!windowAt({ ...c, week: w }).open) continue;
    const r = cpuMarketWeek(c, world, { week: w });
    out.weeks.push(w);
    if (r.moves.length || r.released.length) refreshWorld(world, c.people, c.year);
    out.moves.push(...r.moves);
    resaleShares(c, world, r.moves);   // U79
    mine.push(...(r.mine || []));
    cpuNews.push(...r.news.slice((r.mine || []).length));
  }
  m.last = Math.max(m.last, now);
  if (t0 && out.moves.length) c.cond = remapByNumber(c.cond, t0, clubTeam(c, world, c.user.club));
  marketHousekeeping(c);
  pruneInbox(c);
  if (windowAt(c).open && !c.pro) {
    const b = cpuBidsForUser(c, world);
    out.bids.push(...b.bids);
    out.news.push(...b.news);
  }
  out.news.unshift(...mine, ...cpuNews.slice(0, MKT_NEWS));
  for (const n of [...out.news].reverse()) pushNews(c, n);   // bids end on top
  return out;
}

/**
 * The shared squad-change step: after a deal / release / sale changed the user's squad in c.people,
 * rebuild the world in place (or from `data` for a world without it) and move the condition records
 * (c.cond, by shirt number) to the new numbers by player id. The UI moves its saved lineup with
 * remapLineup(lineup, oldTeam, newTeam). → { world, oldTeam, newTeam }
 */
export function refreshUserSquad(c, world, oldTeam, data = null) {
  const w2 = world.data ? refreshWorld(world, c.people, c.year) : worldFor(c, data || world.data);
  const newTeam = clubTeam(c, w2, c.user.club);
  c.cond = remapByNumber(c.cond, oldTeam, newTeam);
  return { world: w2, oldTeam, newTeam };
}

const noMarket = (c, world) => (isSacked(c) ? 'over' : !world?.data ? 'nodata' : null);
/** Phase 1: a fee bid for another club's player (market.js bidFee; nothing moves yet). */
export function bidUserFee(c, world, id, fee, how = null) {   // U79: how = { pay, extra } (deals.js)
  const bad = noMarket(c, world);
  return bad ? { ok: false, reason: bad, talksLeft: 0 } : bidFee(c, world, id, fee, how);
}
/** Phase 2 (or a free agent): personal terms; a signing rebuilds the world and remaps the squad records. */
export function signUserTerms(c, world, id, offer) {
  const bad = noMarket(c, world);
  if (bad) return { ok: false, reason: bad, talksLeft: 0 };
  const oldTeam = clubTeam(c, world, c.user.club), p = world.playerById.get(id);
  const from = p?.club ?? null;
  const r = offerTerms(c, world, id, offer);
  if (!r.ok) return r;
  const sq = refreshUserSquad(c, world, oldTeam), rec = historyDeal(c, 'in', pName(world, id), r.fee);   // U77
  pushNews(c, from ? `${pName(world, id)} SIGNS FROM ${clubName(world, from)} FOR ${fmtMoney(r.fee)}` : `${pName(world, id)} SIGNS ON A FREE TRANSFER`);
  if (rec) pushNews(c, rec);
  return { ...r, ...sq };
}
/** A loan in (market.js bidLoan); an agreed loan rebuilds the world and remaps the squad records. */
export function loanUserIn(c, world, id, fee = null) {
  const bad = noMarket(c, world);
  if (bad) return { ok: false, reason: bad, talksLeft: 0 };
  const oldTeam = clubTeam(c, world, c.user.club), from = world.playerById.get(id)?.club;
  const r = bidLoan(c, world, id, { fee });
  if (!r.ok) return r;
  const sq = refreshUserSquad(c, world, oldTeam);
  pushNews(c, `${pName(world, id)} JOINS ON LOAN FROM ${clubName(world, from)}`);
  return { ...r, ...sq };
}
/** The user's answer to a CPU bid (cpu-market.js answerBid); a sale / loan out rebuilds the world. */
export function answerUserBid(c, world, index, action, how = 0) {
  const bad = noMarket(c, world);
  if (bad) return { ok: false, reason: bad };
  const oldTeam = clubTeam(c, world, c.user.club);
  const r = answerBid(c, world, index, action, how);
  if (!r.ok || action !== 'accept') return r;
  const b = r.bid, name = pName(world, b.id);
  const sq = refreshUserSquad(c, world, oldTeam);
  pushNews(c, b.loan ? `${name} GOES ON LOAN TO ${clubName(world, b.from)}` : `${name} SOLD TO ${clubName(world, b.from)} FOR ${fmtMoney(r.fee)}`);
  const rec = b.loan ? null : historyDeal(c, 'out', name, r.fee);   // U77
  if (rec) pushNews(c, rec);
  return { ...r, ...sq };
}
/** U61: a reserve into the first team / a young player to the reserves; the world and the squad records follow. */
function reserveMove(c, world, id, fn, text) {
  if (isSacked(c)) return { ok: false, reason: 'over' };
  const oldTeam = clubTeam(c, world, c.user.club);
  const r = fn(c, world, id);
  if (!r.ok) return r;
  const sq = refreshUserSquad(c, world, oldTeam);
  pushNews(c, `${pName(world, id)} ${text}`);
  return { ...r, ...sq };
}
export const promoteUserPlayer = (c, world, id) => reserveMove(c, world, id, promotePlayer, 'JOINS THE FIRST TEAM');
export const demoteUserPlayer = (c, world, id) => reserveMove(c, world, id, sendDown, 'MOVES TO THE RESERVES');
/** The user's player on the transfer list (mode 1), the loan list (2) or neither (0). */
/** U63: improve the training ground ('train') or the academy ('youth'): cost booked, works started. */
export function upgradeUserClub(c, world, k) {
  if (isSacked(c) || !c.club) return { ok: false, reason: 'over' };
  const r = raiseLevel(c, world, k);
  if (r.ok) { book(c, [{ k: 'build', amt: -r.cost }]); pushNews(c, `WORKS START AT THE ${k === 'train' ? 'TRAINING GROUND' : 'ACADEMY'}`); }
  return r;
}
/** U63: answer a player who wants to talk: 'promise' | 'list' | 'no'. */
export function answerUserTalk(c, world, id, how) {
  const r = answerTalk(c, id, how);
  if (r.ok && r.list) listUserPlayer(c, world, id, 1);
  return r;
}
/** U62: sign a boy the scouts found into the reserves (fee booked, world rebuilt in place). */
export function signUserBoy(c, world, i) {
  if (isSacked(c) || !world?.data) return { ok: false, reason: 'over' };
  const r = signBoy(c, world, i);
  if (!r.ok) return r;
  if (r.fee) book(c, [{ k: 'signon', amt: -r.fee }]);
  refreshWorld(world, c.people, c.year);
  pushNews(c, `${r.name} JOINS THE RESERVES`);
  return r;
}
export function listUserPlayer(c, world, id, mode) {
  const bad = noMarket(c, world);
  if (bad) return { ok: false, reason: bad, listed: 0 };
  if (mode === 1) return listPlayer(c, world, id, true);
  if (mode === 2) return loanOut(c, world, id, true);
  return listPlayer(c, world, id, false);
}
/** The user's players out on loan at other clubs (records of the world, loan.from = the user's club). */
export function userLoanedOut(c, world) {
  const out = [];
  for (const [id, e] of Object.entries(c.people?.p || {})) {
    if (e?.ln?.from !== c.user.club) continue;
    const p = world.playerById.get(id);
    if (p && !p.retired && p.loan?.from === c.user.club) out.push(p);
  }
  return out.sort((a, b) => b.ovr - a.ovr || (a.id < b.id ? -1 : 1));
}
/**
 * The user's players whose contract ends this summer and who will leave at NEXT SEASON unless
 * renewed: the squad (players borrowed from other clubs aside) and the players out on loan.
 */
export function expiringPlayers(c, world) {
  if (!c || !world) return [];
  const mine = [...world.squadOf(c.user.club).filter((p) => !(p.loan && p.loan.from !== c.user.club)), ...userLoanedOut(c, world)];
  return mine.filter((p) => p.contract && p.contract.until <= c.year + 1);
}

/**
 * U19 M3 (D-U19-O-2): an unrenewed contract of the user's club ends at NEXT SEASON, so the news
 * reminds the user with 2/3 of the league played and again with 5 matches left.
 */
function expiryReminder(c, world, f) {
  const R = f.rounds, left = R - (f.round + 1);
  if (left !== 5 && f.round + 1 !== Math.ceil((2 * R) / 3)) return;
  const n = expiringPlayers(c, world).length;
  if (n > 0) pushNews(c, `${n} CONTRACT${n > 1 ? 'S' : ''} END IN THE SUMMER - SEE CONTRACTS`);
}

function bookMatchday(c, world, f, res) {
  let entries = matchdayLedger(c, world, f, res);
  const staff = scoutWages(c) + staffWages(c);   // U62, U63
  if (c.biz) entries = bizLedger(c, world, f, entries);   // U62
  if (staff) entries.push({ k: 'staff', amt: -Math.round(12 * staff / leagueOf(c, c.user.league).rounds.length) });
  book(c, entries);
  const g = entries.find((e) => e.k === 'gate');
  if (g) c.fin.lastAtt = { md: c.md | 0, att: g.att, opp: f.away };
}

/** League minutes of the user's players by id (Σ frac of the matches played; c.min). */
function addMinutes(c, team, played) {
  if (!c.min) return;
  const idOf = new Map(team.players.map((p) => [p.num, p.id]));
  for (const q of played || []) {
    const id = idOf.get(q.num);
    if (!id || !(q.frac > 0)) continue;
    c.min[id] = Math.round(100 * ((c.min[id] || 0) + Math.min(1, q.frac))) / 100;
  }
}
/**
 * The minutes share for the season-end pass: { id: Σ frac / league rounds } (0..1). A career that
 * started tracking mid-season (a v1 save) divides by the rounds tracked; none tracked → null (the
 * CPU rule by squad rank, people.js).
 */
export function seasonMinutes(c) {
  const l = leagueOf(c, c.user.league), R = l.rounds.length - (c.minFrom | 0);
  if (!c.min || R <= 0) return null;
  const out = {};
  for (const [id, v] of Object.entries(c.min)) out[id] = Math.min(1, Math.round(1000 * v / R) / 1000);
  return out;
}

/** Sacked mid-season: the quick engine plays the club's remaining matches; the season is finished, the career over. */
function playOutSacked(c, world) {
  const l = leagueOf(c, c.user.league);
  for (let f = nextLeagueFixture(c); f; f = nextLeagueFixture(c)) l.res[f.round][f.k] = simFixture(c, world, l, f.round, f.k);
  playWeeksTo(c, world, c.G);
  c.week = c.G;
  c.finished = true;
  c.summary = seasonSummary(c, world);
  c.summary.user.sacked = true;
  c.summary.user.verdict = 'sacked';
}

/**
 * Weekly condition of the user's squad (D-U18-M2-5). The cup's model (cup.js updateCondition) is
 * tuned for a tournament (a match every few days, 7 matches at most); a league plays weekly for
 * 34–46 rounds, so the manager uses its own rates on the same { fat, inj, form } records:
 * fatigue kept after a week ×0.3 (played) / ×0.1 (rested); injury chance per match played
 * 0.008 + 0.03·fatigue (≈ 0.25 injuries a match for an XI), out 1 (55 %), 2 (30 %) or 3–4 matches;
 * form as the cup (up after wins and goals, down after defeats or sitting out, drift to normal).
 */
export const LEAGUE_COND = Object.freeze({
  restPlayed: 0.3, restIdle: 0.1, fatBase: 0.2, fatTired: 0.5, injBase: 0.008, injFat: 0.03,
  formWin: 0.12, formGoal: 0.3, formLoss: 0.12, formIdle: 0.08, formDrift: 0.15,
});
function leagueCondition(c, team, names, key, played, goals, outcome) {
  const K = LEAGUE_COND, news = [], F = condFactors(c) || { fat: 1, inj: 1, cure: 0, up: 1 };   // U63: staff and training
  const r = (k) => rand({ rngState: seedFrom(`${c.seed}:cond:${key}:${k}`) });
  const pl = new Map((played || []).map((p) => [p.num, p]));
  for (const p of team.players) {
    const n = p.num, cd = c.cond[n] || (c.cond[n] = { fat: 0, inj: 0, form: 0 });
    const was = cd.inj;
    if (cd.inj > 0) cd.inj--;
    const q = pl.get(n), on = q && q.frac > 0;
    cd.fat = restFat(c, cd.fat);   // U82
    if (serveBan(cd, q?.red)) news.push(redNews(names[n] || `NO ${n}`));   // U73
    if (on) {
      const fat = clamp(cd.fat + weekFat(c) * F.fat * q.frac * (K.fatBase + K.fatTired * (1 - clamp(q.sta ?? 0.75, 0, 1))), 0, 1);
      if (was === 0 && (q.live ? !!q.inj : r(`inj:${n}`) < F.inj * (K.injBase + K.injFat * fat) * q.frac)) {
        const x = r(`injn:${n}`);
        cd.inj = x < 0.55 ? 1 : x < 0.85 ? 2 : x < 0.95 ? 3 : 4;
        if (cd.inj > 1 && F.cure > 0 && r(`cure:${n}`) < F.cure) cd.inj--;
        news.push(`${names[n] || `NO ${n}`} INJURED - OUT ${cd.inj} MATCH${cd.inj > 1 ? 'ES' : ''}`);
      }
      cd.fat = Math.round(100 * fat * K.restPlayed) / 100;
    } else cd.fat = Math.round(100 * cd.fat * K.restIdle) / 100;
    const g = goals.get(n) || 0, rf = r(`form:${n}`);
    let up = 0, down = 0;
    if (on) { up = K.formWin * (outcome > 0 ? 1 : 0) + K.formGoal * Math.min(2, g); down = K.formLoss * (outcome < 0 ? 1 : 0); } else down = K.formIdle;
    if (c.club) { const mf = moraleForm(moraleOf(c, p.id)); up *= F.up * mf; down /= mf; }   // U63
    if (cd.form > 0) down += K.formDrift; else if (cd.form < 0) up += K.formDrift;
    const old = cd.form;
    if (rf < up) cd.form = Math.min(2, cd.form + 1);
    else if (rf < up + down) cd.form = Math.max(-2, cd.form - 1);
    if (cd.form !== old && Math.abs(cd.form) === 2) news.push(`${names[n] || `NO ${n}`} ${cd.form > 0 ? 'IN TOP FORM' : 'OUT OF FORM'}`);
  }
  return news;
}

/** The match engine's result for the user's fixture: score + scorers by side and shirt number. */
export function recordUserResult(c, world, result, { market = true } = {}) {
  const f = nextUserFixture(c);
  if (!f || c.finished || isSacked(c)) return null;
  const th = clubTeam(c, world, f.home), ta = clubTeam(c, world, f.away);
  const idOf = (side, num) => (side ? ta : th).players.find((p) => p.num === num)?.id || null;
  const g = [];
  for (const s of result.scorers || []) {
    const side = s.team ? 1 : 0;
    // an own goal counts for the side that got it (`team`), no scorer credit
    if (s.own) g.push([side, null, s.minute | 0, 1]);
    else g.push([side, idOf(side, s.num), Math.max(1, s.minute | 0)]);
  }
  g.sort((x, y) => x[2] - y[2] || x[0] - y[0]);
  const res = { s: [result.score[0] | 0, result.score[1] | 0], g, u: 1 };
  if (f.cup) { if (Array.isArray(result.pens)) res.p = [result.pens[0] | 0, result.pens[1] | 0]; if (f.knockout) settle(res, `${c.seed}:${c.year}:${f.id}`, 0, null, f.firstLeg); }   // U64: a tie always has a winner (U65: on aggregate)
  const played = Array.isArray(result.played) && result.played.length ? result.played : null;
  const rows = Array.isArray(result.ratings) && result.ratings.length ? result.ratings.map((q) => ({ ...q, id: idOf(q.team, q.num) })).filter((q) => q.id) : null;
  return finishUserFixture(c, world, f, res, played || defaultPlayed(c, world), market, rows);
}
function defaultPlayed(c, world, xi = null) {
  const nums = xi || userStrength(c, world, null).xi;
  return nums.map((num) => ({ num, frac: 1, sta: 0.75 }));
}

/** SIMULATE: the quick engine plays the user's fixture (with the user's XI and condition). */
/** U64: a full ground lifts the user's team at home in a simulated match, an empty one weighs on it (at most 0.1 of level). */
export function crowdLift(c, world, f) {
  if (!c.biz || f.cup || f.home !== c.user.club) return 0;
  const g = homeGate(c, world, f);
  return clamp(0.4 * (g.att / g.cap - 0.75), -0.1, 0.1);
}
export function simulateUserMatch(c, world, { lineup = null, market = true, plan = null } = {}) {
  const f = nextUserFixture(c);
  if (!f || c.finished || isSacked(c)) return null;
  const l = leagueOf(c, f.league), us = userStrength(c, world, lineup);
  const done = (res) => { if (plan && c.last?.id === f.id) c.last.plan = [plan.f, plan.a, ...plan.why.slice(0, 3).map((w) => [w.v, w.s])]; return res; };   // U67: the ratings screen says why
  if (f.cup) {   // U64
    const cup = c.cups.list.find((x) => x.k === f.cup), of = (id) => strength(c, world, id);
    const norm2 = leagueNorm(cup.rounds[f.cr].flatMap((t) => [of(t.h), of(t.a)]));
    return done(finishUserFixture(c, world, f, simTie(c, cup, f.cr, f.k, of, norm2, { [c.user.club]: us.str }, plan), defaultPlayed(c, world, us.xi), market));
  }
  const up = crowdLift(c, world, f), str = up ? { ...us.str, A: us.str.A + up, D: us.str.D + up } : us.str;
  const res = simFixture(c, world, l, f.round, f.k, { [c.user.club]: str }, plan);
  return done(finishUserFixture(c, world, f, res, defaultPlayed(c, world, us.xi), market));
}

/** U76: both teams of the user's fixture for manager/dugout.js: { sides: [{ team, xi: [nums], str } ×2], norm, up, maxSubs } | null. */
export function dugoutSides(c, world, f, lineup = null) {
  if (!f || c.finished || isSacked(c)) return null;
  const us = userStrength(c, world, lineup), opp = f.userSide ? f.home : f.away, it = clubTeam(c, world, opp), str = strength(c, world, opp);
  const mine = { team: userTeam(c, world), xi: us.xi, str: us.str }, his = { team: it, xi: str.xi.map((x) => x.num), str };
  const cup = f.cup && c.cups.list.find((x) => x.k === f.cup), of = (id) => strength(c, world, id);
  return {
    sides: f.userSide ? [his, mine] : [mine, his], up: crowdLift(c, world, f), maxSubs: matchRules(c, world).maxSubs ?? 3,
    norm: cup ? leagueNorm(cup.rounds[f.cr].flatMap((q) => [of(q.h), of(q.a)])) : norm(c, world, leagueOf(c, f.league)),
  };
}

/** U82: the points of the last training week in one line ('' = none). */
export function trainingLine(c, world, n = 2) {
  const up = c.club?.up || [], one = ([id, i, v]) => `${pName(world, id)} ${ATTRS[i].toUpperCase()} ${v}`;
  return up.length ? `TRAINING: ${up.slice(0, n).map(one).join(', ')}${up.length > n ? ` AND ${up.length - n} MORE` : ''}` : '';
}
export function setTactic(c, t) { if (TACTICS.includes(t)) c.user.tactic = t; return c.user.tactic; }

// ---------------------------------------------------------------------------
// Tables, scorers, results
// ---------------------------------------------------------------------------
/** U21: points for a win in league `lid` this season (events.js: the data value, 3 from the switch year). */
export function winPointsOf(c, world, lid) {
  const ld = world.leagueById.get(lid);
  return rulesFor(c.year ?? world.year, ld?.country, { winPoints: ld?.winPoints ?? 2 }).winPoints;
}
/** The user's club country (the league's; the club id prefix without a world). */
function userCountry(c, world = null) {
  return world?.leagueById?.get(c.user.league)?.country || world?.clubById?.get(c.user.club)?.country
    || String(c.user.club || '').split('-')[0].toUpperCase() || null;
}
/**
 * U21: the match rules of the user's league fixtures this season (events.js): { maxSubs: 2 until
 * 1994–95, 3 from 1995–96; backPass: true from 1992–93 }. Cup / friendly / online matches keep the
 * engine's defaults; the quick sim models neither.
 */
export function matchRules(c, world = null) {
  const r = rulesFor(c.year, userCountry(c, world));
  return { maxSubs: r.maxSubs, backPass: r.backPass };
}
/** U21: the season's rules for the user's league (events.js rulesFor; winPoints from the data). */
export function seasonRules(c, world = null) {
  const ld = world?.leagueById?.get(c.user.league);
  return rulesFor(c.year, userCountry(c, world), { winPoints: ld?.winPoints });
}

export function leagueTable(c, world, lid) {
  const l = leagueOf(c, lid), wp = winPointsOf(c, world, lid);
  const rows = l.clubs.map((id) => ({ club: id, code: c.codes[id], name: clubName(world, id), p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0 }));
  for (let r = 0; r < l.rounds.length; r++) for (let k = 0; k < l.rounds[r].length; k++) {
    const res = l.res[r][k];
    if (!res) continue;
    const [x, y] = l.rounds[r][k], a = rows[x], b = rows[y], [hg, ag] = res.s;
    a.p++; b.p++; a.gf += hg; a.ga += ag; b.gf += ag; b.ga += hg;
    if (hg > ag) { a.w++; b.l++; a.pts += wp; } else if (hg < ag) { b.w++; a.l++; b.pts += wp; } else { a.d++; b.d++; a.pts++; b.pts++; }
  }
  for (const r of rows) r.gd = r.gf - r.ga;
  return rows.sort(compareRows);
}
export function compareRows(a, b) {
  return b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || b.w - a.w || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}

export function topScorers(c, world, lid, n = 10) {
  const l = leagueOf(c, lid), goals = new Map();
  for (let r = 0; r < l.rounds.length; r++) for (let k = 0; k < l.rounds[r].length; k++) {
    const res = l.res[r][k];
    if (res) for (const g of res.g) if (g[1] && !g[3]) goals.set(g[1], (goals.get(g[1]) || 0) + 1);
  }
  return [...goals].map(([id, n2]) => {
    const p = world.playerById.get(id);
    return { id, name: asciiName(p?.shortAscii || p?.short || p?.name || '?'), club: p?.club, code: c.codes[p?.club] || '', goals: n2 };
  }).sort((x, y) => y.goals - x.goals || (x.name < y.name ? -1 : 1)).slice(0, n);
}

export function roundOf(c, lid, r) {
  const l = leagueOf(c, lid);
  return (l.rounds[r] || []).map(([x, y], k) => ({ home: l.clubs[x], away: l.clubs[y], res: l.res[r][k], id: fixtureId(lid, r, k) }));
}

// ---------------------------------------------------------------------------
// Season end
// ---------------------------------------------------------------------------
/** U77: the national teams' tournament of this summer; it waits for the user when he runs one of them. */
function summerNations(c, world) {
  ensureNations(c);
  const cup = newNatCup(c, world);
  if (!cup) return;
  const men = calledUp(c, world).filter((x) => cup.groups.some((g) => g.includes(x.code)));
  if (men.length) pushNews(c, `${men.length} OF YOUR MEN GO${men.length === 1 ? 'ES' : ''} TO THE ${cupTitle(cup.k)}`);
  for (const t of advanceNat(c, world)) pushNews(c, t);
  if (!cup.win) pushNews(c, `${cupTitle(cup.k)}: YOUR COUNTRY WAITS FOR YOU`);
}
function finishSeason(c, world) {
  playWeeksTo(c, world, c.G);
  c.week = c.G;
  c.finished = true;
  c.summary = seasonSummary(c, world);
  const s = c.summary, me = s.user;
  pushNews(c, `SEASON OVER: ${clubName(world, c.user.club)} FINISH ${ordinal(me.pos)}`);
  if (me.champion) pushNews(c, 'CHAMPIONS! THE TITLE IS YOURS');
  if (me.champion && c.cups) c.cups.honours.unshift({ y: c.year, t: 'LEAGUE TITLE' });   // U64
  if (me.promoted) pushNews(c, 'PROMOTED TO THE FIRST DIVISION!');
  if (me.relegated) pushNews(c, 'RELEGATED - A SAD DAY FOR THE CLUB');
  for (const t of historySeason(c, { champion: me.champion, promoted: me.promoted, relegated: me.relegated, pos: me.pos, rows: topScorers(c, world, c.user.league, 200).filter((x) => x.club === c.user.club) })) pushNews(c, t);   // U77
  for (const t of giveAwards(c, world, leagueTable(c, world, c.user.league), topScorers(c, world, c.user.league, 60), (id, d) => moraleBump(c, id, d))) pushNews(c, t);   // U80
  summerNations(c, world);
  // U19 M3: prize money, then the board's verdict (its `met` is the goal rule; 'sacked' ends the career)
  if (c.fin) {
    const e = seasonEndLedger(c, world, s);
    book(c, e);
    if (c.biz) {   // U62
      const se = bizSeasonEnd(c, world, s);
      if (se.length) { book(c, se); pushNews(c, `SPONSOR BONUS ${fmtMoney(se[0].amt)}`); }
      const ow = ownersShare(c, world);
      if (ow) { book(c, [{ k: 'owners', amt: -ow }]); pushNews(c, `THE OWNERS TAKE ${fmtMoney(ow)} OF THE IDLE MONEY`); }
    }
    const prize = e.reduce((t, x) => t + x.amt, 0);
    if (prize) pushNews(c, `PRIZE MONEY ${fmtMoney(prize)}`);
    s.fin = { in: c.fin.season.in, out: c.fin.season.out, net: c.fin.season.in - c.fin.season.out, bal: c.fin.bal, prize };
  }
  if (c.board) {
    const v = boardSeasonEnd(c, world, s);
    me.goalMet = v.met; me.verdict = v.verdict; me.conf = v.conf;
    if (v.sacked) me.sacked = true;
    pushNews(c, VERDICT_TEXT[v.verdict]);
    // contracts that end this summer (people.js lets them go at NEXT SEASON unless renewed)
    const exp = expiringPlayers(c, world).length;
    if (exp && !v.sacked) pushNews(c, `${exp} CONTRACT${exp > 1 ? 'S END' : ' ENDS'} - RENEW BEFORE NEXT SEASON`);
  } else if (!c.pro) pushNews(c, me.goalMet ? 'THE BOARD IS PLEASED WITH YOUR SEASON' : 'THE BOARD IS DISAPPOINTED');
}
export function ordinal(n) { const s = n % 100 >= 11 && n % 100 <= 13 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10] || 'TH'; return `${n}${s}`; }

/**
 * Season summary: per league champion, the clubs going up and down, top scorer; the user's
 * finish; the next season's league compositions (`comp`).
 */
export function seasonSummary(c, world) {
  const leagues = c.leagues.map((l) => {
    const ld = world.leagueById.get(l.id), t = leagueTable(c, world, l.id);
    const down = ld.tier === 1 ? t.slice(t.length - (ld.relegate || 0)).map((r) => r.club) : [];
    const up = ld.tier > 1 ? t.slice(0, ld.promote || 0).map((r) => r.club) : [];
    return { id: l.id, country: ld.country, tier: ld.tier, name: ld.name, champion: t[0]?.club, up, down, top: topScorers(c, world, l.id, 1)[0] || null };
  });
  const comp = {};
  for (const l of c.leagues) comp[l.id] = l.clubs.slice();
  for (const s of leagues) {
    const other = leagues.find((o) => o.country === s.country && o.tier !== s.tier);
    if (!other) continue;
    if (s.tier === 1) comp[s.id] = comp[s.id].filter((id) => !s.down.includes(id)).concat(other.up);
    else comp[s.id] = comp[s.id].filter((id) => !s.up.includes(id)).concat(other.down);
  }
  const ul = leagues.find((s) => s.id === c.user.league), t = leagueTable(c, world, c.user.league);
  const pos = t.findIndex((r) => r.club === c.user.club) + 1, row = t[pos - 1];
  const goal = c.user.goal, n = t.length;
  // U19 M3: the board's line (board.js goalLine; a second division's 'safe' = out of the bottom three)
  const goalMet = goal === 'up' ? ul.up.includes(c.user.club) : pos <= goalLine(goal, n, world.leagueById.get(c.user.league)) && !ul.down.includes(c.user.club);
  return {
    season: c.season, leagues, comp,
    user: { pos, pts: row?.pts ?? 0, row, champion: pos === 1, promoted: ul.up.includes(c.user.club), relegated: ul.down.includes(c.user.club),
      goal, goalMet, top: topScorers(c, world, c.user.league, 50).find((s) => s.club === c.user.club) || null },
  };
}

/**
 * The next season: new fixtures, promotion / relegation applied; money and board confidence carry
 * over. With `data` (the three data files), the M3 player pass runs first (people.js
 * seasonEndPeople on this season's world: contracts, retirements, ageing, youth) and the new
 * season is built on the new career world, returned too. null when the manager was sacked.
 */
export function advanceSeason(c, world, data = null, { market = true, job = null } = {}) {
  if (isSacked(c) && !job) return null;   // U64: `job` = another club's offer (jobs.js jobOffers), also after a sacking
  if (job && (!data || !jobOffers(c, world).some((o) => o.club === job))) return null;
  const s = c.summary || seasonSummary(c, world);
  if (c.nat) { newNatCup(c, world); if (c.nat.cup) advanceNat(c, world, true); }   // U77: matches left out are simulated
  const verdict = c.board?.last?.season === c.season ? c.board.last.verdict : null;
  const history = [...(c.history || []), { season: c.season, league: c.user.league, club: c.user.club, pos: s.user.pos, pts: s.user.pts, ...(verdict ? { verdict } : {}) }];
  let people = c.people || emptyPeople(), report = null, w2 = world;
  if (data) {
    ({ people, report } = seasonEndPeople(c, world, { minutes: seasonMinutes(c), club: c.club ? { grow: (p) => growFactor(c, p), focus: (p) => focusGain(c, p), train: seasonTraining(c), lift: youthLift(c), perf: (p) => seasonPerf(c, p.id) } : null }));
    if (c.biz || c.pro) people.rep = nextReputation(c, world, s, (lid) => leagueTable(c, world, lid));   // U62
    const cr = cupRep(c), ru = world.clubById.get(c.user.club)?.reputation ?? 4;   // U64: cups won
    if (cr && people.rep) people.rep[c.user.club] = clamp((people.rep[c.user.club] ?? Math.round(10 * ru)) + Math.round(10 * cr), 10, 100);
    if (job) delete people.rsv;   // the new club's reserves are set up below
    w2 = careerWorld(data, people, c.year + 1);
  }
  const n = createCareer(w2, {
    clubId: job || c.pro?.next || c.user.club, seed: (c.seed + 0x9e3779b9) >>> 0, comp: s.comp, year: c.year + 1, codes: c.codes, history,
    people, finFrom: job ? null : c.fin || null, boardFrom: job ? null : c.board || null, biz: job ? null : c.biz || null,
  });
  if (c.pro) { n.pro = structuredClone(c.pro); asPlayer(n); }   // U81
  const order = Object.fromEntries(c.leagues.map((l) => [l.id, leagueTable(c, world, l.id).map((r) => r.club)]));   // U64
  const cupsNow = () => { if (c.cups || c.biz) newCups(n, w2, { prev: order, cupWinner: c.cups?.list[0]?.win, honours: c.cups?.honours || [] }); };   // a save older than U64 gets its cups now
  n.mgr = { rep: clamp(Math.round(10 * (repAfter(c, world) + (c.nat?.rep || 0) + awardRep(c))) / 10, 1, 10) };
  if (c.nat) n.nat = { ...c.nat, caps: { ...c.nat.caps }, log: c.nat.log.slice(), offer: null, cup: null, rep: 0 };   // U77
  if (c.hist) { n.hist = structuredClone(c.hist); for (const t of historyNewSeason(n, w2)) pushNews(n, t); }
  if (data && !job) n.log = writeLog(c, world);   // U65: the real points of the career curves
  if (job) {   // U64: another club: everything of its own; the scouts go with the manager
    if (ensureReserves(n, w2)) refreshWorld(w2, n.people, n.year);
    ensureBiz(n, w2);
    if (c.scout) newSeasonScouts(n, w2, c.scout); else ensureScouts(n, w2);
    ensureStaff(n, w2);
    ensurePress(n);
    cupsNow();
    if (n.biz) openEuro(n, w2);
    n.user.tactic = c.user.tactic;
    if (market && w2.data) {
      const o = cpuSummerOpening(n, w2);
      if (o.moves.length || o.released.length) refreshWorld(w2, n.people, n.year);
      for (const t of cpuBidsForUser(n, w2).news) pushNews(n, t);
    }
    pushNews(n, `A NEW JOB: YOU TAKE OVER AT ${clubName(w2, job)}`);
    return { career: n, world: w2 };
  }
  const bizNews = c.biz ? newSeasonBiz(n, w2, c.biz, { relegated: s.user.relegated }) : [];   // U62
  for (const t of bizNews) pushNews(n, t);
  if (c.deals) {   // U79: this summer's payments
    const d = dealsNewSeason(n, c.deals);
    if (d.get) { dealMoney(n, d.get); pushNews(n, `${fmtMoney(d.get)} COMES IN FROM LAST YEAR'S SALES`); }
    if (d.pay) { dealMoney(n, -d.pay); pushNews(n, `${fmtMoney(d.pay)} PAID FOR EARLIER SIGNINGS`); }
  }
  if (c.scout) newSeasonScouts(n, w2, c.scout);
  if (c.club) newSeasonStaff(n, w2, c.club);   // U63
  ensurePress(n);   // U64
  cupsNow();   // U64
  if (c.cups) n.euroRec = nextRecord(c);   // U67: the club's record in Europe
  if (n.biz && openEuro(n, w2)) pushNews(n, 'EUROPEAN SPONSORS WANT YOU - SEE BUSINESS');
  n.user.tactic = c.user.tactic;
  const pm = seasonMinutes(c);   // U61: last season's share of the games by player (reserves.js squadRoles)
  if (pm) n.prevMin = Object.fromEntries(Object.entries(pm).filter(([, v]) => v > 0));
  // U21: the rules that start this season (events.js), before the market lines
  const rules = eventsAt(n.year).map((ev) => newsFor(ev, userCountry(n, w2))).filter(Boolean);
  for (const t of rules) pushNews(n, t);
  // U20 M4: the CPU's summer business on the new world (the user's squad is not touched), then bids
  if (report?.watch) {   // U91: the summer's promises, then the men who come from abroad
    n.codes = { ...n.codes, [ABROAD]: ABROAD_CODE };
    pushNews(n, watchLine(n, w2, report.watch));
    for (const t of foreignArrivals(n, w2)) pushNews(n, t);
  }
  if (market && w2.data) {
    const o = cpuSummerOpening(n, w2);
    if (o.moves.length || o.released.length) refreshWorld(w2, n.people, n.year);
    resaleShares(n, w2, o.moves);   // U79
    const b = c.pro ? { news: [] } : cpuBidsForUser(n, w2);
    for (const t of [...(o.mine || []), ...o.news.slice((o.mine || []).length, (o.mine || []).length + MKT_NEWS)]) pushNews(n, t);
    for (const t of b.news) pushNews(n, t);
  }
  if (report && !c.pro) {
    const { counts, ...mine } = report;
    n.report = mine;
    if (rules.length) n.report.rules = rules;   // U21: the pre-season report's NEW RULES
    const parts = [];
    if (mine.retired.length) parts.push(`${mine.retired.length} RETIRED`);
    if (mine.left.length) parts.push(`${mine.left.length} LEFT`);
    if (mine.youth.length) parts.push(`${mine.youth.length} YOUTH IN`);
    if (mine.promoted?.length) parts.push(`${mine.promoted.length} FROM RESERVES`);
    if (parts.length) pushNews(n, `PRE-SEASON: ${parts.join(', ')}`);
    if (mine.renewed.length) pushNews(n, mine.renewed.length > 1 ? `${mine.renewed.length} PLAYERS STAY ON NEW CONTRACTS` : 'ONE PLAYER STAYS ON A NEW CONTRACT');
  }
  const over = squadOver(n, w2);   // U61: loans back home can take the first team over the cap
  if (over && !c.pro) pushNews(n, `SQUAD OVER THE LIMIT: ${MAX_SQUAD + over} OF ${MAX_SQUAD} PLAYERS`);
  return { career: n, world: w2 };
}
/** U91: "ONES TO WATCH: ..." with as many names as fit in a line of news. */
function watchLine(c, world, list) {
  let s = 'ONES TO WATCH:';
  for (const x of list) {
    const p = world.playerById.get(x.id), t = ` ${asciiName(p?.shortAscii || p?.short || '?')} (${x.club ? c.codes[x.club] || '?' : ABROAD_CODE})`;
    if (s.length + t.length <= 52) s += t;
  }
  return s;
}
/** U91: players abroad whose summer has come go to the club that brings them; the user's club only gets the tip. → news */
function foreignArrivals(c, world) {
  const news = [];
  for (const { p, to } of comingHome(world, c.year)) {
    const name = asciiName(p.shortAscii || p.short);
    if (to === c.user.club && !c.pro) { news.push(`${name} (${ABROAD_CODE}) WOULD LIKE TO PLAY FOR YOU`); continue; }
    if (!canRegister(c, world, to, p).ok) continue;   // no place this summer: next one, or another club
    const fee = Math.min(abroadFee(p), Math.max(0, kittyOf(c, world, to)));
    executeTransfer(c, world, { id: p.id, to, fee, wage: termsNeed(c, world, p.id, to, 4), years: 4, kind: 'trib' });
    debitKitty(c, world, to, fee);
    refreshWorld(world, c.people, c.year);
    if ((p.potential ?? 0) >= 8.5 && news.length < 3) news.push(`${name} COMES FROM ABROAD TO ${clubName(world, to)}`.slice(0, 52));
  }
  return news;
}
export function nextSeason(c, world, data = null) { return advanceSeason(c, world, data)?.career ?? null; }

// ---------------------------------------------------------------------------
// U19 M3: the career world, contracts in the season, v1 → v2
// ---------------------------------------------------------------------------
/** The career's world: the data with the career's player overlay (people.js careerWorld) for its season. */
export function worldFor(c, data) { return careerWorld(data, c.people || emptyPeople(), c.year); }

/**
 * The world for a loaded career, finishing a v1 → v2 upgrade (loadCareer adds the overlay; money
 * and the board need the world): c.fin from the club's starting balance with the matchdays already
 * played booked again (deterministic), c.board fresh (confidence 60) with the v1 goal kept.
 */
export function prepareCareer(c, data) {
  const w = worldFor(c, data);
  migrateCareer(c, w);
  if (ensureReserves(c, w)) refreshWorld(w, c.people, c.year);   // U61: the user's reserves (new careers, older saves)
  if (!c.biz && ensureBiz(c, w) && !c.md) pushNews(c, 'SPONSORS WAIT FOR YOUR ANSWER - SEE BUSINESS');   // U62
  ensureScouts(c, w);
  ensureStaff(c, w);   // U63
  ensurePress(c);   // U64
  ensureHistory(c, w); ensureNations(c);   // U77
  if (!c.cups && !c.md && !c.finished) newCups(c, w);   // U64: from the first match of a season
  if (c.biz && openEuro(c, w)) pushNews(c, 'EUROPEAN SPONSORS WANT YOU - SEE BUSINESS');   // U67
  return w;
}
export function migrateCareer(c, world) {
  if (!c.people) c.people = emptyPeople();
  const done = userFixtures(c).filter((f) => f.res);
  if (!c.min) { c.min = {}; c.minFrom = done.length; }
  if (!c.fin) {
    initFinance(c, world);
    done.forEach((f, i) => book(c, matchdayLedger(c, world, f, f.res).map((e) => ({ ...e, md: i + 1 }))));
    if (c.finished && c.summary) book(c, seasonEndLedger(c, world, c.summary));
  }
  if (!c.board) {
    initBoard(c, world);
    if (c.user.goal) c.board.goal = c.user.goal;
    c.board.games = done.length;
  }
  c.user.goal = c.board.goal;
  dropUnknownPlayers(c, world);
  return c;
}
/**
 * U21: a player removed from the data (p1990-1203, a duplicate record) may still be named by an old save:
 * forget him in the lists that are looked up by id (market talks, listings, bids, shortlist, contract talks,
 * the overlay, minutes). The season's transfer log, results and news keep their text / ids (read with
 * fallbacks). Overlay-added players (people.add) are in the world, so they are kept.
 */
export function dropUnknownPlayers(c, world) {
  const known = (id) => typeof id !== 'string' || world.playerById.has(id);
  const prune = (o) => { if (o && typeof o === 'object') for (const id of Object.keys(o)) if (!known(id)) delete o[id]; };
  prune(c.people?.p); prune(c.people?.talks); prune(c.min);
  if (c.mkt) {
    prune(c.mkt.listed); prune(c.mkt.neg);
    if (Array.isArray(c.mkt.inbox)) c.mkt.inbox = c.mkt.inbox.filter((b) => known(b?.id));
  }
  if (Array.isArray(c.short)) c.short = c.short.filter(known);
  return c;
}
/** Every fixture of the user's club this season, in round order: { id, league, round, k, home, away, userSide, res }. */
export function userFixtures(c) {
  const l = leagueOf(c, c.user.league), out = [];
  for (let r = 0; r < l.rounds.length; r++) {
    const k = l.rounds[r].findIndex(([x, y]) => l.clubs[x] === c.user.club || l.clubs[y] === c.user.club);
    if (k < 0) continue;
    const [x, y] = l.rounds[r][k], home = l.clubs[x], away = l.clubs[y];
    out.push({ id: fixtureId(l.id, r, k), league: l.id, round: r, k, home, away, userSide: home === c.user.club ? 0 : 1, week: l.weeks[r], res: l.res[r][k] });
  }
  return out;
}

const pName = (world, id) => { const p = world.playerById.get(id); return asciiName(p?.shortAscii || p?.short || p?.name || '?'); };
/**
 * Release a player of the user's club (contracts.js releasePlayer): the settlement is booked
 * ({ k: 'release' }), the world rebuilt from `data` and the condition records (c.cond, by shirt
 * number) moved to the new numbers by player id. → { ok, cost, months, world, oldTeam, newTeam } | { ok:false, reason }
 */
export function releaseUserPlayer(c, world, data, id) {
  if (isSacked(c)) return { ok: false, cost: 0, reason: 'over' };
  const oldTeam = clubTeam(c, world, c.user.club), name = pName(world, id);
  const r = releasePlayer(c, world, id);
  if (!r.ok) return r;
  if (c.fin && r.cost) book(c, [{ k: 'release', amt: -r.cost }]);
  const sq = refreshUserSquad(c, world, oldTeam, data);   // U20 M4: in place when the world has its data
  pushNews(c, `${name} RELEASED - SETTLEMENT ${fmtMoney(r.cost)}`);
  return { ...r, ...sq };
}
/**
 * A saved lineup (11 shirt numbers of `oldTeam`) moved to `newTeam`'s numbers by player id (numbers
 * follow the squad order, so they change when the squad does). A player no longer in the squad is
 * replaced by the first free player of the same line in the new team's order (XI, then bench);
 * a keeper only by a keeper. null when it cannot be rebuilt.
 */
export function remapLineup(lineup, oldTeam, newTeam) {
  if (!Array.isArray(lineup) || lineup.length !== 11) return null;
  const oldBy = new Map(oldTeam.players.map((p) => [p.num, p]));
  const numOf = new Map(newTeam.players.map((p) => [p.id, p.num]));
  const out = lineup.map((n) => numOf.get(oldBy.get(n)?.id) ?? null);
  const used = new Set(out.filter((n) => n != null));
  for (let i = 0; i < 11; i++) {
    if (out[i] != null) continue;
    const pos = oldBy.get(lineup[i])?.pos;
    const free = newTeam.players.filter((p) => !used.has(p.num));
    const q = free.find((p) => p.pos === pos) || (pos === 'GK' ? null : free.find((p) => p.pos !== 'GK'));
    if (!q) return null;
    out[i] = q.num; used.add(q.num);
  }
  return out;
}

/** A renewal offer (contracts.js offerRenewal); an accepted one rebuilds the world (the new wage counts at once). */
export function renewUserPlayer(c, world, data, id, offer) {
  if (isSacked(c)) return { ok: false, reason: 'over' };
  const r = offerRenewal(c, world, id, offer);
  if (!r.ok) return r;
  const w2 = world.data ? refreshWorld(world, c.people, c.year) : worldFor(c, data);   // U20 M4: in place
  pushNews(c, `${pName(world, id)} SIGNS UNTIL ${r.until} - ${fmtMoney(r.wage)} A MONTH`);
  return { ...r, world: w2 };
}

// ---------------------------------------------------------------------------
// Save
// ---------------------------------------------------------------------------
/** U20 M4: the save is the JSON of pack.js packCareer (v 3); stringified at once (it shares objects with c). */
export function serializeCareer(c) { return JSON.stringify({ ...packCareer(c), v: CAREER_VERSION }); }
/**
 * A saved career, or null. v3 saves are packed (pack.js unpackCareer). v1 (U18 M2) saves are
 * upgraded: an empty player overlay, minutes tracked from now; c.fin / c.board need the world —
 * prepareCareer(c, data) finishes the upgrade. v1 / v2 saves get a market (c.mkt) whose CPU weeks
 * start at the current week (the weeks already played are not run late).
 */
export function loadCareer(src) {
  try {
    let c = typeof src === 'string' ? JSON.parse(src) : src;
    if (isPacked(c)) c = unpackCareer(c);
    if (!c || c.kind !== CAREER_KIND || ![1, 2, CAREER_VERSION].includes(c.v) || !Array.isArray(c.leagues) || !c.user?.club || !c.codes) return null;
    if (c.v === 1) {
      if (!c.people) c.people = emptyPeople();
      if (!c.min) { c.min = {}; c.minFrom = userFixtures(c).filter((f) => f.res).length; }
    }
    if (c.v < CAREER_VERSION) {
      c.v = CAREER_VERSION;
      if (!c.mkt) { marketState(c); c.mkt.last = (c.week | 0) - 1; }
    }
    return c;
  } catch { return null; }
}
