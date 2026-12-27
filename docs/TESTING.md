# Testing checklist

Statuses: **tested (how)** · **needs manual test by me** (needs real phones, a real TV or the deployed site) · **not built yet (Phase N)**.

Automated checks you can rerun:

```bash
npm test                                   # 11 unit tests
npm run dev                                # then, in another terminal:
npm run sim -- --test                      # 23 protocol tests with 4 simulated phones + simulated TV
npm run sim -- --budget --minutes 5        # budget measurement
```

## Phase 1 (networking, controller, admin)

| Test | Status |
|---|---|
| Vite build + Worker + Durable Objects run locally with `wrangler dev` | tested (build + `wrangler dev`, all routes checked with curl) |
| Routing: `/` TV, `/ABCD` and `/abcd` controller, `/PLAY` (reserved) and `/AB1D` → 404, unknown path → friendly 404 | tested (curl) |
| TV creates a room, 4-letter code without I/L/O/digits, QR drawn locally with the public URL | tested (headless Chrome: code + SVG QR present; unit test for alphabet) |
| QR uses `PUBLIC_URL`, never a local IP; warning on TV when the address is local | tested (headless Chrome shows the warning on localhost) |
| 4 phones join, appear on the TV with names and colours | tested (simulator: 4 joins with names) + tested (headless Chrome phone: name and colour shown on TV) |
| 5th phone is refused (`room_full`) | tested (simulator) |
| Unknown room → "Room not found, check the code on the TV" | tested (simulator + headless Chrome) |
| Input from 4 phones shown live on TV debug bars (steering raw and smoothed, buttons, seq, msg/s) | tested (simulator for 4 phones; headless Chrome: gas+drift lit, full-right steering bar, released correctly) |
| Buttons sent immediately with steering; steering ≤ 10/s and only on change; heartbeat on silence | tested (unit tests with a fake clock) |
| Old/duplicate sequence numbers ignored; seq tracking reset on rejoin | tested (unit tests on the real TV client code) |
| TV smooths steering over 100 ms | tested (unit test) |
| Lobby: a player who leaves frees their slot; a new person can join in it | tested (simulator + headless Chrome: cards go back to "Waiting…") |
| Race: a player who leaves keeps their slot; nobody else can take it; reconnect with the same UUID takes it back | tested (simulator) |
| Back to lobby after a race: slots of players who left are freed | tested (simulator) |
| Page refresh mid-session: same slot, old socket replaced | tested (simulator + headless Chrome reload) |
| Phone whose network dies silently is detected and dropped | tested (simulator: detected after 7.8 s) |
| TV refresh keeps the same room and players; phones told TV left/returned | tested (simulator) |
| Name/colour change from the phone (sanitised) | tested (simulator + headless Chrome) |
| TV event (haptic) reaches only the targeted phone | tested (simulator). Real vibration: needs manual test by me (Android) |
| Code collision → TV picks another code | tested (simulator) |
| Closing a room (by TV or admin) notifies phones; TV opens a fresh room after an admin close | tested (simulator + headless Chrome) |
| Portrait → "Turn your phone sideways" prompt | tested (headless Chrome, portrait viewport) |
| Touch steering; automatic switch when sensors are missing | tested (headless Chrome: switched to touch with an explanation) |
| Tilt maths (both landscape directions, tilted back, flat) | tested (unit tests) |
| iPhone: tilt auto-centres when the game starts and whenever the phone is turned to landscape (setting, on by default on iOS) | tested (headless Chrome posing as an iPhone, with simulated sensor readings); on a real iPhone: **needs manual test by me** |
| Tilt steering on Android Chrome | **needs manual test by me** |
| Tilt + permission flow on iOS Safari (allow and deny) | **needs manual test by me** |
| Screen stays awake (Wake Lock) | **needs manual test by me** |
| Settings saved in localStorage (mode, sensitivity, dead zone, auto-accelerate, vibration) | tested indirectly (headless Chrome rejoin kept the name); real phone: needs manual test by me |
| Daily-limit message | tested partly: message text and the `/api/health` path checked; a real limit hit can't be produced on purpose without using up a day's quota |
| Budget: ≤ 50 msg/s during a 4-player race, ≥ 10 h/day | tested (simulator, 6 min realistic: 24.6 msg/s = 21.1 h; 5 min worst case: 42.4 msg/s = 12.6 h). On the deployed site with real phones: **needs manual test by me** |
| Admin: login works, wrong password rejected, rate-limited after 5 failures | tested (curl + headless Chrome; HttpOnly + Secure cookie checked) |
| Admin: numbers match the simulator / TV overlay | tested (22,130 msgs, 0.18 h racing, 2 races, matching the runs) |
| Admin: numbers roughly match the Cloudflare dashboard | **needs manual test by me** (after deploying) |
| Admin: close room works; changed rates apply to new rooms only | tested (headless Chrome: old room kept 10 Hz, new room got 8 Hz) |
| Deployed on Cloudflare, phone on mobile data with TV on Wi-Fi | **needs manual test by me** (needs your Cloudflare account; see docs/DEPLOY.md) |
| Input latency over real networks (Wi-Fi and mobile data) | **needs manual test by me**. The phone shows the round trip in its top bar; the admin page shows the room average. Locally: ~5.6 ms (no real network) |

## Phase 2 (race)

| Test | Status |
|---|---|
| Start with 1 human + 3 CPU; 2 + 2; 3 + 1 (minimap and standings in the 4th quarter); 4 humans | tested (headless Chrome with simulated phones: all four layouts render, no errors) |
| 2-player side-by-side and stacked layouts | tested (unit test of the layout maths); stacked visually: needs manual test by me |
| CPU racers finish 3 laps on easy/normal/hard without getting stuck; harder is faster | tested (unit tests: headless races, ≤ 1 respawn) |
| Laps, checkpoints in order, positions, finish times, best lap | tested (unit tests + headless Chrome results screen) |
| Race ends 20 s after the first finisher even if a human never finishes | tested (unit test) |
| Disconnect mid-race → "CPU driving" on that screen; reconnect → control back | tested (headless Chrome: phones killed mid-race, then rejoined) |
| Rematch (Enter) and back to lobby | tested (headless Chrome) |
| Each player gets a different kart colour | tested (headless Chrome: two phones asking for the same colour got different ones) |
| Collisions: head-on bounce (no passing through), rear-end push, side hit on the rear spins the victim, glancing wall hit keeps speed and turns along the wall, head-on wall hit stops the kart, 4-kart start pile-up never stays overlapped | tested (unit tests in `test/physics.test.js`); how it feels: needs manual test by me |
| Grip: sideways knocks die out fast on asphalt, slower on grass | tested (unit test) |
| Turning never makes a car faster than driving straight; holding a turn costs speed | tested (unit test; with the faster cars: straight 140 km/h, full lock ~118 km/h, never above straight) |
| Drift: rear swings out of the turn, nose points into it, keeps most speed, sparks blue → orange → purple, boost on release, both directions | tested (unit test + rendered sequence) |
| Wider roads (15 m instead of 12 m): corners and straights still meet flush | tested (top-down contact sheet of every join) |
| Drift sparks and mini-turbo | tested visually (screenshot shows sparks); feel: needs manual test by me |
| Kart faces the right way, chase camera, HUD readable | tested (screenshots) |
| FPS with 4 viewports on a typical laptop | **needs manual test by me**: press `D` during a 4-player race and read the FPS. Headless Chrome here uses software rendering, so its FPS means nothing. If it's under 60, press `[` to lower the render scale. |
| Steering feels smooth at 10 Hz; buttons react instantly | network side tested; feel in a real race: **needs manual test by me** |
| Phone shows countdown, position, lap, finish place | tested partly (events reach phones in protocol tests); on a real phone: needs manual test by me |

| Track pieces line up: corners meet straights square-on with continuous kerbs (the pack's 15°-segment corners are wrapped onto true 26 m arcs) | tested (unit tests in `test/track-pieces.test.js`; top-down contact sheets of every join on all three tracks) |
| Props face the right way: grandstand seats, pit garage doors, marshal huts, media tower, timing screen face the track; distance boards face oncoming cars; start-area props stay on the start straight | tested (renders from behind and in front of each prop) |

## Power-ups and drift switching

Unit tests in `test/items.test.js` and `test/physics.test.js`; browser tests used headless Chrome with a real phone page and the TV page through the local Worker.

| Test | Status |
|---|---|
| 1. One player drives through a box, waits out the roll, and uses each of the 8 items; each has its effect (boost speeds up, banana/oil land behind, rocket aims at the car one place ahead, bomb lands ahead, shield/magnet/star timers start) | tested (unit test, all 8 items) |
| …the same through the real network path: phone page shows rolling → item (icon + name), the ITEM tap reaches the TV and uses it, the button goes grey | tested (headless Chrome phone page + TV page over the local Worker) |
| 2. Two cars reach the same box in the same step: exactly one gets it (the closer one); the box is gone until it respawns 3 s later; a car already holding an item gets nothing | tested (unit test) |
| 3. Rocket homes in on the car one place ahead, in another lane, and spins it out once; leader's rocket (no target) flies on and expires without hitting its owner | tested (unit tests + headless Chrome: target spun out) |
| 4. Shield blocks one rocket and one bomb, then pops; the next hit lands | tested (unit test) |
| 5. Banana: spin-out, banana used up. Oil: slip (no spin), one hit per pass, oil stays until it dries up | tested (unit test) |
| 6. Star blocks rocket, bomb, banana and oil; ramming a car with the star spins it out once | tested (unit test) |
| 7. Player disconnects while their rocket flies: it keeps going and lands exactly once | tested (unit test with the race logic's CPU take-over) |
| 8. Four players using items constantly for 60 s: no double hits, no growing pile of objects, physics stays finite | tested (unit test); in the browser: 20 s of 4 cars spamming items, no errors, heap didn't grow, objects cleaned up |
| 9. A dropped player's item is kept and used by the CPU; a returning player can use items straight away; a reloaded phone page shows the item it holds | tested (unit test + headless Chrome: phone reloaded mid-race, button showed "Shield") |
| 10. After every effect expires: all timers 0, no active effect, cars back up to normal speed | tested (unit test) |
| Item distribution: leader never gets rocket/star/bomb, last place gets them ~half the time, no strong repeats | tested (unit test, 4000 rolls per place) |
| Magnet: coins fly visibly to the car over several frames | tested (unit test) |
| Full races with items on all three tracks still finish; CPUs pick up and use items | tested (unit test) |
| Relay check: unknown button bits dropped, steering clamped, ITEM bit only while racing | tested by reading the code; not separately unit-tested (the Worker has no unit tests) |
| Item visuals: boxes (rainbow, floating, spinning, glow, shrink on pickup, pop back), coins, banana, oil, rocket + trail, bomb + blinking fuse, explosion, shield bubble, star colours, magnet ring, boost trail + wider camera | tested (screenshots in headless Chrome) |
| CPU cost per frame of items + effects with 4 players | tested: race logic 0.17 ms per physics step, item visuals 0.13 ms, particles 0.09 ms per frame (headless Chrome). **Real FPS on the TV computer: needs manual test by me** (press `D`) |
| Sounds play, aren't too loud, don't pile up | code checked (voice cap, per-sound gap, compressor); **listening: needs manual test by me** (headless Chrome has no speakers) |
| Phone ITEM button on real phones (size, thumb reach, vibration) | **needs manual test by me** |
| Drift switch: steering the other way while holding DRIFT swaps sides; charge kept; driftSide eases through the middle (no snap); body turns ≤ 0.05 rad per frame; keeps ≥ 80 % speed; at most one switch per 0.4 s when wiggling; release pays the boost | tested (unit test, both directions) |
| Drift switch from the phone: touch-steer left + DRIFT, then steer right: TV switches sides; phone shows ◀◀ DRIFT then DRIFT ▶▶ in the mini-turbo colour; sparks on the outside wheel, skid marks, smoke | tested (headless Chrome phone page; screenshots) |
| How drifting and switching feel | **needs manual test by me** |
| Phones that send nothing for 7 s (tilt held still inside the dead zone) were being dropped as "stale" | **bug found and fixed**: the room read the heartbeat time with the wrong API. Tested: a browser phone stayed connected for 40 s without input (before the fix it was dropped every ~7.5 s) |
| Boost overshoot: boosts pushed cars past the boost top speed (to ~180 km/h) | **bug found and fixed**: boosts now stop at the boost top speed (166 km/h since the speed-up) |

## Tracks 4–6 (Autumn Woods, Volcano Ridge, Lagoon Coast)

| Test | Status |
|---|---|
| Each closes exactly (closure < 1 mm), other parts of the track ≥ 53 m away, corners ≥ 26 m radius | tested (`test/race.test.js` + track check script) |
| CPUs finish 3 laps on easy/normal/hard with no respawns; items work (CPUs pick up and use them) | tested (headless races: Woods 150/131/115 s, Volcano 139/129/111 s, Lagoon 141/126/115 s) |
| Every corner and straight joins flush | tested (top-down contact sheets of every join) |
| Look: autumn trees, dark rock island in a lava sea, sand island in the sea | tested (screenshots in headless Chrome) |
| Results are saved for the new tracks (lengths in `TRACK_INFO`) | tested (unit test checks the lengths match) |

## Faster cars (top speed 108 → 133 km/h)

| Test | Status |
|---|---|
| Top speed 37 m/s, acceleration 20 m/s², boost 46 m/s; turning still never faster than straight | tested (unit tests + speed script) |
| CPUs still finish every track on every difficulty without respawns; races 5–13 % shorter (more on long straights) | tested (headless races) |
| Feel on a real TV with phones | **needs manual test by me** |

## Saved results

| Test | Status |
|---|---|
| Room's checks: unknown track, bad lap count, impossible race/lap times, race longer than the room saw, duplicate/invalid slots, no humans, no race → refused; names/colours taken from the room, CPU names fixed | tested (unit tests in `test/results.test.js`) |
| Real simulated races on all three tracks pass the checks (no false rejections) | tested (unit test) |
| Track lengths used by the checks match the real tracks | tested (unit test) |
| Race ends → TV sends results → room checks → stored → TV shows "Saved ✓" with record / personal best badges → phone flashes the record | tested (headless Chrome TV + phone page over the local Worker; 2 races incl. a rematch) |
| A second save for the same race is refused | tested (headless Chrome: forged extra message after the save was not stored; admin list showed 2 races) |
| `/results` page: track tabs, best laps, fastest races by lap count, recent races with CPUs and DNFs | tested (headless Chrome, screenshot) |
| Admin: saved races listed; delete removes a race | tested (curl with an admin login) |
| On the deployed site | **needs manual test by me**: finish a race, then open `/results` |

## Sound, minimaps, Grand Prix, car types, catch-up, ghosts, weather, intro, podium

| Test | Status |
|---|---|
| Car types: Speed fastest on a straight; Grip turns tightest and slides least; unknown types fall back to Balanced | tested (unit test) |
| Car picked on the phone reaches the room and the race; shown on the TV lobby card and in the race view | tested (headless Chrome phone page: picked Speed, race used its stats) |
| Catch-up: only humans far behind get up to +8 %; off by default | tested (unit test) |
| Cup results: refused unless the cup's tracks were the last races saved in that room and points add up; never more than 10 per race | tested (unit test) |
| Grand Prix in the browser: 3 races (Classic Cup), points and standings after each, winner screen, cup saved and listed on `/results` | tested (headless Chrome) |
| Ghost recording: a real recorded lap passes the server check; wrong time, missing samples, teleporting, off-track and wrong track are refused | tested (unit test) |
| Ghost end to end: race → "New ghost saved" → next race shows the ghost car and the "Record lap" message → `/results` draws the record lap | tested (headless Chrome) |
| Minimap + lap time + best lap in every view | tested (screenshots) |
| Intro fly-over before the countdown (race clock waits), title with track, cup race and weather | tested (screenshots) |
| Podium with the top three after a race, confetti, results card on the right | tested (screenshots) |
| Night (floodlight poles every ~38 m with real spotlights on the poles nearest each view, beams, glowing heads; no car lights), Sunset, Rain (streaks, less grip) | tested (screenshots); rain grip uses the same grip code as the car types (unit tested) |
| Track details: falling leaves (Autumn Woods), lava bubbles (Volcano Ridge), sailing boats (Lagoon Coast) | built and running without errors; tiny on screen in headless Chrome, so **look at them on the real TV** |
| Sounds and engine hum | **needs manual test by me** (headless Chrome has no speakers): countdown, GO, finish, item pickups, boosts, hits, explosions, engines |
| FPS with night headlights (4 spotlights) and rain on the real TV computer | **needs manual test by me** (press `D`) |

## Harder CPUs

| Test | Status |
|---|---|
| Each level is faster than the one below (easy < normal < hard < expert) | tested (unit test) |
| All four levels finish 3 laps on all six tracks; respawns ≤ 1 (from item hits) | tested (headless races; Meadow winner: easy 104 s, normal 83 s, hard 69 s, expert 64 s; hard used to be 86 s) |
| How beatable Hard and Expert feel with real players | **needs manual test by me** |

## Admin: race settings per room

| Test | Status |
|---|---|
| The TV reports its lobby settings to its room; the admin page shows them for each live room | tested (headless Chrome TV + admin page) |
| Admin changes mode, CPU level and weather → the TV's lobby switches at once, shows a notice, and the Settings button summary updates | tested (headless Chrome) |
| Unknown settings or values are dropped (shared `cleanGameOpts`) | tested by reading the code |
| Admin "Start race" (lobby, TV connected, players present) starts the race on that TV | tested (headless Chrome TV + admin page) |
| Admin "Kick": the phone is told and disconnected (no automatic reconnect), the slot is freed; the player can join again with Join | tested (headless Chrome phone page) |
| During a race the change applies from the next race | by design (the race already started with its settings); **check on the real site** |

## Car looks, Leave button, time trial, new items, City Circuit and Snow Peak

| Test | Status |
|---|---|
| Each car type has its own model: Balanced = high-nose, Speed = ground-effect, Grip = wedge-airbox racer (all CC0, same pack); paint in the player's colour, wheels spin and steer | tested (podium screenshot) |
| Phone settings → Leave room: the room frees the place at once, the phone stops reconnecting and shows the join form | built; covered by the same room code path as Kick (tested). **Try it on a phone** |
| Time trial: only players race (CPU karts out of the simulation and hidden), items off, ghost on, results saved as "trial" | tested (unit test) |
| Turbo ×3: three boosts, one per tap; Snowball: flies straight, bounces once, freezes the car it hits; shield blocks it | tested (unit tests) |
| City Circuit (707 m) and Snow Peak (936 m, 8 % less grip): close exactly, joins flush, CPUs finish on all levels | tested (unit tests, top-down join sheets, headless races) |
| City at night: windows light up; Snow Peak: snowfall | tested (screenshots) |

## Later phases

| Test | Status |
|---|---|
| Menus, more tracks and karts | not built yet (Phase 4) |

## Arcology city and new victory podium

| Item | Status |
|---|---|
| City Circuit towers built from the Arcology pack (19 CC0 models): stacked sections, kept clear of the track, facing it | tested (browser screenshots, day and night, 2 players) |
| City at night: tower windows and glow strips light up, and switch back for the next day race | tested (screenshots; materials restored in `dispose`) |
| New podium: stage with spotlights, turntable for the winner, trophy, big screen with the winner's name, confetti and fireworks, framed beside the results card | tested (browser screenshot, no console errors) |
| Frame rate on City Circuit with 4 players on a real TV computer | needs manual test by you |

## CPUs off

| Item | Status |
|---|---|
| Lobby CPU setting "Off (players only)": only the players race, CPU cars are gone, items stay on, places count only players | tested (unit test; browser race with 2 simulated phones: 2 karts, items on, no errors) |
| Also in the admin room settings; cup standings list only the players; results page shows "no CPUs" | tested (shared option list; code check) |

## Custom cup

| Item | Status |
|---|---|
| Settings → Mode → "Custom cup": a race list opens; add (up to 16), remove, move up/down, change track, shuffle, all tracks; repeats allowed; saved on the TV | tested (browser: built a list, reordered, removed; checked the saved list) |
| Races are played in the list order; intro shows "Custom Cup · Race N of M" | tested (browser: started a 2-race cup, checked race 1 and race 2 tracks) |
| Admin room settings: "Custom cup races" field (track ids, comma separated) reaches the TV | tested (browser: admin API changed the list, TV and admin form showed it) |
| Cup result saved only if the saved races match the chosen list and the points add up | tested (unit test) |
| Playing a full custom cup to the end with real phones | needs manual test by you |

## Admin: rooms show up fast, live TV status, races popup

| Item | Status |
|---|---|
| A new room appears on the admin page straight away (the room reports when its TV connects; the page refreshes every 10 s) | tested (browser: room listed 0 s after the TV connected) |
| "TV connected/disconnected" and the players are asked from each room on every refresh, so they are never stale; rooms that are gone drop off | tested (browser: TV reload stays "connected", closing the TV tab shows "disconnected" within 2 s, joins show at once) |
| Admin "🏁 Races" button opens the same race-list popup as the TV (add, remove, reorder, shuffle, all tracks); Done + Apply sends it to the TV and sets Mode to Custom cup | tested (browser: edited a list, applied, TV got the list) |
| Admin page on the live site with several rooms open | needs manual test by you |

## Lobby layout

| Item | Status |
|---|---|
| Lobby bar: Start button (with players/races line), Track/Races, Laps, CPU, Items, More settings in one fixed row; long setting summaries are cut with "…" instead of wrapping | tested (screenshots at 1024×640, 1280×720, 1920×1080, single race and custom cup) |
| Settings and race list open in the middle of the screen over a dimmed lobby, never on top of the controls | tested (screenshots at the same sizes) |
| Lobby on your real TV | needs manual test by you |

## New lobby design (starting grid)

| Item | Status |
|---|---|
| Asphalt lobby: pit board (QR, room code, address), four painted grid boxes staggered behind a checkered start line, race-control card (track, laps, CPU racers, items, more settings, start) | tested (screenshots at 1024×640, 1280×720, 1920×1080; empty, 3 players joined, custom cup, both popups) |
| Joined players fill their grid box with their colour; live steering and button checks still shown | tested (screenshot with 3 simulated phones) |
| Everything still works: custom cup list, admin settings, CPUs off, start race | tested (browser lobby tests, unit tests) |
| Look on your real TV | needs manual test by you |
| Custom cup: the race card lists the races in order (long lists end with "and N more") and has an "Edit races" button that opens the list | tested (browser: button opens the race list; screenshots) |

## Phone and results page in the track look; taken colours

| Item | Status |
|---|---|
| Phone join screen, controller, settings and messages use the lobby's look (asphalt, road paint, amber, Saira) | tested (screenshots on a 390×844 phone, portrait and landscape) |
| Taken colours: the join screen asks the room every 4 s; after joining the room sends updates on every join, leave, kick and colour change. A taken colour is crossed out with the owner's name and can't be picked | tested (browser phone with 2 simulated phones: both colours crossed out, click ignored, settings sheet shows them too) |
| If your saved colour is taken, the phone switches to the first free one and says who has it | tested (same test: "Green is taken by Bot 1") |
| The room refuses a colour change to a taken colour (keeps the old colour) | tested (code check; network tests pass) |
| Results page in the same look | tested (screenshot) |
| On real phones (iPhone and Android) | needs manual test by you |
| Lobby fits browser windows that are wider than a TV (100 % zoom on laptops): text size follows the window height too; cards scroll inside if ever needed | tested (measured and screenshotted at 1920×940, 1536×730, 1440×780, 1366×650, 1280×600: nothing past the bottom) |
| Lobby for projectors: light background, dark markings and text, dark cards with white text, outlined player numbers | tested (screenshots at 1280×720 and 1920×1080, empty and with players) |
| Lobby on your projector | needs manual test by you |
| Phone: no double-tap or pinch zoom (touch-action on every element, plus a guard for iPhones, which ignore user-scalable=no); name box still editable | tested (browser phone: touch settings checked, double taps leave zoom at 1, join and buttons still work) |
| Double-tap zoom gone on a real iPhone and Android phone | needs manual test by you |

## Tilt centring

| Item | Status |
|---|---|
| Centre is only taken when the phone has been steady for 0.5 s (all readings within 4°), as the middle reading; never from a single reading | tested (unit test; browser phone with simulated sensor: steady angle taken exactly) |
| Every race: tilt re-centres during the countdown (setting "Centre tilt at the start of every race", on by default) | tested (browser: steady phone through countdown → centred on it) |
| A wobbling phone during the countdown keeps the old centre | tested (browser: ±14° noise → centre unchanged) |
| Centre button uses the same steady check ("Hold still to centre" if it can't) | tested (browser) |
| Readings either side of ±180° are smoothed and centred correctly; turning the phone clears old readings | tested (unit test) |
| Tilt feel on real iPhone and Android phones | needs manual test by you |

## Phone always sideways, Home Screen app

| Item | Status |
|---|---|
| When the phone shows portrait while the controller is up (iPhone rotation lock, or turned too far while steering), the controller is turned to stay sideways; safe areas follow the turn | tested (browser phone in portrait: page turned, screenshot) |
| Tilt steering gives exactly the same result turned or in real landscape | tested (browser: same lean → wheel 34.4° both ways) |
| Touch steering works while turned (left/right follow the turned layout) | tested (code check of the maths; browser layout check) |
| Holding the phone the other way round flips the turned layout | needs manual test by you (needs a real motion sensor) |
| Home Screen app: manifest (full screen, landscape), icon, iPhone meta tags; tip on the join screen in iPhone Safari | tested (files served by the Worker; tip logic code check) |
| Add to Home Screen on a real iPhone opens full screen | needs manual test by you |
| Steering switch (Tilt / Touch) in the phone's top bar next to the ping; stays in step with the settings sheet | tested (browser phone at 844×390 and 667×375: switch both ways, label and settings follow) |
| Lobby: smaller QR code for the results page in the grid's free corner (next to box 4); race card and Start button stay fully visible | tested (screenshots at 1280×600 to 1920×1080, empty, custom cup and with 3 players) |
| Results QR moved to its own small board under the join board (left column); fits without overlap | tested (measured at 8 window sizes from 1024×640 to 1920×1080) |
| Phone top bar: 🏆 button opens Results and records in a new tab (the controller tab stays open) | tested (browser phone: link and size checked at 844×390 and 667×375) |
| Phone settings: scroll inside the sheet on short screens (Safari with its bars, turned portrait); title and Done stay at the top; tapping outside closes | tested (browser phone at 740×300 and 390×700: scrolls to Leave room, top Done closes) |
| Settings scrolling on a real iPhone in Safari (not full screen) | needs manual test by you |

## No pausing from phones; any steering rate

| Item | Status |
|---|---|
| Phones can't pause: the phone has no pause button and the TV ignores a pause from a phone; the host still pauses with `P` on the TV | tested (browser: no button on the phone, P on the TV pauses) |
| Admin "Steering Hz": any number from 0.5 to 50, one decimal (was 2–10 whole numbers); hours/day estimate updates | tested (unit test; browser: saved 23.5) |
| Phones keep to the exact rate on average, e.g. 23.5 Hz really sends ~23.5 messages/s (was rounded to 16.7 by the 20 ms tick) | tested (unit test; browser phone measured 23.3/s) |
| Podium and results stay up 20 s no matter what (RACE.podiumHold): TV buttons disabled with a countdown, Enter/Esc, phone DRIFT/BRAKE, rematch/next/lobby all ignored until then; phones show "Podium time! Next in N s" | tested (browser: every way of leaving tried at 2 s, still on the podium; buttons came back at 20 s and Enter started the rematch) |

## Gameplay, graphics and performance upgrade

Drawing work for one frame with 4 players at 1920×1080, measured in headless Chrome:

| Track | Draw calls before → after | Triangles before → after |
|---|---|---|
| Meadow, day | 619 → 309 | 1.41 M → 0.60 M |
| City, day | 1130 → 532 | 3.84 M → 2.20 M |
| Woods, day | 627 → 327 | 1.52 M → 0.68 M |
| Snow, day | 684 → 390 | 1.62 M → 0.69 M |
| City, night | 1393 → 632 | 3.83 M → 2.17 M |

| Item | Status |
|---|---|
| Frames per second, live site on a real computer (AMD Radeon 860M, 75 Hz screen), City, 4 players | tested: 75 steady for 20 s by day at 1024×768 and for 10 s at night at 1.75 M pixels; worst frame 22 ms |
| The very first run after the update on that computer | about 25 frames/s for the 10 s measured, with one 0.96 s hitch; did not come back in later runs. Cause not confirmed (likely first-time shader preparation) |
| Frames per second on your TV computer, full screen | needs manual test by you |
| JavaScript time per frame, City night, 4 players, same script before and after | tested (12.1 → 7.3 ms on the slow test machine; City day about the same, 10.3 → 9.2 ms, within noise) |
| Rematches no longer leak (was +4 geometries each) | tested (6 rematches on 5 tracks: count stays the same) |
| Three-race cup with one real phone page and three simulated phones: loading screen, races, podium hold, next race, back to lobby, start again; one WebGL context throughout; no console errors | tested (browser; races fast-forwarded) |
| All 8 tracks, day/sunset/night/rain, 1–4 players | tested visually (screenshots, not every combination) |
| Turbo ×3: three taps, phone button follows each one | tested (browser phone; before, the button went dead after the first tap until the next broadcast) |
| Quick ITEM taps between two frames are not lost | tested (browser phone on a very slow TV page) |
| Drift side switch without releasing DRIFT, sooner with full lock, charge kept, boost on release | tested (unit tests; browser phone and TV) |
| Auto graphics lowers the resolution when that helps, undoes a step that doesn't, and raises it again | tested (simulated frame rates) |
| Look, feel, vibration, camera shake, sound level | **needs manual test by you** |

## Race countdown, reset car, tutorial, pause menu and other fixes

Tested with a real TV page, one real phone page and three simulated phones in headless Chrome (`Ana` is the phone page), plus unit tests. Real phones and the TV itself still need your eyes.

| Item | Status |
|---|---|
| "RACE ENDS IN 20" on the TV from the first finisher; same number on the phones, both from the race clock; starts once, a second finisher doesn't restart it, stands still while paused, race closes at 0 | tested (unit test; browser: TV and phone at most 1 apart while the test computer ran slowly, equal otherwise) |
| No Results button on the phone during a race; afterwards it opens over the controller, no new tab, phone stays connected | tested (browser) |
| Network numbers hidden in the lobby, shown on the cards and in the overlay with `D` | tested (browser) |
| Tutorial: 5 s on the TV and on new players' phones, buttons stay free, not shown again after a rematch or a phone reload | tested (browser) |
| Podium: name boards clear of all text on the big screen, 12-letter names | tested (measured over 48 s of camera movement at 8 window sizes from 900×900 to 3840×2160: at least 30 px apart) |
| Reset car: needs a 0.8 s hold; never gains ground, never lands within 6.5 m of another car, 6 s cooldown, not while spun out or frozen | tested (unit tests; browser) |
| Really stuck (GAS held, under 5 m in 2.5 s): warning with a countdown, then reset by itself; waiting, braking and driving don't trigger it | tested (unit tests; browser) |
| Race HUD hidden in every view during the fly-over, fades in with 3-2-1 | tested (browser) |
| "3 laps" on a dark backing | tested visually on Snow Peak (the brightest track) |
| Pause menu with Esc or P: resume, restart (same grid), sound, lobby, each risky choice asks first; race clock and cars stand still; phones say Paused; no browser popup | tested (browser) |
| Phone top bar fits at 568×320, 667×375 and in portrait | tested (browser) |
| Feel of all of this on real phones, countdown sound level | **needs manual test by you** |

## New karts, podium ceremony and results

| Item | Status |
|---|---|
| Six kart files: all parts near and far, wheels on the ground, size within the collision shape, under 30,000 triangles and 750 KB, pictures present | tested (unit tests) |
| Kart and colour chosen on the phone appear in the lobby, race, podium and results; kept after changing them in settings | tested (browser, 4 phone pages; race and podium in screenshots) |
| Driving unchanged | tested (physics files not touched; all physics and race tests pass) |
| Ceremony: 3rd, 2nd, 1st land in order, trophies, WINNER screen, results card slides in | tested (stills of the running ceremony with 2, 3 and 4 players) |
| Nothing overlaps or is cut: trophy and screen, stage and card, text in the card, 12-letter names | tested (measured at 8 window sizes from 900×900 to 3840×2160) |
| Race again, return to lobby, next cup race; podium still can't be skipped for 20 s | tested (browser) |
| No memory growth over rematches and a three-race cup; one WebGL context | tested (browser) |
| Drawing cost, City, 4 players: 499 draw calls, 2.29 M triangles (before the new karts 532 and 2.20 M) | measured |
| Look and feel on your TV and phones | **needs manual test by you** |

## TV test page (`/test`)

Open `/test` on a TV to see whether it can run the game and how fast. It runs six short real races (CPU drivers, nothing
is sent or saved) and shows frames per second, the slowest frames, the full work of one frame and the part that is code.
It has its own build (`vite.tvtest.config.js`) for browsers back to about 2017; the game's files are not affected.

- Tested (automated): full run in Chrome 79 and in the current Chrome, both with software graphics; the "no WebGL 2" result in Chrome 70 and 79; the verdict texts (unit tests).
- Needs manual test by you: a real TV. Speeds measured there are the point of the page.

## Admin page (rebuilt)

All tested in headless Chrome with a TV page, a phone page and a simulated phone (38 checks), unless noted:
login needed for every call; live view of players, positions, lap and clock; every race setting reaches the TV and TV changes
show on the page; custom cup; time left after the winner (10 to 60 s); edit a player's name, colour, kart and handling (a taken
colour is refused); message on the TV; lock room (new phones refused, join screen says so); connection settings per room;
start, pause, resume, restart, reset a kart, next race, end race; the podium still stays 20 s; remove player; close room; new
rooms with chosen starting settings; no sideways scrolling at 390 px.

- Needs manual test by you: the page on your own phone while a real race runs.

## Lobby (3D garage)

- Tested (headless Chrome, software graphics): karts drive in when players join and out when they leave; six window sizes from 900x1000 to 2560x1080; custom cup; settings popup; two races and back with one WebGL context; Low graphics; the plain lobby on a computer without 3D.
- Needs manual test by you: the look on the projector, and scanning both codes from the sofa.

## Karts that drive differently

- Tested (unit tests and simulation): every ability; clean race times per kart; 384 simulated races with items (see `docs/KARTS.md`). Tested in headless Chrome: picking a kart on the phone shows its bars and ability, and the TV races with it.
- Needs manual test by you: how each kart feels with real players. The balance was measured with computer drivers.

## Direct connection (WebRTC)

- Tested (unit tests): lost packets, short presses, switch-over, checking of input. Tested (headless Chrome, TV and phones on one computer): connects; a phone without WebRTC plays through the room; link silent or closed in mid-race and back; no input through the room in a running race; off switch; phone and TV reload.
- Needs manual test by you: real phones on your Wi-Fi (iPhone and Android), and a phone on mobile data. The phone shows "direct" next to its delay when it works.
