# Kart Party

A party kart racer for one big screen. Open the site on a computer connected to a TV, monitor or projector; up to four people scan the QR code with their phones and use them as controllers (tilt or touch). Phones can be on any network: the same Wi-Fi, a different one, or mobile data. Empty seats are filled with CPU racers.

Built with plain JavaScript, Three.js and Vite, and hosted entirely on Cloudflare's **free** Workers plan (no credit card).

> **Status: playable.** Rooms, QR join, lobby, phone controller, admin page, and a split-screen race for 1–4 players on 8 circuits built from modular Grand Prix track pieces, with CPU racers, drifting and mini-turbos. Ten power-ups, coins and drift side switching are in too ([docs/ITEMS.md](docs/ITEMS.md)). See [docs/TESTING.md](docs/TESTING.md) for what is tested.

## How to play

1. Open the site on the computer connected to the TV. A room code and a QR code appear.
2. Each player scans the QR code (or opens the address shown and types the code), enters a name, picks a colour and a kart, and taps **Join the grid**.
3. Turn the phone sideways. Steer by tilting it like a steering wheel (tap **Centre** to set straight ahead) or switch to **Touch** in the top bar and steer by touching the left or right of the wheel area.
4. On the TV, choose the track, laps, CPU level and items (everything else is under **More settings**), then click **Start race** (or press Enter). It works with 1, 2, 3 or 4 players; CPU racers take the empty spots.
5. **Drive:** GAS, BRAKE (hold to reverse), steer. **Drift:** press DRIFT while turning at speed and keep holding. The sparks turn blue, then orange, then purple; let go for a mini-turbo boost. To switch the drift to the other side, keep holding DRIFT and steer firmly the other way. **Items:** drive through the floating ? boxes, then tap ITEM (above BRAKE on the phone). Hold BRAKE while tapping to throw a bomb backwards. Coins add 1% top speed each, up to 10. A player's very first race starts with a 5-second card that shows DRIFT and ITEM.
   **Stuck?** Press and hold **Hold to reset car** in the phone's top bar. The car goes back on the road a few metres behind, facing the right way, and can drive again after about a second. If you hold GAS and get nowhere, the TV counts down and resets the car by itself.
   **The finish:** when the first car finishes, "Race ends in 20" counts down on the TV and on every phone. The race closes at zero, or earlier when all players are done.
6. **Results:** every finished race is saved online (names, times, best laps). See them at **`/results`** (for example `https://kart-party.rexhepiammar936.workers.dev/results`), with best laps and fastest races per track and the latest races. Records and personal bests are marked on the results screen and on the phone. On the phone, the **Results** button in the top bar opens them without leaving the controller (it is hidden during a race). The podium stays up for 20 seconds; after that: race again (Enter on the TV, or DRIFT on a phone) or return to the lobby (Esc, or BRAKE on a phone).
7. **Is a TV fast enough?** Open **`/test`** in the TV's browser. It races by itself for about two minutes and then says how well that TV can run the game.
8. **Direct connection:** phones on the same Wi-Fi as the TV talk straight to it, which makes steering quicker. The phone then shows "direct" next to its delay. If that isn't possible, everything runs through the internet as before.
9. **Admin page (`/admin`):** pick an open room and control everything in it: start, pause, restart or end the race, edit or remove players, lock the room, show a message on the TV and change every race setting. It also has the saved results, the starting settings for new rooms and today's use of the free plan.

TV keys: `Esc` or `P` pause menu (resume, restart race, sound, return to lobby), `M` sound, `[` / `]` render scale (performance), `D` debug overlay (FPS, messages per second per player and in total, hours per day). Only the host can pause, from the TV's keyboard; phones then show "Paused".

### Tracks

| Track | What it's like |
|---|---|
| Meadow GP | Green hills and hay bales |
| Sunset Dunes | Desert with mesas and cactus |
| Alpine Twist | Snowy mountains and pine trees |
| Autumn Woods | Red and orange forest |
| Volcano Ridge | Dark rock on an island in a lava sea |
| Lagoon Coast | Palm trees, beach and sailing boats |
| City Circuit | Between tall towers |
| Snow Peak | Snow and ice, less grip |

### Power-ups

Drive through a **?** box, then tap **ITEM**. Players further back get stronger items more often. Details are in [docs/ITEMS.md](docs/ITEMS.md).

| Item | What it does |
|---|---|
| 🍄 Boost | A long burst of speed |
| 🔥 Turbo ×3 | Three short boosts, one per tap |
| 🍌 Banana | Dropped behind you; whoever hits it spins out |
| 🛢️ Oil slick | Dropped behind you; cars on it lose grip and steering |
| 🚀 Rocket | Homes in on the car one place ahead |
| 💣 Bomb | Thrown ahead, or dropped behind while you hold BRAKE |
| ❄️ Snowball | Flies straight, bounces once, freezes the car it hits |
| 🛡️ Shield | Blocks the next hit |
| ⭐ Star | Can't be hurt, a little faster, cars you touch spin out |
| 🧲 Magnet | Pulls nearby coins to you |

## Lobby options

* **Mode:**
  * Single race.
  * **Grand Prix:** each race gives 10/7/5/3 points, the cup standings show after every race, and the winner is saved and listed on `/results`. Classic Cup (Meadow GP, Sunset Dunes, Alpine Twist), Wild Cup (Autumn Woods, Volcano Ridge, Lagoon Coast), Street Cup (City Circuit, Snow Peak, Alpine Twist), Grand Tour (all eight), or a **Custom cup** with your own list of races.
  * **Time trial:** players only, no CPUs or items, against the record ghost.
* **Track, laps, items, CPU racers** (Easy, Normal, Hard, Expert, or Off for players only).
* **Weather:** Day, Sunset, Night (floodlights along the track), Rain (less grip), or Random.
* **Ghost:** a see-through car drives the track's record lap. The record holder's lap is saved automatically when someone beats it, and `/results` shows it driving on a map.
* **Catch-up:** players far behind the leading player get up to +8% top speed.
* **Graphics:** Auto lowers the resolution only when the computer can't keep up; High never does; Low is for slow computers.
* **2 players:** side by side or stacked.
* **Sound:** effects plus an engine hum for each player's car. `M` on the TV switches sound on or off.

**On the phone:** pick a colour and a kart when joining, or later in ⚙ settings; changes count from the next race.

Each kart drives differently and has one special ability. CPU racers' karts work the same way.

Turn on **Equal karts** (lobby settings or admin page) to make them all drive like a normal kart, without abilities.

| Kart | Speed | Acceleration | Grip | Steering | Special ability |
|---|---|---|---|---|---|
| Clubman, good at everything | 3 | 3 | 3 | 3 | **Quick sparks:** drift boosts charge 30 % faster |
| Ion, fast and slippery | 4 | 4 | 1 | 1 | **Long boost:** every boost lasts 30 % longer |
| Apex, glued to the road | 2 | 2 | 5 | 4 | **Downforce:** keeps its speed in corners |
| Duchess, fastest on straights | 5 | 1 | 2 | 1 | **Slipstream:** up to 10 % faster close behind another kart |
| Boulder, big and heavy | 2 | 2 | 4 | 2 | **Off-road:** twice as fast on grass, shoves others aside |
| Peanut, quick and nimble | 1 | 5 | 4 | 5 | **Bounce back:** recovers 1.5 times as fast from spins and freezes |

**Every race:**

* It opens with a 3.5 s camera fly-over (`Enter` on the TV skips it).
* Every player's view has a minimap, the current lap time and their best lap.
* It ends with a victory ceremony: the real karts land on the podium in 3rd, 2nd, 1st order, with trophies and a results table. CPU racers drive karts nobody picked.

## Documentation

| File | What's in it |
|---|---|
| [docs/DEPLOY.md](docs/DEPLOY.md) | Local development, testing tilt on a real phone, GitHub + Cloudflare deployment, environment variables, admin password |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the pieces fit, the message protocol, why the TV is authoritative |
| [docs/BUDGET.md](docs/BUDGET.md) | Free-plan limits (date checked), the calculation and measured results |
| [docs/KARTS.md](docs/KARTS.md) | The karts and the podium: how they are made and how to add one |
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
