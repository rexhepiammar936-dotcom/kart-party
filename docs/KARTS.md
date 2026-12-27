# Karts and podium

## Karts

Six original designs, modelled in code (no downloaded car models). Size is the same for all. How each one drives and its special ability are in `KARTS` (`src/shared/config.js`); the physics read them as `kart.spec` (`src/game/kart.js`, the slipstream in `race-logic.js`).

Balance (computer drivers): a clean three-lap race on each of the 8 tracks takes on average within 2 % of Clubman in every kart; over 384 simulated races with items, each kart won 19 to 31 % (25 % is exactly fair). `npm test` fails if a kart drifts more than 4.5 % away on three of the tracks.

| File | What it does |
|---|---|
| `scripts/karts/kit.mjs` | Modelling kit: lofted bodies, tubes, wings, wheels, driver, automatic simplification, GLB writer |
| `scripts/karts/designs.mjs` | The six designs |
| `scripts/karts/build.mjs` | `node scripts/karts/build.mjs` writes `public/models/karts/*.glb` |
| `scripts/karts/viewer.html` | Look at a kart in the browser, and `thumb(id)` for the menu pictures in `public/karts` (instructions at the top of the file) |
| `src/game/kart-material.js` | One material for a whole kart: paint, chrome, rubber, glass and lamps are stored per vertex |
| `src/game/models.js` | Loads them, `makeKartModel(models, colour, id)` |

Each GLB has `body`, `driver`, four `wheel-*` nodes with their own pivots, the same six again as `~far` (used beyond 24 m from a view's camera), and `exhaust-1/2` markers for flames and smoke. Facing +Z, metres, ground at 0.

To add a kart: write a function in `designs.mjs`, add it to `DESIGNS` there and to `KARTS` in `src/shared/config.js`, run the build, make its two pictures, run `npm test`.

The headlight lenses are part of the models but don't light the road: the floodlights do that at night. Brake lights do light up.

## Podium

`src/game/podium/`: `stage.js` (platforms, WINNER screen, audience), `trophies.js`, `materials.js`, and `podium.js`, the director. The timeline is the `CUES` table in `podium.js`. The order always comes from the TV's `RaceLogic.results()`. When a kart lands, that player's phone shows their place (`{place: n}` event).

The camera works out its own distance so that the platforms and the screen always fit in the part of the window the results card leaves free. The Low graphics setting leaves out the podium's shadows and floor mirror.
