// rtc.js — one WebRTC peer connection with the two game DataChannels
// (SYNTHESIS §5, netcode.md §6). No library: native RTCPeerConnection.
//
//   u  id 0, negotiated, ordered:false, maxRetransmits:0  → SNAPSHOT / INPUT / PING / PONG
//   r  id 1, negotiated, ordered:true (reliable)            → JSON control, events, FULL keyframes
//
// Both channels are `negotiated` (created on both sides with fixed ids), so no
// `ondatachannel` is needed and the offer always carries the SCTP section.
//
//   const p = createPeer({ iceServers, onCandidate: (c) => sendViaBroker(c) });
//   guest: const sdp = await p.offer();     … host: const ans = await p.answer(offerSdp);
//   guest: await p.accept(ans);             both: p.addCandidate(c) for every remote CANDIDATE
//   p.on('open', …)   both channels open        p.on('message', (ch, data) => …)  data: Uint8Array | string
//   p.on('state', s)  'connecting'|'open'|'disconnected'|'closed'
//   p.on('close', { reason })   reason: 'closed' | 'channel-closed' | 'ice-failed' | 'ice-timeout'
//
// Failure handling: remote candidates are queued until setRemoteDescription
// resolves; ICE `disconnected` for longer than disconnectMs (5 s) or `failed`
// closes the peer with 'ice-failed' (room.js then re-offers on a fresh
// connection with its rejoin token); not open within openTimeoutMs (15 s)
// closes with 'ice-timeout' (typically a symmetric NAT without TURN).

/** STUN (Google, Cloudflare) + the PeerJS public TURN (best effort), netcode.md §5. */
export const DEFAULT_ICE = Object.freeze([
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
]);

export const CHANNELS = Object.freeze({
  u: { id: 0, init: { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 } },
  r: { id: 1, init: { negotiated: true, id: 1, ordered: true } },
});

/**
 * @param {object} [o]
 * @param {object[]} [o.iceServers=DEFAULT_ICE]
 * @param {function} [o.onCandidate]     (candidateInit) → void: trickle our candidates to the other side
 * @param {number} [o.openTimeoutMs=15000]
 * @param {number} [o.disconnectMs=5000]
 * @param {function} [o.RTCPeerConnection]  injectable (default globalThis.RTCPeerConnection)
 */
export function createPeer(o = {}) {
  const RTC = o.RTCPeerConnection ?? globalThis.RTCPeerConnection;
  if (!RTC) throw Object.assign(new Error('WebRTC is not available in this browser'), { code: 'no-webrtc' });
  const pc = new RTC({ iceServers: o.iceServers ?? DEFAULT_ICE });
  const handlers = { open: new Set(), message: new Set(), state: new Set(), close: new Set() };
  const emit = (k, a, b) => { for (const f of [...handlers[k]]) { try { f(a, b); } catch (e) { console.error(e); } } };
  const ch = { u: pc.createDataChannel('u', CHANNELS.u.init), r: pc.createDataChannel('r', CHANNELS.r.init) };
  const pending = [];          // remote candidates received before the remote description
  let haveRemote = false, state = 'connecting', closed = false, discTimer = null;
  const stats = { sent: 0, sentBytes: 0, recv: 0, recvBytes: 0, candidatesOut: 0, candidatesIn: 0 };

  const openTimer = setTimeout(() => { if (state !== 'open') finish('ice-timeout'); }, o.openTimeoutMs ?? 15000);

  function setState(s) { if (s !== state) { state = s; emit('state', s); } }
  function finish(reason) {
    if (closed) return;
    closed = true;
    clearTimeout(openTimer); clearTimeout(discTimer);
    try { ch.u.close(); ch.r.close(); } catch { /* ignore */ }
    try { pc.close(); } catch { /* ignore */ }
    setState('closed');
    emit('close', { reason });
  }

  for (const name of ['u', 'r']) {
    const c = ch[name];
    c.binaryType = 'arraybuffer';
    c.onopen = () => {
      if (ch.u.readyState === 'open' && ch.r.readyState === 'open' && state !== 'open') {
        clearTimeout(openTimer); setState('open'); emit('open');
      }
    };
    c.onmessage = (ev) => {
      const d = ev.data;
      const data = typeof d === 'string' ? d : new Uint8Array(d);
      stats.recv++; stats.recvBytes += typeof d === 'string' ? d.length : data.byteLength;
      emit('message', name, data);
    };
    c.onclose = () => { if (!closed) finish('channel-closed'); };
  }

  pc.onicecandidate = (ev) => {
    // skip the null end-of-candidates event and empty candidate strings (as peerjs does)
    if (!ev.candidate || !ev.candidate.candidate) return;
    stats.candidatesOut++;
    o.onCandidate?.(ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate);
  };
  pc.oniceconnectionstatechange = () => {
    const s = pc.iceConnectionState;
    if (s === 'failed') finish('ice-failed');
    else if (s === 'disconnected') {
      if (state === 'open') setState('disconnected');
      clearTimeout(discTimer);
      discTimer = setTimeout(() => { if (pc.iceConnectionState === 'disconnected') finish('ice-failed'); }, o.disconnectMs ?? 5000);
    } else if (s === 'connected' || s === 'completed') {
      clearTimeout(discTimer);
      if (state === 'disconnected') setState('open');
    } else if (s === 'closed') finish('closed');
  };

  async function flush() {
    haveRemote = true;
    while (pending.length) {
      const c = pending.shift();
      try { await pc.addIceCandidate(c); } catch { /* stale candidate */ }
    }
  }

  const peer = {
    pc, channels: ch,
    get state() { return state; },
    get closed() { return closed; },
    stats,
    /** Offerer (guest): create and set the local offer; returns its SDP. */
    async offer() {
      const d = await pc.createOffer();
      await pc.setLocalDescription(d);
      return pc.localDescription.sdp;
    },
    /** Answerer (host): apply the remote offer and return the answer SDP. */
    async answer(offerSdp) {
      await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
      await flush();
      const d = await pc.createAnswer();
      await pc.setLocalDescription(d);
      return pc.localDescription.sdp;
    },
    /** Offerer: apply the remote answer. */
    async accept(answerSdp) {
      await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
      await flush();
    },
    /** Add a remote candidate (queued until the remote description is set). */
    addCandidate(c) {
      if (closed || !c || !c.candidate) return;
      stats.candidatesIn++;
      if (!haveRemote) pending.push(c);
      else pc.addIceCandidate(c).catch(() => {});
    },
    /** Send on 'u' or 'r'. Returns false if that channel is not open. */
    send(name, data) {
      const c = ch[name];
      if (closed || c.readyState !== 'open') return false;
      try { c.send(data); } catch { return false; }
      stats.sent++; stats.sentBytes += typeof data === 'string' ? data.length : data.byteLength;
      return true;
    },
    bufferedAmount(name) { return ch[name].bufferedAmount; },
    /** Selected candidate pair: { rttMs, relay } (null if unknown). */
    async linkInfo() {
      try {
        const rep = await pc.getStats();
        let pair = null;
        rep.forEach((s) => { if (s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded') pair = s; });
        if (!pair) return null;
        const loc = rep.get(pair.localCandidateId);
        return { rttMs: (pair.currentRoundTripTime ?? 0) * 1000, relay: loc?.candidateType === 'relay' };
      } catch { return null; }
    },
    on(evt, fn) { handlers[evt].add(fn); return () => handlers[evt].delete(fn); },
    close() { finish('closed'); },
  };
  return peer;
}
