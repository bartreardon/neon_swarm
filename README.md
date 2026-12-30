# Neon Swarm (working title)

A small arcade shooter: the 2D playfield sits at waist height and slopes up and away from you, and everything on it is 3D. It runs in any desktop browser and in WebXR on Apple Vision Pro. three.js 0.188 is in `vendor/`, so there is no build step.

## Run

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

| | Keyboard | Xbox controller |
|---|---|---|
| Move | ←/→ or A/D | left stick / d-pad |
| Fire | Space | A or RT |
| Start / resume | Enter / Space | A |
| Pause menu | Esc | Menu |
| Exit VR | | B (in the pause menu) |
| Recenter (VR) | C | Y |
| Star motion on/off | M | X |
| Playfield tilt | `[` `]` | LB / RB |
| Playfield height | `-` `=` | d-pad ↑/↓ (in the pause menu) |
| Playfield distance | `,` `.` | d-pad ←/→ (in the pause menu) |
| Reset playfield | R | |
| Music volume | N | LT |
| Effects volume | V | RT (in the pause menu) |
| Perf readout | P | View |
| Stereo bench | B | |
| Stress level 0–4 | T | |

Drag with the mouse to look around; double-click resets the view. The game pauses itself when the tab is hidden or the headset's system overlay opens.

Desktop and VR save their playfield layouts separately. The VR layout is relative to your eye height, measured when you enter VR or recenter, so it works seated or standing.

URL options: `?wave=5` starts at wave 5 (the first boss; `?wave=4` is a bonus stage), `?god=1` makes you invincible, `?ships` shows the enemy designs up close, plus `width`, `length`, `eyeh` (desktop eye height), `eye` (bench pixels per eye) and `fbscale` (XR framebuffer scale).

## Power-ups and scoring

| Pickup | Effect |
|---|---|
| Double shot (cyan) | Two parallel shots, 12 s |
| Spread shot (orange) | Three-way shot, 10 s |
| Shield (green) | Absorbs one hit |
| Invincible (gold star, rare) | 5 s: bombs fizzle and divers that hit you are destroyed |

- Weapon pickups stack: each adds its time, up to 40 s. Picking up the other weapon switches to it and keeps the time you had. Stars stack up to 15 s.
- A **flawless** wave (cleared without being hit, shield hits included) is worth 500 × the wave count, plus 5 s of invincibility when the next wave starts attacking.
- A **perfect** bonus stage (all 40 hit) is worth 10,000 and an extra life.
- Every **5th wave is a boss**: destroy its two weapon pods to expose the core, whose armour plates break off as it takes damage. It's worth 5,000 × the boss number, and it drops a star and two more power-ups.
- Every **4th wave is a bonus stage**, except where it falls on a boss wave (e.g. wave 20).
- Extra lives also come at 20,000 points and then every 50,000. You can hold up to 6.

## Music

Synthwave generated live in `src/music.js`: no audio files. It follows the game: pad and bass while a wave flies in, drums once it attacks, an arpeggio while divers are out, a faster tempo each wave, a brighter song for bonus stages, and a dark, half-time song with a tolling bell for bosses. It dips under big explosions and is muffled while paused.

## Performance testing

- Browsers cap frame rate at the display refresh rate. Use the **work ms** lines, not fps. The target is 100 fps, which means a 10 ms budget.
- **Stereo bench (B)** renders two 2048×2048 eye views, roughly the load of the headset. Change the size with `?eye=`. In VR the readout shows the real XR framebuffer size, so you can match the two.
- GPU timing appears only in browsers that support `EXT_disjoint_timer_query_webgl2` (Chrome yes, Safari no). For uncapped fps, run Chrome with:

      open -na "Google Chrome" --args --user-data-dir=/tmp/chrome-bench --disable-frame-rate-limit --disable-gpu-vsync http://localhost:8000
