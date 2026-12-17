# src/net — online play (rooms, signalling, WebRTC, sync)

Owner: B3/S8b-rooms (rooms, broker, rtc) on top of B2/S8a (codec, loopback, sync).
Build contract: `docs/research/SYNTHESIS.md` §5 and `docs/research/netcode.md`.
No libraries: the browser side uses native `WebSocket` + `RTCPeerConnection`.

| File | What |
|---|---|
| `codec.js` | binary packets: SNAPSHOT 215 B (231 B in knockout matches: + half / shootout tail), INPUT 25 B, PING/PONG, FULL keyframe (S8a) |
| `loopback.js` | deterministic in-page fake network (tests, `?net=loopback`) (S8a) |
| `sync.js` | host-authoritative sim + guest prediction/interpolation (S8a) |
| `broker.js` | signalling client: PeerJS protocol over a raw WebSocket (cloud `0.peerjs.com` or our `server/broker.mjs`) |
| `rtc.js` | one `RTCPeerConnection` with two negotiated DataChannels `u` (unordered, maxRetransmits 0) and `r` (reliable) |
| `platform.js` | the only wall-clock / crypto-entropy access in src/net (lint-exempt boundary) |
| `room.js` | **the API the menus/scenes use**: room codes, host/join, handshake, match start, session driving, ping, pause, rejoin |

## Room API (what the UI codes against)

```js
import { createRoom, joinRoom, parseJoinHash, formatCode, isValidCode } from './net/room.js';

// HOST
const room = await createRoom({ T, teams, name: 'P1' });   // resolves once the code is registered on a broker
showCode(formatCode(room.code));          // 'K7M-QX' (room.code is 'K7MQX'); share room.link ('#join=K7MQX')
room.on('peer', (p) => …);                // a guest connected / was lost / came back (see events)
room.on('ready', (info) => room.start({ home: 'BRA', away: 'SCO', halfLength_s: 90 }));
room.on('start', ({ session }) => scene.play(session));

// GUEST (code typed by the user, or from location.hash '#join=K7MQX')
const code = parseJoinHash(location.hash) ?? typed;        // upper-cases, strips '-'/spaces; invalid → null
const room = await joinRoom(code, { T, teams, name: 'P2' }); // resolves when the DataChannels are open and
                                                             // the host accepted the hello (rejects: see errors)
room.on('start', ({ session }) => scene.play(session));     // after the host calls start()
```

`createRoom(opts)` → `Promise<Room>` and `joinRoom(code, opts)` → `Promise<Room>`.

`opts` (all optional except `T`/`teams`, which are needed by `start`):

| key | default | meaning |
|---|---|---|
| `T` | — | tuning object (with formations attached, as the match scene builds it) |
| `teams` | — | `data/teams.json` object (`matchSetup` input) |
| `name` | `'Player'` | display name sent in the handshake (max 16 chars; never personal data) |
| `brokers` | `DEFAULT_BROKERS` | ordered list of broker base URLs (`wss://0.peerjs.com/peerjs?key=peerjs`, …); the first that opens is used. `?broker=<url>` on the page is honoured by `brokersFromQuery()` |
| `iceServers` | `DEFAULT_ICE` | STUN (Google, Cloudflare) + PeerJS public TURN |
| `rejoinToken` | from `localStorage` | guest only: resume a match this browser was in (set automatically) |
| `now` | `platform.monoNow` | ms clock (tests may inject) |
| `timing` | `TIMING` | override timeouts (`lost`, `rejoinWindow`, `answer`, `open`, `countdown`, …) |

### Room object

| member | meaning |
|---|---|
| `code` | 5 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` |
| `link` | `'#join=CODE'` (append to the page URL) |
| `role` | `'host'` \| `'guest'` |
| `status` | `'waiting'` (host, no guest) \| `'connecting'` \| `'lobby'` (connected, no match) \| `'playing'` \| `'paused'` (peer silent/lost, waiting for rejoin) \| `'countdown'` (rejoined, 3-2-1) \| `'closed'` |
| `peer` | `{ name, rtt }` of the other side, or `null` |
| `rtt` | smoothed round-trip ms (PING/PONG at 4 Hz, plus the sync echo during a match) |
| `config` | the match config after `start` (both sides) |
| `session` | `null` until the match starts, then the session object below |
| `on(evt, fn)` / `off(evt, fn)` | events below; `on` returns an unsubscribe function |
| `start(matchConfig)` | **host only**: sends the config to the guest and starts the match on both sides. `matchConfig` = `matchSetup` options: `{ home, away, seed?, halfLength_s?, formations?, difficulty? }`. Humans are fixed: host = slot 0 / team 0 (home), guest = slot 1 / team 1 (away) |
| `pause(on)` | host only: hold / resume the match (menu pause); the guest sees `status 'paused'` |
| `sendCup(json)` | **CUP co-op host only** (`createRoom({ coop: true, cup: true })`): push the whole cup (`serializeCup` JSON, ≤ 256 KB) to the guest; kept and re-sent when a guest (re)joins. A cup room may `start` the next match once the previous one reached `'end'`; its config may carry `knockout`, `cup {id, round, knockout, userSide}` and `coopTeam` (1 = both humans on team 1) |
| `solo` / `setSolo(on)` / `playerPick(p)` | **U18 J3 online PLAYER MODE** (PROTO 8). `solo`: the room plays PLAYER MODE (host: `setSolo(on)` before the match, not in a CUP room; the guest learns it from the welcome / `{t:'mode'}` → `mode` event). `playerPick({ player: formation slot 0..10, gkAssist, locked })` sends our pick (`{t:'ppick'}`, both ways → `playerpick` event); in a co-op room the host refuses a slot he has locked (`{t:'ppickNo'}` → the guest's `playerpickNo`). `start` then puts `config.solo = [{ player, gkAssist }, { … }]` (host, guest) and both sides build `setup.humans[s] = { team, solo: true, player, gkAssist }` (`roomHumans(config)`; co-op needs two different players); `start` throws `bad-solo` without both picks. Host: `playerPicks` = [host, guest] |
| `cupRoom` / `lastCup` | CUP co-op room (both sides, from the welcome); guest: the last cup JSON received |
| `close()` | clean close: sends `bye`, closes the DataChannels, the peer connection and the broker socket. The guest then gets `closed` `'host-left'`; the host gets `closed` `'peer-left'` during a match, or `peer {state:'left'}` in the lobby |

### Events

| event | payload | when |
|---|---|---|
| `status` | `{ status, detail? }` | every status change (`detail`: e.g. `{ countdown: 3 }`, `{ rejoinUntilMs }`) |
| `peer` | `{ state: 'joined' \| 'lost' \| 'back' \| 'left', name?, reason?, rejoin? }` | guest connected (host), connection lost (3 s silence, closed channel or ICE failure), rejoined, left the lobby (host) |
| `ready` | `{ peer: { name }, rejoin: false }` | the handshake (protocol version) passed; host may call `start` |
| `start` | `{ session, config, rejoin }` | the match session exists (both sides). **On the guest it fires again after a rejoin with a NEW session object** (`rejoin: true`): re-bind the scene to it. joinRoom resolves before `setup` arrives, so subscribe right after the await (or check `room.session`) |
| `closed` | `{ reason }` | `'closed'` (local close), `'peer-left'` (bye), `'host-left'`, `'peer-timeout'` (no rejoin in 30 s), `'rejected'` |
| `mode` | `{ solo }` | guest: the host switched PLAYER MODE (U18 J3) |
| `playerpick` / `playerpickNo` | `{ player, gkAssist, locked }` / `{ reason, player }` | the other side's PLAYER MODE pick; the host refused our co-op pick (taken) (U18 J3) |
| `cup` | cup JSON string | guest of a CUP co-op room: the host pushed its cup (also kept in `room.lastCup`) |
| `error` | `{ code, message }` | non-fatal problems (broker reconnecting, ICE retry); fatal ones reject the promise or close |

Errors (`err.code` on the rejected promise of `createRoom`/`joinRoom`):
`'bad-code'`, `'room-not-found'` (EXPIRE from the broker), `'broker-unreachable'`, `'host-timeout'` (no
ANSWER in 10 s), `'ice-failed'` (no DataChannel in 15 s, typically symmetric NAT without TURN),
`'version'` (protocol mismatch), `'room-full'`, `'rejected'`.

### Session (`room.session`, both sides)

The scene owns the frame loop and calls `update` once per animation frame:

```js
const n = session.update(nowMs, localInput);   // InputFrame for the local human; returns ticks stepped
render(session.view);                           // MatchState to draw (host: authoritative state, guest: predicted/interpolated view)
for (const e of session.drainEvents()) sfx(e);  // sim events since the last call ({ kind, tick, … })
```

| member | meaning |
|---|---|
| `role` | `'host'` \| `'guest'` |
| `slot` / `team` | local human slot (host 0, guest 1) and team index |
| `setup` | the `matchSetup` result both sides built the match from |
| `view` | `MatchState` to render (same object for the whole session) |
| `state` | host: authoritative `MatchState`; guest: `null` |
| `host` / `guest` | the underlying `sync.js` object (stats, rtt, lead…) — read-only for the UI |
| `link` | `'ok'` \| `'warn'` (> 0.5 s silent) \| `'paused'` |
| `paused` | true while held (drop, menu pause, countdown) |
| `countdown` | 3, 2, 1 while resuming after a rejoin, else 0 |
| `update(nowMs, input)` | host: fixed 60 Hz steps of `host.tick` (max 8 per call); guest: `guest.frame` |
| `drainEvents(out = [])` | presentation events |
| `hashes` | `{ checks, mismatches }`: host state hash vs the guest's decoded keyframe (determinism guard; a mismatch also emits `error {code:'desync'}`) |

## Lower layers (for tests / other backends)

- `broker.js`: `connectBroker({ urls, id, token, WebSocketImpl? })` → `Promise<Broker>`;
  `Broker { id, url, send(msg), on('message'|'close'|'reconnect', fn), close() }`. Heartbeat 5 s, never sends
  LEAVE, frames < 16 KB, auto-reconnect with the same id+token (1, 2, 4, 8 s).
- `rtc.js`: `createPeer({ iceServers, onSignal })` → `Peer { offer(), answer(sdp), accept(sdp), addCandidate(c),
  send(ch, data), on('open'|'message'|'state'|'close'), stats(), close() }`.
- `server/broker.mjs`: the same protocol, self-hosted (see `docs/deploy.md`).

## Protocol on the reliable channel (JSON)

`hello{t,proto,build,name,rejoin?}` → `welcome{t,proto,name,token}` | `reject{t,reason}`;
`setup{t,config,token}`; `cup{t,cup}` (CUP co-op, host → guest); `hash{t,tick,h}`; `hold{t,on,countdown?}`; `bye{t}`; plus the sync.js messages
(`ev`, `lead+`, `lead-`, `resync`, `rate`) and FULL keyframes (binary). PING/PONG (codec) run on `u` at 4 Hz.
