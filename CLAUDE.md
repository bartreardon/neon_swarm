# Neon Swarm (working title)

An original fixed-screen arcade shooter: a classic formation-and-dive shooter in spirit, but never a clone of
any existing game. It's built with three.js and runs in desktop browsers, in WebXR on Apple Vision Pro, and
on phones and tablets with touch. The playfield is a tilted plane at about waist height that slopes up and
away from the player. Every object is 3D, and enemies can come from behind or buzz the player's head.

README.md is the player-facing guide (controls, power-ups, music and sfx folders). This file is for
working on the code.

## Ground rules

- **Performance floor: 100 fps on an M4 Mac mini**, so an M2 Vision Pro has headroom. Keep rendering cheap:
  use instanced meshes, merge geometry per enemy type, and add no post-processing (it doesn't work well in
  WebXR; glows are additive sprites).
- **Input priority:** controller and keyboard first; VR hands and touch are fallbacks, so people without a
  controller can still play. Controller hints name the buttons of the pad in use: `input.label(pos)`.
- **Difficulty:** it ramps up as the game goes on, but never so much it stops being fun.
- **Git:** commit locally. Push only when the user says so, because pushing to main deploys the live site.
  Don't commit untracked files the user added (music, sfx, screenshots) without asking.
- Screenshots and recordings in the project root are the user's reference material. Git ignores `*.png`
  (except `icons/*.png`) `*.mov` and `*.mp4`.
- Never serve or commit `.certs/` (it holds the HTTPS key).
- Keep the localStorage keys (`neonSwarm*`) as they are, even if the game is renamed, so players keep their
  scores and settings.

## Running

No build step and no package manager: plain ES modules, with three.js 0.188 vendored in `vendor/three`
and mapped by the import map in `index.html`.

```
python3 serve.py              # http :8000, plus https :8443 if .certs/cert.pem and key.pem exist (WebXR needs https)
python3 serve.py --manifest   # only write music/tracks.json, for static hosting
```

URL parameters for playtesting (src/config.js):

| Parameter | Effect |
|---|---|
| `?wave=N` | start at wave N |
| `?god` | invincible; scores don't count |
| `?ships` | gallery of every enemy design |
| `width=`, `length=` | playfield size |
| `eyeh=` | desktop camera height |
| `eye=` | stereo-bench resolution |
| `fbscale=` | WebXR framebuffer scale |

## Deploying

The public repo is `bartreardon/neon_swarm`, live at https://bartreardon.github.io/neon_swarm/.
`.github/workflows/pages.yml` deploys every push to main. It runs `serve.py --manifest`, removes the
dev-only files, and publishes the repo as it is.

Renaming the repo changes the URL with no redirect, so do that only if the user asks.

## Code map (src/)

| File | What it does |
|---|---|
| `main.js` | Entry point: renderer, scene, camera fit and zoom, XR session, the menu pages (main, settings, jukebox, enemy guide, high scores), and pointer, pinch and fullscreen handling. Owns the frame loop: input, touch, game update, menu, render. |
| `game.js` | The game itself: state `S`, waves, enemies (instanced), shots, power-ups, missiles, bonus stages, scoring, the floating signs (GAME OVER, prompts, initials entry, attract-mode high-score table) and the scoreboard canvas. `createGame()` returns getters and methods used by main.js. |
| `waves.js` | Enemy types, formation layouts, `difficulty(n)`, `waveKind` (every 5th wave is a boss, every 4th a bonus stage), and Catmull-Rom flight paths: entry, dive, demo, return, and the five rotating bonus-stage patterns. |
| `boss.js` | Boss models and the fight: pods on pylons and a shielded core, tiers, the entry swoop, and the integrated sway. |
| `crawler.js` | The mega boss (every 50th wave): a walking six-legged machine with planted feet and two-bone IK, legs shot off one by one in two pieces each (shin, then thigh), then it flies free: reactor casing, then inner core. The body is the carrier's hull (`carrierHull`). Difficulty numbers are in `TUNING` at the top. Same interface as `createBoss`. |
| `ships.js` | Enemy and player models built from simple parts and merged into one vertex-coloured geometry per type. Also power-up icons and the missile model. |
| `input.js` | Keyboard and gamepad merged into one per-frame state. Uses the standard gamepad mapping, detects Xbox, PlayStation or Nintendo pads for button labels, and merges `touch` movement and fire plus `typed` letters. |
| `touch.js` | On-screen controls: floating thumb stick, fire zone, missile, menu, fullscreen, game-over yes/no and initials entry. Can flip sides. Feeds `input.touch` and queues actions for `flush()`. |
| `hands.js` | Vision Pro look-and-pinch (WebXR transient-pointer) for playing and menus without a controller. |
| `menu.js` | Paged list menu. Drawn on an in-world canvas panel, or as a tappable HTML list (`setDom`) on touch screens. |
| `view.js` | Where the playfield sits. Separate saved layouts for desktop and VR; in VR the layout is relative to the eyes and set by recenter. |
| `scenery.js` | Playfield plane, star backdrop, nebula (painted once into a cube texture, then two lookups a pixel) and star stream. |
| `fx.js` | Particles, engine trails and glow sprites. |
| `gallery.js` | `?ships` gallery, enemy-guide data and the showcase model (`showcase.fit`). |
| `panel.js` | Canvas-backed text panel in the world. |
| `scores.js` | Local top-10 table with three-letter initials (localStorage) and the initials-entry state machine. |
| `audio.js` | Sound effects: synthesized, or overridden by files in `sfx/`. HRTF spatialised, with a limiter, volumes and audio unlock on the first gesture. |
| `music.js` | Live-generated synthwave sequencer, used when no music files are present. |
| `tracks.js` | Plays the user's music files from `music/{level,boss,menu,gameover,victory}`, listed by `music/tracks.json`; includes the jukebox. |
| `perf.js` | FPS and CPU/GPU frame-time panel. |
| `config.js` | Starting layouts, field size and URL options. |

**Coordinates.** Game objects are children of the playfield group. Positions are written as playfield-local
(u, h, v), which map to three.js (x = u, y = h, z = −v):
- u runs across, half-width `HW` = 1.
- h is height above the plane.
- v runs away from the player, length `L` = 3.2.

All distances are in metres, except that in VR the playfield group can be enlarged (`field.scale`, Settings →
Playfield size) around the player's eyes. Game code ignores that; world-space code (sound, hands, fog, point sizes)
has to allow for it. The world origin is the player's feet (WebXR `local-floor`).

**Music and sfx.** The user composes the music and adds tracks over time. Dropping files into the
`music/` or `sfx/` folders must keep working with no code change. `serve.py` lists the folders live; the
deploy writes the list statically.

## Testing

Node isn't installed. Check syntax and run headless simulations with JavaScriptCore:

```
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc
$JSC -e 'checkModuleSyntax(read("src/game.js"))'
$JSC -m sim/run.js
```

Earlier sims copied `src/*.js` into a scratch folder, rewrote the `three` import to the vendored path, and
stubbed `localStorage`, `document` and canvas. They then drove `createGame()` with a fake input for many
frames, checking things like boss movement per frame, bonus-stage hit rates and the high-score entry.
That scratch folder may be gone; rebuild what a change needs.

The user does every visual, audio and on-device check (desktop, Vision Pro, iPhone, iPad). Say what wasn't
verified.
