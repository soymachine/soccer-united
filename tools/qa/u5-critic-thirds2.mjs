// U5/tactics-critic probe (see docs/tracking/rounds/U5/critic/tactics-critic.md). Run from the repo root.
// Per preset: out-of-possession shape by ball third (from the tested team's own goal).
import { loadAll, runFunMatch, pairFor } from './fun.mjs';
const TAC = await import('../../src/game/tactics.js');
const PITCH = await import('../../src/game/pitch.js');
const { ownGoalY } = await import('../../src/game/common.js');
const D = await loadAll();
const ids = process.argv[2].split(','), N = +(process.argv[3] ?? 10), diff = process.argv[4] ?? 'normal';
const L = PITCH.LENGTH;
for (const id of ids) {
  const te = TAC.getPreset(D.T, id), vs = TAC.getPreset(D.T, 'equilibrado');
  const acc = [0,1,2].map(() => ({ n: 0, line: 0, fw: 0, len: 0, near: 0, in10: 0, wid: 0, lastDF: 0 }));
  const ip = { n: 0, wid: 0, behind: 0, fbx: 0, fbIn: 0, fwD: 0 };
  for (let k = 0; k < N; k++) {
    const [home, away] = pairFor(D.teams, k), s = k % 2;
    const tacs = [vs.rec, vs.rec], du = [vs.duty, vs.duty];
    const fm = [D.teams.teams.find(q=>q.code===home).formation, D.teams.teams.find(q=>q.code===away).formation];
    tacs[s] = te.rec; du[s] = te.duty; if (te.formation) fm[s] = te.formation; if (vs.formation) fm[1-s] = vs.formation;
    runFunMatch(D.T, D.teams, { seed: 1 + k, home, away, halfLength_s: 150, offside: true, difficulty: diff, tactics: tacs, duties: du, formations: fm,
      onTick: (st) => {
        if (st.phase !== 'play') return;
        const b = st.ball, own = b.owner >= 0 ? st.players[b.owner].team : -1;
        if (own < 0) return;
        const og = ownGoalY(s, st.half), dep = (y) => og === 0 ? y : L - y;
        if (own === 1 - s) {
          const bd = dep(b.y), th = bd < L/3 ? 0 : bd < 2*L/3 ? 1 : 2, a = acc[th];
          let mfS = 0, mfN = 0, dfmn = 1e9, dfmx = -1e9, mfmn = 1e9, mfmx = -1e9; let df = 0, dn = 0, mn = 1e9, mx = -1e9, fw = -1e9, near = 1e9, in10 = 0, xmn = 1e9, xmx = -1e9, lastDF = 1e9;
          for (let i = s*11+1; i < s*11+11; i++) { const p = st.players[i]; if (p.sentOff) continue; const d = dep(p.y);
            if (p.role === 'DF') { df += d; dn++; if (d < lastDF) lastDF = d; } if (p.role === 'MF') { mfS += d; mfN++; }  if (p.role !== 'FW') { dfmn = Math.min(dfmn, d); dfmx = Math.max(dfmx, d); } if (p.role === 'FW' && d > fw) fw = d;
            mn = Math.min(mn, d); mx = Math.max(mx, d); xmn = Math.min(xmn, p.x); xmx = Math.max(xmx, p.x);
            const dd = Math.hypot(p.x - b.x, p.y - b.y); if (dd < near) near = dd; if (dd < 10) in10++; }
          a.n++; a.gap = (a.gap||0) + (mfN ? mfS/mfN - df/dn : 0); a.blk = (a.blk||0) + dfmx - dfmn; a.line += df / dn; a.fw += fw; a.len += mx - mn; a.near += near; a.in10 += in10; a.wid += xmx - xmn; a.lastDF += lastDF;
        } else {
          let xmn = 1e9, xmx = -1e9, behind = 0; const bd = dep(b.y);
          for (let i = s*11+1; i < s*11+11; i++) { const p = st.players[i]; if (p.sentOff) continue; xmn = Math.min(xmn, p.x); xmx = Math.max(xmx, p.x); if (dep(p.y) < bd) behind++; }
          ip.n++; ip.wid += xmx - xmn; ip.behind += behind;
        }
      } });
  }
  const f = (v) => v.toFixed(1);
  console.log(id.padEnd(14), [0,1,2].map((t) => { const a = acc[t]; return `T${t}: line ${f(a.line/a.n)} DF-MF gap ${f(a.gap/a.n)} block(no FW) ${f(a.blk/a.n)} wid ${f(a.wid/a.n)}`; }).join(' | '), `| IP wid ${f(ip.wid/ip.n)} behind ${(ip.behind/ip.n).toFixed(2)}`);
}
