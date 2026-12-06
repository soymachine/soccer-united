# Netcode research — Soccer United (R1/netcode)

Scope: the cheapest zero-library way to add "create room → send code to a friend → join"
online play to a static browser game, plus a netcode design for a fast 2-human
(11v11, AI team-mates) top-down soccer game. World units follow
`docs/research/mechanics.md`: metres, x = 0..68 across, y = 0..105 along, fixed 60 Hz.

Legend: **[verified]** = tested live from this sandbox on 2026-12-06 or read in package
source; **[doc]** = vendor documentation via search; **[uncertain]** = memory or secondhand,
re-check before you rely on it.

---

## 0. TL;DR / recommendation

| Layer | Primary | Fallback |
|---|---|---|
| Signalling | **PeerJS public cloud broker `wss://0.peerjs.com/peerjs`**, spoken directly (raw `WebSocket`, about 150 lines, no peerjs library) | **Our own PeerJS-protocol-compatible broker** (`server/`): a zero-dep Node server (self-host / Render free) and the same protocol as a Cloudflare Worker + Durable Object (free plan). The client tries a broker list in order, so the client code is identical. |
| Transport | WebRTC `RTCDataChannel`s, binary. One **unreliable/unordered** channel (snapshots, inputs, pings) and one **reliable/ordered** channel (handshake, events, chat). | TURN relay (see §5), then as a last resort game packets relayed over the signalling WebSocket of our own broker |
| NAT | STUN `stun:stun.l.google.com:19302` + `stun:stun.cloudflare.com:3478` | TURN: the PeerJS public TURN (`turn:eu-0/us-0.turn.peerjs.com:3478`, `peerjs`/`peerjsp`, best-effort) and optionally Cloudflare TURN (1000 GB/mo free; credentials minted by our Worker) |
| Sim model | **Host-authoritative 60 Hz**. The guest sends inputs (redundant, every tick). The host sends full quantized snapshots (≈215 B) every tick. The guest **interpolates** everyone but its controlled player, which it **predicts + reconciles** (and the ball while dribbling). | If the sim is later made deterministic, upgrade to rollback (GGPO-style). See §7.6. |
| Room code | 5 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (32 symbols, no I/O/0/1), shown as `K7M-QX`-style; broker id `sutd1-<CODE>-h` | — |

Firebase RTDB and Supabase Realtime both work as signalling, but both need a vendor
account/project and a key in the client, plus their own protocol. They are documented in §3–4
as alternatives only and are **not recommended**.

---

## 1. Candidate (a): PeerJS public cloud broker — exact protocol

Sources: npm `peerjs@1.5.5` (client; `lib/socket.ts`, `lib/api.ts`, `lib/negotiator.ts`,
`lib/peer.ts`, `lib/util.ts`, `lib/enums.ts`) and npm `peer@1.0.2` (reference server; `src/services/webSocketServer`,
`src/messageHandler/handlers/transmission`, `src/services/messagesExpire`, `src/config`).
Read from the registry tarballs' sourcemaps in a scratch dir (research only, not a dependency).
Live behaviour was probed with raw WebSockets against `0.peerjs.com`.
https://registry.npmjs.org/peerjs/-/peerjs-1.5.5.tgz ·
https://registry.npmjs.org/peer/-/peer-1.0.2.tgz · https://peerjs.com/peerserver.html

### 1.1 Endpoints
- Client defaults: `host = "0.peerjs.com"`, `port = 443`, `path = "/"`, `key = "peerjs"`, `secure = true`,
  `pingInterval = 5000` ms. **[verified source]**
- **REST id** (optional; we can choose our own ids):
  `GET https://0.peerjs.com:443/peerjs/id?ts=<Date.now()><Math.random()>&version=1.5.5`
  The URL is `${proto}://${host}:${port}${path}${key}/id`, which gives `/peerjs/id` with the default key.
  The response is `200 text/plain`, a UUID (e.g. `6c5554c5-ed0d-4e7d-ba42-846d38491240`), with CORS `*`.
  Behind Cloudflare. **[verified live]** `GET https://0.peerjs.com/` returns
  `{"name":"PeerJS Server",...,"location":"EU"}`.
- **WebSocket**:
  `wss://0.peerjs.com:443/peerjs?key=peerjs&id=<ID>&token=<TOKEN>&version=1.5.5`
  The client builds it as `wsProtocol + host + ":" + port + path + "peerjs?key=" + key` then
  `&id=${id}&token=${token}` then `&version=` + version. `version` is optional. **[verified source + live]**
  - `token` = `Math.random().toString(36).slice(2)` in the client. It is a reconnect secret: reconnecting
    with the same id **and** the same token reclaims the id (verified: close, then reopen the same id/token,
    gives `OPEN`).
  - Id rule in the client: `/^[A-Za-z0-9]+(?:[ _-][A-Za-z0-9]+)*$/`. The cloud server itself
    accepted ids containing `.` and 86-char ids **[verified]**. Stay within the client regex anyway.
  - A wrong `key` was still accepted by the cloud (got `OPEN`) **[verified]**. Use `peerjs`.

### 1.2 Messages (all JSON text frames)
Server → client:

| type | shape | when |
|---|---|---|
| `OPEN` | `{"type":"OPEN"}` | right after the socket is accepted and the id is registered (≈130 ms after the TCP/TLS connect; full connect ≈300–600 ms measured through our proxy) |
| `ID-TAKEN` | `{"type":"ID-TAKEN","payload":{"msg":"ID is taken"}}` then close 1000 | id is online with a different token **[verified]** |
| `ERROR` | `{"type":"ERROR","payload":{"msg":"..."}}` then close | reference server: missing id/token/key (`"No id, token, or key supplied to websocket server"`), bad key, `"Server has reached its concurrent user limit"` (reference default 5000) |
| `OFFER`/`ANSWER`/`CANDIDATE` | `{"type":..,"src":"<sender id>","dst":"<my id>","payload":{...}}` | relayed from a peer. The server **sets `src`** itself (you cannot spoof it). The cloud re-serialises with sorted keys. |
| `EXPIRE` | `{"type":"EXPIRE","src":"<unreachable peer>","dst":"<me>"}` | the dst peer is not connected. **Cloud: immediate (≈130 ms), no queueing** **[verified]**. The reference server instead queues for `expire_timeout`=5000 ms (checked every 1000 ms) and only then sends EXPIRE. |
| `LEAVE` | `{"type":"LEAVE","src":..,"dst":..}` | the reference server sends it when relaying to a dead socket fails. The peerjs client treats it as "remote peer gone, close its connections". |

Client → server:

| type | exact shape as peerjs sends it |
|---|---|
| `HEARTBEAT` | `{"type":"HEARTBEAT"}` every `pingInterval` (5000 ms, `setTimeout` chain started at `onopen`). Reference server: `alive_timeout` = 90 000 ms, checked every 300 ms. |
| `OFFER` | `{"type":"OFFER","payload":{"sdp":{"type":"offer","sdp":"v=0\r\n..."},"type":"data","connectionId":"dc_<rand>","metadata":<any>,"label":"dc_<rand>","reliable":false,"serialization":"binary"},"dst":"<peer id>"}` (`label` defaults to connectionId; `serialization` ∈ `binary`,`binary-utf8`,`json`,`raw`) |
| `ANSWER` | `{"type":"ANSWER","payload":{"sdp":{"type":"answer","sdp":"..."},"type":"data","connectionId":"dc_<rand>"},"dst":"<peer id>"}` |
| `CANDIDATE` | `{"type":"CANDIDATE","payload":{"candidate":<RTCIceCandidate JSON: {candidate,sdpMid,sdpMLineIndex,usernameFragment}>,"type":"data","connectionId":"dc_<rand>"},"dst":"<peer id>"}`. peerjs skips null/empty end-of-candidates events. |

Notes on the peerjs client flow (for reference; we do not need to interoperate with real
peerjs clients):
- The initiator creates the data channel with `{ordered: !!reliable}` (peerjs ≥1.5 then
  layers its own chunking/serialisation; irrelevant to us), sends OFFER, and the receiver
  answers. Candidates that arrive before the connection object exists are stored per
  `connectionId` (`_lostMessages`) and replayed. **We must do the same**: queue remote
  candidates until `setRemoteDescription` has resolved.
- peerjs' default `RTCConfiguration`:
  `{iceServers:[{urls:"stun:stun.l.google.com:19302"},{urls:["turn:eu-0.turn.peerjs.com:3478","turn:us-0.turn.peerjs.com:3478"],username:"peerjs",credential:"peerjsp"}],sdpSemantics:"unified-plan"}` **[verified source]**.

### 1.3 Cloud-broker validation and limits (measured live, 2026-12-06) **[verified]**
The cloud broker is **not** the plain reference server. It validates messages and **closes the
sender's socket (code 1000)** for:
- non-JSON frames;
- unknown `type` (e.g. `FOO`);
- `OFFER` whose `payload` isn't the peerjs shape (e.g. `{a:1}`), or whose `sdp.sdp` is not a
  plausible SDP (`"v=0"` alone was rejected; a realistic data-channel SDP passed);
- `OFFER` addressed to yourself;
- `LEAVE` sent by a client (any client-sent LEAVE closed the socket, so **never send LEAVE**;
  just close the socket).

Accepted and relayed: proper OFFER/ANSWER (extra `metadata` object passes through),
CANDIDATE with a candidate object **even when the candidate string is empty and the payload
has extra fields** (`"extra":{"game":1}` was delivered intact). HEARTBEAT is accepted
silently. Other measurements:
- Max frame: 16 000-char payload OK; **≥24 000 chars → close 1009 (message too big)**. Keep
  signalling frames < 16 KB (a data-only SDP is ≈ 0.5–1.5 KB, so fine).
- Burst: 100 CANDIDATE messages back-to-back were all delivered, no throttling seen.
- An idle socket with heartbeats stayed open. (We did not test the cloud's idle timeout; assume
  reference behaviour, so keep the 5 s heartbeat.)

App-level side channel (**[uncertain]**: it relies on observed leniency and may change).
For "room full / wrong version / host rejects" before WebRTC is up, the host can send
`{"type":"CANDIDATE","dst":guest,"payload":{"candidate":{"candidate":"","sdpMid":"0","sdpMLineIndex":0},"type":"data","connectionId":"<cid>","su":{"t":"reject","reason":"full"}}}`.
The guest checks `payload.su` before `addIceCandidate`. The robust alternative is to
let the DataChannel open and reject over the reliable channel. **Implement the reliable-channel
path as the source of truth and treat `su` as an optimisation.**

### 1.4 Reliability / ToS **[doc + uncertain]**
- PeerJS docs: the cloud server is free and "for production, you can host your own"
  (https://peerjs.com/peerserver.html, https://peerjs.com/client/faq). No published
  rate limits/SLA found. A 2026 third-party post describes it as donation-funded, best-effort,
  with past outages (https://dev.to/alakkadshaw/peerjs-alternatives-in-2026-free-turn-auto-reconnect-and-which-webrtc-library-to-actually-pick-14ad) **[secondhand]**.
- Consequence: use it as the zero-config default, **namespace our ids** (`sutd1-...`) to avoid
  colliding with other apps on the shared `peerjs` key, keep a fallback broker URL list, and
  show a clear "matchmaking server unreachable, try again / use alt server" error.
- Privacy: the broker sees SDP/ICE (public IPs). This is normal for WebRTC; mention it in the help text.

### 1.5 Raw-protocol client algorithm (implementation-ready)
```
ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
hostId(code)  = `sutd1-${code}-h`          // "sutd1" = app + protocol version 1
guestId()     = `sutd1-g-${rand36(10)}`
BROKERS = ["wss://0.peerjs.com:443/peerjs?key=peerjs", <own fallback(s)>]

connectBroker(id, token):
  ws = new WebSocket(`${base}&id=${id}&token=${token}&version=1.5.5`)
  resolve on {"type":"OPEN"}; reject on ID-TAKEN / ERROR / close-before-OPEN / 8 s timeout
  every 5000 ms: ws.send('{"type":"HEARTBEAT"}')   // stop on close

HOST:
  loop up to 5 times: code = random 5 chars; connectBroker(hostId(code), token)
    ID-TAKEN → new code
  show code; wait for OFFER (src = guest id, payload.connectionId = cid)
  if a guest is already bound and src != bound guest → reject (see §1.3), ignore
  pc = new RTCPeerConnection(ICE_CONFIG); createChannels(pc)   // negotiated, see §6
  pc.onicecandidate = e => e.candidate && e.candidate.candidate &&
      send({type:"CANDIDATE",dst:src,payload:{candidate:e.candidate.toJSON(),type:"data",connectionId:cid}})
  await pc.setRemoteDescription(payload.sdp); flush queued candidates
  ans = await pc.createAnswer(); await pc.setLocalDescription(ans)
  send({type:"ANSWER",dst:src,payload:{sdp:{type:"answer",sdp:pc.localDescription.sdp},type:"data",connectionId:cid}})

GUEST:
  connectBroker(guestId(), token)
  pc = new RTCPeerConnection(ICE_CONFIG); createChannels(pc)
  cid = "dc_" + rand36(10)
  offer = await pc.createOffer(); await pc.setLocalDescription(offer)
  send({type:"OFFER",dst:hostId(code),payload:{sdp:{type:"offer",sdp:offer.sdp},type:"data",
        connectionId:cid,label:cid,reliable:false,serialization:"raw",metadata:{v:1,name}}})
  on EXPIRE with src==hostId(code) → "Room not found" (cloud answers in ~130 ms)
  on ANSWER (src==hostId, cid match) → setRemoteDescription; flush candidate queue
  on CANDIDATE → if remoteDescription set: pc.addIceCandidate(c) else queue
  timeout: no ANSWER in 10 s → "Host not responding"; ICE not connected in 15 s → "Could not connect (NAT)"
Both keep the broker socket open during the match (heartbeat 5 s) so ICE restarts work (§7.7).
```
Trickle ICE is used (candidates are sent as they are found). Expected time to first DataChannel
`open`: broker connect 0.3–0.6 s, plus offer/answer ≈2×RTT_broker, plus ICE 0.2–2 s (host/srflx).
TURN adds about 0.5 s **[uncertain estimate]**.

---

## 2. Candidate (c): own zero-dependency signalling server

### 2.1 Design: implement the same PeerJS subset
The client only knows one protocol, so the broker is just a URL. The server needs:
- `GET <path>/peerjs/id` returns a UUID (`crypto.randomUUID()`), CORS `*`. Optional.
- WS upgrade on `<path>/peerjs?key&id&token`. Validation: id/token/key present → else `ERROR`.
  If id is online: same token → rebind the socket (reconnect), different token → `ID-TAKEN` and close.
  Otherwise register and send `{"type":"OPEN"}`.
- Relay `OFFER|ANSWER|CANDIDATE` with `src` set by the server. If dst is offline: send `EXPIRE` back
  immediately. (Optionally queue for 5 s like the reference server; immediate is simpler and matches the cloud.)
- `HEARTBEAT` updates lastSeen. Reap sockets idle > 60 s.
- Limits: frame ≤ 64 KB, ≤ 50 msgs/s per socket, ≤ 2 sockets per room prefix
  (`sutd1-<CODE>-*`) plus spectators later.
- **Extension (our broker only):** `{"type":"RELAY","dst":..,"payload":"<base64 game packet>"}`
  as the last-resort game transport when WebRTC ICE fails. This is TCP, so there is
  head-of-line blocking. Acceptable at 30 Hz snapshots for a fallback.

### 2.2 Manual WebSocket in Node without libraries (RFC 6455) **[well-known spec]**
- HTTP server `server.on('upgrade', (req, socket, head) => ...)`. Check `Upgrade: websocket`,
  `Sec-WebSocket-Version: 13`. Reply:
  ```
  HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n
  Sec-WebSocket-Accept: base64(sha1(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))\r\n\r\n
  ```
  (`crypto.createHash('sha1').update(key+GUID).digest('base64')`). Do not negotiate extensions
  (ignore `permessage-deflate`) or subprotocols.
- Frame parse (keep a per-socket buffer, since TCP chunks split frames):
  `b0 = FIN(0x80) | opcode(0x0F)`; `b1 = MASK(0x80) | len7`; len7 126 means the next 2 bytes are a BE u16,
  len7 127 means the next 8 bytes are a BE u64 (reject > 64 KB). Client frames **must** be masked: a 4-byte
  key follows, `payload[i] ^= mask[i & 3]`. Opcodes: 0x0 continuation, 0x1 text, 0x2 binary,
  0x8 close (echo close and end), 0x9 ping (reply 0xA pong with the same payload), 0xA pong.
  Reassemble fragments until FIN.
- Frame write (server → client is unmasked): `[0x81, len<126?len : 126/127 + ext len, ...payload]`.
- Send a ping every 30 s to keep proxies (Render/Cloudflare) from idling the connection.
- About 150 lines. Test with the browser's native `WebSocket` and Node 22's global `WebSocket`
  client.

### 2.3 Free hosting options
| Host | Free-tier facts | Fit |
|---|---|---|
| **Cloudflare Workers + Durable Objects** | DOs are on the Workers **Free** plan since 2025-04-07 (SQLite-backed). Limits: 100 000 requests/day (**incoming WS messages count as requests**), 13 000 GB-s/day duration. WebSocket **Hibernation API** avoids duration billing while idle. [doc] https://developers.cloudflare.com/durable-objects/platform/pricing · https://developers.cloudflare.com/changelog/2025-04-07-durable-objects-free-tier | **Best fallback.** One DO per room: `env.ROOMS.idFromName(code)` with the code parsed from the id (`sutd1-<CODE>-…`), so both peers land in the same object and no global state is needed. Signalling ≈ 20–60 msgs per match gives ≈ 2 000+ matches/day free. No native WS lib is needed (`new WebSocketPair()`, `state.acceptWebSocket(ws)`). The same Worker can mint Cloudflare TURN credentials (§5). |
| **Render free web service** | Spins down after **15 min** without inbound HTTP/WS traffic, **~1 min** cold start, may restart at any time. Free 750 instance-h/month **[uncertain number]**. [doc] https://render.com/docs/free | OK for the zero-dep Node server. The cold start is bad UX for the first room of the day. Single instance, so an in-memory map works. |
| **Deno Deploy** | Free ≈ 1 M requests/month, 20 GiB egress **[uncertain, third-party]**. `Deno.upgradeWebSocket` is native. Isolates are per region, so two peers can hit different isolates. Needs `BroadcastChannel`/KV to route **[uncertain]**. https://deno.com/deploy/pricing | Possible but routing is awkward. |
| **Fly.io** | Legacy free allowances ended for new orgs (2024) **[uncertain]**. | Not free. Skip. |

---

## 3. Candidate (b): Firebase Realtime Database (REST + SSE) — alternative

- Needs a Firebase project (Google account). The client embeds the DB URL
  `https://<project>-default-rtdb.<region>.firebasedatabase.app`. Security rules must restrict
  `/rooms/$code` (open rules can be abused).
- Signalling over REST: `PUT /rooms/K7MQX/offer.json` (body = JSON), `PUT /rooms/K7MQX/answer.json`,
  `POST /rooms/K7MQX/cand_g.json` (push id). Clean up with `DELETE /rooms/K7MQX.json`.
- Receive: `new EventSource('https://…/rooms/K7MQX.json')` (Accept `text/event-stream`).
  Named events are `put` and `patch`, whose `data` is `{"path":"/sub/path","data":<json>}`, plus `keep-alive`
  (data null), `cancel` (rules denied), and `auth_revoked`. [doc] https://firebase.google.com/docs/reference/rest/database ·
  https://firebase.blog/posts/2014/03/announcing-streaming-for-firebase-rest
- Spark (free) limits: **100 simultaneous connections, cannot be raised**. Over-limit connections
  are refused. Exceeding a monthly quota turns the app off for the month. Storage is 1 GB and download
  is 10 GB/month **[uncertain: older figures]**. [doc] https://firebase.google.com/docs/database/usage/limits
- Verdict: works with zero libraries (fetch + EventSource), but it needs an account, rules, and
  cleanup, and the 100-connection cap is a hard ceiling. Not recommended as primary. It is also not
  on our network allowlist for testing.

## 4. Candidate (d): Supabase Realtime (Broadcast) — alternative

- Free plan: **200 concurrent connections, 100 msgs/s, 2 M messages/month**. Free projects
  reportedly pause after ~7 days idle **[uncertain, third-party]**.
  [doc] https://supabase.com/docs/guides/realtime/limits · https://supabase.com/docs/guides/realtime/pricing
- Zero-lib protocol is Phoenix channels over WS **[uncertain, from memory: verify against
  supabase/realtime-js before use]**:
  `wss://<ref>.supabase.co/realtime/v1/websocket?apikey=<anon key>&vsn=1.0.0`.
  Join: `{"topic":"realtime:room-K7MQX","event":"phx_join","payload":{"config":{"broadcast":{"self":false,"ack":false},"presence":{"key":""}}},"ref":"1","join_ref":"1"}`.
  Send: `{"topic":"realtime:room-K7MQX","event":"broadcast","payload":{"type":"broadcast","event":"sig","payload":{...}},"ref":"2"}`.
  Heartbeat: `{"topic":"phoenix","event":"heartbeat","payload":{},"ref":"n"}` every 25 s.
- Verdict: OK as signalling, but it needs an account and key, there is the pause risk, and 2 M msgs/month is
  only ≈ 4.6 h of 60 Hz 2-way game relay, so it is **not** a game-data fallback. Not recommended.

---

## 5. STUN / TURN

- STUN (free, unlimited): `stun:stun.l.google.com:19302`, `stun:stun1.l.google.com:19302`,
  `stun:stun.cloudflare.com:3478` ([doc] Cloudflare: "free and unlimited",
  https://developers.cloudflare.com/realtime/turn/faq/). Use **≤ 2 STUN URLs**; more only slows gathering.
- Share of sessions that need TURN (symmetric NAT, strict corporate/mobile CGNAT): commonly
  quoted as ~10–20 % **[uncertain]**. Without TURN those users get "could not connect".
- Free TURN options:
  | Option | Limits | How |
  |---|---|---|
  | PeerJS public TURN | none published, best-effort **[uncertain]**; 3478 UDP/TCP only (no 443/TLS), so strict firewalls still fail | static creds `peerjs`/`peerjsp` on `turn:eu-0.turn.peerjs.com:3478`, `turn:us-0.turn.peerjs.com:3478` (from peerjs source). Could not test UDP from the sandbox. |
  | **Cloudflare Realtime TURN** | **1 000 GB/month free** (shared with SFU), then $0.05/GB; `turn.cloudflare.com` 3478/udp, 3478/tcp, 5349/tls (+443 alt **[uncertain]**) [doc] https://developers.cloudflare.com/realtime/turn/ | needs a TURN key id + API token (secret). Our Worker exposes `GET /turn` and mints short-lived ICE creds via the Cloudflare API (`POST https://rtc.live.cloudflare.com/v1/turn/keys/<KEY_ID>/credentials/generate` with `{"ttl":86400}` **[uncertain path, verify]**). The secret stays in the Worker. |
  | Metered Open Relay | **20 GB/month free**, requires a free account + API key. Free plan uses `standard.relay.metered.ca` only. Legacy anonymous `openrelay.metered.ca`/`openrelayproject` creds are deprecated. [doc] https://metered.ca/tools/openrelay/ | fetch creds from `https://<app>.metered.live/api/v1/turn/credentials?apiKey=<key>` **[uncertain]**. The key is public in the client by their design. |
- TURN traffic per match (§7.4): ≈ 23 KB/s total, so a 5-min match uses ≈ 7 MB. 20 GB is about 2 800 relayed matches/month and
  1 000 GB is effectively unlimited for us.
- `iceTransportPolicy` stays `"all"`. Add `"relay"` only for a debug toggle (`?forceRelay=1`) to test TURN.

---

## 6. DataChannel setup (both sides, no `ondatachannel` needed)
```js
const ICE_CONFIG = { iceServers: [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] },
  { urls: ["turn:eu-0.turn.peerjs.com:3478","turn:us-0.turn.peerjs.com:3478"], username:"peerjs", credential:"peerjsp" },
  // + Cloudflare TURN creds from /turn if our Worker is configured
]};
const fast = pc.createDataChannel("u", { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
const rel  = pc.createDataChannel("r", { negotiated: true, id: 1, ordered: true });
fast.binaryType = rel.binaryType = "arraybuffer";
```
- Both peers call this before the offer/answer, so the channels exist on both sides with no extra
  round-trip. The offer still includes the SCTP m-line because channels exist.
- **Keep every unreliable message ≤ 1 200 bytes.** SCTP fragments bigger messages, and losing any
  fragment loses the whole message. Our snapshots are about 220 B.
- Back-pressure: if `fast.bufferedAmount > 16 384`, skip this tick's snapshot (newer ones supersede it).
  Set `rel.bufferedAmountLowThreshold = 65536` for big reliable sends.
- Little-endian `DataView` everywhere. Reuse one `ArrayBuffer` per message type per tick (no GC).
- Headless test note: Chromium hides host IPs behind mDNS `.local` candidates. For local
  Playwright tests launch with `--disable-features=WebRtcHideLocalIpsWithMdns` or allow mDNS on
  localhost **[uncertain flag name, verify]**. Use the local Node broker for tests.

---

## 7. Game netcode design

### 7.1 Roles and authority
- 2 humans: **host** (creates the room, runs the authoritative sim) and **guest**. Each controls one
  team. AI runs the other 10 players per team, on the host only.
- Host sim: fixed 60 Hz (`dt = 1/60`), accumulator loop, tick counter `T` (u32). The guest also runs a
  60 Hz loop at a **guest tick** that is kept ahead of the host's (§7.3).
- The host applies its own input with **D_host = 0** ticks of delay by default. Optional "fair mode" adds
  D_host = round(RTT/2 / 16.7 ms) so both feel the same latency (default off; fun > fairness for friends).

### 7.2 Packet formats (binary, little-endian)
Quantisation: positions `q = round((v + 32) * 256)` as u16 (range −32..224 m, step 3.9 mm).
Heights `round(z*256)` u16. Velocities `round(v*64)` i16 (±512 m/s, step 1.6 cm/s). Angles
`round(a/(2π)*256) & 255` u8.

**SNAPSHOT `0x01` (host → guest, `fast`, every host tick)**, 215 B:
| off | type | field |
|---|---|---|
| 0 | u8 | msg = 0x01 |
| 1 | u32 | host tick T |
| 5 | u32 | ackInput: last guest input tick the host has applied |
| 9 | u16 | echo: low 16 bits of the newest guest `sendTimeMs` received (for RTT) |
| 11 | u8 | match phase (kickoff, play, goal, throw, corner, goalkick, freekick, penalty, halftime, end) |
| 12 | u16 | match clock in 1/10 s of displayed time |
| 14 | u8,u8 | score home, away |
| 16 | u8 | ball owner index 0..21, 0xFF = none |
| 17 | u8,u8 | controlled player index, host / guest |
| 19 | u8 | event seq (low 8 bits of the last reliable event id, for reconciling sounds) |
| 20 | 3×u16 | ball x,y,z |
| 26 | 3×i16 | ball vx,vy,vz |
| 32 | i8,i8 | ball spin/curl (side), aftertouch lift; |
| 34 | u8 | ball flags (in net, out, keeper-held, aftertouch active) |
| 35 | 22×8 B | players: x u16, y u16, facing u8, anim u8 (6-bit state + 2-bit variant), animPhase u8, flags u8 (hasBall, sprint, slide, fallen, dive, celebrate, stunned, …) |
| 211 | 2×i16 | guest-controlled player vx, vy (full velocity for reconciliation) |
| — | | stamina etc. go on the reliable channel at 2 Hz |
Total **215 B** payload. On the wire ≈ 215 + ~60 B (IP/UDP 28 + DTLS ~29 + SCTP DATA chunk 16+12) **[approx]**.

**INPUT `0x02` (guest → host, `fast`, every guest tick)**, 9 + 2N B, N = 8:
| off | type | field |
|---|---|---|
| 0 | u8 | 0x02 |
| 1 | u32 | newest input tick G |
| 5 | u16 | sendTimeMs low 16 bits (performance.now()) |
| 7 | u8 | ackSnapshot low 8 bits (newest snapshot tick received, mod 256) |
| 8 | u8 | N |
| 9 | N×2 B | inputs for ticks G-N+1..G: stick angle u8, (stick magnitude u4 << 4) \| buttons u4 (b0 fire, b1 fire2/sprint, b2 switch, b3 pause-request) |
Total 25 B (R1/research-critic fix: the two listed fields are 2 B per tick, so 9 + 2·8 = 25; an earlier draft said 3 B/33 B). The 8× redundancy means up to 7 consecutive lost packets lose no input.

**PING `0x03` / PONG `0x04` (`fast`, 4 Hz)**: `u8 type, f64 t0[, f64 tRemote]`. Used for RTT and clock
offset before the match and when idle.

**Reliable channel (`rel`)**: JSON text is fine (low rate). Messages: `hello {proto:1, build, name, team}`,
`setup {seed, teams, kits, duration, hostTick}`, `event {id, tick, kind:"goal"|"whistle"|"out"|"card"|"sound", data}`,
`stats {stamina[22]}` at 2 Hz, `full {snapshot…}` keyframe on (re)join, `pause`, `chat/emote`, `bye`.

Delta compression: **not needed for v1** (bandwidth below). If wanted later, send a
per-player 1-bit "changed vs acked baseline" mask (3 B) and XOR+zero-RLE against the snapshot
the guest acked (tracked via `ackSnapshot`). Idle formation players then drop to 0 B and running players
stay at 8 B. Expected saving 20–40 % **[estimate]**.

### 7.3 Time sync and the input pipeline
- `RTT` = EWMA (α = 0.1) of `now − sendTime` from the snapshot echo. Jitter `J` = EWMA of |RTT − RTTavg|.
- The guest runs its tick **ahead** of the host by `lead = ceil((RTT/2 + J*2) / 16.67) + 1` ticks, so
  input G arrives before the host simulates tick G. Adjust smoothly by running the guest tick at
  1.02× or 0.98× speed (time dilation). Never jump unless off by > 10 ticks.
- Host input buffer: a map of tick → input for the guest. At host tick T use input[T]. If missing, **repeat
  the last known input** (stick held), but with buttons masked to "held" semantics so that a missing
  "fire press" is not invented. Count misses. If misses > 2 % over 2 s, the host asks the guest to raise
  the lead by 1 (reliable `lead+`).
- An input that arrives late (tick < T) is dropped except that its button edges are applied on the next tick,
  so a kick press is never lost, only delayed.

### 7.4 Bandwidth
- Host → guest: (215 + 60) B × 60 Hz ≈ **16.5 KB/s (132 kbit/s)**.
- Guest → host: (25 + 60) × 60 ≈ **5.1 KB/s**.
- 30 Hz snapshot mode (if `bufferedAmount` grows or RTT > 150 ms): 8.3 KB/s. All fine on mobile.

### 7.5 Guest rendering: interpolation + prediction
**Interpolation buffer (everything except the guest's own player):**
- Keep the last 32 snapshots in a ring buffer. Render time `R = latestTick − D` ticks, `D = clamp(ceil(J/16.67) + 2, 2, 8)`
  (≈ 33–133 ms), adjusted slowly (±0.1 tick per frame).
- Positions: lerp between the two snapshots bracketing R. Facing: shortest-arc lerp. Anim phase: lerp mod 256.
  Discrete fields (anim state, flags) come from the older snapshot. Ball: Hermite with velocities
  (smooth arcs at 60 Hz even with packet loss).
- Starvation (no snapshot beyond R): extrapolate with velocity for up to 6 ticks (100 ms), then hold.

**Prediction for the guest's controlled player:**
- The guest runs the **same locomotion function** as the host (`stepPlayer(state, input, dt)`, pure, in
  `src/game/`): accel/turn/sprint/stamina and pitch bounds. Collisions are against the *interpolated*
  positions of the others (approximate).
- Reconciliation on each snapshot S with `ackInput = A`: take the authoritative state of the controlled
  player from S (pos + the 2×i16 velocity at off 211), re-simulate inputs A+1..G from the guest's input
  ring buffer, and compare with the predicted position:
  - error < 0.05 m: ignore;
  - 0.05–2 m: correct, and keep a visual offset that decays `offset *= exp(−dt/0.10)` (100 ms);
  - > 2 m (tackled, teleport, set piece): snap.
- When the host switches the guest's controlled player (`ctrl guest` changes), drop prediction for the
  old one (it becomes interpolated) and start predicting the new one from its snapshot state.
- **Ball while dribbling**: if `ballOwner == guest ctrl`, the guest also predicts the ball glued to the
  predicted player (the same glue spring as the host). Without this the ball rubber-bands off the feet at
  ~100 ms RTT, which is the most visible artefact in a soccer game.
- **Kicks**: the guest plays the kick animation and sound immediately (cosmetic). The ball itself stays
  host-authoritative and launches when the snapshot arrives (latency = RTT/2 + lead + D, about 80–150 ms at
  RTT 60 ms). Phase-2 option: predict the ball launch locally with the same kick function, then blend to the
  host's ball over 150 ms. Aftertouch inputs flow normally and the host applies them.
- Tackles/possession changes are decided only by the host. The guest never predicts gaining the ball.

### 7.6 Input delay vs rollback (decision rationale)
| | Delay-only lockstep | **Host-auth + prediction (chosen)** | Rollback (GGPO) |
|---|---|---|---|
| Feel for guest | every action delayed RTT/2+buffer (bad > 60 ms) | own movement instant; ball/opponents ~RTT late | everything instant, occasional visual pops |
| Determinism needed | yes, bit-exact | **no** | yes, bit-exact |
| Desync risk | high (JS `Math.sin/cos/exp/atan2` may differ across engines; AI/float order) | none: host is truth | high, plus re-sim cost |
| CPU | 1× | 1× + small re-sim of 1 player | up to 8× re-sim of 22 players + AI per frame |
| Reconnect/spectate | needs full state anyway | trivial (send keyframe) | needs state serialisation |
| Bandwidth | tiny | 16 KB/s | tiny |

Host-authoritative is the robust choice for a from-scratch engine. Rollback becomes viable only if the
sim uses deterministic math (own sin/cos tables, no `Math.random`, seeded PRNG, fixed update order,
optionally fixed-point). Keep that door open: write the sim as pure `step(state, inputs) → state`
with a seeded PRNG (`mulberry32`) and no `Math.sin`/`cos` in gameplay code. A future rollback upgrade
can then reuse it.

### 7.7 Disconnect / reconnect
- Liveness: any packet on `fast` counts. If silent > 500 ms, show a "connection" icon. If silent > 2 s,
  the host **pauses** the match (phase freeze; the clock stops) and both show "Waiting for <name>…".
- `pc.iceConnectionState === "disconnected"`: wait 3 s (it often self-recovers). If `"failed"`, or still
  disconnected after 5 s, the **host** does an ICE restart: `pc.restartIce()`, createOffer({iceRestart:true}),
  then exchange it via the broker (still connected, heartbeat 5 s). Give up after 30 s.
- Full rejoin (tab reload): the guest reconnects to the broker with a new id and OFFERs to `hostId(code)` with
  `metadata.rejoin = sessionToken` (the token was given in `setup`, kept in `sessionStorage`). The host accepts a
  rejoin only for the same sessionToken, sends `full` (keyframe snapshot + match state + RNG seed index), and
  resumes after a 3-2-1 countdown.
- If the host disappears, the match is over for v1 (no host migration). Show the result so far. If a guest is
  gone > 60 s, the host may continue vs AI or end.
- Broker socket drop mid-match: reconnect with the **same id + token** (reclaims the id, verified). Exponential
  backoff 1, 2, 4, 8 s.

### 7.8 Room code
- Alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (32 symbols; removes I, O, 0, 1). Length 5 gives
  32⁵ = 33.5 M codes, each 5 bits, generated with `crypto.getRandomValues`. Display as `K7M-QX`.
  Input normalisation: uppercase, strip spaces/dashes. Map `0→O`? No: O is excluded, so reject
  `0 O 1 I` with "invalid character" as you type. Auto-advance after 5 valid chars.
- Collision: `ID-TAKEN` → regenerate (probability is negligible). Abandoned codes free up when the host
  socket closes.
- Share: a "Copy link" button `location.origin + location.pathname + "#join=K7MQX"` (also
  `navigator.share` on mobile). Opening the link prefills the code and joins after a name prompt.
- Guess resistance: an attacker would need to scan the 33.5 M space through a rate-limited broker. Fine for
  friendly matches. The host also sees the joiner's name and can kick.

### 7.9 Module layout (proposal for `src/net/`)
- `broker.js`: raw PeerJS-protocol client (connect, heartbeat, send, EXPIRE/ID-TAKEN handling, URL list fallback).
- `rtc.js`: RTCPeerConnection, negotiated channels, candidate queue, ICE restart, stats (`getStats` → RTT, relay?).
- `room.js`: create/join flow, code generation/normalisation, hello/setup handshake, rejoin token.
- `codec.js`: snapshot/input/ping encode/decode with DataView (+ unit tests round-trip in `tools/qa`).
- `sync.js`: host input buffer, guest lead/time dilation, interpolation buffer, reconciliation.
- `loopback.js`: in-page fake transport with configurable latency/jitter/loss (e.g. 80 ms ± 15, 3 % loss) for
  deterministic local tests and the dev "net sim" toggle. **Build this first.** It lets us tune netcode without two
  machines.
- `server/broker.mjs`: zero-dep Node PeerJS-subset broker (+ RELAY). `server/cf-worker/`: the Durable Object
  variant + `/turn` credential minting.

### 7.10 Test plan
1. Codec round-trip and size asserts (215 B / 25 B).
2. Loopback with 0/80/150/250 ms RTT, 0/5 % loss: check guest prediction error histograms, no lost kick presses,
   ball-dribble smoothness.
3. Two Playwright Chromium pages + local broker: real WebRTC on localhost, create → join → 60 s match → kill
   guest tab → rejoin.
4. One manual test via `0.peerjs.com` between two real networks (cannot be done from the sandbox: UDP).

---

## 8. Sources
- peerjs client 1.5.5 source (npm tarball): https://registry.npmjs.org/peerjs/-/peerjs-1.5.5.tgz
- peer (PeerServer) 1.0.2 source: https://registry.npmjs.org/peer/-/peer-1.0.2.tgz ; legacy https://registry.npmjs.org/peerjs-server/-/peerjs-server-0.2.9.tgz
- Live probes of `https://0.peerjs.com/peerjs/id` and `wss://0.peerjs.com/peerjs` (2026-12-06, scripts in session scratchpad, not committed)
- PeerJS server docs/FAQ: https://peerjs.com/peerserver.html , https://peerjs.com/client/faq
- PeerJS alternatives 2026 (secondhand): https://dev.to/alakkadshaw/peerjs-alternatives-in-2026-free-turn-auto-reconnect-and-which-webrtc-library-to-actually-pick-14ad
- Firebase RTDB limits: https://firebase.google.com/docs/database/usage/limits ; FAQ https://firebase.google.com/docs/database/faq-and-troubleshooting ; REST https://firebase.google.com/docs/reference/rest/database ; streaming https://firebase.blog/posts/2014/03/announcing-streaming-for-firebase-rest
- Cloudflare DO pricing/free tier: https://developers.cloudflare.com/durable-objects/platform/pricing , https://developers.cloudflare.com/changelog/2025-04-07-durable-objects-free-tier , limits https://developers.cloudflare.com/durable-objects/platform/limits
- Cloudflare TURN: https://developers.cloudflare.com/realtime/turn/ , FAQ https://developers.cloudflare.com/realtime/turn/faq/ , pricing https://developers.cloudflare.com/realtime/pricing/
- Metered Open Relay: https://metered.ca/tools/openrelay/
- Supabase Realtime limits/pricing: https://supabase.com/docs/guides/realtime/limits , https://supabase.com/docs/guides/realtime/pricing
- Render free: https://render.com/docs/free , https://render.com/docs/websocket
- Deno Deploy pricing: https://deno.com/deploy/pricing , https://docs.deno.com/deploy/pricing_and_limits/
- RFC 6455 (WebSocket framing/handshake) — from spec knowledge; https://en.wikipedia.org/wiki/WebSocket
- Background (not fetched, standard references): Glenn Fiedler "Networked Physics"/"Snapshot Compression"; Valve "Source Multiplayer Networking" (interpolation 100 ms, lag compensation); GGPO rollback.
