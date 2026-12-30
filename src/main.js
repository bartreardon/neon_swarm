import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { FIELD, opts } from './config.js';
import { input } from './input.js';
import { createPerf } from './perf.js';
import { createPanel } from './panel.js';
import { createPlayfield, createBackdrop, createStarStream } from './scenery.js';
import { createView } from './view.js';
import { createGame } from './game.js';
import { sfx, updateAudio, cycleVolume, volumes } from './audio.js';
import { createMusic } from './music.js';
import { buildBossModel } from './boss.js';
import { SHIPS, shipMaterial, buildPlayer, POWER_ICONS } from './ships.js';
import { TYPES } from './waves.js';

// --- renderer, scene ------------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
const dpr = Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(dpr);
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
renderer.xr.setFramebufferScaleFactor(opts.fbScale);
document.body.append(renderer.domElement);
// only show "Enter VR" where it can work (it's an error message otherwise, sitting on the help text)
navigator.xr?.isSessionSupported('immersive-vr').then((ok) => { if (ok) document.body.append(VRButton.createButton(renderer)); }).catch(() => {});

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000006);
scene.fog = new THREE.Fog(0x000006, 6, 16);
scene.add(new THREE.HemisphereLight(0xaabbff, 0x201030, 1.2), createBackdrop());

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 400);
const field = { ...FIELD, height: 0, distance: 0, tilt: 0 };
const playfield = createPlayfield(field);
const view = createView({ renderer, scene, camera, playfield, field });
const stars = createStarStream();
view.stage.add(stars);
view.update(null, 0);

const headTmp = new THREE.Vector3();
function headLocal() { // the player's head in playfield coordinates (u, h, v)
  playfield.group.worldToLocal(headTmp.copy(view.head.position));
  return new THREE.Vector3(headTmp.x, headTmp.y, -headTmp.z);
}
const music = createMusic();
const game = createGame({ field, root: playfield.group, input, headLocal, onBigBoom: () => music.duck() });

// --- ?ships: every model, enlarged, floating in front of you: enemies on top, player and power-ups below ---
const gallery = new THREE.Group();
if (opts.gallery) {
  const mat = shipMaterial();
  const rows = [
    Object.keys(SHIPS).map((key) => [TYPES[key].name, SHIPS[key].build()]),
    [['player', buildPlayer()], ...Object.entries(POWER_ICONS).map(([kind, build]) => [kind, build()])],
  ];
  rows.forEach((row, r) => row.forEach(([name, geo], i) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.setScalar(2.2);
    mesh.position.set((i - (row.length - 1) / 2) * 0.34, -r * 0.42, 0);
    mesh.userData.spin = i * 0.7 + r;
    gallery.add(mesh);
    const label = createPanel(256, 64, 0.24, 0.06);
    label.ctx.font = 'bold 34px ui-monospace, Menlo, monospace';
    label.ctx.fillStyle = '#7ff';
    label.ctx.textAlign = 'center';
    label.ctx.fillText(name.toUpperCase(), 128, 44);
    label.refresh();
    label.mesh.position.set(mesh.position.x, mesh.position.y - 0.2, 0);
    gallery.add(label.mesh);
  }));
  const bossModel = buildBossModel().group;
  bossModel.scale.setScalar(1.6);
  bossModel.position.set(0, -0.95, 0);
  bossModel.userData.spin = 0;
  gallery.add(bossModel);
  view.stage.add(gallery);
}

// --- desktop camera: stands where your head would be in VR; drag to look around ------------------
let yaw = 0, pitch = 0, dragging = false;
const applyLook = () => camera.rotation.set(pitch, yaw, 0, 'YXZ');
function resetView() {
  camera.position.set(0, opts.eyeHeight, 0);
  const target = playfield.group.localToWorld(new THREE.Vector3(0, 0, -field.length * 0.45));
  yaw = 0;
  pitch = Math.atan2(target.y - camera.position.y, -target.z);
  applyLook();
}
resetView();

const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  yaw -= e.movementX * 0.003;
  pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.003, -1.4, 1.4);
  applyLook();
});
canvas.addEventListener('dblclick', resetView);

addEventListener('resize', () => {
  if (bench || renderer.xr.isPresenting) return;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// --- pause menu: in front of you, works in both modes; pauses itself when you leave ---------------
let paused = false;
let starMotion = localStorage.getItem('neonSwarmStars') !== 'off';
const pausePanel = createPanel(1024, 820, 0.8, 0.64);
pausePanel.mesh.visible = false;
pausePanel.mesh.renderOrder = 10;
pausePanel.mesh.material.depthTest = false; // always readable, even if something flies through it
scene.add(pausePanel.mesh);
const fwd = new THREE.Vector3();

function setPaused(on) {
  if (paused === on) return;
  paused = on;
  pausePanel.mesh.visible = on;
  if (on) {
    fwd.set(0, 0, -1).applyQuaternion(view.head.quaternion).setY(0).normalize();
    pausePanel.mesh.position.copy(view.head.position).addScaledVector(fwd, 0.9).setY(view.head.position.y - 0.12);
    pausePanel.mesh.lookAt(view.head.position);
    drawPause();
  }
  sfx.blip();
}

function drawPause() {
  const vr = renderer.xr.isPresenting;
  const rows = [
    ['A / Enter', 'resume'],
    vr && ['B', 'exit VR'],
    ['Y / C', 'recenter view'],
    ['X / M', `star motion: ${starMotion ? 'on' : 'off'}`],
    ['LT / N', `music volume: ${Math.round(volumes().music * 100)}%`],
    ['RT / V', `effects volume: ${Math.round(volumes().sfx * 100)}%`],
    ['D-pad ↑↓  /  - =', 'playfield height'],
    ['D-pad ←→  /  , .', 'playfield distance'],
    ['LB RB  /  [ ]', 'playfield tilt'],
    ['View / P', 'perf panel'],
    ['R', 'reset layout'],
  ].filter(Boolean);
  const { ctx, canvas: c } = pausePanel;
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = 'rgba(4, 8, 32, 0.88)';
  ctx.beginPath();
  ctx.roundRect(6, 6, c.width - 12, c.height - 12, 32);
  ctx.fill();
  ctx.strokeStyle = '#3cf0ff';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff6af0';
  ctx.font = 'bold 64px ui-monospace, Menlo, monospace';
  ctx.fillText('PAUSED', c.width / 2, 36);
  ctx.textAlign = 'left';
  ctx.font = '34px ui-monospace, Menlo, monospace';
  rows.forEach(([k, v], i) => {
    ctx.fillStyle = '#7ff'; ctx.fillText(k, 70, 140 + i * 52);
    ctx.fillStyle = '#dde'; ctx.fillText(v, 520, 140 + i * 52);
  });
  ctx.fillStyle = '#9f9';
  ctx.font = '28px ui-monospace, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(view.describe(), c.width / 2, c.height - 60);
  pausePanel.refresh();
}

document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });
renderer.xr.addEventListener('sessionstart', () => {
  const session = renderer.xr.getSession();
  session.addEventListener('visibilitychange', () => { if (session.visibilityState !== 'visible') setPaused(true); });
  setPaused(false);
});
renderer.xr.addEventListener('sessionend', () => { setPaused(false); resetView(); dispatchEvent(new Event('resize')); });

// --- stereo bench: two eye views at headset-like resolution, to approximate XR load on the Mac ---
let bench = false;
const benchCam = new THREE.PerspectiveCamera();
function setBench(on) {
  bench = on;
  if (on) {
    renderer.setPixelRatio(1);
    renderer.setSize(opts.eye * 2, opts.eye, false);
  } else {
    renderer.setPixelRatio(dpr);
    renderer.setSize(innerWidth, innerHeight);
  }
}
function renderBench() {
  const s = opts.eye;
  renderer.setScissorTest(true);
  for (const side of [-1, 1]) {
    benchCam.copy(camera);
    benchCam.fov = 90;
    benchCam.aspect = 1;
    benchCam.updateProjectionMatrix();
    benchCam.translateX(side * 0.032);
    benchCam.updateMatrixWorld();
    const x = side < 0 ? 0 : s;
    renderer.setViewport(x, 0, s, s);
    renderer.setScissor(x, 0, s, s);
    renderer.render(scene, benchCam);
  }
  renderer.setScissorTest(false);
}

// --- perf readout: DOM on desktop, a floating panel to your left in VR ---------------------------
const perf = createPerf(renderer);
const perfEl = document.getElementById('perf');
const perfPanel = createPanel(640, 400, 0.6, 0.375);
perfPanel.mesh.position.set(-1.3, 1.4, -1.4);
perfPanel.mesh.lookAt(0, 1.4, 0);
view.stage.add(perfPanel.mesh);
let showPerf = true, lastPerfDraw = 0;

function perfLines() {
  const st = perf.stats();
  const xr = renderer.xr.isPresenting;
  const layer = xr ? renderer.xr.getSession()?.renderState.baseLayer : null;
  const mode = xr ? `XR  ${layer ? `${layer.framebufferWidth}x${layer.framebufferHeight}` : '?'} fb  scale ${opts.fbScale}`
    : bench ? `STEREO BENCH  2 x ${opts.eye}x${opts.eye}`
      : `desktop  ${canvas.width}x${canvas.height}`;
  const gpu = st.gpu == null ? (perf.hasGpuTimer ? '...' : 'n/a') : st.gpu.toFixed(2);
  const busiest = Math.max(st.cpu, st.gpu ?? 0);
  const info = renderer.info.render;
  return [
    `fps        ${st.fps.toFixed(1).padStart(6)}   (capped at display rate)`,
    `frame ms   ${st.avg.toFixed(2).padStart(6)} avg  ${st.worst.toFixed(2)} 1%-worst`,
    `work ms    ${st.cpu.toFixed(2).padStart(6)} cpu  ${gpu} gpu`,
    `budget     ${busiest <= opts.budgetMs ? 'OK ' : 'OVER'} (${opts.budgetMs} ms)${st.gpu != null ? `  est. max ${Math.round(1000 / busiest)} fps` : ''}`,
    `draws ${info.calls}  tris ${(info.triangles / 1000).toFixed(1)}k`,
    game.counts,
    `mode  ${mode}`,
    `stress ${game.stress}/4   pad ${input.padId.slice(0, 28)}`,
  ];
}

function drawPerf(now) {
  if (now - lastPerfDraw < 250) return;
  lastPerfDraw = now;
  const xr = renderer.xr.isPresenting;
  perfEl.style.display = showPerf && !xr ? '' : 'none';
  perfPanel.mesh.visible = showPerf && xr;
  if (!showPerf) return;
  const lines = perfLines();
  if (!xr) { perfEl.textContent = lines.join('\n'); return; }
  const { ctx, canvas: c } = perfPanel;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#8ff';
  ctx.font = '22px ui-monospace, Menlo, monospace';
  ctx.textBaseline = 'top';
  lines.forEach((l, i) => ctx.fillText(l, 16, 16 + i * 44));
  perfPanel.refresh();
}

// --- controls outside the game itself -------------------------------------------------------------
const LAYOUT_ACTIONS = ['tiltUp', 'tiltDown', 'heightUp', 'heightDown', 'farther', 'nearer', 'reset'];
const PAD_LAYOUT = { dpadUp: 'heightUp', dpadDown: 'heightDown', dpadRight: 'farther', dpadLeft: 'nearer' };

function handleActions() {
  const a = input.actions;
  if (a.has('pause')) setPaused(!paused);
  else if (paused && a.has('start')) setPaused(false);
  if (a.has('perf')) showPerf = !showPerf;
  if (a.has('bench') && !renderer.xr.isPresenting) setBench(!bench);
  if (a.has('recenter')) view.recenter();
  if (a.has('stars')) { starMotion = !starMotion; localStorage.setItem('neonSwarmStars', starMotion ? 'on' : 'off'); }
  if (paused && a.has('exitVR')) renderer.xr.getSession()?.end();

  // volumes: N / V on the keyboard any time; LT any time; RT only while paused (it fires in play)
  if (a.has('musicVol')) cycleVolume('music');
  if (a.has('sfxVol') || (paused && a.has('triggerR'))) { cycleVolume('sfx'); sfx.blip(); }
  let changed = a.has('stars') || a.has('recenter') || a.has('musicVol') || a.has('sfxVol') || a.has('triggerR');
  for (const act of LAYOUT_ACTIONS) if (a.has(act)) { view.adjust(act); changed = true; }
  // the d-pad also moves the ship, so it only adjusts the layout while paused
  if (paused) for (const [btn, act] of Object.entries(PAD_LAYOUT)) if (a.has(btn)) { view.adjust(act); changed = true; }
  if (paused && changed) drawPause();
}

// --- main loop -----------------------------------------------------------------------------------
let last = performance.now();
let starSpeed = 0;
renderer.setAnimationLoop((time, frame) => {
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  perf.begin(now);

  input.update();
  handleActions();
  view.update(frame, game.joltOffset);
  if (!paused) game.update(dt);
  music.update({ ...game.music, paused });
  starSpeed += ((paused || !starMotion ? 0 : game.starSpeed) - starSpeed) * Math.min(1, dt * 1.5); // ease, no jumps
  stars.userData.update(dt, starSpeed);
  perfPanel.mesh.position.y = view.eyeY - 0.1;
  if (opts.gallery) {
    gallery.position.set(0, view.eyeY + 0.05, -1.1);
    for (const m of gallery.children) if (m.userData.spin !== undefined) m.rotation.set(0.35, time / 1500 + m.userData.spin, 0);
  }
  updateAudio(view.head);

  if (bench && !renderer.xr.isPresenting) renderBench();
  else renderer.render(scene, camera);

  perf.end(performance.now());
  drawPerf(now);
});
