// view/stadium.js — U84 (D-U84-1): the home side's ground in the pixel renderer. Turns stadiumOf(team) into the fields the
// pitch pass reads (view.stadium): palette ramps in the club's colours and how much the crowd jumps. Presentation only.
//
//   const sv = createStadiumView({ palette, home, away, st });   // after the kits, the HUD and the weather took their colours
//   sv.onEvents(events); sv.update(view, state)                  // every tick / every rendered frame

import { hexToRgb } from '../../engine/math/oklab.js';
import { KIND } from '../stadiums.js';
import { SKIN_RAMPS } from './characters.js';

const FREE = 43;          // the palette keeps some room (48 at most: boards and weather come later)
const grid = (c) => c.map((v) => Math.max(0, Math.min(240, Math.round(v / 16) * 16)));

export function createStadiumView({ palette, away, st, crowd = null }) {
  const col = (name, rgb) => { const g = grid(rgb), i = palette.indexOf(g); return i >= 0 ? i : palette.size < FREE ? palette.add(`st:${name}`, g) : palette.nearest(g); };
  const kit = away?.kits?.home || {}, hex = (h, d) => { try { return hexToRgb(h || d); } catch { return hexToRgb(d); } };
  const white = col('white', [240, 240, 240]), night = col('dark', [48, 48, 64]);
  const step = col('step', [144, 144, 144]), dark = col('stepDark', [96, 96, 96]);
  const h0 = col('home', st.home[0]), h1 = col('home2', st.home[1]);
  const v0 = col('away', hex(kit.shirt, '#F0F0F0')), v1 = col('away2', hex(kit.shirt2 || kit.shorts, '#202020'));
  const rail = st.kind === KIND.RAIL;
  const ramps = [
    palette.defineRamp('st:base', rail ? [white, dark, col('leaf', [48, 80, 16]), col('hedge', [32, 64, 16])] : [white, step, dark, h1 === white || h1 === step ? h0 : h1]),
    palette.defineRamp('st:crowd', [h0, h1, white, night]),
    palette.defineRamp('st:away', [v0, v1, white, night]),
    palette.defineRamp('st:clothes', [night, col('jeans', [48, 64, 112]), palette.nearest([0, 0, 0]), dark]),   // U96: trousers, the line round him and his shoes
    palette.defineRamp('st:track', [col('track', [192, 80, 48]), col('track2', [176, 64, 32]), white, step]),
  ];
  // U96: the people's skins and hair (the players' own ramps when they are there already: no new colours)
  const near = (name, l) => palette.defineRamp(name, l.map((c) => palette.nearest(c)));
  const people = new Int32Array([
    ...SKIN_RAMPS.filter((_, i) => i === 0 || i === 2 || i === 4).map((t, i) => near(`st:skin${i}`, [t[0], t[1], t[2], t[2]])),
    ...[[[48, 32, 16], [0, 0, 0]], [[112, 32, 16], [64, 32, 16]], [[240, 208, 96], [192, 160, 48]], [[144, 144, 144], [96, 96, 96]]].map(([a, b], i) => near(`st:hair${i}`, [a, b, b, b]))]);
  const track = st.kind === KIND.TRACK ? 38 : 0;
  // 44 px beside the lines stay free (a throw-in is taken there; U96: 28 before); behind the goals the boards come first
  const out = { mow: st.mow, kind: st.kind, seed: st.seed, dens: st.dens, jump: 0, time: 0, dx: track ? 14 : 44, dy: track ? 30 : 60, track, ramps, people, crowd };
  let hot = 0, last = -1, still = 0;
  return {
    data: out,
    /** Sim events of a tick: the home side's goal has everybody on his feet. */
    onEvents(events) { for (let i = 0; i < events.length; i++) if (events[i].kind === 'goal' && events[i].team === 0) hot = 420; },
    /** U89: the people move with the match clock (a replay shows them as they were); they go on while it stands still. */
    update(view, state, tick = state.tick) {
      still = tick === last ? still + 1 : 0; last = tick;
      out.time = tick + (still > 10 ? still - 10 : 0);
      if (hot > 0) hot--;
      out.jump = hot > 0 ? 0.9 : state.phase === 'end' ? 0.3 : 0.06;
      view.stadium = out;
    },
  };
}
