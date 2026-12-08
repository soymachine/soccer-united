// U5/tactics-critic probe (see docs/tracking/rounds/U5/critic/tactics-critic.md). Run from the repo root.
// Duty A/B: equilibrado 4-3-3 with one slot's duty changed vs default; that player's mean position (depth, |x-CX|) in / out of possession.
import { loadAll, runFunMatch, pairFor } from './fun.mjs';
const TAC = await import('../../src/game/tactics.js');
const PITCH = await import('../../src/game/pitch.js');
const { ownGoalY } = await import('../../src/game/common.js');
const D = await loadAll(); const L = PITCH.LENGTH, CX = PITCH.WIDTH / 2; const N = +(process.argv[2] ?? 8);
const order = D.T.tactics.dutyOrder;
const cases = [['433', 1, 'IFB'], ['433', 9, 'F9'], ['433', 1, 'WB'], ['433', 6, 'REG'], ['433', 9, 'POA'], ['433', 9, 'TM'], ['433', 2, 'SW'], ['433', 6, 'BWM']];
function run(slot, dutyId) {
  const e = TAC.getPreset(D.T, 'equilibrado'); const duty = new Array(11).fill(255); if (dutyId) duty[slot] = order.indexOf(dutyId);
  const a = { inN: 0, inD: 0, inX: 0, outN: 0, outD: 0, outX: 0, touches: 0, shots: 0, kicks: 0 };
  for (let k = 0; k < N; k++) { const [home, away] = pairFor(D.teams, k), s = k % 2;
    const du = [null, null]; du[s] = duty; const fm = ['4-3-3', '4-3-3'];
    let prevOwn = -1;
    runFunMatch(D.T, D.teams, { seed: 1 + k, home, away, halfLength_s: 150, offside: true, difficulty: 'normal', tactics: [e.rec, e.rec], duties: du, formations: fm,
      onTick: (st, evs) => { if (st.phase !== 'play') return; const i = s * 11 + slot, p = st.players[i]; const og = ownGoalY(s, st.half), d = og === 0 ? p.y : L - p.y;
        const b = st.ball, own = b.owner >= 0 ? st.players[b.owner].team : -1;
        if (own === s) { a.inN++; a.inD += d; a.inX += Math.abs(p.x - CX); } else if (own === 1 - s) { a.outN++; a.outD += d; a.outX += Math.abs(p.x - CX); }
        if (b.owner === i && prevOwn !== i) a.touches++; prevOwn = b.owner;
        for (const ev of evs) if (ev.kind === 'kick' && ev.by === i) { a.kicks++; if (ev.type === 'shot' || ev.type === 'volley' || ev.type === 'header') a.shots++; } } });
  }
  const f = (v) => v.toFixed(1);
  return `in: depth ${f(a.inD / a.inN)} |x| ${f(a.inX / a.inN)} · out: depth ${f(a.outD / a.outN)} |x| ${f(a.outX / a.outN)} · touches ${a.touches} kicks ${a.kicks}`;
}
for (const [, slot, d] of cases) console.log(`slot ${slot} default : ${run(slot, null)}\nslot ${slot} ${d.padEnd(7)} : ${run(slot, d)}`);
