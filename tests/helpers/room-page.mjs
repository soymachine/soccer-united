// room-page.mjs — Playwright helpers for the S8b room tests: boot a blank page
// that imports src/net/room.js with the real tuning/teams/formations, and a
// 60 Hz driver (setInterval) that feeds session.update with a scripted bot
// stick (deterministic pattern by frame count).

/** Load modules + data into window.__R on a /__blank page. */
export async function bootRoomPage(page, url) {
  await page.goto(`${url}/__blank`);
  await page.evaluate(async () => {
    const room = await import('/src/net/room.js');
    const { loadTuning } = await import('/src/game/tuning.js');
    const { attachFormations } = await import('/src/game/teams.js');
    const { inputFromVector, createInput, hashState } = await import('/src/game/state.js');
    const T = await loadTuning({ base: '/data/tuning/' });
    attachFormations(T, await (await fetch('/data/formations.json')).json());
    const teams = await (await fetch('/data/teams.json')).json();
    const R = window.__R = { room, T, teams, inputFromVector, createInput, hashState, log: [], r: null, frames: 0 };
    R.watch = (r) => {
      R.r = r;
      for (const ev of ['status', 'peer', 'ready', 'start', 'closed', 'error']) {
        r.on(ev, (v) => R.log.push([ev, ev === 'start' ? { rejoin: v.rejoin } : v]));
      }
    };
    /** 60 Hz loop: scripted stick (rotates, fire taps) → session.update. */
    R.drive = () => {
      if (R.timer) return;
      const inp = createInput();
      R.timer = setInterval(() => {
        const s = R.r?.session;
        if (!s) return;
        R.frames++;
        const k = R.frames, a = k * 0.013 + (R.r.role === 'host' ? 0 : 2);
        inputFromVector(Math.cos(a), Math.sin(a), k % 90 < 4, false, inp);
        s.update(performance.now(), inp);
        s.drainEvents();
      }, 1000 / 60);
    };
  });
}
