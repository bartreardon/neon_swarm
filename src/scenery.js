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

// Distant stars on a sphere, varied as in a real sky: most are faint and small, a few stand out, and their colours
// run from blue-white through white to yellow and orange. The whole sphere turns very slowly.
const STAR_COLORS = [[0.25, 0x9db8ff], [0.6, 0xe8eeff], [0.8, 0xfff1d6], [0.93, 0xffd09a], [1, 0xff9f6e]]; // [share up to, colour]
const SKY_TURN = 0.006; // radians a second: half the nebula's drift
const SKY_AXIS = new THREE.Vector3(0.25, 1, 0.15).normalize();
export function createBackdrop(count = 3500) {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = 150 + Math.random() * 40;
    const s = Math.sqrt(1 - z * z);
    pos.set([Math.cos(a) * s * r, z * r, Math.sin(a) * s * r], i * 3);
    const bright = Math.pow(Math.random(), 5), pick = Math.random(); // 0 to 1, mostly near 0
    c.set(STAR_COLORS.find(([upTo]) => pick <= upTo)[1]).multiplyScalar(0.12 + Math.random() * 0.18 + 0.7 * bright).toArray(col, i * 3);
    size[i] = 1.3 + 2.2 * bright;
  }
  const material = new THREE.PointsMaterial({ size: 1, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending });
  material.onBeforeCompile = (shader) => { // a size for each star, and round, soft-edged dots
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'attribute float starSize;\nvoid main() {')
      .replace('gl_PointSize = size;', 'gl_PointSize = size * starSize;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\ndiffuseColor.a *= smoothstep(0.5, 0.2, length(gl_PointCoord - 0.5));');
  };
  const obj = points(pos, col, material);
  obj.geometry.setAttribute('starSize', new THREE.BufferAttribute(size, 1));
  obj.renderOrder = -5; // behind the other see-through things
  obj.userData.update = (dt) => obj.rotateOnAxis(SKY_AXIS, SKY_TURN * dt);
  return obj;
}

// Nebula clouds all around, behind the stars. The clouds are painted once, at the start, into a cube texture; each
// frame only looks it up twice. The sky itself stays still (comfort in VR): what moves is a slow drift of light
// and a slight churn within the clouds. Lives in the stage, so the darkest part stays behind the playfield.
const SKY_VERTEX = 'varying vec3 dir; void main() { dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
export function createNebula(renderer) {
  const sphere = new THREE.SphereGeometry(300, 32, 20);
  const paint = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: SKY_VERTEX,
    fragmentShader: `
      varying vec3 dir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) {
        vec3 i = floor(x), f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      float fbm(vec3 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 6; i++) { s += a * noise(p); p = p.yzx * 2.03 + 7.1; a *= 0.5; }
        return s;
      }
      void main() {
        vec3 d = normalize(dir);
        vec3 p = d * 2.2 + 20.0;
        vec3 q = vec3(fbm(p), fbm(p + 5.2), fbm(p + 9.7));       // bends the clouds into swirls
        float cloud = smoothstep(0.4, 0.78, fbm(p * 1.3 + q * 2.4));
        float wisps = pow(1.0 - abs(2.0 * fbm(p * 2.0 + q * 3.0) - 1.0), 5.0);
        vec3 c = mix(vec3(0.16, 0.05, 0.55), vec3(0.75, 0.06, 0.5), smoothstep(0.4, 0.62, q.x)); // violet to magenta
        c = mix(c, vec3(0.02, 0.42, 0.6), smoothstep(0.46, 0.64, q.y));                         // with teal regions
        c *= cloud * (0.45 + 0.9 * wisps);
        gl_FragColor = vec4(sqrt(c), smoothstep(0.3, 0.7, fbm(p * 1.1 + 40.0))); // sqrt: finer steps in the darks
      }`,
  });
  const target = new THREE.WebGLCubeRenderTarget(512);
  const studio = new THREE.Scene(), painted = new THREE.Mesh(sphere, paint);
  studio.add(painted);
  new THREE.CubeCamera(1, 400, target).update(renderer, studio);
  paint.dispose();

  const uniforms = { map: { value: target.texture }, time: { value: 0 } };
  const mesh = new THREE.Mesh(sphere, new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms,
    vertexShader: SKY_VERTEX,
    fragmentShader: `
      uniform samplerCube map;
      uniform float time;
      varying vec3 dir;
      void main() {
        vec3 d = normalize(dir);
        float a = time * 0.012, s = sin(a), c = cos(a);
        float drift = textureCube(map, vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z)).a;
        vec3 cloud = textureCube(map, d + 0.07 * (drift - 0.5) * vec3(d.z, 0.6, -d.x)).rgb;
        float front = smoothstep(0.55, 1.0, dot(d, normalize(vec3(0.0, -0.25, -1.0)))); // dimmer behind the action
        gl_FragColor = vec4(cloud * cloud * (0.1 + 0.5 * drift) * (1.0 - 0.55 * front) + vec3(0.0, 0.0, 0.002), 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0; // hides banding
      }`,
  }));
  mesh.renderOrder = -10; // first, with everything else drawn over it
  mesh.frustumCulled = false;
  mesh.userData.update = (dt) => { uniforms.time.value += dt; };
  return mesh;
}

// Stars streaming towards the player, as if flying into the field. A tunnel around the player's line of travel
// stays empty so nothing flies past your face (comfort in VR). Lives in the stage, so it follows recentering.
export function createStarStream(count = 1500) {
  const NEAR = 25, FAR = -180, SPREAD = 90, TUNNEL = 14;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  const place = (i, z) => {
    let x, y;
    do { x = (Math.random() * 2 - 1) * SPREAD; y = (Math.random() * 2 - 1) * SPREAD; } while (Math.hypot(x, y - 1.5) < TUNNEL);
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
  };
  for (let i = 0; i < count; i++) { place(i, FAR + Math.random() * (NEAR - FAR)); starColor(c).toArray(col, i * 3); }
  const obj = points(pos, col, new THREE.PointsMaterial({ size: 0.18, sizeAttenuation: true, vertexColors: true, fog: false, depthWrite: false }));
  const attr = obj.geometry.attributes.position;
  obj.frustumCulled = false;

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
