// broker.js — signalling client: the PeerJS server protocol spoken over a raw
// WebSocket (no peerjs library). Works against the free PeerJS cloud broker
// (wss://0.peerjs.com/peerjs?key=peerjs) and against our own server/broker.mjs,
// which implements the same subset. See docs/research/netcode.md §1 and SYNTHESIS §5.
//
//   const b = await connectBroker({ urls: DEFAULT_BROKERS, id, token });
//   b.on('message', (m) => …);          // OFFER / ANSWER / CANDIDATE / EXPIRE / LEAVE (src set by the server)
//   b.send({ type: 'OFFER', dst, payload });
//   b.close();
//
// Rules from the measured cloud behaviour (netcode.md §1.3):
//  - send {"type":"HEARTBEAT"} every 5 s while open;
//  - never send LEAVE (the cloud closes the socket for it) — to leave, close the socket;
//  - keep frames < 16 KB (the cloud closes at ~24 KB with 1009);
//  - an id is reclaimed on reconnect with the SAME id + token, so a dropped
//    socket is reopened with backoff 1, 2, 4, 8 s (then 8 s) until close().
// Backends are just base URLs (…/peerjs?key=…), tried in order; a custom
// WebSocket implementation can be injected (Node tests use the global one).
// Ids and tokens are random (crypto.getRandomValues): no personal data is ever
// sent to a broker.

import { fillRandom } from './platform.js';

export const PEERJS_CLOUD = 'wss://0.peerjs.com:443/peerjs?key=peerjs';
/** Ordered default broker list: the free PeerJS cloud first. Add a self-hosted server/broker.mjs after it. */
export const DEFAULT_BROKERS = Object.freeze([PEERJS_CLOUD]);
export const MAX_FRAME = 16000;
const VERSION = '1.5.5';

/** Random base-36 string of n chars from crypto.getRandomValues (never Math.random). */
export function rand36(n) {
  const a = fillRandom(new Uint8Array(n));
  let s = '';
  for (let i = 0; i < n; i++) s += (a[i] % 36).toString(36);
  return s;
}

/** Full WebSocket URL for a broker base URL, id and token. */
export function brokerUrl(base, id, token) {
  const sep = base.includes('?') ? '&' : '?';
  const withKey = /[?&]key=/.test(base) ? base : `${base}${sep}key=peerjs`;
  return `${withKey}&id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}&version=${VERSION}`;
}

/** Broker list from a page query (?broker=<url>[,<url>]) in front of the defaults. */
export function brokersFromQuery(search = globalThis.location?.search ?? '', defaults = DEFAULT_BROKERS) {
  const q = new URLSearchParams(search).get('broker');
  if (!q) return [...defaults];
  const extra = q.split(',').map((s) => s.trim()).filter((s) => /^wss?:\/\//.test(s));
  return [...extra, ...defaults.filter((d) => !extra.includes(d))];
}

class BrokerError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/**
 * Open ONE socket to `base` with id/token. Resolves with the WebSocket on OPEN;
 * rejects with BrokerError code 'id-taken' | 'broker-error' | 'broker-unreachable'.
 */
function openSocket(WS, base, id, token, timeoutMs) {
  return new Promise((resolve, reject) => {
    let ws, done = false;
    const finish = (err) => {
      if (done) return; done = true; clearTimeout(timer);
      if (err) { try { ws?.close(); } catch { /* ignore */ } reject(err); } else resolve(ws);
    };
    const timer = setTimeout(() => finish(new BrokerError('broker-unreachable', `no OPEN from ${base} in ${timeoutMs} ms`)), timeoutMs);
    try { ws = new WS(brokerUrl(base, id, token)); } catch (e) { finish(new BrokerError('broker-unreachable', String(e?.message ?? e))); return; }
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.type === 'OPEN') finish(null);
      else if (m.type === 'ID-TAKEN') finish(new BrokerError('id-taken', 'ID is taken'));
      else if (m.type === 'ERROR') finish(new BrokerError('broker-error', m.payload?.msg ?? 'broker error'));
    };
    ws.onerror = () => finish(new BrokerError('broker-unreachable', `cannot reach ${base}`));
    ws.onclose = () => finish(new BrokerError('broker-unreachable', `${base} closed before OPEN`));
  });
}

/**
 * Connect to the first broker in `urls` that registers `id`.
 * @param {object} o
 * @param {string[]} [o.urls=DEFAULT_BROKERS]
 * @param {string} o.id
 * @param {string} [o.token]           reconnect secret (random if absent)
 * @param {function} [o.WebSocketImpl]  default globalThis.WebSocket
 * @param {number} [o.timeoutMs=8000]  per broker
 * @param {number} [o.heartbeatMs=5000]
 * @param {boolean} [o.reconnect=true] reopen a dropped socket with the same id/token
 * @returns {Promise<Broker>}  rejects with err.code 'id-taken' (from the first broker that answered so) or 'broker-unreachable'
 */
export async function connectBroker(o) {
  const WS = o.WebSocketImpl ?? globalThis.WebSocket;
  const urls = o.urls?.length ? o.urls : DEFAULT_BROKERS;
  const id = o.id, token = o.token ?? rand36(12);
  const timeoutMs = o.timeoutMs ?? 8000, heartbeatMs = o.heartbeatMs ?? 5000;
  let ws = null, url = null, lastErr = null;
  for (const base of urls) {
    try { ws = await openSocket(WS, base, id, token, timeoutMs); url = base; break; }
    catch (e) { lastErr = e; if (e.code === 'id-taken') throw e; }
  }
  if (!ws) throw lastErr ?? new BrokerError('broker-unreachable', 'no broker');

  const handlers = { message: new Set(), close: new Set(), reconnect: new Set(), error: new Set() };
  const emit = (k, v) => { for (const f of [...handlers[k]]) { try { f(v); } catch (e) { console.error(e); } } };
  let closed = false, hb = null, retry = null, backoff = 1000;
  const outbox = [];   // messages sent while reconnecting (flushed on OPEN)

  function attach(sock) {
    ws = sock;
    sock.onmessage = (ev) => {
      let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.type === 'OPEN' || m.type === 'HEARTBEAT') return;
      emit('message', m);
    };
    sock.onerror = () => {};
    sock.onclose = () => {
      clearInterval(hb); hb = null;
      if (closed) return;
      if (o.reconnect === false) { closed = true; emit('close', { reason: 'dropped' }); return; }
      emit('error', { code: 'broker-reconnecting', message: 'signalling socket dropped, reconnecting' });
      scheduleReconnect();
    };
    hb = setInterval(() => { if (sock.readyState === 1) sock.send('{"type":"HEARTBEAT"}'); }, heartbeatMs);
    backoff = 1000;
    while (outbox.length && sock.readyState === 1) sock.send(outbox.shift());
  }

  function scheduleReconnect() {
    if (closed || retry) return;
    retry = setTimeout(async () => {
      retry = null;
      if (closed) return;
      try {
        const s = await openSocket(WS, url, id, token, timeoutMs);
        if (closed) { s.close(); return; }
        attach(s);
        emit('reconnect', { url });
      } catch (e) {
        if (e.code === 'id-taken') { closed = true; emit('close', { reason: 'id-taken' }); return; }
        backoff = Math.min(8000, backoff * 2);
        scheduleReconnect();
      }
    }, backoff);
  }

  attach(ws);

  const broker = {
    id, token, get url() { return url; },
    get open() { return !closed && ws?.readyState === 1; },
    /** Send a protocol message (object). LEAVE is refused (the cloud closes sockets for it). */
    send(msg) {
      if (closed) return false;
      if (msg.type === 'LEAVE') throw new Error('broker.js: clients never send LEAVE (close the socket instead)');
      const s = JSON.stringify(msg);
      if (s.length > MAX_FRAME) throw new Error(`broker.js: signalling frame ${s.length} B > ${MAX_FRAME} B`);
      if (ws.readyState === 1) ws.send(s); else outbox.push(s);
      return true;
    },
    on(evt, fn) { handlers[evt].add(fn); return () => handlers[evt].delete(fn); },
    off(evt, fn) { handlers[evt].delete(fn); },
    /** Close the socket (the broker frees the id). */
    close() {
      if (closed) return;
      closed = true; clearInterval(hb); clearTimeout(retry);
      try { ws.close(1000); } catch { /* ignore */ }
      emit('close', { reason: 'closed' });
    },
  };
  return broker;
}

export { BrokerError };
