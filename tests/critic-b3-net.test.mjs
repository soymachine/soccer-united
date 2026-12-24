// B3/net-e2e-critic — strict end-to-end + security review of online play
// (src/net/room.js, broker.js, rtc.js, sync.js, server/broker.mjs).
//
// Node part (always runs, fast):
//   - server/broker.mjs resource limits: max clients, frame size, message rate,
//     idle reaping, invalid ids, protocol violations, relay to offline ids;
//   - broker DoS probes (fragmented-message CPU cost, control-frame flood);
//   - sync.js host fed malformed packets: must not throw, must not change the
//     authoritative state (non-INPUT junk) and must stay finite (INPUT junk);
//   - room.js version handshake at the OFFER level (Node host + raw broker client).
// Browser part (Playwright + Chromium, real WebRTC between two pages, local broker):
//   - 2-minute match joined through a '#join=CODE' link: RTT, snapshot rate,
//     prediction error, hash consistency, kick-press delivery, broker traffic audit;
//   - lossy / delayed DataChannels (send() wrapper) and CDP network throttling;
//   - malformed packets injected by a malicious guest into the host;
//   - guest reload → rejoin via #join link + localStorage token; host tab killed;
//   - two rooms at once; invalid / missing / expired codes; rejoin after the window.
//   - live 0.peerjs.com run (skipped when unreachable or SU_SKIP_LIVE=1).
// Known defects were `todo` with the measured numbers; B3-fix-net fixed the four listed
// ones (broker fragment/PING DoS, JSON "null") and turned them into plain tests.
// SU_CRITIC_PLAY_S shortens the long play phase (default 120).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import crypto from 'node:crypto';
import { startBroker } from '../server/broker.mjs';
import { createMatch, createInput, hashState, encodeInput, INPUT_FRAME } from '../src/game/state.js';
import { MSG, INPUT_BYTES, encodeInputPacket } from '../src/net/codec.js';
import { createHost } from '../src/net/sync.js';
import { createRoom, hostIdFor, parseJoinHash, normalizeCode } from '../src/net/room.js';
import { loadData, tapeInput, matchSetup } from './helpers/sim-harness.mjs';
import { serve, launchChromium } from './helpers/browser.mjs';
import { bootRoomPage } from './helpers/room-page.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ===========================================================================
// raw WebSocket client (masked frames) for poking server/broker.mjs
// ===========================================================================
function wsFrame(op, payload, fin = true) {
  const d = Buffer.isBuffer(payload) ? payload : Buffer.from(payload ?? '');
  const n = d.length, m = crypto.randomBytes(4);
  let h;
  if (n < 126) { h = Buffer.alloc(2); h[1] = 0x80 | n; }
  else if (n < 65536) { h = Buffer.alloc(4); h[1] = 0x80 | 126; h.writeUInt16BE(n, 2); }
  else { h = Buffer.alloc(10); h[1] = 0x80 | 127; h.writeBigUInt64BE(BigInt(n), 2); }
  h[0] = (fin ? 0x80 : 0) | op;
  const md = Buffer.from(d);
  for (let i = 0; i < n; i++) md[i] ^= m[i & 3];
  return Buffer.concat([h, m, md]);
}

/** Open a raw socket, upgrade with id/token; collects text messages and the close code. */
async function rawClient(port, { id, token = 'tok', key = 'peerjs', path = '/peerjs' } = {}) {
  const s = net.connect(port, '127.0.0.1');
  await new Promise((r, j) => { s.once('connect', r); s.once('error', j); });
  const c = { s, msgs: [], closeCode: null, ended: false, bytes: 0 };
  let buf = Buffer.alloc(0), upgraded = false;
  s.on('data', (d) => {
    c.bytes += d.length;
    buf = Buffer.concat([buf, d]);
    if (!upgraded) {
      const i = buf.indexOf('\r\n\r\n');
      if (i < 0) return;
      c.status = buf.subarray(0, i).toString().split(' ')[1];
      upgraded = true; buf = buf.subarray(i + 4);
    }
    for (;;) {
      if (buf.length < 2) break;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (buf.length < off + len) break;
      const op = buf[0] & 0x0f, p = buf.subarray(off, off + len);
      if (op === 1) { try { c.msgs.push(JSON.parse(p.toString())); } catch { c.msgs.push(p.toString()); } }
      if (op === 8) c.closeCode = p.length >= 2 ? p.readUInt16BE(0) : 1005;
      buf = buf.subarray(off + len);
    }
  });
  s.on('close', () => { c.ended = true; });
  s.on('error', () => { c.ended = true; });
  const q = new URLSearchParams({ key, ...(id ? { id } : {}), token });
  s.write(`GET ${path}?${q} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n`
    + `Sec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
  c.send = (obj) => { if (!s.destroyed) s.write(wsFrame(1, typeof obj === 'string' ? obj : JSON.stringify(obj))); };
  c.raw = (b) => { if (!s.destroyed) s.write(b); };
  c.wait = async (pred, ms = 2000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred(c)) return true; await sleep(10); } return false; };
  c.close = () => s.destroy();
  await c.wait((x) => x.msgs.length > 0 || x.ended, 2000);
  return c;
}
const isOpen = (c) => c.msgs.some((m) => m?.type === 'OPEN');

/** Max event-loop stall (ms) while `fn` runs plus `ms` afterwards. */
async function loopLag(fn, ms) {
  let max = 0, last = performance.now();
  const iv = setInterval(() => { const n = performance.now(); max = Math.max(max, n - last - 10); last = n; }, 10);
  await fn();
  await sleep(ms);
  clearInterval(iv);
  return max;
}

// ===========================================================================
// server/broker.mjs: limits and protocol enforcement
// ===========================================================================
test('broker: registration, max clients, id rules, ID-TAKEN and same-token rebind', async () => {
  const b = await startBroker({ port: 0, maxClients: 3 });
  try {
    const a = await Promise.all([1, 2, 3].map((i) => rawClient(b.port, { id: `c${i}` })));
    assert.ok(a.every(isOpen), 'three clients OPEN');
    const d = await rawClient(b.port, { id: 'c4' });
    assert.equal(d.msgs[0]?.type, 'ERROR', 'the 4th client is refused at maxClients=3');
    assert.ok(await d.wait((x) => x.ended), 'and its socket closed');
    const taken = await rawClient(b.port, { id: 'c1', token: 'other' });
    assert.equal(taken.msgs[0]?.type, 'ID-TAKEN');
    const rebind = await rawClient(b.port, { id: 'c2', token: 'tok' });
    assert.ok(isOpen(rebind), 'same id + same token re-binds (reconnect)');
    assert.ok(await a[1].wait((x) => x.ended), 'the replaced socket is closed');
    for (const bad of ['../x', 'a b', 'x'.repeat(65), 'é']) {
      const c = await rawClient(b.port, { id: bad });
      assert.equal(c.msgs[0]?.type, 'ERROR', `id ${JSON.stringify(bad)} rejected`);
    }
    const noTok = await rawClient(b.port, { id: 'zz', token: '' });
    assert.equal(noTok.msgs[0]?.type, 'ERROR', 'empty token rejected');
    for (const c of [...a, rebind]) c.close();
  } finally { await b.close(); }
});

test('broker: relay, EXPIRE for offline ids, protocol violations close the socket', async () => {
  const b = await startBroker({ port: 0 });
  try {
    const h = await rawClient(b.port, { id: 'host1' }), g = await rawClient(b.port, { id: 'guest1' });
    g.send({ type: 'OFFER', dst: 'host1', payload: { sdp: { type: 'offer', sdp: 'x' }, connectionId: 'dc_1' } });
    assert.ok(await h.wait((x) => x.msgs.some((m) => m.type === 'OFFER')), 'OFFER relayed');
    const off = h.msgs.find((m) => m.type === 'OFFER');
    assert.equal(off.src, 'guest1', 'src is set by the server (cannot be spoofed)');
    g.send({ type: 'OFFER', dst: 'nobody', src: 'host1', payload: {} });
    assert.ok(await g.wait((x) => x.msgs.some((m) => m.type === 'EXPIRE' && m.src === 'nobody')), 'EXPIRE for an offline id');
    // spoofed src is overwritten
    g.send({ type: 'CANDIDATE', dst: 'host1', src: 'someoneelse', payload: { candidate: {} } });
    assert.ok(await h.wait((x) => x.msgs.some((m) => m.type === 'CANDIDATE')));
    assert.equal(h.msgs.find((m) => m.type === 'CANDIDATE').src, 'guest1');
    // violations
    const cases = [
      ['LEAVE', { type: 'LEAVE', dst: 'host1' }], ['unknown type', { type: 'FOO', dst: 'host1', payload: {} }],
      ['to self', { type: 'OFFER', dst: 'v', payload: {} }], ['payload not object', { type: 'OFFER', dst: 'host1', payload: 'x' }],
      ['not JSON', '{oops'], ['JSON null', 'null'], ['no dst', { type: 'OFFER', payload: {} }],
    ];
    for (const [what, m] of cases) {
      const v = await rawClient(b.port, { id: 'v' });
      v.send(m);
      assert.ok(await v.wait((x) => x.ended), `${what}: socket closed`);
    }
    const bin = await rawClient(b.port, { id: 'v' });
    bin.raw(wsFrame(2, Buffer.from([1, 2, 3])));
    assert.ok(await bin.wait((x) => x.ended) && bin.closeCode === 1003, `binary frame → 1003 (${bin.closeCode})`);
    const unmasked = await rawClient(b.port, { id: 'v' });
    unmasked.raw(Buffer.from([0x81, 0x02, 0x7b, 0x7d]));
    assert.ok(await unmasked.wait((x) => x.ended) && unmasked.closeCode === 1002, 'unmasked client frame → 1002');
    assert.ok(isOpen(h) && !h.ended, 'the victim host is unaffected by all of the above');
    h.close(); g.close();
  } finally { await b.close(); }
});

test('broker: frame size 64 KB → 1009, rate 50 msg/s → 1008, idle reaping, max id age', async () => {
  const b = await startBroker({ port: 0, idleMs: 600, maxAgeMs: 2500 });
  try {
    const big = await rawClient(b.port, { id: 'big' });
    big.raw(wsFrame(1, Buffer.alloc(70000, 32)));
    assert.ok(await big.wait((x) => x.ended), 'oversized frame closes');
    assert.equal(big.closeCode, 1009);
    // 64 KB+ announced via the 64-bit length is refused before buffering
    const huge = await rawClient(b.port, { id: 'huge' });
    const hdr = Buffer.alloc(14); hdr[0] = 0x81; hdr[1] = 0x80 | 127; hdr.writeBigUInt64BE(1n << 40n, 2);
    huge.raw(hdr);
    assert.ok(await huge.wait((x) => x.ended) && huge.closeCode === 1009, '2^40-byte frame header → 1009 at once');
    // fragmented message totalling > 64 KB
    const frag = await rawClient(b.port, { id: 'frag' });
    frag.raw(wsFrame(1, Buffer.alloc(40000, 32), false)); frag.raw(wsFrame(0, Buffer.alloc(40000, 32), true));
    assert.ok(await frag.wait((x) => x.ended) && frag.closeCode === 1009, 'fragmented 80 KB → 1009');

    const fast = await rawClient(b.port, { id: 'fast' });
    for (let i = 0; i < 120; i++) fast.send({ type: 'HEARTBEAT' });
    assert.ok(await fast.wait((x) => x.ended), '120 heartbeats in a burst close the socket');
    assert.equal(fast.closeCode, 1008);
    const steady = await rawClient(b.port, { id: 'steady' });
    for (let i = 0; i < 20; i++) { steady.send({ type: 'HEARTBEAT' }); await sleep(30); }
    assert.ok(!steady.ended, '~33 msg/s is allowed');

    const idle = await rawClient(b.port, { id: 'idle' });
    assert.ok(isOpen(idle));
    assert.ok(await idle.wait((x) => x.ended, 3000), 'a silent socket is reaped after idleMs');
    // max age: heartbeat keeps it alive past idleMs, but the id still expires at maxAgeMs
    const old = await rawClient(b.port, { id: 'old' });
    const t0 = Date.now();
    const hb = setInterval(() => old.send({ type: 'HEARTBEAT' }), 200);
    await old.wait((x) => x.ended, 6000);
    clearInterval(hb);
    const age = Date.now() - t0;
    assert.ok(old.ended && age >= 2000 && age < 5000, `id expired at maxAgeMs (${age} ms)`);
    steady.close();
  } finally { await b.close(); }
});

test('broker: random garbage on raw TCP and on upgraded sockets never crashes the server', async () => {
  const b = await startBroker({ port: 0 });
  try {
    const ok = await rawClient(b.port, { id: 'survivor' });
    let seed = 12345;
    const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed; };
    for (let i = 0; i < 60; i++) {
      const c = i % 2 ? await rawClient(b.port, { id: `g${i}` }) : null;
      const s = c?.s ?? net.connect(b.port, '127.0.0.1');
      if (!c) await new Promise((r) => s.once('connect', r));
      const junk = Buffer.alloc(1 + (rnd() % 3000)); for (let k = 0; k < junk.length; k++) junk[k] = rnd() & 255;
      s.on('error', () => {});
      s.write(junk);
      await sleep(5);
      s.destroy();
    }
    ok.send({ type: 'HEARTBEAT' });
    await sleep(100);
    assert.ok(!ok.ended, 'an honest client survives 60 garbage connections');
    const r = await fetch(`http://127.0.0.1:${b.port}/`);
    assert.equal(r.status, 200, 'HTTP health check still answers');
    ok.close();
  } finally { await b.close(); }
});

test('broker DoS: a 420 KB burst of 1-byte continuation frames must not stall the event loop', async () => {
  const b = await startBroker({ port: 0 });
  try {
    const c = await rawClient(b.port, { id: 'atk' });
    const parts = [wsFrame(1, '{', false)];
    for (let i = 0; i < 60000; i++) parts.push(wsFrame(0, ' ', false));
    const lag = await loopLag(async () => c.raw(Buffer.concat(parts)), 2500);
    test.diagnostic?.(`stall ${lag.toFixed(0)} ms`);
    c.close();
    assert.ok(lag < 250, `event loop stalled ${lag.toFixed(0)} ms`);
  } finally { await b.close(); }
});

test('broker DoS: control frames (PING) are counted against the message rate', async () => {
  const b = await startBroker({ port: 0 });
  try {
    const c = await rawClient(b.port, { id: 'pinger' });
    const one = wsFrame(9, Buffer.alloc(100, 120));
    c.raw(Buffer.concat(Array(20000).fill(one)));
    await c.wait((x) => x.ended, 2000);
    assert.ok(c.ended, `20 000 pings in a burst should close the socket (got ${c.bytes} bytes of PONG back, open=${!c.ended})`);
  } finally { await b.close(); }
});

test('broker DoS (B3-fix-net): per-address connection cap, slow readers, half-open sockets', async () => {
  const b = await startBroker({ port: 0, maxPerIp: 4, maxBuffered: 256 * 1024 });
  try {
    const cs = [];
    for (let i = 0; i < 6; i++) cs.push(await rawClient(b.port, { id: `ip${i}` }));
    assert.deepEqual(cs.map((c) => c.status), ['101', '101', '101', '101', '429', '429'], 'only maxPerIp sockets per address');
    // a client that disconnects without a CLOSE frame frees its id and its slot at once
    cs[0].close(); await sleep(100);
    assert.ok(!b.clients.has('ip0'), 'half-open socket dropped');
    const again = await rawClient(b.port, { id: 'ip0' });
    assert.equal(again.status, '101', 'slot reusable');
    // a receiver that never reads is destroyed once its unsent output passes maxBuffered
    for (const c of [...cs, again]) c.close();
    await sleep(100);
    const rx = await rawClient(b.port, { id: 'slowrx' });
    rx.s.pause();
    const tx = await rawClient(b.port, { id: 'tx' });
    const big = { type: 'OFFER', dst: 'slowrx', payload: { sdp: 'x'.repeat(60000) } };
    for (let r = 0; r < 4 && !b.stats.slowClosed; r++) { for (let i = 0; i < 40; i++) tx.send(big); await sleep(1000); }
    assert.ok(b.stats.slowClosed >= 1, `slow reader destroyed (relayed ${b.stats.relayed})`);
    assert.ok(!b.clients.has('slowrx'));
    rx.close(); tx.close();
  } finally { await b.close(); }
});

// ===========================================================================
// sync.js host: malformed inbound packets
// ===========================================================================
const D = loadData();
const SETUP = matchSetup(D.teams, { seed: 5, home: 'BRA', away: 'SCO', humans: [{ team: 0 }, { team: 1 }] });

/** Run a host for `ticks` with a legit guest input stream; `junk(t, host)` may inject packets before each tick. */
function runHost(ticks, junk) {
  const state = createMatch(SETUP);
  const host = createHost({ T: D.T, state, guestSlot: 1, send: () => {} });
  const ring = new Uint8Array(128 * INPUT_FRAME), hin = createInput(), gin = createInput();
  let thrown = 0, firstErr = null;
  for (let t = 0; t < ticks; t++) {
    tapeInput(1, t, gin); encodeInput(gin, ring, (t & 127) * INPUT_FRAME);
    host.receive('u', encodeInputPacket(t, (t * 16) & 0xffff, 0, ring, 127));
    if (junk) { try { junk(t, host); } catch (e) { thrown++; firstErr ??= e; } }
    tapeInput(0, t, hin);
    host.tick(hin, t * (1000 / 60));
  }
  return { state, host, thrown, firstErr };
}
const finiteState = (s) => [s.ball.x, s.ball.y, s.ball.z, s.ball.vx, s.ball.vy, ...s.players.flatMap((p) => [p.x, p.y, p.vx, p.vy])].every(Number.isFinite);

test('host fuzz: non-INPUT binary junk of any size never throws and never changes the authoritative state', () => {
  const N = 1800;
  const ref = runHost(N);
  let seed = 99;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
  const sizes = [0, 1, 2, 8, 9, 24, 25, 26, 215, 1000, 70000];
  const fz = runHost(N, (t, host) => {
    for (let k = 0; k < 3; k++) {
      const n = sizes[rnd() % sizes.length], b = new Uint8Array(n);
      for (let i = 0; i < n; i++) b[i] = rnd() & 255;
      if (n) while (b[0] === MSG.INPUT) b[0] = rnd() & 255;
      host.receive(k === 0 ? 'r' : 'u', b);
    }
    // truncated INPUT headers (shorter than INPUT_BYTES, 33 B since U10) must be ignored too
    host.receive('u', new Uint8Array([MSG.INPUT, 255, 255, 255, 255]).subarray(0, 1 + (t % 5)));
  });
  assert.equal(fz.thrown, 0, String(fz.firstErr));
  assert.equal(hashState(fz.state), hashState(ref.state), 'junk changed nothing');
});

test('host fuzz: random INPUT-typed packets (any tick/n/bytes) never throw and keep the state finite', () => {
  let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
  const fz = runHost(3600, (t, host) => {
    const b = new Uint8Array(INPUT_BYTES + (rnd() % 3) * 40);
    for (let i = 0; i < b.length; i++) b[i] = rnd() & 255;
    b[0] = MSG.INPUT;
    if (t % 3 === 0) { b[1] = 255; b[2] = 255; b[3] = 255; b[4] = 255; }  // newestTick 2^32-1
    host.receive('u', b);
  });
  assert.equal(fz.thrown, 0, String(fz.firstErr));
  assert.ok(finiteState(fz.state), 'no NaN/Infinity');
  assert.ok(fz.state.tick >= 3500, `host kept ticking (${fz.state.tick})`);
});

test('host fuzz: JSON junk on the reliable channel ("null", numbers, arrays, wrong types)', () => {
  const junk = ['null', '1', '"x"', '[]', 'true', '{}', '{"t":"rate","every":"2"}', '{"t":"rate","every":1e309}', '{"t":5}', '{"__proto__":{"t":"rate"}}'];
  const fz = runHost(300, (t, host) => host.receive('r', junk[t % junk.length]));
  assert.equal(fz.thrown, 0, String(fz.firstErr));
});

// ===========================================================================
// room.js handshake at the OFFER level (Node host, raw broker client)
// ===========================================================================
test('room: OFFERs with a wrong / missing protocol version are rejected before any WebRTC work', async () => {
  const b = await startBroker({ port: 0 });
  const room = await createRoom({ brokers: [b.url], WebSocketImpl: globalThis.WebSocket, T: D.T, teams: D.teams });
  try {
    const hostId = hostIdFor(room.code);
    assert.ok(b.clients.has(hostId), 'host registered sutd1-<CODE>-h');
    const g = await rawClient(b.port, { id: 'sutd1-g-test000001' });
    const versions = [25, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, '14', null, undefined];   // U65: PROTO 13; U57: PROTO 12 (11 = the previous release); U56: PROTO 11; U7: PROTO 2; U9: PROTO 3; U10: PROTO 4; U11: PROTO 5; U13: PROTO 6; U16/R1: PROTO 7; U18 J3: PROTO 8; U22: PROTO 9; U26: PROTO 10 (9 = the previous release)
    for (const [i, v] of versions.entries()) {
      g.send({ type: 'OFFER', dst: hostId, payload: { sdp: { type: 'offer', sdp: 'v=0' }, type: 'data', connectionId: `dc_${i}`, metadata: v === undefined ? {} : { v } } });
    }
    assert.ok(await g.wait((x) => x.msgs.filter((m) => m.type === 'CANDIDATE').length >= versions.length, 3000), 'every bad version answered');
    const rej = g.msgs.filter((m) => m.type === 'CANDIDATE').map((m) => m.payload?.su?.reason);
    assert.deepEqual(rej, versions.map(() => 'version'));
    // payload junk does not crash the host's broker handler
    for (const p of [null, 5, 'x', [], { metadata: 'x' }, { metadata: { v: 7 }, connectionId: { a: 1 } }]) g.send({ type: 'OFFER', dst: hostId, payload: p ?? {} });
    g.send({ type: 'CANDIDATE', dst: hostId, payload: { candidate: 'garbage' } });
    await sleep(300);
    assert.equal(room.status, 'waiting', 'host still waiting for a real guest');
    assert.ok(b.clients.has(hostId), 'host still registered');
    g.close();
  } finally { room.close(); await b.close(); }
});

test('room: join-link and code parsing edge cases', () => {
  assert.equal(parseJoinHash('#join=k7m-qx'), 'K7MQX');
  assert.equal(parseJoinHash('#foo&join=K7MQX'), 'K7MQX');
  assert.equal(parseJoinHash('?join=K7MQX'), 'K7MQX');
  for (const bad of ['#join=', '#join=K7MQ', '#join=K7MQXX', '#join=I0OL1', '#join=K7M%51X', '#xjoin=K7MQX', '', null, undefined]) {
    assert.equal(parseJoinHash(bad), null, `${bad} → null`);
  }
  for (const bad of [12345, {}, 'K7 M Q X Y', 'İK7MQ']) assert.equal(normalizeCode(bad), null, String(bad));
});

// ===========================================================================
// Browser end-to-end (Playwright, two pages, real WebRTC)
// ===========================================================================
const PLAY_S = Number(process.env.SU_CRITIC_PLAY_S ?? 120);
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--disable-features=WebRtcHideLocalIpsWithMdns'];

/**
 * Page init script: keeps every DataChannel in window.__chans and wraps
 * RTCDataChannel.send with a configurable impairment (window.__net):
 * drop `lossU` of the packets on 'u', delay all by delayMs (+ jitter on 'u').
 * Packets are copied (the net code reuses its buffers). 'r' keeps its order.
 */
const NET_SHIM = () => {
  const chans = window.__chans = [];
  const N = window.__net = { lossU: 0, delayMs: 0, jitterMs: 0, seed: 1, sent: 0, dropped: 0, on: false };
  const rnd = () => { N.seed = (Math.imul(N.seed, 1103515245) + 12345) >>> 0; return N.seed / 4294967296; };
  const cdc = RTCPeerConnection.prototype.createDataChannel;
  RTCPeerConnection.prototype.createDataChannel = function (...a) { const c = cdc.apply(this, a); chans.push(c); return c; };
  const send = RTCDataChannel.prototype.send;
  RTCDataChannel.prototype.send = function (d) {
    if (!N.on) return send.call(this, d);
    N.sent++;
    if (this.label === 'u' && rnd() < N.lossU) { N.dropped++; return; }
    const copy = typeof d === 'string' ? d : d instanceof ArrayBuffer ? d.slice(0) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice();
    const delay = N.delayMs + (this.label === 'u' ? rnd() * N.jitterMs : 0);
    setTimeout(() => { if (this.readyState === 'open') { try { send.call(this, copy); } catch { /* closed */ } } }, delay);
  };
};

const info = (p) => p.evaluate(() => {
  const pct = (a, q) => { if (!a?.length) return -1; const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(q * b.length))]; };
  const r = __R.r, s = r?.session;
  return {
    status: r?.status, rtt: Math.round(r?.rtt ?? -1), frames: __R.frames,
    tick: s ? (s.role === 'host' ? s.state.tick : s.guest.tick) : -1,
    hashes: s?.hashes && { ...s.hashes },
    host: s?.host && { ...s.host.stats, link: s.host.link },
    guest: s?.guest && { snaps: s.guest.stats.snapshots, late: s.guest.stats.snapshotsLate, keyframes: s.guest.stats.keyframes,
      presses: s.guest.stats.presses, maxErr: s.guest.stats.maxErr, corrections: s.guest.stats.corrections,
      p50: pct(s.guest.stats.predErr, 0.5), p95: pct(s.guest.stats.predErr, 0.95), p999: pct(s.guest.stats.predErr, 0.999), nErr: s.guest.stats.predErr?.length ?? 0,
      syncRtt: Math.round(s.guest.rtt), jitter: Math.round(s.guest.jitter), lead: s.guest.lead, offset: s.guest.offset },
    net: { ...window.__net },
    events: __R.log.map((x) => x[0] + ':' + (x[1]?.status ?? x[1]?.state ?? x[1]?.reason ?? x[1]?.code ?? '')),
  };
});

let B = null;   // shared browser fixture { browser, srv, br, errors, page() }
before(async () => {
  const browser = await launchChromium({ args: ARGS });
  if (!browser) return;
  const srv = await serve();
  const br = await startBroker({ port: 0 });
  const errors = [];
  const ctxs = [];
  /** A fresh browser context (own localStorage) unless `ctx` is given. */
  const page = async (ctx, hash = '') => {
    if (!ctx) { ctx = await browser.newContext(); await ctx.addInitScript(NET_SHIM); ctxs.push(ctx); }
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    await bootRoomPage(p, srv.url);
    if (hash) await p.evaluate((h) => { location.hash = h; }, hash);
    return p;
  };
  B = { browser, srv, br, errors, page, opts: { brokers: [br.url], iceServers: [] } };
});
after(async () => { if (B) { await B.browser.close(); await B.srv.close(); await B.br.close(); } });

/** Host page: create a room and auto-start on ready. Returns { page, code }. */
async function hostRoom(ctx, extra = {}, cfg = { home: 'BRA', away: 'SCO', halfLength_s: 900, seed: 3 }) {
  const H = await B.page(ctx);
  const code = await H.evaluate(async ([o, cfg]) => {
    const r = await __R.room.createRoom({ ...o, T: __R.T, teams: __R.teams, name: 'Host' });
    __R.watch(r);
    r.on('ready', () => r.start(cfg));
    __R.drive();
    return r.code;
  }, [{ ...B.opts, ...extra }, cfg]);
  return { H, code };
}
/** Guest: join `code` (or the code in location.hash when code is null). Resolves 'ok' or the error code. */
const guestJoin = (G, code, extra = {}) => G.evaluate(async ([o, c]) => {
  try {
    const r = await __R.room.joinRoom(c ?? __R.room.parseJoinHash(location.hash), { ...o, T: __R.T, teams: __R.teams, name: 'Guest' });
    __R.watch(r); __R.drive();
    return 'ok';
  } catch (e) { return e.code; }
}, [{ ...B.opts, ...extra }, code]);

test('E2E: join by #join= link, 2-minute match: RTT, snapshot rate, prediction, hashes, presses, broker audit', { timeout: PLAY_S * 1000 + 90000 }, async (t) => {
  if (!B) return t.skip('playwright/chromium unavailable');
  const errs0 = B.errors.length;
  const sentFrames = [];
  const { H, code } = await hostRoom();
  const G = await B.page(null, `#join=${code.slice(0, 3)}-${code.slice(3)}`);   // the guest arrives through the share link
  for (const p of [H, G]) p.on('websocket', (ws) => ws.on('framesent', (f) => sentFrames.push({ url: ws.url(), payload: String(f.payload) })));
  const t0 = Date.now();
  assert.equal(await guestJoin(G, null), 'ok');
  const joinMs = Date.now() - t0;
  await G.waitForFunction(() => __R.r.session && __R.r.status === 'playing', null, { timeout: 10000 });
  await G.waitForTimeout(2000);
  await G.evaluate(() => { __R.r.session.guest.stats.maxErr = 0; __R.r.session.guest.stats.predErr = []; });   // measure steady state, not the join transient
  const g0 = await info(G), h0 = await info(H), w0 = Date.now();
  // sample RTT / prediction offset every 5 s
  const samples = [];
  while (Date.now() - w0 < PLAY_S * 1000) {
    await G.waitForTimeout(5000);
    const g = await info(G);
    samples.push({ rtt: g.rtt, syncRtt: g.guest.syncRtt, off: g.guest.offset, lead: g.guest.lead });
  }
  const el = (Date.now() - w0) / 1000;
  const h1 = await info(H), g1 = await info(G);
  const snapRate = (g1.guest.snaps - g0.guest.snaps) / el, tickRate = (h1.tick - h0.tick) / el;
  const presses = g1.guest.presses - g0.guest.presses, rises = h1.host.guestRises - h0.host.guestRises;
  const rtts = samples.map((s) => s.rtt).sort((a, b) => a - b), offs = samples.map((s) => s.off);
  t.diagnostic(`join ${joinMs} ms; ${el.toFixed(1)} s: host ${tickRate.toFixed(2)} ticks/s, guest ${snapRate.toFixed(2)} snaps/s (late ${g1.guest.late}), keyframes ${g1.guest.keyframes}`);
  t.diagnostic(`rtt median ${rtts[rtts.length >> 1]} ms max ${rtts[rtts.length - 1]}; sync rtt ${g1.guest.syncRtt} jitter ${g1.guest.jitter}; pred err p50 ${g1.guest.p50.toFixed(3)} p95 ${g1.guest.p95.toFixed(3)} p99.9 ${g1.guest.p999.toFixed(3)} max ${g1.guest.maxErr.toFixed(3)} m (n ${g1.guest.nErr}); corrections ${g1.guest.corrections}; offset max ${Math.max(...offs).toFixed(3)} m`);
  t.diagnostic(`hashes ${JSON.stringify(g1.hashes)}; presses guest ${presses} → host rises ${rises} (forced ${h1.host.forcedPresses}, late inputs ${h1.host.lateInputs}, misses ${h1.host.guestMisses}, synthReleases ${h1.host.synthReleases})`);
  assert.equal(g1.status, 'playing'); assert.equal(h1.status, 'playing');
  assert.ok(tickRate > 57 && tickRate < 63, `host tick rate ${tickRate}`);
  assert.ok(snapRate > 55, `snapshot rate ${snapRate}`);
  assert.ok(g1.hashes.checks >= el * 2 * 0.9, `hash checks ${g1.hashes.checks}`);
  assert.equal(g1.hashes.mismatches, 0);
  assert.ok(Math.abs(rises - presses) <= 2, `every kick press delivered (${presses} pressed, ${rises} applied)`);
  assert.ok(rtts[rtts.length >> 1] < 50, 'local RTT < 50 ms');
  // U5c-game (D-U5c-game-5): the single worst sample is load-sensitive (0.41 m alone, 0.65 m under the
  // full parallel suite: one late frame on a busy machine), so the tail gate is p99.9 < 0.5 m (≈ the 7
  // worst of ~7000 samples) plus a hard max < 1.0 m that still catches a real desync / teleport (metres)
  assert.ok(g1.guest.p95 < 0.1 && g1.guest.p999 < 0.5 && g1.guest.maxErr < 1.0,
    `prediction error p95 ${g1.guest.p95} p99.9 ${g1.guest.p999} max ${g1.guest.maxErr}`);

  // ---- broker traffic audit: only PeerJS protocol, random ids, no personal data ----
  const types = new Set(), metaKeys = new Set(), urls = new Set();
  const ua = await G.evaluate(() => navigator.userAgent);
  for (const f of sentFrames) {
    urls.add(f.url.replace(/token=[^&]+/, 'token=*'));
    const m = JSON.parse(f.payload);
    types.add(m.type);
    if (m.payload?.metadata) for (const k of Object.keys(m.payload.metadata)) metaKeys.add(k);
    assert.ok(!f.payload.includes(ua), 'user agent not sent');
  }
  for (const u of urls) assert.match(u, /id=sutd1-(g-[a-z0-9]{10}|[A-Z2-9]{5}-h)&token=\*&version=/, `broker URL carries only a random id (${u})`);
  assert.deepEqual([...types].sort().filter((x) => !['ANSWER', 'CANDIDATE', 'HEARTBEAT', 'OFFER'].includes(x)), []);
  t.diagnostic(`broker frames sent ${sentFrames.length}, types ${[...types]}, OFFER metadata keys ${[...metaKeys]}`);
  assert.deepEqual([...metaKeys].sort(), ['v'], 'OFFER metadata is {v} only (B3-fix-net: the name travels in the DataChannel hello, never via the broker)');
  await H.evaluate(() => __R.r.close());
  await G.waitForFunction(() => __R.r.status === 'closed', null, { timeout: 5000 });
  assert.deepEqual(B.errors.slice(errs0), []);
  await H.close(); await G.close();
});

test('E2E: impaired network (10% loss on u, 80±40 ms one-way) and CDP throttling', { timeout: 120000 }, async (t) => {
  if (!B) return t.skip('playwright/chromium unavailable');
  const errs0 = B.errors.length;
  const { H, code } = await hostRoom();
  const G = await B.page();
  assert.equal(await guestJoin(G, code), 'ok');
  await G.waitForFunction(() => __R.r.status === 'playing', null, { timeout: 10000 });
  await G.waitForTimeout(3000);
  for (const p of [H, G]) await p.evaluate(() => Object.assign(window.__net, { on: true, lossU: 0.10, delayMs: 80, jitterMs: 40 }));
  await G.waitForTimeout(3000);   // settle (lead adapts)
  await G.evaluate(() => { __R.r.session.guest.stats.maxErr = 0; __R.r.session.guest.stats.predErr = []; });
  const g0 = await info(G), h0 = await info(H);
  await G.waitForTimeout(30000);
  const g1 = await info(G), h1 = await info(H);
  const presses = g1.guest.presses - g0.guest.presses, rises = h1.host.guestRises - h0.host.guestRises;
  t.diagnostic(`lossy 30 s: snaps/s ${((g1.guest.snaps - g0.guest.snaps) / 30).toFixed(1)}, host ticks/s ${((h1.tick - h0.tick) / 30).toFixed(1)}, rtt ${g1.rtt} (sync ${g1.guest.syncRtt}, jitter ${g1.guest.jitter}), lead ${g1.guest.lead.toFixed(1)}, pred err p50 ${g1.guest.p50.toFixed(3)} p95 ${g1.guest.p95.toFixed(3)} max ${g1.guest.maxErr.toFixed(3)} m (n ${g1.guest.nErr}), corrections ${g1.guest.corrections - g0.guest.corrections}`);
  t.diagnostic(`lossy hashes ${JSON.stringify(g1.hashes)}; presses ${presses} → rises ${rises} (forced ${h1.host.forcedPresses - h0.host.forcedPresses}); dropped host ${h1.net.dropped}/${h1.net.sent} guest ${g1.net.dropped}/${g1.net.sent}; status ${g1.status}/${h1.status}; paused ticks ${h1.host.pausedTicks - h0.host.pausedTicks}`);
  assert.equal(g1.hashes.mismatches, 0, 'no desync under loss');
  assert.ok(Math.abs(rises - presses) <= 2, `presses delivered under loss (${presses} → ${rises})`);
  assert.ok((h1.tick - h0.tick) / 30 > 55, 'host keeps 60 Hz (no spurious pauses)');
  assert.ok(g1.rtt > 120 && g1.rtt < 400, `RTT reflects the impairment (${g1.rtt})`);
  assert.ok(g1.guest.p95 < 0.5, `prediction error p95 under loss ${g1.guest.p95} (B2 loopback gate 0.5 m at RTT 250 / 10 %)`);
  assert.equal(h1.status, 'playing');

  // ---- CDP Network.emulateNetworkConditions on the guest (does it touch DataChannels?) ----
  for (const p of [H, G]) await p.evaluate(() => { window.__net.on = false; });
  const cdp = await G.context().newCDPSession(G);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 300, downloadThroughput: 50000, uploadThroughput: 20000 });
  await G.waitForTimeout(6000);
  const g2 = await info(G);
  t.diagnostic(`CDP latency 300 ms + 50/20 kB/s on the guest: room rtt ${g2.rtt} ms, sync rtt ${g2.guest.syncRtt} ms (CDP throttling ${g2.rtt > 250 ? 'DOES' : 'does NOT'} reach WebRTC DataChannels)`);
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  assert.equal(g2.hashes.mismatches, 0);
  // whole session (impairment long off, nothing in flight): every press the guest made was applied once
  const h2 = await info(H);
  t.diagnostic(`whole session: guest presses ${g2.guest.presses}, host rises ${h2.host.guestRises}, forced ${h2.host.forcedPresses}`);
  assert.ok(Math.abs(h2.host.guestRises - g2.guest.presses) <= 1, `no lost/duplicated presses over the session (${g2.guest.presses} vs ${h2.host.guestRises})`);
  await H.evaluate(() => __R.r.close());
  assert.deepEqual(B.errors.slice(errs0), []);
  await H.close(); await G.close();
});

test('E2E: malicious guest floods the host with malformed packets on u and r', { timeout: 90000 }, async (t) => {
  if (!B) return t.skip('playwright/chromium unavailable');
  const errs0 = B.errors.length;
  const { H, code } = await hostRoom();
  const G = await B.page();
  assert.equal(await guestJoin(G, code), 'ok');
  await G.waitForFunction(() => __R.r.status === 'playing', null, { timeout: 10000 });
  await G.waitForTimeout(2000);
  const h0 = await info(H);
  const sent = await G.evaluate(async () => {
    const [u, r] = ['u', 'r'].map((l) => window.__chans.filter((c) => c.label === l && c.readyState === 'open').pop());
    let seed = 3, n = 0, failed = 0;
    const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed; };
    const junkJson = ['[]', '1', '"x"', '{}', '{"t":"rate","every":"2"}', '{"t":7}', '{"t":"hello","proto":2}', '{"t":"hello","proto":1,"name":"' + 'x'.repeat(5000) + '"}', '{"t":"lead+"}', '{"t":"ev","kind":"goal"}', '{"t":"hash","tick":1,"h":0}', '{"t":"hold","on":true}', '{"t":"setup","config":{}}', '{oops'];
    for (let i = 0; i < 600; i++) {
      const sizes = [0, 1, 9, 17, 24, 25, 26, 215, 1200, 60000];
      const b = new Uint8Array(sizes[rnd() % sizes.length]);
      for (let k = 0; k < b.length; k++) b[k] = rnd() & 255;
      if (b.length && b[0] === 2) b[0] = 9;   // leave real INPUT bytes to the honest stream
      try { (b.length > 1200 ? r : u).send(b); n++; } catch { failed++; }
      if (i % 10 === 0) { try { r.send(junkJson[(i / 10) % junkJson.length]); n++; } catch { failed++; } }
      if (i % 50 === 0) await new Promise((res) => setTimeout(res, 16));
    }
    return { n, failed };
  });
  await G.waitForTimeout(5000);
  const h1 = await info(H), g1 = await info(G);
  t.diagnostic(`junk packets sent ${sent.n} (send failures ${sent.failed}); host ${h0.tick}→${h1.tick} status ${h1.status}; guest hashes ${JSON.stringify(g1.hashes)}; host events ${h1.events.slice(-6)}`);
  assert.ok(h1.tick - h0.tick > 300, 'host keeps simulating');
  assert.equal(h1.status, 'playing');
  assert.equal(g1.hashes.mismatches, 0);
  const readies = h1.events.filter((e) => e === 'ready:').length;
  t.diagnostic(`host 'ready' events: ${readies}`);
  const hostErrs = B.errors.slice(errs0);
  t.diagnostic(`page errors during the flood: ${hostErrs.length} ${hostErrs.slice(0, 2)}`);
  await H.evaluate(() => __R.r.close());
  await H.close(); await G.close();
  assert.deepEqual(hostErrs, [], 'malformed packets produce no errors on the host');
});

test('E2E: guest reloads the #join link mid-match → rejoin with a new session; host tab killed → guest closes', { timeout: 90000 }, async (t) => {
  if (!B) return t.skip('playwright/chromium unavailable');
  const errs0 = B.errors.length;
  const { H, code } = await hostRoom();
  const G = await B.page(null, `#join=${code}`);
  assert.equal(await guestJoin(G, null), 'ok');
  await G.waitForFunction(() => __R.r.status === 'playing', null, { timeout: 10000 });
  await G.waitForTimeout(4000);
  const tReload = Date.now();
  await G.reload();
  await bootRoomPage(G, B.srv.url);         // boot navigates to /__blank: restore the hash the user had
  await G.evaluate((h) => { location.hash = h; }, `#join=${code}`);
  const hasToken = await G.evaluate((c) => !!localStorage.getItem(`su.rejoin.${c}`), code);
  assert.ok(hasToken, 'rejoin token survived the reload');
  assert.equal(await guestJoin(G, null), 'ok');
  await H.waitForFunction(() => __R.r.status === 'playing' && __R.log.some((x) => x[0] === 'peer' && x[1].state === 'back'), null, { timeout: 15000 });
  const rejoinMs = Date.now() - tReload;
  await G.waitForTimeout(4000);
  const g1 = await info(G), h1 = await info(H);
  t.diagnostic(`reload → rejoin + countdown ${rejoinMs} ms; guest ${g1.status} hashes ${JSON.stringify(g1.hashes)} events ${g1.events}`);
  assert.ok(g1.events.includes('start:'), 'new session after reload');
  assert.equal(g1.hashes.mismatches, 0);
  assert.ok(g1.hashes.checks >= 4);
  assert.ok(g1.tick >= h1.tick && g1.tick - h1.tick < 15, `guest re-aimed (${g1.tick} vs ${h1.tick})`);

  // ---- the host's tab dies (no bye) ----
  const tKill = Date.now();
  await H.close();
  await G.waitForFunction(() => __R.r.status === 'closed', null, { timeout: 40000 });
  const gone = await info(G);
  const killMs = Date.now() - tKill;
  t.diagnostic(`host tab killed → guest ${gone.events.slice(-4)} after ${killMs} ms`);
  assert.ok(gone.events.includes('closed:host-left'), `guest reason ${gone.events.slice(-1)}`);
  assert.ok(killMs < 10000, `guest learns the host is gone in < 10 s (${killMs} ms)`);
  await G.close();
  assert.deepEqual(B.errors.slice(errs0), []);
});

test('E2E: JSON "null" / "{}"-less junk on r must not raise errors on the host page', {
  timeout: 60000,
}, async (t) => {
  if (!B) return t.skip('playwright/chromium unavailable');
  const errs0 = B.errors.length;
  const { H, code } = await hostRoom();
  const G = await B.page();
  assert.equal(await guestJoin(G, code), 'ok');
  await G.waitForFunction(() => __R.r.status === 'playing', null, { timeout: 10000 });
  await G.evaluate(() => { const r = window.__chans.filter((c) => c.label === 'r' && c.readyState === 'open').pop(); for (let i = 0; i < 20; i++) r.send('null'); });
  await G.waitForTimeout(1500);
  const h = await info(H);
  await H.evaluate(() => __R.r.close());
  await H.close(); await G.close();
  const errs = B.errors.splice(errs0);
  t.diagnostic(`20 × "null" → ${errs.length} console errors on the host, host status ${h.status}`);
  assert.equal(h.status, 'playing');
  assert.deepEqual(errs, []);
});

test('E2E: OFFER spam from a third party cannot keep a real guest out of the lobby', { timeout: 60000 }, async (t) => {
  if (!B) return t.skip('playwright/chromium unavailable');
  const errs0 = B.errors.length;
  const H = await B.page();
  const code = await H.evaluate(async (o) => { const r = await __R.room.createRoom({ ...o, T: __R.T, teams: __R.teams, name: 'Host' }); __R.watch(r); return r.code; }, B.opts);
  // attacker: its own broker id; once the real guest's OFFER is being answered (host
  // 'connecting'), it sends a fresh real WebRTC offer every 150 ms and never sends hello
  const A = await B.page();
  await A.evaluate(async (o) => {
    const { connectBroker } = await import('/src/net/broker.js');
    window.__br = await connectBroker({ urls: o.brokers, id: 'sutd1-g-attacker' + Math.floor(performance.now()) });
    window.__spam = { sent: 0, rejected: 0 };
    window.__br.on('message', (m) => { if (m.payload?.su?.t === 'reject') window.__spam.rejected++; });
  }, B.opts);
  const G = await B.page();
  const joining = guestJoin(G, code);
  await H.waitForFunction(() => __R.r.status !== 'waiting', null, { timeout: 10000 });
  await A.evaluate((code) => {
    window.__spamTimer = setInterval(async () => {
      const pc = new RTCPeerConnection({ iceServers: [] });
      pc.createDataChannel('r');
      const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
      window.__br.send({ type: 'OFFER', dst: `sutd1-${code}-h`, payload: { sdp: { type: 'offer', sdp: offer.sdp }, type: 'data', connectionId: 'dc_spam' + window.__spam.sent, metadata: { v: 1 } } });
      window.__spam.sent++;
    }, 150);
  }, code);
  const res = await joining;
  await G.waitForTimeout(1000);
  const spam = await A.evaluate(() => { clearInterval(window.__spamTimer); return { ...window.__spam }; });
  const hs = await H.evaluate(() => __R.r.status);
  t.diagnostic(`guest join under OFFER spam: ${res}; spam sent ${spam.sent}, rejected ${spam.rejected}; host ${hs}`);
  assert.equal(res, 'ok');
  assert.equal(hs, 'lobby');
  assert.ok(spam.rejected > 0, 'spam OFFERs were answered with room-full while the guest was mid-handshake or in the lobby');
  await H.evaluate(() => __R.r.close());
  await A.close(); await H.close(); await G.close();
  assert.deepEqual(B.errors.splice(errs0), []);
});

test('E2E: signalling broker dies mid-match → match keeps running, client reconnects when it is back', { timeout: 90000 }, async (t) => {
  if (!B) return t.skip('playwright/chromium unavailable');
  const errs0 = B.errors.length;
  let br2 = await startBroker({ port: 0 });
  const port = br2.port;
  const { H, code } = await hostRoom(undefined, { brokers: [br2.url] });
  const G = await B.page();
  assert.equal(await guestJoin(G, code, { brokers: [br2.url] }), 'ok');
  await G.waitForFunction(() => __R.r.status === 'playing', null, { timeout: 10000 });
  const g0 = await info(G);
  await br2.close();
  await G.waitForTimeout(6000);
  const g1 = await info(G), h1 = await info(H);
  br2 = await startBroker({ port });
  await G.waitForTimeout(12000);   // backoff 1, 2, 4, 8 s
  const back = [...br2.clients.keys()];
  const g2 = await info(G);
  t.diagnostic(`broker down 6 s: guest ${g1.status} ticks +${g1.tick - g0.tick} hashes ${JSON.stringify(g1.hashes)} events ${g1.events.slice(-3)}; host ${h1.status}; after restart registered ids ${back}`);
  assert.equal(g1.status, 'playing', 'the DataChannels do not need the broker');
  assert.ok(g1.tick - g0.tick > 300);
  assert.equal(g2.hashes.mismatches, 0);
  assert.ok(back.includes(hostIdFor(code)), 'the host re-registered its room id (rejoin stays possible)');
  await H.evaluate(() => __R.r.close());
  await H.close(); await G.close();
  await br2.close();
  const errs = B.errors.splice(errs0);
  t.diagnostic(`page console errors while the broker was down: ${errs.length} ${errs.slice(0, 1)}`);
});

test('E2E: two rooms at once on one broker stay independent', { timeout: 90000 }, async (t) => {
  if (!B) return t.skip('playwright/chromium unavailable');
  const errs0 = B.errors.length;
  const a = await hostRoom(undefined, {}, { home: 'BRA', away: 'SCO', halfLength_s: 900, seed: 1 });
  const b = await hostRoom(undefined, {}, { home: 'ENG', away: 'FRA', halfLength_s: 900, seed: 2 });
  assert.notEqual(a.code, b.code);
  const GA = await B.page(), GB = await B.page();
  assert.deepEqual(await Promise.all([guestJoin(GA, a.code), guestJoin(GB, b.code)]), ['ok', 'ok']);
  await GA.waitForTimeout(20000);
  const r = await Promise.all([a.H, GA, b.H, GB].map(info));
  t.diagnostic(`room A ${a.code}: host tick ${r[0].tick} guest ${r[1].tick} ${JSON.stringify(r[1].hashes)}; room B ${b.code}: host ${r[2].tick} guest ${r[3].tick} ${JSON.stringify(r[3].hashes)}`);
  for (const g of [r[1], r[3]]) { assert.equal(g.status, 'playing'); assert.equal(g.hashes.mismatches, 0); assert.ok(g.hashes.checks >= 30); }
  const cfg = await Promise.all([GA, GB].map((p) => p.evaluate(() => __R.r.config)));
  assert.deepEqual([cfg[0].home, cfg[1].home], ['BRA', 'ENG'], 'each guest got its own room config');
  for (const p of [a.H, b.H]) await p.evaluate(() => __R.r.close());
  for (const p of [a.H, b.H, GA, GB]) await p.close();
  assert.deepEqual(B.errors.slice(errs0), []);
});

test('E2E: invalid, missing and expired codes; rejoin after the window; room-full in the lobby', { timeout: 90000 }, async (t) => {
  if (!B) return t.skip('playwright/chromium unavailable');
  const errs0 = B.errors.length;
  const S = await B.page();
  for (const bad of ['ABC', 'I0O1L', '', 'K7MQX!']) assert.equal(await guestJoin(S, bad), 'bad-code', `'${bad}'`);
  // a code that never existed
  const missingMs = Date.now();
  assert.equal(await guestJoin(S, 'ZZZZZ'), 'room-not-found');
  t.diagnostic(`missing code → room-not-found in ${Date.now() - missingMs} ms`);

  // a lobby (no match yet) with one guest: a second guest gets room-full
  const L = await B.page();
  const lcode = await L.evaluate(async (o) => { const r = await __R.room.createRoom({ ...o, T: __R.T, teams: __R.teams }); __R.watch(r); return r.code; }, B.opts);
  const L1 = await B.page(), L2 = await B.page();
  assert.equal(await guestJoin(L1, lcode), 'ok');
  assert.equal(await guestJoin(L2, lcode), 'room-full');
  // host closes the lobby → the code is free → room-not-found
  await L.evaluate(() => __R.r.close());
  await L1.waitForFunction(() => __R.r.status === 'closed', null, { timeout: 5000 });
  assert.equal(await guestJoin(L2, lcode), 'room-not-found', 'expired (closed) code');

  // rejoin window 4 s: guest tab dies, host gives up with peer-timeout, rejoin → room-not-found
  const { H, code } = await hostRoom(undefined, { timing: { rejoinWindow: 4000 } });
  const ctx = await B.browser.newContext(); await ctx.addInitScript(NET_SHIM);
  const G = await B.page(ctx);
  assert.equal(await guestJoin(G, code), 'ok');
  await G.waitForFunction(() => __R.r.status === 'playing', null, { timeout: 10000 });
  await G.close();
  await H.waitForFunction(() => __R.r.status === 'closed', null, { timeout: 15000 });
  const h = await info(H);
  assert.ok(h.events.includes('closed:peer-timeout'), `host ${h.events.slice(-3)}`);
  const G2 = await B.page(ctx);   // same browser profile: the stale token is in localStorage
  assert.equal(await guestJoin(G2, code), 'room-not-found');
  for (const p of [S, L, L1, L2, H, G2]) await p.close().catch(() => {});
  assert.deepEqual(B.errors.slice(errs0), []);
});

test('E2E live: two pages through wss://0.peerjs.com (random ids only)', { timeout: 90000 }, async (t) => {
  if (!B) return t.skip('playwright/chromium unavailable');
  if (process.env.SU_SKIP_LIVE === '1') return t.skip('SU_SKIP_LIVE=1');
  const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy;
  const browser = await launchChromium({ args: ARGS, proxy: proxyUrl ? { server: proxyUrl, bypass: '127.0.0.1,localhost' } : undefined });
  try {
    const ctx = await browser.newContext(); await ctx.addInitScript(NET_SHIM);
    const H = await ctx.newPage(), G = await (await browser.newContext()).newPage();
    await bootRoomPage(H, B.srv.url); await bootRoomPage(G, B.srv.url);
    const sent = [];
    for (const p of [H, G]) p.on('websocket', (ws) => ws.on('framesent', (f) => sent.push(String(f.payload))));
    const t0 = Date.now();
    const made = await H.evaluate(async () => {
      try {
        const r = await __R.room.createRoom({ T: __R.T, teams: __R.teams, iceServers: [] });
        __R.watch(r); r.on('ready', () => r.start({ home: 'BRA', away: 'SCO', seed: 9, halfLength_s: 900 })); __R.drive();
        return { code: r.code, url: r.brokerUrl };
      } catch (e) { return { err: e.code }; }
    });
    if (made.err === 'broker-unreachable') return t.skip('0.peerjs.com unreachable');
    const createMs = Date.now() - t0;
    const t1 = Date.now();
    const joined = await G.evaluate(async (c) => {
      try { const r = await __R.room.joinRoom(c, { T: __R.T, teams: __R.teams, iceServers: [] }); __R.watch(r); __R.drive(); return 'ok'; }
      catch (e) { return e.code; }
    }, made.code);
    assert.equal(joined, 'ok');
    const joinMs = Date.now() - t1;
    await G.waitForTimeout(15000);
    const g = await info(G), h = await info(H);
    t.diagnostic(`cloud: create ${createMs} ms, join ${joinMs} ms; 15 s: guest ${g.status} snaps ${g.guest.snaps} hashes ${JSON.stringify(g.hashes)} rtt ${g.rtt}; host rises ${h.host.guestRises} / guest presses ${g.guest.presses}`);
    assert.equal(g.hashes.mismatches, 0);
    assert.ok(g.hashes.checks >= 20);
    for (const p of sent) { const m = JSON.parse(p); assert.ok(['HEARTBEAT', 'OFFER', 'ANSWER', 'CANDIDATE'].includes(m.type)); }
    await H.evaluate(() => __R.r.close());
    await G.waitForFunction(() => __R.r.status === 'closed', null, { timeout: 5000 });
  } finally { await browser.close(); }
});
