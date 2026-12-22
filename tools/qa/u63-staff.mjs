// u63-staff.mjs — U63: what the staff, the training and the morale do over N seasons (auto line-ups).
//   node tools/qa/u63-staff.mjs [--seasons 3] [--club esp-barcelona] [--seeds 2]
import fs from 'node:fs';
import * as S from '../../src/game/manager/season.js';
import * as K from '../../src/game/manager/staff.js';
import { careerWorld } from '../../src/game/manager/people.js';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const rd = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/manager/1990/${f}`, import.meta.url)));
const D = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const id = arg('club', 'esp-barcelona');
for (const mode of ['none', 'neutral', 'light', 'hard', 'best']) {
  const o = { inj: 0, grow: 0, n: 0, form: 0, m: 0, talks: 0, mor: 0, bal: 0, pts: 0 };
  for (let sd = 1; sd <= +arg('seeds', 2); sd++) {
    let c = S.createCareer(careerWorld(D, null), { clubId: id, seed: sd }), w = S.prepareCareer(c, D);
    if (mode === 'none') delete c.club;
    for (let y = 0; y < +arg('seasons', 3); y++) {
      if (c.club) {
        K.setPlan(c, { light: 0, hard: 2, best: 2 }[mode] ?? 1);
        if (mode === 'best') { for (const [r] of K.ROLES) c.club.men[r] = { name: 'X', q: 5, wage: K.STF.wage[5] }; c.club.level = { train: 5, youth: 5 }; }
      }
      const young = w.squadOf(id).filter((p) => 1990 + y - +String(p.birth).slice(0, 4) <= 24).map((p) => [p.id, p.ovr]);
      while (!c.finished) {
        S.simulateUserMatch(c, w); c.board.conf = 80; o.m++;
        for (const x of Object.values(c.cond)) { if (x.inj) o.inj++; o.form += x.form; }
        if (c.club) { o.talks += c.news.filter((n) => n.t.endsWith('WANTS TO TALK TO YOU') && n.md === c.md).length; const sq = w.squadOf(id); o.mor += sq.reduce((s, p) => s + K.moraleOf(c, p.id), 0) / sq.length; }
      }
      o.pts += S.leagueTable(c, w, c.user.league).find((r) => r.club === id).pts; o.bal += c.fin.season.in - c.fin.season.out;
      const r = S.advanceSeason(c, w, D); c = r.career; w = r.world;
      for (const [i, v] of young) { const p = w.playerById.get(i); if (p && !p.retired) { o.grow += p.ovr - v; o.n++; } }
    }
  }
  console.log(mode.padEnd(8), 'injured/match', (o.inj / o.m).toFixed(2), 'form sum', (o.form / o.m).toFixed(2), 'growth ≤24', (o.grow / o.n).toFixed(3), 'morale', (o.mor / o.m).toFixed(0), 'talks', o.talks, 'pts/season', (o.pts / (+arg('seasons', 3) * +arg('seeds', 2))).toFixed(1), 'cash', (o.bal / 1e6).toFixed(1));
}
