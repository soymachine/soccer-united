// B2/net-determinism-critic — adversarial tests for the S6 sim/AI determinism
// and the S8a net core (codec, loopback, sync). Reviewer tests: they do not
// change src/. Requirements that the current code does not meet are marked
// `todo` with the measured numbers in the message, so the suite stays green
// while the finding stays visible (see docs/tracking/CHANGELOG.md
// "B2/net-determinism-critic").
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  createMatch, createInput, clone, copyInto, hashState, PHASES, ACTS, RESTART_KINDS, AT_NEVER,
  encodeInput, decodeInput, INPUT_FRAME,
} from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import {
  SNAPSHOT_BYTES, INPUT_BYTES, encodeSnapshot, decodeSnapshot, snapshotQuantize, createSnapMeta,
  encodeInputPacket, decodeInputPacket, encodeFull, decodeFull, createFullEncoder,
} from '../src/net/codec.js';
import { mulberry32 } from '../src/engine/math/prng.js';
import { createLoopback } from '../src/net/loopback.js';
import { loadData, makeBot, matchSetup, tapeInput, ROOT } from './helpers/sim-harness.mjs';
import { serve, launchChromium } from './helpers/browser.mjs';
// U4: during the staged foul phases the restart is always the free kick / penalty being awarded (D-U4-game-0)
const FOUL_SEQ = ['foul', 'sendoff', 'reset'];
import { exactHash, runAiMatch, replayLog, runNetCritic } from './helpers/critic-b2-net.mjs';

const D = loadData();
const SETUP = matchSetup(D.teams, { seed: 42, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, { team: 1 }] });
const ND = loadData({ difficulty: 'easy' });
const netSetup = (seed, half = 150) => matchSetup(ND.teams, { seed, home: 'BRA', away: 'SCO', humans: [{ team: 0 }, { team: 1 }], halfLength_s: half });
const log = (...a) => console.log('# critic-b2-net:', ...a);

// ---------------------------------------------------------------------------
// 1. Determinism lint over src/game (sim + AI) and src/net
// ---------------------------------------------------------------------------
const BANNED = /\bMath\s*\.\s*(sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|exp|expm1|log|log1p|log2|log10|pow|hypot|cbrt|random)\b|\*\*|\bDate\s*\.\s*now\b|\bnew\s+Date\b|\bperformance\s*\.\s*now\b|\bcrypto\s*\.\s*getRandomValues\b/;
function strip(src) {
  // comments and string contents → spaces (keeps line numbers)
  let out = '', i = 0;
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < src.length && src[i] !== '\n') { out += ' '; i++; } }
    else if (c === '/' && d === '*') { i += 2; out += '  '; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { out += src[i] === '\n' ? '\n' : ' '; i++; } i += 2; out += '  '; }
    else if (c === '"' || c === "'" || c === '`') { out += c; i++; while (i < src.length && src[i] !== c) { if (src[i] === '\\') { i += 2; out += '  '; continue; } out += src[i] === '\n' ? '\n' : ' '; i++; } out += c; i++; }
    else { out += c; i++; }
  }
  return out;
}
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (p.endsWith(path.join('game', 'view'))) continue; walk(p, out); } else if (/\.m?js$/.test(e.name)) out.push(p);
  }
  return out;
}

test('lint: no transcendental Math.*, Math.random, ** or wall clock in src/game (sim, AI) and src/net', () => {
  const files = [...walk(path.join(ROOT, 'src/game')), ...walk(path.join(ROOT, 'src/net'))];
  assert.ok(files.some((f) => f.includes(`${path.sep}net${path.sep}`)), 'src/net scanned');
  const hits = [], allowed = [];
  for (const f of files) {
    // src/net/platform.js is the one sanctioned wall-clock/entropy boundary of the
    // transport layer (B3/S8b-rooms, DECISIONS D-S8b-3); nothing in it reaches the sim
    if (f.endsWith(path.join('src', 'net', 'platform.js'))) continue;
    const raw = fs.readFileSync(f, 'utf8').split('\n'), code = strip(raw.join('\n')).split('\n');
    code.forEach((line, i) => {
      if (!BANNED.test(line)) return;
      const rel = `${path.relative(ROOT, f)}:${i + 1}`;
      if (/lint-allow:/.test(raw[i])) allowed.push(rel); else hits.push(`${rel}: ${raw[i].trim()}`);
    });
  }
  log(`lint: ${files.length} files, ${hits.length} hits, ${allowed.length} lint-allow (${allowed.join(', ')})`);
  assert.deepEqual(hits, []);
  // lint-allow lines must be presentation-only: none in the sim or net modules
  assert.deepEqual(allowed.filter((a) => !a.startsWith('src/game/camera.js')), []);
});

// ---------------------------------------------------------------------------
// 2. Codec fuzz
// ---------------------------------------------------------------------------
function randomState(r, base) {
  const U = (lo, hi) => lo + (hi - lo) * r.float(), I = (n) => Math.floor(r.float() * n);
  const s = clone(base);
  s.tick = I(2 ** 32); s.phase = PHASES[I(PHASES.length)]; s.half = 1 + I(2); s.clock = U(0, 6553.5);
  s.score = [I(256), I(256)];
  s.restart = r.float() < 0.5 ? null : { kind: RESTART_KINDS.includes(s.phase) ? s.phase : FOUL_SEQ.includes(s.phase) ? (r.float() < 0.5 ? 'penalty' : 'freekick') : s.phase === 'out' ? ['throw', 'goalkick', 'corner'][I(3)] : 'kickoff', /* U57: the run-on before a ball-out restart */ team: I(2), x: U(0, 68), y: U(0, 110), takerId: I(22) };
  const b = s.ball;
  b.x = U(-32, 223.99); b.y = U(-32, 223.99); b.z = U(0, 255.9);
  b.vx = U(-511, 511); b.vy = U(-511, 511); b.vz = U(-511, 511); b.spin = U(-1, 1);
  b.owner = I(23) - 1; b.flags = I(8); b.lastTeam = I(3) - 1; b.at.t = r.float() < 0.3 ? AT_NEVER : U(0, 6);
  s.ctrlOf = [I(23) - 1, I(23) - 1];
  for (const p of s.players) {
    p.x = U(-32, 223.99); p.y = U(-32, 223.99); p.face = U(-10, 10); p.vx = U(-511, 511); p.vy = U(-511, 511);
    p.act = ACTS[I(ACTS.length)]; p.actT = U(0, 6); p.card = I(3); p.sentOff = r.float() < 0.1; p.ctrl = I(3) - 1;
    p.stamina = U(0, 1); p.actDir = U(-4, 4);
  }
  for (const c of s.ctl) { c.fireT = U(-1, 1); c.prevFire = r.float() < 0.5; c.aim = U(-4, 4); c.switchT = U(0, 9); c.atKicker = I(23) - 1; }
  for (const k of Object.keys(s.aux)) s.aux[k] = r.float() < 0.5 ? I(1000) - 1 : U(-50, 50);
  s.aux.ko = 0;   // CUP co-op round: a normal-match fuzz (aux.ko ≠ 0 adds the 231-byte knockout tail; tests/cup-coop.test.mjs)
  s.rngState = I(2 ** 32);
  return s;
}
// snapshot fields as the decoder returns them (timers past one byte saturate by design)
function carried(s) {
  const b = s.ball, g = s.ctrlOf[1];
  const at = b.at.t < AT_NEVER / 2 && b.at.t >= 254 / 60 ? 254 / 60 : b.at.t;
  return {
    tick: s.tick, phase: s.phase, half: s.half, clock: s.clock, score: [...s.score],
    restart: s.restart ? [s.restart.team, s.restart.kind] : null,
    ball: [b.x, b.y, b.z, b.vx, b.vy, b.vz, b.spin, b.owner, b.flags, b.lastTeam, at], ctrlOf: [...s.ctrlOf],
    players: s.players.map((p) => [p.x, p.y, p.face, p.act, p.actT >= 255 / 60 ? 255 / 60 : p.actT, p.card, p.sentOff, p.ctrl]),
    guestVel: g >= 0 ? [s.players[g].vx, s.players[g].vy] : null,
  };
}

test('codec fuzz: 3000 random quantized states round-trip exactly (fields, bytes, meta); FULL is bit-exact', () => {
  const r = mulberry32(0xC0DEC), base = createMatch(SETUP);
  const I = (n) => Math.floor(r.float() * n);
  let fullMax = 0, fullMin = 1e9;
  const fullEnc = createFullEncoder(64);   // starts too small: exercises the buffer growth
  for (let it = 0; it < 3000; it++) {
    const s = randomState(r, base), q = snapshotQuantize(clone(s));
    const meta = { ackInput: I(2 ** 32), echoMs: I(65536), eventSeq: I(256), hostInput: { ang: I(256), mag: I(16), fire: r.float() < 0.5, fire2: r.float() < 0.5 } };
    const bytes = encodeSnapshot(q, meta, 1);
    assert.equal(bytes.byteLength, SNAPSHOT_BYTES);
    const f = createMatch(SETUP), m = createSnapMeta();
    decodeSnapshot(bytes, f, 1, m);
    assert.deepEqual(carried(f), carried(q), `iteration ${it}`);
    assert.deepEqual([m.tick, m.ackInput, m.echoMs, m.eventSeq, m.hostInput], [q.tick, meta.ackInput, meta.echoMs, meta.eventSeq, meta.hostInput]);
    assert.deepEqual(encodeSnapshot(f, meta, 1), bytes, 're-encode gives the same bytes');
    // FULL: bit-exact for any (unquantized) state, into a state built from another setup
    const fb = fullEnc.encode(s), g = createMatch({ seed: 9 });
    fullMax = Math.max(fullMax, fb.byteLength); fullMin = Math.min(fullMin, fb.byteLength);
    decodeFull(fb, g);
    assert.equal(exactHash(g), exactHash(s), `FULL exact, iteration ${it}`);
  }
  assert.ok(fullMax - fullMin <= 40, `FULL size only varies with restart/form strings: ${fullMin}..${fullMax}`);
  assert.ok(fullMax < 4096, 'FULL fits the default encoder buffer');
  log(`FULL keyframe ${fullMin}..${fullMax} B over 3000 random states`);
});

test('codec boundaries: grid edges, clamping, negative zero, saturating timers, ±π facing', () => {
  const s = createMatch(SETUP), b = s.ball;
  const enc = (st) => { const f = createMatch(SETUP); decodeSnapshot(encodeSnapshot(st, {}, 1), f, 1); return f; };
  // exact grid extremes survive
  b.x = -48; b.y = 65535 / 128 - 48; b.z = 65535 / 256; b.vx = -512; b.vy = 32767 / 64; b.vz = -0; b.spin = -1;
  s.players[0].x = -48; s.players[0].face = Math.PI; s.players[1].face = -Math.PI; s.players[2].face = -0;
  let f = enc(s);
  assert.deepEqual([f.ball.x, f.ball.y, f.ball.z, f.ball.vx, f.ball.vy, f.ball.spin], [-48, 65535 / 128 - 48, 65535 / 256, -512, 32767 / 64, -1]);
  assert.ok(Object.is(f.ball.vz, 0), 'no -0 from the codec');
  assert.equal(f.players[0].x, -48);
  assert.equal(f.players[1].face, f.players[0].face, '−π and +π encode alike');
  assert.ok(Object.is(f.players[2].face, 0));
  // out of range clamps (and snapshotQuantize agrees with the decoder)
  b.x = -100; b.y = 1e6; b.z = -3; b.vx = 1e5; b.vy = -1e5; b.spin = 7; s.players[3].actT = 99;
  f = enc(s);
  const q = snapshotQuantize(clone(s));
  assert.deepEqual([f.ball.x, f.ball.y, f.ball.z, f.ball.vx, f.ball.vy, f.ball.spin], [q.ball.x, q.ball.y, q.ball.z, q.ball.vx, q.ball.vy, q.ball.spin]);
  assert.deepEqual([f.ball.x, f.ball.z, f.ball.spin], [-48, 0, 1]);
  assert.equal(f.players[3].actT, 255 / 60, 'actT saturates at 255 ticks');
  // u32 tick wrap and u8 score clamp
  s.tick = 2 ** 32 + 5; s.score = [300, 0];
  f = enc(s);
  assert.equal(f.tick, 5, 'tick is u32 (wraps)');
  assert.equal(f.score[0], 255, 'score clamps at 255');
  // a short/foreign packet is rejected
  assert.throws(() => decodeSnapshot(new Uint8Array(SNAPSHOT_BYTES - 1).fill(1), createMatch(SETUP)));
  assert.throws(() => decodeFull(new Uint8Array(10).fill(5), createMatch(SETUP)));
});

test('INPUT packet fuzz: exact 33 B (U10: 3-byte frames, was 25), every frame round-trips, negative ticks neutral, truncation safe', () => {
  const r = mulberry32(77), ring = new Uint8Array(128 * INPUT_FRAME), mask = 127, inp = createInput(), out = createInput();
  for (let it = 0; it < 2000; it++) {
    for (let k = 0; k < 128 * INPUT_FRAME; k += INPUT_FRAME) {
      inp.ang = Math.floor(r.float() * 256); inp.mag = Math.floor(r.float() * 16); inp.fire = r.float() < 0.5; inp.fire2 = r.float() < 0.5; inp.shoot = r.float() < 0.5; inp.thru = r.float() < 0.5;   // U9: + THRU
      inp.sprint = r.float() < 0.5;   // U10: + SPRINT
      inp.keeper = r.float() < 0.5;   // U11: + KEEPER
      inp.skReq = Math.floor(r.float() * 50);   // U56: + right-stick dribble request (0..SKREQ.MAX)
      encodeInput(inp, ring, k);
    }
    const newest = it % 5 === 0 ? (it % 10) : Math.floor(r.float() * 4e9);   // includes 0..9 (pre-start ticks)
    const ms = Math.floor(r.float() * 1e7);
    const pkt = encodeInputPacket(newest, ms, it, ring, mask);
    assert.equal(pkt.byteLength, INPUT_BYTES);
    const d = decodeInputPacket(pkt);
    assert.equal(d.newestTick, newest >>> 0); assert.equal(d.sendMs, ms & 0xffff); assert.equal(d.ackSnap, it & 255); assert.equal(d.n, 8);
    for (let k = 0; k < 8; k++) {
      const t = newest - 7 + k;
      decodeInput(d.data, k * INPUT_FRAME, out);
      if (t < 0) { assert.deepEqual(out, { ang: 0, mag: 0, fire: false, fire2: false, shoot: false, thru: false, sprint: false, keeper: false, skReq: 0 }); continue; }
      assert.deepEqual(out, decodeInput(ring, (t & mask) * INPUT_FRAME, createInput()), `tick ${t}`);
    }
  }
  // a truncated packet decodes only the frames it holds
  const pkt = encodeInputPacket(100, 1, 1, ring, mask);
  assert.equal(decodeInputPacket(pkt.subarray(0, 9 + INPUT_FRAME * 3)).n, 3);
  assert.equal(decodeInputPacket(pkt.subarray(0, 9 + INPUT_FRAME * 3 + 2)).n, 3);   // a partial frame is not read
});

// ---------------------------------------------------------------------------
// 3. Sim determinism: FULL keyframe continuation, long run, Node vs Chromium
// ---------------------------------------------------------------------------
test('FULL keyframe mid-match → a fresh sim on the decoded state continues bit-identically (1200 ticks)', () => {
  const st = createMatch(SETUP), sim = createSim(D.T), inp = [createInput(), createInput()];
  for (let t = 0; t < 2500; t++) { tapeInput(0, t, inp[0]); tapeInput(1, t, inp[1]); sim.step(st, inp); }
  const g = createMatch({ seed: 1234 });            // different setup: everything must come from the keyframe
  decodeFull(encodeFull(st), g);
  const sim2 = createSim(D.T);
  for (let t = 2500; t < 3700; t++) {
    tapeInput(0, t, inp[0]); tapeInput(1, t, inp[1]);
    sim.step(st, inp); sim2.step(g, inp);
    if (t % 100 === 0) assert.equal(exactHash(g), exactHash(st), `tick ${t}`);
  }
  assert.equal(exactHash(g), exactHash(st));
});

test('Node vs Chromium: a full AI-vs-AI match gives bit-identical exact hashes over 3600 ticks', { timeout: 120000 }, async (t) => {
  const node = runAiMatch(D.T, D.teams, 3600, 600, 11);
  log(`AI match 3600 ticks: exact ${node.exact.map((h) => h.toString(16)).join(' ')}; grid ${node.grid}; score ${node.score}; goals ${node.goals}`);
  assert.ok(node.goals >= 0 && node.phase !== undefined);
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const page = await browser.newPage();
    await page.goto(`${srv.url}/__blank`);
    const inB = await page.evaluate(async () => {
      const { makeTuning } = await import('/src/game/tuning.js');
      const { attachFormations } = await import('/src/game/teams.js');
      const { runAiMatch } = await import('/tests/helpers/critic-b2-net.mjs');
      const get = (p) => fetch(p).then((r) => r.json());
      const raw = {};
      for (const n of ['render', 'gameplay', 'ai', 'camera', 'anim']) raw[n] = await get(`/data/tuning/${n}.json`);
      const T = makeTuning(raw);
      attachFormations(T, await get('/data/formations.json'));
      return runAiMatch(T, await get('/data/teams.json'), 3600, 600, 11);
    });
    assert.deepEqual(inB, node);
  } finally {
    await browser.close();
    await srv.close?.();
  }
});

// ---------------------------------------------------------------------------
// 4. Loopback under abuse
// ---------------------------------------------------------------------------
const BURST = { everyS: 5, lenS: 1, reorder: 0.6, reorderMs: 120 };   // 1 s in 5: 60 % of packets held up to 120 ms

function checkReplay(r, setup, every = 600) {
  const rep = replayLog(ND.T, setup, r.log, every);
  assert.equal(exactHash(rep.state), exactHash(r.hs), 'host state = replay of the consumed input log');
  assert.equal(r.keyBad, 0, `${r.keyBad}/${r.keyChecked} FULL keyframes differ from the host state at their tick`);
  assert.ok(r.keyChecked > 0);
}

test('loopback RTT 250 ms (125 ± 25 one-way), 10 % loss, 5 % dup, reorder bursts: no lost presses, p95 < 0.85 m, host = replay', { timeout: 120000 }, () => {
  const rows = [];
  for (const seed of [1, 2, 3]) {
    const setup = netSetup(seed);
    const r = runNetCritic({ T: ND.T, setup, makeBot, ticks: 3600, latencyMs: 125, jitterMs: 25, loss: 0.1, dup: 0.05, linkSeed: 20 + seed, burst: BURST });
    rows.push(`seed ${seed}: p50 ${r.p50.toFixed(3)} p95 ${r.p95.toFixed(3)} p99 ${r.p99.toFixed(3)} max ${r.max.toFixed(2)} m; presses ${r.applied}/${r.presses} (forced ${r.forced}); misses ${r.misses} late ${r.late}; rtt ${r.rtt.toFixed(0)} lead+ ${r.leadExtra}; keyframes ${r.keyChecked}`);
    assert.equal(r.applied, r.presses, 'every guest press applied exactly once');
    // U55 (D-U55-7): the worst of the 3 seeds moves with the match (U54 0.62 / 0.29 / 0.23 m, U55 0.36 / 0.21 / 0.71 m; mean 0.38 → 0.43): 0.65 → 0.75; U89 (+ 7 % pace): 0.77 measured → 0.85
    assert.ok(r.p95 < 0.85, `p95 ${r.p95}`);   // U8 (D-U8-2): × 1.3 for 30 % faster players (0.60 measured)   // §8 target 0.3 m is for RTT 150 / 5 %; here 0.09–0.41 m over 12 runs
    assert.equal(r.paused, 0);
    checkReplay(r, setup);
  }
  for (const row of rows) log(`RTT 250 ${row}`);
});

test('loopback one-way 250 ms (RTT 500), 10 % loss, reorder bursts: no lost presses, host = replay (error reported)', { timeout: 120000 }, () => {
  const setup = netSetup(4);
  const r = runNetCritic({ T: ND.T, setup, makeBot, ticks: 3600, latencyMs: 250, jitterMs: 25, loss: 0.1, linkSeed: 4, burst: BURST });
  log(`RTT 500: p50 ${r.p50.toFixed(3)} p95 ${r.p95.toFixed(3)} p99 ${r.p99.toFixed(3)} max ${r.max.toFixed(2)} m; presses ${r.applied}/${r.presses}; misses ${r.misses}; lead+ ${r.leadExtra}`);
  assert.equal(r.applied, r.presses);
  checkReplay(r, setup);
});

const OUTAGE = { silenceMs: 3000, releaseAfter: 12 };    // hold fire 0.2 s (a medium shot), link cut 5 ticks into the hold
let outageRun = null;
const outage = () => (outageRun ??= runNetCritic({ T: ND.T, setup: netSetup(5), makeBot, ticks: 4800, latencyMs: 50, jitterMs: 5, loss: 0, linkSeed: 3, outage: OUTAGE }));

test('guest disconnect mid-kick (3 s): host warns, pauses, resumes; no press lost; host = replay', () => {
  const r = outage();
  log(`outage: hold at ${r.holdAt}, cut ${r.cutAt}, back ${r.backAt}; paused ${r.paused} ticks; shots by the silent guest ${JSON.stringify(r.silentShots)}; ` +
    `real input again ${r.reconnectToRealInput} ticks after reconnect; lead ${r.leadBefore.toFixed(1)} → ${r.leadAfter.toFixed(1)} ticks (lead+ ${r.leadExtra}); jumps ${r.jumps}`);
  assert.ok(r.cutAt > 0 && r.backAt > r.cutAt, 'the outage happened');
  assert.ok(r.paused > 0, 'host paused while the guest was silent');
  assert.equal(r.applied, r.presses);
  assert.ok(r.reconnectToRealInput >= 0, 'host gets real guest input again');
  checkReplay(r, netSetup(5));
});

// B2-fix-net: was a power-1 shot 37 ticks after the last real input; now the host releases
// the hold after missReleaseTicks misses (power ≈ 0.2, 15 ticks after the last real input)
test('guest disconnect mid-kick: no full-power shot the guest never made (released at 0.2 s while silent)', () => {
  const r = outage();
  const full = r.silentShots.filter((s) => s.power >= 0.99);
  assert.deepEqual(full, [], `host shot for the silent guest: ${JSON.stringify(r.silentShots)}`);
});

// B2-fix-net: was lead 6.1 → 9.2 (leadExtra 3), real input 60–85 ticks after reconnect, 9 jumps
test('after a reconnect the guest lead returns to its pre-outage value (no permanent extra input delay)', () => {
  const r = outage();
  assert.ok(r.leadAfter <= r.leadBefore + 1, `lead ${r.leadBefore.toFixed(1)} → ${r.leadAfter.toFixed(1)} ticks, leadExtra ${r.leadExtra}`);
  assert.ok(r.reconnectToRealInput <= 30, `host first used a real guest input ${r.reconnectToRealInput} ticks after reconnect`);
});

test('loopback: a reliable send at loss = 1 terminates (retransmits capped) and is still delivered in order', () => {
  const link = createLoopback({ latencyMs: 10, loss: 1, seed: 3 });
  const got = [];
  link.b.onmessage = (c, d) => got.push(d);
  link.a.send('r', 'one'); link.a.send('r', 'two'); link.a.send('u', new Uint8Array([1]));
  assert.equal(link.a.stats.retransmits, 100, '50 retransmits per reliable packet');
  link.advance(1e6);
  assert.deepEqual(got, ['one', 'two'], 'reliable delivered in order, unreliable dropped');
});

test('10-minute net match (36 000 ticks, RTT 250, 10 % loss): host = replay at every minute; every keyframe exact', { timeout: 300000 }, () => {
  const setup = netSetup(7, 300);
  const r = runNetCritic({ T: ND.T, setup, makeBot, ticks: 36000, latencyMs: 125, jitterMs: 25, loss: 0.1, linkSeed: 7, burst: BURST });
  // replay checkpoints every minute
  const rep = replayLog(ND.T, setup, r.log, 3600);
  assert.ok(rep.hashes.size >= 10, `${rep.hashes.size} checkpoints`);
  checkReplay(r, setup, 3600);
  // and the replay is itself reproducible (two replays, same checkpoints)
  const rep2 = replayLog(ND.T, setup, r.log, 3600);
  assert.deepEqual([...rep2.hashes], [...rep.hashes]);
  log(`10 min: ${r.hs.tick} host ticks, score ${r.hs.score}, phase ${r.hs.phase}; keyframes checked ${r.keyChecked}; presses ${r.applied}/${r.presses}; p95 ${r.p95.toFixed(3)} max ${r.max.toFixed(2)} m; grid hash ${hashState(r.hs) >>> 0}`);
});

// ---------------------------------------------------------------------------
// 5. Allocation and step time
// ---------------------------------------------------------------------------
function allocProbe(mode) {
  const res = spawnSync(process.execPath, ['--expose-gc', '--min-semi-space-size=256', '--max-semi-space-size=256',
    path.join(ROOT, 'tools/qa/critic-b2-alloc.mjs'), mode], { encoding: 'utf8', timeout: 120000 });
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout.trim().split('\n').pop());
}
let simProbe = null;
const simAlloc = () => (simProbe ??= allocProbe('sim'));

test('sim + AI step time (22 AI players): mean and p99 ≤ 0.3 ms', { timeout: 120000 }, () => {
  const p = simAlloc();
  log(`sim+AI step: mean ${p.meanMs.toFixed(4)} ms, p99 ${p.p99Ms.toFixed(4)} ms, max ${p.maxMs.toFixed(3)} ms`);
  assert.ok(p.meanMs <= 0.3, `mean ${p.meanMs}`);
  assert.ok(p.p99Ms <= 0.3, `p99 ${p.p99Ms}`);
});

// B3/sim-alloc-balance: measured with the warm steady-state probe
// (tests/helpers/sim-alloc-probe.mjs: physics warm-up + 6 warm-up matches, then
// 9 GC-free 1000-tick windows); D-ORC-5 budget is 0 B + 8 B slack.
function warmSimProbe(seed) {
  const res = spawnSync(process.execPath, ['--expose-gc', '--min-semi-space-size=256', '--max-semi-space-size=256',
    path.join(ROOT, 'tests/helpers/sim-alloc-probe.mjs'), '--seed', String(seed)], { encoding: 'utf8', timeout: 180000 });
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout.trim().split('\n').pop());
}
test('sim + AI: zero steady-state heap allocation per tick', { timeout: 200000,
  todo: 'B3: 64–80 B/tick median on seeds 3/11 (was ~4.6 KB), more on seeds where a rare-event deopt leaves keeperThink/possession interpreted (see CHANGELOG B3/sim-alloc-balance)' }, () => {
  const p = warmSimProbe(3);
  log(`sim+AI heap (warm): ${p.bytesPerTick?.toFixed(1)} B/tick median (min ${p.minBytesPerTick?.toFixed(1)}, max ${p.maxBytesPerTick?.toFixed(1)})`);
  assert.ok(p.windows >= 3, 'enough GC-free windows');
  assert.ok(p.bytesPerTick <= 8, `${p.bytesPerTick} B/tick`);
});

test('state.copyInto allocates nothing in steady state (as documented)', () => {   // B2-fix-game: specialised MatchState copy (was ~6.5 KB/call)
  const st = createMatch(SETUP), sim = createSim(D.T);
  for (let i = 0; i < 1000; i++) sim.step(st, [null, null]);
  const d = clone(st);
  for (let i = 0; i < 5000; i++) copyInto(d, st);
  const h0 = process.memoryUsage().heapUsed;
  for (let i = 0; i < 500; i++) copyInto(d, st);
  const per = (process.memoryUsage().heapUsed - h0) / 500;
  assert.ok(per < 64, `${per.toFixed(0)} B per copyInto`);
});

test('net loop (host.tick + guest.frame, RTT 150): heap allocation per frame stays small', { timeout: 120000 }, () => {   // B2-fix-game: was ~110 KB/frame
  const p = allocProbe('net');
  log(`net frame: ${p.bytesPerTick?.toFixed(0)} B/frame, mean ${p.meanMs.toFixed(3)} ms, p99 ${p.p99Ms.toFixed(3)} ms, max ${p.maxMs.toFixed(2)} ms`);
  assert.ok(p.bytesPerTick < 8192, `${p.bytesPerTick} B/frame`);
});
