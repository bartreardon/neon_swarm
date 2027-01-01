import * as THREE from 'three';

// Particles (explosion debris, engine trails) and glow halos. All positions are playfield-local (u, h, v).
// Glows are camera-facing additive sprites drawn as Points, which stands in for bloom: post-processing
// doesn't work well in WebXR.
const MAX_PARTICLES = 4000, MAX_GLOWS = 400;
const rand = (a, b) => a + Math.random() * (b - a);

export function createFx(root) {
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  // --- particles ---
  const partMesh = new THREE.InstancedMesh(
    new THREE.TetrahedronGeometry(0.018),
    new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
    MAX_PARTICLES,
  );
  partMesh.frustumCulled = false;
  partMesh.setColorAt(0, tint.set(0xffffff)); // create the colour buffer before the first render
  partMesh.count = 0;
  root.add(partMesh);
  const P = {};
  for (const k of ['u', 'v', 'h', 'vu', 'vv', 'vh', 'life', 'max', 'r', 'g', 'b', 'size']) P[k] = new Float32Array(MAX_PARTICLES);
  let head = 0;

  function emit(u, v, h, vu, vv, vh, life, size) {
    const i = head;
    head = (head + 1) % MAX_PARTICLES;
    P.u[i] = u; P.v[i] = v; P.h[i] = h;
    P.vu[i] = vu; P.vv[i] = vv; P.vh[i] = vh;
    P.life[i] = P.max[i] = life;
    P.size[i] = size;
    const w = Math.random() * 0.5;
    P.r[i] = THREE.MathUtils.lerp(tint.r, 1, w); P.g[i] = THREE.MathUtils.lerp(tint.g, 1, w); P.b[i] = THREE.MathUtils.lerp(tint.b, 1, w);
  }

  // --- glows ---
  const glowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const glowSets = [0.14, 0.34].map((size) => {
    const pos = new Float32Array(MAX_GLOWS * 3), col = new Float32Array(MAX_GLOWS * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      size, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    pts.frustumCulled = false;
    root.add(pts);
    return { pos, col, geo, size, material: pts.material, n: 0 };
  });

  function glow(set, u, h, v, hex, strength) {
    const s = glowSets[set];
    if (s.n >= MAX_GLOWS) return;
    s.pos[s.n * 3] = u; s.pos[s.n * 3 + 1] = h; s.pos[s.n * 3 + 2] = -v;
    tint.set(hex).multiplyScalar(strength).toArray(s.col, s.n * 3);
    s.n++;
  }

  return {
    explode(u, v, h, hex, n, power = 1) {
      tint.set(hex);
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2, z = rand(-0.2, 1), sp = rand(0.3, 1.4) * power, xy = Math.sqrt(1 - z * z);
        emit(u, v, h + 0.05, Math.cos(a) * xy * sp, Math.sin(a) * xy * sp, z * sp + 0.3 * power, rand(0.5, 1.1) * Math.sqrt(power), 1);
      }
    },
    // a small, short-lived trail spark
    spark(u, v, h, hex) {
      tint.set(hex);
      emit(u, v, h, rand(-0.1, 0.1), rand(-0.1, 0.1), rand(-0.05, 0.1), rand(0.2, 0.4), 0.6);
    },
    glowSmall: (u, h, v, hex, strength = 1) => glow(0, u, h, v, hex, strength),
    glowBig: (u, h, v, hex, strength = 1) => glow(1, u, h, v, hex, strength),

    step(dt) {
      const drag = Math.max(0, 1 - 1.5 * dt);
      for (let i = 0; i < MAX_PARTICLES; i++) {
        if (P.life[i] <= 0) continue;
        P.life[i] -= dt;
        P.vh[i] -= 1.6 * dt;
        P.vu[i] *= drag; P.vv[i] *= drag; P.vh[i] *= drag;
        P.u[i] += P.vu[i] * dt; P.v[i] += P.vv[i] * dt; P.h[i] += P.vh[i] * dt;
        if (P.h[i] < 0 && Math.abs(P.u[i]) < 1.2 && P.v[i] > -0.2) { // bounce off the playfield only where it exists
          P.h[i] = 0; P.vh[i] *= -0.45; P.vu[i] *= 0.7; P.vv[i] *= 0.7;
        }
      }
    },

    // after the game has queued this frame's glows
    sync(time) {
      let n = 0;
      for (let i = 0; i < MAX_PARTICLES; i++) {
        if (P.life[i] <= 0) continue;
        const k = P.life[i] / P.max[i];
        dummy.position.set(P.u[i], P.h[i], -P.v[i]);
        dummy.rotation.set(i, i * 0.7 + time * 4, 0);
        dummy.scale.setScalar((0.4 + k) * P.size[i]);
        dummy.updateMatrix();
        partMesh.setMatrixAt(n, dummy.matrix);
        partMesh.setColorAt(n++, tint.setRGB(P.r[i] * k, P.g[i] * k, P.b[i] * k));
      }
      partMesh.count = n;
      partMesh.instanceMatrix.needsUpdate = true;
      partMesh.instanceColor.needsUpdate = true;
      for (const s of glowSets) {
        s.material.size = s.size * root.scale.x; // point sizes ignore the playfield's scale
        s.geo.setDrawRange(0, s.n);
        s.geo.attributes.position.needsUpdate = true;
        s.geo.attributes.color.needsUpdate = true;
        s.n = 0;
      }
    },

    get particleCount() { return partMesh.count; },
  };
}
