// U88: MANAGER → WATCH: nobody holds a player, speeds, pause with the user's tactics, his substitution, the season takes the result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser } from '../tools/qa/lib/harness.mjs';

test('a watched match: no human, X4, pause + tactics, a substitution, recorded', { timeout: 110000 }, async () => {
  const srv = await startServer(), b = await launchBrowser();
  try {
    const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage(), errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript(() => { window.requestAnimationFrame = () => -1; });   // ticks only by stepN
    await p.goto(`${srv.url}/index.html?seed=7`);
    await p.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000, polling: 50 });
    const e = (f, a) => p.evaluate(f, a), step = (n) => e((k) => __SU.loop.stepN(k), n), flow = () => e(() => __SU.game.flow());
    const until = async (want) => { for (let i = 0; i < 300; i++) { if (await flow() === want) return; await step(2); await p.waitForTimeout(20); } assert.fail(`${want}: ${await flow()}`); };
    await e(async () => { const G = __SU.game.menus; G.go('mgr'); await G.mgr.ensureData(); G.mgr.startCareer('eng-leeds');
      const S = await import('/src/game/manager/season.js'), c = G.mgr.career, w = G.mgr.world, f = S.nextUserFixture(c), U = f.userSide;
      const u = S.userTeam(c, w), o = S.clubTeam(c, w, U ? f.home : f.away); G.playMgrMatch({ ...f, teams: U ? [o, u] : [u, o], direct: true, watch: true }); });
    await until('match:play');
    const at = () => e(() => __SU.game.match().state.tick);
    assert.deepEqual(await e(() => __SU.game.match().state.ctrlOf.slice()), [-1, -1]);
    let t = await at(); await step(10); assert.equal(await at() - t, 10);
    await e(() => { for (let i = 0; i < 5; i++) __SU.game.nav({ type: 'right' }); });
    t = await at(); await step(10); assert.equal(await at() - t, 40);
    await p.keyboard.press('Escape'); await step(1); assert.equal(await flow(), 'match:pause');
    assert.ok(await e(() => __SU.game.menus.items().some((i) => i.label === 'TACTICS')));
    const inn = await e(() => { __SU.game.actions('resume'); const m = __SU.game.match(), k = m.watch.team, st = m.state, on = st.players.slice(k * 11, k * 11 + 11).map((q) => q.num);
      const n = m.setup.teams[k].players.find((q) => !on.includes(q.num) && q.pos !== 'GK').num;
      __SU.game.actions('setTactic', { team: k, form: st.form[k], rec: { ...st.tac[k] }, duty: null, changes: [{ kind: 'sub', out: on[8], in: n }] }); return n; });
    let subbed = false;
    for (let i = 0; i < 150 && await flow() !== 'match:full'; i++) { await step(80); if (await flow() === 'match:half') await e(() => __SU.game.actions('continue')); subbed ||= await e((n) => { const m = __SU.game.match(), k = m.watch.team; return m.state.players.slice(k * 11, k * 11 + 11).some((q) => q.num === n); }, inn); }
    assert.equal(await flow(), 'match:full'); assert.ok(subbed);
    assert.equal(await e(() => __SU.game.menus.mgr.career.md), 1);
    assert.deepEqual(errs, []);
  } finally { await b.close(); srv.close?.(); }
});
