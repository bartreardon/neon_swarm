# Neon Swarm (working title)

A small arcade shooter: the 2D playfield sits at waist height and slopes up and away from you, and everything on it is 3D. It runs in any desktop browser and in WebXR on Apple Vision Pro. three.js 0.188 is in `vendor/`, so there is no build step.

**Play:** https://bartreardon.github.io/neon_swarm/ (desktop browsers, and Safari on Apple Vision Pro for VR)

Pushing to `main` publishes it: the Pages workflow regenerates the music list, so new tracks just need a commit and push.

## Run locally

    python3 serve.py

- Desktop: http://localhost:8000
- Vision Pro: https://<your-mac>.local:8443 (or https://<mac-ip>:8443). WebXR only works on https pages.

### HTTPS (one-time setup)

The certificate in `.certs/` was made with `mkcert` for `<your-mac>.local`, `<mac-ip>`, `localhost` and `127.0.0.1`. The server never serves `.certs/`. If the Mac's IP changes, make a new one:

    cd .certs && mkcert -cert-file cert.pem -key-file key.pem <your-mac>.local <new-ip> localhost 127.0.0.1

To make the Vision Pro trust it:

1. In Safari on the headset, open `http://<mac-ip>:8000/rootCA.pem` and allow the profile download.
2. Settings → General → VPN & Device Management → install the "mkcert" profile.
3. Settings → General → About → Certificate Trust Settings → turn on full trust for the mkcert root.

The CA's private key lives in `~/Library/Application Support/mkcert`. Anything holding that key can make certificates your headset will trust, so keep it private. Remove the profile from the headset when you no longer need it.

## Controls

| | Keyboard | Controller (Xbox / PlayStation) |
|---|---|---|
| Move | ←/→ or A/D, and ↑/↓ or W/S forwards and back (within the first two rows) | left stick / d-pad |
| Fire | Space | A / ✕, or RT / R2 |
| Homing missile (from wave 10) | X | X / □ |
| Start / resume | Enter / Space | A / ✕ |
| Menu (pauses) | Esc or Tab | Menu / Options |
| Menu: move / change / select / back | arrows, Enter, Backspace (or click) | d-pad or stick, A / ✕, B / ○ |
| Play again? (after game over) | Y or Enter / N | Y / △ yes, B / ○ no |
| Recenter (VR), reset view (desktop) | C | Y / △ |
| Fullscreen on and off (desktop) | F (use Tab for the menu there: in Safari, Esc leaves fullscreen) | |
| Mute music | M | (menu) |
| Playfield size (VR), height, distance, tilt; star motion; nebula | Menu → Settings | Menu → Settings |
| Music / effects volume | (menu) / V | (menu) |
| Perf readout | P | View / Create |
| Stereo bench | B | |
| Stress level 0–4 | T | |

Any controller the browser supports works, by button position: bottom face button fires, left fires a missile, and so on. On-screen hints use the names printed on the controller you're holding (Xbox, PlayStation or Switch Pro letters; others get the Xbox names).

The menu has the volumes, a **jukebox** that plays any track on its own, an **enemy guide** that shows every enemy and power-up up close with its points (outside VR, above the list, whatever the window's shape), and (in VR) Exit VR. **Settings** holds the playfield height, distance and tilt, view reset, star motion, the nebula background and the perf panel. They're only in the menu so nothing can move the playfield during a game.

**Hands only (VR):** no controller needed. Pinch anywhere to fire, and keep pinching while you move your hand left and right to steer, like dragging on a trackpad. Moving your hand towards or away from you moves the ship forwards and back. While steering, pinch with your other hand to fire a homing missile. Pinch on the title screen to start. To open the menu, look at the MENU button by the near left corner of the playfield and pinch; in the menu, look at a row and pinch. A controller or keyboard is still the better way to play.

**Phones and tablets:** on-screen controls appear on touch screens. The first tap (TAP TO BEGIN) turns the sound on. A thumb stick on the left steers (it centres wherever your thumb lands), and holding anywhere on the lower right fires. A missile button appears when you have missiles, MENU is top left, or top right in full screen (it becomes BACK inside the menu), and at game over there are PLAY AGAIN and NO buttons. Settings → Touch controls swaps the sides. Settings → Play in silent mode (iPhone and iPad, off to begin with) plays sound even when the device is silenced, and may stop other apps' audio. The game goes silent while it's in the background. On touch screens the menu is a list with large rows to tap and ◀ ▶ buttons for settings. Full screen is in the menu and on the ⛶ button (top right) where the browser allows it. iPhone Safari doesn't let pages go full screen, so there it's Share → Add to Home Screen, which opens the game as an app with no browser bars. Pinch with two fingers on the open screen to zoom; Reset view goes back to the default. On screens narrower than 16:9, such as a phone held upright, the camera steps back so the whole playfield fits.

Drag with the mouse to look around; double-click resets the view. The game pauses itself when the tab is hidden or the headset's system overlay opens.

In VR, Settings → Playfield size switches between an arcade table, 2 x 3 m, and a large room, 6 x 10 m. The larger one fills the same part of your view, and plays the same, but looks bigger and further away.

Desktop and VR save their playfield layouts separately. The VR layout is relative to your eye height, measured when you enter VR or recenter, so it works seated or standing.

URL options: `?wave=5` starts at wave 5 (the first boss; `?wave=4` is a bonus stage), `?god=1` makes you invincible (GOD MODE shows on the scoreboard, and the score doesn't count for the high-score table), `?ships` shows the enemy designs up close, plus `width`, `length`, `eyeh` (desktop eye height), `eye` (bench pixels per eye) and `fbscale` (XR framebuffer scale).

## Power-ups and scoring

| Pickup | Effect |
|---|---|
| Double shot (cyan) | Two parallel shots, 12 s |
| Spread shot (orange) | Three-way shot, 10 s |
| Shield (green) | Absorbs one hit. They stack: hold up to 2 in waves 1–10, 3 in 11–20, 4 in 21–30 and 5 after that. One more than you can hold is worth 1,000 points |
| Invincible (gold star, rare) | 10 s: bombs fizzle and divers that hit you are destroyed |
| Rapid fire (violet chevrons) | 12 s: twice the fire rate, on top of any weapon. Only drops after a 25 kill streak |
| Homing missile (from wave 10) | Hold up to 5 (kept when you lose a life; 1 pickup in 10 holds two) and fire with X: it homes on the nearest enemy, or the boss's open weak point, and its blast damages everything nearby (3 damage at the centre, 1 at the edge) |
| Laser (pink rod) | 8 s: hold fire for a piercing beam from each barrel (one, two or three), hitting everything in it. Only drops after a 50 kill streak |
| Double damage (green plasma ball, from wave 20) | 12 s: every shot and laser beam does twice the damage and turns green, on top of any weapon |

- **Kill streak**: kills since you last lost a life (a shield hit doesn't count), shown on the scoreboard from 10. The kill that reaches 25 drops rapid fire, the one that reaches 50 drops a laser, and from then on they're among the random drops until you die. Dying ends both.
- **Power-ups last longer in later waves**: the times in the table are for wave 1, and grow a little every wave to twice as long at wave 26 and three times from wave 51 (invincibility grows half as fast). The stacking limits below grow with them.
- **Continues:** every 100,000 points earns one (shown on the scoreboard). Lose your last life with one in hand and you're asked CONTINUE? Yes puts you back in the same wave with your score and three lives; no ends the game.
- Rapid fire, laser and double damage each stack up to 30 s, and work together (rapid fire makes the laser hit twice as often).
- Weapon pickups stack: each adds its time, up to 40 s. Picking up the other weapon switches to it and keeps the time you had. Stars stack up to 20 s.
- A **flawless** wave (cleared without being hit, shield hits included) is worth 500 × the wave count, plus 10 s of invincibility that starts when the next wave starts attacking.
- **High scores:** the top 10 are kept in this browser. Make the table and you enter three initials before the play-again prompt: type them, or use up/down to change a letter, left/right to move and Enter / A to confirm (Backspace / B goes back). Mouse and VR pinch can use the ▲ ▼ and OK on the sign; touch screens get large buttons. The table is in the menu, and floats over the grid on the title screen.
- A **perfect** bonus stage (every enemy hit) is worth 10,000 and an extra life.
- Every **5th wave is a boss**: a blue shield around its core turns away every shot (and laser) until both weapon pods, marked with spinning red targets, are destroyed. Then the core's armour plates break off as it takes damage. Each boss adds to the last:
  - bosses 1–2: the dreadnought
  - 3–4: one pod is shielded too, until the other pod is destroyed
  - 5–6: the pods break away now and then, fly a loop down the field shooting at you, and re-attach
  - 7 and every boss after: the carrier, a larger ship with all of the above; destroy it and the dreadnought it carries breaks out of the wreck, and has to be beaten as well
  - wave 50 (and every 50th): the **crawler**, a six-legged mega boss five grid squares wide that walks about the far half of the field. Its body is armoured until you've shot off all six legs. Each goes in two pieces (shin, then thigh) and drops a power-up when it's gone. Then the body crashes down with its reactor showing, lifts off and flies about the whole field; break the reactor's casing (which drops a shield) and there's an inner core to destroy, faster and angrier. It sends out splitters rather than drones. Worth double. Beating it at wave 50 **wins the game**: YOU WIN, and then KEEP PLAYING? Yes carries on from wave 51 with everything you have (without using up a continue) for a higher score; no goes to the high-score entry. `?wave=50` starts there
  - `?wave=15`, `?wave=25` and `?wave=35` start at the first of each. It's worth 5,000 × the boss number, and it drops a star and two more power-ups.
- **Losing a life in a boss fight** leaves what you were holding in the two front corners: one each of your weapon, rapid fire, laser and double damage, and one shield if you'd had any that wave. They blink, then blink fast just before they go: there's time to reach one side, and both only if you don't hesitate. They wait for you if you use a continue.
- Destroying a **boss's pod** drops a weapon; the carrier's pods also drop a shield (the first) and rapid fire (the second).
- Every **4th wave is a bonus stage**, except where it falls on a boss wave (e.g. wave 20). There are five, in turn: CROSSING, PINCER (mirrored streams crossing), CORKSCREW (spirals and orbits, flagships at the end), DOWNPOUR (minis raining down in columns) and GAUNTLET (armoured and flagships, 2 hits each). After the fifth they come round again, a little faster each time.
- Extra lives also come at 20,000 points and then every 50,000. You can hold up to 6.

## Music

Tracks live in five folders, and the server lists whatever is in them each time the page loads, so to add a track, drop the file in and reload (no rebuild, no list to edit):

| Folder | Plays |
|---|---|
| `music/level/` | during normal waves and bonus stages: all of them, in random order, never the same one twice in a row |
| `music/boss/` | boss waves: the level music fades out and a boss track fades in, looping until the boss is beaten |
| `music/menu/` | title screen and the menu (one at random, looping) |
| `music/gameover/` | game over: one at random, looping, and it keeps playing if you go back to the title screen (or open the menu) until you start a new game. If the folder is empty, game over plays menu music |
| `music/victory/` | the YOU WIN screen after beating wave 50, in the same way as game over: looping until you play on or start a new game. If the folder is empty, it plays menu music |

Any format Safari can decode works (`.m4a`, `.mp3`, `.wav`, ...). Pausing fades the game music out and resuming carries on from the same spot. Music ducks under big explosions. A file that won't decode is skipped (and marked "can't play" in the jukebox).

Tracks are decoded into memory (about 23 MB per minute of audio) and only the last four are kept.

If `music/` is empty, the game falls back to the synthwave generated live in `src/music.js`.

## Sound effects

Every effect is synthesized unless `sfx/` has a file with its name, which then replaces it: `sfx/explode.wav`, for example. For variety, give several takes a number (`explode-1.wav`, `explode-2.wav`, ...), and one is picked at random each time, with a slight pitch variation. Reload to pick up new files. Any format the music folders take works; short `.wav` files decode fastest.

| Name | When |
|---|---|
| `shoot` | each player shot (several a second; keep it short) |
| `laser` | the laser beam: looped for as long as the beam is on, so make it loop seamlessly |
| `explode` | an enemy destroyed |
| `explodeBig` | a flagship or boss pod destroyed, and the boss's final blast |
| `clank` | a hit that doesn't destroy (armoured enemies, flagships, the boss's pods and core) |
| `stomp` | the crawler putting a foot down (several a second; keep it short) |
| `deflect` | a shot bouncing off the boss's core shield |
| `shieldHit` | your shield absorbing a hit, and the boss's shield going down |
| `death` | you're destroyed |
| `bossDeath` | the boss destroyed |
| `dive` | an enemy starting a dive at you (follows the enemy) |
| `whoosh` | something flying past you or over your head, and the boss flying in (follows it) |
| `pickup` | collecting a power-up |
| `wave` | a new wave starting |
| `bonus` | a bonus stage starting, and flawless and perfect rewards |
| `extraLife` | an extra life |
| `blip` | menu moves and presses |

All of these play from where they happen in 3D, except `pickup`, `wave`, `bonus`, `extraLife` and `blip`, which play straight in your ears.

The mix: effects and music go through a limiter, so busy moments squash instead of distorting; music sits a little under the effects at equal volume settings, and dips under explosions, deaths, pickups and wave starts.

## Performance testing

- Browsers cap frame rate at the display refresh rate. Use the **work ms** lines, not fps. The target is 100 fps, which means a 10 ms budget.
- **Stereo bench (B)** renders two 2048×2048 eye views, roughly the load of the headset. Change the size with `?eye=`. In VR the readout shows the real XR framebuffer size, so you can match the two.
- GPU timing appears only in browsers that support `EXT_disjoint_timer_query_webgl2` (Chrome yes, Safari no). For uncapped fps, run Chrome with:

      open -na "Google Chrome" --args --user-data-dir=/tmp/chrome-bench --disable-frame-rate-limit --disable-gpu-vsync http://localhost:8000
