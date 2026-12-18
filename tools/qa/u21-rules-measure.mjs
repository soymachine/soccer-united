// U21 E-MGR: 7-season rule-events check (foreign / 3+2 / non-EU limits replayed per signing, points tables, news lines). node tools/qa/u21-rules-measure.mjs
// U21 E-MGR: the u20 CPU market loop over N seasons with the U21 rule checks (per-class foreign caps).
import path from 'node:path';
const ROOT = '/home/user/soccer-united';
const { careerWorld, emptyPeople, refreshWorld } = await import(path.join(ROOT, 'src/game/manager/people.js'));
const S = await import(path.join(ROOT, 'src/game/manager/season.js'));
const T = await import(path.join(ROOT, 'src/game/manager/transfer.js'));
const M = await import(path.join(ROOT, 'src/game/manager/cpu-market.js'));
const { serializeCareer } = S;
const { ageOn } = await import(path.join(ROOT, 'src/game/manager/squad.js'));
const { DATA } = await import(path.join(ROOT, 'tools/qa/u20-cpu-measure.mjs'));
const [N = 7, club = 'eng-luton', seed = 7] = process.argv.slice(2);
let world = careerWorld(DATA, emptyPeople());
let c = S.createCareer(world, { clubId: club, seed: +seed });
const bad = [];
// snapshot of the world before a batch; the batch's moves are replayed in order and each signing is checked
const state = () => ({ playerById: world.playerById, clubById: world.clubById, squads: new Map([...world.clubById.keys()].map((id) => [id, world.squadOf(id).map((p) => p.id)])) });
let checked = 0;
const check = (tag, moves, snap) => {
  const sq = new Map([...snap.squads].map(([k, v]) => [k, new Set(v)]));
  const cls = new Map();   // id → class at his current club (after a move: the mover's class)
  const W = { clubById: snap.clubById };
  const classAt = (id, club) => {
    const p = snap.playerById.get(id), k = snap.clubById.get(club)?.country;
    return cls.has(id) ? cls.get(id) : T.foreignClass(p, k, c.year, 1990);
  };
  for (const t of moves) {
    const p = snap.playerById.get(t.id), k = snap.clubById.get(t.to)?.country;
    const cl = T.foreignClass(p, k, c.year, 1990, W);
    const lim = T.foreignLimits(c, world, t.to);
    let F = 0, A = 0;
    for (const id of sq.get(t.to)) { const x = classAt(id, t.to); if (x === 'foreign') F++; else if (x === 'assim') A++; }
    if (cl) {
      checked++;
      if (cl === 'foreign' && F >= lim.foreign) bad.push(`${tag} ${t.to} signs ${t.id} (${t.t}) with ${F} non-assim (${lim.rule})`);
      if (F + A >= lim.total) bad.push(`${tag} ${t.to} signs ${t.id} (${t.t}) with ${F + A} counted (${lim.rule})`);
    }
    if (sq.get(t.to).size >= T.MAX_SQUAD) bad.push(`${tag} ${t.to} size`);
    if (t.from && sq.has(t.from)) sq.get(t.from).delete(t.id);
    sq.get(t.to).add(t.id);
    cls.set(t.id, cl);
  }
};
const share = () => {
  const out = {};
  for (const l of c.leagues) {
    const k = world.leagueById.get(l.id).country; let f = 0, a = 0;
    for (const id of l.clubs) { const s = T.foreignState(world, id, c.year); f += s.foreign; a += s.assim; }
    out[l.id] = `${a}/${f + a}=${Math.round(100 * a / Math.max(1, f + a))}%`;
  }
  return out;
};
const runWeeks = () => {
  const m = T.marketState(c);
  for (let w = m.last + 1; w <= (c.week | 0); w++) {
    if (!T.windowAt({ ...c, week: w }).open) continue;
    const b = state();
    const r = M.cpuMarketWeek(c, world, { week: w });
    refreshWorld(world, c.people, c.year);
    check(`${c.year} w${w}`, r.moves, b);
    M.cpuBidsForUser(c, world);
  }
  m.last = Math.max(m.last, c.week | 0);
};
for (let s = 0; s < +N; s++) {
  const st = { year: c.year, rules: S.seasonRules(c, world), match: S.matchRules(c, world) };
  st.newRules = c.news.filter((n) => /NEW RULE|BOSMAN|POINTS FOR A WIN/.test(n.t)).map((n) => n.t);
  st.report = c.report?.rules;
  let pre = null;
  if (s > 0) {
    const fa = [...world.playerById.values()].filter((p) => p.free);
    pre = { n: fa.length, good: fa.filter((p) => (ageOn(p.birth, c.year) ?? 99) <= 30 && p.ovr >= 5).map((p) => p.id) };
    const b = state();
    const r = M.cpuSummerOpening(c, world);
    refreshWorld(world, c.people, c.year);
    check(`${c.year} open`, r.moves, b);
  }
  st.assimShare = share();
  let summerDone = false;
  while (!c.finished) {
    runWeeks();
    if (!summerDone && !T.windowAt(c).open && c.week >= T.MKT.summerWeeks) {
      summerDone = true;
      if (pre) { const fa = [...world.playerById.values()].filter((p) => p.free); st.faPost = fa.length / pre.n; st.goodSigned = pre.good.filter((id) => world.playerById.get(id)?.club).length / Math.max(1, pre.good.length); }
    }
    S.simulateUserMatch(c, world, { market: false });
    if (c.board && c.board.conf < 50) c.board.conf = 50;
  }
  const tx = T.marketState(c).tx;
  const fees = tx.filter((t) => t.fee > 0 && t.t !== 'loan');
  st.moves = Object.fromEntries(['buy', 'free', 'loan', 'sell', 'trib'].map((k) => [k, tx.filter((t) => t.t === k).length]));
  st.incPerClub = +(tx.filter((t) => t.t !== 'loan').length / (world.clubById.size - 1)).toFixed(2);
  st.feeK = fees.length ? +(fees.reduce((a, t) => a + t.fee / Math.max(1, world.playerById.get(t.id)?.value || 1), 0) / fees.length).toFixed(3) : null;
  const sizes = [...world.clubById.keys()].map((id) => world.squadOf(id).length);
  st.size = [Math.min(...sizes), Math.max(...sizes)];
  // tx packing size
  const txJson = JSON.stringify(c.mkt.tx).length;
  const full = serializeCareer(c).length;
  const noTx = JSON.stringify({ ...JSON.parse(serializeCareer(c)) }).length;
  const P = await import(path.join(ROOT, 'src/game/manager/pack.js'));
  const pk = P.packCareer(c);
  st.txBytes = txJson; st.txPacked = JSON.stringify(pk.mkt.txp).length; st.mktBytes = JSON.stringify(c.mkt).length; st.mktPacked = JSON.stringify(pk.mkt).length; st.saveBytes = full;
  st.saveVerbatimTx = JSON.stringify({ ...pk, mkt: c.mkt }).length;
  const rt = P.unpackCareer(JSON.parse(JSON.stringify(pk)));
  st.rtOk = JSON.stringify(rt.mkt) === JSON.stringify(c.mkt);
  // points tables (user league + all leagues: wp)
  st.wp = Object.fromEntries(c.leagues.map((l) => [l.id, S.winPointsOf(c, world, l.id)]));
  const t = S.leagueTable(c, world, c.user.league);
  st.ptsCheck = t.every((r) => r.pts === r.w * st.wp[c.user.league] + r.d);
  console.log(JSON.stringify(st));
  if (c.board) { delete c.board.sacked; c.board.conf = Math.max(c.board.conf, 50); }
  const r = S.advanceSeason(c, world, DATA, { market: false });
  c = r.career; world = r.world;
}
console.log('foreign signings checked', checked, 'violations', bad.length, bad.slice(0, 20));
