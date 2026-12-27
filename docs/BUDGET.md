# Free-plan budget

**Limits checked: 2026-12-09**, on Cloudflare's pricing and limits pages:

* https://developers.cloudflare.com/durable-objects/platform/pricing/
* https://developers.cloudflare.com/durable-objects/platform/limits/
* https://developers.cloudflare.com/workers/platform/pricing/
* https://www.cloudflare.com/plans/

## The limits that matter (Workers Free plan)

| Limit | Free plan | Notes |
|---|---|---|
| Durable Object requests | **100,000 / day** | Includes HTTP requests, RPC calls, WebSocket messages and alarms. |
| Incoming WebSocket messages | counted **20:1** | 100 incoming messages = 5 requests, so about **2,000,000 incoming messages / day**. |
| Outgoing WebSocket messages | **free** | Room → phones and room → TV cost nothing. Incoming WebSocket *protocol* pings are free too. |
| Durable Object duration | **13,000 GB-s / day** | Wall-clock time while an object is active, at 128 MB per object. |
| SQLite rows written | 100,000 / day | |
| SQLite storage | 5 GB | |
| Worker requests | 100,000 / day | Static asset requests are free and unlimited and don't count. A WebSocket counts once (the upgrade); messages routed through it don't. |
| Reset | 00:00 UTC | Over a limit, further operations of that type fail until the reset. Nothing is billed. |

## What has to fit

**Target:** at least 10 hours of 4-player racing per day.

```
2,000,000 incoming messages per day ÷ (10 h × 3600 s) = 55.6 msg/s   (absolute ceiling)
```

Allowing for overhead (below), the room must average **no more than about 50 incoming msg/s** while racing. The design target is ~43.

## Protocol rules (how it stays under budget)

Defaults in `src/shared/config.js` (`DEFAULT_NET`), editable on the admin page:

* **Phones:** steering is quantised to 64 levels and sent only when it moves by ≥ 2 steps, at most **10 times per second**. Buttons are sent instantly on press and release (with the current steering). A **token bucket** refilled at 10/s caps a phone's *total* rate, buttons included: buttons can borrow so they are never delayed, and steering waits until the bucket refills. So one phone can't average more than about 10 msg/s, however much it shakes.
* **Heartbeat:** a phone sends a text `ping` only after 2 s of silence. During a race this almost never happens (0 pings in both measured runs).
* **TV:** one broadcast for all phones, **3 per second** while racing (1 per second in the lobby, and only while phones are connected). Never one message per phone and never the full game state.

**Worst case**, every phone at its cap: `4 × 10 + 3 = 43 msg/s`.

## Overhead (stats and admin)

Counted as Durable Object requests per hour of racing (`OVERHEAD_REQUESTS_PER_HOUR` in `src/shared/config.js`):

| Source | Requests / hour |
|---|---|
| Room → Stats summary, once a minute | 60 |
| Connects, reconnects, alarms (generous) | 10 |
| Admin page open on a room the whole time: the list of rooms every 30 s (1 request plus 1 per open room); the room itself is live over one WebSocket that only listens, which is free | 240 |
| **Total** | **310** |

The admin page only refreshes while its tab is visible. Rooms never make one stats call per game message: they count in memory and send one summary per minute, on state changes (start/finish), and when they close.

## Calculation

```
requests per hour = msg/s × 3600 ÷ 20 + 310
hours per day     = 100,000 ÷ requests per hour
```

| Scenario | msg/s | Requests/hour | Hours/day |
|---|---|---|---|
| Worst case (every phone at its cap) | 43 | 8,050 | **12.4** |
| Ceiling for 10 h with overhead | 53.9 | 10,000 | 10.0 |
| Measured: realistic tilt (below) | 24.6 | 4,733 | **21.1** |
| Measured: extreme jitter (below) | 42.4 | 7,941 | **12.6** |

## Measured results

Measured with `scripts/sim-phones.mjs`: 4 simulated phones that use the **same send code as the real controller** (`src/shared/input-sender.js`), plus a simulated TV broadcasting at 3 Hz in the `racing` state. The number is the room's **own exact counter** of incoming messages (TV + phones), sent to the TV every ~2 s. Run against `wrangler dev` (the local Cloudflare runtime, workerd), on 2026-12-09.

Each phone simulates driving: slow corner-to-corner steering, hand wobble, sensor noise, accelerator held, drift every 3–7 s for 0.8–2.2 s, item every 8–16 s, brake every 15–30 s.

### Run 1: realistic tilt, 6 minutes

```
npm run sim -- --budget --minutes 6
duration 360 s, room incoming messages 8847, rate 24.57 msg/s
  of which TV broadcasts ≈ 3.0/s, phones ≈ 5.39/s each
  phone breakdown (sum of 4): steer 6875, buttons 944, pings 0
projected hours/day of 4-player racing: 21.13  (target >= 10)
avg round trip phone→relay→TV→relay→phone: 5.6 ms (local, no real network)
```

### Run 2: worst case, extreme jitter, 5 minutes

Steering noise ±25 % on every 20 ms sample (`--noise 0.5`), so steering changes on almost every check:

```
npm run sim -- --budget --minutes 5 --noise 0.5
duration 299 s, room incoming messages 12686, rate 42.39 msg/s
  of which TV broadcasts ≈ 3.0/s, phones ≈ 9.85/s each
  phone breakdown (sum of 4): steer 11120, buttons 768, pings 0
projected hours/day of 4-player racing: 12.59  (target >= 10)
```

**Result: the 10-hour target is met in both cases, including the worst case: 12.6 hours with overhead included.** The admin page's own estimate after these runs matched: 22,130 messages counted, 0.18 h of racing, and 2 races.

> **Still to do (manual):** the same measurement on the deployed site with real phones. Real tilt data may be noisier or smoother than the simulation, but the token bucket caps it either way. The TV's debug overlay (`D`) shows the live room rate and projected hours. Please note them during a 4-phone test race.

### Items (added after the runs above)

Items add only messages from the TV. Phones already pressed ITEM in the runs above (every 8–16 s). The TV sends one event when an item starts rolling, one when it arrives, one when it's used, and one per hit or block. Hits used to send a vibration message and now send the hit message instead, so that part isn't new.

I counted what those events would be in full 2-lap races with four hard CPUs, as if all four were phones (`ItemSystem` events in Node):

| Track | Item events per second (4 players) |
|---|---|
| Meadow GP | 0.46 |
| Sunset Dunes | 0.37 |
| Alpine Twist | 1.0 |

Adding the worst of these (1.0 msg/s) to the runs above:

| | msg/s | hours per day |
|---|---|---|
| Realistic | 24.6 + 1.0 = 25.6 | ≈ 20.4 h |
| Worst case | 42.4 + 1.0 = 43.4 | ≈ 12.3 h |

Both are still under 50 msg/s and over 10 h. This is a calculation from the simulation, not a network measurement. Checking it on the deployed site with real phones is part of the manual budget test.

### Saved results

Each finished race (including Grand Prix races, ghost laps and cup results, which ride on the same message) costs the TV one extra message (`res`) and one Stats call: two requests per race, which is nothing next to the race's own traffic. The `/results` page is cached for 30 s at the edge, so even with many viewers it stays at about 2 Durable Object requests a minute per track/lap view.

## Other limits (not the bottleneck)

* **Duration:** a racing room never hibernates (messages arrive constantly), so it's active the whole time: 0.125 GB × 3600 s = 450 GB-s per room-hour, so 13,000 ÷ 450 = **28.9 room-hours per day**. Fine for 10+ hours of one room. (Two rooms racing at the same time use both budgets twice as fast.) Idle rooms hibernate and cost nothing. The Stats object wakes briefly once a minute per active room.
* **Worker requests:** only phone page loads (`/{CODE}`), WebSocket upgrades, `/api/config` and admin calls run the Worker, which is a few dozen per session. Static files are free.
* **SQLite rows written:** about 5 rows per room-minute in Stats (≈300 per hour) plus a few per join/leave. That's far below 100,000 per day.

## The lobby and the app-level ping

The `ping` heartbeat is a normal text message that the room answers with `pong` through the runtime's auto-response, without waking the object. Cloudflare's docs say incoming WebSocket *protocol* pings are free, but don't say clearly whether auto-answered text messages count as requests. The projections therefore assume they **do** count. In a race they don't occur; in the lobby they add at most 4 × 0.5 = 2 msg/s, plus the TV's 1 Hz broadcast.

## When the limit is hit

* The Worker can't reach the Room object, so the WebSocket fails. The client then calls `/api/health`. If Cloudflare reports a limit error, the TV and phones show **"Daily free limit reached, try again after 01:00 local time"** (01:00 is 00:00 UTC in the viewer's time zone) and retry slowly.
* The admin page marks a day as "limit hit" when the game's own estimate reaches 100,000 requests. If the Stats object itself can't be reached, `/admin` says so and points to the Cloudflare dashboard.

## Changing the rates

Admin page → **Network settings**. The page shows the worst-case rate and hours per day before you save. New rooms use the new values; running rooms keep theirs. Safe ranges: steering 2–10 Hz, threshold 1–8 steps, TV 1–5 Hz.

## With direct connections

A phone with a direct connection sends the room only heartbeats (free) while racing. If every phone is direct, the TV sends the room about 1 update a second, so a race uses about 1 to 2 msg/s, not up to 43. The figures above remain the worst case, when no phone can connect directly.
