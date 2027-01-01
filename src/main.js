import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { FIELD, opts } from './config.js';
import { input } from './input.js';
import { createPerf } from './perf.js';
import { createPanel } from './panel.js';
import { createPlayfield, createBackdrop, createNebula, createStarStream } from './scenery.js';
import { createView } from './view.js';
import { createGame } from './game.js';
import { sfx, updateAudio, audioRunning, suspendAudio, canPlayInSilent, playsInSilent, togglePlayInSilent, setWorldScale, cycleVolume, stepVolume, volumes, toggleMute } from './audio.js';
import { createMusic } from './music.js';
import { loadTrackList, createTrackPlayer } from './tracks.js';
import { createMenu } from './menu.js';
import { createGallery, createShowcase, GUIDE } from './gallery.js';
import { createHands } from './hands.js';
import { createTouch } from './touch.js';
import { scores } from './scores.js';

// --- renderer, scene ------------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
const dpr = Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(dpr);
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
renderer.xr.setFramebufferScaleFactor(opts.fbScale);
renderer.domElement.id = 'game';
document.body.append(renderer.domElement);
// only show "Enter VR" where it can work (it's an error message otherwise, sitting on the help text)
navigator.xr?.isSessionSupported('immersive-vr').then((ok) => { if (ok) document.body.append(VRButton.createButton(renderer)); }).catch(() => {});

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000006);
scene.fog = new THREE.Fog(0x000006, 6, 16);
const backdrop = createBackdrop();
scene.add(new THREE.HemisphereLight(0xaabbff, 0x201030, 1.2), backdrop);

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 400);
const field = { ...FIELD, height: 0, distance: 0, tilt: 0 };
const playfield = createPlayfield(field);
const view = createView({ renderer, scene, camera, playfield, field });
const stars = createStarStream();
const nebula = createNebula(renderer);
nebula.visible = localStorage.getItem('neonSwarmNebula') !== 'off';
view.stage.add(stars, nebula);
view.update(null, 0);

// the playfield's size in VR (Settings): the haze and sounds grow with it; the sky is far enough away to stay as it is
let worldScale = 1;
function sizeWorld() {
  const k = field.scale;
  if (k === worldScale) return;
  worldScale = k;
  scene.fog.near = 6 * k;
  scene.fog.far = 16 * k;
  setWorldScale(k);
}

const headTmp = new THREE.Vector3();
function headLocal() { // the player's head in playfield coordinates (u, h, v)
  playfield.group.worldToLocal(headTmp.copy(view.head.position));
  return new THREE.Vector3(headTmp.x, headTmp.y, -headTmp.z);
}
// music: the tracks in music/ if there are any, otherwise the generated synthwave (music.js)
const tracks = await loadTrackList();
const music = tracks.length ? createTrackPlayer(tracks) : createMusic();
const game = createGame({ field, root: playfield.group, input, headLocal, onBigBoom: () => {} }); // the music ducks under big explosions in audio.js

// --- ?ships: every model, enlarged, floating in front of you ----------------------------------------
const gallery = opts.gallery ? createGallery() : null;
if (gallery) view.stage.add(gallery.group);

// --- desktop camera: stands where your head would be in VR; drag to look around ------------------
let yaw = 0, pitch = 0, dragging = false, basePitch = 0, zoom = 1;
const applyLook = () => camera.rotation.set(pitch, yaw, 0, 'YXZ');
function resetView() {
  camera.position.set(0, opts.eyeHeight, 0);
  const target = playfield.group.localToWorld(new THREE.Vector3(0, 0, -field.length * 0.45));
  yaw = 0;
  pitch = basePitch = Math.atan2(target.y - camera.position.y, -target.z);
  applyLook();
  fitCamera();
  setZoom(1);
}

// On a screen narrower than 16:9 (a phone or tablet, or a narrow window) the camera steps back along its
// default view direction until you see as much of the playfield as a 16:9 screen shows. Wider screens
// are unchanged. Only the position moves, so looking around doesn't shift it.
const BASE_FOV = 60, REF_ASPECT = 16 / 9;
const fitQ = new THREE.Quaternion(), fitInv = new THREE.Quaternion(), fitP = new THREE.Vector3(), eyeP = new THREE.Vector3();
function pullBack(aspect) {
  const t = Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2));
  let d = -Infinity;
  for (const u of [-1, 1]) for (const v of [0, 1]) for (const h of [0, 0.12]) {
    fitP.set(u * field.width / 2, h, -v * field.length);
    playfield.group.localToWorld(fitP).sub(eyeP).applyQuaternion(fitInv); // in view space
    const depth = -fitP.z;
    d = Math.max(d, Math.abs(fitP.x) / (t * aspect) - depth, Math.abs(fitP.y) / t - depth);
  }
  return d;
}
function fitCamera() {
  if (renderer.xr.isPresenting) return;
  eyeP.set(0, opts.eyeHeight, 0);
  fitQ.setFromEuler(new THREE.Euler(basePitch, 0, 0, 'YXZ'));
  fitInv.copy(fitQ).invert();
  playfield.group.updateWorldMatrix(true, false);
  const d = Math.max(0, pullBack(camera.aspect) - pullBack(REF_ASPECT));
  camera.position.copy(eyeP).addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(fitQ), -d);
}
// pinch zoom (touch): narrows or widens the view; Reset view puts it back
function setZoom(z) {
  zoom = THREE.MathUtils.clamp(z, 0.7, 3);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2)) / zoom));
  camera.updateProjectionMatrix();
}
resetView();

const canvas = renderer.domElement;
const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
let dragged = 0;
function mouseRay(e) {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.ray;
}
const fingers = new Map(); // touch points on the canvas (not on the controls): one taps, two pinch
let pinchFrom = 0, zoomFrom = 1, pinched = false;
const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  if (e.pointerType === 'touch') {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    if (fingers.size === 1) pinched = false;
    if (fingers.size === 2) { pinchFrom = spread(); zoomFrom = zoom; pinched = true; }
    return;
  }
  dragging = true; dragged = 0;
});
const fingerUp = (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  fingers.delete(e.pointerId);
  if (!pinched && e.type === 'pointerup' && Math.hypot(e.clientX - f.x0, e.clientY - f.y0) < 12 && !renderer.xr.isPresenting) pressAt(mouseRay(e)); // a tap
};
canvas.addEventListener('pointercancel', fingerUp);
canvas.addEventListener('pointerup', (e) => {
  if (e.pointerType === 'touch') { fingerUp(e); return; }
  dragging = false;
  if (dragged < 5 && !renderer.xr.isPresenting) pressAt(mouseRay(e)); // a click, not a drag
});
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (f) {
    f.x = e.clientX; f.y = e.clientY;
    if (fingers.size === 2 && pinchFrom > 0 && !renderer.xr.isPresenting) setZoom(zoomFrom * spread() / pinchFrom);
    return;
  }
  if (!dragging) { if (menu.open && !renderer.xr.isPresenting) pointAt(mouseRay(e)); return; }
  dragged += Math.abs(e.movementX) + Math.abs(e.movementY);
  yaw -= e.movementX * 0.003;
  pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.003, -1.4, 1.4);
  applyLook();
});
canvas.addEventListener('dblclick', resetView);

// F: fullscreen on desktop. Browsers only allow it straight from a key press, so it's handled here
// rather than with the other actions (which are processed later, in the frame loop).
// Esc normally leaves fullscreen; locking the keyboard gives it to the game, for the menu (holding it down still
// leaves). Firefox 151+ takes that as an option, Chrome and Edge have navigator.keyboard. Safari is documented to take
// the option too, but Esc still left fullscreen in 27.3, so Tab opens the menu as well, everywhere.
// iPhone Safari has no fullscreen for pages: there, Add to Home Screen opens the game without browser bars.
const canFullscreen = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
const standalone = !!(navigator.standalone || globalThis.matchMedia?.('(display-mode: standalone)').matches);
const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
function toggleFullscreen() {
  if (!canFullscreen || renderer.xr.isPresenting) return;
  const el = document.documentElement;
  if (isFullscreen()) (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document);
  else if (el.requestFullscreen) {
    navigator.keyboard?.lock?.(['Escape'])?.catch?.(() => {});
    el.requestFullscreen({ keyboardLock: 'browser' }).catch(() => el.requestFullscreen()).catch(() => {}); // (without the lock, if it's refused)
  } else el.webkitRequestFullscreen?.();
}
addEventListener('keydown', (e) => { if (e.code === 'KeyF' && !e.repeat && !game.entering) toggleFullscreen(); }); // (F is a letter while typing initials)

// recenter: in VR, the playfield moves to where you're facing; on desktop, the view goes back to default
const recenter = () => (renderer.xr.isPresenting ? view.recenter() : resetView());

addEventListener('resize', () => {
  if (bench || renderer.xr.isPresenting) return;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  fitCamera();
  renderer.setSize(innerWidth, innerHeight);
});

// --- menu: pauses the game; in front of you in both modes ------------------------------------------
let paused = false;
let starMotion = localStorage.getItem('neonSwarmStars') !== 'off';
let showPerf = false; // P (or View / Create on a controller) or the menu turns it on
const menu = createMenu({ onBack: () => { menu.back(); syncMenu(); sfx.blip(); } });
// phones and tablets get the HTML menu; desktop browsers only for the enemy guide, so its model always has room
const touchLayout = () => touch.enabled && !renderer.xr.isPresenting;
const syncMenu = () => menu.setDom(touchLayout() || (menu.showcase && !renderer.xr.isPresenting), !touchLayout());
scene.add(menu.mesh);
const showcase = createShowcase();
scene.add(showcase.group);
const fwd = new THREE.Vector3(), right = new THREE.Vector3();
const pct = (v) => `${Math.round(v * 100)}%`;
const onOff = (v) => (v ? 'on' : 'off');

const mainPage = {
  title: () => (game.state.mode === 'playing' ? 'PAUSED' : 'NEON SWARM'),
  items: () => [
    { label: game.state.mode === 'playing' ? 'Resume' : 'Back to title', onSelect: () => setPaused(false) },
    { label: 'Music volume', value: pct(volumes().music), onAdjust: (d) => stepVolume('music', d) },
    { label: 'Effects volume', value: pct(volumes().sfx), onAdjust: (d) => { stepVolume('sfx', d); sfx.blip(); } },
    { label: 'Jukebox', value: '>', onSelect: () => menu.push(jukeboxPage) },
    { label: 'Enemy guide', value: '>', onSelect: () => menu.push(guidePage) },
    { label: 'High scores', value: '>', onSelect: () => menu.push(scoresPage) },
    { label: 'Settings', value: '>', onSelect: () => menu.push(settingsPage) },
    !renderer.xr.isPresenting && (canFullscreen
      ? { label: 'Full screen', value: onOff(isFullscreen()), onSelect: toggleFullscreen }
      : !standalone && touch.enabled && { label: 'Full screen', value: 'Share > Add to Home Screen' }),
    renderer.xr.isPresenting && { label: 'Exit VR', onSelect: () => renderer.xr.getSession()?.end() },
  ].filter(Boolean),
  footer: () => (renderer.xr.isPresenting
    ? `${input.label('south')} or pinch: select   ${input.label('east')}: back   left/right: change\n${input.label('menu')}: resume   ${input.label('north')}: recenter`
    : menu.dom ? 'Tap a row to choose, ◀ ▶ to change.\nBACK (top corner) goes back; on this page it resumes.'
    : 'Enter or click: select   Backspace: back   arrows: move, change\nEsc or Tab: resume   F: full screen   drag to look around, double-click to reset'),
};

// Display settings live only here, so nothing knocks the playfield around mid-game
const settingsPage = {
  title: 'SETTINGS',
  items: () => {
    const L = view.layout;
    return [
      renderer.xr.isPresenting && { label: 'Playfield size', value: L.size, onAdjust: (d) => view.adjust(d > 0 ? 'bigger' : 'smaller') },
      { label: 'Playfield height', value: L.height, onAdjust: (d) => view.adjust(d > 0 ? 'heightUp' : 'heightDown') },
      { label: 'Playfield distance', value: L.distance, onAdjust: (d) => view.adjust(d > 0 ? 'farther' : 'nearer') },
      { label: 'Playfield tilt', value: L.tilt, onAdjust: (d) => view.adjust(d > 0 ? 'tiltUp' : 'tiltDown') },
      { label: renderer.xr.isPresenting ? 'Recenter view' : 'Reset view', onSelect: recenter },
      { label: 'Reset layout', onSelect: () => view.adjust('reset') },
      { label: 'Star motion', value: onOff(starMotion), onAdjust: toggleStars },
      { label: 'Nebula', value: onOff(nebula.visible), onAdjust: toggleNebula },
      { label: 'Perf panel', value: onOff(showPerf), onAdjust: () => { showPerf = !showPerf; } },
      touch.enabled && { label: 'Touch controls', value: touch.flipped ? 'stick right' : 'stick left', onAdjust: () => touch.flip() },
      canPlayInSilent && touch.enabled && !renderer.xr.isPresenting && { label: 'Play in silent mode', value: onOff(playsInSilent()), onAdjust: togglePlayInSilent },
    ].filter(Boolean);
  },
  footer: () => `Saved separately for ${renderer.xr.isPresenting ? 'VR' : 'desktop'}.${menu.dom ? '' : `\nleft/right: change   ${renderer.xr.isPresenting ? 'B' : 'Backspace'}: back`}`,
};

const catName = { level: 'LEVEL', boss: 'BOSS ', menu: 'MENU ', gameover: 'OVER ', victory: 'WIN  ' };
const jukeboxPage = {
  title: 'JUKEBOX',
  items: () => (music.tracks.length ? [
    { label: 'Stop (back to menu music)', onSelect: () => music.stopJukebox() },
    ...music.tracks.map((t) => ({
      label: `${catName[t.cat]} ${t.name}`,
      value: t.bad ? "can't play" : music.jukeboxTrack === t ? 'playing' : '',
      onSelect: () => music.playTrack(t),
    })),
  ] : [{ label: 'No music files found: playing generated music' }]),
  footer: () => 'Add tracks to music/level, boss, menu, gameover\nor victory, then reload the page.',
  onClose: () => music.stopJukebox(),
};

const scoresPage = {
  title: 'HIGH SCORES',
  items: () => (scores.table.length
    ? scores.table.map((e, i) => ({ label: `${String(i + 1).padStart(2)}. ${e.n}`, value: `${e.s}${e.w ? `  W${e.w}` : ''}` }))
    : [{ label: 'No scores yet' }]),
  footer: () => 'Top 10, kept in this browser.',
};

let guideSel = 0;
const guidePage = {
  title: 'ENEMY GUIDE',
  showcase: true, // the HTML menu leaves room for the model
  items: () => GUIDE.map((g) => ({ label: g.name, value: g.value })),
  onSelect: (i) => { guideSel = i; showcase.show(i); },
  onOpen: () => { placeShowcase(); showcase.group.visible = true; },
  onClose: () => { showcase.group.visible = false; },
  footer: () => `${GUIDE[guideSel].desc}\n${guideSel < 6 ? 'points: in formation / diving' : ''}`,
};

function toggleStars() {
  starMotion = !starMotion;
  localStorage.setItem('neonSwarmStars', starMotion ? 'on' : 'off');
}

function toggleNebula() {
  nebula.visible = !nebula.visible;
  localStorage.setItem('neonSwarmNebula', onOff(nebula.visible));
}

function setPaused(on) {
  if (paused === on) return;
  paused = on;
  if (on) {
    fwd.set(0, 0, -1).applyQuaternion(view.head.quaternion).setY(0).normalize();
    right.set(-fwd.z, 0, fwd.x);
    let dist = 0.9;
    if (!renderer.xr.isPresenting) { // the 0.8 x 0.7 m panel, with a little room, inside the view
      const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      dist = Math.max(dist, 0.46 / (t * camera.aspect), 0.42 / t);
    }
    menu.mesh.position.copy(view.head.position).addScaledVector(fwd, dist).setY(view.head.position.y - 0.12 * dist / 0.9);
    menu.mesh.lookAt(view.head.position);
    menu.show(mainPage);
  } else {
    menu.hide();
    fitCamera();
  }
  sfx.blip();
}

// the enemy guide's model: beside the 3D panel, or (HTML menu) in the space above the list, aimed at the
// middle of that space on screen and sized to fit it
const aim = new THREE.Vector3();
function placeShowcase() {
  if (!menu.dom) {
    showcase.group.position.copy(menu.mesh.position).addScaledVector(right, 0.68).addScaledVector(fwd, -0.1);
    showcase.fit(null);
  } else {
    const H = innerHeight, top = 56, bottom = H * 0.44; // under the MENU button, down to the list (44% in CSS)
    const d = 0.9, t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.updateMatrixWorld();
    aim.set(0, 1 - (top + bottom) / H, 0.5).unproject(camera).sub(camera.position).normalize();
    showcase.group.position.copy(camera.position).addScaledVector(aim, d);
    showcase.fit(Math.max(0.05, (bottom - top) / H) * 2 * d * t * 0.85);
  }
  showcase.group.lookAt(view.head.position);
}

// a click or pinch along a ray: presses whatever menu row or button it hits; true if it hit one
function hitMenu(ray) {
  raycaster.ray.copy(ray);
  return menu.open && !menu.dom ? raycaster.intersectObject(menu.mesh)[0] : null; // (the HTML menu takes its own clicks)
}
function pressAt(ray) {
  const hit = hitMenu(ray);
  if (hit) { menu.point(hit.uv, true); sfx.blip(); return true; }
  if (game.entryMesh) { // the initials entry on the GAME OVER sign
    raycaster.ray.copy(ray);
    const h = raycaster.intersectObject(game.entryMesh)[0];
    if (h) { game.entryPoint(h.uv); sfx.blip(); return true; }
  }
  raycaster.ray.copy(ray);
  if (menuButton.visible && raycaster.intersectObject(menuButton)[0]) { setPaused(true); return true; }
  return menu.open; // with the menu open, a pinch beside it does nothing (it would fire otherwise)
}
function pointAt(ray) {
  const hit = hitMenu(ray);
  if (hit) menu.point(hit.uv, false);
}

// in VR, a button by the near left corner of the playfield opens the menu with a look and a pinch
const menuButton = (() => {
  const b = createPanel(256, 96, 0.2, 0.075);
  const c = b.ctx;
  c.fillStyle = 'rgba(4, 8, 32, 0.8)';
  c.beginPath();
  c.roundRect(4, 4, 248, 88, 24);
  c.fill();
  c.strokeStyle = '#3cf0ff';
  c.lineWidth = 4;
  c.stroke();
  c.fillStyle = '#9fdfff';
  c.font = 'bold 46px ui-monospace, Menlo, monospace';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('MENU', 128, 50);
  b.refresh();
  b.mesh.visible = false;
  b.mesh.position.set(-field.width / 2 - 0.16, 0.06, -0.12);
  playfield.group.add(b.mesh);
  return b.mesh;
})();

const fieldTmp = new THREE.Vector3();
const hands = createHands({
  renderer,
  toField: (world) => { const l = playfield.group.worldToLocal(fieldTmp.copy(world)); return { u: l.x * field.scale, v: -l.z * field.scale }; }, // in real metres, whatever size the playfield is
  player: () => game.playerPos,
  limit: { u: field.width / 2 - 0.09, ...game.playerVRange },
  onPress: pressAt,
  onPoint: pointAt,
});

const touch = createTouch({ input, onFullscreen: canFullscreen ? toggleFullscreen : null, onEntry: (slot, dir) => game.entryTap(slot, dir) });

document.addEventListener('visibilitychange', () => {
  if (document.hidden) setPaused(true);
  if (touch.enabled && !renderer.xr.isPresenting) suspendAudio(document.hidden); // phones and tablets go silent in the background
});
renderer.xr.addEventListener('sessionstart', () => {
  const session = renderer.xr.getSession();
  session.addEventListener('visibilitychange', () => { if (session.visibilityState !== 'visible') setPaused(true); });
  suspendAudio(false); // in case the page counted as hidden on the way into VR
  setPaused(false);
  if (!opts.gallery) menuButton.visible = true;
});
renderer.xr.addEventListener('sessionend', () => { setPaused(false); menuButton.visible = false; resetView(); dispatchEvent(new Event('resize')); });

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
let lastPerfDraw = 0;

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
const MENU_ACTIONS = ['up', 'down', 'left', 'right', 'start', 'back'];

function handleActions() {
  const a = input.actions;
  if (a.has('pause')) setPaused(!paused);
  else if (menu.open) {
    if (a.has('back') && !menu.back()) setPaused(false);
    else if (MENU_ACTIONS.some((x) => a.has(x))) { menu.handle(a); sfx.blip(); }
    for (const x of MENU_ACTIONS) a.delete(x); // so 'start' on Resume doesn't also start a game
  }
  if (game.entering) for (const x of ['perf', 'bench', 'recenter', 'stars', 'muteMusic', 'sfxVol', 'stress', 'missile']) a.delete(x); // letters while typing initials
  if (a.has('perf')) showPerf = !showPerf;
  if (a.has('bench') && !renderer.xr.isPresenting) setBench(!bench);
  if (a.has('recenter') && !(game.prompting && a.has('yes'))) recenter(); // pad Y answers the play-again prompt instead
  if (a.has('stars')) toggleStars();
  if (a.has('muteMusic')) { toggleMute('music'); sfx.blip(); }
  if (a.has('sfxVol')) { cycleVolume('sfx'); sfx.blip(); }
}

// --- main loop -----------------------------------------------------------------------------------
let last = performance.now(), padHelpStyle = '';
let starSpeed = 0, lastMenuDraw = 0;
renderer.setAnimationLoop((time, frame) => {
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  perf.begin(now);

  hands.update(frame, input);
  input.update();
  hands.flush(input);
  touch.flush(input);
  if (input.padStyle !== padHelpStyle) { // the help line names the buttons of the controller you're holding
    padHelpStyle = input.padStyle;
    const L = (p) => input.label(p), el = document.getElementById('padhelp');
    if (el) el.textContent = `${{ none: 'Controller', xbox: 'Controller', playstation: 'PlayStation', nintendo: 'Switch' }[padHelpStyle]}: stick/d-pad move · ${L('south')} fire · ${L('west')} missile · ${L('menu')}: menu`;
  }
  const flat = touchLayout(); // phones and tablets: HTML menu, scoreboard on the screen
  if (flat !== game.flatHud) {
    game.flatHud = flat;
    for (const [id, hud] of [['hud', game.boardCanvas], ['hud-powers', game.powersCanvas]]) {
      hud.id = id;
      if (flat) document.body.append(hud); else hud.remove();
    }
  }
  if (flat) for (const hud of [game.boardCanvas, game.powersCanvas]) hud.style.display = menu.open ? 'none' : ''; // out of the way of the menu and the guide's model
  touch.update({ xr: renderer.xr.isPresenting, menu: menu.open, playing: game.playing, missiles: game.missiles, prompting: game.prompting && !game.entering, entering: game.entering, entry: game.entry, offering: game.offering, victory: game.victory, audioOn: audioRunning() });
  handleActions();
  syncMenu();
  view.update(frame, game.joltOffset);
  sizeWorld();
  if (!paused) game.update(dt);
  music.update({ ...game.music, paused });
  starSpeed += ((paused || !starMotion ? 0 : game.starSpeed) - starSpeed) * Math.min(1, dt * 1.5); // ease, no jumps
  stars.userData.update(dt, starSpeed);
  if (starMotion) { nebula.userData.update(dt); backdrop.userData.update(dt); }
  perfPanel.mesh.position.y = view.eyeY - 0.1;
  if (gallery) {
    gallery.group.position.set(0, view.eyeY + 0.05, -1.1);
    gallery.update(time);
  }
  if (!flat) game.boardMesh.visible = !(menu.dom && showcase.group.visible); // it would show behind the guide's model
  if (showcase.group.visible) { if (menu.dom) placeShowcase(); showcase.update(time); } // follows a turn of the phone
  if (menu.open && now - lastMenuDraw > 400) { menu.redraw(); lastMenuDraw = now; } // values that change by themselves
  if (menuButton.visible) menuButton.lookAt(view.head.position);
  updateAudio(view.head);

  if (bench && !renderer.xr.isPresenting) renderBench();
  else renderer.render(scene, camera);

  perf.end(performance.now());
  drawPerf(now);
});
