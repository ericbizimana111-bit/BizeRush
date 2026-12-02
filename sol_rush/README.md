# SOL RUSH — Grand Prix

## Native C++ edition

The default desktop build is now the native C++/raylib game. It keeps the SOL
RUSH racing concept, twelve level names and layouts, the existing three car
models, rival drivers, nitro, drifting, keyboard controls, and a dark motorsport
interface.

### Build and run

Requirements: CMake 3.20+, a C++17 compiler, raylib 5.0 or later, and GLFW.
On Ubuntu, install them with `sudo apt install libraylib-dev libglfw3-dev`.

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release
ctest --test-dir build --output-on-failure
```

Run `build/sol_rush` on single-configuration generators, or
`build/Release/sol_rush.exe` with Visual Studio on Windows. On Windows,
install raylib and GLFW development libraries first, then double-click
`play.bat` to configure, build, and launch the native version.

### Native controls

| Action | Key |
|---|---|
| Steer | ← → or A D |
| Gas | ↑ or W |
| Brake | ↓ or S |
| Drift | SPACE |
| Nitro | LEFT SHIFT or N |
| Change camera | C |
| Recover car | R |
| Pause / back | P or Esc |
| Navigate menus | Arrow keys / WASD, Enter |

The native port focuses on the core race loop and renderer. Career saves,
weapons, synthesized audio, controller/serial support, ghost races, and the
full browser HUD/settings are not part of this native build yet. The previous
browser edition remains available through `play_browser.bat`.

## Previous browser edition

The browser version remains in the project as a fallback while native feature
parity is developed. Its original controls, menus, gameplay systems, and
developer test instructions are documented below.

A realistic, Forza-inspired racer that runs in the browser: twelve levels, each a
different place and a harder race, always **you against two rivals**, with nitro
bottles, drifting that charges your boost, a rare special speed power-up, and
**roof-mounted miniguns**: drive through a weapon crate and the gun fires by itself
at the car ahead until it explodes.

## How to play

**Double-click `play_browser.bat`.** It starts a small local web server (needs Python,
which you already have) and opens the game in your browser at
http://localhost:8765. Keep the black window open while you play; close it to stop.

(You can't just double-click `index.html` for this game: browsers refuse to load
3D model files from `file://`. `play_browser.bat` solves that.)

### Controls
| | Keyboard | Touch |
|---|---|---|
| Steer | ← → or A D | ◀ ▶ |
| Gas | ↑ or W | automatic |
| Brake / reverse | ↓ or S | BRAKE |
| Drift (tap while turning) | SPACE | tap BRAKE while turning |
| Nitro (press again as the ring closes = PERFECT → HYPER) | SHIFT or N | NITRO |
| Reset car to the track | R | pause menu |
| Camera (far / near / bumper) | C | — |
| Radio: next race track / off | M | — |
| Pause | P or Esc | ❚❚ |

**Settings → Keyboard gas: AUTOMATIC** brings back the old arcade layout (auto-gas, ↑ = nitro).
Menus also work from the keyboard: arrows / WASD move, Enter selects, Esc goes back.

**Settings → Keyboard** lets you rebind each driving/action key. Activate a binding,
then press an unused key; Esc cancels. Esc always remains available for menu/back
and pause; the additional pause key is rebindable. **Settings → Accessibility**
includes high contrast, reduced motion, and larger interface text. These preferences
are saved with your career.

The **first time** you press START, a short interactive tutorial shows the controls for the
device you're using and waits for you to try each one (steer, gas, brake, drift, nitro,
pickups, pause). Replay it from the main menu (HOW TO PLAY) or Settings.

### Game controller (Xbox, PlayStation, Switch Pro, generic USB / Bluetooth pads)
Plug in or pair the controller, then **press any button** (browsers only reveal a
controller after a button press). A chip in the top-right of the menus shows it.
The whole game can be played on the controller alone.

| Driving | Button (Xbox names; PlayStation labels shown in-game) |
|---|---|
| Steer (analog: small push = small turn) | Left stick ← → (D-pad ← → also works) |
| Gas (analog) | RT, or left stick ↑ |
| Brake / reverse (analog) | LT, or left stick ↓ |
| **Nitro**, press again as the ring closes = PERFECT | **A / ✕** (or RB, D-pad ↑) |
| **Drift** (tap while turning) | **X / □** (or LB, D-pad ↓) |
| Change camera | Y |
| Look around | Right stick (↑ ↓ raises / lowers the camera) |
| Look back (hold) | B or click the right stick |
| Pause | ☰ Menu / START (or View / SELECT) |

| Menus | Button |
|---|---|
| Move highlight | D-pad or left stick (hold to scroll) |
| Select | A |
| Back / close / resume | B |
| Switch car in garage | LB / RB |
| Start (title), resume (pause) | ☰ Menu / START |
| Spin the showroom car | Right stick |
| Skip the tutorial | B |

**Settings → Controller gas:** `RT TRIGGER` (default) = hold RT to accelerate;
`AUTOMATIC` = arcade auto-gas like the keyboard. Also: vibration on/off and stick
dead zone (10–25 %, raise it if your stick drifts).

**More than one controller:** the first one is Player 1. Another controller
takes over by pressing A or START in a menu or the pause screen (not mid-race).
If Player 1's controller disconnects mid-race, the race **pauses**. Reconnect it
and press START, or carry on with the keyboard.

### Home-made USB joystick (Arduino, e.g. the BENAX twin-stick)
An Arduino Uno joystick shows up as a **COM port**, not as a game controller, so
the game reads it with Web Serial. That needs **Chrome or Edge**; `play_browser.bat` opens one of them.
1. Plug the joystick in, start `play_browser.bat`, and click **🕹 CONNECT USB JOYSTICK** on the title
   screen (or Settings → USB joystick). Pick **Arduino Uno (COMx)** in the box that pops up.
2. The first time, **JOYSTICK SETUP** asks you to push each stick and click each one.
   That teaches the game your wiring, so sticks mounted sideways or upside-down are fine.
   It's saved: next time the joystick reconnects by itself, even after unplugging.

| Twin-stick joystick | Driving | Menus |
|---|---|---|
| Left stick | steer (↑ gas, ↓ brake also work) | move the highlight |
| Right stick ↑ / ↓ | gas / brake-reverse (analog) | — |
| Right stick → | change camera | — |
| Right stick ← | look back | back |
| Left click | drift (tap while turning) | select |
| Right click | nitro | select |
| Both clicks together | pause / resume | start / resume |

If the board stops sending mid-race, the sticks are centred at once (the car never keeps a stale
steer or gas) and the game reopens the port by itself.
If it says *"sends no data"*, the board's sketch doesn't print the stick values:
upload `../tools/benax_joystick/benax_joystick.ino` with the Arduino IDE (wiring is in
the file). If it says *"port is busy"*, close the Arduino IDE's Serial Monitor.

Browsers don't count a controller button as a "user gesture", so if you start
with the controller only, the game may ask you to press a key or click once to
turn the sound on.
Sand and grass beside the road are slow — stay on the asphalt (the red/white kerbs count as track).

## Weapons and wrecks
* **Weapon crates** (orange, "ARMED") sit on the road. Drive through one and a minigun pops up
  on your roof. It aims and fires **by itself** at the closest car in the arc in front of you
  (red LOCKED reticle) for 9 seconds / 80 rounds.
* Every car has **armour** (bar under the radar; rivals show theirs under the name tag). Hurt
  cars smoke, badly hurt cars burn. At zero the car **explodes** (fireball, soot, shockwave,
  flying debris), is thrown into the air and burns out for 3 seconds, then is put back on the road
  with 2.5 s of protection. A takedown pays 1,500 CR.
* **Blue repair kits** give back 50 % armour. Rivals grab crates and kits too — and they aim at you.
* Difficulty sets how hard the rivals' guns hit you (EASY 50 %, NORMAL 75 %, HARD 100 %) and how well they aim.
* **Settings → Weapons: OFF** gives a pure race (no crates). Time Trials never have weapons.

## Levels
Finish a level **2nd or better** to unlock the next. Stars: ★ top 2, ★ win, ★ the level's bonus goal.

| Level | Where | Race | What makes it harder |
|---|---|---|---|
| 1 | **Sol Rush Stadium** — grandstands, crowds, light towers, pit building, big screen | circuit, 3 laps | beginner: wide curves, flat, lots of nitro |
| 2 | **Sierra Mountain Circuit** — pine forest | circuit, 3 laps | more and tighter curves, climbs, faster rivals |
| 3 | **Costa Hill Country** — villages and coast | sprint 5.8 km | big hills and crests, village corners |
| 4 | **Cañón Night Circuit** — floodlit canyon at night | circuit, 3 laps | technical corners, strong rivals, headlights |
| 5 | **Metrópoli Grand Prix** — night city stadium, skyline | circuit, 3 laps | complex layout, tight corners, little nitro |
| 6 | **Selva Verde Ultimate** — jungle | sprint 7.2 km | long, hilly, twisty; the best rivals |
| 7 | **Vista Boulevard** — downtown street circuit: walls, catch fences, towers, traffic lights | circuit, 3 laps | street racing, lots of weapon crates; bonus: 2 takedowns |
| 8 | **Snowline Pass** — snowbound mountain pass, falling snow | sprint 6.4 km | steep climbs and hairpins |
| 9 | **Sunset Highway** — desert highway at sunset | sprint 8.2 km | flat-out speed; bonus: 360 km/h |
| 10 | **Harbour Lights** — coast at night | circuit, 3 laps | fast sweepers in the dark |
| 11 | **Neon Downtown** — the streets after midnight | circuit, 3 laps | tight streets; bonus: 3 takedowns |
| 12 | **Championship Final** — the arena at sunset | circuit, 4 laps | the two best drivers; bonus: 4 takedowns |

Tracks get tighter minimum corner radii, more complex layouts and bigger hills; rivals brake
later, take better lines and use nitro and pickups better. Rival cars stay in the same class
as yours (upgrades in the GARAGE help), and the gentle pack-keeping is off on the final lap.

## Nitro, drifting and pickups
* **Nitro meter** above the speedometer (%, flashes when you gain some).
* **Bottles:** red **+10%** (common, on the racing line), yellow **+25%** (near the edges),
  green **+50%** (rare, on the inside of the tightest corners). They respawn after a few seconds.
* **Drifting** charges nitro by slip angle and speed, up to 30% per drift; a clean exit pays a
  bonus: NICE (1 s) +5%, GOOD (2 s) +10%, GREAT (3.5 s) +15%. Spinning out or hitting a wall pays nothing.
* **Special speed boost** (purple lightning bolt, one per lap): 5 s of +25% top speed and
  much stronger acceleration, with a countdown in the POWER-UP panel.
* Cars stay planted on the road over every crest and dip. A stuck or backwards car is put back
  on the track automatically after a few seconds (or press R / use the pause menu).

## What's in it
* **3 cars from your own models** (Aurion Veloce, Lince GT, Furia Roadster), converted by
  `../tools/process_cars.py`, with real rolling, steering wheels on suspension; 8 paint colours.
  Your two rivals always drive the other two models in other colours, with name tags.
* Starting grid with painted boxes, a 5-light start gantry, 3 · 2 · 1 · GO! and a camera sweep.
* HUD: level, position (1/3 + 1ST), lap / checkpoint, nitro meter, power-up, rpm / gear / speed,
  minimap, wrong-way warning. Results: medal, finishing order with real gaps, time, best time,
  nitro collected, pickups, drift distance and score.
* Everything except the 3 cars is generated by code (roads, terrain, stadiums, towns, trees,
  textures, engine sound). Total size ≈ 8 MB.

## Sound & music
* **Engine:** a V8 simulated live (every cylinder firing, exhaust pipe and muffler), so it
  follows the revs exactly: blips on the start lights, launch, rising revs through 7 gears
  with a pop on each upshift, crackles when you lift off, rev-limiter at full revs.
* **Soundtrack** (original, synthesized live — no files): *Palm Avenue* in the menus (lo-fi
  West Coast hip-hop: Rhodes chords, swung drums, sub bass, vinyl crackle) and three race
  tracks: *Overdrive* (drift phonk: cowbell riff, distorted 808 slides), *Midnight Pursuit*
  (dark synthwave) and *Street Heat* (trap). Each level has its own track; press **M** in a race
  to change station or turn it off, or pick one in **Settings → Race music**. The music lifts on
  the final lap and drops out when you're wrecked. MUSIC volume 0 turns it off.
* **Combat sounds:** minigun fire, bullet hits on bodywork, turret mount, repair, takedown
  sting and layered explosions (sub boom, fireball roar, debris).
* **Your own songs:** put `menu.mp3` and/or `race.mp3` in `assets/music/` and the game plays
  them (looped) instead of the built-in song.
* **Settings:** separate MUSIC, EFFECTS and ENGINE volume. Braking scrubs the tyres louder the harder
  you brake; drifting squeals; nitro, bottles (bigger bottle = bigger chime), the special boost,
  the countdown, GO and the finish all have their own sounds. Stadiums have a crowd that roars at GO.

## Tests (for developers)
With `play_browser.bat` running, open `http://localhost:8765/tests/sim.html` — it generates
all 6 levels and simulates every 3-car race to the finish headlessly (checks the cars never
leave the ground or float / sink). `tests/unit.html` checks the gameplay rules: countdown, grid,
bottle values, nitro limits, drift reward and cap, special boost, positions, recovery.

`node tests/controller_test.mjs <folder>` drives the real game in headless Chrome
with a simulated gamepad (menus, analog steering/gas/brake, nitro, drift, camera,
pause, restart, disconnect/reconnect, 2nd controller, rumble) and prints PASS/FAIL.
`node tests/serial_joystick_test.mjs <folder>` does the same for an Arduino joystick on a
serial port (baud detection, JOYSTICK SETUP, twin-stick controls, unplug / replug).
`node tests/audio_capture.mjs <folder>` records the game's sound to WAV files and prints
levels / clipping.
