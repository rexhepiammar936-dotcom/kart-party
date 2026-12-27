# Power-ups

Drive through a floating **?** box to get an item. Tap the **ITEM** button on your phone to use it. You hold one item at a time. Items are on by default; the lobby has an **Items: On/Off** option.

| Item | Icon | What it does | How long |
|---|---|---|---|
| Boost | 🍄 | Extra acceleration and top speed, with a speed trail and a wider camera view | 3 s |
| Banana | 🍌 | Dropped behind you. The first car to touch it spins out | Stays up to 45 s |
| Rocket | 🚀 | Flies along the track and homes in on the car **one place ahead** of you, then spins it out. The leader's rocket has no target: it flies down the track and hits whoever is in its way | Up to 9 s |
| Bomb | 💣 | Thrown ahead. **Hold BRAKE while tapping ITEM** to drop it behind instead. It explodes when it touches a car or when its fuse runs out (it blinks faster first), spinning out every car within 7.5 m. It never hurts you | 2.6 s fuse |
| Shield | 🛡️ | A bubble that blocks the next hit, then pops | 12 s |
| Magnet | 🧲 | Coins within 18 m fly to you | 8 s |
| Star | ⭐ | Invincible, a bit faster, ignores grass slowdown. Cars you touch spin out | 7 s |
| Oil slick | 🛢️ | Dropped behind you. Cars on it lose grip and their steering wanders, but they don't spin | Stays 25 s |
| Turbo ×3 | 🔥 | Three short boosts (1.3 s each): one per tap of ITEM | — |
| Snowball | ❄️ | Thrown straight ahead, bounces off a barrier once. The car it hits is frozen for 1.1 s: no steering or gas, sliding to a crawl, icy blue | Up to 3.5 s |

**Coins:** lines of coins lie on every track. Each coin adds 1 % top speed, up to 10 coins (+10 %). Getting hit makes you lose 2–3 coins (none for oil).

**Getting hit:** banana, rocket, bomb and star hits spin you out (1.1–1.7 s, you slow down and can't steer). Oil makes you slide for 1.8 s. A shield absorbs one hit; the star makes you immune to all of them.

## Who gets what

Each box rolls an item, weighted by race position (`ITEMS.odds` in `src/game/tuning.js`, one column per place):

| | 1st | 2nd | 3rd | 4th |
|---|---|---|---|---|
| Banana | 30 | 18 | 8 | 3 |
| Oil | 18 | 14 | 8 | 3 |
| Shield | 26 | 14 | 8 | 4 |
| Magnet | 14 | 14 | 10 | 6 |
| Boost | 12 | 20 | 26 | 28 |
| Bomb | 0 | 12 | 16 | 14 |
| Rocket | 0 | 14 | 22 | 24 |
| Star | 0 | 2 | 10 | 18 |

The leader mostly gets defensive items and never gets a rocket, bomb or star. Last place gets one of those about half the time. A strong item (rocket, star, bomb) is 5× less likely right after you got the same one (`repeatPenalty`).

Boxes respawn 3 s after being taken. If several cars reach a box in the same physics step, the closest one gets it. A car that already holds an item still clears the box but gets nothing. There is a 1 s "roulette" before the item arrives.

## How it works

* **`src/game/items.js`** has the rules, in pure JS (runs in Node tests). It contains:
  * `ITEM_DEFS`: one entry per item with its id, name, icon, description, duration, kind, how it is synced, how it is cleaned up, and its `use()` function.
  * `rollItem()`: the distribution.
  * `ItemSystem`: boxes, coins, projectiles, traps, hits, and when CPUs use their items.
* **`src/game/kart.js`** applies the status effects in the physics: spin-out, oil, star, boost, coins. It also has the drift side switch (below).
* **`src/game/item-visuals.js`** draws everything from the item state. It never changes gameplay. Everything is made from Three.js shapes, so no extra model files are needed:
  * the boxes and coins are `InstancedMesh`es
  * projectiles and traps come from per-type pools
  * explosions come from a fixed pool
  * shield bubbles and magnet rings are attached to each car
* **`src/game/particles.js`**: all sparks, flames, smoke and trails go through four particle systems, each a fixed-size ring buffer with one draw call. The skid marks are a ring buffer of quads, also one draw call.
* **`src/game/audio.js`** (switch it off with the lobby's Sound option or `M`): the sound effects are synthesised with the Web Audio API, so there are no audio files and nothing to license. A sound can't restart within 50–120 ms, at most 14 play at once, and a compressor keeps the volume in check. CPU cars play at about half volume.

Collision with items is plain distance checks against each car's two body circles (the same ones used for car-to-car hits). Collisions never come from model geometry.

### Who decides (multiplayer)

The TV computer runs the only simulation of the race, and every player watches that same screen. So there is exactly one decision for every pickup, roll, hit, block and explosion, and nothing can disagree between players:

* A phone only sends "the ITEM button went down" (bit 8 of its normal input message). The TV acts on the button's rising edge, and only if that car really holds an item (`ItemSystem.use`).
* All attacks land in one function, `ItemSystem.hit()`. It checks star first, then shield. Every projectile or trap removes itself on its first hit, or (oil) remembers the car for 2 s. A hit can never be applied twice.
* The Cloudflare room (Durable Object) is a relay and doesn't simulate the race. It does check what it can: only known button bits pass, steering is clamped, and the ITEM bit is dropped unless a race is running.
* **Disconnects:** a player who drops out mid-race keeps their car. The CPU drives it and may use the held item. Their rockets and traps already on track keep working and are still credited to them. When the phone reconnects, the TV immediately sends the item in hand.
* **Cleanup:** projectiles and traps are removed when they hit, explode, reach a wall or reach the end of their lifetime. A new race (or rematch) builds a fresh `ItemSystem` and disposes the old visuals.

### What the phone gets

* **Events** (`["e", data]`), sent the moment they happen. Each one is a single counted message:
  * `{it: "?"}` when rolling
  * `{it: id}` when the item arrives
  * `{it: "", used: id, dur}` when it is used
  * `{hit: kind}` when you are hit
  * `{blk: "shield"|"star"}` when a hit is blocked
* **The broadcast** (3/s, already being sent) carries these extra fields per player:
  * the item in hand
  * the strongest active effect, with tenths of a second left and its total
  * drift direction × (mini-turbo level + 1)
  * coins

  This corrects anything an event missed.

On the phone:

* The **ITEM button** is the top half of the left button column; BRAKE is the bottom half.
  * No item: grey "ITEM", and it sends nothing.
  * Rolling: the icons spin.
  * Ready: gold and pulsing, showing the item's icon and name.
  * Tapped: it pops and gives a short vibration.
  * While an effect is active (boost, shield, star, magnet, or being spun out), a ring around the button counts down.
* The **drift indicator** ("◀◀ DRIFT" / "DRIFT ▶▶") appears as soon as you press DRIFT while steering. The phone works out the direction from its own steering, using the same rule as the TV, so it shows without network lag. The TV's broadcast corrects it if needed (for example when the car was too slow to drift) and supplies the mini-turbo colour.

On the TV, each player's view shows:

* their item slot (roulette, then the icon and name)
* their active effect with a time bar
* coins
* a drift-direction label

In the 3-player layout, the standings also show who holds an item.

## Drift side switching

While holding DRIFT, steer firmly the other way (past 50 % for 0.12 s) to switch the drift to the other side. Light counter-steer just widens the line, as before.

* **Charge:** kept. It charges more slowly while the car swings across.
* **Hop:** a small hop marks the switch.
* **Smooth swing:** the car swings over in about 0.3 s. `driftSide` eases from one side to the other, and turning, the sideways slide and the body angle all follow it, so nothing snaps.
* **Speed:** it keeps its speed through the switch (tested: never below 80 %).
* **Cooldown:** at most one switch every 0.4 s, so wiggling the phone can't make the car unstable.

Releasing DRIFT pays out the mini-turbo as usual. The settings are `driftSwitch*` in `KART` (tuning.js).

Effects:

* Drift sparks come mostly from the outside rear wheel and spray toward the outside of the drift. They swing across smoothly during a switch, and their colour still shows the charge (white, blue, orange, purple).
* While drifting, sliding or spinning, cars leave skid marks and tyre smoke.


`driftSwitchSteer` is how far you must steer the other way, `driftSwitchHold` for how long, `driftSwitchQuick` how much sooner full lock switches, `driftSwitchRate` how fast the car swings across, and `driftSwitchCooldown` the shortest time between switches. The phone counts the charge with the same formula, so its bar and buzz come at once; the TV's broadcast corrects it.

## Adding an item

1. Add an entry to `ITEM_DEFS` in `src/game/items.js`: `id`, `name`, `icon`, `desc`, `duration`, `kind`, `sync`, `cleanup`, and `use(sys, kart, opts)`. A projectile or trap can use `sys.add({type, x, y, z, ...})` and get a `stepXxx` case in `updateObjects`.
2. Give it weights in `ITEMS.odds` in `tuning.js`. Add it to `ITEMS.strong` if it shouldn't repeat.
3. Optionally:
   * a prefab in `item-visuals.js` (without one, it shows a glowing marker)
   * a sound in `audio.js` + `ITEM_SOUND` in `game.js`
   * a rule in `ItemSystem.cpuThink` for when CPUs should use it (without one, they use it after about 1.5 s)

The phone and HUD pick up the new icon and name automatically.

## Assets

None were added. Item boxes, coins, banana, oil, rocket, bomb, shield, magnet ring and explosions are built from Three.js shapes in code. Sounds are synthesised in code. The item icons are the phone's or computer's own emoji font, so they look slightly different on each device. No Nintendo artwork, names, characters or sounds are used: the item mechanics are generic, and the icons are standard emoji.

## What the effects look like

All shapes are made in code and drawn from pools (`item-visuals.js`): glass boxes with a "?" that always faces you, a burst when taken and a ring of sparks when they come back; an open banana peel; a spinning rocket with exhaust; a bomb that swells, blinks and shows its blast radius just before it goes off; a snowball with a snow trail and an ice block around a frozen car; a hexagon shield that bursts when it takes a hit; a horseshoe magnet over the car. A player with a rocket on their tail sees `ROCKET!` in their view. None of this changes the rules or the odds.

ITEM taps are kept until the game has read them, so a very quick tap between two frames still counts.
