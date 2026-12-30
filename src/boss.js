import * as THREE from 'three';
import { part, pair, merge, shipMaterial, RAD, NOSE } from './ships.js';

// The boss: a dreadnought with two weapon pods on pylons and a glowing core caged in four armour plates.
// Fight: destroy both pods (they fire aimed fans, and spinning red target markers show they're the way in)
// to bring down the blue shield around the core, which until then turns every shot away; the core's plates blow off as it takes
// damage; it fires sweeping bursts, launches drone minions and swoops forward. Damage shows progressively:
// wrecked pods leave burning stumps, the hull reddens, sparks increase. Built facing +z (towards the player).

const HULL = 0x4a1868, PLATE = 0x8a2aa8, ACCENT = 0xff2050, CORE = 0xff3040, METAL = 0x5a5070, HOT = 0xffa030;
const POD_X = 0.3, POD_Z = -0.02, CORE_POS = [0, 0.05, 0.1];
const PLATES = [ // [box size, position]: front, left, right, top of the cage around the core
  [[0.11, 0.07, 0.012], [0, 0.05, 0.165]],
  [[0.012, 0.07, 0.11], [-0.062, 0.05, 0.1]],
  [[0.012, 0.07, 0.11], [0.062, 0.05, 0.1]],
  [[0.11, 0.012, 0.11], [0, 0.092, 0.1]],
];
const PLATE_ORDER = [3, 0, 1, 2]; // which plate goes first as the core is damaged
const SHIELD = 0x3cc8ff, TARGET = 0xff3040;
const glowMat = (color, opacity, extra = {}) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, ...extra,
});

export function buildBossModel() {
  const group = new THREE.Group();
  const hull = new THREE.Mesh(merge([
    part(new THREE.OctahedronGeometry(0.12), HULL, { s: [1.4, 0.55, 2.2] }),
    part(new THREE.BoxGeometry(0.03, 0.05, 0.36), ACCENT, { p: [0, 0.05, -0.06] }), // spine
    ...pair((s) => part(new THREE.BoxGeometry(0.24, 0.016, 0.08), HULL, { p: [s * 0.15, 0, -0.03], r: [0, s * -10 * RAD, s * -6 * RAD] })), // pylons
    ...pair((s) => part(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 8), METAL, { p: [s * 0.255, 0, POD_Z], r: [0, 0, Math.PI / 2] })), // pod mounts
    ...pair((s) => part(new THREE.BoxGeometry(0.006, 0.08, 0.1), ACCENT, { p: [s * 0.07, 0.05, -0.18], r: [0, 0, s * -22 * RAD] })), // tail fins
    ...[-0.06, 0, 0.06].map((x) => part(new THREE.CylinderGeometry(0.022, 0.028, 0.04, 8), METAL, { p: [x, 0, -0.27], r: NOSE })),
    ...[-0.06, 0, 0.06].map((x) => part(new THREE.SphereGeometry(0.02, 8, 6), HOT, { p: [x, 0, -0.29] })),
    ...pair((s) => part(new THREE.SphereGeometry(0.012, 6, 4), ACCENT, { p: [s * 0.1, 0.03, 0.05] })), // running lights
  ]), shipMaterial(0.5));

  const core = new THREE.Mesh(merge([part(new THREE.IcosahedronGeometry(0.05, 1), CORE)]), shipMaterial(0.3));
  core.position.set(...CORE_POS);

  const pods = [-1, 1].map((s) => {
    const m = new THREE.Mesh(merge([
      part(new THREE.CylinderGeometry(0.05, 0.06, 0.2, 8), PLATE, { r: NOSE }),
      part(new THREE.ConeGeometry(0.05, 0.06, 8), HULL, { p: [0, 0, -0.13], r: [-Math.PI / 2, 0, 0] }),
      ...pair((b) => part(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 6), METAL, { p: [b * 0.025, -0.02, 0.12], r: NOSE })),
      part(new THREE.SphereGeometry(0.018, 8, 6), CORE, { p: [0, 0.035, 0.06] }),
      part(new THREE.BoxGeometry(0.004, 0.05, 0.08), ACCENT, { p: [s * 0.05, 0.03, -0.03] }),
    ]), shipMaterial(0.5));
    m.position.set(s * POD_X, 0, POD_Z);
    return m;
  });

  const plates = PLATES.map(([size, pos]) => {
    const m = new THREE.Mesh(merge([part(new THREE.BoxGeometry(...size), PLATE)]), shipMaterial(0.45));
    m.position.set(...pos);
    return m;
  });

  // the core's shield, while the pods are alive: a faint bubble with a hex-like wire shell
  const shield = new THREE.Group();
  shield.add(
    new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 2), glowMat(SHIELD, 0.1)),
    new THREE.Mesh(new THREE.IcosahedronGeometry(0.102, 1), glowMat(SHIELD, 0.35, { wireframe: true })),
  );
  shield.position.set(...CORE_POS);

  // target markers: four arcs circling each pod, lying flat so they read from above
  const arcs = new THREE.RingGeometry(0.095, 0.115, 6, 1, 0, Math.PI / 3);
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
  return { group, hull, core, pods, plates, shield, markers };
}

const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (t) => t * t * (3 - 2 * t);
const lerp = THREE.MathUtils.lerp;
const WHITE = new THREE.Color(1, 1, 1), SCORCHED = new THREE.Color(1, 0.45, 0.4);

// api: { root, fx, sfx, L, num, bombSpeed, headLocal(), player, worldOf(o), fireBomb(u, v, h, vu, vv),
//        spawnMinion(u, v, h, dir), dropPower(kind, u, v), addScore(n), banner(text, secs), jolt(n), bigBoom(), onDefeated() }
export function createBoss(api) {
  const { root, fx, sfx, L, num } = api;
  const M = buildBossModel();
  root.add(M.group);
  const podHp = 10 + 4 * num, coreHp = 36 + 12 * num, maxHp = podHp * 2 + coreHp;
  const B = {
    u: 0, v: L + 1, h: 1.5, t: 0, ft: 0, state: 'enter', pods: [podHp, podHp], core: coreHp,
    flash: new Map(), fireT: 2, burstT: 3, aimT: 1.5, minionT: 6, swoopT: -1, nextSwoop: 10, burstOffset: 0,
    dieT: 0, boomT: 0, bank: 0, lastU: 0, done: false, shieldFlash: 0, deflects: 0, hintT: 0,
  };
  const debris = [];
  const tint = new THREE.Color(), podTint = new THREE.Color(), tmp = new THREE.Vector3();
  const qTravel = new THREE.Quaternion(), qIdentity = new THREE.Quaternion(), helper = new THREE.Object3D();

  const head = api.headLocal();
  const V = (u, h, v) => new THREE.Vector3(u, h, v);
  // flies in from behind the player, low over their head, out over the field, then turns to face them
  const enter = new THREE.CatmullRomCurve3([
    V(head.x + 1.6, head.y + 1.8, head.z - 3.5), V(head.x + 0.5, head.y + 0.9, head.z + 0.4),
    V(0, 0.9, L * 0.45), V(0, 0.14, L * 0.78),
  ], false, 'centripetal');
  const ENTER_TIME = 5.5;
  api.banner('WARNING  BOSS APPROACHING', 4);
  sfx.whoosh(() => (B.done ? null : api.worldOf(B)), 4);

  const podsAlive = () => B.pods.filter((h) => h > 0).length;
  const podPos = (i) => ({ u: B.u + (i ? 1 : -1) * POD_X, v: B.v - POD_Z, h: B.h });
  const corePos = () => ({ u: B.u, v: B.v - CORE_POS[2], h: B.h + CORE_POS[1] });
  const dist = (a, b) => Math.hypot(a.u - b.u, a.v - b.v);

  function aimAt(from, spread, speed) {
    const p = api.player;
    const a = Math.atan2(p.v - from.v, p.u - from.u) + spread;
    api.fireBomb(from.u, from.v, from.h, Math.cos(a) * speed, Math.sin(a) * speed);
  }

  function destroyPod(i) {
    const p = podPos(i);
    M.pods[i].visible = false;
    fx.explode(p.u, p.v, p.h + 0.05, PLATE, 80, 1.6);
    fx.explode(p.u, p.v, p.h + 0.05, HOT, 40, 1.2);
    sfx.explode(api.worldOf(p), true);
    api.bigBoom();
    api.jolt(0.6);
    api.addScore(500 * num);
    api.dropPower(Math.random() < 0.5 ? 'double' : 'spread', p.u, p.v);
    if (!podsAlive()) { // the shield goes down
      const c = corePos();
      M.shield.visible = false;
      fx.explode(c.u, c.v, c.h + 0.05, SHIELD, 70, 1.2);
      sfx.shieldHit(api.worldOf(c));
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
    api.banner('BOSS DESTROYED', 3);
  }

  function hitFlash(mesh) { B.flash.set(mesh, 0.1); }

  // does a point touch the boss? (the same shapes hit() uses; laser beams stop there)
  function touches(s) {
    if (B.state !== 'fight') return false;
    return [0, 1].some((i) => B.pods[i] > 0 && dist(s, podPos(i)) < 0.1) || dist(s, corePos()) < 0.1
      || dist(s, { u: B.u, v: B.v + 0.05 }) < 0.17;
  }

  // a shot that touches the boss is absorbed (returns true); damage depends on what it hits
  function hit(s) {
    if (B.state !== 'fight') return false;
    for (const i of [0, 1]) {
      if (B.pods[i] > 0 && dist(s, podPos(i)) < 0.1) {
        hitFlash(M.pods[i]);
        api.addScore(10);
        if (--B.pods[i] <= 0) destroyPod(i);
        else sfx.clank(api.worldOf(podPos(i)));
        return true;
      }
    }
    const c = corePos();
    if (dist(s, c) < 0.1) {
      if (podsAlive()) { // shielded: the shot bounces off, doing nothing
        fx.explode(s.u, s.v, c.h + 0.05, SHIELD, 5, 0.35);
        sfx.deflect(api.worldOf(c));
        B.shieldFlash = 0.25;
        // keep hitting the shield and you're told why it isn't working
        if (++B.deflects >= 8 && B.hintT <= 0) { api.banner('SHIELDED  SHOOT THE PODS', 2); B.hintT = 8; B.deflects = 0; }
        return true;
      }
      hitFlash(M.core);
      api.addScore(10);
      B.core--;
      const platesLeft = Math.max(0, Math.ceil((B.core / coreHp) * 5) - 1);
      while (M.plates.filter((p) => p.parent === M.group).length > platesLeft) detachPlate();
      if (B.core <= 0) die();
      else sfx.clank(api.worldOf(c));
      return true;
    }
    if (dist(s, { u: B.u, v: B.v + 0.05 }) < 0.17) { // the hull soaks up stray shots, harmlessly
      fx.explode(s.u, s.v, B.h + 0.05, 0x888899, 3, 0.25);
      return true;
    }
    return false;
  }

  function update(dt, attacking) {
    B.t += dt;
    if (B.state === 'enter') {
      const k = Math.min(1, B.t / ENTER_TIME);
      const p = enter.getPointAt(smooth(k));
      const ahead = enter.getPointAt(Math.min(1, smooth(k) + 0.01));
      B.u = p.x; B.h = p.y; B.v = p.z;
      // nose along the flight path, turning round to face the player over the last part of the entry
      helper.position.set(p.x, p.y, -p.z);
      helper.lookAt(ahead.x, ahead.y, -ahead.z);
      qTravel.copy(helper.quaternion);
      M.group.quaternion.slerpQuaternions(qTravel, qIdentity, smooth(Math.max(0, (k - 0.65) / 0.35)));
      if (k >= 1) { B.state = 'fight'; B.ft = 0; api.banner('DESTROY THE PODS', 2.5); }
    } else if (B.state === 'fight') {
      B.ft += dt;
      const coreOnly = !podsAlive();
      const pace = coreOnly ? 1.4 : 1;
      let v = L * 0.78 + Math.sin(B.ft * 0.27) * 0.1;
      // swoop: every so often lunge down the field, hold, and pull back
      if ((B.nextSwoop -= dt) <= 0 && B.swoopT < 0) B.swoopT = 0;
      let swoop = 0;
      if (B.swoopT >= 0) {
        B.swoopT += dt;
        swoop = B.swoopT < 1.5 ? smooth(B.swoopT / 1.5) : B.swoopT < 3.5 ? 1 : smooth(Math.max(0, 1 - (B.swoopT - 3.5) / 1.5));
        if (B.swoopT > 5) { B.swoopT = -1; B.nextSwoop = Math.max(6, 12 - num); }
      }
      B.lastU = B.u;
      B.u = Math.sin(B.ft * 0.4 * pace) * 0.5;
      B.v = lerp(v, L * 0.45, swoop);
      B.h = 0.14 + Math.sin(B.ft * 1.7) * 0.02;
      B.bank = lerp(B.bank, THREE.MathUtils.clamp(-(B.u - B.lastU) / dt * 0.8, -0.4, 0.4), Math.min(1, dt * 4));
      M.group.rotation.set(swoop * 0.25, Math.sin(B.ft * 0.5) * 0.08, B.bank);

      if (attacking) {
        const speed = api.bombSpeed * 0.9;
        if (!coreOnly && (B.fireT -= dt * (swoop > 0.5 ? 1.6 : 1)) <= 0) { // pods: aimed three-shot fans, alternating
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
      if ((B.boomT -= dt) <= 0) { // chain of explosions across the hull
        B.boomT = 0.12;
        fx.explode(B.u + rand(-0.32, 0.32), B.v + rand(-0.25, 0.25), B.h + 0.05, [ACCENT, HOT, PLATE][Math.floor(rand(0, 3))], 25, 0.9);
        if (Math.random() < 0.4) sfx.explode(api.worldOf(B), false);
        api.jolt(0.3);
      }
      if (B.dieT > 2.5) {
        fx.explode(B.u, B.v, B.h + 0.1, 0xffffff, 150, 2.6);
        fx.explode(B.u, B.v, B.h + 0.1, ACCENT, 120, 2);
        sfx.bossDeath(api.worldOf(B));
        sfx.explode(api.worldOf(B), true);
        api.bigBoom();
        api.jolt(1);
        M.group.visible = false;
        B.state = 'gone';
        B.done = true;
        api.onDefeated(B.u, B.v);
      }
    }

    // --- progressive damage ---
    const damage = 1 - (B.pods[0] + B.pods[1] + B.core) / maxHp;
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
    // shield shimmer, bright when a shot bounces off; target markers spin while the pods are the target
    B.hintT -= dt;
    B.shieldFlash = Math.max(0, B.shieldFlash - dt);
    const [fill, wire] = M.shield.children;
    fill.material.opacity = 0.08 + Math.sin(B.t * 3) * 0.03 + B.shieldFlash * 1.2;
    wire.material.opacity = 0.3 + B.shieldFlash * 2;
    M.shield.rotation.y = B.t * 0.6;
    M.markers.forEach((marker, i) => {
      marker.visible = B.state === 'fight' && B.pods[i] > 0;
      marker.rotation.y = B.t * 2;
      marker.children.forEach((arc) => { arc.material.opacity = 0.45 + Math.sin(B.t * 8) * 0.25; });
    });

    if (B.state !== 'gone') {
      M.group.position.set(B.u + (B.state === 'dying' ? rand(-0.012, 0.012) : 0), B.h, -B.v); // shudders as it dies
      const c = corePos();
      fx.glowBig(c.u, c.h + 0.02, c.v, CORE, exposed ? 0.9 : 0.25);
      if (Math.random() < damage * 1.5) { // sparks and smoke from the damaged hull
        fx.spark(B.u + rand(-0.15, 0.15), B.v + rand(-0.2, 0.25), B.h + rand(0.02, 0.08), Math.random() < 0.5 ? HOT : 0x888899);
      }
      for (const i of [0, 1]) {
        if (B.pods[i] > 0) continue; // burning stump where a pod was
        const p = podPos(i);
        fx.spark(p.u - (i ? 0.05 : -0.05), p.v, p.h + 0.02, Math.random() < 0.7 ? HOT : ACCENT);
        if (Math.random() < 0.02) fx.explode(p.u, p.v, p.h, HOT, 8, 0.4);
      }
    }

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
    get done() { return B.done; },
    get fighting() { return B.state === 'fight'; },
    get hpFrac() { return (B.pods[0] + B.pods[1] + B.core) / maxHp; },
    get position() { return { u: B.u, v: B.v, h: B.h }; },
    dispose() { root.remove(M.group); for (const d of debris) root.remove(d.mesh); },
  };
}
