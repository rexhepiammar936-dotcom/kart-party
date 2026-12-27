# Architecture

```
Phones (browser controller) ──WSS──┐
                                   ├── Cloudflare Worker ──► Room Durable Object (one per room code)
TV computer (game page)     ──WSS──┘                    └──► Stats Durable Object (one, global)
```

## Pieces

| Piece | File(s) | Job |
|---|---|---|
| Static site | `index.html`, `controller.html`, `admin/index.html`, `src/**` built by Vite into `dist/` | Served by Workers static assets. Static requests do **not** run the Worker and are free. |
| Worker | `worker/index.js` | Routing only: `/ws/{CODE}` → room, `/{CODE}` → controller page, `/admin*`, `/api/config`, `/api/health`, friendly 404. |
| Room DO | `worker/room.js` | Relay + registry for one room. Knows the TV socket and up to 4 phone slots (UUID, name, colour, connected). Forwards phone input to the TV and fans one TV broadcast out to every phone. Never simulates anything. |
| Stats DO | `worker/stats.js` | SQLite tables: one row per UTC day, per-room summaries, live rooms, problems, network settings, failed logins. Keeps 30 days. |
| Admin | `worker/admin.js`, `src/admin/*` | Password login (Worker secret), signed HttpOnly cookie. Live view of a room over a listening WebSocket (`/admin/api/live`), commands as `POST /admin/api/room {code, action, ...}` (checked in `Room.command`, race control listed in `src/shared/admin-commands.js`), results, new-room settings, usage. |
| TV network client | `src/tv/room-client.js` | Creates/resumes the room, tracks players, smooths steering, sends the broadcast. Reused by the game in Phase 2. |
| Phone send policy | `src/shared/input-sender.js` | Rate limiting, thresholds, heartbeat, sequence numbers, RTT. Shared with the simulator so measurements match real phones. |

## Why the TV is the authority

All physics, CPU drivers, items and race rules run in one place: the TV page. Benefits:

* **One source of truth.** Four karts sharing one screen must agree exactly; with a single simulation there is nothing to reconcile.
* **Cheap relay.** The Durable Object only forwards small messages, so it uses very little CPU and fits the free plan. A server-side simulation would run 60 times a second, cost CPU time and need every frame sent to the TV.
* **Latency is input-only.** The TV renders its own simulation with zero delay. Only phone *input* crosses the network (one hop to Cloudflare's nearest location, one hop back to the TV).
* **Phones stay thin.** They never get game state, only what they show (position, lap, item) a few times a second.

The cost: if the TV computer disconnects, the race pauses for everyone. That's acceptable because everyone is in the same room as the TV.

## Room lifecycle

1. The TV page picks a random 4-letter code (alphabet `ABCDEFGHJKMNPQRSTUVWXYZ`, no I/L/O and no digits, minus a reserved list) and a secret token, saved in `sessionStorage`.
2. It opens `wss://…/ws/{CODE}?role=tv&token=…`. If the room is empty, the Room DO creates it (copying the current network settings from Stats). If the room exists with another token and its TV is live (or gone less than 10 minutes), the reply is `code_taken` and the TV picks a new code.
3. Phones open `wss://…/ws/{CODE}?role=phone&uuid=…&name=…&color=…`. The UUID lives in the phone's `localStorage`.
   * **In the lobby**, a player who leaves gives up their slot straight away, so someone else can join in their place.
   * **During a race** (and on the results screen) the slot is kept: the CPU drives the kart, and the same phone (same UUID) takes it back on reconnect or refresh. Nobody else can take it.
   * When the room goes back to the lobby, slots of players who are still gone are freed.
4. If the TV disconnects, phones are told; the room is kept for 10 minutes (a Durable Object alarm), then closed. A TV refresh within that time resumes the same room with its players.
5. The TV (or the admin page) can close the room; phones get `closed`.

Because the Room DO uses the **Hibernation API**, it is evicted from memory when nothing happens, and idle rooms cost nothing. Everything that must survive (players, slots, state, settings) is in Durable Object storage; per-socket data is in the socket attachment.

## Message protocol

All messages are JSON arrays (short and easy to read). Phone → room input carries a per-phone sequence number; the TV ignores anything not newer than the last one it saw for that slot, and resets tracking when a phone (re)joins.

### Phone → Room (incoming, counted for the budget)

| Message | Meaning |
|---|---|
| `["i", seq, steer, buttons, rtt?]` | Input. `steer` is an integer −32…32 (64 levels). `buttons` bitmask: 1 accelerate, 2 brake, 4 drift, 8 item (16 was pause; phones can no longer pause, the TV ignores it). `rtt` (ms) is attached to every ~10th message. The room clamps the steering, drops unknown bits, and drops the item bit unless a race is running. |
| `["p", name, colour]` | Change name/colour. |
| `ping` (plain text) | Heartbeat when nothing was sent for 2 s. Answered with `pong` by the runtime's auto-response, without waking the room. |

### Room → TV (outgoing, free)

| Message | Meaning |
|---|---|
| `["hello", {code, settings, state, resumed, players}]` | Room created or resumed. |
| `["join", slot, name, colour, reconnect]` / `["leave", slot, reason, removed]` / `["prof", slot, name, colour]` | Lobby changes. `reason` can be `closed`, `error`, `stale`, `replaced` or `left`. `removed` = true when the slot was freed (lobby), false when it is kept for a reconnect (race). |
| `["i", slot, seq, steer, buttons]` | Forwarded input. |
| `["cnt", total, time]` | The room's exact incoming-message counter (every ~2 s) for the debug overlay. |
| `["err", code]` | `code_taken`, `bad_token`. |

### TV → Room (incoming, counted)

| Message | Meaning |
|---|---|
| `["b", {st, p: [[slot, ackSeq, heldMs, pos, lap, item, laps, effect, effectTenthsLeft, effectTenthsTotal, drift, coins, stuckSeconds], …], end?, pz?}]` | **The broadcast**: one message for all phones, 3/s while racing. `end` = tenths of a second until the race closes, `pz` = 1 while the host has paused, 1/s in the lobby (only while phones are connected). The room forwards the exact string to every phone without parsing it. `item` is an item id, `"?"` while rolling, or `""`; `drift` = direction × (mini-turbo level + 1). |
| `["e", slot or -1, data]` | One-off event for one phone or all: countdown, finish, haptic, and items (`it`, `used`, `hit`, `blk`; see [ITEMS.md](ITEMS.md)). |
| `["s", "lobby" or "racing" or "results"]` | State change (used for stats and the admin page). |
| `["res", {track, laps, difficulty, items, results: [{slot, position, finished, time, bestLap}]}]` | Results of the race that just ended. The room accepts one per race, checks it (`src/shared/results.js`: names and colours come from the room's own player list, times must be possible for the track and for how long the room saw the race running), stores it in the Stats object, and answers the TV with `["saved", {id, records}]` or `["saved", {error}]`. |
| `["close"]` | Close the room. |

### Room → Phone (outgoing, free)

`["welcome", {slot, name, colour, reconnect, settings, state, tv}]`, `["b", …]`, `["e", data]`, `["tv", connected]`, `["err", "room_not_found" | "room_full" | "closed"]`, and `pong`.

## Input smoothing and latency measurement

* The TV interpolates each kart's steering linearly from its current value to the newest value over 100 ms (`NET_CONST.steerSmoothMs`), so 10 updates per second turn into smooth motion.
* Round-trip latency costs no extra messages: each broadcast tells every phone the last sequence number the TV got from it (`ackSeq`) and how long the TV held it before broadcasting (`heldMs`). The phone computes `now − sendTime(ackSeq) − heldMs`. That is phone → relay → TV → relay → phone. Phone-to-TV is roughly half of it.

## Dead connections

* Phones: if nothing arrives (broadcast or `pong`) for 6 s, the phone reconnects with backoff (0.5 s, 1 s, 2 s … max 8 s, with jitter).
* Room: while the TV is talking (always during a race), the room checks every second when each phone last sent anything (including auto-answered pings). A phone silent for 7 s is closed and the TV is told (`leave … stale`), so a CPU can take over.

## Daily limit

If a WebSocket can't be opened, the client calls `/api/health`, which pings the Stats DO. If that fails with a Cloudflare limit error, the client shows "Daily free limit reached, try again after 01:00 local time" (the local time of 00:00 UTC) instead of retrying silently.

## Saved results

* **Storage:** finished races are stored in the Stats Durable Object's SQLite database, in the `races` and `race_entries` tables. It keeps the newest 5,000 races, and the leaderboards are built from those.
* **Leaderboards:** human drivers only, one row per name (names are case-insensitive), so a name keeps its best time.
* **Public page:** `/results` is a static page. It reads `/api/results?track=&laps=`, which the Worker caches at the edge for 30 s. A busy page therefore costs at most about 2 Durable Object requests a minute per track/lap combination.
* **Admin page:** lists the newest 100 saved races. Any of them can be deleted, which removes its times from the leaderboards.
* **Trust:** the TV computer runs the race, so the room can't prove a time is real. It does stop made-up names, impossible times, repeated saves and saves without a race.

## Grand Prix and ghosts

* **Cups:** each Grand Prix race is its own `Game`, and the cup state (which race, points) passes from one to the next. The last race's `res` message also carries `{cup: {id, points}}`. The room accepts it only if the races it saved since the lobby end with exactly that cup's tracks, and the points add up to 25 per race (`checkCup` in `src/shared/results.js`).
* **Ghosts:** the race records each human's laps (x, z and heading every 0.1 s, as integers, in `RaceLogic`). The fastest lap of the race goes with `res` as `ghost`. The room replays it against the real track (`src/shared/ghost.js`): every point must be on the track, it can't move faster than a car can, it must cover one lap of distance, and its length must match the lap time. Stats keeps one ghost per track, the fastest, and serves it at `/api/ghost?track=` (cached for 60 s).

## Graphics (TV)

* `static-batch.js` bakes everything that never moves into a few meshes per 90 m map cell, so cells outside a view are skipped. `track-mesh.js` fills it; `scenery.js` has the plants, crowds, flags, arches and textures per track theme.
* `sky.js` draws the sky, clouds, stars and each track's horizon, and the reflections used by paint and glass.
* The sun's shadows are drawn once when a race loads (nothing in them moves). Cars have a soft shadow underneath.
* One WebGL renderer is kept for the whole page; a race frees its own geometry, materials and textures when it ends.
* Physics runs at a fixed 120 steps/s. Cars and projectiles are drawn between the last two steps, so movement stays even at any frame rate.
* Graphics option (lobby and admin): **Auto** lowers the resolution (down to 55 %) while the TV computer is under about 53 frames/s and raises it again when it is smooth. **High** never lowers it. **Low** uses 70 % resolution without shadows or edge smoothing. Values are in `QUALITY` in `tuning.js`; camera values in `CAMERA`.

## Pausing and recovery

* Only the TV's keyboard can pause. Physics steps simply stop, so every race timer (they all run on the race clock) stands still. Phones get `pz` at once as an event and again with every broadcast, so a phone that reconnects knows too.
* `RaceLogic.watchStuck` / `recover` put a player's car back on the road; `RECOVERY` in `tuning.js` has the numbers. The phone sends the request as a button bit (`BTN.RESET`), the TV decides.
* The phone remembers that its owner has seen the tutorial and says so when it connects (`tut=0/1`).
* Lobby garage (`src/tv/garage.js`): looks only. It borrows the race's renderer (one WebGL context), stops while a race runs, draws 30 frames/s when nothing happens, and the page falls back to pictures of the karts when 3D is unavailable.

## Direct connection (WebRTC)

`src/shared/direct.js` (rules), `src/controller/direct.js` (phone), `src/tv/direct.js` (TV). After joining, a phone sends the TV one offer through the room and gets one answer (`['rtc', …]`). Then steering and buttons go phone → TV over an unordered, unreliable data channel (every 20 ms after a change, 10 a second when idle; each packet repeats the button changes of the last second), and the TV's updates go back 20 times a second. Joining, events, results and everything else stay on the WebSocket.

* **Backup:** 600 ms without a packet and the phone uses the room again at once, repeating unconfirmed presses. It then tries a new direct connection after 3, 8, 20 and 60 s. Message numbers are shared by both routes, so late messages are ignored.
* **No TURN relay** (it costs money). Only Cloudflare's free STUN server is used, to learn each side's own address. Phones and TV on networks that block direct connections simply stay on the room.
* **Trust:** the TV checks direct input like the room does (`cleanInput`); a player's place is fixed by the connection, not by the message.
* **Setting:** "Direct connection" on the admin page (on by default). The room's details there show how many phones are direct.
