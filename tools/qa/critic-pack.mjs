#!/usr/bin/env node
// critic-pack.mjs — one command for the round critics (SYNTHESIS §6.10).
//
//   node tools/qa/critic-pack.mjs --round B1 [--prev-round <r>] [--perf-seconds 20]
//        [--no-perf] [--no-video] [--tests] [--gpu]
//
// Runs, in order:
//   1. tools/qa/refscene.mjs   → rounds/<round>/refcompare/render.png + meta.json
//   2. tools/ref/score.py      → rounds/<round>/refcompare/score.{json,md}, diff/side-by-side/crops
//                                (with --prev = the previous round's score.json for deltas)
//   3. tools/qa/shot.mjs       → rounds/<round>/shots/ (fixed shot list below; scenes that do
//                                not exist yet are listed as n/a)
//   4. tools/qa/perf.mjs       → rounds/<round>/perf.json (+ deltas vs the previous round)
//   5. tools/qa/net.mjs        → only if it exists and --net is given (§6.9; not built yet)
//   6. node --test             → only with --tests (adds ~30 s)
// and writes rounds/<round>/critic-pack.md (numbers, deltas, image links) and
// critic-pack.json. Each step is isolated: a failing step is reported in the
// pack and the rest still run. Target: < 2 min total (S9 acceptance).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, run } from './lib/harness.mjs';
import { shoot } from './shot.mjs';
import { bench, summaryLine } from './perf.mjs';

const a = parseArgs();
if (a.help || !a.round) {
  console.log(fs.readFileSync(new URL(import.meta.url)).toString().split('\n').slice(1, 19).join('\n'));
  process.exit(a.help ? 0 : 1);
}
const round = String(a.round);
const ROUNDS = path.join(ROOT, 'docs/tracking/rounds');
const dir = ensureDir(path.join(ROUNDS, round));
const T0 = Date.now();
const pack = { round, time: new Date().toISOString(), steps: {}, prevRound: null };
const log = (s) => console.log(`[critic-pack ${((Date.now() - T0) / 1000).toFixed(1)}s] ${s}`);

/** Previous round = --prev-round, else the most recently modified other round with a score.json. */
function findPrev() {
  if (a['prev-round']) return String(a['prev-round']);
  if (!fs.existsSync(ROUNDS)) return null;
  const c = fs.readdirSync(ROUNDS).filter((d) => d !== round && !d.startsWith('scratch') && fs.existsSync(path.join(ROUNDS, d, 'refcompare/score.json')))
    .map((d) => ({ d, t: fs.statSync(path.join(ROUNDS, d, 'refcompare/score.json')).mtimeMs })).sort((x, y) => y.t - x.t);
  return c[0]?.d ?? null;
}
pack.prevRound = findPrev();
const prevFile = (f) => (pack.prevRound ? path.join(ROUNDS, pack.prevRound, f) : null);

async function step(name, fn) {
  const t = Date.now();
  try { pack.steps[name] = { ok: true, ...(await fn()) }; }
  catch (e) { pack.steps[name] = { ok: false, error: e.message }; log(`${name} FAILED: ${e.message}`); }
  pack.steps[name].ms = Date.now() - t;
  log(`${name} done (${pack.steps[name].ms} ms)`);
}

// Shot list: [name, scene, params, ticks, tape]. Pans exercise scrolling at whole-pixel steps.
const PAN_TAPE = { events: [
  { tick: 0, type: 'keydown', key: 'ArrowUp' }, { tick: 0, type: 'keydown', key: 'ArrowLeft' },
  { tick: 45, type: 'keyup', key: 'ArrowLeft' }, { tick: 120, type: 'keyup', key: 'ArrowUp' }] };
const SHOTS = [
  // U1 (regression critic): the cam values are LEGACY world px (ref frame origin), so the pitch
  // fixtures pin ?profile=legacy; the new-scale look is covered by 'match' and 'pitch_goal_u1'.
  { name: 'pitch_refcam', scene: 'pitch', params: { cam: '73,315', profile: 'legacy' }, ticks: [0] },
  { name: 'pitch_pan', scene: 'pitch', params: { cam: '73,315', profile: 'legacy' }, ticks: [0, 30, 60, 120], tape: PAN_TAPE, video: { from: 0, to: 120, every: 1, fps: 60 } },
  { name: 'pitch_centre', scene: 'pitch', params: { cam: '81,149', profile: 'legacy' }, ticks: [0] },
  { name: 'pitch_goal_u1', scene: 'pitch', params: { cam: '321,921' }, ticks: [0] },   // default profile: bottom goal (PX.refFrameOrigin)
  { name: 'match', scene: 'match', params: {}, ticks: [0, 300, 900], video: { from: 0, to: 600, every: 2, fps: 30 } },
];

await step('refscene', async () => {
  const r = await run(process.execPath, [path.join(ROOT, 'tools/qa/refscene.mjs'), '--round', round, ...(a.gpu ? ['--gpu'] : [])]);
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split('\n').pop());
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'refcompare/meta.json'), 'utf8'));
  return { scene: meta.scene, fallback: meta.fallback, features: meta.features, warnings: meta.warnings, console: meta.console, renderer: meta.renderer };
});

await step('score', async () => {
  const rc = path.join(dir, 'refcompare');
  const prev = prevFile('refcompare/score.json');
  const r = await run('python3', [path.join(ROOT, 'tools/ref/score.py'), '--img', path.join(rc, 'render.png'), '--meta', path.join(rc, 'meta.json'),
    '--out', rc, '--round', round, ...(prev && fs.existsSync(prev) ? ['--prev', prev] : [])]);
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split('\n').pop());
  const s = JSON.parse(fs.readFileSync(path.join(rc, 'score.json'), 'utf8'));
  return { summary: s.summary, prev: s.prev || null, sprites: s.sprites, line: r.stdout.trim().split('\n')[0] };
});

await step('shots', async () => {
  const out = [];
  for (const sp of SHOTS) {
    try {
      const r = await shoot({ scene: sp.scene, seed: 1, params: sp.params, ticks: sp.ticks, tape: sp.tape || null, scale: 3,
        outDir: path.join(dir, 'shots'), name: sp.name, check: sp.name === 'pitch_pan', gpu: !!a.gpu,
        video: a['no-video'] ? null : sp.video || null });
      out.push({ name: sp.name, scene: sp.scene, ok: true, shots: r.shots, video: r.video, deterministic: r.deterministic, warnings: r.warnings });
    } catch (e) {
      out.push({ name: sp.name, scene: sp.scene, ok: false, na: e.message });
    }
  }
  return { list: out };
});

if (!a['no-perf']) {
  await step('perf', async () => {
    const prev = prevFile('perf.json');
    const r = await bench({ seconds: Number(a['perf-seconds'] ?? 20), seed: 1, out: path.join(dir, 'perf.json'), prev: prev && fs.existsSync(prev) ? prev : null, gpu: !!a.gpu });
    return { line: summaryLine(r), budgets: r.budgets, pass: r.pass, verdict: r.verdict, unmeasured: r.unmeasured, delta: r.delta || null, warnings: r.warnings, fps: r.fps, scene: r.scene, fallback: r.fallback, renderer: r.renderer };
  });
}

if (a.net) {
  await step('net', async () => {
    const f = path.join(ROOT, 'tools/qa/net.mjs');
    if (!fs.existsSync(f)) return { na: 'tools/qa/net.mjs not built yet (S8b)' };
    const r = await run(process.execPath, [f, '--round', round]);
    return { code: r.code, out: r.stdout.trim().split('\n').slice(-5) };
  });
}

if (a.tests) {
  await step('tests', async () => {
    const r = await run(process.execPath, ['--test'], { cwd: ROOT });
    const g = (k) => Number((r.stdout.match(new RegExp(`^# ${k} (\\d+)`, 'm')) || [])[1] ?? NaN);
    return { code: r.code, pass: g('pass'), fail: g('fail'), total: g('tests') };
  });
}

pack.totalMs = Date.now() - T0;
fs.writeFileSync(path.join(dir, 'critic-pack.json'), JSON.stringify(pack, null, 1));
fs.writeFileSync(path.join(dir, 'critic-pack.md'), renderMd(pack));
log(`wrote ${rel(path.join(dir, 'critic-pack.md'))} in ${(pack.totalMs / 1000).toFixed(1)} s`);

// ---------------------------------------------------------------------------
function renderMd(p) {
  const S = p.steps, L = [];
  const pct = (v) => (v === null || v === undefined ? 'n/a' : v < 1 && v >= 0.99995 ? '99.99+%' : `${(100 * v).toFixed(2)}%`);
  const num = (v) => (v === null || v === undefined ? 'n/a' : Number(v).toFixed(3));
  const dl = (cur, prev, isPct) => {
    if (cur == null || prev == null) return '';
    const d = cur - prev;
    if (Math.abs(d) < 1e-9) return ' (=)';
    return isPct ? ` (${d > 0 ? '+' : ''}${(100 * d).toFixed(2)} pp)` : ` (${d > 0 ? '+' : ''}${d.toFixed(3)})`;
  };
  const img = (f) => path.relative(dir, path.join(ROOT, f));
  L.push(`# Critic pack — round ${p.round}`, '');
  L.push(`Generated ${p.time} in ${(p.totalMs / 1000).toFixed(1)} s by \`node tools/qa/critic-pack.mjs --round ${p.round}\`. ` +
    `Previous round for deltas: ${p.prevRound ? `\`${p.prevRound}\`` : 'none'}.`, '');
  const failed = Object.entries(S).filter(([, v]) => !v.ok);
  if (failed.length) L.push(`**Failed steps:** ${failed.map(([k, v]) => `${k} (${v.error})`).join('; ')}`, '');

  // ---- Refcompare ----
  L.push('## 1. Refcompare (style critic)', '');
  const rs = S.refscene, sc = S.score;
  if (rs?.ok) {
    L.push(`Scene \`${rs.scene}\`${rs.fallback ? ` — **fallback: ${rs.fallback} only** (the ref scene is not built yet; figure, ball and goal metrics are n/a)` : ''}. Renderer: ${rs.renderer}.`);
    if (rs.features) L.push(`Features rendered: ${Object.entries(rs.features).map(([k, v]) => `${k} ${v ? 'yes' : 'no'}`).join(', ')}.`);
    if (rs.console?.length) L.push(`Console: ${rs.console.length} warnings/errors (see refcompare/meta.json).`);
    L.push('');
  }
  if (sc?.ok) {
    const s = sc.summary, pv = sc.prev || {};
    const st = (k) => ({ true: 'PASS', false: 'FAIL', null: 'n/a' })[String(s.checks?.[k] ?? null)];
    L.push('| metric | value (Δ vs prev) | target | status |', '|---|---|---|---|');
    const rows = [['palette conformity', 'palette', true, '100%'], ['overall exact', 'overall', true, '—'], ['grass', 'grass', true, '100%'],
      ['lines', 'lines', true, '100%'], ['D arc box', 'dArc', true, '100%'], ['penalty spot', 'spot', true, '100%'],
      ['goal rows 218–255', 'goal', true, '≥ 90% (final 95%)'], ['shadow IoU', 'shadowIoU', false, '≥ 0.75'],
      ['sprite exact (mean)', 'spriteExactMean', true, '≥ 70% (final 85%)'], ['sprite silhouette IoU (mean)', 'spriteIoUMean', false, '≥ 0.80 (final 0.90)'],
      ['sprite shadow IoU (mean)', 'spriteShadowIoUMean', false, '≥ 0.75'], ['histogram L1', 'histogramL1', false, '→ 0']];
    for (const [label, k, isPct, tgt] of rows) L.push(`| ${label} | ${(isPct ? pct : num)(s[k])}${dl(s[k], pv[k], isPct)} | ${tgt} | ${k in (s.checks || {}) ? st(k) : ''} |`);
    L.push(`| sprites passing | ${s.spritesPassing} / ${s.spritesTotal} | 11 / 11 | |`, '');
    L.push(`Full table: [refcompare/score.md](refcompare/score.md).`, '');
    L.push(`![ref | render | diff](refcompare/side_by_side_x2.png)`, '', `Diff heatmap ×4: ![diff](refcompare/diff_x4.png)`, '');
    L.push(`Crops (ref | render | diff): ${fs.readdirSync(path.join(dir, 'refcompare/crops')).map((f) => `[${f.replace(/_x\d+\.png$/, '')}](refcompare/crops/${f})`).join(', ')}`, '');
  }

  // ---- Shots ----
  L.push('## 2. Shots (motion / design critics)', '');
  if (S.shots?.ok) {
    for (const s of S.shots.list) {
      if (!s.ok) { L.push(`- **${s.name}** (\`${s.scene}\`): n/a — ${s.na}`); continue; }
      L.push(`- **${s.name}** (\`${s.scene}\`): ticks ${s.shots.map((x) => `[${x.tick}](${img(x.up)})`).join(', ')}` +
        `${s.video ? `; video [${path.basename(s.video.file)}](${img(s.video.file)}) (${s.video.frames} frames)` : ''}` +
        `${s.deterministic !== null && s.deterministic !== undefined ? `; deterministic re-capture: ${s.deterministic ? 'identical' : '**DIFFERENT**'}` : ''}` +
        `${s.warnings?.length ? `; warnings: ${s.warnings.join('; ')}` : ''}`);
    }
    const first = S.shots.list.find((s) => s.ok && s.shots.length);
    if (first) L.push('', `![${first.name}](${img(first.shots[first.shots.length - 1].up)})`);
    L.push('');
  }

  // ---- Perf ----
  L.push('## 3. Performance (perf critic)', '');
  if (S.perf?.ok) {
    const P = S.perf;
    L.push('`' + P.line + '`', '');
    L.push('| budget (§4.1) | limit | value | status |', '|---|---|---|---|');
    for (const [k, b] of Object.entries(P.budgets)) L.push(`| ${k}${b.stat ? ` (${b.stat})` : ''} | ${b.limit}${k === 'allocs' ? ` (+${b.slack} B slack; noise floor ${b.noiseFloor ?? 'n/a'} B)` : ''} | ${b.value ?? 'n/a'}${b.unit ? ` ${b.unit}` : ''} | ${b.pass === null ? `UNMEASURED${b.note ? ` — ${b.note}` : ''}` : b.pass ? 'PASS' : 'FAIL'} |`);
    if (P.verdict) L.push('', `Budget verdict: **${P.verdict}**${P.unmeasured?.length ? ` (unmeasured: ${P.unmeasured.join(', ')})` : ''}`);
    if (P.delta) L.push('', `Δ vs previous round: ${Object.entries(P.delta).map(([k, v]) => `${k} ${v === null ? 'n/a' : (v > 0 ? '+' : '') + v}`).join(', ')}`);
    for (const w of P.warnings || []) L.push(`- warning: ${w}`);
    L.push('', 'Raw numbers: [perf.json](perf.json).', '');
  } else if (S.perf) L.push(`perf failed: ${S.perf.error}`, '');
  else L.push('skipped (--no-perf)', '');

  if (S.net) L.push('## 4. Net', '', S.net.na ? `n/a — ${S.net.na}` : '```\n' + (S.net.out || []).join('\n') + '\n```', '');
  if (S.tests) L.push('## Tests', '', S.tests.ok ? `node --test: ${S.tests.pass}/${S.tests.total} pass, ${S.tests.fail} fail (exit ${S.tests.code})` : `failed: ${S.tests.error}`, '');
  L.push('## Step timings', '', Object.entries(S).map(([k, v]) => `${k} ${(v.ms / 1000).toFixed(1)} s${v.ok ? '' : ' (FAILED)'}`).join(' · '), '');
  return L.join('\n');
}
