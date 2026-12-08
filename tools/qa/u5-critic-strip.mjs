// U5/tactics-critic probe (see docs/tracking/rounds/U5/critic/tactics-critic.md). Run from the repo root.
// Schematic full-pitch frame strips: tested preset (side 0 = red) vs equilibrado (white).
import fs from 'node:fs';
import { loadAll, runFunMatch, pairFor } from './fun.mjs';
import { encodePNG } from './lib/png.mjs';
const TAC = await import('../../src/game/tactics.js');
const PITCH = await import('../../src/game/pitch.js');
const { ownGoalY } = await import('../../src/game/common.js');
const D = await loadAll();
const OUT = process.argv[2], ids = process.argv[3].split(','), seed = +(process.argv[4] ?? 3);
const S = 2, W = Math.ceil(PITCH.WIDTH * S), H = Math.ceil(PITCH.LENGTH * S), NF = 8, GAP = 4;
for (const id of ids) {
  const te = TAC.getPreset(D.T, id), vs = TAC.getPreset(D.T, 'equilibrado');
  const [home, away] = pairFor(D.teams, 2 * seed);
  const frames = { out: [], in: [] }; let last = { out: -1e9, in: -1e9 };
  const dump = [];
  runFunMatch(D.T, D.teams, { seed, home, away, halfLength_s: 150, offside: true, difficulty: 'normal',
    tactics: [te.rec, vs.rec], duties: [te.duty, vs.duty],
    formations: [te.formation ?? D.teams.teams.find(q=>q.code===home).formation, vs.formation ?? D.teams.teams.find(q=>q.code===away).formation],
    onTick: (st) => {
      if (st.phase !== 'play') return;
      const b = st.ball, own = b.owner >= 0 ? st.players[b.owner].team : -1;
      if (own < 0) return;
      const k = own === 0 ? 'in' : 'out';
      if (frames[k].length >= NF || st.tick - last[k] < 60 * 9) return;
      last[k] = st.tick;
      const flip = ownGoalY(0, st.half) !== 0;  // make team 0 attack toward y=0 at top? we draw own goal at bottom
      frames[k].push({ flip, ball: [b.x, b.y], owner: b.owner, ps: st.players.map(p => [p.x, p.y, p.team, p.role, p.sentOff, p.act]), tick: st.tick, half: st.half });
    } });
  for (const k of ['out', 'in']) {
    const fw = W, tw = NF * (fw + GAP);
    const px = new Uint8Array(tw * H * 4);
    const set = (x, y, c) => { if (x < 0 || y < 0 || x >= tw || y >= H) return; const o = (y * tw + x) * 4; px[o] = c[0]; px[o+1] = c[1]; px[o+2] = c[2]; };
    const dot = (x, y, r, c) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx*dx+dy*dy <= r*r+1) set(x+dx, y+dy, c); };
    frames[k].forEach((f, n) => {
      const ox = n * (fw + GAP);
      // own goal of team 0 at bottom
      const og = ownGoalY(0, f.half);
      const Y = (y) => Math.round((og === 0 ? y : PITCH.LENGTH - y) * S);   // depth from team0 goal
      const mapY = (y) => H - 1 - Y(y);
      for (let y = 0; y < H; y++) for (let x = 0; x < fw; x++) set(ox + x, y, ((y / 20) | 0) % 2 ? [60, 110, 40] : [70, 125, 45]);
      for (let x = 0; x < fw; x++) { set(ox + x, H >> 1, [220, 220, 220]); set(ox + x, Math.round(H / 3), [90, 150, 70]); set(ox + x, Math.round(2 * H / 3), [90, 150, 70]); }
      const bx = (PITCH.WIDTH - 40.3) / 2 * S, bw = 40.3 * S, bd = 16.5 * S;
      for (let x = Math.round(bx); x < bx + bw; x++) { set(ox + x, Math.round(bd), [220,220,220]); set(ox + x, H - 1 - Math.round(bd), [220,220,220]); }
      for (const [x, y, t, role, off] of f.ps) { if (off) continue; const c = t === 0 ? (role === 'DF' ? [140, 0, 0] : role === 'FW' ? [255, 140, 0] : role === 'GK' ? [0,0,0] : [240, 0, 0]) : (role === 'GK' ? [80,80,80] : [245, 245, 245]); dot(ox + Math.round(x * S), mapY(y), 3, c); }
      dot(ox + Math.round(f.ball[0] * S), mapY(f.ball[1]), 2, [255, 255, 0]);
    });
    fs.writeFileSync(`${OUT}/${id}-${k}.png`, encodePNG(px, tw, H));
  }
  console.log(id, frames.out.length, frames.in.length);
}
