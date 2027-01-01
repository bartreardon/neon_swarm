import * as THREE from 'three';
import { part, pair, merge, shipMaterial, RAD, NOSE } from './ships.js';

// Bosses, every 5th wave. The dreadnought has two weapon pods on pylons and a glowing core caged in armour
// plates, inside a blue shield that turns every shot away until both pods are destroyed (spinning red
// target markers show what can be hit). The core's plates blow off as it takes damage; it fires sweeping
// bursts, launches drone minions and swoops forward. Damage shows progressively: wrecked pods leave burning
// stumps, the hull reddens, sparks increase. Models are built facing +z (towards the player).
//
// It gets harder with each boss (num = 1, 2, 3, ...), and each step keeps the ones before:
//   1-2  the dreadnought
//   3-4  one pod is shielded until the other is destroyed
//   5-6  the pods break away now and then, fly a loop down the field firing at you, and come back
//   7+   the carrier, a bigger ship with the same tricks; when it's destroyed, the dreadnought it was
//        carrying breaks out of the wreck and has to be beaten too (as it was at boss 1)

const HULL = 0x4a1868, PLATE = 0x8a2aa8, ACCENT = 0xff2050, CORE = 0xff3040, METAL = 0x5a5070, HOT = 0xffa030;
const C_HULL = 0x24304a, C_PLATE = 0x3a6a8a, C_ACCENT = 0xff8a20; // the carrier: gunmetal and amber
const SHIELD = 0x3cc8ff, TARGET = 0xff3040;
const PLATE_ORDER = [3, 0, 1, 2]; // which plate goes first as the core is damaged
const glowMat = (color, opacity, extra = {}) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, ...extra,
});

// Sizes the fight logic needs: where the pods and core sit (boss-local, +z towards the player), and how
// close a shot has to be to hit each part.
const DIMS = {
  dreadnought: { podX: 0.3, podZ: -0.02, core: [0, 0.05, 0.1], podR: 0.1, coreR: 0.1, hullR: 0.17, hullZ: 0.05, shieldR: 0.1, ring: 1 },
  carrier: { podX: 0.5, podZ: 0.02, core: [0, 0.07, 0.14], podR: 0.14, coreR: 0.13, hullR: 0.3, hullZ: 0.04, shieldR: 0.15, ring: 1.4 },
};

export function cage(size, plateColor, core) { // four armour plates around the core: front, left, right, top
  const [w, h, d] = size, [cx, cy, cz] = core, t = 0.012 * (w / 0.11);
  return [
    [[w, h, t], [cx, cy, cz + d / 2 + t]],
    [[t, h, d], [cx - w / 2 - t / 2, cy, cz]],
    [[t, h, d], [cx + w / 2 + t / 2, cy, cz]],
    [[w, t, d], [cx, cy + h / 2 + t / 2, cz]],
  ].map(([s, p]) => {
    const m = new THREE.Mesh(merge([part(new THREE.BoxGeometry(...s), plateColor)]), shipMaterial(0.45));
    m.position.set(...p);
    return m;
  });
}

function dreadnoughtParts() {
  const D = DIMS.dreadnought;
  const hull = new THREE.Mesh(merge([
    part(new THREE.OctahedronGeometry(0.12), HULL, { s: [1.4, 0.55, 2.2] }),
    part(new THREE.BoxGeometry(0.03, 0.05, 0.36), ACCENT, { p: [0, 0.05, -0.06] }), // spine
    ...pair((s) => part(new THREE.BoxGeometry(0.24, 0.016, 0.08), HULL, { p: [s * 0.15, 0, -0.03], r: [0, s * -10 * RAD, s * -6 * RAD] })), // pylons
    ...pair((s) => part(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 8), METAL, { p: [s * 0.255, 0, D.podZ], r: [0, 0, Math.PI / 2] })), // pod mounts
    ...pair((s) => part(new THREE.BoxGeometry(0.006, 0.08, 0.1), ACCENT, { p: [s * 0.07, 0.05, -0.18], r: [0, 0, s * -22 * RAD] })), // tail fins
    ...[-0.06, 0, 0.06].map((x) => part(new THREE.CylinderGeometry(0.022, 0.028, 0.04, 8), METAL, { p: [x, 0, -0.27], r: NOSE })),
    ...[-0.06, 0, 0.06].map((x) => part(new THREE.SphereGeometry(0.02, 8, 6), HOT, { p: [x, 0, -0.29] })),
    ...pair((s) => part(new THREE.SphereGeometry(0.012, 6, 4), ACCENT, { p: [s * 0.1, 0.03, 0.05] })), // running lights
  ]), shipMaterial(0.5));
  const core = new THREE.Mesh(merge([part(new THREE.IcosahedronGeometry(0.05, 1), CORE)]), shipMaterial(0.3));
  const pods = [-1, 1].map((s) => new THREE.Mesh(merge([
    part(new THREE.CylinderGeometry(0.05, 0.06, 0.2, 8), PLATE, { r: NOSE }),
    part(new THREE.ConeGeometry(0.05, 0.06, 8), HULL, { p: [0, 0, -0.13], r: [-Math.PI / 2, 0, 0] }),
    ...pair((b) => part(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 6), METAL, { p: [b * 0.025, -0.02, 0.12], r: NOSE })),
    part(new THREE.SphereGeometry(0.018, 8, 6), CORE, { p: [0, 0.035, 0.06] }),
    part(new THREE.BoxGeometry(0.004, 0.05, 0.08), ACCENT, { p: [s * 0.05, 0.03, -0.03] }),
  ]), shipMaterial(0.5)));
  return { hull, core, pods, plates: cage([0.11, 0.07, 0.11], PLATE, D.core) };
}

// the carrier: a broad armoured deck with a hangar mouth at the front, a bridge tower, heavy turret pods on
// outrigger arms and a bank of engines; the core sits in a raised housing in the middle of the deck
// (the crawler's body is the same hull in its own colours, without the arms: crawler.js)
export function carrierHull({ hull: C_HULL, plate: C_PLATE, accent: C_ACCENT, metal = METAL }, arms = true) {
  const D = DIMS.carrier;
  return merge([
    part(new THREE.CylinderGeometry(0.24, 0.28, 0.07, 6), C_HULL, { s: [1.25, 1, 1.35], r: [0, Math.PI / 6, 0] }), // deck
    part(new THREE.BoxGeometry(0.2, 0.05, 0.05), 0x0a0c16, { p: [0, -0.005, 0.33] }), // hangar mouth
    part(new THREE.BoxGeometry(0.24, 0.012, 0.012), C_ACCENT, { p: [0, 0.024, 0.355] }), // hangar lights
    part(new THREE.BoxGeometry(0.08, 0.09, 0.1), C_PLATE, { p: [0, 0.07, -0.2] }), // bridge tower
    part(new THREE.BoxGeometry(0.1, 0.02, 0.03), C_ACCENT, { p: [0, 0.1, -0.15] }), // bridge windows
    ...(!arms ? [] : pair((s) => part(new THREE.BoxGeometry(0.3, 0.03, 0.1), C_HULL, { p: [s * 0.36, 0, D.podZ], r: [0, 0, s * -4 * RAD] }))), // outrigger arms
    ...(!arms ? [] : pair((s) => part(new THREE.CylinderGeometry(0.045, 0.045, 0.06, 8), metal, { p: [s * 0.42, 0, D.podZ], r: [0, 0, Math.PI / 2] }))), // pod mounts
    ...pair((s) => part(new THREE.BoxGeometry(0.012, 0.03, 0.34), C_ACCENT, { p: [s * 0.2, 0.04, 0] })), // deck stripes
    ...[-0.15, -0.05, 0.05, 0.15].map((x) => part(new THREE.CylinderGeometry(0.03, 0.038, 0.06, 8), metal, { p: [x, 0, -0.38], r: NOSE })),
    ...[-0.15, -0.05, 0.05, 0.15].map((x) => part(new THREE.SphereGeometry(0.028, 8, 6), HOT, { p: [x, 0, -0.41] })),
    part(new THREE.CylinderGeometry(0.1, 0.12, 0.05, 8), C_PLATE, { p: [0, 0.035, D.core[2]] }), // core housing
  ]);
}
function carrierParts() {
  const D = DIMS.carrier;
  const hull = new THREE.Mesh(carrierHull({ hull: C_HULL, plate: C_PLATE, accent: C_ACCENT }), shipMaterial(0.5));
  const core = new THREE.Mesh(merge([part(new THREE.IcosahedronGeometry(0.07, 1), 0xff6020)]), shipMaterial(0.3));
  const pods = [-1, 1].map((s) => new THREE.Mesh(merge([
    part(new THREE.CylinderGeometry(0.07, 0.085, 0.28, 8), C_PLATE, { r: NOSE }),
    part(new THREE.ConeGeometry(0.07, 0.08, 8), C_HULL, { p: [0, 0, -0.18], r: [-Math.PI / 2, 0, 0] }),
    part(new THREE.CylinderGeometry(0.045, 0.05, 0.04, 8), METAL, { p: [0, 0.07, 0.02] }), // turret
    ...pair((b) => part(new THREE.CylinderGeometry(0.009, 0.009, 0.14, 6), METAL, { p: [b * 0.018, 0.075, 0.1], r: NOSE })),
    ...pair((b) => part(new THREE.CylinderGeometry(0.01, 0.01, 0.12, 6), METAL, { p: [b * 0.04, -0.03, 0.16], r: NOSE })),
    part(new THREE.SphereGeometry(0.022, 8, 6), 0xff6020, { p: [0, 0.05, 0.08] }),
    part(new THREE.BoxGeometry(0.006, 0.06, 0.12), C_ACCENT, { p: [s * 0.075, 0.03, -0.04] }),
  ]), shipMaterial(0.5)));
  return { hull, core, pods, plates: cage([0.16, 0.1, 0.16], C_PLATE, D.core) };
}

export function buildBossModel(kind = 'dreadnought') {
  const D = DIMS[kind];
  const { hull, core, pods, plates } = kind === 'carrier' ? carrierParts() : dreadnoughtParts();
  const group = new THREE.Group();
  core.position.set(...D.core);
  pods.forEach((pod, i) => pod.position.set((i ? 1 : -1) * D.podX, 0, D.podZ));

  // a shield is a faint bubble with a hex-like wire shell: one round the core, and one for each pod
  // (used when that pod is the shielded one)
  const bubble = (r) => {
    const g = new THREE.Group();
    g.add(
      new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), glowMat(SHIELD, 0.1)),
      new THREE.Mesh(new THREE.IcosahedronGeometry(r * 1.02, 1), glowMat(SHIELD, 0.35, { wireframe: true })),
    );
    return g;
  };
  const shield = bubble(D.shieldR);
  shield.position.set(...D.core);
  const podShields = pods.map((pod) => {
    const b = bubble(D.podR * 1.25);
    b.visible = false;
    pod.add(b);
    return b;
  });

  // target markers: four arcs circling each pod, lying flat so they read from above
  const arcs = new THREE.RingGeometry(0.095 * D.ring, 0.115 * D.ring, 6, 1, 0, Math.PI / 3);
  const markers = pods.map((pod) => {
    const marker = new THREE.Group();
    for (let k = 0; k < 4; k++) {
      const arc = new THREE.Mesh(arcs, glowMat(TARGET, 0.7, { side: THREE.DoubleSide }));
      arc.rotation.set(-Math.PI / 2, 0, (k * Math.PI) / 2);
      marker.add(arc);
    }
    marker.visible = false;
    pod.add(marker);
    return marker;
  });

  group.add(hull, core, ...pods, ...plates, shield);
  return { group, hull, core, pods, plates, shield, podShields, markers, dims: D, kind };
}

const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (t) => t * t * (3 - 2 * t);
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;
const WHITE = new THREE.Color(1, 1, 1), SCORCHED = new THREE.Color(1, 0.45, 0.4);
const DETACH_EVERY = 13, DETACH_TIME = 6; // seconds between pod sorties, and how long one lasts

// api: { root, fx, sfx, L, num, bombSpeed, headLocal(), player, worldOf(o), fireBomb(u, v, h, vu, vv),
//        spawnMinion(u, v, h, dir), dropPower(kind, u, v), addScore(n), banner(text, secs), jolt(n), bigBoom(), onDefeated() }
// opts.inner: the dreadnought breaking out of a destroyed carrier, at opts.from { u, v, h }
export function createBoss(api, opts = {}) {
  const { root, fx, sfx, L } = api;
  const num = opts.inner ? 1 : api.num;
  const kind = !opts.inner && num >= 7 ? 'carrier' : 'dreadnought';
  const shieldedPodTier = !opts.inner && num >= 3, detachTier = !opts.inner && num >= 5;
  const M = buildBossModel(kind);
  const D = M.dims;
  root.add(M.group);
  const hpNum = Math.min(num, 8); // capped, so late bosses aren't endless (the carrier also has the dreadnought inside)
  const podHp = Math.round(10 + 4 * hpNum), coreHp = Math.round(36 + 12 * hpNum), maxHp = podHp * 2 + coreHp;
  const B = {
    u: 0, v: L + 1, h: 1.5, t: 0, ft: 0, state: opts.inner ? 'emerge' : 'enter', pods: [podHp, podHp], core: coreHp,
    flash: new Map(), fireT: 2, burstT: 3, aimT: 1.5, minionT: 6, swoopT: -1, nextSwoop: 10, burstOffset: 0,
    dieT: 0, boomT: 0, bank: 0, lastU: 0, sway: 0, yaw: null, pitch: 0, yawEnd: null, done: false, shieldFlash: 0, podFlash: [0, 0], deflects: 0, hintT: 0,
    shieldedPod: shieldedPodTier ? (Math.random() < 0.5 ? 0 : 1) : -1, detachT: 8,
  };
  // pods: attached, or out on a sortie (in playfield coordinates, flying a loop relative to their mount)
  const P = [0, 1].map(() => ({ out: false, t: 0, u: 0, v: 0, h: 0, fireT: 1 }));
  const debris = [];
  const tint = new THREE.Color(), podTint = new THREE.Color(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  let inner = null; // the dreadnought, once the carrier is destroyed

  const head = api.headLocal();
  const V = (u, h, v) => new THREE.Vector3(u, h, v);
  // flies in from behind the player, low over their head, out over the field, then turns to face them
  const enter = new THREE.CatmullRomCurve3([
    V(head.x + 1.6, head.y + 1.8, head.z - 3.5), V(head.x + 0.5, head.y + 0.9, head.z + 0.4),
    V(0, 0.9, L * 0.45), V(0, 0.14, L * 0.78),
  ], false, 'centripetal');
  const ENTER_TIME = 5.5, EMERGE_TIME = 2.5;
  if (opts.inner) {
    Object.assign(B, opts.from);
    M.group.scale.setScalar(0.3);
    api.banner('THE DREADNOUGHT BREAKS FREE', 2.5);
  } else {
    api.banner(`${kind.toUpperCase()} APPROACHING`, 4);
    sfx.whoosh(() => (B.done ? null : api.worldOf(B)), 4);
  }

  const podsAlive = () => B.pods.filter((h) => h > 0).length;
  const podHome = (i) => ({ u: B.u + (i ? 1 : -1) * D.podX, v: B.v - D.podZ, h: B.h });
  const podPos = (i) => (P[i].out ? P[i] : podHome(i));
  const podShielded = (i) => i === B.shieldedPod && B.pods[1 - i] > 0;
  const corePos = () => ({ u: B.u, v: B.v - D.core[2], h: B.h + D.core[1] });
  const hullPos = () => ({ u: B.u, v: B.v + D.hullZ });
  const dist = (a, b) => Math.hypot(a.u - b.u, a.v - b.v);

  function aimAt(from, spread, speed) {
    const p = api.player;
    const a = Math.atan2(p.v - from.v, p.u - from.u) + spread;
    api.fireBomb(from.u, from.v, from.h, Math.cos(a) * speed, Math.sin(a) * speed);
  }

  function shatter(at, big) { // a shield going down
    fx.explode(at.u, at.v, at.h + 0.05, SHIELD, big ? 70 : 45, big ? 1.2 : 0.9);
    sfx.shieldHit(api.worldOf(at));
  }

  function destroyPod(i) {
    const p = podPos(i);
    M.pods[i].visible = false;
    P[i].out = false; // (if it was out on a sortie, it doesn't come back)
    fx.explode(p.u, p.v, p.h + 0.05, kind === 'carrier' ? C_PLATE : PLATE, 80, 1.6);
    fx.explode(p.u, p.v, p.h + 0.05, HOT, 40, 1.2);
    sfx.explode(api.worldOf(p), true);
    api.bigBoom();
    api.jolt(0.6);
    api.addScore(500 * num);
    const other = 1 - i, inwards = p.u > 0 ? -0.2 : 0.2;
    api.dropPower(Math.random() < 0.5 ? 'double' : 'spread', p.u, p.v);
    if (kind === 'carrier') api.dropPower(B.pods[other] > 0 ? 'shield' : 'rapid', clamp(p.u, -0.85, 0.85) + inwards, p.v);
    if (other === B.shieldedPod && B.pods[other] > 0) { // the other pod's shield goes down
      M.podShields[other].visible = false;
      shatter(podPos(other), false);
      api.banner('POD SHIELD DOWN', 2);
    }
    if (!podsAlive()) { // the core's shield goes down
      M.shield.visible = false;
      shatter(corePos(), true);
      api.banner('SHIELD DOWN  HIT THE CORE', 2.5);
    }
  }

  function detachPlate() {
    const plate = M.plates[PLATE_ORDER.find((i) => M.plates[i].parent === M.group)];
    if (!plate) return;
    root.attach(plate); // keep its place in the world as it leaves the boss
    tmp.copy(plate.position).sub(M.group.position).normalize();
    debris.push({ mesh: plate, vel: tmp.clone().multiplyScalar(0.8).add(V(0, 0.9, 0)), spin: V(rand(-6, 6), rand(-6, 6), rand(-6, 6)), life: 2.5 });
    const c = corePos();
    fx.explode(c.u, c.v, c.h + 0.05, PLATE, 30, 1);
    sfx.clank(api.worldOf(c));
  }

  function die() {
    B.state = 'dying';
    B.dieT = 0;
    api.banner(`${kind.toUpperCase()} DESTROYED`, 3);
  }

  function hitFlash(mesh) { B.flash.set(mesh, 0.1); }

  function deflected(s, at, which) {
    fx.explode(s.u, s.v, at.h + 0.05, SHIELD, 5, 0.35);
    sfx.deflect(api.worldOf(at));
    if (which < 0) B.shieldFlash = 0.25; else B.podFlash[which] = 0.25;
    // keep hitting a shield and you're told why it isn't working
    if (++B.deflects >= 8 && B.hintT <= 0) {
      api.banner(which < 0 ? 'SHIELDED  SHOOT THE PODS' : 'SHIELDED  SHOOT THE OTHER POD', 2);
      B.hintT = 8;
      B.deflects = 0;
    }
  }

  // does a point touch the boss? (the same shapes hit() uses; laser beams and missiles stop there)
  function touches(s) {
    if (inner) return inner.touches(s);
    if (B.state !== 'fight') return false;
    return [0, 1].some((i) => B.pods[i] > 0 && dist(s, podPos(i)) < D.podR) || dist(s, corePos()) < D.coreR
      || dist(s, hullPos()) < D.hullR;
  }

  // a shot that touches the boss is absorbed (returns true); damage depends on what it hits
  function hit(s, dmg = 1) {
    if (inner) return inner.hit(s, dmg);
    if (B.state !== 'fight') return false;
    for (const i of [0, 1]) {
      if (B.pods[i] > 0 && dist(s, podPos(i)) < D.podR) {
        if (podShielded(i)) { deflected(s, podPos(i), i); return true; }
        hitFlash(M.pods[i]);
        api.addScore(10 * dmg);
        B.pods[i] -= dmg;
        if (B.pods[i] <= 0) destroyPod(i);
        else sfx.clank(api.worldOf(podPos(i)));
        return true;
      }
    }
    const c = corePos();
    if (dist(s, c) < D.coreR) {
      if (podsAlive()) { deflected(s, c, -1); return true; } // shielded: the shot bounces off, doing nothing
      hitFlash(M.core);
      api.addScore(10 * dmg);
      B.core -= dmg;
      const platesLeft = Math.max(0, Math.ceil((Math.max(0, B.core) / coreHp) * 5) - 1);
      while (M.plates.filter((p) => p.parent === M.group).length > platesLeft) detachPlate();
      if (B.core <= 0) die();
      else sfx.clank(api.worldOf(c));
      return true;
    }
    if (dist(s, hullPos()) < D.hullR) { // the hull soaks up stray shots, harmlessly
      fx.explode(s.u, s.v, B.h + 0.05, 0x888899, 3, 0.25);
      return true;
    }
    return false;
  }

  // what a homing missile should aim for: a pod it can damage, else the core once it's exposed
  function target() {
    if (inner) return inner.target();
    if (B.state !== 'fight') return null;
    const open = [0, 1].filter((i) => B.pods[i] > 0 && !podShielded(i));
    if (open.length) return podPos(open[0]);
    return podsAlive() ? null : corePos();
  }

  // --- pod sorties (from boss 5): break away, loop down the field firing, and come back ---
  function launchPods() {
    for (const i of [0, 1]) {
      if (B.pods[i] <= 0) continue;
      const pod = M.pods[i];
      Object.assign(P[i], podHome(i), { out: true, t: 0, fireT: 0.8 });
      root.attach(pod);
      const p = podHome(i);
      fx.explode(p.u, p.v, p.h + 0.03, HOT, 20, 0.6);
      sfx.whoosh(() => (P[i].out && B.pods[i] > 0 ? api.worldOf(P[i]) : null), 1.5);
    }
    api.banner('PODS DETACHING', 1.5);
  }
  function flyPod(i, dt, attacking) {
    const s = P[i], pod = M.pods[i];
    s.t += dt;
    const k = Math.min(1, s.t / DETACH_TIME);
    const side = i ? 1 : -1, home = podHome(i);
    // a loop: out to the side and down the field, crossing back, ending where it started on its mount
    const at = (kk) => ({
      u: home.u + side * 0.45 * Math.sin(2 * Math.PI * kk) - side * 0.25 * Math.sin(Math.PI * kk),
      v: home.v - L * 0.42 * Math.sin(Math.PI * kk),
      h: home.h + 0.1 * Math.sin(Math.PI * kk),
    });
    Object.assign(s, at(k));
    const next = at(Math.min(1, k + 0.02));
    pod.position.set(s.u, s.h, -s.v);
    if (k < 0.98) pod.lookAt(root.localToWorld(tmp2.set(next.u, next.h, -next.v)));
    fx.glowSmall(s.u, s.h, s.v + 0.12, HOT, 0.9); // its engine
    if (attacking && (s.fireT -= dt) <= 0) { s.fireT = 1.1; aimAt(s, 0, api.bombSpeed); }
    if (k >= 1) { // back on its mount
      s.out = false;
      M.group.attach(pod);
      pod.position.set(side * D.podX, 0, D.podZ);
      pod.rotation.set(0, 0, 0);
    }
  }

  function update(dt, attacking) {
    if (inner) { inner.update(dt, attacking); updateDebris(dt); return; }
    B.t += dt;
    if (B.state === 'enter') {
      const k = Math.min(1, B.t / ENTER_TIME);
      const p = enter.getPointAt(smooth(k));
      const ahead = enter.getPointAt(Math.min(1, smooth(k) + 0.01));
      B.u = p.x; B.h = p.y; B.v = p.z;
      // nose along the flight path, turning round to face the player over the last part of the entry.
      // Blended as angles, with the turn's direction picked once: flying away, the path and the final
      // facing are ~180 degrees apart, and a shortest-way blend flips sides as the path curves.
      const dx = ahead.x - p.x, dy = ahead.y - p.y, dz = -(ahead.z - p.z), flat = Math.hypot(dx, dz);
      if (flat > 1e-5) {
        let yaw = Math.atan2(dx, dz);
        if (B.yaw !== null) { while (yaw - B.yaw > Math.PI) yaw -= Math.PI * 2; while (yaw - B.yaw < -Math.PI) yaw += Math.PI * 2; }
        B.yaw = yaw;
        B.pitch = -Math.atan2(dy, flat);
      }
      const turn = smooth(Math.max(0, (k - 0.65) / 0.35));
      if (turn > 0 && B.yawEnd === null) B.yawEnd = Math.round(B.yaw / (Math.PI * 2)) * Math.PI * 2; // facing the player
      M.group.rotation.set(B.pitch * (1 - turn), lerp(B.yaw ?? 0, B.yawEnd ?? 0, turn), 0, 'YXZ');
      if (k >= 1) {
        M.group.rotation.set(0, 0, 0, 'XYZ');
        B.state = 'fight';
        B.ft = 0;
        api.banner(B.shieldedPod >= 0 ? 'ONE POD IS SHIELDED  HIT THE OTHER' : 'DESTROY THE PODS', 2.5);
        if (B.shieldedPod >= 0) M.podShields[B.shieldedPod].visible = true;
      }
    } else if (B.state === 'emerge') { // breaking out of the carrier's wreck: grows, rises into place
      const k = Math.min(1, B.t / EMERGE_TIME);
      M.group.scale.setScalar(lerp(0.3, 1, smooth(k)));
      B.h = lerp(opts.from.h, 0.14, smooth(k));
      B.v = lerp(opts.from.v, L * 0.78, smooth(k));
      M.group.rotation.set(0, (1 - smooth(k)) * Math.PI * 2, 0);
      if (Math.random() < 0.5) fx.spark(B.u + rand(-0.2, 0.2), B.v + rand(-0.2, 0.2), B.h, HOT);
      if (k >= 1) { B.state = 'fight'; B.ft = 0; api.banner('DESTROY THE PODS', 2); }
    } else if (B.state === 'fight') {
      B.ft += dt;
      const coreOnly = !podsAlive();
      const pace = coreOnly ? 1.4 : 1;
      const out = P[0].out || P[1].out;
      let v = L * 0.78 + Math.sin(B.ft * 0.27) * 0.1;
      // swoop: every so often lunge down the field, hold, and pull back (not while the pods are out)
      if ((B.nextSwoop -= dt) <= 0 && B.swoopT < 0 && !out) B.swoopT = 0;
      let swoop = 0;
      if (B.swoopT >= 0) {
        B.swoopT += dt;
        swoop = B.swoopT < 1.5 ? smooth(B.swoopT / 1.5) : B.swoopT < 3.5 ? 1 : smooth(Math.max(0, 1 - (B.swoopT - 3.5) / 1.5));
        if (B.swoopT > 5) { B.swoopT = -1; B.nextSwoop = Math.max(6, 12 - num); }
      }
      B.lastU = B.u;
      B.sway += dt * 0.4 * pace; // advanced, not recomputed: a change of pace mustn't jump it across the field
      B.u = Math.sin(B.sway) * (kind === 'carrier' ? 0.35 : 0.5);
      B.v = lerp(v, L * 0.45, swoop);
      B.h = 0.14 + Math.sin(B.ft * 1.7) * 0.02;
      B.bank = lerp(B.bank, THREE.MathUtils.clamp(-(B.u - B.lastU) / dt * 0.8, -0.4, 0.4), Math.min(1, dt * 4));
      M.group.rotation.set(swoop * 0.25, Math.sin(B.ft * 0.5) * 0.08, B.bank);

      if (detachTier && !coreOnly && B.swoopT < 0 && !out && (B.detachT -= dt) <= 0) { B.detachT = DETACH_EVERY; launchPods(); }
      for (const i of [0, 1]) if (P[i].out && B.pods[i] > 0) flyPod(i, dt, attacking);

      if (attacking) {
        const speed = api.bombSpeed * 0.9;
        if (!coreOnly && !out && (B.fireT -= dt * (swoop > 0.5 ? 1.6 : 1)) <= 0) { // pods: aimed three-shot fans, alternating
          B.fireT = Math.max(0.8, 1.9 - 0.15 * num);
          const alive = [0, 1].filter((i) => B.pods[i] > 0);
          const i = alive[Math.floor(B.ft) % alive.length];
          const from = { ...podPos(i), v: podPos(i).v - 0.15 };
          for (const a of [-0.25, 0, 0.25]) aimAt(from, a, speed);
        }
        if (coreOnly && (B.burstT -= dt) <= 0) { // core: a sweeping fan towards the player's side of the field
          B.burstT = Math.max(1.5, 3 - 0.2 * num);
          B.burstOffset = (B.burstOffset + 0.17) % 0.35;
          const c = corePos();
          for (let k = 0; k < 9; k++) {
            const a = -Math.PI + 0.35 + B.burstOffset + k * ((Math.PI - 0.7) / 8);
            api.fireBomb(c.u, c.v, c.h, Math.cos(a) * speed * 0.8, Math.sin(a) * speed * 0.8);
          }
        }
        if (coreOnly && (B.aimT -= dt) <= 0) { B.aimT = 1.3; aimAt(corePos(), 0, speed * 1.2); }
        if ((B.minionT -= dt) <= 0) { // two drones peel off the hull and dive
          B.minionT = coreOnly ? 6 : 9;
          for (const s of [-1, 1]) api.spawnMinion(B.u + s * 0.15, B.v, B.h + 0.05, s);
        }
      }
    } else if (B.state === 'dying') {
      B.dieT += dt;
      const span = kind === 'carrier' ? 0.5 : 0.32;
      if ((B.boomT -= dt) <= 0) { // chain of explosions across the hull
        B.boomT = 0.12;
        fx.explode(B.u + rand(-span, span), B.v + rand(-0.25, 0.25), B.h + 0.05, [ACCENT, HOT, PLATE][Math.floor(rand(0, 3))], 25, 0.9);
        if (Math.random() < 0.4) sfx.explode(api.worldOf(B), false);
        api.jolt(0.3);
      }
      if (B.dieT > 2.5) {
        fx.explode(B.u, B.v, B.h + 0.1, 0xffffff, 150, 2.6);
        fx.explode(B.u, B.v, B.h + 0.1, kind === 'carrier' ? C_ACCENT : ACCENT, 120, 2);
        sfx.explode(api.worldOf(B), true);
        api.bigBoom();
        api.jolt(1);
        M.group.visible = false;
        for (const i of [0, 1]) M.pods[i].visible = false; // (a pod out on a sortie isn't in the group)
        B.state = 'gone';
        if (kind === 'carrier') { // not over yet: the dreadnought it carried breaks out of the wreck
          api.addScore(3000 * num);
          inner = createBoss(api, { inner: true, from: { u: B.u, v: B.v, h: B.h } });
        } else {
          sfx.bossDeath(api.worldOf(B));
          B.done = true;
          api.onDefeated(B.u, B.v);
        }
      }
    }
    if (B.state !== 'gone') render(dt);
    updateDebris(dt);
  }

  function render(dt) {
    // --- progressive damage ---
    const damage = 1 - (Math.max(0, B.pods[0]) + Math.max(0, B.pods[1]) + Math.max(0, B.core)) / maxHp;
    tint.copy(WHITE).lerp(SCORCHED, damage * 0.85);
    for (const mesh of [M.hull, ...M.pods, ...M.plates]) {
      const f = B.flash.get(mesh) ?? 0;
      const pod = M.pods.indexOf(mesh);
      // each pod also scorches with its own damage, so you can see it's working
      const t = pod < 0 ? tint : podTint.copy(WHITE).lerp(SCORCHED, Math.max(damage * 0.85, 1 - B.pods[pod] / podHp));
      mesh.material.color.copy(t);
      mesh.material.emissive.copy(t);
      mesh.material.emissiveIntensity = (mesh === M.hull ? 0.5 : 0.45) + f * 6;
      if (f > 0) B.flash.set(mesh, f - dt);
    }
    const exposed = B.state === 'fight' && !podsAlive();
    const coreFlash = B.flash.get(M.core) ?? 0;
    if (coreFlash > 0) B.flash.set(M.core, coreFlash - dt);
    M.core.material.emissiveIntensity = (exposed ? 0.9 : 0.25) + coreFlash * 6;
    M.core.scale.setScalar(1 + Math.sin(B.t * (4 + 10 * damage)) * 0.08);
    // shields shimmer, bright when a shot bounces off; target markers spin on whatever can be hit
    B.hintT -= dt;
    B.shieldFlash = Math.max(0, B.shieldFlash - dt);
    const shimmer = (bubble, flash) => {
      const [fill, wire] = bubble.children;
      fill.material.opacity = 0.08 + Math.sin(B.t * 3) * 0.03 + flash * 1.2;
      wire.material.opacity = 0.3 + flash * 2;
      bubble.rotation.y = B.t * 0.6;
    };
    shimmer(M.shield, B.shieldFlash);
    M.podShields.forEach((b, i) => { B.podFlash[i] = Math.max(0, B.podFlash[i] - dt); if (b.visible) shimmer(b, B.podFlash[i]); });
    M.markers.forEach((marker, i) => {
      marker.visible = B.state === 'fight' && B.pods[i] > 0 && !podShielded(i);
      marker.rotation.y = B.t * 2;
      marker.children.forEach((arc) => { arc.material.opacity = 0.45 + Math.sin(B.t * 8) * 0.25; });
    });

    M.group.position.set(B.u + (B.state === 'dying' ? rand(-0.012, 0.012) : 0), B.h, -B.v); // shudders as it dies
    const c = corePos();
    fx.glowBig(c.u, c.h + 0.02, c.v, CORE, exposed ? 0.9 : 0.25);
    if (Math.random() < damage * 1.5) { // sparks and smoke from the damaged hull
      fx.spark(B.u + rand(-0.15, 0.15), B.v + rand(-0.2, 0.25), B.h + rand(0.02, 0.08), Math.random() < 0.5 ? HOT : 0x888899);
    }
    for (const i of [0, 1]) {
      const home = podHome(i);
      if (B.pods[i] <= 0) { // burning stump where a pod was
        fx.spark(home.u - (i ? 0.05 : -0.05), home.v, home.h + 0.02, Math.random() < 0.7 ? HOT : ACCENT);
        if (Math.random() < 0.02) fx.explode(home.u, home.v, home.h, HOT, 8, 0.4);
      } else if (P[i].out && Math.random() < 0.3) { // an empty mount, sparking, while the pod is away
        fx.spark(home.u, home.v, home.h + 0.02, 0x9fdfff);
      }
    }
  }

  function updateDebris(dt) {
    for (const d of debris) { // armour plates tumbling away
      d.life -= dt;
      d.vel.y -= 1.2 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.spin.x * dt; d.mesh.rotation.y += d.spin.y * dt; d.mesh.rotation.z += d.spin.z * dt;
      d.mesh.scale.setScalar(Math.max(0.01, Math.min(1, d.life)));
      if (d.life <= 0) root.remove(d.mesh);
    }
    for (let i = debris.length - 1; i >= 0; i--) if (debris[i].life <= 0) debris.splice(i, 1);
  }

  return {
    update,
    hit,
    touches,
    target,
    get done() { return inner ? inner.done : B.done; },
    get fighting() { return inner ? inner.fighting : B.state === 'fight'; },
    get hpFrac() { return inner ? inner.hpFrac : (Math.max(0, B.pods[0]) + Math.max(0, B.pods[1]) + Math.max(0, B.core)) / maxHp; },
    get position() { return inner ? inner.position : { u: B.u, v: B.v, h: B.h }; },
    get kind() { return inner ? 'inner' : kind; },
    dispose() {
      inner?.dispose();
      root.remove(M.group);
      for (const pod of M.pods) root.remove(pod); // pods out on a sortie
      for (const d of debris) root.remove(d.mesh);
    },
  };
}
