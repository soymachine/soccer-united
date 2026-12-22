// u62-economy.mjs — U62: the user's money over N seasons with the business on.
//   node tools/qa/u62-economy.mjs [--seasons 5] [--clubs a,b,c] [--seed 7] [--plan auto|goal|long|tv|high|low|build]
// The confidence is kept up (no sackings by results); nobody buys or sells. Prints balance by season (M).
import fs from 'node:fs';
import * as S from '../../src/game/manager/season.js';
import * as B from '../../src/game/manager/business.js';
import { careerWorld } from '../../src/game/manager/people.js';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const rd = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/manager/1990/${f}`, import.meta.url)));
const D = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const plan = arg('plan', 'auto'), N = +arg('seasons', 5);
for (const id of arg('clubs', 'esp-barcelona,eng-liverpool,eng-coventry,esp-zaragoza,eng-ipswich,ger-freiburg').split(',')) {
  let c = S.createCareer(careerWorld(D, null), { clubId: id, seed: +arg('seed', 7) }), w = S.prepareCareer(c, D);
  const bal = [c.fin.bal], rep = [w.clubById.get(id).reputation], pos = [];
  let last = null;
  for (let i = 0; i < N; i++) {
    if (plan === 'auto') B.setAuto(c, w, true);
    else {
      if (plan === 'goal' && c.biz.offers.shirt) B.signSponsor(c, 'shirt', 1);
      if (plan === 'long' && c.biz.offers.shirt) B.signSponsor(c, 'shirt', 2);
      if (plan === 'tv') B.setTv(c, 'match');
      if (plan === 'high') B.setTicket(c, 2);
      if (plan === 'low') B.setTicket(c, 0);
      if (plan === 'build') for (const k of [2, 1, 0]) if (B.buildStand(c, w, k).ok) break;
    }
    while (!c.finished) { S.simulateUserMatch(c, w); if (c.board.conf < 50) c.board.conf = 50; if (c.board.sacked) break; }
    bal.push(c.fin.bal); pos.push(S.leagueTable(c, w, c.user.league).findIndex((r) => r.club === id) + 1); last = c.fin.season;
    const r = S.advanceSeason(c, w, D);
    if (!r) break;
    c = r.career; w = r.world; rep.push(w.clubById.get(id).reputation);
  }
  console.log(id.padEnd(16), 'bal', bal.map((x) => (x / 1e6).toFixed(1)).join(' '), '| rep', rep.join(' '), '| pos', pos.join(' '), '| fans', c.biz.fans, 'seats', c.biz.seats, '|', Object.entries(last).map(([k, v]) => `${k} ${(v / 1e6).toFixed(1)}`).join(' '));
}
