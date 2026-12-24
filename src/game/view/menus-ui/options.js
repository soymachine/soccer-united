// menus-ui/options.js — U21 G1: the v2 OPTIONS screen. Every OPTION_DEFS row (+ UI SIZE, v2 only)
// in five groups over two columns; each row: ◀ VALUE ▶ (SOUND: a 10-step bar you can click), a
// tooltip that explains it, ◀▶ keys change the focused row, FIRE steps it / opens CONTROLS and
// BALL PHYSICS. Online (in a match) only ONLINE_OPTIONS can change; the others show the host's
// value, greyed, with the reason in their tooltip. Full: the focused / hovered row's explanation in
// a pane under the columns; compact: on the help line.

import { C, chrome, menuHints, caption, centreX, valueStepper, arrowBtn, T, TR, fit, fillRect, strokeRect } from './common.js';
import { pane } from '../../ui/kit.js';
import { button } from '../../ui/widgets.js';

export const OPT_GROUPS = Object.freeze([
  { title: 'MATCH', col: 0, keys: ['mode', 'simHalf', 'halfLength', 'difficulty', 'aftertouch', 'offside', 'quickRestarts', 'switchAssist'] },
  { title: 'PITCH AND WEATHER', col: 0, keys: ['pitchType', 'weather', 'pitchSize'] },
  { title: 'PLAYER MODE', col: 1, keys: ['keeperAssist', 'posAid'] },
  { title: 'SCREEN AND SOUND', col: 1, keys: ['uiSize', 'zoom', 'radar', 'sound', 'music', 'touchLayout'] },
  { title: 'MORE', col: 1, keys: ['controls', 'ballPhysics'] },
]);

/** What each option does (tooltip / explanation pane). ≤ 44 chars a line. */
export const OPT_TIPS = Object.freeze({
  mode: ['ARCADE: FAST, SHORT HALVES', 'SIMULATION: REAL SPEEDS AND TIME'],
  simHalf: ['SIMULATION: HOW LONG EACH HALF LASTS', '2×45 MIN = A FULL MATCH IN REAL TIME'],
  halfLength: ['ARCADE: HOW LONG EACH HALF LASTS IN REAL', 'TIME (THE CLOCK STILL RUNS TO 90 MINUTES)'],
  difficulty: ['HOW WELL THE COMPUTER PLAYS', 'HARD: SHARPER PASSING, PRESSING AND KEEPERS'],
  aftertouch: ['HOW MUCH THE STICK BENDS THE BALL', 'JUST AFTER A KICK (CURL, LOB, DIP)'],
  pitchType: ['THE GROUND OF THE NEXT MATCH', 'WET SKIDS, SNOW AND MUD SLOW, DRY BOUNCES'],
  weather: ['THE WEATHER OF THE NEXT MATCH', 'RAIN WETS THE PITCH, WIND PUSHES HIGH BALLS'],
  pitchSize: ['BIGGER: MORE SPACE AND LONGER RUNS', 'CLASSIC IS THE REAL SIZE, FOR SIMULATION'],
  offside: ['THE OFFSIDE RULE', 'OFF: FORWARDS MAY WAIT BY THE GOAL'],
  radar: ['THE MINI MAP WITH ALL 22 PLAYERS', 'ALWAYS ON IN PLAYER MODE'],
  quickRestarts: ['THROW-INS, CORNERS AND FREE KICKS', 'WITHOUT THE WAIT: TAKE THEM AT ONCE'],
  switchAssist: ['MANUAL: YOU CHANGE PLAYER WITH A BUTTON', 'ASSISTED: ALSO WHEN THE BALL COMES LOOSE'],
  keeperAssist: ['PLAYER MODE AS THE KEEPER: WITH THE STICK', 'FREE AND THE BALL FAR HE WALKS TO HIS SPOT'],
  posAid: ['PLAYER MODE: A RING AT YOUR SPOT IN THE', 'SHAPE, AN ARROW WHEN YOU ARE FAR FROM IT'],
  sound: ['MASTER VOLUME', '0 = SILENT'],
  music: ['THE TUNE IN THE MENUS', '0 = OFF'],
  controls: ['CHANGE THE KEYS OF P1 AND P2,', 'PAD AND TOUCH BUTTONS, HOW TO PLAY'],
  ballPhysics: ['SPEED, GRAVITY, DRAG, BOUNCE AND CURL', 'OF THE BALL, WITH A FLIGHT PREVIEW'],
  touchLayout: ['WHERE THE TOUCH BUTTONS ARE', 'LEFT HANDED: STICK RIGHT, BUTTONS LEFT'],
  zoom: ['HOW CLOSE THE CAMERA IS IN A MATCH', 'ALSO +/- KEYS, MOUSE WHEEL OR PINCH'],
  uiSize: ['THE SIZE OF THESE MENUS', 'AUTO: COMPACT ON PHONES AND SMALL WINDOWS'],
});

export function createOptions(m, api, fm) {
  const defOf = new Map(api.OPTION_DEFS.map((d) => [d.key, d]));
  const id = (k) => `op:${k}`;
  const online = () => !!api.env.isOnline?.();
  const locked = (d) => online() && !api.ONLINE_OPTIONS.has(d.key) && !d.sub && !d.v2;
  /** Value shown (online: the match's pitch / conditions; zoom: the level in use). */
  function valueOf(d) {
    const it = m.items().find((x) => x.def === d);
    return it?.value ? it.value() : api.options[d.key];
  }
  function setSound(v) { if (api.options.sound === v) return; api.options.sound = v; api.env.actions('options', api.options); }
  function rowTip(d) {
    const t = OPT_TIPS[d.key] || [d.label];
    if (locked(d)) return [...t, { s: 'ONLINE: THE HOST SETS IT', ink: C.R }];
    return m.prev.includes('pause') && api.NEXT_MATCH_OPTIONS.has(d.key) ? [...t, { s: api.NEXT_MATCH_NOTE, ink: C.Y }] : t;   // U95
  }
  let shownKey = 'halfLength';

  function draw(ui, uctx) {
    const L = ui.layer, compact = uctx.mode === 'compact';
    const rect = chrome(ui, uctx, {
      crumbs: m.prev.includes('pause') ? ['PAUSE', 'OPTIONS'] : ['PLAY', 'OPTIONS'], back: () => m.handle({ type: 'back' }),
      hints: menuHints({ key: [['◀▶', 'CHANGE']], pad: [['◀▶', 'CHANGE', 'pad']] }),
    });
    fm.sync(ui, 'options', 'op:', id('halfLength'));
    const [x0, x1] = centreX(rect, compact ? 620 : 600, compact ? 2 : 10);
    const gap = compact ? 6 : 12, cw = ((x1 - x0 + 1 - gap) / 2) | 0;
    const descH = compact ? 0 : 50;
    const top = rect.y0 + (compact ? 3 : 8), bot = rect.y1 - (compact ? 3 : 8) - (descH ? descH + 6 : 0);
    const rowH = compact ? 15 : 18, capH = compact ? 11 : 13;
    const sw = compact ? 70 : 84;
    const hov = ui.device === 'mouse' && ui.hoverId && ui.hoverId.startsWith('op:') ? ui.hoverId.slice(3).split(':')[0] : null;
    const focusKey = ui.focusId && ui.focusId.startsWith('op:') ? ui.focusId.slice(3).split(':')[0] : null;
    shownKey = (hov && defOf.has(hov) ? hov : null) || (focusKey && defOf.has(focusKey) ? focusKey : null) || shownKey;
    for (let col = 0; col < 2; col++) {
      const cx0 = x0 + col * (cw + gap), cx1 = cx0 + cw - 1;
      let y = top;
      if (!compact) { pane(L, cx0, top, cx1, bot, { title: col ? 'SETTINGS' : 'THE MATCH', right: col ? '' : 'NEXT MATCH' }); y += 15; }
      else { fillRect(L, cx0, top, cx1, bot, C.P); strokeRect(L, cx0, top, cx1, bot, C.HI); y += 3; }
      for (const g of OPT_GROUPS) {
        if (g.col !== col) continue;
        y = caption(L, g.title, cx0 + 6, y + 1, cx1 - 6) - (compact ? 2 : 0);
        for (const k of g.keys) {
          const d = defOf.get(k); if (!d) continue;
          drawRow(ui, d, cx0 + 3, y, cx1 - 3, y + rowH - 2, { sw, group: col ? 'opR' : 'opL', compact });
          y += rowH;
        }
        y += compact ? 1 : 3;
      }
    }
    if (online()) {
      const s = 'ONLINE: GREY VALUES ARE SET BY THE HOST';
      if (compact) TR(L, s, x1 - 4, bot - 10, C.GR); else T(L, s, x0 + 8, bot - 11, C.GR);
    } else if (m.nextNote) {   // U95: changed from the pause: this match keeps what it began with
      const s = `${defOf.get(m.nextNote).label}: ${api.NEXT_MATCH_NOTE}`;
      if (compact) TR(L, s, x1 - 4, bot - 10, C.Y); else T(L, s, x0 + 8, bot - 11, C.Y);
    }
    if (descH) {
      const d = defOf.get(shownKey) || defOf.get('halfLength');
      const dy0 = bot + 6;
      pane(L, x0, dy0, x1, rect.y1 - 8, { title: d.label, right: d.values ? `NOW: ${api.optionText(d, valueOf(d))}` : 'OPENS A SCREEN', rightInk: C.Y });
      const lines = rowTip(d);
      lines.forEach((l, i) => T(L, fit(typeof l === 'string' ? l : l.s, x1 - x0 - 20), x0 + 8, dy0 + 16 + 10 * i, typeof l === 'string' ? (i ? C.GR : C.W) : l.ink));
    }
  }

  function drawRow(ui, d, x0, y0, x1, y1, { sw, group, compact }) {
    const L = ui.layer, lk = locked(d), k = d.key;
    const key = (ev) => {
      if (ev.type !== 'left' && ev.type !== 'right') return false;
      if (!d.values) return false;
      if (!lk) api.cycle(d, ev.type === 'left' ? -1 : 1);
      return true;
    };
    const fire = () => { if (m.screen !== 'options') return; if (d.sub) api.go(d.sub); else if (!lk) api.cycle(d, 1); };
    const st = ui.region(id(k), x0, y0, x1, y1, { group, fire, key, focus: true, ring: 'row', tip: rowTip(d), help: (OPT_TIPS[k] || [d.label])[0], cursor: d.sub ? 'hand' : 'arrow' });
    if (st.hover || st.focus) fillRect(L, x0, y0, x1, y1, C.HI);
    const ty = y0 + ((y1 - y0 - 6) >> 1);
    T(L, fit(d.label, x1 - x0 - sw - 50), x0 + 4, ty, lk ? C.GR : st.focus || st.hover ? C.W : C.W);
    const by = y0 + ((y1 - y0 - 12) >> 1);
    if (d.sub) {
      button(ui, id(k) + ':open', x1 - 60, by, 'OPEN ▶', { w: 58, fire, group, ring: 'none', help: (OPT_TIPS[k] || [''])[0] });
      return;
    }
    const v = valueOf(d);
    if (d.bar) {
      const n = d.values.length - 1;   // 0..10
      const x = valueStepper(ui, id(k), x1 - 2, by, '', {
        w: sw, off: lk, onDec: () => setSound(Math.max(0, v - 1)), onInc: () => setSound(Math.min(n, v + 1)), tip: rowTip(d),
      });
      const wx0 = x + 16 + 3, segW = ((sw - 6) / n) | 0;
      for (let i = 0; i < n; i++) {
        const sx = wx0 + i * segW;
        const sr = ui.region(id(k) + ':s' + i, sx, by + 1, sx + segW - 1, by + 11, { focus: false, fire: lk ? null : () => setSound(v === i + 1 ? i : i + 1), tip: [`VOLUME ${i + 1}`], cursor: 'hand' });
        fillRect(L, sx, by + 3, sx + segW - 2, by + 9, i < v ? (sr.hover ? C.W : C.Y) : sr.hover ? C.GR : C.HI);
      }
      TR(L, String(v), x - 4, ty, C.Y);
      return;
    }
    const txt = api.optionText(d, v);
    valueStepper(ui, id(k), x1 - 2, by, lk ? `HOST: ${txt}` : txt, {
      w: sw, off: lk, ink: C.Y, tip: rowTip(d),
      onDec: () => { if (m.screen === 'options' && !lk) api.cycle(d, -1); },
      onInc: () => { if (m.screen === 'options' && !lk) api.cycle(d, 1); },
    });
    void arrowBtn; void compact;
  }

  return { id: 'options', draw, event: () => false };
}
