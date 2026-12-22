// u64-cups.mjs — U64: cups, honours and job offers over N seasons (quick engine).
//   node tools/qa/u64-cups.mjs [--club id] [--seasons 4] [--seed 7] [--move 1 (take the best offer every season)]
import fs from 'node:fs';
import * as S from '../../src/game/manager/season.js';
import { jobOffers, managerRep } from '../../src/game/manager/jobs.js';
import { careerWorld } from '../../src/game/manager/people.js';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const rd = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/manager/1990/${f}`, import.meta.url)));
const D = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
let c = S.createCareer(careerWorld(D, null), { clubId: arg('club', 'esp-barcelona'), seed: +arg('seed', 7) }), w = S.prepareCareer(c, D);
for (let y = 0; y < +arg('seasons', 4); y++) {
  let n = 0; const t0 = performance.now();
  while (!c.finished && n < 80) { S.simulateUserMatch(c, w); n++; }
  const pos = c.summary?.user.pos, U = c.user.club;
  console.log(c.season, S.clubName(w, U), `pos ${pos}`, `games ${n}`, `md ${c.md}`, `${Math.round(performance.now() - t0)} ms`, `save ${Math.round(S.serializeCareer(c).length / 1024)} KB`, c.board.sacked ? 'SACKED' : `conf ${Math.round(c.board.conf)}`, `mgr ${managerRep(c, w)}`, `cash ${(c.fin.bal / 1e6).toFixed(1)}`);
  for (const cup of c.cups.list) console.log('   ', cup.name, cup.rounds.map((r) => { const t = r.find((x) => x.h === U || x.a === U); return t?.r ? `${t.r.s.join('-')}${t.r.p ? `p${t.r.p.join('-')}` : ''}${t.h === U ? 'H' : 'A'}` : '-'; }).join(' '), '| won by', cup.win ? S.clubName(w, cup.win) : '?');
  const off = jobOffers(c, w); console.log('    offers', off.map((o) => `${S.clubName(w, o.club)} ${o.rep}`).join(', ') || 'none');
  const r = S.advanceSeason(c, w, D, off.length && (c.board.sacked || arg('move', 0) === '1') ? { job: off[0].club } : {});
  if (!r) break;
  c = r.career; w = r.world;
}
