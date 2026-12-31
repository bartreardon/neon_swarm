import * as THREE from 'three';
import { createPanel } from './panel.js';
import { SHIPS, shipMaterial, buildPlayer, POWER_ICONS } from './ships.js';
import { buildBossModel } from './boss.js';

// Every model, enlarged and slowly turning: enemies on top, the player and power-ups below, the boss at the
// bottom. Used by ?ships and by the pause menu's enemy guide (which highlights the selected entry).
const ENTRIES = [
  ['D', 'Drone', '50 / 100', 'Basic fighter. Points double when it is diving.'],
  ['R', 'Saucer', '80 / 160', 'Spinning saucer.'],
  ['S', 'Splitter', '100 / 200', 'Splits into two minis that dive straight at you.'],
  ['A', 'Armoured', '150 / 300', 'Takes 2 hits. Turns red when damaged.'],
  ['F', 'Flagship', '400 / 800', 'Takes 2 hits, dives with escorts, always drops a power-up.'],
  ['m', 'Mini', '50 / 100', 'Half of a splitter.'],
  ['player', 'Your ship', '', 'Double shot fires from the wings.'],
  ['double', 'Double shot', '12 s', 'Two parallel shots. Pickups stack, up to 40 s.'],
  ['spread', 'Spread shot', '10 s', 'Three-way shot. Pickups stack, up to 40 s.'],
  ['shield', 'Shield', '1 hit', 'Absorbs one hit.'],
  ['star', 'Invincible', '10 s', 'Bombs fizzle and divers that hit you are destroyed.'],
  ['rapid', 'Rapid fire', '12 s', `Twice the fire rate, any weapon. Drops after a 25 kill streak.`],
  ['laser', 'Laser', '8 s', `Piercing beams from every barrel. Drops after a 50 kill streak.`],
  ['missile', 'Homing missile', 'hold 5', 'From wave 10. Fire with X (or pinch with your other hand). Splash damage. Some pickups hold two.'],
  ['boss', 'Dreadnought', 'boss 1-6', 'Core shielded until both pods die. Boss 3+: a shielded pod. 5+: pods detach.'],
  ['carrier', 'Carrier', 'boss 7+', 'Pods shield and detach. When it dies, the dreadnought inside breaks out.'],
];

function build(key) {
  if (key === 'boss') return buildBossModel().group;
  if (key === 'carrier') return buildBossModel('carrier').group;
  const geo = SHIPS[key] ? SHIPS[key].build() : key === 'player' ? buildPlayer() : POWER_ICONS[key]();
  return new THREE.Mesh(geo, material());
}
let mat = null;
const material = () => (mat ??= shipMaterial());
const label = (text) => {
  const tag = createPanel(256, 64, 0.24, 0.06);
  tag.ctx.font = 'bold 34px ui-monospace, Menlo, monospace';
  tag.ctx.fillStyle = '#7ff';
  tag.ctx.textAlign = 'center';
  tag.ctx.fillText(text.toUpperCase(), 128, 44);
  tag.refresh();
  return tag.mesh;
};

// ?ships: everything at once, labelled
export function createGallery() {
  const group = new THREE.Group();
  const models = [];
  const place = ([key, name], x, y, scale) => {
    const obj = build(key);
    obj.scale.setScalar(scale);
    obj.position.set(x, y, 0);
    group.add(obj);
    models.push(obj);
    const tag = label(name);
    tag.position.set(x, y - 0.2, 0);
    group.add(tag);
  };
  const bossAt = ENTRIES.findIndex(([key]) => key === 'boss');
  [ENTRIES.slice(0, 6), ENTRIES.slice(6, bossAt)].forEach((row, r) => row.forEach((e, i) => place(e, (i - (row.length - 1) / 2) * 0.28, -r * 0.42, 2.2)));
  place(ENTRIES[bossAt], -0.6, -0.95, 1.4);
  place(ENTRIES[bossAt + 1], 0.55, -0.95, 1.1);
  return {
    group,
    update(time) { models.forEach((m, i) => m.rotation.set(0.35, time / 1500 + i * 0.7, 0)); },
  };
}

// the pause menu's guide: one model at a time, big, turning. Models are built the first time they're shown.
export const GUIDE = ENTRIES.map(([key, name, value, desc]) => ({ key, name, value, desc }));
export function createShowcase() {
  const group = new THREE.Group();
  group.visible = false;
  const models = {};
  let current = null, fitSize = null;
  const box = new THREE.Box3(), sphere = new THREE.Sphere();
  // scale the group so the current model is about `size` metres across (null: its normal size)
  function applyFit() {
    if (!current || fitSize == null) { group.scale.setScalar(1); return; }
    if (current.userData.radius == null) {
      current.updateWorldMatrix(true, true); // so the group's scale in the measurement is the current one
      current.userData.radius = box.setFromObject(current).getBoundingSphere(sphere).radius / group.scale.x;
    }
    group.scale.setScalar(fitSize / (2 * current.userData.radius));
  }
  return {
    group,
    fit(size) { fitSize = size; applyFit(); },
    show(i) {
      if (current) current.visible = false;
      const { key } = GUIDE[i];
      if (!models[key]) {
        const obj = build(key);
        obj.scale.setScalar(key === 'boss' ? 0.45 : key === 'carrier' ? 0.3 : 2.4);
        group.add(obj);
        models[key] = obj;
      }
      current = models[key];
      current.visible = true;
      applyFit();
    },
    update(time) { if (current) current.rotation.set(0.45, time / 1200, 0); },
  };
}
