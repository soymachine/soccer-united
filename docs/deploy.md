# Deploying Soccer United

The game is a static site: `index.html`, `src/`, `data/` (plus `ref/`/docs, which are
not needed to play). There is no build step. Online play needs only a **signalling broker**
to exchange the WebRTC offer/answer. After that the two browsers talk directly
(peer-to-peer DataChannels). By default the game uses the free PeerJS cloud broker, so a
static host is all you need.

## 1. Static hosting on GitHub Pages

1. Push the repository to GitHub.
2. Go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, then pick
   `main` and `/ (root)`.
3. Open `https://<user>.github.io/<repo>/`. It is served over HTTPS, which WebRTC and `wss://`
   need. A plain `http://` page on another host still works on `localhost` only.

Any static host works the same way: Netlify, Cloudflare Pages, `python3 -m http.server`, or
`node tools/qa/serve.mjs`. Serve `.js` as `text/javascript`, because ES modules need it.
Do not publish `.env`: it is git-ignored, and `tools/qa/serve.mjs` refuses dot-paths.

### Sharing a room

The host's menu shows a 5-character code (displayed `K7M-QX`) and a link
`https://…/#join=K7MQX`. The guest types the code or opens the link. Codes use
`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, so 0/O and 1/I are never ambiguous.

## 2. Signalling: the free PeerJS cloud broker (default)

`src/net/broker.js` speaks the PeerJS server protocol over a raw `WebSocket` to
`wss://0.peerjs.com:443/peerjs?key=peerjs`. No peerjs library is used. The host
registers the id `sutd1-<CODE>-h`. A guest uses a random `sutd1-g-<rand10>` id and sends its
OFFER to the host id. If nobody hosts that code, the broker answers `EXPIRE` and the game shows
"Room not found".

- **What the broker sees:** random ids, the protocol version, the rejoin token (a random
  per-match secret), and SDP with ICE candidates. The `srflx` candidates contain each
  player's **public IP address**; WebRTC cannot set up a direct connection without telling
  the other side (and therefore the signalling server) that address, so anyone running the
  broker can see which IPs joined which room id. Self-host the broker (§3) if that matters.
  Player names and match data never go through it: since B3-fix-net the OFFER metadata is
  only `{ v, rejoin? }`, and the name travels in the DataChannel `hello`/`welcome`, which
  is encrypted with DTLS.
- **Reliability:** the cloud broker is free and best-effort, with no SLA (netcode.md §1.4).
  Once a match is running it only matters for reconnects, because the game traffic is
  peer-to-peer.
- Measured from this repo's live test (`tests/net-live-peerjs.test.mjs`):
  - broker connect + `OPEN`: about 0.55 s;
  - OFFER→`EXPIRE` for a missing room: about 0.7 s, including the connect;
  - full join with the DataChannels open: about 0.6 s.

## 3. Self-hosting the broker (`server/broker.mjs`)

A zero-dependency Node (≥ 18) server that speaks the same protocol subset. Use it when the
cloud broker is down, rate-limited, or blocked on a network.

```sh
node server/broker.mjs --port 9000 --host 0.0.0.0     # or PORT=9000 node server/broker.mjs
# health check
curl http://localhost:9000/        # {"name":"Soccer United broker",...}
```

Put it behind TLS so pages served over HTTPS can reach it as `wss://`. Use a reverse proxy
(Caddy, nginx) or a platform that terminates TLS (Render, Fly.io, Railway, a VPS with Caddy).
Example Caddyfile:

```
broker.example.com {
  reverse_proxy 127.0.0.1:9000
}
```

There are two ways to point the game at it:
- **Per page (no code change):** add `?broker=wss://broker.example.com/peerjs` to the game URL.
  This puts that broker ahead of the defaults. A comma-separated list is allowed
  (`brokersFromQuery` in `src/net/broker.js`).
- **For everyone:** add the URL to `DEFAULT_BROKERS` in `src/net/broker.js`. Brokers are
  tried in order, and the first one that answers `OPEN` is used. Host and guest must reach the
  **same** broker, so keep the list identical for both and put your own broker first if you
  rely on it.

Server behaviour (matches the measured cloud broker):
- OFFER/ANSWER/CANDIDATE are relayed with `src` set by the server.
- A message to an offline id gets `EXPIRE` at once.
- Re-connecting with the same id + token reclaims the id. Another token gets `ID-TAKEN`.
- These close the socket: unknown types, client `LEAVE`, non-JSON input, and a message to
  yourself.
- Limits: frames and assembled messages up to 64 KB and 64 fragments (1009 above that);
  50 **frames**/s per socket, counting continuation, PING and PONG frames too (1008 above
  that); a socket whose unsent output passes 1 MB (a client that does not read) is destroyed;
  at most 32 WebSocket connections per remote address (HTTP 429 above that). A client that
  disconnects without a CLOSE frame frees its id at once. Sockets idle for 60 s are dropped
  (clients heartbeat every 5 s). Every id expires after 6 h, so abandoned rooms free their
  codes.
- Behind a reverse proxy every socket comes from the proxy's address, so the per-address
  cap would apply to all players together: start it with `trustProxy: true` (embedded) and
  make sure the proxy sets `X-Forwarded-For` (Caddy and nginx `proxy_add_x_forwarded_for`
  do). Do not enable it when clients can reach the port directly, or they can fake the header.
- It logs counts only, never payloads.

Options are available when you embed it in Node with
`startBroker({ port, host, idleMs, maxAgeMs, maxClients, maxMsgPerS, maxFrame, maxFragments,
maxBuffered, maxPerIp, trustProxy })`. The CLI accepts `--trust-proxy`.

## 4. NAT traversal: STUN, TURN and the symmetric-NAT caveat

`src/net/rtc.js` uses these ICE servers by default:
- `stun:stun.l.google.com:19302` and `stun:stun.cloudflare.com:3478` (free STUN);
- the PeerJS public TURN `turn:{eu-0,us-0}.turn.peerjs.com:3478` (user `peerjs`, password
  `peerjsp`). It is best-effort and may be slow or unavailable.

STUN is enough for most home connections. **If both players are behind symmetric NAT**
(some mobile carriers, corporate and university networks, CGNAT), a direct path cannot be
found. Without a working TURN relay the join then fails after 15 s with
`ice-failed` ("Could not connect"). Options:
- run your own TURN server (coturn) and add it to the room options,
  `createRoom({ iceServers: [...] })` / `joinRoom(code, { iceServers: [...] })`, or edit
  `DEFAULT_ICE`;
- use a hosted TURN service with short-lived credentials. Never ship long-lived TURN
  secrets in browser code.

A TURN relay adds latency (often +20–80 ms RTT), but the netcode handles RTT up to about
300 ms (SYNTHESIS §5). A relay-over-broker fallback (game packets over the WebSocket) is in
the research plan but not implemented.

## 5. Disconnects and rejoin (what players see)

- **The guest drops** (tab closed, network loss): after about 2 s of silence the host's match
  holds (status `paused`), and after 3 s the guest is marked lost. The guest has **30 s** to
  come back. Reopening the link (or reloading) in the same browser rejoins with the session
  token kept in `localStorage`. The guest receives the match state (FULL keyframe) and a
  3-2-1 countdown. After 30 s the host's room closes with `peer-timeout`.
- **The host drops:** the guest retries for up to 30 s. If the broker answers `EXPIRE`, the
  host is gone and the match ends (`host-left`). There is no host migration in v1.
- **The broker socket drops mid-match:** it reconnects with the same id and token, using a
  1/2/4/8 s backoff. The running match is not affected.
- **QA note:** while the broker is unreachable, Chrome logs every reconnect attempt as a
  console error (`WebSocket connection to '…/peerjs?…' failed`, about 4 in 6 s). Page code
  cannot suppress it. Page tests that require zero console errors during a broker outage
  should ignore messages that match `WebSocket connection to .*peerjs.* failed`.
- **One guest slot per code:** anyone who knows a code can take the lobby's single guest
  slot. A guest in the middle of its handshake is protected for 5 s (other OFFERs get
  `room-full`), so OFFER spam cannot keep replacing a real guest. If someone squats a lobby,
  the host makes a new room (new code).

## 6. Checks before publishing

```sh
node --test tests/rooms.test.mjs                 # codes, broker server + client (Node)
node --test tests/browser-rooms.test.mjs         # 2 Chromium pages + local broker: 60 s match, kill/rejoin
node --test tests/net-live-peerjs.test.mjs       # live handshake with 0.peerjs.com (SU_SKIP_LIVE=1 to skip)
```
