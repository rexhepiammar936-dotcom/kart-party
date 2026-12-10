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
| Racing Kit 2.0 by Kenney (112 GLB models: road pieces, barriers, race cars, props); used for the scenery | https://kenney.nl/assets/racing-kit | CC0 1.0 (public domain), see `public/models/racing-kit/License.txt` | `public/models/racing-kit/` |
| "Current ground-effect racer (Formula Race Cars and Grand Prix Circuit)" by 3D Assets; the players' car. Extracted from the pack's "hairpin-and-pit-lane" scene into its own file; body recoloured per player in code. The asset page notes it was made with AI tools. | https://3dassets.dev/assets/grand-prix-circuit-and-open-wheel-ground-effect-racer-02c3b491 (pack: https://3dassets.dev/packs/grand-prix-circuit-and-open-wheel) | CC0 1.0 Universal (stated on the asset page, checked 2026-12-10) | `public/models/gp/ground-effect-racer.glb` |

The phone controller and the TV lobby use only CSS and SVG written for this project.

Sound effects and music (Phase 3) will be listed here with their source and license when added.
