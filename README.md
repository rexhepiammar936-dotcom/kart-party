# Kart Party

A party kart racer for one big screen. Open the site on a computer connected to a TV, monitor or projector; up to four people scan the QR code with their phones and use them as controllers (tilt or touch). Phones can be on any network: the same Wi-Fi, a different one, or mobile data. Empty seats are filled with CPU racers.

Built with plain JavaScript, Three.js and Vite, and hosted entirely on Cloudflare's **free** Workers plan (no credit card).

> **Status: Phase 1 of 4: networking skeleton and controller.** Rooms, QR join, lobby, the full phone controller, reconnects, the admin page and the budget tooling work. The 3D race arrives in Phase 2. See [docs/TESTING.md](docs/TESTING.md) for what is tested.

## How to play (Phase 1)

1. Open the site on the computer connected to the TV. A room code and a QR code appear.
2. Each player scans the QR code (or opens the address shown and types the code), enters a name, picks a colour and taps **Join game**.
3. Turn the phone sideways. Steer by tilting it like a steering wheel (tap **Centre** to set straight ahead) or switch to touch steering in ⚙ settings.
4. The TV shows each player's live steering and buttons. **Start network test** sends race-rate traffic so the debug overlay (`D`) shows real message rates.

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
