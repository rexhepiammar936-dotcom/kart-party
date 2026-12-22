# Kart Party

A party kart racer for one big screen. Open the site on a computer connected to a TV, monitor or projector; up to four people scan the QR code with their phones and use them as controllers (tilt or touch). Phones can be on any network: the same Wi-Fi, a different one, or mobile data. Empty seats are filled with CPU racers.

Built with plain JavaScript, Three.js and Vite, and hosted entirely on Cloudflare's **free** Workers plan (no credit card).

> **Status: Phase 2 (playable race).** Rooms, QR join, lobby, phone controller, admin page, and a split-screen race for 1–4 players on 8 circuits built from modular Grand Prix track pieces, with CPU racers, drifting and mini-turbos. Power-ups (8 items, coins) and drift side switching are in too ([docs/ITEMS.md](docs/ITEMS.md)). More tracks come in Phase 4. See [docs/TESTING.md](docs/TESTING.md) for what is tested.

## How to play

1. Open the site on the computer connected to the TV. A room code and a QR code appear.
2. Each player scans the QR code (or opens the address shown and types the code), enters a name, picks a colour and taps **Join game**.
3. Turn the phone sideways. Steer by tilting it like a steering wheel (tap **Centre** to set straight ahead) or switch to touch steering in ⚙ settings.
4. On the TV, choose the track (Meadow GP, Sunset Dunes or Alpine Twist, all built from Grand Prix track pieces), laps, CPU difficulty and the 2-player split, then click **Start race** (or press Enter). It works with 1, 2, 3 or 4 players; CPU racers take the empty spots.
5. **Drive:** GAS, BRAKE (hold to reverse), steer. **Drift:** press DRIFT while turning at speed and keep holding. The sparks turn blue, then orange, then purple; let go for a mini-turbo boost. To switch the drift to the other side, keep holding DRIFT and steer firmly the other way. **Items:** drive through the floating ? boxes, then tap ITEM (above BRAKE on the phone). Hold BRAKE while tapping to throw a bomb backwards. Coins add a little top speed. Only the host can pause (`P` on the TV).
6. **Results:** every finished race is saved online (names, times, best laps). See them at **`/results`** (for example `https://kart-party.rexhepiammar936.workers.dev/results`), with best laps and fastest races per track and the latest races. Records and personal bests are marked on the results screen and on the phone. Rematch (Enter on the TV, or DRIFT on a phone) or Back to lobby (Esc, or BRAKE on a phone).

TV keys: `P` pause, `[` / `]` render scale (performance), `D` debug overlay (FPS, messages per second, hours per day), `Esc` leave the race.

## Lobby options

* **Mode:**
  * Single race.
  * **Grand Prix:** Classic Cup (Meadow GP, Sunset Dunes, Alpine Twist), Wild Cup (Autumn Woods, Volcano Ridge, Lagoon Coast), Street Cup (City Circuit, Snow Peak, Alpine Twist), or Grand Tour (all eight). **Time trial:** players only, no CPUs or items, against the record ghost. Each race gives 10/7/5/3 points, and the cup standings show after every race. The winner is saved and listed on `/results`.
* **Track, laps, CPU level, items.**
* **Weather:** Day, Sunset, Night (floodlights along the track), Rain (less grip), or Random.
* **Ghost:** a see-through car drives the track's record lap. The record holder's lap is saved automatically when someone beats it, and `/results` shows it driving on a map.
* **Catch-up:** players far behind the leading player get up to +8% top speed.
* **Sound:** effects plus an engine hum for each player's car. `M` on the TV switches sound on or off.

**On the phone:** pick a car type when joining, or later in ⚙ settings; it counts from the next race.

| Car | Top speed | Acceleration | Grip | Steering |
|---|---|---|---|---|
| ⚖️ Balanced | 100% | 100% | 100% | 100% |
| ⚡ Speed | +6% | −6% | −20% | −8% |
| 🎯 Grip | −5% | +8% | +30% | +12% |

**Every race:**

* It opens with a 3.5 s camera fly-over (`Enter` on the TV skips it).
* Every player's view has a minimap, the current lap time and their best lap.
* It ends on a podium with the top three.

## Documentation

| File | What's in it |
|---|---|
| [docs/DEPLOY.md](docs/DEPLOY.md) | Local development, testing tilt on a real phone, GitHub + Cloudflare deployment, environment variables, admin password |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the pieces fit, the message protocol, why the TV is authoritative |
| [docs/BUDGET.md](docs/BUDGET.md) | Free-plan limits (date checked), the calculation and measured results |
| [docs/TESTING.md](docs/TESTING.md) | Test checklist with honest statuses |
| [CREDITS.md](CREDITS.md) | Libraries, assets and licenses; inspiration |

## Quick start (local)

```bash
npm install
npm run dev          # builds the site and runs the Worker + Durable Objects on http://localhost:8787
npm test             # unit tests
npm run sim -- --test                    # automated 4-phone protocol tests (with npm run dev running)
npm run sim -- --budget --minutes 5      # measure messages/second for a simulated 4-player race
```

The admin page is at http://localhost:8787/admin (local password is in `.dev.vars`; see [docs/DEPLOY.md](docs/DEPLOY.md)).

## Project layout

```
index.html, controller.html, admin/index.html   pages (Vite entry points)
src/tv/          TV page and its network client
src/controller/  phone controller (tilt, touch, buttons)
src/admin/       admin dashboard
src/shared/      config (rates, limits), phone send policy, helpers
worker/          Cloudflare Worker routing + Room and Stats Durable Objects
scripts/         dev runner, phone simulator
test/            unit tests
docs/            documentation
```

## Credits

Concept inspired by [Tiny Track Party](https://github.com/tim4724/Tiny-Track-Party) (no code copied). See [CREDITS.md](CREDITS.md).
