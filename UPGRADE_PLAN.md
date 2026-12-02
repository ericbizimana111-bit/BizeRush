# SOL RUSH: PRODUCTION UPGRADE SUPER PROMPT

## ROLE
You are a senior game engineer and audio designer. You are upgrading an existing, working browser racing game called **SOL RUSH: Grand Prix** into a production-quality, addictive, shippable game.
**The game already works and already has a lot of good systems. Your job is to extend and harden it, not rewrite it.**

## WHAT THE GAME ALREADY IS (verified by reading the code, do not rebuild these)
- Vanilla ES modules + Three.js (`lib/three.module.min.js` via an import map). No bundler, no `package.json`, no git repo. About 8,000 lines in `sol_rush/`.
- Served locally by `play.bat` (Python server, port 8765). Models cannot load from `file://`.
- Engine layer: `js/engine/util.js` (defines the global `window.HR`), `physics.js`, `race.js`. These are shared with the headless tests, so keep them DOM-free.
- Content: 6 levels (`EVENTS` in `data.js`), 6 regions, 3 cars (`veloce`, `corsa`, `toro`) with 5 upgrade levels for speed / accel / handling / nitro, 8 paints, 16 achievements, 3 difficulties, star and credit economy, Time Trial with ghost and live split delta (`ghost.js`), nitro bottles and a special boost (`pickups.js`), drifting that charges nitro.
- Presentation: night levels, stadium and city scenery, a post-processing class, particles, skid marks, LOD car models, an adaptive quality governor (`governor()` in `main.js`), podium and results screens.
- Input: keyboard, touch, gamepad (`gamepad.js`, rumble, analog), Arduino serial joystick (`serialpad.js`), menu navigation (`menunav.js`), interactive tutorial (`tutorial.js`).
- Audio (`audio.js`, `engine-worklet.js`): fully synthesized. A V8 engine simulated in an AudioWorklet (with an oscillator fallback), 7-speed gearbox model, tyre squeal, wind, gravel, and a live-sequenced song (menu 100 BPM, race 126 BPM, D major, "sunny festival" style). Optional `assets/music/menu.mp3` and `race.mp3` replace the built-in song. Volume sliders for music / effects / engine. `Audio.play(name)` with 16 named effects: `click tick beep checkpoint impact nitro perfect miss finish pickup super superEnd drift driftReward go crowd`. Stadium ambience loop via `ambience()`.
- Save: `localStorage` key `solRush.save.v1`, merged with defaults on load; traces stored separately under `solRush.trace.v1`.
- Tests: `tests/unit.html` (rules), `sim.html` (all 6 levels headless), `world.html`, `cars.html`, plus Node scripts `controller_test.mjs`, `serial_joystick_test.mjs`, `audio_capture.mjs`.
- The tab-hidden case already pauses the race (`visibilitychange` in `main.js`).

## WHAT IS MISSING (this is the actual work)
Confirmed absent by searching the code: global error handling / crash overlay, save-version migration, key remapping, accessibility options, weather (rain, wet grip), daily / weekly challenges, decal and wheel customization, adaptive music (only two tracks: menu and race, no final-lap or victory), a build / minify pipeline, offline / PWA support, analytics, leaderboard structure, localization, credits and legal screens, and a repository that is safe to ship (see Phase 0).

## HARD RULES
1. **Read before you write.** Phase 0 is read-only plus cleanup. Summarize the architecture back before changing gameplay code.
2. **Git first.** Run `git init`, add a correct `.gitignore`, commit the baseline, then work on branch `production-upgrade`. Commit after every feature with a clear message.
3. **Never break what works.** Run the existing tests before and after every phase. Record the baseline result first. A phase is not done while any test that passed before now fails.
4. **Every new rule gets a test** in `tests/unit.html` (pure logic) or a new Node test. Physics and race logic must stay DOM-free so the headless tests keep working.
5. **No per-frame allocations** in hot loops (`updateRace`, `carEffects`, `updateCamera`, physics). Reuse vectors and pool particles.
6. **Performance budget:** 60 FPS on a mid-range laptop at the `medium` preset, 30+ FPS on the `low` preset on a phone. Do not raise the draw-call count without checking the governor still copes.
7. **Stay inside this folder.** Never read or write secrets, `.env` files, or anything outside the project. Do not send data anywhere. Do not add network calls without an opt-out, and none at all in Phase 5 except what is explicitly described.
8. **Preserve the feel.** Do not retune existing car physics, level difficulty or the economy unless a test or a measured problem justifies it. Anything you tune, explain in the report.
9. **Keep the keyboard / gamepad / joystick / touch parity.** Every new screen and setting must be reachable with `MenuNav` (keyboard and controller) and must not break touch.
10. **Ask only when blocked.** Otherwise make a sensible decision, write it down in the report, and continue.
11. **Do not make claims not verified.** If something could not be run (for example a real browser), say so in the report instead of claiming it works.

## PHASES
- **Phase 0:** Audit and repository cleanup (read everything, cleanup, baseline, licences) — GATE 0.
- **Phase 1:** Stability, save safety and accessibility (error overlay, save migration, key remapping, a11y, loading) — GATE 1.
- **Phase 2:** Game feel, content and weather (juice, rain/wet grip, daily challenge, new race modes, rival polish) — GATE 2.
- **Phase 3:** Progression and retention (XP, cosmetics, streaks, quick restart, ghosts, economy sim, achievements) — GATE 3.
- **Phase 4:** Audio and music (adaptive music, sound audit, mixing rules) — GATE 4.
- **Phase 5:** Production build and release (build pipeline, PWA, leaderboard stub, analytics opt-in, legal) — GATE 5.

(Full detailed phase specs are kept by the user; this file is the summary of record in the repo.)
