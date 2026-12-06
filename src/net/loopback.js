// loopback.js — an in-page simulated network link between two endpoints
// (netcode.md §7.9: "build this first"). Deterministic: the link has its own
// mulberry32 stream (seeded), and time is supplied by the caller (virtual ms),
// so a test run is a pure function of (seed, traffic, clock).
//
//   const link = createLoopback({ latencyMs: 75, jitterMs: 15, loss: 0.05, seed: 7 });
//   link.a.onmessage = (channel, data) => …;      // endpoint A (e.g. host)
//   link.b.send('u', bytes);                       // B → A, unreliable channel
//   link.advance(nowMs);                           // deliver everything due by nowMs
//
// Channels mirror the WebRTC plan (SYNTHESIS §5):
//   'u'  unordered, unreliable (maxRetransmits 0): each packet is dropped with
//        probability `loss`, delayed by latency ± jitter (uniform), and with
//        probability `reorder` held back by an extra 0..reorderMs; duplicated
//        with probability `dup`.
//   'r'  ordered, reliable: never dropped; a "lost" transmission is retried
//        after one RTT (2 × latency), at most MAX_RETRANSMITS times, and
//        delivery order is kept (head-of-line blocking, like SCTP ordered).
// latencyMs is ONE-WAY (RTT ≈ 2 × latencyMs).
//
// Payloads: Uint8Array (copied into a pooled buffer at send time, so senders
// may reuse their buffers; the receiver gets a view valid only during its
// onmessage call) or strings (passed as is). No per-packet allocation once the
// pool is warm.

import { mulberry32 } from '../engine/math/prng.js';

/** Reliable channel: at most this many retransmits per packet (a link at loss = 1 still terminates). */
const MAX_RETRANSMITS = 50;

/**
 * @param {object} o
 * @param {number} [o.latencyMs=40]  one-way base latency
 * @param {number} [o.jitterMs=0]    uniform ± jitter on each unreliable packet
 * @param {number} [o.loss=0]        drop probability (unreliable); retransmit probability (reliable)
 * @param {number} [o.reorder=0]     probability of an extra 0..reorderMs hold-back
 * @param {number} [o.reorderMs]     default 2 × jitterMs + 10
 * @param {number} [o.dup=0]         duplicate probability (unreliable)
 * @param {number} [o.seed=1]
 */
export function createLoopback(o = {}) {
  const cfg = {
    latencyMs: o.latencyMs ?? 40, jitterMs: o.jitterMs ?? 0, loss: o.loss ?? 0,
    reorder: o.reorder ?? 0, reorderMs: o.reorderMs ?? 2 * (o.jitterMs ?? 0) + 10, dup: o.dup ?? 0,
  };
  const rng = mulberry32((o.seed ?? 1) >>> 0);
  const pool = [];                 // free Uint8Array buffers
  const queue = [];                // in-flight packets (unsorted; small)
  const free = [];                 // recycled packet records
  let seq = 0, now = 0;

  function endpoint(name) {
    const ep = {
      name, peer: null, onmessage: null, lastReliableAt: 0,
      stats: { sent: 0, sentBytes: 0, dropped: 0, delivered: 0, retransmits: 0, duplicated: 0 },
      /** Send on channel 'u' (unreliable) or 'r' (reliable). Returns the queued byte count (bufferedAmount-like). */
      send(channel, data) {
        const len = typeof data === 'string' ? data.length : data.byteLength;
        ep.stats.sent++; ep.stats.sentBytes += len;
        if (channel === 'r') {
          let t = now + cfg.latencyMs;
          // retransmits are capped (MAX_RETRANSMITS): with loss = 1 the old loop never ended
          for (let r = 0; r < MAX_RETRANSMITS && cfg.loss > 0 && rng.float() < cfg.loss; r++) { t += 2 * cfg.latencyMs; ep.stats.retransmits++; }
          if (t < ep.lastReliableAt) t = ep.lastReliableAt;     // ordered
          ep.lastReliableAt = t;
          enqueue(ep, channel, data, len, t);
          return 0;
        }
        if (cfg.loss > 0 && rng.float() < cfg.loss) { ep.stats.dropped++; return 0; }
        const copies = cfg.dup > 0 && rng.float() < cfg.dup ? 2 : 1;
        if (copies === 2) ep.stats.duplicated++;
        for (let c = 0; c < copies; c++) {
          let t = now + cfg.latencyMs + (cfg.jitterMs > 0 ? (rng.float() * 2 - 1) * cfg.jitterMs : 0);
          if (cfg.reorder > 0 && rng.float() < cfg.reorder) t += rng.float() * cfg.reorderMs;
          enqueue(ep, channel, data, len, t);
        }
        return 0;
      },
    };
    return ep;
  }

  function enqueue(from, channel, data, len, at) {
    let payload = data;
    if (typeof data !== 'string') {
      let buf = null;
      for (let i = pool.length - 1; i >= 0; i--) if (pool[i].byteLength >= len) { buf = pool[i]; pool[i] = pool[pool.length - 1]; pool.pop(); break; }
      if (!buf) buf = new Uint8Array(Math.max(256, len));
      buf.set(data.byteLength === len ? data : data.subarray(0, len));
      payload = buf;
    }
    const q = free.pop() ?? { to: null, channel: '', payload: null, len: 0, at: 0, seq: 0 };
    q.to = from.peer; q.channel = channel; q.payload = payload; q.len = len; q.at = at; q.seq = seq++;
    queue.push(q);
  }

  const a = endpoint('a'), b = endpoint('b');
  a.peer = b; b.peer = a;
  const views = new Map();   // pooled buffer → reusable subarray per length (avoids allocations)
  function viewOf(buf, len) {
    if (buf.byteLength === len) return buf;
    let m = views.get(buf);
    if (!m) { m = new Map(); views.set(buf, m); }
    let v = m.get(len);
    if (!v) { v = buf.subarray(0, len); m.set(len, v); }
    return v;
  }

  /** Advance the link clock to nowMs and deliver every packet due (in arrival order). */
  function advance(nowMs) {
    if (nowMs > now) now = nowMs;
    for (;;) {
      let best = -1;
      for (let i = 0; i < queue.length; i++) {
        const q = queue[i];
        if (q.at > now) continue;
        if (best < 0 || q.at < queue[best].at || (q.at === queue[best].at && q.seq < queue[best].seq)) best = i;
      }
      if (best < 0) break;
      const q = queue[best];
      queue[best] = queue[queue.length - 1]; queue.pop();
      q.to.stats.delivered++;
      const data = typeof q.payload === 'string' ? q.payload : viewOf(q.payload, q.len);
      if (q.to.onmessage) q.to.onmessage(q.channel, data);
      if (typeof q.payload !== 'string') pool.push(q.payload);
      q.payload = null; free.push(q);
    }
  }

  return {
    a, b, cfg,
    get now() { return now; },
    advance,
    /** Packets still in flight. */
    get inFlight() { return queue.length; },
    /** Change latency/jitter/loss on the fly (dev overlay). */
    configure(c) { Object.assign(cfg, c); },
  };
}
