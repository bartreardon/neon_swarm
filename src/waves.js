import * as THREE from 'three';

// Wave content: enemy types, formation layouts, and the flight paths used for entries, dives, returns and
// bonus stages. Paths are Catmull-Rom curves through playfield-local points written as V(u, h, v).
// `head` (the player's head in playfield coordinates) lets paths come from behind or buzz the player.

// Models are in ships.js; colour here is the type's identity colour (glows, debris).
export const TYPES = {
  D: { name: 'drone', color: 0x5dff7a, hp: 1, score: 50 },
  R: { name: 'saucer', color: 0xffb02e, hp: 1, score: 80 },
  S: { name: 'splitter', color: 0xa070ff, hp: 1, score: 100 },
  A: { name: 'armoured', color: 0x3cc8ff, hp: 2, score: 150 },
  F: { name: 'flagship', color: 0xff3df0, hp: 2, score: 400 },
  m: { name: 'mini', color: 0xd0a0ff, hp: 1, score: 50 },
};

// Rows from the far end towards the player; '.' is an empty slot. Later waves reuse the last layout.
export const LAYOUTS = [
  ['...RR...', 'RRRRRRRR', 'DDDDDDDD', 'DDDDDDDD'],
  ['..AFFA..', 'RRRRRRRR', 'DDDDDDDD', 'DDDDDDDD'],
  ['..AFFA..', 'SRRRRRRS', 'DDDDDDDD', 'DDDDDDDD'],
  ['.AAFFAA.', 'SRRSSRRS', 'DDRRRRDD', 'DDDDDDDD'],
];

export const COLS = 8, SX = 0.19, SV = 0.24;
// every 5th wave is a boss, every 4th a bonus stage (the boss wins where they coincide, e.g. wave 20)
export const waveKind = (wave) => (wave % 5 === 0 ? 'boss' : wave % 4 === 0 ? 'bonus' : 'normal');

// every 50th wave the boss is the crawler (crawler.js)
export const isMegaBoss = (wave) => wave % 50 === 0;

// how hard a wave is, by count of normal waves so far
export function difficulty(n) {
  return {
    pathSpeed: Math.min(2.2, 1.3 + n * 0.06),
    diveEvery: Math.max(0.6, 2.8 - n * 0.22),
    maxDivers: Math.min(5, 1 + Math.floor(n / 2)),
    bombSpeed: Math.min(2.6, 1.5 + n * 0.08),
    formationFireEvery: n < 2 ? Infinity : Math.max(0.8, 3.5 - n * 0.25),
  };
}

const V = (u, h, v) => new THREE.Vector3(u, h, v);
const curve = (pts) => new THREE.CatmullRomCurve3(pts, false, 'centripetal');
const clampU = (u, HW) => THREE.MathUtils.clamp(u, -HW + 0.05, HW - 0.05);

export function slotPos(row, col, L) {
  return V((col - (COLS - 1) / 2) * SX, 0, L - 0.35 - row * SV);
}

// --- entries: fly from off-field into a formation slot --------------------------------------------------
export const ENTRY_KINDS = ['side', 'loop', 'spiral', 'behind'];

export function entryPath(kind, side, slot, { L, HW, head }) {
  switch (kind) {
    case 'loop': return curve([
      V(side * 0.3, 1.0, L + 1.2), V(side * 0.3, 0.3, L * 0.55), V(side * 0.55, 0.2, L * 0.3),
      V(side * 0.85, 0.3, L * 0.45), V(side * 0.55, 0.4, L * 0.6), slot,
    ]);
    case 'spiral': {
      const pts = [];
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * Math.PI * 3 * side;
        pts.push(V(Math.sin(a) * 0.5, 1.6 - i * 0.13, L * 0.6 + Math.cos(a) * 0.4));
      }
      return curve([...pts, slot]);
    }
    case 'behind': return curve([ // from behind the player, over the shoulder, down into the field
      V(head.x + side * 2.0, head.y + 1.4, head.z - 4), V(head.x + side * 0.9, head.y + 0.7, head.z - 0.6),
      V(side * 0.6, 0.9, L * 0.35), V(side * 0.3, 0.4, L * 0.7), slot,
    ]);
    default: return curve([ // 'side': swoop in from a far corner, cross over, settle
      V(side * (HW + 0.6), 0.8, L + 0.4), V(side * 0.4, 0.4, L * 0.5), V(-side * 0.3, 0.2, L * 0.35), slot,
    ]);
  }
}

// --- dives: leave the formation and attack -------------------------------------------------------------
// Each returns { curve, fireAt (path progress at which it drops a bomb, or null), ends: 'edge' | 'behind' }
export function divePath(kind, from, { L, HW, head, playerU }, dir) {
  const pu = clampU(playerU, HW);
  switch (kind) {
    case 'loop': return {
      curve: curve([
        from, V(from.x + dir * 0.2, 0.3, from.z - 0.4), V(from.x * 0.5, 0.25, L * 0.5),
        V(from.x * 0.5 + dir * 0.35, 0.3, L * 0.35), V(from.x * 0.5, 0.35, L * 0.2), V(from.x * 0.5 - dir * 0.35, 0.3, L * 0.35),
        V(pu, 0.15, L * 0.25), V(pu + dir * 0.2, 0.05, 0.4), V(pu + dir * 0.4, 0.05, -0.4),
      ]),
      fireAt: 0.75, ends: 'edge',
    };
    case 'buzz': return { // rise out of the field and zoom at the player's face, then peel off behind
      curve: curve([
        from, V(from.x + dir * 0.2, 0.4, from.z - 0.3), V(from.x * 0.5, 0.5, L * 0.45),
        V(head.x + dir * 0.25, head.y - 0.25, head.z + 0.9), V(head.x + dir * 1.4, head.y + 0.5, head.z - 0.8),
      ]),
      fireAt: 0.3, ends: 'behind',
    };
    case 'mini': return {
      curve: curve([from, V((from.x + pu) / 2 + dir * 0.3, 0.2, from.z * 0.6), V(pu, 0.05, 0.3), V(pu - dir * 0.3, 0.05, -0.4)]),
      fireAt: null, ends: 'gone',
    };
    default: return { // 'solo'
      curve: curve([
        from, V(from.x + dir * 0.3, 0.35, from.z - 0.4), V((from.x + pu) / 2, 0.45, L * 0.5),
        V(pu, 0.2, 0.6), V(pu + dir * 0.3, 0.05, -0.4),
      ]),
      fireAt: 0.45, ends: 'edge',
    };
  }
}

// --- returns: back to the formation slot after a dive ---------------------------------------------------
// Title-screen demo flights: long, smooth showpiece loops out of the formation and back into the slot.
// Nothing here attacks; the curves are wide and gentle so they read as display flying, not dives.
export const DEMO_KINDS = ['swoop', 'figure8', 'climb', 'weave'];
export function demoPath(kind, from, slot, { L, HW }, dir) {
  const W = HW - 0.15, x = from.x;
  switch (kind) {
    case 'swoop': return curve([ // out wide, sweep down the field, across the near end and back up the other side
      from, V(x + dir * 0.25, 0.08, from.z - 0.25), V(dir * W, 0.16, L * 0.55), V(dir * W * 0.6, 0.1, 0.75),
      V(-dir * W * 0.6, 0.12, 0.7), V(-dir * W, 0.2, L * 0.5), V(slot.x - dir * 0.3, 0.12, slot.z + 0.15), slot]);
    case 'figure8': return curve([ // a loop on each side of the field
      from, V(x + dir * 0.2, 0.06, from.z - 0.3), V(dir * W * 0.5, 0.1, L * 0.45), V(dir * W, 0.16, L * 0.6),
      V(dir * W * 0.5, 0.2, L * 0.78), V(0, 0.14, L * 0.55), V(-dir * W * 0.5, 0.1, L * 0.35),
      V(-dir * W, 0.16, L * 0.5), V(-dir * W * 0.5, 0.2, L * 0.7), V(slot.x, 0.1, slot.z + 0.2), slot]);
    case 'climb': return curve([ // up high in a slow arc, rolling over the top, and back down into place
      from, V(x + dir * 0.15, 0.25, from.z - 0.2), V(x + dir * 0.6, 0.7, L * 0.55), V(x, 0.95, L * 0.4),
      V(x - dir * 0.6, 0.7, L * 0.55), V(slot.x - dir * 0.15, 0.25, slot.z + 0.2), slot]);
    default: return curve([ // 'weave': a long S-curve down to the near end and straight back up the middle
      from, V(x + dir * 0.3, 0.06, from.z - 0.4), V(-dir * W * 0.7, 0.1, L * 0.5), V(dir * W * 0.7, 0.12, L * 0.3),
      V(0, 0.14, 0.6), V(-dir * W * 0.4, 0.2, L * 0.4), V(slot.x, 0.14, slot.z - 0.3), slot]);
  }
}

export function returnPath(kind, from, slot, { L, head }) {
  if (kind === 'overhead') { // from behind the player, back over their head and down into the field
    return curve([from, V(from.x * 0.4, head.y + 1.1, head.z + 0.6), V(0, 1.0, L * 0.7), slot]);
  }
  if (kind === 'climb') { // pull up steeply in front of the player and arc back into formation
    return curve([from, V(from.x, 0.9, -0.1), V(from.x * 0.5, 1.4, L * 0.4), V(slot.x, 0.6, L * 0.8), slot]);
  }
  return curve([V(slot.x, 0.6, L + 0.8), slot]); // 'top': reappear above the far end
}

// --- bonus stages: streams that fly through the field and leave --------------------------------------------
// Five stages in turn (then round again, faster). Each group is a stream: path kind, side it starts from,
// enemy type, how many, and mirror (half from each side at once, crossing). Groups follow each other.
const g = (kind, side, type, count = 8, mirror = false) => ({ kind, side, type, count, mirror });
export const BONUS_STAGES = [
  { name: 'CROSSING', speed: 1.6, groups: [g('cross', -1, 'D'), g('behind', 1, 'R'), g('figure8', -1, 'D'), g('spiralOut', 1, 'R'), g('cross', -1, 'D')] },
  { name: 'PINCER', speed: 1.6, groups: [g('pincer', -1, 'D', 8, true), g('zigzag', 1, 'S'), g('pincer', 1, 'R', 8, true), g('wave', -1, 'S'), g('pincer', -1, 'D', 8, true)] },
  { name: 'CORKSCREW', speed: 1.7, groups: [g('helix', -1, 'R'), g('orbit', 1, 'S'), g('helix', 1, 'R'), g('orbit', -1, 'S'), g('helix', -1, 'F', 6)] },
  { name: 'DOWNPOUR', speed: 1.5, groups: [g('rain', 1, 'm'), g('wave', -1, 'D'), g('rain', -1, 'm'), g('zigzag', 1, 'S'), g('rain', 1, 'm')] },
  { name: 'GAUNTLET', speed: 1.4, groups: [g('zigzag', -1, 'A'), g('orbit', 1, 'R'), g('pincer', -1, 'A', 8, true), g('behind', 1, 'F', 6), g('wave', -1, 'D')] },
];
// which stage the nth bonus stage is (n from 1), and how much faster for each time round
export function bonusStage(n) {
  const k = (n - 1) % BONUS_STAGES.length, lap = Math.floor((n - 1) / BONUS_STAGES.length);
  const st = BONUS_STAGES[k];
  return { ...st, speed: st.speed * (1 + 0.08 * Math.min(lap, 4)) };
}
export const bonusNumber = (wave) => { let n = 0; for (let w = 1; w <= wave; w++) if (waveKind(w) === 'bonus') n++; return n; };

// j: the enemy's place in its stream (rain uses it for the column)
export function bonusPath(kind, side, { L, HW, head }, j = 0) {
  switch (kind) {
    case 'pincer': return curve([ // in from the side, cut across to the middle, curl and leave by the far corner
      V(side * (HW + 0.5), 0.4, L * 0.9), V(side * 0.5, 0.15, L * 0.6), V(0, 0.12, L * 0.35),
      V(-side * 0.35, 0.15, L * 0.5), V(side * 0.15, 0.2, L * 0.75), V(side * (HW + 0.6), 0.8, L + 0.4),
    ]);
    case 'zigzag': return curve([ // side to side down the field, out past the near corner
      V(side * (HW + 0.4), 0.35, L * 0.9), V(-side * 0.6, 0.12, L * 0.72), V(side * 0.6, 0.12, L * 0.54),
      V(-side * 0.6, 0.12, L * 0.36), V(side * 0.6, 0.12, L * 0.18), V(side * (HW + 0.7), 0.5, 0),
    ]);
    case 'wave': { // a sine wave straight across the middle of the field
      const pts = [];
      for (let i = 0; i <= 8; i++) pts.push(V(side * (HW + 0.5 - i * (2 * HW + 1) / 8), 0.14, L * 0.5 + Math.sin(i * 1.4) * 0.45));
      return curve(pts);
    }
    case 'helix': { // a corkscrew from the far end down towards the player, then out to the side
      const pts = [];
      for (let i = 0; i <= 14; i++) {
        const a = (i / 14) * Math.PI * 4 * side;
        pts.push(V(Math.sin(a) * 0.5, 0.28 + Math.cos(a) * 0.16, L + 0.4 - i * (L * 0.8) / 14));
      }
      return curve([...pts, V(side * (HW + 0.7), 0.7, L * 0.15)]);
    }
    case 'orbit': { // drop in from above, circle the middle of the field once and a bit, leave over the far end
      const pts = [V(side * 0.3, 1.2, L + 0.6)];
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI + (i / 10) * Math.PI * 2.4 * side;
        pts.push(V(Math.sin(a) * 0.65, 0.14, L * 0.52 + Math.cos(a) * 0.55));
      }
      return curve([...pts, V(-side * (HW + 0.6), 0.9, L + 0.5)]);
    }
    case 'rain': { // straight down out of the sky in columns across the field, then low and out over your head
      const x = side * (-0.7 + (j % 8) * 0.2);
      return curve([V(x, 1.8, L * 0.75), V(x, 0.5, L * 0.6), V(x, 0.12, L * 0.42), V(x, 0.12, L * 0.2), V(x * 0.8, head.y + 0.4, head.z - 0.5)]);
    }
    case 'behind': return curve([
      V(head.x + side * 2, head.y + 1.2, head.z - 4), V(head.x + side * 0.8, head.y + 0.6, head.z - 0.4),
      V(side * 0.4, 0.15, L * 0.3), V(-side * 0.4, 0.15, L * 0.6), V(-side * (HW + 0.6), 0.8, L + 0.5),
    ]);
    case 'figure8': return curve([
      V(side * (HW + 0.5), 0.5, L * 0.8), V(0, 0.15, L * 0.55), V(-side * 0.6, 0.15, L * 0.35), V(-side * 0.6, 0.2, L * 0.65),
      V(0, 0.15, L * 0.5), V(side * 0.6, 0.15, L * 0.3), V(side * 0.6, 0.2, L * 0.6), V(0, 0.8, L + 0.8),
    ]);
    case 'spiralOut': {
      const pts = [V(-side * (HW + 0.5), 0.2, L * 0.25)];
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * Math.PI * 2.5 * side;
        pts.push(V(Math.sin(a) * 0.55, 0.12 + i * i * 0.025, L * 0.4 + Math.cos(a) * 0.35 + i * 0.12));
      }
      return curve(pts);
    }
    default: return curve([ // 'cross': in from a far corner, loop low through the field, out the other side
      V(side * (HW + 0.5), 0.6, L + 0.5), V(side * 0.2, 0.15, L * 0.6), V(-side * 0.5, 0.15, L * 0.3),
      V(-side * 0.2, 0.2, L * 0.55), V(-side * (HW + 0.6), 0.8, L + 0.6),
    ]);
  }
}
