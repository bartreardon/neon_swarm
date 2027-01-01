import * as THREE from 'three';
import { createPanel } from './panel.js';
import { createFx } from './fx.js';
import { sfx } from './audio.js';
import { opts } from './config.js';
import { createBoss } from './boss.js';
import { createCrawler } from './crawler.js';
import { scores, createEntry, LETTERS } from './scores.js';
import { SHIPS, shipMaterial, buildPlayer, buildMissile, PLAYER_MUZZLES, PLAYER_ENGINES, POWER_ICONS } from './ships.js';
import {
  TYPES, LAYOUTS, COLS, waveKind, isMegaBoss, difficulty, slotPos,
  ENTRY_KINDS, entryPath, divePath, returnPath, bonusStage, bonusNumber, bonusPath, DEMO_KINDS, demoPath,
} from './waves.js';

// Gameplay is 2D in playfield coordinates (u across, v away from you, metres). h lifts things out of the
// plane: enemies more than HIT_HEIGHT above it can't be hit and can't hit you.
const HIT_HEIGHT = 0.35;
const POWERS = {
  double: { color: 0x40e0ff, label: 'DOUBLE SHOT', time: 12 },
  spread: { color: 0xff8c2e, label: 'SPREAD SHOT', time: 10 },
  shield: { color: 0x60ff90, label: 'SHIELD', time: 0 },
  star: { color: 0xffd23a, label: 'INVINCIBLE', time: 10 },
  // modifiers: they work on top of whatever weapon you have (single, double or spread), and only drop
  // once you've killed enough enemies without losing a life
  rapid: { color: 0xa070ff, label: 'RAPID FIRE', time: 12 },
  laser: { color: 0xff3ca0, label: 'LASER', time: 8 },
  // from wave 20: every shot and laser beam does double damage, and turns green
  plasma: { color: 0x30ff30, label: 'DOUBLE DAMAGE', time: 12 },
  // from wave 10: homing missiles you keep (up to 3, even through a lost life) and fire when you choose
  missile: { color: 0xff6a30, label: 'HOMING MISSILE', time: 0 },
};
const PLASMA_FROM_WAVE = 20, MISSILES_FROM_WAVE = 10, MAX_MISSILES = 5, DOUBLE_MISSILE_CHANCE = 0.1;
const SPLASH = 0.32;
// the player can move forwards and back within the first two rows of the grid (lines every 0.25 m);
// it starts, and respawns, at the front of that
const PLAYER_V_MIN = 0.14, PLAYER_V_MAX = 0.45; // missile blast radius: 3 damage at the centre, 2 further out, 1 at the edge
const STATUS = { double: 'DOUBLE', spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER' };
const RAPID_AT = 25, LASER_AT = 50; // kill streaks (without losing a life) that unlock them
const MAX_MOD_TIME = 30;
const LASER_TICK = 0.14; // seconds between laser hits on anything in the beam (halved by rapid fire)
const DROPS = ['double', 'double', 'double', 'spread', 'spread', 'spread', 'shield', 'shield', 'star']; // star is rarest
const MAX_WEAPON_TIME = 40, MAX_STAR_TIME = 20;
// Power-ups last longer as the waves get harder: a little more every wave, twice as long at wave 26 and three
// times (the most) from wave 51. Invincibility grows at half that rate. The stacking limits grow to match.
const timeScale = (wave) => Math.min(3, 1 + Math.max(0, wave - 1) / 25);
const starScale = (wave) => (1 + timeScale(wave)) / 2;
// shields you can hold at once: 2 to wave 10, 3 to wave 20, 4 to wave 30, then 5
const maxShields = (wave) => Math.min(5, 2 + Math.floor(Math.max(0, wave - 1) / 10));
// Lose a life in a boss fight and what you were holding waits in the two front corners: time enough to reach
// one side, but both only if you go at once (seconds, counted from when you're back in play)
const SALVAGE_TIME = 1.9, SALVAGE_HURRY = 0.7; // blinking all along, faster for the last part
const SALVAGE_SPOTS = [[0.88, 0.2], [0.88, 0.38], [0.72, 0.29]];
const CONTINUE_EVERY = 100000; // points that earn a continue
const FIRST_LIFE_AT = 20000, LIFE_EVERY = 50000, MAX_LIVES = 6;
const FLAWLESS_STAR = 10; // seconds of invincibility, starting with the next wave's first attack
const SHOT_PATTERNS = { none: [[0, 0]], double: [[-0.045, 0], [0.045, 0]], spread: [[-0.05, -0.55], [0, 0], [0.05, 0.55]] };

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;
const near = (a, b, r) => (a.u - b.u) ** 2 + (a.v - b.v) ** 2 < r * r;
const WHITE = new THREE.Color(1, 1, 1), DAMAGED = new THREE.Color(1, 0.35, 0.3);

export function createGame({ field, root, input, headLocal, onBigBoom = () => {} }) {
  const L = field.length, HW = field.width / 2;
  const dummy = new THREE.Object3D();
  const tmp = new THREE.Vector3();
  const color = new THREE.Color();
  const fx = createFx(root);
  const additive = (c) => new THREE.MeshBasicMaterial({ color: c, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
  const instanced = (geo, mat, n) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.count = 0;
    m.frustumCulled = false; // instances move all over; the default bounds would cull wrongly
    root.add(m);
    return m;
  };

  // --- meshes -----------------------------------------------------------------------------------
  const ship = new THREE.Group();
  ship.add(new THREE.Mesh(buildPlayer(), shipMaterial(0.45)));
  // engine flames: additive cones pointing back towards the player, flickering in sync()
  const flameGeo = new THREE.ConeGeometry(0.011, 0.07, 8).rotateX(Math.PI / 2).translate(0, 0, 0.035);
  const flames = PLAYER_ENGINES.flatMap((x) => [[0xff7a18, 1], [0xfff0c0, 0.5]].map(([c, size]) => {
    const f = new THREE.Mesh(flameGeo, additive(c));
    f.position.set(x, 0, 0.098);
    f.userData.size = size;
    ship.add(f);
    return f;
  }));
  // shield: a faint glowing shell rather than a wireframe cage
  const shieldBall = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 2), new THREE.MeshBasicMaterial({
    color: 0x60ff90, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  // invincible: a brighter gold shell, a little larger than the shield
  const starBall = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 2), new THREE.MeshBasicMaterial({
    color: 0xffd23a, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  ship.add(shieldBall, starBall);
  root.add(ship);

  const visuals = {};
  const enemyMat = shipMaterial();
  for (const key of Object.keys(TYPES)) {
    visuals[key] = instanced(SHIPS[key].build(), enemyMat, 48);
    visuals[key].setColorAt(0, WHITE); // create the per-instance tint buffer before the first render
  }
  const shotMesh = instanced(new THREE.BoxGeometry(0.014, 0.014, 0.09), additive(0xd8ffff), 40);
  // laser beams: a bright core inside a soft wide glow, both unit length along z, stretched to fit
  const beamCore = instanced(new THREE.BoxGeometry(0.01, 0.01, 1).translate(0, 0, -0.5), additive(0xffd8f0), 3);
  const beamGlow = instanced(new THREE.BoxGeometry(0.045, 0.02, 1).translate(0, 0, -0.5), additive(0x80204f), 3);
  let beams = [];
  // colours of shots and beams: [shot, its glow, beam core, beam glow, beam sparkle], normal and double damage
  const FIRE_COLOURS = [[0xd8ffff, 0x9ff6ff, 0xffd8f0, 0x80204f, POWERS.laser.color], [0x50ff50, 0x30ff30, 0xc8ffc0, 0x186a18, POWERS.plasma.color]];
  const bombMesh = instanced(new THREE.OctahedronGeometry(0.024), additive(0xff4a3a), 64);
  // power-ups: an icon inside a spinning ring, with a pulsing marker flat on the playfield beneath it
  const iconMat = shipMaterial(0.8);
  const missileMesh = instanced(buildMissile(), iconMat, 6);
  let missiles = [];
  const powerIcons = Object.fromEntries(Object.entries(POWER_ICONS).map(([kind, build]) => [kind, instanced(build(), iconMat, 16)]));
  const ringMesh = instanced(new THREE.TorusGeometry(0.055, 0.005, 4, 28), additive(0xffffff), 16);
  const markMesh = instanced(new THREE.RingGeometry(0.045, 0.06, 32).rotateX(-Math.PI / 2), additive(0xffffff), 16);
  for (const m of [ringMesh, markMesh]) m.setColorAt(0, WHITE);
  const decorMesh = instanced(SHIPS.D.build(), enemyMat, 2000);

  const board = createPanel(1024, 256, 1.6, 0.4);
  let flatHud = false; // on touch screens the board's canvas is shown flat at the top of the screen instead
  root.add(board.mesh);
  // what you're carrying, one row each, on its own panel to the right of the scoreboard (gone when empty)
  const POW_W = 400, POW_ROW = 46, POW_H = 16 + 7 * POW_ROW;
  const powerBoard = createPanel(POW_W, POW_H, 0.6, 0.6 * POW_H / POW_W);
  powerBoard.mesh.position.set(0.8 + 0.03 + 0.3, 0.2 - 0.3 * POW_H / POW_W, 0); // tops level
  board.mesh.add(powerBoard.mesh);

  // --- state ------------------------------------------------------------------------------------
  const S = {
    mode: 'title', score: 0, hi: scores.best, entry: null, entryRank: 0, lastRank: 0, attractT: 0, lives: 3, wave: 0, normalCount: 0,
    time: 0, cooldown: 0, respawn: 0, demoT: 2, overT: 0, invuln: 0, diveTimer: 2, fireTimer: 3, nextWave: 0, waveDone: false,
    banner: 0, bannerText: '', lock: 0, muzzle: 0, star: 0, starOnAttack: 0, hitThisWave: false, nextLifeAt: FIRST_LIFE_AT, jolt: 0, warp: 0, sway: 0,
    bonus: false, bonusHits: 0, bonusTotal: 0,
    continues: 0, nextContinueAt: CONTINUE_EVERY, offer: false, // offer: CONTINUE? is up (out of lives), or KEEP PLAYING? (after winning)
    won: false, victory: false, fireworkT: 0, // won: beaten the mega boss this game; victory: the YOU WIN sign is up
    power: null, powerTime: 0, shield: 0, shielded: false, rapid: 0, laser: 0, plasma: 0, streak: 0, beamTick: 0, beamSfx: 0, missiles: 0,
    stress: 0, emitAcc: 0, boardKey: '', powerKey: null,
  };
  let D = difficulty(1);
  const player = { u: 0, v: PLAYER_V_MAX, h: 0.05, alive: true, bank: 0 };
  let enemies = [], shots = [], bombs = [], powers = [];
  let boss = null;

  const ctx = () => ({ L, HW, head: headLocal(), playerU: player.u });
  const worldOf = (o) => root.localToWorld(new THREE.Vector3(o.u, o.h ?? 0, -o.v));
  const alivePos = (e) => () => (e.alive ? worldOf(e) : null);
  // (a carrier becomes the dreadnought inside it)
  const bossName = () => ({ carrier: 'CARRIER', crawler: 'CRAWLER' }[boss?.kind] ?? 'DREADNOUGHT');
  const banner = (text, secs) => { S.bannerText = text; S.banner = secs; };

  // --- enemies and paths ------------------------------------------------------------------------
  function makeEnemy(key, extra) {
    const e = { key, t: TYPES[key], hp: TYPES[key].hp, alive: true, state: 'wait', delay: 0, u: 0, v: L + 2, h: 1, flash: 0, ...extra };
    enemies.push(e);
    return e;
  }

  function follow(e, curve, then, { toSlot = false, fireAt = null, diving = false, speed = D.pathSpeed } = {}) {
    e.state = 'path';
    e.fired = false;
    e.path = { curve, dur: Math.max(0.3, curve.getLength() / speed), t: 0, toSlot, fireAt, diving, then };
  }
  const toFormation = (e) => () => { e.state = 'form'; };

  function updateEnemy(e, dt) {
    e.flash = Math.max(0, e.flash - dt);
    if (e.state === 'wait' || e.state === 'hold') {
      if (e.state === 'hold') { e.u = e.slot.x + S.sway; e.v = e.slot.z; e.h = 0; }
      if ((e.delay -= dt) <= 0) e.launch();
      return;
    }
    if (e.state === 'form') { e.u = e.slot.x + S.sway; e.v = e.slot.z; e.h = 0; return; }
    const p = e.path;
    p.t += dt;
    const k = Math.min(1, p.t / p.dur);
    p.curve.getPointAt(k, tmp);
    e.u = tmp.x; e.h = tmp.y; e.v = tmp.z;
    if (p.toSlot) e.u += S.sway * k * k * k; // blend into the swaying formation
    if (p.fireAt != null && !e.fired && k >= p.fireAt) { e.fired = true; dropBomb(e); }
    if (p.diving && Math.random() < 0.5) fx.spark(e.u, e.v, e.h, e.t.color);
    if (k >= 1) p.then();
  }

  function startDive(e, kind, dir, delay = 0, du = 0) {
    e.launch = () => {
      const d = divePath(kind, new THREE.Vector3(e.u, e.h, e.v), { ...ctx(), playerU: player.u + du }, dir);
      follow(e, d.curve, () => afterDive(e, d.ends), { fireAt: d.fireAt, diving: true, speed: D.pathSpeed * (kind === 'buzz' ? 1.15 : 1) });
      if (kind === 'buzz') sfx.whoosh(alivePos(e), 2.5);
      else if (kind !== 'mini') sfx.dive(alivePos(e));
    };
    if (delay > 0) { e.state = 'hold'; e.delay = delay; } else e.launch();
  }

  function afterDive(e, ends) {
    if (ends === 'gone') { e.alive = false; return; }
    const from = new THREE.Vector3(e.u, e.h, e.v);
    const kind = ends === 'behind' ? 'overhead' : S.normalCount >= 2 && Math.random() < 0.4 ? 'climb' : 'top';
    follow(e, returnPath(kind, from, e.slot, ctx()), toFormation(e), { toSlot: true });
    if (kind === 'overhead') sfx.whoosh(alivePos(e), 2);
  }

  function dropBomb(e) {
    if (!player.alive || S.bonus || S.mode !== 'playing') return;
    const du = player.u - e.u, dv = player.v - e.v, len = Math.hypot(du, dv) || 1;
    if (dv > -0.2) return; // only fire towards the player
    bombs.push({ u: e.u, v: e.v, h: e.h, vu: (du / len) * D.bombSpeed, vv: (dv / len) * D.bombSpeed });
  }

  const visible = (e) => e.alive && e.state !== 'wait';
  const hittable = (e) => visible(e) && e.h < HIT_HEIGHT && e.v > -0.15 && e.v < L + 0.25 && Math.abs(e.u) < HW + 0.1;
  const diving = (e) => e.state === 'hold' || (e.state === 'path' && e.path.diving);

  // --- waves ------------------------------------------------------------------------------------
  function startWave() {
    S.wave++;
    S.nextWave = 0;
    S.waveDone = false;
    S.warp = 1;
    S.shielded = S.shield > 0; // had a shield at some point this wave
    enemies = [];
    if (boss) { boss.dispose(); boss = null; }
    sfx.wave();
    const kind = waveKind(S.wave);
    if (kind === 'boss') startBoss(); else if (kind === 'bonus') startBonus(); else startNormal();
  }

  function startNormal() {
    S.normalCount++;
    S.bonus = false;
    S.hitThisWave = false;
    D = difficulty(S.normalCount);
    S.diveTimer = 3;
    S.fireTimer = D.formationFireEvery;
    banner(`WAVE ${S.wave}`, 2);
    const layout = LAYOUTS[Math.min(S.normalCount - 1, LAYOUTS.length - 1)];
    const pool = S.normalCount >= 2 ? ENTRY_KINDS : ['side', 'loop'];
    const kinds = [0, 1, 2, 3].map(() => pick(pool));
    if (S.normalCount >= 2 && !kinds.includes('behind')) kinds[2 + ((Math.random() * 2) | 0)] = 'behind';
    const count = [0, 0, 0, 0];
    layout.forEach((rowStr, row) => {
      [...rowStr].forEach((key, col) => {
        if (key === '.') return;
        const g = (row < 2 ? 0 : 2) + (col < COLS / 2 ? 0 : 1);
        const j = count[g]++;
        const side = g % 2 ? 1 : -1;
        const e = makeEnemy(key, { row, col, slot: slotPos(row, col, L), delay: 0.5 + g * 2.2 + j * 0.14 });
        e.launch = () => {
          follow(e, entryPath(kinds[g], side, e.slot, ctx()), toFormation(e), { toSlot: true });
          if (j === 0 && kinds[g] === 'behind') sfx.whoosh(alivePos(e), 3);
        };
      });
    });
  }

  function startBoss() {
    S.bonus = false;
    S.hitThisWave = false;
    S.diveTimer = Infinity; // no formation to dive from
    const mega = isMegaBoss(S.wave);
    boss = (mega ? createCrawler : createBoss)({
      root, fx, sfx, L, num: S.wave / 5, bombSpeed: D.bombSpeed, headLocal, player, worldOf,
      fireBomb(u, v, h, vu, vv) { if (player.alive && S.mode === 'playing') bombs.push({ u, v, h, vu, vv }); },
      spawnMinion(u, v, h, dir, key = 'D') { startDive(makeEnemy(key, { u, v, h }), 'mini', dir); },
      dropPower(kind, u, v) { powers.push({ kind, u: clamp(u, -0.85, 0.85), v, h: 0.06 }); },
      addScore(n) { S.score += n; },
      banner,
      jolt(n) { S.jolt = Math.max(S.jolt, n); },
      bigBoom: onBigBoom,
      onDefeated(u, v) {
        const points = 5000 * (S.wave / 5) * (mega ? 2 : 1);
        S.score += points;
        banner(`${bossName()} DESTROYED +${points}`, 3);
        for (const [i, kind] of ['star', pick(DROPS), pick(DROPS), ...(mega ? ['shield', 'missile'] : [])].entries()) powers.push({ kind, u: clamp(u + (i - (mega ? 2 : 1)) * 0.2, -HW + 0.1, HW - 0.1), v, h: 0.06 });
        sfx.bonus();
      },
    });
  }

  function startBonus() {
    S.bonus = true;
    S.bonusHits = 0;
    const stage = bonusStage(bonusNumber(S.wave));
    banner(`BONUS STAGE  ${stage.name}`, 2.5);
    let n = 0;
    stage.groups.forEach(({ kind, side, type, count, mirror }, s) => {
      for (let j = 0; j < count; j++, n++) {
        // mirrored streams send pairs, one from each side at the same moment
        const from = mirror ? (j % 2 ? -side : side) : side;
        const at = mirror ? Math.floor(j / 2) : j;
        const e = makeEnemy(type, { delay: 2 + s * 3.2 + at * (kind === 'rain' ? 0.12 : 0.18) });
        e.launch = () => {
          follow(e, bonusPath(kind, from, ctx(), j), () => { e.alive = false; }, { speed: stage.speed });
          if (j === 0 && kind === 'behind') sfx.whoosh(alivePos(e), 3);
        };
      }
    });
    S.bonusTotal = n;
  }

  function newGame() {
    const skipped = opts.startWave - 1; // waves skipped with ?wave=; difficulty counts only the normal ones
    const normals = Array.from({ length: skipped }, (_, i) => waveKind(i + 1)).filter((k) => k === 'normal').length;
    Object.assign(S, { mode: 'playing', score: 0, lives: 3, wave: skipped, normalCount: normals, invuln: 2, power: null, shield: 0,
      continues: 0, nextContinueAt: CONTINUE_EVERY, offer: false, won: false, victory: false, rapid: 0, laser: 0, plasma: 0, streak: 0, missiles: 0, star: 0, starOnAttack: 0, hitThisWave: false, nextLifeAt: FIRST_LIFE_AT });
    Object.assign(player, { u: 0, v: PLAYER_V_MAX, alive: true });
    shots = []; bombs = []; powers = []; missiles = [];
    D = difficulty(Math.max(1, normals)); // (a boss or bonus wave picked with ?wave= doesn't set it)
    startWave();
  }

  // back into the same wave, as you left it, with the score kept and three new lives
  function continueGame() {
    S.continues--;
    Object.assign(S, { mode: 'playing', offer: false, lives: 3, invuln: 3 });
    Object.assign(player, { u: 0, v: PLAYER_V_MAX, alive: true });
    bombs = [];
    banner('CONTINUE', 2);
    sfx.extraLife();
  }

  // the mega boss is beaten, and with it the game. KEEP PLAYING? carries on to the next wave with everything you
  // have (it doesn't use up a continue), to play on for a higher score
  function win() {
    Object.assign(S, { mode: 'gameover', won: true, victory: true, offer: true, lock: 2, fireworkT: 0 });
    if (!opts.god) S.hi = Math.max(S.hi, S.score);
    shots = []; bombs = []; beams = []; missiles = []; powers = [];
    sfx.bonus();
    sfx.extraLife();
    input.rumble(0.6, 1, 600);
  }
  function playOn() {
    Object.assign(S, { mode: 'playing', offer: false, victory: false, invuln: 2 });
    startWave();
  }
  function fireworks(dt) {
    if ((S.fireworkT -= dt) > 0) return;
    S.fireworkT = rand(0.25, 0.6);
    fx.explode(rand(-0.9, 0.9), rand(L * 0.3, L * 0.95), rand(0.2, 0.8), pick([0xffd23a, 0x3cf0ff, 0xff40d0, 0x5dff7a, 0xff8c2e]), 60, 1.5);
  }

  // the game is really over: initials (if it made the table), then the play-again prompt
  function endGame() {
    S.offer = false;
    powers = powers.filter((p) => p.life === undefined);
    S.entryRank = opts.god ? 0 : scores.rankOf(S.score); // invincible games don't count
    S.entry = S.entryRank ? createEntry() : null;
    S.lastRank = 0;
  }

  // --- hits ---------------------------------------------------------------------------------------
  function kill(e) {
    e.alive = false;
    const big = e.key === 'F';
    if (S.bonus) { S.bonusHits++; S.score += 100; }
    else S.score += e.t.score * (diving(e) ? 2 : 1);
    fx.explode(e.u, e.v, e.h, e.t.color, big ? 90 : 40, big ? 1.6 : 1);
    if (big) onBigBoom();
    sfx.explode(worldOf(e), big);
    if (e.key === 'S' && !S.bonus) { // (not in a bonus stage: it would add targets to the count)
      for (const dir of [-1, 1]) startDive(makeEnemy('m', { u: e.u, v: e.v, h: e.h }), 'mini', dir);
    }
    // kill streak: reaching a mark drops its power-up there and then; past it, it's in the random drops too
    S.streak++;
    const unlocked = S.streak === RAPID_AT ? 'rapid' : S.streak === LASER_AT ? 'laser' : null;
    if (unlocked) {
      powers.push({ kind: unlocked, u: e.u, v: e.v, h: 0.06 });
      banner(`${S.streak} KILL STREAK  ${POWERS[unlocked].label}`, 2);
    } else if (!S.bonus && (big || Math.random() < 0.07)) {
      const pool = [...DROPS, ...(S.streak >= RAPID_AT ? ['rapid', 'rapid'] : []), ...(S.streak >= LASER_AT ? ['laser'] : []),
        ...(S.wave >= MISSILES_FROM_WAVE && S.missiles < MAX_MISSILES ? ['missile', 'missile'] : []),
        ...(S.wave >= PLASMA_FROM_WAVE ? ['plasma', 'plasma'] : [])];
      powers.push({ kind: pick(pool), u: e.u, v: e.v, h: 0.06 });
    }
  }

  // --- homing missiles -----------------------------------------------------------------------------
  // Aimed at the boss's open weak point if there's a boss, otherwise the nearest enemy that isn't already
  // targeted; it flies straight for a moment, then turns towards its target (picking another if that one
  // dies). It bursts on contact, damaging everything within SPLASH.
  function pickTarget(m) {
    if (boss && !boss.done && boss.target()) return 'boss';
    const taken = new Set(missiles.map((o) => o.target));
    let best = null, bestD = Infinity;
    for (const e of enemies) {
      if (!e.alive || !hittable(e)) continue;
      const d = Math.hypot(e.u - m.u, e.v - m.v) + (taken.has(e) ? 1 : 0);
      if (d < bestD) { best = e; bestD = d; }
    }
    return best;
  }
  const targetPos = (m) => (m.target === 'boss' ? boss?.target() : m.target?.alive && hittable(m.target) ? m.target : null);

  function launchMissile() {
    S.missiles--;
    const m = { u: player.u, v: player.v + 0.06, h: 0.07, vu: 0, vv: 1.2, age: 0, target: null };
    m.target = pickTarget(m);
    missiles.push(m);
    sfx.missile(worldOf(player));
    input.rumble(0.3, 0.2, 120);
  }

  function updateMissiles(dt) {
    for (const m of missiles) {
      m.age += dt;
      let tp = targetPos(m);
      if (!tp) { m.target = pickTarget(m); tp = targetPos(m); }
      const speed = Math.min(3.2, 1.2 + m.age * 3);
      let a = Math.atan2(m.vv, m.vu);
      if (tp && m.age > 0.15) { // turn towards the target, faster the longer it's been flying
        let d = Math.atan2(tp.v - m.v, tp.u - m.u) - a;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        a += THREE.MathUtils.clamp(d, -(5 + m.age * 4) * dt, (5 + m.age * 4) * dt);
      }
      m.vu = Math.cos(a) * speed;
      m.vv = Math.sin(a) * speed;
      m.u += m.vu * dt;
      m.v += m.vv * dt;
      const struck = (tp && near(m, tp, 0.07)) || boss?.touches(m)
        || enemies.some((e) => e.alive && hittable(e) && near(m, e, 0.07));
      if (struck) detonate(m);
      else if (m.age > 5 || m.v > L + 0.4 || m.v < -0.4 || Math.abs(m.u) > HW + 0.4) { // missed: burst harmlessly
        fx.explode(m.u, m.v, m.h, 0xffa040, 25, 0.6);
        m.dead = true;
      }
    }
    missiles = missiles.filter((m) => !m.dead);
  }

  function detonate(m) {
    m.dead = true;
    fx.explode(m.u, m.v, m.h + 0.02, 0xffa040, 110, 1.7);
    fx.explode(m.u, m.v, m.h + 0.02, 0xffffff, 40, 1.1);
    sfx.explode(worldOf(m), true);
    S.jolt = Math.max(S.jolt, 0.35);
    if (boss?.touches(m)) boss.hit(m, 6);
    for (const e of enemies) {
      if (!e.alive || !hittable(e)) continue;
      const d = Math.hypot(e.u - m.u, e.v - m.v);
      if (d > SPLASH) continue;
      e.hp -= d < 0.12 ? 3 : d < 0.22 ? 2 : 1;
      if (e.hp > 0) e.flash = 0.12; else kill(e);
    }
  }

  function extraLife(reason) {
    if (S.lives < MAX_LIVES) S.lives++;
    banner(reason ? `${reason}  EXTRA LIFE` : 'EXTRA LIFE', 2.5);
    sfx.extraLife();
    input.rumble(0.3, 0.6, 250);
  }

  // what you were holding, one of each, split between the front corners (which side gets what is random).
  // Shields are always gone by the time you die, so one comes back if you had any this wave.
  function salvage() {
    powers = powers.filter((p) => p.life === undefined);
    const held = [S.power, S.shielded && 'shield', ...['rapid', 'laser', 'plasma'].filter((k) => S[k] > 0)].filter(Boolean);
    const first = Math.random() < 0.5 ? -1 : 1;
    held.forEach((kind, i) => {
      const [u, v] = SALVAGE_SPOTS[i >> 1];
      powers.push({ kind, u: u * (i % 2 ? -first : first), v, h: 0.06, life: SALVAGE_TIME });
    });
    S.shielded = false;
  }

  function hurtPlayer() {
    if (opts.god) { S.invuln = 1; fx.explode(player.u, player.v, 0.05, 0xffffff, 20, 0.5); return; }
    S.hitThisWave = true;
    if (S.shield) {
      S.shield--;
      S.invuln = 1.2;
      sfx.shieldHit(worldOf(player));
      fx.explode(player.u, player.v, 0.05, POWERS.shield.color, 30, 0.6);
      input.rumble(0.4, 0.6, 200);
      return;
    }
    fx.explode(player.u, player.v, 0.04, 0x9ff6ff, 90, 1.2);
    sfx.death(worldOf(player));
    onBigBoom();
    input.rumble(1, 1, 500);
    S.jolt = 1;
    player.alive = false;
    bombs = [];
    beams = [];
    if (boss && !boss.done) salvage();
    S.power = null;
    S.rapid = S.laser = S.plasma = S.streak = 0;
    S.lives--;
    if (S.lives > 0) {
      S.respawn = 1.6;
    } else {
      S.mode = 'gameover';
      S.lock = 1.5; // "GAME OVER" on its own for a moment, then initials (if it made the table), then the prompt
      if (S.continues > 0) S.offer = true; else endGame();
      if (!opts.god) S.hi = Math.max(S.hi, S.score);
    }
  }

  function finishEntry() {
    const name = S.entry.initials;
    S.lastRank = scores.add(name, S.score, S.wave);
    S.entry = null;
    S.hi = scores.best;
    S.lock = 0.6; // so the press that chose OK doesn't also answer the prompt
    banner(`#${S.lastRank}  ${name}`, 3);
    sfx.pickup();
    drawTable();
  }

  // --- per-frame update -------------------------------------------------------------------------
  function update(dt) {
    S.time += dt;
    S.banner -= dt;
    S.lock -= dt;
    S.jolt = Math.max(0, S.jolt - dt * 2.5);
    S.warp = Math.max(0, S.warp - dt * 0.6);
    S.sway = Math.sin(S.time * 0.6) * 0.12;
    const playing = S.mode === 'playing';

    if (S.mode === 'gameover' && S.offer) { // CONTINUE? or KEEP PLAYING? Y / N
      if (S.lock <= 0 && input.actions.has('yes')) { if (S.victory) playOn(); else continueGame(); }
      else if (S.lock <= 0 && input.actions.has('no')) { endGame(); S.lock = 0.6; }
    } else if (S.mode === 'gameover' && S.entry) { // NEW HIGH SCORE: initials first
      if (S.lock <= 0) S.entry.handle(input.actions, input.typed ?? []);
      if (S.entry.done) finishEntry();
    } else if (S.mode === 'gameover') { // PLAY AGAIN? Y / N
      if (S.lock <= 0 && input.actions.has('yes')) newGame();
      else if (S.lock <= 0 && input.actions.has('no')) toTitle();
    } else if (input.actions.has('start') && !playing && S.lock <= 0) newGame();
    if (input.actions.has('stress')) S.stress = (S.stress + 1) % 5;

    // player
    player.steer = 0;
    if (player.alive && playing) {
      const move = input.targetU == null ? input.moveX * 1.5 * dt // controller / keyboard
        : clamp(input.targetU - player.u, -2.5 * dt, 2.5 * dt); // hand: follow the pinch, a little faster
      player.u = clamp(player.u + move, -HW + 0.09, HW - 0.09);
      const moveV = input.targetV == null ? (input.moveY ?? 0) * 1.0 * dt : clamp(input.targetV - player.v, -1.8 * dt, 1.8 * dt);
      player.v = clamp(player.v + moveV, PLAYER_V_MIN, PLAYER_V_MAX);
      player.steer = move / dt / 1.5;
      S.cooldown -= dt;
      const pattern = SHOT_PATTERNS[S.power ?? 'none'];
      const rate = S.rapid > 0 ? 0.5 : 1;
      beams = [];
      if (S.laser > 0) { // a beam from each barrel for as long as fire is held
        if (input.fire) {
          for (const [du, vu] of pattern) {
            const n = Math.hypot(vu, 4.5);
            beams.push({ u: player.u + du, v: player.v + (du ? 0.05 : 0.13), du: vu / n, dv: 4.5 / n, len: 0, end: null });
          }
          S.muzzle = 0.05;
          if ((S.beamSfx -= dt) <= 0) { sfx.laser(worldOf(player)); S.beamSfx = 0.1; }
        }
      } else if (input.fire && S.cooldown <= 0 && shots.length + pattern.length <= (S.rapid > 0 ? 10 : 5) * pattern.length) {
        for (const [du, vu] of pattern) shots.push({ u: player.u + du, v: player.v + (du ? 0.05 : 0.13), vu });
        S.cooldown = 0.16 * rate;
        S.muzzle = 0.05;
        sfx.shoot(worldOf(player));
      }
    } else beams = [];
    S.rapid = Math.max(0, S.rapid - dt);
    S.laser = Math.max(0, S.laser - dt);
    S.plasma = Math.max(0, S.plasma - dt);
    const dmg = S.plasma > 0 ? 2 : 1;
    if (player.alive && playing && input.actions.has('missile')) {
      if (S.missiles > 0) launchMissile();
      else sfx.deflect(); // a dry click: none left
    }
    updateMissiles(dt);
    if (S.power && (S.powerTime -= dt) <= 0) S.power = null;
    S.star = Math.max(0, S.star - dt);
    player.bank = lerp(player.bank, playing && player.alive ? -clamp(player.steer ?? 0, -1, 1) * 0.5 : 0, Math.min(1, dt * 10));
    S.invuln -= dt;
    if (!player.alive && playing && (S.respawn -= dt) <= 0) {
      Object.assign(player, { u: 0, v: PLAYER_V_MAX, alive: true });
      S.invuln = 2;
    }

    // attacks (normal waves, once everyone has flown in)
    const launched = !enemies.some((e) => e.alive && e.state === 'wait') && (!boss || boss.fighting);
    boss?.update(dt, playing && player.alive);
    if (playing && player.alive && !S.bonus && launched) {
      // reward for a flawless wave: held until the next wave's attacks begin, so it isn't wasted waiting
      if (S.starOnAttack > 0 && (enemies.length || boss)) {
        S.star = Math.max(S.star, S.starOnAttack);
        S.starOnAttack = 0;
        banner('INVINCIBLE', 1.5);
      }
      if ((S.diveTimer -= dt) <= 0) {
        S.diveTimer = D.diveEvery * rand(0.6, 1.3);
        const ready = enemies.filter((e) => e.alive && e.state === 'form');
        if (ready.length && enemies.filter((e) => e.alive && diving(e)).length < D.maxDivers) {
          const e = pick(ready), dir = Math.random() < 0.5 ? -1 : 1;
          if (e.key === 'F' && S.normalCount >= 2) {
            // flagship dives with up to two escorts from the row below
            startDive(e, 'solo', dir);
            ready.filter((x) => x.row === e.row + 1 && Math.abs(x.col - e.col) <= 1.5)
              .slice(0, 2).forEach((x, i) => startDive(x, 'solo', dir, 0.2 + i * 0.1, (x.col - e.col) * 0.15));
          } else {
            startDive(e, pick(S.normalCount >= 2 ? ['solo', 'solo', 'loop', 'buzz'] : ['solo', 'loop']), dir);
          }
        }
      }
      if ((S.fireTimer -= dt) <= 0) {
        S.fireTimer = D.formationFireEvery * rand(0.7, 1.3);
        const ready = enemies.filter((e) => e.alive && e.state === 'form');
        if (ready.length) dropBomb(pick(ready));
      }
    }

    // title and game over screens: the formation puts on a display, small groups peeling off in long,
    // smooth loops and gliding back into place (nothing attacks)
    if (!playing && launched && !S.bonus && !boss && (S.demoT -= dt) <= 0) {
      S.demoT = rand(1.4, 2.4);
      const ready = enemies.filter((e) => e.alive && e.state === 'form');
      if (ready.length && enemies.filter((e) => e.alive && e.state !== 'form').length < 9) {
        const lead = pick(ready), kind = pick(DEMO_KINDS), dir = lead.u < 0 ? -1 : 1;
        const group = [lead, ...ready.filter((x) => x !== lead && x.row === lead.row && Math.abs(x.col - lead.col) <= 1).slice(0, 2)];
        group.forEach((e, i) => {
          e.launch = () => follow(e, demoPath(kind, new THREE.Vector3(e.u, e.h, e.v), e.slot, ctx(), dir), toFormation(e), { toSlot: true, speed: D.pathSpeed * 0.7 });
          if (i) { e.state = 'hold'; e.delay = i * 0.3; } else e.launch();
        });
      }
    }
    for (const e of enemies) if (e.alive) updateEnemy(e, dt);
    for (const s of shots) { s.u += s.vu * dt; s.v += 4.5 * dt; }
    for (const b of bombs) { b.u += b.vu * dt; b.v += b.vv * dt; b.h = Math.max(0.03, b.h - dt * 1.2); }
    for (const p of powers) {
      if (p.life === undefined) p.v -= 0.5 * dt;
      else if (player.alive && playing) p.life -= dt; // (waits for you to be back)
    }
    shots = shots.filter((s) => s.v < L + 0.3 && Math.abs(s.u) < HW + 0.2);
    bombs = bombs.filter((b) => b.v > -0.3 && Math.abs(b.u) < HW + 0.3);

    // hits
    for (const s of shots) {
      if (boss?.hit(s, dmg)) { s.dead = true; continue; }
      for (const e of enemies) {
        if (s.dead || !hittable(e) || !near(s, e, e.key === 'F' ? 0.11 : 0.085)) continue;
        s.dead = true;
        if ((e.hp -= dmg) > 0) { e.flash = 0.12; sfx.clank(worldOf(e)); } else kill(e);
      }
    }
    shots = shots.filter((s) => !s.dead);

    // laser beams reach the far end, or stop at the boss; everything else in them is hit every tick
    const tickNow = beams.length && (S.beamTick -= dt) <= 0;
    if (tickNow) S.beamTick = LASER_TICK * (S.rapid > 0 ? 0.5 : 1);
    for (const b of beams) {
      b.len = (L + 0.3 - b.v) / b.dv;
      if (boss) {
        for (let d = 0; d < b.len; d += 0.025) {
          const p = { u: b.u + b.du * d, v: b.v + b.dv * d };
          if (boss.touches(p)) { b.len = d; b.end = p; break; }
        }
      }
      if (!tickNow) continue;
      if (b.end) boss.hit(b.end, dmg);
      for (const e of enemies) {
        if (!e.alive || !hittable(e)) continue;
        const du = e.u - b.u, dv = e.v - b.v, along = du * b.du + dv * b.dv;
        if (along < 0 || along > b.len + 0.05 || Math.abs(du * b.dv - dv * b.du) > (e.key === 'F' ? 0.1 : 0.075)) continue;
        if ((e.hp -= dmg) > 0) { e.flash = 0.12; sfx.clank(worldOf(e)); } else kill(e);
      }
    }

    if (player.alive && playing) {
      powers = powers.filter((p) => {
        if (!near(p, player, 0.14)) return p.v > -0.2 && !(p.life <= 0);
        // weapons stack: a pickup adds its time (switching weapon keeps the time you had)
        let label = POWERS[p.kind].label;
        const longer = timeScale(S.wave), starLonger = starScale(S.wave);
        if (p.kind === 'shield') {
          const most = maxShields(S.wave);
          S.shielded = true;
          if (S.shield >= most) { S.score += 1000; label = 'SHIELDS FULL  +1000'; }
          else if (++S.shield > 1) label = `SHIELD x${S.shield}`;
        }
        else if (p.kind === 'star') S.star = Math.min(MAX_STAR_TIME * starLonger, S.star + POWERS.star.time * starLonger);
        else if (p.kind === 'rapid' || p.kind === 'laser' || p.kind === 'plasma') S[p.kind] = Math.min(MAX_MOD_TIME * longer, S[p.kind] + POWERS[p.kind].time * longer);
        else if (p.kind === 'missile') {
          const got = Math.random() < DOUBLE_MISSILE_CHANCE ? 2 : 1; // now and then a pickup holds two
          if (S.missiles >= MAX_MISSILES) { S.score += 1000; label = 'MISSILES FULL  +1000'; }
          else if (got === 2) label = 'MISSILES x2';
          S.missiles = Math.min(MAX_MISSILES, S.missiles + got);
        }
        else { S.powerTime = Math.min(MAX_WEAPON_TIME * longer, (S.power ? S.powerTime : 0) + POWERS[p.kind].time * longer); S.power = p.kind; }
        banner(label, 1.5);
        fx.explode(p.u, p.v, 0.07, POWERS[p.kind].color, 40, 0.8);
        sfx.pickup();
        input.rumble(0.2, 0.4, 120);
        return false;
      });
      if (S.star > 0) { // invincible: bombs fizzle and divers that hit you are destroyed
        for (const b of bombs) if (b.h < 0.2 && near(b, player, 0.1)) { b.v = -1; fx.explode(b.u, b.v, b.h, POWERS.star.color, 8, 0.4); }
        for (const e of enemies) if (e.alive && diving(e) && e.h < 0.15 && near(e, player, 0.12)) kill(e);
      } else if (S.invuln <= 0 && !S.bonus && !(isMegaBoss(S.wave) && boss?.hpFrac <= 0)) { // (once the mega boss is beaten, you've won: nothing can take it away)
        const bomb = bombs.find((b) => b.h < 0.2 && near(b, player, 0.07));
        const rammer = enemies.find((e) => e.alive && diving(e) && e.h < 0.15 && near(e, player, 0.1));
        if (bomb) { bomb.v = -1; hurtPlayer(); }
        else if (rammer) { kill(rammer); hurtPlayer(); }
      }
    }
    enemies = enemies.filter((e) => e.alive);

    // wave end
    if (playing && !enemies.length && (!boss || boss.done)) {
      if (!S.waveDone) {
        S.waveDone = true;
        S.nextWave = 1.5;
        if (S.bonus) {
          const perfect = S.bonusHits === S.bonusTotal;
          if (perfect) { S.score += 10000; extraLife('PERFECT +10000'); }
          else banner(`HITS ${S.bonusHits}/${S.bonusTotal}`, 3);
          S.nextWave = 3.5;
          sfx.bonus();
        } else if (!S.hitThisWave) { // flawless: points, and invincibility when the next wave attacks
          const points = 500 * S.normalCount;
          S.score += points;
          S.starOnAttack = FLAWLESS_STAR;
          banner(`FLAWLESS +${points}`, 2.5);
          S.nextWave = 2.5;
          sfx.bonus();
        }
        if (isMegaBoss(S.wave) && !S.won) S.nextWave = 5; // time to enjoy it, and collect what it dropped
      } else if ((S.nextWave -= dt) <= 0) { if (isMegaBoss(S.wave) && !S.won) win(); else startWave(); }
    }

    while (S.score >= S.nextLifeAt) { S.nextLifeAt += LIFE_EVERY; if (S.mode === 'playing') extraLife(); }

    while (playing && S.mode === 'playing' && S.score >= S.nextContinueAt) {
      S.nextContinueAt += CONTINUE_EVERY;
      S.continues++;
      banner('CONTINUE EARNED', 2.5);
      sfx.extraLife();
    }

    if (S.victory) fireworks(dt);
    stressEffects(dt);
    sync();
    drawBoard();
    drawPowers();
  }

  function stressEffects(dt) {
    const n = Math.min(2000, S.stress * 500);
    const head = headLocal();
    for (let i = 0; i < n; i++) {
      const a = i * 2.399 + S.time * (0.1 + (i % 7) * 0.02), r = 3 + (i % 13) * 0.45;
      dummy.position.set(head.x + Math.cos(a) * r, ((i * 37) % 50) / 12 - 1, -head.z + Math.sin(a) * r);
      dummy.rotation.set(S.time + i, S.time * 0.7, 0);
      dummy.scale.setScalar(1.5);
      dummy.updateMatrix();
      decorMesh.setMatrixAt(i, dummy.matrix);
    }
    decorMesh.count = n;
    decorMesh.instanceMatrix.needsUpdate = true;
    S.emitAcc += S.stress * 600 * dt;
    for (; S.emitAcc >= 30; S.emitAcc -= 30) fx.explode(rand(-HW, HW), rand(0, L), 0.2, 0x66ccff, 30);
  }

  function put(mesh, index, u, h, v, rx = 0, ry = 0, rz = 0, scale = 1) {
    dummy.position.set(u, h, -v);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  }

  // Ships face where they're flying and bank into turns; in formation they face you and sway a little.
  // Heading (fx, fy, fz) is in the playfield's three.js axes: x = u, y = h, z = -v.
  let frameDt = 1 / 90;
  function orient(e, t) {
    if (e.fx === undefined) Object.assign(e, { px: e.u, ph: e.h, pv: e.v, fx: 0, fy: 0, fz: 1, yaw: 0, roll: 0 });
    let dx = e.u - e.px, dy = e.h - e.ph, dz = -(e.v - e.pv);
    e.px = e.u; e.ph = e.h; e.pv = e.v;
    const len = Math.hypot(dx, dy, dz);
    if (e.state === 'form' || e.state === 'hold' || len < 1e-5) { dx = Math.sin(t * 1.5 + (e.col ?? 0)) * 0.12; dy = 0; dz = 1; }
    else { dx /= len; dy /= len; dz /= len; }
    const k = Math.min(1, frameDt * 8); // smooth out jitter
    e.fx = lerp(e.fx, dx, k); e.fy = lerp(e.fy, dy, k); e.fz = lerp(e.fz, dz, k);
    const yaw = Math.atan2(e.fx, e.fz);
    let turn = yaw - e.yaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn)); // wrap to -pi..pi
    e.yaw = yaw;
    e.roll = lerp(e.roll, clamp(-turn / frameDt * 0.15, -1, 1), k);
  }

  function sync() {
    const t = S.time;
    ship.visible = player.alive && (S.invuln <= 0 || Math.floor(t * 12) % 2 === 0);
    ship.position.set(player.u, player.h, -player.v);
    ship.rotation.z = player.bank;
    const thrust = 1 + Math.min(1, Math.abs(player.steer ?? 0)) * 0.35;
    for (const f of flames) f.scale.set(f.userData.size, f.userData.size, f.userData.size * thrust * (0.7 + Math.random() * 0.6));
    shieldBall.visible = S.shield > 0;
    shieldBall.material.opacity = 0.08 + S.shield * 0.05; // thicker with each one you hold
    shieldBall.rotation.y = t * 2;
    shieldBall.scale.setScalar(1 + Math.sin(t * 6) * 0.04);
    starBall.visible = S.star > 0 && (S.star > 1.5 || Math.floor(t * 10) % 2 === 0); // blinks as it runs out
    starBall.scale.setScalar(1 + Math.sin(t * 14) * 0.06);
    S.muzzle -= frameDt;
    if (ship.visible) {
      for (const x of PLAYER_ENGINES) fx.glowSmall(player.u + x, player.h, player.v - 0.105, 0xff8a20, 0.9);
      if (S.shield) fx.glowBig(player.u, player.h, player.v, POWERS.shield.color, 0.27 + S.shield * 0.08 + Math.sin(t * 6) * 0.1);
      if (starBall.visible) {
        fx.glowBig(player.u, player.h, player.v, POWERS.star.color, 0.7);
        if (Math.random() < 0.6) fx.spark(player.u + rand(-0.08, 0.08), player.v - 0.05, player.h, POWERS.star.color);
      }
      fx.glowBig(player.u, player.h, player.v, 0x3fb8ff, 0.3);
      // muzzle flash, and the cannons glow in the power-up's colour while it lasts (blinking near the end)
      const muzzles = S.power ? PLAYER_MUZZLES : [0];
      const fwd = S.power ? 0.045 : 0.135;
      if (S.muzzle > 0) for (const x of muzzles) fx.glowSmall(player.u + x, player.h - 0.01, player.v + fwd, 0xd8ffff, 1.6);
      if (S.power && (S.powerTime > 2 || Math.floor(t * 8) % 2)) {
        for (const x of PLAYER_MUZZLES) fx.glowSmall(player.u + x, player.h - 0.012, player.v + 0.04, POWERS[S.power].color, 0.8);
      }
    }

    for (const m of Object.values(visuals)) m.count = 0;
    for (const e of enemies) {
      if (!visible(e)) continue;
      const m = visuals[e.key];
      orient(e, t);
      dummy.position.set(e.u, 0.06 + e.h, -e.v);
      dummy.lookAt(tmp.set(e.u + e.fx, 0.06 + e.h + e.fy, -e.v + e.fz));
      dummy.rotateZ(e.roll);
      if (SHIPS[e.key].spin) dummy.rotateY(t * SHIPS[e.key].spin);
      dummy.scale.setScalar(1 + e.flash * 2);
      dummy.updateMatrix();
      m.setColorAt(m.count, e.hp < e.t.hp ? DAMAGED : WHITE);
      m.setMatrixAt(m.count++, dummy.matrix);
      fx.glowBig(e.u, 0.06 + e.h, e.v, e.t.color, e.key === 'F' ? 0.6 : 0.3);
    }
    const [shotC, shotGlow, coreC, beamC, sparkC] = FIRE_COLOURS[S.plasma > 0 ? 1 : 0];
    shotMesh.material.color.set(shotC);
    beamCore.material.color.set(coreC);
    beamGlow.material.color.set(beamC);
    shots.forEach((s, i) => { put(shotMesh, i, s.u, 0.05, s.v, 0, Math.atan2(-s.vu, 4.5)); fx.glowSmall(s.u, 0.05, s.v, shotGlow, 0.7); });
    shotMesh.count = shots.length;
    beams.forEach((b, i) => {
      const flicker = 1 + Math.sin(t * 90 + i) * 0.25;
      dummy.position.set(b.u, 0.05, -b.v);
      dummy.rotation.set(0, Math.atan2(-b.du, b.dv), 0);
      dummy.scale.set(flicker, flicker, Math.max(0.01, b.len));
      dummy.updateMatrix();
      beamCore.setMatrixAt(i, dummy.matrix);
      dummy.scale.set(flicker * 1.4, 1, Math.max(0.01, b.len));
      dummy.updateMatrix();
      beamGlow.setMatrixAt(i, dummy.matrix);
      for (let d = 0.3; d < b.len; d += 0.35) fx.glowSmall(b.u + b.du * d, 0.05, b.v + b.dv * d, sparkC, 0.5);
      const eu = b.u + b.du * b.len, ev = b.v + b.dv * b.len; // where it hits
      fx.glowBig(eu, 0.06, ev, sparkC, 0.6);
      if (b.end && Math.random() < 0.5) fx.spark(eu, ev, 0.08, 0xffd8f0);
    });
    beamCore.count = beamGlow.count = beams.length;
    missiles.forEach((m, i) => {
      put(missileMesh, i, m.u, m.h, m.v, 0, Math.atan2(-m.vu, m.vv), 0, 1.3);
      const n = Math.hypot(m.vu, m.vv) || 1, tu = m.u - (m.vu / n) * 0.05, tv = m.v - (m.vv / n) * 0.05;
      fx.glowSmall(tu, m.h, tv, 0xffa040, 1.2); // exhaust
      if (Math.random() < 0.7) fx.spark(tu, tv, m.h, Math.random() < 0.5 ? 0x8a8a96 : 0xffa040); // smoke trail
    });
    missileMesh.count = missiles.length;
    bombs.forEach((b, i) => { put(bombMesh, i, b.u, b.h, b.v, t * 5, t * 3); fx.glowSmall(b.u, b.h, b.v, 0xff4a3a, 0.9); });
    bombMesh.count = bombs.length;
    for (const m of Object.values(powerIcons)) m.count = 0;
    let shown = 0;
    powers.forEach((p, i) => {
      if (p.life !== undefined && (p.life > SALVAGE_HURRY ? (t * 3) % 1 > 0.7 : (t * 10) % 1 > 0.5)) return; // blinked off
      const n = shown++;
      const c = POWERS[p.kind].color, h = 0.08 + Math.sin(t * 4 + i) * 0.015;
      const icon = powerIcons[p.kind];
      put(icon, icon.count++, p.u, h, p.v, 0, Math.sin(t * 2 + i) * 0.6, 0); // faces you, rocking gently
      put(ringMesh, n, p.u, h, p.v, 0.3, t * 3 + i, 0);
      ringMesh.setColorAt(n, color.set(c));
      const pulse = (t * 1.5 + i * 0.3) % 1; // ripples outwards and fades
      put(markMesh, n, p.u, 0.004, p.v, 0, 0, 0, 0.8 + pulse * 0.8);
      markMesh.setColorAt(n, color.set(c).multiplyScalar(0.8 * (1 - pulse)));
      fx.glowBig(p.u, h, p.v, c, 0.7);
    });
    ringMesh.count = markMesh.count = shown;
    const tinted = [...Object.values(visuals), ringMesh, markMesh];
    for (const m of [...tinted, ...Object.values(powerIcons), shotMesh, bombMesh, beamCore, beamGlow, missileMesh]) m.instanceMatrix.needsUpdate = true;
    for (const m of tinted) m.instanceColor.needsUpdate = true;
    fx.sync(t);
  }

  function drawPowers() {
    const rows = S.mode !== 'playing' ? [] : [
      S.star > 0 && ['INVINCIBLE', Math.ceil(S.star), '#ffd23a'],
      S.shield > 0 && ['SHIELD', `x${S.shield}`, '#60ff90'],
      S.power && [STATUS[S.power], Math.ceil(S.powerTime), S.power === 'spread' ? '#ff8c2e' : '#40e0ff'],
      S.rapid > 0 && ['RAPID', Math.ceil(S.rapid), '#a070ff'],
      S.laser > 0 && ['LASER', Math.ceil(S.laser), '#ff3ca0'],
      S.plasma > 0 && ['DAMAGE x2', Math.ceil(S.plasma), '#50ff50'],
      S.missiles > 0 && ['MISSILES', `x${S.missiles}`, '#ff8a50'],
    ].filter(Boolean);
    const key = rows.join('|');
    if (key === S.powerKey) return;
    S.powerKey = key;
    powerBoard.mesh.visible = rows.length > 0;
    const { ctx: c } = powerBoard;
    c.clearRect(0, 0, POW_W, POW_H);
    if (rows.length) {
      c.fillStyle = 'rgba(4, 8, 32, 0.6)';
      c.beginPath();
      c.roundRect(4, 4, POW_W - 8, 8 + rows.length * POW_ROW, 20);
      c.fill();
      c.textBaseline = 'middle';
      rows.forEach(([name, value, colour], i) => {
        const y = 8 + (i + 0.5) * POW_ROW;
        c.fillStyle = colour;
        c.textAlign = 'left'; fitText(c, name, 24, y, 34, 250);
        c.textAlign = 'right'; fitText(c, String(value), POW_W - 24, y, 34, 90);
      });
    }
    powerBoard.refresh();
  }

  // fill text, shrinking the font if it would be wider than maxWidth
  function fitText(c, text, x, y, size, maxWidth) {
    c.font = `bold ${size}px ui-monospace, Menlo, monospace`;
    const w = c.measureText(text).width;
    if (w > maxWidth) c.font = `bold ${Math.floor(size * maxWidth / w)}px ui-monospace, Menlo, monospace`;
    c.fillText(text, x, y);
  }

  function drawBoard() {
    const msg = S.mode === 'title' ? 'PRESS FIRE TO START'
      : S.mode === 'gameover' ? '' // the floating GAME OVER sign says it all, prompt included
        : S.banner > 0 ? S.bannerText : '';
    const status = S.mode === 'gameover' ? []
      : S.mode !== 'playing' ? (flatHud ? [] : [['MENU / ESC / TAB: OPTIONS', '#9f9']]) : [
      opts.god && ['GOD MODE', '#ffd23a'],
      S.continues > 0 && [`CONTINUE x${S.continues}`, '#ff9af5'],
      // the kill streak, and how far to the next unlock
      S.streak >= 10 && [S.streak < LASER_AT ? `STREAK ${S.streak}/${S.streak < RAPID_AT ? RAPID_AT : LASER_AT}` : `STREAK ${S.streak}`, '#9fdfff'],
    ].filter(Boolean);
    const bossBar = boss && !boss.done && !msg ? Math.ceil(boss.hpFrac * 60) : -1;
    const key = `${flatHud}|${S.score}|${S.hi}|${S.wave}|${S.lives}|${msg}|${status.map((x) => x[0]).join()}|${bossBar}|${bossName()}`;
    if (key === S.boardKey) return;
    S.boardKey = key;
    const { ctx: c, canvas } = board;
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = 'rgba(4, 8, 32, 0.6)';
    c.beginPath();
    c.roundRect(8, 8, canvas.width - 16, canvas.height - 16, 28);
    c.fill();
    c.textBaseline = 'top';
    c.textAlign = 'center';
    // three columns: small label over a big value, each value shrunk to fit its column
    [['SCORE', S.score, 190], ['WAVE', S.wave, 512], ['HI', S.hi, 834]].forEach(([label, value, x]) => {
      c.fillStyle = '#4a9fb8'; fitText(c, label, x, 22, 26, 300);
      c.fillStyle = '#7ff'; fitText(c, String(value), x, 50, 54, 300);
    });
    c.textAlign = 'left'; c.fillStyle = '#4af'; fitText(c, '▲ '.repeat(Math.max(0, S.lives)).trim(), 44, 124, 34, 260);
    c.textAlign = 'right';
    // status items right-aligned after the lives, shrunk together if they'd run into them
    c.font = 'bold 28px ui-monospace, Menlo, monospace';
    const widths = status.map(([text]) => c.measureText(text).width);
    const room = 980 - 330, want = widths.reduce((a, w) => a + w, 0) + 24 * Math.max(0, status.length - 1);
    const size = want > room ? Math.floor(28 * room / want) : 28;
    c.font = `bold ${size}px ui-monospace, Menlo, monospace`;
    let x = 980;
    for (const [text, colour] of status.reverse()) { c.fillStyle = colour; c.fillText(text, x, 128 + (28 - size) / 2); x -= c.measureText(text).width + 24 * (size / 28); }
    c.textAlign = 'center'; c.fillStyle = '#ff6af0';
    fitText(c, msg, 512, 182, 46, 940);
    if (bossBar >= 0) { // boss health
      c.fillStyle = '#ff2050'; c.textAlign = 'right'; fitText(c, bossName(), 300, 188, 34, 230);
      c.strokeStyle = '#ff2050'; c.lineWidth = 3; c.strokeRect(320, 188, 620, 34);
      c.fillRect(325, 193, 610 * (bossBar / 60), 24);
    }
    board.refresh();
  }

  // the scoreboard hangs above the far end, kept upright whatever the tilt
  // GAME OVER, floating upright over the middle of the grid: the words in layers that step back from a bright
  // face to a dark magenta, so it reads as solid lettering; it springs up, bobs and sways, and the play
  // again prompt appears under it
  const overSign = (() => {
    const group = new THREE.Group();
    const words = createPanel(1024, 256, 1.5, 0.375);
    const c = words.ctx;
    const colours = [0x2a0628, 0x4a0c46, 0x6e1266, 0x961a88, 0xc028ac, 0xffc8f6];
    const winColours = [0x2e1c02, 0x523404, 0x7c5208, 0xa8740c, 0xd89a14, 0xfff0b8]; // YOU WIN is gold
    const drawWords = (victory) => {
      c.clearRect(0, 0, 1024, 256);
      c.font = 'bold 200px ui-monospace, Menlo, monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#fff';
      c.shadowColor = '#fff';
      c.shadowBlur = 18;
      c.fillText(victory ? 'YOU WIN' : 'GAME OVER', 512, 132, 980);
      words.refresh(); // (the layers and halo all share this texture)
      colours.forEach((_, k) => group.children[k]?.material.color.set((victory ? winColours : colours)[k]));
      group.children[colours.length]?.material.color.set(victory ? 0xffb020 : 0xff40d0);
    };
    drawWords(false);
    colours.forEach((colour, k) => {
      const mat = words.mesh.material.clone();
      mat.color.set(colour);
      const layer = new THREE.Mesh(words.mesh.geometry, mat);
      layer.position.z = -(colours.length - 1 - k) * 0.007;
      group.add(layer);
    });
    const halo = new THREE.Mesh(words.mesh.geometry, words.mesh.material.clone());
    halo.material.color.set(0xff40d0);
    halo.material.blending = THREE.AdditiveBlending;
    halo.material.opacity = 0.35;
    halo.scale.set(1.04, 1.12, 1);
    halo.position.z = 0.002;
    group.add(halo);
    const prompt = createPanel(1024, 216, 1.0, 0.211); // (the last line's only used after winning)
    // redrawn when the controller changes, so the button names match the one in your hands
    const drawPrompt = () => {
      const p = prompt.ctx;
      p.clearRect(0, 0, 1024, 216);
      p.textAlign = 'center';
      p.textBaseline = 'middle';
      p.shadowColor = '#3cf0ff';
      p.shadowBlur = 14;
      p.fillStyle = '#bff8ff';
      p.font = 'bold 84px ui-monospace, Menlo, monospace';
      const keepPlaying = S.offer && S.victory;
      p.fillText(`${keepPlaying ? 'KEEP PLAYING' : S.offer ? 'CONTINUE' : 'PLAY AGAIN'}?  Y / N`, 512, 62, 990);
      p.shadowBlur = 0;
      if (keepPlaying) {
        p.fillStyle = '#ffd23a';
        p.font = 'bold 46px ui-monospace, Menlo, monospace';
        p.fillText('GO FOR THE HIGH SCORE', 512, 132, 990);
      }
      p.fillStyle = '#7fb8c8';
      p.font = '34px ui-monospace, Menlo, monospace';
      p.fillText(`controller: ${input.label?.('north') ?? 'Y'} yes   ${input.label?.('east') ?? 'B'} no${S.offer && !keepPlaying ? `   (${S.continues} left)` : ''}`, 512, keepPlaying ? 188 : 134, 990);
      prompt.refresh();
    };
    drawPrompt();
    prompt.mesh.position.set(0, -0.2975, 0.01);
    group.add(prompt.mesh);
    group.visible = false;
    root.add(group);
    return { group, prompt: prompt.mesh, drawPrompt, drawWords, victory: false, padStyle: input.padStyle, offer: false, front: group.children[colours.length - 1], halo };
  })();

  // the initials entry, under the GAME OVER words: ▲ letter ▼ for each of three, and OK
  const ENTRY_X = [300, 440, 580], OK_X = 790, EH = 340;
  const entryPanel = createPanel(1024, EH, 1.0, EH / 1024);
  entryPanel.mesh.position.set(0, -0.36, 0.012);
  entryPanel.mesh.visible = false;
  overSign.group.add(entryPanel.mesh);
  let entryKey = '';
  function drawEntry() {
    const E = S.entry, key = `${E.letters}|${E.pos}|${S.entryRank}`;
    if (key === entryKey) return;
    entryKey = key;
    const c = entryPanel.ctx;
    c.clearRect(0, 0, 1024, EH);
    c.fillStyle = 'rgba(4, 8, 32, 0.8)';
    c.beginPath(); c.roundRect(6, 6, 1012, EH - 12, 28); c.fill();
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#ffd23a'; c.font = 'bold 52px ui-monospace, Menlo, monospace';
    c.fillText(`NEW HIGH SCORE  #${S.entryRank}`, 512, 50, 980);
    ENTRY_X.forEach((x, k) => {
      const on = E.pos === k;
      c.fillStyle = on ? '#9f9' : '#3a7a5a'; c.font = 'bold 46px ui-monospace, Menlo, monospace';
      c.fillText('▲', x, 112); c.fillText('▼', x, 296);
      if (on) { c.fillStyle = 'rgba(60, 240, 255, 0.22)'; c.fillRect(x - 58, 145, 116, 118); }
      c.fillStyle = on ? '#fff' : '#bff8ff'; c.font = 'bold 112px ui-monospace, Menlo, monospace';
      c.fillText(LETTERS[E.letters[k]], x, 207);
    });
    const ok = E.pos === 3;
    if (ok) { c.fillStyle = 'rgba(60, 240, 255, 0.22)'; c.fillRect(OK_X - 90, 155, 180, 104); }
    c.fillStyle = ok ? '#fff' : '#ff6af0'; c.font = 'bold 66px ui-monospace, Menlo, monospace';
    c.fillText('OK', OK_X, 208);
    entryPanel.refresh();
  }
  // a click or pinch on the entry panel, at uv: ▲/▼ change that letter, the letter selects it, OK finishes
  function entryPoint(uv) {
    const E = S.entry;
    if (!E || S.lock > 0) return;
    const x = uv.x * 1024, y = (1 - uv.y) * EH;
    if (Math.abs(x - OK_X) < 100 && y > 130 && y < 290) { E.select(3); return; }
    const k = ENTRY_X.findIndex((cx) => Math.abs(x - cx) < 68);
    if (k < 0) return;
    if (y < 150) E.change(k, 1); else if (y > 262) E.change(k, -1); else E.select(k);
  }

  // the table, floating over the grid now and then on the title screen (arcade attract mode)
  const TH = 720;
  const tablePanel = createPanel(1024, TH, 1.3, 1.3 * TH / 1024);
  tablePanel.mesh.visible = false;
  root.add(tablePanel.mesh);
  function drawTable() {
    const c = tablePanel.ctx, t = scores.table;
    c.clearRect(0, 0, 1024, TH);
    c.fillStyle = 'rgba(4, 8, 32, 0.82)';
    c.beginPath(); c.roundRect(6, 6, 1012, TH - 12, 32); c.fill();
    c.strokeStyle = '#3cf0ff'; c.lineWidth = 4; c.stroke();
    c.textBaseline = 'middle';
    c.textAlign = 'center'; c.fillStyle = '#ff6af0'; c.font = 'bold 64px ui-monospace, Menlo, monospace';
    c.fillText('HIGH SCORES', 512, 70);
    c.font = 'bold 44px ui-monospace, Menlo, monospace';
    if (!t.length) { c.fillStyle = '#9fdfff'; c.fillText('NO SCORES YET', 512, 360); }
    t.forEach((e, i) => {
      const y = 150 + i * 56;
      c.fillStyle = i + 1 === S.lastRank ? '#ffd23a' : i === 0 ? '#ffffff' : '#9fdfff'; // your new entry stands out
      c.textAlign = 'right'; c.fillText(`${i + 1}.`, 210, y);
      c.textAlign = 'left'; c.fillText(e.n, 260, y);
      c.textAlign = 'right'; c.fillText(String(e.s), 760, y);
      c.fillStyle = '#4a9fb8'; c.fillText(e.w ? `W${e.w}` : '', 920, y);
    });
    tablePanel.refresh();
  }
  drawTable();
  // on the title screen: the demo for 12 s, then the table for 8 s, round and round
  function placeTable(dt) {
    const title = S.mode === 'title';
    S.attractT = title ? S.attractT + dt : 0;
    const k = S.attractT % 20 - 12;
    const show = title && k > 0;
    tablePanel.mesh.visible = show;
    if (!show) return;
    const pop = Math.min(1, k / 0.4) * Math.min(1, (8 - k) / 0.4); // grows in, shrinks away
    tablePanel.mesh.scale.setScalar(Math.max(0.01, pop));
    tablePanel.mesh.position.set(0, 0.55 + Math.sin(S.time * 1.2) * 0.02, -L * 0.5);
    tablePanel.mesh.rotation.set(-THREE.MathUtils.degToRad(field.tilt), 0, 0);
  }

  function placeOverSign(dt) {
    const show = S.mode === 'gameover';
    if (show && overSign.victory !== S.victory) { overSign.victory = S.victory; overSign.drawWords(S.victory); overSign.offer = null; }
    overSign.group.visible = show;
    if (show && (overSign.padStyle !== input.padStyle || overSign.offer !== S.offer)) { overSign.padStyle = input.padStyle; overSign.offer = S.offer; overSign.drawPrompt(); }
    S.overT = show ? S.overT + dt : 0;
    if (!show) return;
    const t = S.overT;
    const pop = t < 0.6 ? 1 - Math.pow(1 - t / 0.6, 3) * Math.cos(t * 9) : 1; // springs up with a little overshoot
    overSign.group.scale.setScalar(Math.max(0.01, pop));
    overSign.group.position.set(0, 0.42 + Math.sin(t * 1.4) * 0.025, -L * 0.42);
    overSign.group.rotation.set(-THREE.MathUtils.degToRad(field.tilt), Math.sin(t * 0.6) * 0.12, Math.sin(t * 0.9) * 0.02);
    overSign.halo.material.opacity = 0.25 + Math.sin(t * 3) * 0.12;
    const entering = !!S.entry && S.lock <= 0;
    overSign.prompt.visible = S.lock <= 0 && !S.entry;
    entryPanel.mesh.visible = entering;
    if (entering) drawEntry();
  }

  function placeBoard() {
    board.mesh.visible = !flatHud;
    board.mesh.position.set(0, 0.55, -(L + 0.35));
    board.mesh.rotation.x = -THREE.MathUtils.degToRad(field.tilt);
  }

  // the title screen shows wave 1 flying in
  function toTitle() {
    S.mode = 'title';
    S.victory = false;
    S.lock = 0.5;
    S.wave = 0;
    shots = []; bombs = []; powers = []; beams = []; missiles = [];
    startWave();
    S.wave = 0;
    S.normalCount = 0;
  }
  toTitle();

  return {
    update(dt) { frameDt = Math.max(dt, 1e-3); fx.step(dt); update(dt); placeBoard(); placeOverSign(dt); placeTable(dt); },
    get joltOffset() { return S.jolt * 0.03 * Math.sin(S.time * 50); },
    // stars cruise faster every wave (about 35 m/s by wave 10) with a surge as each new wave starts
    get starSpeed() { return Math.min(50, 4 + Math.max(0, S.wave - 1) * 3.5) + S.warp * 12; },
    get stress() { return S.stress; },
    get boardCanvas() { return board.canvas; },
    get powersCanvas() { return powerBoard.canvas; },
    get flatHud() { return flatHud; },
    get boardMesh() { return board.mesh; },
    set flatHud(on) { flatHud = on; S.boardKey = ''; },
    // what the music should be doing
    get playerU() { return player.u; },
    get playerPos() { return { u: player.u, v: player.v }; },
    playerVRange: { vMin: PLAYER_V_MIN, vMax: PLAYER_V_MAX },
    get playing() { return S.mode === 'playing'; },
    get missiles() { return S.missiles; },
    get offering() { return S.mode === 'gameover' && S.offer; }, // the prompt is CONTINUE? (or KEEP PLAYING?) rather than PLAY AGAIN?
    get victory() { return S.victory; },
    get prompting() { return S.mode === 'gameover'; },
    // initials entry: letter keys and buttons belong to it while it's up
    get entering() { return S.mode === 'gameover' && !!S.entry; },
    get entry() { return S.mode === 'gameover' && S.lock <= 0 ? S.entry : null; },
    get entryMesh() { return entryPanel.mesh.visible ? entryPanel.mesh : null; },
    entryPoint,
    entryTap(slot, dir) { if (S.entry && S.lock <= 0) { if (dir) S.entry.change(slot, dir); else S.entry.select(slot); } },
    refreshScores() { S.hi = scores.best; drawTable(); }, // the play-again prompt is up (or about to be)
    get music() {
      const scene = S.mode === 'title' ? 'title' : S.victory ? 'victory' : S.mode === 'gameover' ? 'gameover'
        : boss && !boss.done ? 'boss' : S.bonus && enemies.length ? 'bonus'
          : enemies.length && !enemies.some((e) => e.state === 'wait') ? 'attack' : 'entry';
      const bpm = { title: 96, gameover: 80, victory: 112, boss: 92, bonus: 118 }[scene] ?? Math.min(132, 100 + 2 * S.normalCount);
      return { scene, bpm, diving: enemies.some((e) => e.alive && diving(e)) };
    },
    get state() { // read-only snapshot, for debugging and tests
      return { mode: S.mode, wave: S.wave, score: S.score, lives: S.lives, bonus: S.bonus, boss: boss ? (boss.done ? 'done' : boss.fighting ? 'fight' : 'other') : null, bossHp: boss?.hpFrac, power: S.power, powerTime: S.powerTime, shield: S.shield, continues: S.continues, offer: S.offer, star: S.star, rapid: S.rapid, laser: S.laser, plasma: S.plasma, won: S.won, victory: S.victory, streak: S.streak, beams: beams.length,
        enemies: enemies.length, states: enemies.map((e) => e.state + (e.path?.diving ? '*' : '')).join(','), banner: S.banner > 0 ? S.bannerText : '' };
    },
    get counts() { return `enemies ${enemies.filter(visible).length}  particles ${fx.particleCount}  decor ${decorMesh.count}`; },
  };
}
