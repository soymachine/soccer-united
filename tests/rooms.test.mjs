// B3/S8b-rooms: room codes, the self-hosted broker (server/broker.mjs: RFC 6455
// framing + PeerJS-protocol subset) and the signalling client (src/net/broker.js),
// all in Node (global WebSocket, Node ≥ 22). WebRTC itself is covered by
// tests/browser-rooms.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import crypto from 'node:crypto';
import { startBroker, encodeFrame, createFrameParser, acceptKey } from '../server/broker.mjs';
import { connectBroker, brokerUrl, brokersFromQuery, rand36, PEERJS_CLOUD, MAX_FRAME } from '../src/net/broker.js';
import {
  randomCode, normalizeCode, isValidCode, formatCode, parseJoinHash, hostIdFor, guestIdNew, ROOM_ALPHABET, CODE_LEN,
} from '../src/net/room.js';
import { SNAPSHOT_BYTES, INPUT_BYTES } from '../src/net/codec.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timeout'); await wait(10); } };

test('S8a packet sizes: snapshot 215 B unchanged; INPUT 33 B (U10: 3-byte frames with SPRINT, was 25)', () => {
  assert.equal(SNAPSHOT_BYTES, 215);
  assert.equal(INPUT_BYTES, 33);
});

test('room codes: alphabet, normalisation, links, broker ids', () => {
  assert.equal(ROOM_ALPHABET.length, 32);
  for (const ch of '01OI') assert.ok(!ROOM_ALPHABET.includes(ch), `${ch} is ambiguous`);
  const seen = new Set();
  for (let i = 0; i < 2000; i++) { const c = randomCode(); assert.ok(isValidCode(c), c); seen.add(c); }
  assert.ok(seen.size > 1990, 'codes are random');
  assert.equal(normalizeCode(' k7m-qx '), 'K7MQX');
  assert.equal(normalizeCode('K7MQ0'), null);     // 0 is not in the alphabet
  assert.equal(normalizeCode('K7MQ'), null);
  assert.equal(formatCode('K7MQX'), 'K7M-QX');
  assert.equal(parseJoinHash('#join=k7mqx'), 'K7MQX');
  assert.equal(parseJoinHash('#scene=match&join=K7M-QX'), 'K7MQX');
  assert.equal(parseJoinHash('#join=BAD'), null);
  assert.equal(hostIdFor('K7MQX'), 'sutd1-K7MQX-h');
  assert.match(guestIdNew(), /^sutd1-g-[0-9a-z]{10}$/);
  assert.equal(CODE_LEN, 5);
});

test('broker URLs and query overrides', () => {
  assert.equal(brokerUrl(PEERJS_CLOUD, 'a', 'b'), 'wss://0.peerjs.com:443/peerjs?key=peerjs&id=a&token=b&version=1.5.5');
  assert.equal(brokerUrl('ws://h:9/peerjs', 'a', 'b'), 'ws://h:9/peerjs?key=peerjs&id=a&token=b&version=1.5.5');
  assert.deepEqual(brokersFromQuery('?broker=wss://x.example/peerjs'), ['wss://x.example/peerjs', PEERJS_CLOUD]);
  assert.deepEqual(brokersFromQuery('?broker=javascript:alert(1)'), [PEERJS_CLOUD]);
  assert.match(rand36(12), /^[0-9a-z]{12}$/);
});

test('WebSocket framing: encode / masked parse / split chunks / limits', () => {
  // a masked client frame of 70000 bytes (> 64 KB) is refused, 300 B passes split in 3 chunks
  const mask = Buffer.from([1, 2, 3, 4]);
  const maskFrame = (op, payload) => {
    const p = Buffer.from(payload); const n = p.length;
    const head = n < 126 ? Buffer.from([0x80 | op, 0x80 | n]) : Buffer.concat([Buffer.from([0x80 | op, 0x80 | 126]), Buffer.from([n >> 8, n & 255])]);
    const body = Buffer.from(p); for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
    return Buffer.concat([head, mask, body]);
  };
  const parse = createFrameParser(65536);
  const f = maskFrame(1, 'x'.repeat(300));
  assert.deepEqual(parse(f.subarray(0, 1)), []);
  assert.deepEqual(parse(f.subarray(1, 50)), []);
  const out = parse(f.subarray(50));
  assert.equal(out.length, 1);
  assert.equal(out[0].payload.toString(), 'x'.repeat(300));
  assert.throws(() => createFrameParser(65536)(Buffer.from([0x81, 0xff, 0, 0, 0, 0, 0, 1, 0x11, 0x70])), (e) => e.code === 1009);
  assert.throws(() => createFrameParser(65536)(Buffer.from([0x81, 0x01, 0x41])), (e) => e.code === 1002);   // unmasked
  const enc = encodeFrame(1, 'y'.repeat(70000));
  const back = createFrameParser(1e6, false)(enc);
  assert.equal(back[0].payload.length, 70000);
  // RFC 6455 §1.3 example
  assert.equal(acceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
});

test('broker: OPEN, relay with src, EXPIRE, ID-TAKEN, reconnect with the same token', async () => {
  const srv = await startBroker({ port: 0 });
  try {
    const host = await connectBroker({ urls: [srv.url], id: 'sutd1-ABCDE-h', token: 'tokh' });
    const guest = await connectBroker({ urls: [srv.url], id: 'sutd1-g-0123456789', token: 'tokg' });
    const got = [], gotG = [];
    host.on('message', (m) => got.push(m)); guest.on('message', (m) => gotG.push(m));
    // a forged src is overwritten by the server
    guest.send({ type: 'OFFER', dst: 'sutd1-ABCDE-h', src: 'forged', payload: { sdp: { type: 'offer', sdp: 'v=0' }, type: 'data', connectionId: 'dc_1', metadata: { v: 1 } } });
    guest.send({ type: 'CANDIDATE', dst: 'sutd1-NOPE2-h', payload: { candidate: {}, type: 'data', connectionId: 'dc_1' } });
    await until(() => got.length === 1 && gotG.length === 1);
    assert.equal(got[0].type, 'OFFER'); assert.equal(got[0].src, 'sutd1-g-0123456789'); assert.equal(got[0].payload.metadata.v, 1);
    assert.deepEqual(gotG[0], { type: 'EXPIRE', src: 'sutd1-NOPE2-h', dst: 'sutd1-g-0123456789' });
    // same id, other token → ID-TAKEN; same token → rebinds (the old socket is replaced)
    await assert.rejects(connectBroker({ urls: [srv.url], id: 'sutd1-ABCDE-h', token: 'other', reconnect: false }), (e) => e.code === 'id-taken');
    const again = await connectBroker({ urls: [srv.url], id: 'sutd1-ABCDE-h', token: 'tokh', reconnect: false });
    const got2 = []; again.on('message', (m) => got2.push(m));
    guest.send({ type: 'ANSWER', dst: 'sutd1-ABCDE-h', payload: { sdp: { type: 'answer', sdp: 'v=0' }, type: 'data', connectionId: 'dc_1' } });
    await until(() => got2.length === 1);
    assert.equal(got2[0].type, 'ANSWER');
    assert.throws(() => guest.send({ type: 'LEAVE', dst: 'x' }), /never send LEAVE/);
    assert.throws(() => guest.send({ type: 'OFFER', dst: 'x', payload: { pad: 'z'.repeat(MAX_FRAME) } }), /16000/);
    again.close(); host.close(); guest.close();
    assert.equal(srv.stats.relayed, 2); assert.equal(srv.stats.expired, 1); assert.equal(srv.stats.idTaken, 1);
  } finally { await srv.close(); }
});

test('broker: invalid messages close the sender (like the cloud), idle sockets are reaped', async () => {
  const srv = await startBroker({ port: 0, idleMs: 400 });
  try {
    const raw = (id) => new Promise((resolve) => {
      const ws = new WebSocket(`${srv.url}&id=${id}&token=t`);
      const st = { ws, msgs: [], closed: null };
      ws.onmessage = (e) => { st.msgs.push(JSON.parse(e.data)); if (st.msgs.length === 1) resolve(st); };
      ws.onclose = (e) => { st.closed = e.code; resolve(st); };
    });
    const a = await raw('sutd1-g-aaaaaaaaaa');
    assert.equal(a.msgs[0].type, 'OPEN');
    a.ws.send('{"type":"LEAVE","dst":"x"}');
    await until(() => a.closed !== null);
    const b = await raw('sutd1-g-bbbbbbbbbb');
    b.ws.send('not json');
    await until(() => b.closed !== null);
    const c = await raw('sutd1-g-cccccccccc');
    c.ws.send(JSON.stringify({ type: 'OFFER', dst: 'sutd1-g-cccccccccc', payload: {} }));   // to itself
    await until(() => c.closed !== null);
    const e = await raw('bad id!');
    assert.equal(e.msgs[0]?.type, 'ERROR');
    // idle: no heartbeat → reaped after ~idleMs
    const d = await raw('sutd1-g-dddddddddd');
    const t0 = Date.now();
    await until(() => d.closed !== null, 3000);
    assert.ok(Date.now() - t0 >= 300, 'reaped only after the idle time');
    assert.ok(srv.stats.reaped >= 1);
    // a heartbeating client stays
    const hb = await connectBroker({ urls: [srv.url], id: 'sutd1-g-eeeeeeeeee', heartbeatMs: 100, reconnect: false });
    let dropped = false; hb.on('close', () => { dropped = true; });
    await wait(900);
    assert.equal(dropped, false);
    assert.ok(srv.clients.has('sutd1-g-eeeeeeeeee'));
    hb.close();
  } finally { await srv.close(); }
});

test('broker: oversize frame closes with 1009; client reconnects with the same id after a drop', async () => {
  const srv = await startBroker({ port: 0 });
  try {
    // raw TCP: a 70 000-byte masked frame
    const port = srv.port;
    const code = await new Promise((resolve, reject) => {
      const s = net.connect(port, '127.0.0.1', () => {
        const key = crypto.randomBytes(16).toString('base64');
        s.write(`GET /peerjs?key=peerjs&id=sutd1-g-ffffffffff&token=t HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
      });
      let buf = Buffer.alloc(0), upgraded = false;
      const parse = createFrameParser(1e6, false);
      s.on('data', (d) => {
        if (!upgraded) {
          buf = Buffer.concat([buf, d]);
          const i = buf.indexOf('\r\n\r\n'); if (i < 0) return;
          upgraded = true; d = buf.subarray(i + 4);
          const n = 70000, head = Buffer.alloc(14); head[0] = 0x81; head[1] = 0x80 | 127; head.writeBigUInt64BE(BigInt(n), 2); head.writeUInt32BE(0, 10);
          s.write(Buffer.concat([head, Buffer.alloc(n, 0x20)]));
        }
        for (const f of parse(d)) if (f.opcode === 8) { resolve(f.payload.readUInt16BE(0)); s.destroy(); }
      });
      s.on('error', reject);
    });
    assert.equal(code, 1009);
    // drop a client's socket server-side: broker.js reopens it with the same id + token
    const b = await connectBroker({ urls: [srv.url], id: 'sutd1-QWERT-h' });
    let reconnected = false; b.on('reconnect', () => { reconnected = true; });
    srv.clients.get('sutd1-QWERT-h').sock.destroy();
    await until(() => reconnected, 5000);
    assert.ok(srv.clients.has('sutd1-QWERT-h'));
    const peer = await connectBroker({ urls: [srv.url], id: 'sutd1-g-gggggggggg', reconnect: false });
    const got = []; b.on('message', (m) => got.push(m));
    peer.send({ type: 'CANDIDATE', dst: 'sutd1-QWERT-h', payload: { candidate: { candidate: '' }, type: 'data', connectionId: 'c' } });
    await until(() => got.length === 1);
    b.close(); peer.close();
  } finally { await srv.close(); }
});

test('connectBroker falls through an unreachable broker to the next one', async () => {
  const srv = await startBroker({ port: 0 });
  try {
    const b = await connectBroker({ urls: ['ws://127.0.0.1:1/peerjs?key=peerjs', srv.url], id: 'sutd1-g-hhhhhhhhhh', timeoutMs: 2000 });
    assert.equal(b.url, srv.url);
    b.close();
    await assert.rejects(connectBroker({ urls: ['ws://127.0.0.1:1/peerjs'], id: 'x', timeoutMs: 1000 }), (e) => e.code === 'broker-unreachable');
  } finally { await srv.close(); }
});
