# Credits

## Concept

The idea (one shared screen, phones as controllers, split-screen karts) was inspired by
[Tiny Track Party](https://github.com/tim4724/Tiny-Track-Party) by tim4724. No code, assets or text were copied from it;
that repository has no visible license, and everything here was written from scratch.

No Nintendo names, characters, tracks, sounds or logos are used.

## Code libraries

| Library | Use | License |
|---|---|---|
| [three.js](https://threejs.org/) | 3D rendering (from Phase 2) | MIT |
| [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) | QR code drawn locally on the TV | MIT |
| [Vite](https://vite.dev/) | Build tool (dev dependency) | MIT |
| [Wrangler](https://github.com/cloudflare/workers-sdk) | Cloudflare dev/deploy CLI (dev dependency) | MIT OR Apache-2.0 |
| [ws](https://github.com/websockets/ws) | WebSockets in the Node test simulator (dev dependency) | MIT |

## Assets

| Asset | Source | License | Where |
|---|---|---|---|
| Racing Kit 2.0 by Kenney (112 GLB models: road pieces, barriers, race cars, props); now only the light posts are used; plants, rocks, crowds, flags and arches are made in code | https://kenney.nl/assets/racing-kit | CC0 1.0 (public domain), see `public/models/racing-kit/License.txt` | `public/models/racing-kit/` |
| From the pack "Formula Race Cars and Grand Prix Circuit" by 3D Assets (assets marked "made with AI tools" on their pages): **1990s high-nose racer** (the players' car, body recoloured per player in code); **track pieces** straight-10m, straight-20m, start-finish-straight, corner-90, corner-45, hairpin-180 (corners mirrored for right turns, a few 10 m straights stretched to make circuits close); **props** grandstand-straight, pit-garage-bay, start-light-gantry, tyre-wall-straight, marshal-hut, media-tower, hospitality-tent, distance-board, timing-screen, broadcast-camera-crane, paddock-motorhome, podium, energy-barrier | https://3dassets.dev/packs/grand-prix-circuit-and-open-wheel (car: https://3dassets.dev/assets/grand-prix-circuit-and-open-wheel-high-nose-racer-bbddbadd) | CC0 1.0 Universal (stated on the pack and asset pages, checked 2026-12-10) | `public/models/gp/` |

The phone controller and the TV lobby use only CSS and SVG written for this project.

Sound effects and music (Phase 3) will be listed here with their source and license when added.

## Power-ups, sounds and effects

All made in code for this game, nothing downloaded:

* The item boxes, coins, banana, oil slick, rocket, bomb, shield bubble, magnet ring, explosions and particles are built from Three.js shapes.
* The sound effects are synthesised with the Web Audio API.
* The item icons on the HUD and the phone are the device's own emoji font.

## Car types

Two more racers from the same 3dassets.dev "Formula Race Cars and Grand Prix Circuit" pack (CC0), taken from the pack scene you uploaded (`model_1.glb`):

* `public/models/gp/ground-effect-racer.glb`: the **Speed** car.
* `public/models/gp/wedge-airbox-racer.glb`: the **Grip** car.

The **Balanced** car is still the high-nose racer.

## City Circuit

Towers (podium base, floors, crowns, spire), skybridge and street props (kiosk, signage pylon, canopy shelter, bollards, wind turbine, water column, vent stack) come from the 3dassets.dev pack **"Arcology Towers and Skyways"**:

* License: CC0 1.0 (free to use, no attribution required).
* Files: `public/models/arcology/` (19 models, about 1 MB).
* Checked: 2026-12-10.

## Lobby font

- **Saira** by Omnibus-Type, SIL Open Font License 1.1, bundled from the `@fontsource-variable/saira` npm package (checked 2026-12-10).

## Phone app icon

- `public/icons/*.png`: drawn for this project (checkered line and grid box), no outside artwork.
