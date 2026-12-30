// Synthesized sound effects (no audio files). Sounds given a world position are spatialised with HRTF, and
// "follow" sounds track a moving object. Browsers only allow audio after a user gesture, so the context is
// created on the first click or key press (entering VR counts).
import * as THREE from 'three';

let ctx = null, master = null, sfxBus = null, musicBus = null, noiseBuf = null;
// volume steps cycled from the pause menu, saved between visits
export const VOLUME_STEPS = [1, 0.66, 0.33, 0];
const vol = { music: +(localStorage.getItem('neonSwarmMusic') ?? 1), sfx: +(localStorage.getItem('neonSwarmSfx') ?? 1) };
const followers = new Set();

export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = vol.sfx;
    sfxBus.connect(master);
    musicBus = ctx.createGain();
    musicBus.gain.value = vol.music;
    musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}
if (globalThis.addEventListener) {
  for (const ev of ['pointerdown', 'keydown', 'click']) addEventListener(ev, unlockAudio, { capture: true });
}

function setPos(node, v, prefix = 'position') {
  if (node[`${prefix}X`]) { node[`${prefix}X`].value = v.x; node[`${prefix}Y`].value = v.y; node[`${prefix}Z`].value = v.z; }
  else node.setPosition(v.x, v.y, v.z);
}

function output(pos) {
  if (!pos) return sfxBus;
  const p = ctx.createPanner();
  p.panningModel = 'HRTF';
  p.distanceModel = 'inverse';
  p.refDistance = 1;
  p.rolloffFactor = 0.8;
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

function noise(dur, vol, type, f0, f1, dest, attack = 0.005) {
  const t0 = ctx.currentTime;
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

const arpeggio = (notes, step, type, vol) => notes.forEach((f, i) => tone(type, f, f * 1.01, step * 1.6, vol, sfxBus, i * step));

const live = (fn) => (...args) => { if (ctx && ctx.state === 'running') fn(...args); };

export const sfx = {
  shoot: live((pos) => tone('square', 1320, 520, 0.07, 0.07, output(pos))),
  explode: live((pos, big = false) => {
    const out = output(pos);
    noise(big ? 0.7 : 0.35, big ? 0.9 : 0.5, 'lowpass', big ? 2400 : 3200, 120, out);
    if (big) tone('sine', 160, 40, 0.6, 0.4, out);
  }),
  clank: live((pos) => { const out = output(pos); tone('triangle', 520, 380, 0.12, 0.25, out); tone('square', 1040, 900, 0.05, 0.06, out); }),
  death: live((pos) => { const out = output(pos); noise(1.3, 1, 'lowpass', 1800, 60, out); tone('sawtooth', 220, 30, 1.2, 0.3, out); }),
  dive: live((get) => tone('sine', 1500, 260, 0.9, 0.12, follow(get, 1))),
  whoosh: live((get, dur = 2) => noise(dur, 0.5, 'bandpass', 500, 2400, follow(get, dur + 0.2), dur * 0.4)),
  shieldHit: live((pos) => { const out = output(pos); tone('sine', 880, 1760, 0.25, 0.3, out); noise(0.3, 0.3, 'highpass', 3000, 6000, out); }),
  // laser hum, retriggered every 0.1 s while the beam is on
  laser: live((pos) => { const out = output(pos); tone('sawtooth', 190, 170, 0.12, 0.035, out); tone('square', 1900, 1700, 0.1, 0.012, out); }),
  // a shot bouncing off the boss's core shield: a short glassy ping, not the clank of a hit
  deflect: live((pos) => { const out = output(pos); tone('triangle', 2200, 1500, 0.07, 0.12, out); noise(0.05, 0.08, 'highpass', 5000, 7000, out); }),
  pickup: live(() => arpeggio([660, 880, 1100, 1320], 0.06, 'square', 0.08)),
  wave: live(() => arpeggio([330, 440, 554, 660, 880], 0.09, 'triangle', 0.2)),
  bonus: live(() => arpeggio([523, 659, 784, 1046, 784, 1046, 1318], 0.1, 'square', 0.09)),
  blip: live(() => tone('square', 660, 660, 0.06, 0.06, sfxBus)),
  extraLife: live(() => arpeggio([523, 659, 784, 1046, 1318, 1568, 2093], 0.07, 'square', 0.1)),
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
  if (L.positionX) {
    setPos(L, p);
    L.forwardX.value = fwd.x; L.forwardY.value = fwd.y; L.forwardZ.value = fwd.z;
    L.upX.value = up.x; L.upY.value = up.y; L.upZ.value = up.z;
  } else {
    L.setPosition(p.x, p.y, p.z);
    L.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
  }
  for (const f of followers) {
    const pos = ctx.currentTime < f.end ? f.get() : null;
    if (pos) setPos(f.out, pos);
    else followers.delete(f);
  }
}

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
// step 'music' or 'sfx' to the next volume level; returns the new level
export function cycleVolume(which) {
  const i = VOLUME_STEPS.findIndex((v) => Math.abs(v - vol[which]) < 0.01);
  vol[which] = VOLUME_STEPS[(i + 1) % VOLUME_STEPS.length];
  localStorage.setItem(which === 'music' ? 'neonSwarmMusic' : 'neonSwarmSfx', vol[which]);
  const bus = which === 'music' ? musicBus : sfxBus;
  if (bus) bus.gain.setTargetAtTime(vol[which], ctx.currentTime, 0.05);
  return vol[which];
}
