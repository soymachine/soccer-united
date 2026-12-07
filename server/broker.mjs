#!/usr/bin/env node
// broker.mjs — zero-dependency self-hosted signalling server for Soccer United.
//
// It speaks the subset of the PeerJS server protocol our client (src/net/broker.js)
// uses, so the browser code is identical whether it talks to the free PeerJS cloud
// (wss://0.peerjs.com/peerjs?key=peerjs) or to this server
// (ws[s]://<host>:<port>/peerjs?key=peerjs). See docs/research/netcode.md §1–§2
// and docs/deploy.md.
//
//   node server/broker.mjs [--port 9000] [--host 0.0.0.0] [--trust-proxy]   (env PORT / HOST work too)
//
// HTTP:  GET /            → {"name":"Soccer United broker",...} (health check)
//        GET /peerjs/id   → a random id (PeerJS compatibility; our client never needs it)
// WS:    GET /peerjs?key=<k>&id=<id>&token=<tok>[&version=…]  (Upgrade: websocket)
//   server → client: OPEN, ID-TAKEN (then close), ERROR (then close), EXPIRE,
//                    relayed OFFER / ANSWER / CANDIDATE with `src` set by the server
//   client → server: HEARTBEAT, OFFER, ANSWER, CANDIDATE (anything else closes the
//                    socket, like the cloud broker does — clients never send LEAVE)
//
// Behaviour (matches the measured cloud broker, netcode.md §1.3):
//  - an id that is online with the same token is re-bound to the new socket (reconnect);
//    with another token the newcomer gets ID-TAKEN;
//  - a message to an offline peer is answered at once with EXPIRE (no queueing);
//  - frames > 64 KB (or messages > 64 KB / > 64 fragments) close with 1009; > 50 frames/s
//    of ANY kind (text, continuation, ping, pong) close with 1008 (token bucket per frame);
//  - a socket whose unsent output passes maxBuffered (1 MB: a client that never reads)
//    is destroyed; at most maxPerIp (32) sockets per remote address;
//  - sockets silent for 60 s (no HEARTBEAT) are dropped; every id expires after
//    maxAgeMs (6 h) so abandoned rooms cannot squat a code.
// RFC 6455 framing is written by hand (no extensions, no subprotocols).
// Nothing is logged except counts; SDP/ICE payloads are relayed, never stored.

import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OP = { CONT: 0, TEXT: 1, BIN: 2, CLOSE: 8, PING: 9, PONG: 10 };
const RELAYED = new Set(['OFFER', 'ANSWER', 'CANDIDATE']);

// ---------------------------------------------------------------------------
// WebSocket framing (server side: client frames are masked, ours are not)
// ---------------------------------------------------------------------------

/** Encode one unmasked frame. */
export function encodeFrame(opcode, payload) {
  const data = typeof payload === 'string' ? Buffer.from(payload, 'utf8') : (payload ?? Buffer.alloc(0));
  const n = data.length;
  let head;
  if (n < 126) { head = Buffer.alloc(2); head[1] = n; }
  else if (n < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head = Buffer.alloc(10); head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  head[0] = 0x80 | opcode;
  return Buffer.concat([head, data]);
}

/**
 * Incremental frame parser. feed(chunk) returns the complete frames found
 * ({ fin, opcode, payload }) or throws { code } for a protocol error.
 */
export function createFrameParser(maxPayload = 65536, requireMask = true) {
  let buf = Buffer.alloc(0);
  return function feed(chunk) {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    const out = [];
    for (;;) {
      if (buf.length < 2) break;
      const b0 = buf[0], b1 = buf[1];
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) {
        if (buf.length < 10) break;
        const big = buf.readBigUInt64BE(2);
        if (big > BigInt(maxPayload)) throw Object.assign(new Error('frame too big'), { code: 1009 });
        len = Number(big); off = 10;
      }
      if (len > maxPayload) throw Object.assign(new Error('frame too big'), { code: 1009 });
      if (requireMask && !masked) throw Object.assign(new Error('unmasked client frame'), { code: 1002 });
      if (b0 & 0x70) throw Object.assign(new Error('RSV bits set'), { code: 1002 });
      const need = off + (masked ? 4 : 0) + len;
      if (buf.length < need) break;
      let payload = buf.subarray(off + (masked ? 4 : 0), need);
      if (masked) {
        const m = buf.subarray(off, off + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3];
      }
      out.push({ fin: (b0 & 0x80) !== 0, opcode: b0 & 0x0f, payload });
      buf = buf.subarray(need);
    }
    return out;
  };
}

/** Sec-WebSocket-Accept for a client key. */
export function acceptKey(key) {
  return crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
}

// ---------------------------------------------------------------------------
// Broker
// ---------------------------------------------------------------------------

/**
 * Start a broker. Resolves to { port, url, close(), stats, clients }.
 * @param {object} [o]
 * @param {number} [o.port=9000]  0 = random free port
 * @param {string} [o.host='127.0.0.1']
 * @param {string} [o.path='/peerjs']
 * @param {number} [o.idleMs=60000]       drop sockets without any message for this long
 * @param {number} [o.maxAgeMs=21600000]  max lifetime of one id registration (6 h)
 * @param {number} [o.maxClients=5000]
 * @param {number} [o.maxMsgPerS=50]
 * @param {number} [o.maxFrame=65536]     max frame and max assembled message size
 * @param {number} [o.maxFragments=64]    max frames in one fragmented message
 * @param {number} [o.maxBuffered=1048576] destroy a socket whose unsent output exceeds this
 * @param {number} [o.maxPerIp=32]        concurrent WebSocket connections per remote address
 * @param {boolean} [o.trustProxy=false]  take the address from X-Forwarded-For (only behind your own proxy)
 * @param {function} [o.log]              log(line) for counts / errors (no payloads)
 */
export function startBroker(o = {}) {
  const cfg = {
    port: o.port ?? 9000, host: o.host ?? '127.0.0.1', path: (o.path ?? '/peerjs').replace(/\/$/, ''),
    idleMs: o.idleMs ?? 60000, maxAgeMs: o.maxAgeMs ?? 6 * 3600 * 1000, maxClients: o.maxClients ?? 5000,
    maxMsgPerS: o.maxMsgPerS ?? 50, maxFrame: o.maxFrame ?? 65536, maxFragments: o.maxFragments ?? 64,
    maxBuffered: o.maxBuffered ?? 1 << 20, maxPerIp: o.maxPerIp ?? 32, trustProxy: !!o.trustProxy,
  };
  /** remote address → open upgraded sockets */
  const perIp = new Map();
  const log = o.log ?? (() => {});
  /** id → client { id, token, sock, lastSeen, born, bucket, bucketAt, closed } */
  const clients = new Map();
  const stats = { connects: 0, relayed: 0, expired: 0, idTaken: 0, errors: 0, reaped: 0, rateClosed: 0, slowClosed: 0, ipRefused: 0 };

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const cors = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
    if (req.method === 'OPTIONS') { res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'GET' }); return res.end(); }
    if (u.pathname === '/' || u.pathname === cfg.path || u.pathname === cfg.path + '/') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ name: 'Soccer United broker', protocol: 'peerjs-subset', clients: clients.size }));
    }
    if (u.pathname.endsWith('/id')) {
      res.writeHead(200, { ...cors, 'Content-Type': 'text/plain' });
      return res.end(crypto.randomUUID());
    }
    res.writeHead(404, cors); res.end();
  });

  server.on('upgrade', (req, sock, head) => {
    const u = new URL(req.url, 'http://x');
    const key = req.headers['sec-websocket-key'];
    if (u.pathname.replace(/\/$/, '') !== cfg.path || !key || String(req.headers.upgrade).toLowerCase() !== 'websocket'
      || req.headers['sec-websocket-version'] !== '13') {
      sock.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      return;
    }
    // per-address cap (behind a reverse proxy every socket shares the proxy's address:
    // start with trustProxy so the client address from X-Forwarded-For is used instead)
    const fwd = cfg.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').pop().trim() : '';
    const ip = fwd || sock.remoteAddress || '?';
    if ((perIp.get(ip) ?? 0) >= cfg.maxPerIp) {
      stats.ipRefused++;
      sock.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
      return;
    }
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    let counted = true;
    const uncount = () => {
      if (!counted) return; counted = false;
      const n = (perIp.get(ip) ?? 1) - 1; if (n > 0) perIp.set(ip, n); else perIp.delete(ip);
    };
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`);
    sock.setNoDelay(true);
    const c = { id: null, token: null, sock, lastSeen: Date.now(), born: Date.now(), bucket: cfg.maxMsgPerS, bucketAt: Date.now(), closed: false };
    const parse = createFrameParser(cfg.maxFrame);
    let frag = null, fragBytes = 0;   // fragmented text message being assembled (parts, running size)

    /** Write unless the peer stopped reading: past maxBuffered unsent bytes the socket is destroyed. */
    const write = (buf) => {
      if (c.closed) return;
      if (sock.writableLength + buf.length > cfg.maxBuffered) { stats.slowClosed++; c.closed = true; drop(c); sock.destroy(); return; }
      sock.write(buf);
    };
    const sendJson = (m) => write(encodeFrame(OP.TEXT, JSON.stringify(m)));
    c.sendJson = sendJson;
    const closeWith = (code, reason = '') => {
      if (c.closed) return;
      const p = Buffer.alloc(2 + Buffer.byteLength(reason)); p.writeUInt16BE(code, 0); p.write(reason, 2);
      try { sock.write(encodeFrame(OP.CLOSE, p)); } catch { /* socket gone */ }
      c.closed = true;
      sock.end();
      drop(c);
    };
    c.closeWith = closeWith;

    // ---- registration (query: key, id, token) ----
    const id = u.searchParams.get('id'), token = u.searchParams.get('token'), k = u.searchParams.get('key');
    const fail = (msg) => { sendJson({ type: 'ERROR', payload: { msg } }); closeWith(1000); stats.errors++; };
    if (!id || !token || !k) fail('No id, token, or key supplied to websocket server');
    else if (id.length > 64 || token.length > 64 || !/^[A-Za-z0-9_-]+$/.test(id)) fail('Invalid id or token');
    else {
      const old = clients.get(id);
      if (old && old.token !== token) {
        sendJson({ type: 'ID-TAKEN', payload: { msg: 'ID is taken' } }); stats.idTaken++;
        c.closed = true; sock.end(encodeFrame(OP.CLOSE, Buffer.from([0x03, 0xe8])));
      } else if (!old && clients.size >= cfg.maxClients) fail('Server has reached its concurrent user limit');
      else {
        if (old) { old.replaced = true; old.closeWith(1000, 'replaced'); }   // same token: reconnect
        c.id = id; c.token = token; c.born = old ? old.born : c.born;
        clients.set(id, c); stats.connects++;
        sendJson({ type: 'OPEN' });
      }
    }

    sock.on('data', (chunk) => {
      if (c.closed) return;
      let frames;
      try { frames = parse(chunk); } catch (e) { closeWith(e.code ?? 1002); return; }
      for (const f of frames) {
        if (c.closed) return;
        if (f.opcode === OP.CLOSE) { closeWith(1000); return; }
        // token bucket per FRAME (continuation and control frames included): maxMsgPerS
        // sustained, same burst. Honest browsers send one unfragmented frame per message.
        const now = Date.now();
        c.bucket = Math.min(cfg.maxMsgPerS, c.bucket + ((now - c.bucketAt) / 1000) * cfg.maxMsgPerS); c.bucketAt = now;
        if (c.bucket < 1) { stats.rateClosed++; closeWith(1008, 'rate'); return; }
        c.bucket -= 1;
        if (f.opcode === OP.PING) { write(encodeFrame(OP.PONG, f.payload)); continue; }
        if (f.opcode === OP.PONG) continue;
        if (f.opcode === OP.BIN) { closeWith(1003, 'binary not supported'); return; }
        if (f.opcode === OP.TEXT || f.opcode === OP.CONT) {
          if (f.opcode === OP.TEXT) { if (frag) { closeWith(1002); return; } frag = [f.payload]; fragBytes = f.payload.length; }
          else if (frag) { frag.push(f.payload); fragBytes += f.payload.length; }
          else { closeWith(1002); return; }
          if (fragBytes > cfg.maxFrame || frag.length > cfg.maxFragments) { closeWith(1009); return; }
          if (!f.fin) continue;
          const text = frag.length === 1 ? frag[0].toString('utf8') : Buffer.concat(frag).toString('utf8');
          frag = null; fragBytes = 0;
          onMessage(c, text);
        } else { closeWith(1002); return; }   // reserved opcodes
      }
    });
    sock.on('error', () => { c.closed = true; drop(c); });
    sock.on('close', () => { c.closed = true; drop(c); uncount(); });
    // http.Server sockets are allowHalfOpen: without this a client that just disconnects
    // (FIN, no CLOSE frame) would keep its id and per-address slot until the idle reaper
    sock.on('end', () => { c.closed = true; drop(c); sock.destroy(); });
    if (head && head.length) sock.emit('data', head);
  });

  function drop(c) {
    if (c.id && clients.get(c.id) === c) clients.delete(c.id);
  }

  function onMessage(c, text) {
    if (!c.id) return;
    c.lastSeen = Date.now();   // (the rate limit is applied per frame in the data handler)
    let m;
    try { m = JSON.parse(text); } catch { c.closeWith(1000); return; }
    if (!m || typeof m.type !== 'string') { c.closeWith(1000); return; }
    if (m.type === 'HEARTBEAT') return;
    if (!RELAYED.has(m.type) || typeof m.dst !== 'string' || m.dst === c.id || !m.payload || typeof m.payload !== 'object') {
      c.closeWith(1000); return;
    }
    const dst = clients.get(m.dst);
    if (!dst || dst.closed) { c.sendJson({ type: 'EXPIRE', src: m.dst, dst: c.id }); stats.expired++; return; }
    dst.sendJson({ type: m.type, src: c.id, dst: m.dst, payload: m.payload });
    stats.relayed++;
  }

  // reaper: idle sockets and ids past their max age
  const reap = setInterval(() => {
    const now = Date.now();
    for (const c of clients.values()) {
      if (now - c.lastSeen > cfg.idleMs || now - c.born > cfg.maxAgeMs) { stats.reaped++; c.closeWith(1000, 'expired'); }
    }
  }, Math.min(5000, Math.max(250, cfg.idleMs / 4)));
  reap.unref?.();

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(cfg.port, cfg.host, () => {
      const port = server.address().port;
      log(`broker listening on ${cfg.host}:${port}${cfg.path}`);
      resolve({
        port, stats, clients,
        url: `ws://${cfg.host === '0.0.0.0' ? '127.0.0.1' : cfg.host}:${port}${cfg.path}?key=peerjs`,
        close: () => new Promise((r) => {
          clearInterval(reap);
          for (const c of clients.values()) c.closeWith(1001, 'shutdown');
          server.close(() => r());
          server.closeAllConnections?.();
        }),
      });
    });
  });
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argv = process.argv.slice(2);
  const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const port = Number(arg('--port', process.env.PORT ?? 9000));
  const host = arg('--host', process.env.HOST ?? '0.0.0.0');
  const trustProxy = argv.includes('--trust-proxy');   // only behind your own reverse proxy (docs/deploy.md §3)
  const b = await startBroker({ port, host, trustProxy, log: (l) => console.log(l) });
  setInterval(() => console.log(`clients ${b.clients.size} relayed ${b.stats.relayed} expired ${b.stats.expired} reaped ${b.stats.reaped}`), 60000).unref();
  const stop = async () => { await b.close(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
