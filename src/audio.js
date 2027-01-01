// Sound effects. Each one is synthesized unless there's a file for it in sfx/ (sfx/explode.wav, or several
// takes: sfx/explode-1.wav, sfx/explode-2.wav, played at random), which replaces it. Sounds given a world
// position are spatialised with HRTF, and "follow" sounds track a moving object. Browsers only allow audio
// after a user gesture, so the context is created on the first click or key press (entering VR counts).
//
// Mix: effects and music meet in a limiter, so loud moments squash instead of clipping, and the music
// ducks under explosions, deaths and big moments so the effects punch through fast-paced tracks.
import * as THREE from 'three';

let ctx = null, master = null, sfxBus = null, musicBus = null, musicDuck = null, noiseBuf = null;
const MUSIC_LEVEL = 0.6; // music sits under the effects at equal volume settings
const assets = {}; // effect name -> decoded takes
let assetUrls = null; // effect name -> urls, from the server's list
// volume steps cycled from the pause menu, saved between visits
export const VOLUME_STEPS = [1, 0.66, 0.33, 0];
const vol = { music: +(localStorage.getItem('neonSwarmMusic') ?? 1), sfx: +(localStorage.getItem('neonSwarmSfx') ?? 1) };
const followers = new Set();

export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 4;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    limiter.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = 0.85;
    master.connect(limiter);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = vol.sfx;
    sfxBus.connect(master);
    musicDuck = ctx.createGain();
    musicDuck.gain.value = MUSIC_LEVEL;
    musicDuck.connect(master);
    musicBus = ctx.createGain();
    musicBus.gain.value = vol.music;
    musicBus.connect(musicDuck);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    decodeAssets();
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {}); // 'suspended', or iOS's 'interrupted' (a call, or switching apps)
}
if (globalThis.addEventListener) {
  // iOS only unlocks audio on a release, not a press, and it seems not after a hold or a drag (the stick and
  // fire zones), so touch.js also opens with a button to tap
  for (const ev of ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click']) addEventListener(ev, unlockAudio, { capture: true });
}

// With the playfield enlarged k times in VR, distances are shrunk back for sound, or it would all be too faint
let posScale = 1;
export const setWorldScale = (k) => { posScale = 1 / k; };

function setPos(node, v) {
  const x = v.x * posScale, y = v.y * posScale, z = v.z * posScale;
  if (node.positionX) { node.positionX.value = x; node.positionY.value = y; node.positionZ.value = z; }
  else node.setPosition(x, y, z);
}

function output(pos) {
  if (!pos) return sfxBus;
  const p = ctx.createPanner();
  p.panningModel = 'HRTF';
  p.distanceModel = 'inverse';
  p.refDistance = 2.5; // the whole playfield is within a few metres: keep far-end sounds loud
  p.rolloffFactor = 0.5;
  setPos(p, pos);
  p.connect(sfxBus);
  return p;
}

function envelope(t0, peak, attack, decay, dest) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  g.connect(dest);
  return g;
}

function tone(type, f0, f1, dur, vol, dest, delay = 0) {
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  o.connect(envelope(t0, vol, 0.005, dur, dest));
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

function noise(dur, vol, type, f0, f1, dest, attack = 0.005, delay = 0) {
  const t0 = ctx.currentTime + delay;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(f0, t0);
  f.frequency.exponentialRampToValueAtTime(f1, t0 + attack + dur);
  s.connect(f).connect(envelope(t0, vol, attack, dur, dest));
  s.start(t0);
  s.stop(t0 + attack + dur + 0.05);
}

// get() returns the current world position (or null once the object is gone)
function follow(get, dur) {
  const pos = get();
  if (!pos) return sfxBus;
  const out = output(pos);
  followers.add({ out, get, end: ctx.currentTime + dur });
  return out;
}

const arpeggio = (notes, step, type, vol, dest = sfxBus) => notes.forEach((f, i) => tone(type, f, f * 1.01, step * 1.6, vol, dest, i * step));

const live = (fn) => (...args) => { if (ctx && ctx.state === 'running') fn(...args); };

// soft-clipping, for weight: louder without spiking
let crunchCurve = null;
function crunch(dest, drive = 3) {
  if (!crunchCurve) {
    crunchCurve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; crunchCurve[i] = Math.tanh(x * drive); }
  }
  const w = ctx.createWaveShaper();
  w.curve = crunchCurve;
  w.connect(dest);
  return w;
}
const crack = (vol, dest) => noise(0.025, vol, 'highpass', 3000, 1500, dest, 0.001); // a sharp transient at the front

// lower the music for a moment (multiplies: several at once go deeper, down to a floor)
export function duckMusic(depth, secs) {
  if (!musicDuck) return;
  const g = musicDuck.gain, now = ctx.currentTime;
  const to = Math.max(0.15, Math.min(g.value / MUSIC_LEVEL, depth)) * MUSIC_LEVEL;
  g.cancelScheduledValues(now);
  g.setValueAtTime(to, now);
  g.linearRampToValueAtTime(MUSIC_LEVEL, now + secs);
}

// --- files in sfx/ replace the synthesized sounds ---
// the server's list, fetched when the page loads; decoded once audio is unlocked
if (globalThis.fetch && globalThis.location) {
  fetch('music/tracks.json', { cache: 'no-store' }).then((r) => r.json()).then((list) => {
    assetUrls = {};
    for (const url of list.sfx ?? []) {
      const name = decodeURIComponent(url.split('/').pop()).replace(/\.[^.]+$/, '').replace(/[-_ ]\d+$/, '');
      (assetUrls[name] ??= []).push(url);
    }
    decodeAssets();
  }).catch(() => {});
}
function decodeAssets() {
  if (!ctx || !assetUrls) return;
  for (const [name, urls] of Object.entries(assetUrls)) {
    for (const url of urls) {
      fetch(url).then((r) => r.arrayBuffer()).then((d) => ctx.decodeAudioData(d))
        .then((buf) => (assets[name] ??= []).push(buf))
        .catch((err) => console.warn(`sfx: can't play ${url}:`, err));
    }
  }
  assetUrls = null;
}
// play a take of the named file into dest; false if there's no file for it
function playFile(name, dest, loop = false) {
  const takes = assets[name];
  if (!takes?.length) return null;
  const src = ctx.createBufferSource();
  src.buffer = takes[Math.floor(Math.random() * takes.length)];
  src.playbackRate.value = loop ? 1 : 1 + (Math.random() - 0.5) * 0.06; // a little variation between plays
  src.loop = loop;
  src.connect(dest);
  src.start();
  return src;
}
const fileLength = (name) => assets[name]?.[0]?.duration ?? 0;

// An effect: plays its file if there is one, otherwise the synth. `place` turns the call's first argument
// into where the sound goes: a position (or none), or a getter to follow. `duck` dips the music.
function effect(name, synth, { place = 'at', length = 1, duck = null } = {}) {
  return live((where, ...rest) => {
    const out = place === 'follow' ? follow(where, (fileLength(name) || rest[0] || length) + 0.2) : output(where);
    if (!playFile(name, out)) synth(out, ...rest);
    if (duck) duckMusic(...duck);
  });
}

// the laser is a hum while the beam is on: with a file, it loops (trimmed when the calls stop)
let laserLoop = null;
function laserHum(pos) {
  if (assets.laser?.length) {
    if (!laserLoop) {
      const g = ctx.createGain();
      const out = output(pos);
      g.connect(out);
      const src = playFile('laser', g, true);
      laserLoop = { src, g, out };
    } else if (pos) setPos(laserLoop.out, pos);
    laserLoop.until = ctx.currentTime + 0.18;
    return;
  }
  const out = output(pos);
  tone('sawtooth', 190, 170, 0.12, 0.07, out);
  tone('square', 1900, 1700, 0.1, 0.025, out);
}

// An explosion, all noise (a pitched sweep is what makes a synth drum): a broadband crack, a burst whose
// filter closes as it dies away, a low rumble that outlasts it, and a scatter of crackling debris. Each
// one varies a little, so a string of them doesn't sound like the same sample.
const rnd = (a, b) => a + Math.random() * (b - a);
const boom = (out, big) => {
  const k = rnd(0.85, 1.15);
  crack(big ? 1 : 0.85, out);
  const body = crunch(out, big ? 3 : 2.2);
  noise((big ? 0.9 : 0.42) * k, big ? 1 : 0.75, 'lowpass', (big ? 5000 : 7000) * k, big ? 90 : 160, body, 0.003); // the blast
  noise((big ? 1.8 : 0.7) * k, big ? 0.9 : 0.5, 'lowpass', big ? 320 : 450, 50, body, big ? 0.03 : 0.015); // rumble
  for (let i = 0, n = big ? 16 : 7; i < n; i++) { // debris crackle
    noise(rnd(0.01, 0.03), rnd(0.08, 0.3) * (big ? 1 : 0.8), 'bandpass', rnd(1500, 6000), rnd(700, 2500), out, 0.001, rnd(0.03, big ? 1.1 : 0.4));
  }
};

export const sfx = {
  shoot: effect('shoot', (out) => {
    tone('square', 1500, 560, 0.06, 0.13, out);
    tone('triangle', 320, 110, 0.05, 0.2, out);
    crack(0.25, out);
  }),
  laser: live(laserHum),
  explode: live((pos, big = false) => {
    const out = output(pos);
    if (!playFile(big ? 'explodeBig' : 'explode', out)) boom(out, big);
    duckMusic(big ? 0.45 : 0.8, big ? 0.7 : 0.25);
  }),
  // a hit that doesn't destroy: a short, gritty metal impact with an inharmonic ring (no pitch sweep)
  clank: effect('clank', (out) => {
    crack(0.5, out);
    noise(0.07, 0.4, 'bandpass', 2600, 1400, out, 0.001);
    tone('sine', 1230, 1210, 0.09, 0.09, out);
    tone('sine', 1715, 1700, 0.07, 0.06, out);
  }),
  // a missile leaving: an igniting hiss that rises as it goes
  missile: effect('missile', (out) => {
    crack(0.4, out);
    noise(0.55, 0.55, 'bandpass', 600, 3500, out, 0.03);
    noise(0.4, 0.4, 'lowpass', 800, 200, out, 0.01);
  }),
  // the crawler putting a foot down: a dull, heavy thud
  stomp: effect('stomp', (out) => {
    noise(0.12, 0.3, 'lowpass', 500, 90, out, 0.002);
    tone('sine', 95, 45, 0.12, 0.3, out);
  }),
  deflect: effect('deflect', (out) => {
    tone('triangle', 2200, 1500, 0.07, 0.25, out);
    noise(0.05, 0.15, 'highpass', 5000, 7000, out);
  }),
  death: effect('death', (out) => {
    crack(1, out);
    const body = crunch(out, 4);
    noise(1.4, 1, 'lowpass', 3000, 60, body);
    tone('sawtooth', 220, 30, 1.2, 0.4, body);
    tone('sine', 90, 25, 1.1, 0.9, body);
  }, { duck: [0.3, 1.6] }),
  bossDeath: effect('bossDeath', (out) => {
    crack(1, out);
    const body = crunch(out, 5);
    noise(2.2, 1, 'lowpass', 3500, 50, body);
    tone('sine', 70, 20, 2, 1, body);
    tone('sawtooth', 160, 25, 1.8, 0.35, body);
    noise(1.2, 0.5, 'bandpass', 900, 150, out, 0.01, 0.25);
  }, { duck: [0.2, 2.5] }),
  shieldHit: effect('shieldHit', (out) => {
    crack(0.5, out);
    tone('sine', 880, 1760, 0.25, 0.5, out);
    noise(0.3, 0.45, 'highpass', 3000, 6000, out);
  }, { duck: [0.6, 0.4] }),
  dive: effect('dive', (out) => { tone('sine', 1500, 260, 0.9, 0.22, out); tone('square', 750, 130, 0.9, 0.03, out); }, { place: 'follow', length: 1 }),
  whoosh: effect('whoosh', (out, dur = 2) => noise(dur, 0.8, 'bandpass', 500, 2400, out, dur * 0.4), { place: 'follow' }),
  pickup: effect('pickup', (out) => { arpeggio([660, 880, 1100, 1320], 0.06, 'square', 0.15, out); arpeggio([330, 440, 550, 660], 0.06, 'sine', 0.25, out); }, { duck: [0.7, 0.4] }),
  wave: effect('wave', (out) => arpeggio([330, 440, 554, 660, 880], 0.09, 'triangle', 0.35, out), { duck: [0.6, 0.8] }),
  bonus: effect('bonus', (out) => arpeggio([523, 659, 784, 1046, 784, 1046, 1318], 0.1, 'square', 0.16, out), { duck: [0.5, 1] }),
  extraLife: effect('extraLife', (out) => arpeggio([523, 659, 784, 1046, 1318, 1568, 2093], 0.07, 'square', 0.17, out), { duck: [0.5, 1] }),
  blip: effect('blip', (out) => tone('square', 660, 660, 0.06, 0.1, out)),
};

const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
const fwd = new THREE.Vector3(), up = new THREE.Vector3();

// Call once per frame with the camera that represents the player's head.
export function updateAudio(head) {
  if (!ctx) return;
  head.matrixWorld.decompose(p, q, s);
  fwd.set(0, 0, -1).applyQuaternion(q);
  up.set(0, 1, 0).applyQuaternion(q);
  const L = ctx.listener;
  setPos(L, p);
  if (L.positionX) {
    L.forwardX.value = fwd.x; L.forwardY.value = fwd.y; L.forwardZ.value = fwd.z;
    L.upX.value = up.x; L.upY.value = up.y; L.upZ.value = up.z;
  } else {
    L.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
  }
  if (laserLoop && ctx.currentTime > laserLoop.until) { // the beam stopped: fade the hum out
    const { src, g } = laserLoop;
    g.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
    src.stop(ctx.currentTime + 0.15);
    laserLoop = null;
  }
  for (const f of followers) {
    const pos = ctx.currentTime < f.end ? f.get() : null;
    if (pos) setPos(f.out, pos);
    else followers.delete(f);
  }
}

// stop all sound while the game is in the background, and carry on from the same place afterwards
export function suspendAudio(on) {
  if (!ctx) return;
  (on ? ctx.suspend() : ctx.resume()).catch(() => {}); // if iOS refuses the resume, the next touch does it
}

// iOS silent mode mutes Web Audio unless the page says it's media playback, which also stops other apps'
// audio, so it's a setting, off to begin with. Safari only (the Audio Session API).
const SILENT_KEY = 'neonSwarmSilentMode';
export const canPlayInSilent = !!globalThis.navigator?.audioSession;
let inSilent = canPlayInSilent && localStorage.getItem(SILENT_KEY) === 'on';
const applySession = () => { if (canPlayInSilent) navigator.audioSession.type = inSilent ? 'playback' : 'auto'; };
applySession();
export const playsInSilent = () => inSilent;
export function togglePlayInSilent() {
  inSilent = !inSilent;
  localStorage.setItem(SILENT_KEY, inSilent ? 'on' : 'off');
  applySession();
}

export const audioRunning = () => ctx?.state === 'running';

// for the music engine: null until the first user gesture has unlocked audio
export const audioOut = () => (ctx ? { ctx, bus: musicBus, noise: noiseBuf } : null);

export const volumes = () => ({ ...vol });
// nudge 'music' or 'sfx' volume up (dir 1) or down (dir -1) in 10% steps
export function stepVolume(which, dir) {
  setVolume(which, Math.round(Math.max(0, Math.min(1, vol[which] + dir * 0.1)) * 10) / 10);
}
function setVolume(which, v) {
  vol[which] = v;
  localStorage.setItem(which === 'music' ? 'neonSwarmMusic' : 'neonSwarmSfx', v);
  const bus = which === 'music' ? musicBus : sfxBus;
  if (bus) bus.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
}
// mute or unmute ('music' or 'sfx'), going back to the volume it had
const unmuted = {};
export function toggleMute(which) {
  if (vol[which] > 0) { unmuted[which] = vol[which]; setVolume(which, 0); }
  else setVolume(which, unmuted[which] ?? 1);
  return vol[which] > 0;
}
// step 'music' or 'sfx' to the next volume level; returns the new level
export function cycleVolume(which) {
  const i = VOLUME_STEPS.findIndex((v) => Math.abs(v - vol[which]) < 0.01);
  vol[which] = VOLUME_STEPS[(i + 1) % VOLUME_STEPS.length];
  localStorage.setItem(which === 'music' ? 'neonSwarmMusic' : 'neonSwarmSfx', vol[which]);
  const bus = which === 'music' ? musicBus : sfxBus;
  if (bus) bus.gain.setTargetAtTime(vol[which], ctx.currentTime, 0.05);
  return vol[which];
}
