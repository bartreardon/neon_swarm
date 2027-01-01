import * as THREE from 'three';

// Enemy ship models, built from simple parts and merged into one geometry per type so each type still draws
// as a single instanced mesh. Every part carries its own colour as vertex colours. Models face +z (towards
// the player) with +y up out of the playfield; sizes are in metres.

// Lambert material that glows in each part's own colour (stock three.js uses one emissive colour per material).
// Per-instance colour (InstancedMesh.setColorAt) tints both, which is how damage is shown.
export function shipMaterial(glow = 0.55) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0xffffff, emissiveIntensity: glow });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      'vec3 totalEmissiveRadiance = emissive;',
      'vec3 totalEmissiveRadiance = emissive * vColor.rgb;',
    );
  };
  return m;
}

export const RAD = Math.PI / 180;
export const NOSE = [Math.PI / 2, 0, 0]; // turns a cone/cylinder/capsule (built along +y) to point along +z

export function part(geo, color, { p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1] } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s),
  ));
  const c = new THREE.Color(color);
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) c.toArray(col, i);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// the same part on both sides: build(side) gets +1 then -1
export const pair = (build) => [build(1), build(-1)];

export function merge(parts) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const total = parts.reduce((n, g) => n + g.attributes[name].array.length, 0);
    const arr = new Float32Array(total);
    let off = 0;
    for (const g of parts) { arr.set(g.attributes[name].array, off); off += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  out.computeBoundingSphere();
  return out;
}

const EYE = 0xff3b3b, GLASS = 0x80f0ff, HOT = 0xffa030, WHITE = 0xffffff;

// Drone: a small green dart with swept fins and a red eye.
function drone() {
  const G = 0x5dff7a, DARK = 0x239a48;
  return merge([
    part(new THREE.ConeGeometry(0.028, 0.12, 6), G, { r: NOSE }),
    ...pair((s) => part(new THREE.BoxGeometry(0.075, 0.006, 0.035), DARK, { p: [s * 0.042, 0, -0.028], r: [0, s * 30 * RAD, s * -14 * RAD] })),
    part(new THREE.BoxGeometry(0.005, 0.03, 0.032), G, { p: [0, 0.017, -0.04] }),
    part(new THREE.SphereGeometry(0.012, 6, 4), EYE, { p: [0, 0.01, 0.03] }),
    part(new THREE.SphereGeometry(0.01, 6, 4), HOT, { p: [0, 0, -0.062] }),
  ]);
}

// Saucer: an orange disc with a bright rim, glass dome and a belly light. Spins as it flies.
function saucer() {
  const O = 0xffb02e;
  return merge([
    part(new THREE.SphereGeometry(0.062, 12, 6), O, { s: [1, 0.26, 1] }),
    part(new THREE.TorusGeometry(0.062, 0.008, 4, 18), 0xffe2a0, { r: [Math.PI / 2, 0, 0] }),
    part(new THREE.SphereGeometry(0.026, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), GLASS, { p: [0, 0.01, 0] }),
    part(new THREE.CylinderGeometry(0.02, 0.012, 0.012, 8), EYE, { p: [0, -0.018, 0] }),
    ...[0, 1, 2, 3, 4, 5].map((i) => part(new THREE.SphereGeometry(0.007, 4, 3), WHITE, {
      p: [Math.cos(i * Math.PI / 3) * 0.05, 0.006, Math.sin(i * Math.PI / 3) * 0.05],
    })),
  ]);
}

// Splitter pod: one half of the twin-hull splitter, also used on its own as the mini.
function pod(x, color) {
  return [
    part(new THREE.CapsuleGeometry(0.018, 0.06, 3, 8), color, { p: [x, 0, 0], r: NOSE }),
    part(new THREE.SphereGeometry(0.011, 6, 4), 0xffd0ff, { p: [x, 0.006, 0.045] }),
    part(new THREE.SphereGeometry(0.009, 6, 4), HOT, { p: [x, 0, -0.05] }),
    part(new THREE.BoxGeometry(0.004, 0.024, 0.026), color, { p: [x, 0.02, -0.03] }),
  ];
}

// Splitter: two violet pods joined by a strut with a glowing seam, where it will break apart.
function splitter() {
  const V = 0xa070ff;
  return merge([
    ...pod(0.036, V), ...pod(-0.036, V),
    part(new THREE.BoxGeometry(0.06, 0.008, 0.022), 0x5a3aa0),
    part(new THREE.BoxGeometry(0.006, 0.014, 0.026), WHITE),
  ]);
}

function mini() {
  return merge([
    ...pod(0, 0xd0a0ff),
    ...pair((s) => part(new THREE.BoxGeometry(0.03, 0.004, 0.02), 0x8a60d0, { p: [s * 0.024, 0, -0.015], r: [0, s * 25 * RAD, 0] })),
  ]);
}

// Armoured: a cyan beetle with a hexagonal shell, pincers, red eyes and six legs.
function armoured() {
  const C = 0x3cc8ff, LEG = 0x1a7aa0;
  return merge([
    part(new THREE.CylinderGeometry(0.058, 0.068, 0.028, 6), C, { s: [1, 1, 1.25] }),
    part(new THREE.CylinderGeometry(0.036, 0.056, 0.016, 6), 0xa6ecff, { p: [0, 0.022, -0.006], s: [1, 1, 1.25] }),
    part(new THREE.BoxGeometry(0.004, 0.006, 0.12), 0x0e5a80, { p: [0, 0.031, -0.006] }),
    ...pair((s) => part(new THREE.ConeGeometry(0.011, 0.05, 4), WHITE, { p: [s * 0.026, 0, 0.088], r: [Math.PI / 2, 0, s * -18 * RAD] })),
    ...pair((s) => part(new THREE.SphereGeometry(0.009, 6, 4), EYE, { p: [s * 0.022, 0.012, 0.066] })),
    ...[-0.035, 0, 0.035].flatMap((z) => pair((s) => part(new THREE.BoxGeometry(0.05, 0.005, 0.007), LEG, {
      p: [s * 0.07, -0.006, z], r: [0, s * z * 6, s * -20 * RAD],
    }))),
  ]);
}

// Flagship: a big magenta warship with swept wings, wingtip pods, a glass cockpit, crest and twin engines.
function flagship() {
  const M = 0xff3df0, WING = 0xa0208f, POD = 0xffb0f5;
  return merge([
    part(new THREE.OctahedronGeometry(0.06), M, { s: [0.75, 0.45, 1.9] }),
    ...pair((s) => part(new THREE.BoxGeometry(0.14, 0.008, 0.075), WING, { p: [s * 0.085, -0.004, -0.03], r: [0, s * -22 * RAD, s * -8 * RAD] })),
    ...pair((s) => part(new THREE.CylinderGeometry(0.012, 0.014, 0.075, 6), POD, { p: [s * 0.155, 0.004, -0.05], r: NOSE })),
    ...pair((s) => part(new THREE.SphereGeometry(0.008, 5, 3), EYE, { p: [s * 0.155, 0.004, -0.01] })),
    part(new THREE.SphereGeometry(0.022, 8, 6), GLASS, { p: [0, 0.024, 0.045], s: [1, 0.6, 1.5] }),
    part(new THREE.BoxGeometry(0.006, 0.05, 0.06), M, { p: [0, 0.035, -0.055], r: [-20 * RAD, 0, 0] }),
    ...pair((s) => part(new THREE.SphereGeometry(0.017, 6, 4), HOT, { p: [s * 0.03, 0, -0.105] })),
  ]);
}

// spin: the model turns about its own up axis while flying (symmetric shapes only)
// scale: keeps wide ships inside the formation spacing (0.19 m between columns)
const DEFS = {
  D: { build: drone },
  R: { build: saucer, spin: 3 },
  S: { build: splitter },
  A: { build: armoured, scale: 0.85 },
  F: { build: flagship, scale: 0.62 },
  m: { build: mini },
};
export const SHIPS = Object.fromEntries(Object.entries(DEFS).map(([k, d]) => [k, {
  ...d,
  build: () => { const g = d.build(); if (d.scale) { g.scale(d.scale, d.scale, d.scale); g.computeBoundingSphere(); } return g; },
}]));

// --- player ship ---------------------------------------------------------------------------------------
// Close to the original simple dart: a glowing six-sided cone hull and flat swept wings, plus a small glass
// canopy, glowing wingtips and twin engines. Built facing +z like the enemies, then turned to face away.
export const PLAYER_MUZZLES = [-0.045, 0.045]; // where double shot fires from, on the wings
export const PLAYER_ENGINES = [-0.016, 0.016];

export function buildPlayer() {
  const HULL = 0x9ff6ff, WING = 0x2a8cff, TIP = 0x3cf0ff, METAL = 0x5a6478;
  const wing = new THREE.CylinderGeometry(0.1, 0.1, 0.008, 3); // a flat triangle: a delta wing
  const g = merge([
    part(new THREE.ConeGeometry(0.04, 0.17, 6), HULL, { r: NOSE }),
    part(wing, WING, { p: [0, -0.004, -0.035], s: [0.95, 1, 0.55] }), // tip forward, wide edge at the back
    part(new THREE.SphereGeometry(0.016, 8, 6), GLASS, { p: [0, 0.016, 0.005], s: [0.8, 0.6, 1.7] }),
    ...pair((s) => part(new THREE.BoxGeometry(0.008, 0.012, 0.03), TIP, { p: [s * 0.083, -0.002, -0.06] })),
    ...PLAYER_ENGINES.map((x) => part(new THREE.CylinderGeometry(0.011, 0.014, 0.024, 8), METAL, { p: [x, 0, -0.088], r: NOSE })),
    ...PLAYER_ENGINES.map((x) => part(new THREE.SphereGeometry(0.01, 6, 4), HOT, { p: [x, 0, -0.1] })),
  ]);
  g.rotateY(Math.PI); // nose away from the player
  return g;
}

// --- power-ups -----------------------------------------------------------------------------------------
// Upright icons (y is up out of the playfield) that sit inside a spinning ring under a light beam.
const METAL_ICON = 0x8890a8;
// the homing missile in flight: nose towards -z (forwards, like the ships), fins and a hot nozzle at the back
export function buildMissile() {
  return merge([
    part(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 8), 0xdde4f0, { r: NOSE }),
    part(new THREE.ConeGeometry(0.008, 0.022, 8), 0xff4020, { p: [0, 0, -0.041], r: [-Math.PI / 2, 0, 0] }),
    ...[0, 1, 2, 3].map((k) => part(new THREE.BoxGeometry(0.003, 0.016, 0.018), 0xff7a30, { p: [Math.sin(k * Math.PI / 2) * 0.011, Math.cos(k * Math.PI / 2) * 0.011, 0.024], r: [0, 0, -k * Math.PI / 2] })),
    part(new THREE.CylinderGeometry(0.006, 0.008, 0.008, 8), 0xffc060, { p: [0, 0, 0.033], r: NOSE }),
  ]);
}
export const POWER_ICONS = {
  // two bullets side by side
  double: () => merge(pair((s) => [
    part(new THREE.CapsuleGeometry(0.009, 0.03, 3, 8), 0x40e0ff, { p: [s * 0.014, 0, 0] }),
    part(new THREE.ConeGeometry(0.009, 0.016, 8), WHITE, { p: [s * 0.014, 0.027, 0] }),
  ]).flat()),
  // three bullets fanned out
  spread: () => merge([-25, 0, 25].flatMap((deg) => {
    const a = deg * RAD;
    return [
      part(new THREE.CapsuleGeometry(0.008, 0.026, 3, 8), 0xff8c2e, { p: [Math.sin(a) * 0.016, Math.cos(a) * 0.012 - 0.006, 0], r: [0, 0, -a] }),
      part(new THREE.ConeGeometry(0.008, 0.014, 8), WHITE, { p: [Math.sin(a) * 0.036, Math.cos(a) * 0.032 - 0.006, 0], r: [0, 0, -a] }),
    ];
  })),
  // a five-pointed gold star: invincibility
  star: () => {
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.016 : 0.038;
      if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.003, bevelSegments: 1 });
    g.translate(0, 0, -0.005);
    g.deleteAttribute('uv');
    return merge([part(g, 0xffd23a), part(new THREE.SphereGeometry(0.011, 8, 6), WHITE, { s: [1, 1, 1.6] })]);
  },
  // two stacked chevrons: rapid fire
  rapid: () => merge([0, 0.024].flatMap((y) => pair((s) => part(new THREE.BoxGeometry(0.007, 0.03, 0.009), y ? WHITE : 0xa070ff,
    { p: [s * 0.01, y - 0.014, 0], r: [0, 0, s * 50 * RAD] })))),
  // a slim glowing rod rising out of an emitter ring: laser
  laser: () => merge([
    part(new THREE.CapsuleGeometry(0.006, 0.05, 3, 8), 0xff3ca0, { p: [0, 0.008, 0] }),
    part(new THREE.CylinderGeometry(0.003, 0.003, 0.064, 6), WHITE, { p: [0, 0.008, 0] }),
    part(new THREE.TorusGeometry(0.016, 0.005, 6, 16), 0xff3ca0, { p: [0, -0.024, 0], r: [Math.PI / 2, 0, 0] }),
    part(new THREE.CylinderGeometry(0.012, 0.016, 0.01, 12), METAL_ICON, { p: [0, -0.028, 0] }),
  ]),
  // a green plasma ball in two crossed orbits: double damage
  plasma: () => merge([
    part(new THREE.IcosahedronGeometry(0.017, 1), 0x30ff30),
    part(new THREE.OctahedronGeometry(0.014), WHITE, { s: [0.6, 1.6, 0.6] }),
    ...pair((s) => part(new THREE.TorusGeometry(0.033, 0.003, 4, 20), 0x30ff30, { r: [0, s * 50 * RAD, s * 30 * RAD] })),
  ]),
  // a missile standing on end: homing missile
  missile: () => buildMissile().rotateX(Math.PI / 2).scale(1.3, 1.3, 1.3),
  // a hexagonal shield plate with a bright core
  shield: () => merge([
    part(new THREE.CylinderGeometry(0.034, 0.034, 0.01, 6), 0x60ff90, { r: [Math.PI / 2, 0, Math.PI / 6] }),
    part(new THREE.CylinderGeometry(0.02, 0.02, 0.014, 6), 0xc8ffd8, { r: [Math.PI / 2, 0, Math.PI / 6] }),
    part(new THREE.TorusGeometry(0.036, 0.004, 4, 6), WHITE, { r: [0, 0, Math.PI / 6] }),
  ]),
};
