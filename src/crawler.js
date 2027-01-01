import * as THREE from 'three';
import { part, pair, merge, shipMaterial, NOSE } from './ships.js';
import { carrierHull, cage } from './boss.js';

// The mega boss, every 50th wave: a six-legged walker five grid squares wide, with the carrier's hull for a
// body, in white and red. It walks about the far half of the field, and its body is armoured until all six
// legs have been shot off. Each leg goes in two pieces: the shin, after which it hobbles on that knee, then
// the thigh. Once legless it crashes down, blows off the plates round its reactor, fires up its engines and
// flies free all over the field. The reactor is a casing with an inner core: break the casing and the core
// fights on, faster, until that's destroyed too. It sends out splitters throughout.
//
// The legs really walk: each foot stays planted on the grid while the body moves over it, then steps to
// catch up, and the knee is solved from hip and foot (two-bone IK). Seen from above a leg is a straight line
// from hip to foot, which is also its hit shape. Same interface as createBoss (boss.js).

// the numbers to change if it's too hard or too easy
const TUNING = {
  shinHp: 24, thighHp: 24, casingHp: 180, innerHp: 180, // hits (double damage counts twice); both grow by a quarter each time it returns
  splittersWalking: 9, splittersFlying: 9, splittersAtOnce: 2, // seconds between launches, and how many
  gunsWalking: 1.5, gunsFlying: 1.3, gunsInner: 1.05, // seconds between aimed bursts (a little slower while it has legs to lose)
  sweepWalking: 5, sweepFlying: 3.2, sweepInner: 2.6, // seconds between fans across the whole field
  flySpeed: 1, flySpeedInner: 1.3,   // how fast it flies about once it has no legs
};

const HULL = 0xd4d8e0, PLATE = 0xc01018, ACCENT = 0xff2028, METAL = 0x5a5e68, HOT = 0xffa030, REACTOR = 0xff5020, INNER = 0xffc850, EYE = 0xff2040;
const THIGH = 0.27, SHIN = 0.34; // leg segment lengths
const BODY_SCALE = 0.75, CORE = [0, 0.055, 0.105]; // the carrier's hull, a little smaller, and where its core sits
const HIT_R = 0.055, BODY_A = 0.25, BODY_B = 0.33; // how close a shot has to be to a leg; the body's half-width and half-length
const STEP_AT = 0.1, STEP_TIME = 0.24, STEP_LIFT = 0.11;
// hip and resting foot per leg, relative to the body (z towards the player): front, middle, rear on each side
const LEGS = [-1, 1].flatMap((side) => [
  { side, hip: [side * 0.2, 0.17], foot: [side * 0.5, 0.36] },
  { side, hip: [side * 0.25, 0], foot: [side * 0.6, 0] },
  { side, hip: [side * 0.2, -0.17], foot: [side * 0.5, -0.36] },
]);
const gaitGroup = (i) => (i + (i > 2 ? 1 : 0)) % 2; // alternate legs step together, as insects do

const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (t) => t * t * (3 - 2 * t);
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;
const UP = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color(1, 1, 1), SCORCHED = new THREE.Color(0.42, 0.24, 0.2); // (chars, as red wouldn't show on red)

// the model: a body, and for each leg a thigh and a shin (built along +y from the joint), all children of
// one group whose axes are the playfield's, because planted feet don't move with the body
export function buildCrawlerModel() {
  const group = new THREE.Group(), body = new THREE.Group();
  const box = (w, h, d, color, x, y, z) => part(new THREE.BoxGeometry(w, h, d), color, { p: [x, y, z] });
  const hull = new THREE.Mesh(merge([
    carrierHull({ hull: HULL, plate: PLATE, accent: ACCENT, metal: METAL }, false).scale(BODY_SCALE, BODY_SCALE, BODY_SCALE),
    ...LEGS.map(({ hip }) => box(0.07, 0.06, 0.085, METAL, hip[0], 0, hip[1])), // square hip housings
    box(0.28, 0.035, 0.06, METAL, 0, 0, -0.255), // engine mount
    ...pair((s) => part(new THREE.BoxGeometry(0.022, 0.022, 0.15), METAL, { p: [s * 0.13, 0.035, 0.24] })), // guns
    ...pair((s) => part(new THREE.SphereGeometry(0.018, 8, 6), EYE, { p: [s * 0.045, 0.03, 0.27] })),
  ]), shipMaterial(0.5));
  // the reactor: an inner core inside a casing made of two halves, all turning together
  const reactor = new THREE.Group();
  const core = new THREE.Mesh(merge([part(new THREE.IcosahedronGeometry(0.042, 1), INNER)]), shipMaterial(0.9));
  const casing = [0, Math.PI].map((from) => {
    const half = new THREE.Mesh(merge([
      part(new THREE.SphereGeometry(0.066, 6, 6, from, Math.PI), PLATE),
      part(new THREE.CylinderGeometry(0.072, 0.072, 0.02, 8, 1, false, from, Math.PI), HULL), // band round the middle
      part(new THREE.CylinderGeometry(0.076, 0.076, 0.007, 8, 1, false, from, Math.PI), REACTOR), // glowing seam
    ]), shipMaterial(0.45));
    half.material.side = THREE.DoubleSide; // you can see inside once it's open
    return half;
  });
  reactor.add(core, ...casing);
  reactor.position.set(...CORE);
  reactor.scale.setScalar(0.6); // inside its plates
  const plates = cage([0.12, 0.075, 0.12], PLATE, CORE); // round the reactor until the last leg goes
  body.add(hull, reactor, ...plates);
  group.add(body);

  // legs of box girders, with a piston along the underside. Along +y from the joint; x is the hinge axis and
  // +z the underside
  const thighGeo = merge([
    box(0.036, THIGH, 0.03, METAL, 0, THIGH / 2, 0), // girder
    box(0.05, THIGH * 0.62, 0.02, PLATE, 0, THIGH * 0.48, -0.022), // armour along the top
    box(0.052, 0.014, 0.022, ACCENT, 0, THIGH * 0.72, -0.024), // stripe
    box(0.016, THIGH * 0.5, 0.016, HULL, 0, THIGH * 0.34, 0.03), // piston: sleeve, then rod
    box(0.009, THIGH * 0.4, 0.009, ACCENT, 0, THIGH * 0.72, 0.03),
    box(0.064, 0.05, 0.05, HULL, 0, THIGH, 0), // knee block, with a pin through it
    box(0.078, 0.018, 0.018, ACCENT, 0, THIGH, 0),
  ]);
  const shinGeo = merge([
    ...pair((s) => box(0.011, SHIN * 0.8, 0.026, METAL, s * 0.015, SHIN * 0.42, 0)), // twin rails
    box(0.046, SHIN * 0.34, 0.036, PLATE, 0, SHIN * 0.28, 0), // shin armour
    box(0.048, 0.012, 0.038, ACCENT, 0, SHIN * 0.48, 0),
    box(0.034, SHIN * 0.2, 0.024, HULL, 0, SHIN * 0.8, 0), // ankle
    box(0.06, 0.022, 0.06, METAL, 0, SHIN - 0.011, 0), // foot pad
    box(0.064, 0.007, 0.064, HOT, 0, SHIN - 0.026, 0),
  ]);
  const legs = LEGS.map(() => {
    const leg = { thigh: new THREE.Mesh(thighGeo, shipMaterial(0.45)), shin: new THREE.Mesh(shinGeo, shipMaterial(0.45)) };
    group.add(leg.thigh, leg.shin);
    return leg;
  });

  // a part along dir, its hinge axis level, so the box sections never twist as it walks
  const ax = new THREE.Vector3(), az = new THREE.Vector3(), basis = new THREE.Matrix4();
  function aim(mesh, d) {
    az.crossVectors(ax, d);
    mesh.quaternion.setFromRotationMatrix(basis.makeBasis(ax, d, az));
  }
  // a leg that's lost its shin: the thigh straight from the hip to where its knee rests, stretched a little to fit
  function poseStump(i, foot) {
    hip.set(LEGS[i].hip[0], 0, LEGS[i].hip[1]).applyQuaternion(body.quaternion).add(body.position);
    dir.copy(foot).sub(hip);
    legs[i].thigh.scale.y = clamp(dir.length() / THIGH, 0.6, 1.25);
    dir.normalize();
    ax.crossVectors(UP, dir).normalize();
    legs[i].thigh.position.copy(hip);
    aim(legs[i].thigh, dir);
  }
  const hip = new THREE.Vector3(), dir = new THREE.Vector3(), bend = new THREE.Vector3(), knee = new THREE.Vector3();
  // put leg i between its hip on the body and a foot at (x, y, z) in the group
  function poseLeg(i, foot) {
    hip.set(LEGS[i].hip[0], 0, LEGS[i].hip[1]).applyQuaternion(body.quaternion).add(body.position);
    dir.copy(foot).sub(hip);
    const d = clamp(dir.length(), 0.08, (THIGH + SHIN) * 0.995);
    dir.normalize();
    ax.crossVectors(UP, dir).normalize();
    bend.copy(UP).addScaledVector(dir, -dir.y).normalize(); // the knee bends upwards
    const along = clamp((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * d), -THIGH, THIGH);
    knee.copy(hip).addScaledVector(dir, along).addScaledVector(bend, Math.sqrt(THIGH * THIGH - along * along));
    const { thigh, shin } = legs[i];
    thigh.position.copy(hip);
    aim(thigh, dir.copy(knee).sub(hip).normalize());
    shin.position.copy(knee);
    aim(shin, dir.copy(foot).sub(knee).normalize());
  }
  // standing still, for the enemy guide
  body.position.y = 0.1;
  LEGS.forEach(({ foot }, i) => poseLeg(i, new THREE.Vector3(foot[0], -0.1, foot[1])));
  return { group, body, hull, reactor, core, casing, plates, legs, poseLeg, poseStump };
}

export function createCrawler(api) {
  const { root, fx, sfx, L } = api;
  const lap = api.num / 10; // 1 at wave 50, 2 at wave 100, ...
  const tougher = 1 + (lap - 1) / 4, hpOf = (n) => Math.round(n * tougher);
  const shinHp = hpOf(TUNING.shinHp), thighHp = hpOf(TUNING.thighHp), casingHp = hpOf(TUNING.casingHp), innerHp = hpOf(TUNING.innerHp);
  const maxHp = (shinHp + thighHp) * 6 + casingHp + innerHp;
  const M = buildCrawlerModel();
  root.add(M.group);

  const FAR = L * 0.74, STAND = 0.2, ENTER_TIME = 5.5;
  const B = {
    state: 'enter', t: 0, u: 0, v: L + 1.4, h: STAND, sway: 0, wander: 0, pitch: 0, roll: 0, yaw: 0, flyT: 0, flyA: 0, fromU: 0, fromV: 0, casing: casingHp, core: innerHp,
    fireT: 2, sweepT: 5, sweep: 0, minionT: TUNING.splittersWalking, dieT: 0, boomT: 0, coreFlash: 0, armourFlash: 0, deflects: 0, hintT: 0, done: false,
  };
  const legs = LEGS.map((def) => ({
    def, shin: shinHp, hp: thighHp, // hp is the thigh's: the leg's gone when that is
    flash: 0, u: B.u + def.foot[0], v: B.v - def.foot[1], h: 0, stepT: -1, fromU: 0, fromV: 0, fromH: 0,
  }));
  const debris = [];
  const foot = new THREE.Vector3(), tint = new THREE.Color();
  api.banner('CRAWLER APPROACHING', 4);
  sfx.whoosh(() => (B.done ? null : api.worldOf(B)), 4);

  const alive = () => legs.filter((l) => l.hp > 0);
  const hipOf = (l) => ({ u: B.u + l.def.hip[0], v: B.v - l.def.hip[1] });
  const corePos = () => ({ u: B.u, v: B.v - CORE[2], h: B.h + CORE[1] });
  const fighting = () => B.state === 'fight' || B.state === 'fall';

  // distance from a point to the line between a leg's hip and foot
  function legDist(s, l) {
    const a = hipOf(l), du = l.u - a.u, dv = l.v - a.v;
    const k = clamp(((s.u - a.u) * du + (s.v - a.v) * dv) / (du * du + dv * dv || 1), 0, 1);
    return Math.hypot(s.u - a.u - du * k, s.v - a.v - dv * k);
  }
  function legAt(s) {
    let best = null, bestD = HIT_R;
    for (const l of legs) {
      if (l.hp <= 0) continue;
      const d = legDist(s, l);
      if (d < bestD) { best = l; bestD = d; }
    }
    return best;
  }
  const onBody = (s) => ((s.u - B.u) / BODY_A) ** 2 + ((s.v - B.v) / BODY_B) ** 2 < 1;

  function touches(s) {
    if (!fighting() || Math.abs(s.u - B.u) > 0.85 || Math.abs(s.v - B.v) > 0.7) return false;
    return onBody(s) || !!legAt(s);
  }

  function hit(s, dmg = 1) {
    if (!touches(s)) return false;
    const l = legAt(s);
    if (l) {
      l.flash = 0.1;
      api.addScore(10 * dmg);
      const shin = l.shin > 0; // the shin goes first, wherever on the leg you hit it
      if (shin) l.shin -= dmg; else l.hp -= dmg;
      if (shin && l.shin <= 0) loseShin(l);
      else if (l.hp <= 0) loseLeg(l);
      else sfx.clank(api.worldOf({ u: s.u, v: s.v, h: 0.1 }));
      return true;
    }
    if (B.state === 'fight' && !alive().length) {
      B.coreFlash = 0.1;
      api.addScore(10 * dmg);
      const casing = B.casing > 0;
      if (casing) B.casing -= dmg; else B.core -= dmg;
      if (casing && B.casing <= 0) breakCasing();
      else if (B.core <= 0) {
        B.state = 'dying';
        B.dieT = 0;
        api.banner('CRAWLER DESTROYED', 3);
      } else sfx.clank(api.worldOf(corePos()));
      return true;
    }
    // armoured: the shot glances off, and if you keep at it you're told what to do instead
    B.armourFlash = 0.2;
    fx.explode(s.u, s.v, B.h + 0.03, ACCENT, 5, 0.35);
    sfx.deflect(api.worldOf(B));
    if (B.state === 'fight' && ++B.deflects >= 8 && B.hintT <= 0) {
      api.banner('ARMOURED  SHOOT THE LEGS', 2);
      B.hintT = 8;
      B.deflects = 0;
    }
    return true;
  }

  // for homing missiles: the middle of the nearest leg, or the reactor once it's open
  function target() {
    if (B.state !== 'fight') return null;
    const left = alive();
    if (!left.length) return corePos();
    const l = left.reduce((a, b) => (b.v < a.v ? b : a)), hip = hipOf(l);
    return { u: (l.u + hip.u) / 2, v: (l.v + hip.v) / 2, h: B.h };
  }

  function throwOff(mesh, vel) {
    root.attach(mesh); // keep its place as it leaves the model
    debris.push({ mesh, vel, spin: [rand(-7, 7), rand(-7, 7), rand(-7, 7)], life: 2.5 });
  }

  function loseShin(l) {
    const shin = M.legs[legs.indexOf(l)].shin;
    const k = { u: shin.position.x, v: -shin.position.z, h: shin.position.y }; // the knee
    throwOff(shin, new THREE.Vector3(l.def.side * rand(0.5, 1), rand(0.7, 1.2), rand(-0.3, 0.3)));
    fx.explode(k.u, k.v, k.h, HULL, 40, 1.2);
    fx.explode(k.u, k.v, k.h, HOT, 30, 1);
    sfx.explode(api.worldOf(k), false);
    api.jolt(0.35);
    api.addScore(1000 * lap);
    // the knee comes down to the grid, and it walks on that
    Object.assign(l, { u: k.u, v: k.v, h: k.h, stepT: 0, fromU: k.u, fromV: k.v, fromH: k.h });
  }

  function breakCasing() {
    const c = corePos();
    M.casing.forEach((half, i) => throwOff(half, new THREE.Vector3((i ? -1 : 1) * rand(0.6, 0.9), rand(1, 1.4), rand(-0.2, 0.4))));
    fx.explode(c.u, c.v, c.h, PLATE, 80, 1.6);
    fx.explode(c.u, c.v, c.h, INNER, 60, 1.3);
    sfx.explode(api.worldOf(c), true);
    api.bigBoom();
    api.jolt(0.8);
    api.addScore(5000 * lap);
    api.dropPower('shield', c.u, c.v);
    api.banner('REACTOR OPEN  HIT THE INNER CORE', 2.5);
    Object.assign(B, { fireT: 1.5, sweepT: 2.5 }); // a moment before it comes back at you
  }

  function loseLeg(l) {
    const i = legs.indexOf(l), hip = hipOf(l), mu = (l.u + hip.u) / 2, mv = (l.v + hip.v) / 2;
    throwOff(M.legs[i].thigh, new THREE.Vector3(l.def.side * rand(0.4, 0.9), rand(0.8, 1.4), rand(-0.3, 0.3)));
    fx.explode(mu, mv, 0.15, PLATE, 70, 1.5);
    fx.explode(hip.u, hip.v, B.h, HOT, 45, 1.2);
    sfx.explode(api.worldOf({ u: mu, v: mv, h: 0.15 }), true);
    api.bigBoom();
    api.jolt(0.6);
    api.addScore(2000 * lap);
    const left = alive().length;
    // every leg pays out, so you're never left without something to fight with
    api.dropPower(['rapid', 'star', 'shield', 'spread', 'shield', 'double'][left], clamp(mu, -0.85, 0.85), mv);
    if (left) api.banner(`${left} LEG${left > 1 ? 'S' : ''} LEFT`, 1.5);
    else {
      B.state = 'fall';
      B.t = 0;
    }
  }

  function aimAt(from, spread, speed) {
    const a = Math.atan2(api.player.v - from.v, api.player.u - from.u) + spread;
    api.fireBomb(from.u, from.v, from.h, Math.cos(a) * speed, Math.sin(a) * speed);
  }

  function attack(dt) {
    const left = alive().length, flying = left === 0, inner = B.casing <= 0, speed = api.bombSpeed * 0.8;
    if (flying && B.v < L * 0.47) return; // swooping low over you: too close to fire fairly, so it's your chance
    if ((B.fireT -= dt) <= 0) { // the guns beside the hangar, in turn: aimed, wider once it's flying
      B.fireT = inner ? TUNING.gunsInner : flying ? TUNING.gunsFlying : TUNING.gunsWalking + left * 0.08;
      B.gun = -(B.gun ?? 1);
      const from = { u: B.u + B.gun * 0.13, v: B.v - 0.32, h: B.h };
      for (const a of flying ? [-0.4, -0.13, 0.13, 0.4] : [-0.22, 0, 0.22]) aimAt(from, a, speed);
    }
    if ((B.sweepT -= dt) <= 0) { // a fan across the whole field, with gaps to slip through
      B.sweepT = inner ? TUNING.sweepInner : flying ? TUNING.sweepFlying : TUNING.sweepWalking;
      B.sweep = (B.sweep + 0.17) % 0.35;
      for (let k = 0; k < 9; k++) {
        const a = -Math.PI + 0.35 + B.sweep + k * ((Math.PI - 0.7) / 8);
        api.fireBomb(B.u, B.v, B.h, Math.cos(a) * speed * 0.8, Math.sin(a) * speed * 0.8);
      }
    }
    if ((B.minionT -= dt) <= 0) { // splitters out of the hangar: each one you hit becomes two minis
      B.minionT = flying ? TUNING.splittersFlying : TUNING.splittersWalking;
      for (let k = 0; k < TUNING.splittersAtOnce; k++) {
        const s = k % 2 ? 1 : -1;
        api.spawnMinion(B.u + s * 0.15, B.v - 0.2, B.h + 0.05, s, 'S');
      }
    }
  }

  // where a shinless leg's knee rests, relative to the body: as far out as the thigh reaches, towards its old foot
  function kneeRest(l) {
    const [hu, hz] = l.def.hip, du = l.def.foot[0] - hu, dz = l.def.foot[1] - hz;
    const reach = Math.sqrt(Math.max(0.01, THIGH * THIGH - B.h * B.h)) / Math.hypot(du, dz);
    return [hu + du * reach, hz + dz * reach];
  }

  function walk(dt, vu, vv) {
    const stepping = [0, 1].map((g) => legs.some((l, i) => l.hp > 0 && l.stepT >= 0 && gaitGroup(i) === g));
    legs.forEach((l, i) => {
      if (l.hp <= 0) return;
      // where the foot wants to be: its resting place, a little ahead of the way the body is going
      const whole = l.shin > 0, lead = whole ? 0.05 : 0.025, stepAt = whole ? STEP_AT : STEP_AT * 0.5;
      const [fu, fz] = whole ? l.def.foot : kneeRest(l);
      const tu = B.u + fu + clamp(vu * 0.2, -lead, lead), tv = B.v - fz + clamp(vv * 0.2, -lead, lead);
      if (l.stepT < 0) {
        const off = Math.hypot(l.u - tu, l.v - tv), g = gaitGroup(i);
        if (off > stepAt * 2 || (off > stepAt && !stepping[1 - g])) { l.stepT = 0; l.fromU = l.u; l.fromV = l.v; l.fromH = 0; stepping[g] = true; }
      }
      if (l.stepT < 0) return;
      l.stepT += dt;
      const k = Math.min(1, l.stepT / STEP_TIME);
      l.u = lerp(l.fromU, tu, smooth(k));
      l.v = lerp(l.fromV, tv, smooth(k));
      l.h = Math.sin(Math.PI * k) * STEP_LIFT * (whole ? 1 : 0.5) + l.fromH * (1 - k);
      if (k >= 1) { // down it comes
        l.stepT = -1;
        l.h = 0;
        fx.spark(l.u, l.v, 0.02, ACCENT);
        sfx.stomp(api.worldOf(l));
      }
    });
  }

  function update(dt, attacking) {
    B.t += dt;
    B.hintT -= dt;
    const u0 = B.u, v0 = B.v, lost = 6 - alive().length;
    let h = STAND - lost * 0.012 - legs.filter((l) => l.shin <= 0).length * 0.008; // sinks as it loses them
    if (B.state === 'enter') { // walks in over the far edge
      const k = Math.min(1, B.t / ENTER_TIME);
      B.v = lerp(L + 1.4, FAR, 1 - (1 - k) ** 2); // slowing to a stop
      if (k >= 1) { B.state = 'fight'; api.banner('SHOOT OFF ITS LEGS', 2.5); }
    } else if (B.state === 'fight') {
      if (lost < 6) {
        // wanders the far half, slower as legs go (advanced, not recomputed, so a change of pace never jumps it)
        const pace = 1 - lost * 0.05;
        B.sway += dt * 0.55 * pace;
        B.wander += dt * 0.34 * pace;
        B.u = Math.sin(B.sway) * 0.34;
        B.v = FAR + Math.sin(B.wander) * L * 0.1;
      } else {
        // no legs to hold it: it lifts off and flies all over the field, from the far end to just in front of
        // you, easing into that path from wherever it came down
        B.flyT += dt;
        const k = smooth(Math.min(1, B.flyT / 2.5)), a = (B.flyA += dt * (B.casing > 0 ? TUNING.flySpeed : TUNING.flySpeedInner));
        B.u = lerp(B.fromU, Math.sin(a * 0.75) * 0.68, k);
        B.v = lerp(B.fromV, L * 0.57 + Math.cos(a * 0.47) * L * 0.25, k);
        h = 0.2 + Math.sin(B.t * 1.7) * 0.03;
      }
      if (attacking) attack(dt);
    } else if (B.state === 'fall') { // the last leg has gone: it drops, and the reactor's plates blow off
      const k = Math.min(1, B.t / 0.5);
      h = lerp(STAND - 0.07, 0.085, k * k);
      if (k >= 1) {
        B.state = 'fight';
        Object.assign(B, { sweepT: 3.5, fireT: 2.5, flyT: 0, flyA: 0, fromU: B.u, fromV: B.v });
        for (const m of M.plates) throwOff(m, new THREE.Vector3((m.position.x || rand(-0.05, 0.05)) * 10, 1.5, rand(-0.2, 0.5)));
        sfx.whoosh(() => (B.done ? null : api.worldOf(B)), 2.5);
        fx.explode(B.u, B.v, 0.05, 0xb0b8a0, 90, 1.5);
        fx.explode(B.u, B.v, 0.15, REACTOR, 50, 1.3);
        sfx.explode(api.worldOf(B), true);
        api.jolt(1);
        api.banner('IT CAN FLY  HIT THE REACTOR', 2.5);
      }
    } else if (B.state === 'dying') {
      h = 0.085;
      B.dieT += dt;
      if ((B.boomT -= dt) <= 0) {
        B.boomT = 0.1;
        fx.explode(B.u + rand(-0.25, 0.25), B.v + rand(-0.32, 0.32), 0.12, [ACCENT, HOT, REACTOR][Math.floor(rand(0, 3))], 28, 1.1);
        if (Math.random() < 0.4) sfx.explode(api.worldOf(B), false);
        api.jolt(0.35);
      }
      if (B.dieT > 3.2) {
        fx.explode(B.u, B.v, 0.15, 0xffffff, 220, 3.2);
        fx.explode(B.u, B.v, 0.15, ACCENT, 180, 2.5);
        fx.explode(B.u, B.v, 0.15, REACTOR, 140, 1.8);
        sfx.explode(api.worldOf(B), true);
        sfx.bossDeath(api.worldOf(B));
        api.bigBoom();
        api.jolt(1);
        M.group.visible = false;
        B.state = 'gone';
        B.done = true;
        api.onDefeated(B.u, B.v);
      }
    }
    B.h = lerp(B.h, h, B.state === 'fall' ? 1 : Math.min(1, dt * 6));
    if (B.state !== 'gone') {
      const inv = 1 / Math.max(dt, 1e-3);
      const vu = (B.u - u0) * inv, vv = (B.v - v0) * inv;
      walk(dt, vu, vv);
      render(dt, vu, vv);
    }
    updateDebris(dt);
  }

  function render(dt, vu, vv) {
    // it sags towards whichever legs are missing
    let roll = 0, pitch = 0;
    for (const l of legs) if (l.hp <= 0) { roll -= l.def.side * 0.07; pitch += Math.sign(l.def.foot[1]) * 0.07; }
    const ease = Math.min(1, dt * 5);
    B.roll = lerp(B.roll, roll, ease);
    B.pitch = lerp(B.pitch, pitch, ease);
    const shake = B.state === 'dying' ? 0.014 : 0;
    M.body.position.set(B.u + rand(-shake, shake), B.h + (alive().length ? Math.sin(B.t * 5) * 0.005 : 0), -B.v);
    if (alive().length || B.state !== 'fight') B.yaw = lerp(B.yaw, 0, ease);
    else { // flying: banks and turns into its path, engines lit
      const bank = clamp(vu * 0.9, -0.5, 0.5);
      B.roll = lerp(B.roll, -bank, ease);
      B.pitch = lerp(B.pitch, clamp(-vv * 0.5, -0.3, 0.3), ease);
      B.yaw = lerp(B.yaw, bank * 0.6, ease);
      for (const x of [-0.11, -0.04, 0.04, 0.11]) fx.glowSmall(B.u + x, B.h, B.v + 0.33, HOT, 1.2);
      if (Math.random() < 0.6) fx.spark(B.u + rand(-0.12, 0.12), B.v + 0.35, B.h, HOT);
    }
    M.body.rotation.set(B.pitch, B.yaw, B.roll);

    legs.forEach((l, i) => {
      if (l.hp <= 0) { // a burning stump
        const hip = hipOf(l);
        if (Math.random() < 0.5) fx.spark(hip.u, hip.v, B.h, Math.random() < 0.7 ? HOT : 0x888899);
        return;
      }
      const whole = l.shin > 0;
      (whole ? M.poseLeg : M.poseStump)(i, foot.set(l.u, l.h, -l.v));
      l.flash = Math.max(0, l.flash - dt);
      // each piece chars with its own damage, and the one you're damaging flashes
      const { thigh, shin } = M.legs[i];
      for (const [mesh, hp, full, hot] of [[thigh, l.hp, thighHp, !whole], ...(whole ? [[shin, l.shin, shinHp, true]] : [])]) {
        tint.copy(WHITE).lerp(SCORCHED, 1 - hp / full);
        mesh.material.color.copy(tint);
        mesh.material.emissive.copy(tint);
        mesh.material.emissiveIntensity = 0.45 + (hot ? l.flash * 6 : 0);
      }
      if (!whole && Math.random() < 0.25) fx.spark(l.u, l.v, l.h + 0.03, HOT);
      if (fighting()) fx.glowSmall(l.u, l.h + 0.02, l.v, HOT, 0.6);
    });

    const open = !alive().length && B.state !== 'fall', hurt = 1 - (Math.max(0, B.casing) + Math.max(0, B.core)) / (casingHp + innerHp), inner = B.casing <= 0;
    B.armourFlash = Math.max(0, B.armourFlash - dt);
    B.coreFlash = Math.max(0, B.coreFlash - dt);
    tint.copy(WHITE).lerp(SCORCHED, hurt * 0.85);
    M.hull.material.color.copy(tint);
    M.hull.material.emissive.copy(tint);
    M.hull.material.emissiveIntensity = 0.5 + B.armourFlash * 3 + B.coreFlash * 3;
    M.core.material.emissiveIntensity = 0.9 + (inner ? B.coreFlash * 6 : 0);
    if (!inner) {
      tint.copy(WHITE).lerp(SCORCHED, 1 - B.casing / casingHp);
      for (const { material } of M.casing) {
        material.color.copy(tint);
        material.emissive.copy(tint);
        material.emissiveIntensity = 0.45 + B.coreFlash * 6;
      }
    }
    M.reactor.scale.setScalar((open ? 1 : 0.6) + (inner ? Math.sin(B.t * (8 + 10 * hurt)) * 0.15 : 0));
    M.reactor.rotation.y = open ? B.t * (inner ? 4 : 1.2) : 0;
    for (const s of [-1, 1]) fx.glowSmall(B.u + s * 0.045, B.h + 0.03, B.v - 0.28, EYE, 0.9);
    fx.glowBig(B.u, B.h + CORE[1] + 0.02, B.v - CORE[2], inner ? INNER : REACTOR, inner ? 1.2 : open ? 0.8 : 0.25);
    if (Math.random() < hurt) fx.spark(B.u + rand(-0.15, 0.15), B.v + rand(-0.25, 0.25), B.h + 0.08, Math.random() < 0.5 ? HOT : 0x888899);
  }

  function updateDebris(dt) {
    for (const d of debris) {
      d.life -= dt;
      d.vel.y -= 1.6 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.spin[0] * dt; d.mesh.rotation.y += d.spin[1] * dt; d.mesh.rotation.z += d.spin[2] * dt;
      d.mesh.scale.setScalar(clamp(d.life, 0.01, 1));
      if (d.life <= 0) root.remove(d.mesh);
    }
    for (let i = debris.length - 1; i >= 0; i--) if (debris[i].life <= 0) debris.splice(i, 1);
  }

  return {
    update, hit, touches, target,
    get done() { return B.done; },
    get fighting() { return fighting(); },
    get hpFrac() { return (legs.reduce((n, l) => n + Math.max(0, l.shin) + Math.max(0, l.hp), 0) + Math.max(0, B.casing) + Math.max(0, B.core)) / maxHp; },
    get position() { return { u: B.u, v: B.v, h: B.h }; },
    get legsLeft() { return alive().length; },
    get shinsLeft() { return legs.filter((l) => l.shin > 0).length; },
    get casingLeft() { return Math.max(0, B.casing); },
    get feet() { return legs.map(({ u, v, h, hp }) => ({ u, v, h, hp })); }, // for tests
    kind: 'crawler',
    dispose() {
      root.remove(M.group);
      for (const d of debris) root.remove(d.mesh);
    },
  };
}
