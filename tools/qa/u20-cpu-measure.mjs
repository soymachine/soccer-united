// tools/qa/u20-cpu-measure.mjs — U20 M4 stream B: measure the CPU transfer market over N seasons
// (docs/design/MANAGER-M4.md §3 targets). The season loop drives cpu-market.js by hand (season.js's own
// market is switched off with { market: false }, U20 M4-I): before each user match, every window week passed since c.mkt.last runs
// cpuMarketWeek + refreshWorld; at the season end advanceSeason, then cpuSummerOpening on the new
// world. Usage: node tools/qa/u20-cpu-measure.mjs [seasons=5] [club=eng-luton] [seed=7] [--json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { careerWorld, emptyPeople, refreshWorld } from '../../src/game/manager/people.js';
import * as S from '../../src/game/manager/season.js';
import * as T from '../../src/game/manager/transfer.js';
import * as M from '../../src/game/manager/cpu-market.js';
import { ageOn, bestXI } from '../../src/game/manager/squad.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8'));
export const DATA = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };

const xiMeans = (c, w) => {
  const out = {};
  for (const l of c.leagues) { let s = 0; for (const id of l.clubs) { const xi = bestXI(w.squadOf(id)); s += xi.reduce((a, p) => a + p.ovr, 0) / xi.length; } out[l.id] = s / l.clubs.length; }
  return out;
};
const bill = (w, id) => w.squadOf(id).reduce((s, p) => s + (p.contract?.wage || 0), 0);

/** Run the loop; returns the measurements and a list of violations (empty = every target met). */
export function measure({ seasons = 5, club = 'eng-luton', seed = 7, data = DATA, log = () => {} } = {}) {
  let world = careerWorld(data, emptyPeople());
  let c = S.createCareer(world, { clubId: club, seed });
  const bad = [], user = club;
  const bill0 = new Map([...world.clubById.keys()].map((id) => [id, bill(world, id)]));
  const R = { weekMs: [], openMs: [], seasons: [] };
  const checkClubs = (tag) => {
    for (const id of world.clubById.keys()) {
      const sq = world.squadOf(id), n = (pos) => sq.filter((p) => p.pos === pos).length;
      if (sq.length < 18 || sq.length > 26) bad.push(`${tag} ${id} size ${sq.length}`);
      if (n('GK') < 2 || n('DF') < 5 || n('MF') < 5 || n('FW') < 3) bad.push(`${tag} ${id} lines ${n('GK')}/${n('DF')}/${n('MF')}/${n('FW')}`);
    }
  };
  const checkForeign = (tag, moves, fc0) => {
    const to = new Set();
    for (const t of moves) { const p = world.playerById.get(t.id); if (T.isForeign(p, world.clubById.get(t.to)?.country, c.year)) to.add(t.to); }
    for (const id of to) { const n = T.foreignCount(world, id), lim = T.foreignLimitOf(c, world, id); if (n > Math.max(lim, fc0.get(id) ?? 0)) bad.push(`${tag} ${id} foreign ${n} > ${lim} (before ${fc0.get(id)})`); }
  };
  const fcNow = () => new Map([...world.clubById.keys()].map((id) => [id, T.foreignCount(world, id)]));
  const runWeeks = () => {
    const m = T.marketState(c);
    for (let w = m.last + 1; w <= (c.week | 0); w++) {
      if (!T.windowAt({ ...c, week: w }).open) continue;
      const fc0 = fcNow();
      const t0 = performance.now();
      const r = M.cpuMarketWeek(c, world, { week: w });
      R.weekMs.push(performance.now() - t0);
      refreshWorld(world, c.people, c.year);
      checkForeign(`${c.year} w${w}`, r.moves, fc0);
      M.cpuBidsForUser(c, world);
    }
    m.last = Math.max(m.last, c.week | 0);
  };
  for (let s = 0; s < seasons; s++) {
    const st = { year: c.year };
    let pre = null;
    if (s > 0) {
      // the pool before the summer: free agents of the new world
      const fa = [...world.playerById.values()].filter((p) => p.free);
      pre = { n: fa.length, good: fa.filter((p) => (ageOn(p.birth, c.year) ?? 99) <= 30 && p.ovr >= 5).map((p) => p.id) };
      const fc0 = fcNow();
      const t0 = performance.now();
      const r = M.cpuSummerOpening(c, world);
      R.openMs.push(performance.now() - t0);
      refreshWorld(world, c.people, c.year);
      checkForeign(`${c.year} open`, r.moves, fc0);
      st.openMoves = r.moves.length; st.openReleased = r.released.length;
    }
    checkClubs(`${c.year} start`);
    // play the season (summer weeks, winter)
    let summerDone = false;
    while (!c.finished) {
      runWeeks();
      if (!summerDone && !T.windowAt(c).open && c.week >= T.MKT.summerWeeks) {
        summerDone = true;
        if (pre) {
          const fa = [...world.playerById.values()].filter((p) => p.free);
          st.faPre = pre.n; st.faPost = fa.length;
          st.goodPre = pre.good.length; st.goodSigned = pre.good.filter((id) => world.playerById.get(id)?.club).length;
        }
        checkClubs(`${c.year} after summer`);
        st.xi = xiMeans(c, world);
      }
      S.simulateUserMatch(c, world, { market: false });   // U20 M4-I: season.js runs the market itself; here it is driven by hand
      if (c.board && c.board.conf < 50) c.board.conf = 50;   // keep the measuring manager in his job
    }
    checkClubs(`${c.year} end`);
    const tx = T.marketState(c).tx;
    const inc = tx.filter((t) => t.t === 'buy' || t.t === 'free' || t.t === 'sell' || t.t === 'trib');
    const fees = tx.filter((t) => t.fee > 0 && t.t !== 'loan');
    st.moves = { buy: tx.filter((t) => t.t === 'buy').length, free: tx.filter((t) => t.t === 'free').length, loan: tx.filter((t) => t.t === 'loan').length, sell: tx.filter((t) => t.t === 'sell').length, trib: tx.filter((t) => t.t === 'trib').length };
    const tribs = fees.filter((t) => t.t === 'trib');
    st.trib = { n: tribs.length, total: tribs.reduce((a, t) => a + t.fee, 0), feeK: tribs.length ? tribs.reduce((a, t) => a + t.fee / Math.max(1, world.playerById.get(t.id)?.value || 1), 0) / tribs.length : null };
    st.incPerClub = inc.length / (world.clubById.size - 1);
    st.feeK = fees.length ? fees.reduce((a, t) => a + t.fee / Math.max(1, world.playerById.get(t.id)?.value || 1), 0) / fees.length : null;
    st.feeTotal = fees.reduce((a, t) => a + t.fee, 0);
    st.maxFee = fees.reduce((a, t) => Math.max(a, t.fee), 0);
    const rr = [...world.clubById.keys()].filter((id) => id !== user).map((id) => [bill(world, id) / bill0.get(id), id]).sort((a, b) => a[0] - b[0]);
    const ratios = rr.map((x) => x[0]);
    st.bill = { mean: ratios.reduce((a, b) => a + b, 0) / ratios.length, p95: ratios[Math.floor(0.95 * ratios.length)], max: ratios[ratios.length - 1], maxId: rr[rr.length - 1][1] };
    const sizes = [...world.clubById.keys()].map((id) => world.squadOf(id).length);
    st.size = { min: Math.min(...sizes), max: Math.max(...sizes), mean: sizes.reduce((a, b) => a + b, 0) / sizes.length };
    st.inbox = T.marketState(c).inbox.length;
    R.seasons.push(st);
    log(st);
    if (c.board) { delete c.board.sacked; c.board.conf = Math.max(c.board.conf, 50); }
    const r = S.advanceSeason(c, world, data, { market: false });
    c = r.career; world = r.world;
  }
  // drift of the league XI means between consecutive seasons (after each summer)
  for (let i = 1; i < R.seasons.length; i++) {
    const a = R.seasons[i - 1].xi, b = R.seasons[i].xi;
    R.seasons[i].drift = Object.fromEntries(Object.keys(b).map((k) => [k, Math.round(100 * (b[k] - (a[k] ?? b[k]))) / 100]));
    for (const [k, d] of Object.entries(R.seasons[i].drift)) if (Math.abs(d) >= 0.3) bad.push(`${R.seasons[i].year} drift ${k} ${d}`);
  }
  const later = R.seasons.slice(1);
  const sum = (f) => later.reduce((a, s) => a + f(s), 0);
  R.summary = {
    goodSignedShare: sum((s) => s.goodSigned) / Math.max(1, sum((s) => s.goodPre)),
    faPostShare: sum((s) => s.faPost) / Math.max(1, sum((s) => s.faPre)),
    incPerClub: R.seasons.reduce((a, s) => a + s.incPerClub, 0) / R.seasons.length,
    feeK: R.seasons.reduce((a, s) => a + (s.feeK || 0), 0) / R.seasons.filter((s) => s.feeK != null).length,
    weekMsMax: Math.max(...R.weekMs), weekMsMean: R.weekMs.reduce((a, b) => a + b, 0) / R.weekMs.length,
    openMsMax: Math.max(...R.openMs, 0),
    billMax: Math.max(...R.seasons.map((s) => s.bill.max)), billP95: Math.max(...R.seasons.map((s) => s.bill.p95)),
  };
  const S_ = R.summary;
  if (S_.goodSignedShare < 0.6) bad.push(`good free agents signed ${S_.goodSignedShare}`);
  if (S_.faPostShare >= 0.42) bad.push(`free agent pool after summer ${S_.faPostShare}`);
  if (S_.incPerClub < 1 || S_.incPerClub > 6) bad.push(`incoming per club ${S_.incPerClub}`);
  if (S_.feeK < 0.6 || S_.feeK > 1.5) bad.push(`mean fee/value ${S_.feeK}`);
  R.bad = bad;
  R.career = c; R.world = world;
  return R;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [n = 5, club = 'eng-luton', seed = 7] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const t0 = performance.now();
  const R = measure({ seasons: +n, club, seed: +seed, log: (s) => console.log(JSON.stringify({ ...s, xi: undefined })) });
  console.log('summary', JSON.stringify(R.summary));
  console.log('violations', R.bad.length, R.bad.slice(0, 20));
  console.log('total ms', Math.round(performance.now() - t0));
}
