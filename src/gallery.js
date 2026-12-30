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
  ['boss', 'Boss', '5000 x n', 'Every 5th wave. Destroy both pods to expose the core.'],
];

function build(key) {
  if (key === 'boss') return buildBossModel().group;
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
  [ENTRIES.slice(0, 6), ENTRIES.slice(6, 11)].forEach((row, r) => row.forEach((e, i) => place(e, (i - (row.length - 1) / 2) * 0.34, -r * 0.42, 2.2)));
  place(ENTRIES[11], 0, -0.95, 1.6);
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
  let current = null;
  return {
    group,
    show(i) {
      if (current) current.visible = false;
      const { key } = GUIDE[i];
      if (!models[key]) {
        const obj = build(key);
        obj.scale.setScalar(key === 'boss' ? 0.45 : 2.4);
        group.add(obj);
        models[key] = obj;
      }
      current = models[key];
      current.visible = true;
    },
    update(time) { if (current) current.rotation.set(0.45, time / 1200, 0); },
  };
}
