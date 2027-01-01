import * as THREE from 'three';

// The playfield: a tilted plane whose local axes are u = x (left/right), v = -z (away from you),
// h = y (up out of the plane). Game objects are children of `group` placed at (u, h, -v).
export function createPlayfield(field) {
  const group = new THREE.Group();
  const { width: W, length: L } = field;

  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(W, L),
    new THREE.MeshBasicMaterial({ color: 0x050b26, transparent: true, opacity: 0.6, depthWrite: false }),
  );
  surface.rotation.x = -Math.PI / 2;
  surface.position.z = -L / 2;

  const grid = [];
  for (let u = -W / 2; u <= W / 2 + 1e-6; u += 0.25) grid.push(u, 0.002, 0, u, 0.002, -L);
  for (let v = 0; v <= L + 1e-6; v += 0.25) grid.push(-W / 2, 0.002, -v, W / 2, 0.002, -v);
  const gridLines = lines(grid, 0x1f3f9a, 0.55);
  const rails = lines([-W / 2, 0.004, 0, -W / 2, 0.004, -L, W / 2, 0.004, 0, W / 2, 0.004, -L, -W / 2, 0.004, 0, W / 2, 0.004, 0], 0x3cf0ff, 1);

  group.add(surface, gridLines, rails);

  // jolt: a small offset along the plane's normal (the death shake)
  // field.scale enlarges it around the player's eyes, at height field.eyeY (see SIZES in config.js)
  function apply(jolt = 0) {
    const k = field.scale ?? 1, eyeY = field.eyeY ?? 0;
    group.rotation.x = THREE.MathUtils.degToRad(field.tilt);
    group.position.set(0, eyeY + (field.height - eyeY) * k, -field.distance * k);
    group.translateY(jolt * k);
    group.scale.setScalar(k);
    group.updateMatrixWorld();
  }
  apply();
  return { group, apply };
}

function lines(points, color, opacity) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
}

function starColor(c) {
  return c.setHSL(0.55 + Math.random() * 0.2, 0.6, 0.5 + Math.random() * 0.5);
}

// Distant stars on a sphere: fixed pixel size, never move.
export function createBackdrop(count = 2500) {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = 150 + Math.random() * 40;
    const s = Math.sqrt(1 - z * z);
    pos.set([Math.cos(a) * s * r, z * r, Math.sin(a) * s * r], i * 3);
    starColor(c).toArray(col, i * 3);
  }
  return points(pos, col, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false }));
}

// Stars streaming towards the player, as if flying into the field. A tunnel around the player's line of travel
// stays empty so nothing flies past your face (comfort in VR). Lives in the stage, so it follows recentering.
export function createStarStream(count = 1500) {
  const NEAR = 25, FAR = -180, SPREAD = 90, TUNNEL = 14, STAR = 0.18;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  const place = (i, z) => {
    let x, y;
    do { x = (Math.random() * 2 - 1) * SPREAD; y = (Math.random() * 2 - 1) * SPREAD; } while (Math.hypot(x, y - 1.5) < TUNNEL);
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
  };
  for (let i = 0; i < count; i++) { place(i, FAR + Math.random() * (NEAR - FAR)); starColor(c).toArray(col, i * 3); }
  const obj = points(pos, col, new THREE.PointsMaterial({ size: STAR, sizeAttenuation: true, vertexColors: true, fog: false, depthWrite: false }));
  const attr = obj.geometry.attributes.position;
  obj.frustumCulled = false;

  // enlarged with the playfield, so the stars stay behind it
  obj.userData.resize = (k, eyeY) => {
    obj.scale.setScalar(k);
    obj.position.y = eyeY * (1 - k);
    obj.material.size = STAR * k; // (point sizes ignore the object's scale)
  };
  obj.userData.update = (dt, speed) => {
    if (!speed) return;
    for (let i = 0; i < count; i++) {
      pos[i * 3 + 2] += speed * dt;
      if (pos[i * 3 + 2] > NEAR) place(i, FAR);
    }
    attr.needsUpdate = true;
  };
  return obj;
}

function points(pos, col, material) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Points(geo, material);
}
