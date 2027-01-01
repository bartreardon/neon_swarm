// Live-generated synthwave. A 16-step sequencer schedules notes a little ahead on the audio clock (so frame
// hitches don't make it stutter) into five layers (pad, bass, drums, arp, stab) whose levels follow the game:
// pad and bass while enemies fly in, drums when they attack, the arp while divers are in the air, a
// brighter song for bonus stages, and a dark half-time song for bosses. Music is plain stereo, not positional.
import { audioOut } from './audio.js';

const MIN = [0, 3, 7], MAJ = [0, 4, 7];
const hz = (note) => 440 * 2 ** ((note - 69) / 12);
const range = (n) => [...Array(n).keys()];

// one chord per bar: [root (MIDI note, octave 2), quality]
const SONGS = {
  main: { // A minor: Am F C G
    chords: [[45, MIN], [41, MAJ], [48, MAJ], [43, MAJ]],
    kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14], openHat: [],
    bass: 'eighths', padCut: 1500, arp: [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 1, 2, 3], stab: [],
  },
  bonus: { // C major: C G Am F, busier hats and bouncing octave bass
    chords: [[48, MAJ], [43, MAJ], [45, MIN], [41, MAJ]],
    kick: [0, 4, 8, 12], snare: [4, 12], hat: range(16).filter((s) => s % 2), openHat: [2, 6, 10, 14],
    bass: 'octaves', padCut: 2200, arp: [0, 2, 1, 3, 2, 0, 3, 1, 0, 2, 1, 3, 2, 0, 3, 1], stab: [],
  },
  boss: { // D minor, harmonic: Dm Bb Gm A. Half-time drums, driving 16th bass, minor stabs and a bell
    chords: [[38, MIN], [34, MAJ], [43, MIN], [45, MAJ]],
    kick: [0, 3, 8, 10], snare: [8], hat: range(16), openHat: [],
    bass: 'sixteenths', padCut: 700, arp: [], stab: [3, 6, 11, 14], bell: true,
  },
};

// layer levels per scene; 'attack' adds the arp while divers are out
const SCENES = {
  title: { song: 'main', layers: { pad: 0.6, bass: 0.35, drums: 0, arp: 0.25, stab: 0 } },
  entry: { song: 'main', layers: { pad: 0.6, bass: 0.6, drums: 0, arp: 0, stab: 0 } },
  attack: { song: 'main', layers: { pad: 0.5, bass: 0.7, drums: 0.85, arp: 0, stab: 0 } },
  bonus: { song: 'bonus', layers: { pad: 0.5, bass: 0.7, drums: 0.85, arp: 0.5, stab: 0 } },
  boss: { song: 'boss', layers: { pad: 0.7, bass: 0.85, drums: 0.95, arp: 0, stab: 0.6 } },
  victory: { song: 'bonus', layers: { pad: 0.6, bass: 0.6, drums: 0.5, arp: 0.5, stab: 0 } },
  gameover: { song: 'main', layers: { pad: 0.45, bass: 0, drums: 0, arp: 0, stab: 0 } },
};
const SENDS = { pad: [0.45, 0], bass: [0, 0], drums: [0.15, 0], arp: [0.3, 0.35], stab: [0.4, 0.2] }; // [reverb, delay]

export function createMusic() {
  let G = null; // audio graph, built once audio is unlocked
  let song = SONGS.main, pendingSong = null, scene = '';
  let step = 0, bar = 0, nextTime = 0, stepLen = 0.15;

  function build(out) {
    const { ctx, bus } = out;
    const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    const duck = gain(1, bus);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 18000;
    filter.connect(duck);
    const mix = gain(0.55, filter);

    // reverb: a convolver with a generated, exponentially decaying noise impulse
    const reverb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 2.4);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    }
    reverb.buffer = ir;
    reverb.connect(gain(0.5, mix));

    // dotted-eighth delay with filtered feedback
    const delay = ctx.createDelay(2);
    const fb = gain(0.35);
    const fbFilter = ctx.createBiquadFilter();
    fbFilter.frequency.value = 2500;
    delay.connect(fbFilter).connect(fb).connect(delay);
    delay.connect(gain(0.5, mix));

    const layers = {};
    for (const [name, [rv, dl]] of Object.entries(SENDS)) {
      const g = gain(0, mix);
      if (rv) g.connect(gain(rv, reverb));
      if (dl) g.connect(gain(dl, delay));
      layers[name] = g;
    }
    G = { ctx, noise: out.noise, duck, filter, delay, layers };
    nextTime = ctx.currentTime + 0.1;
  }

  // --- instruments: each call schedules one note at time t into a layer ---
  function env(t, peak, attack, hold, release, dest) {
    const g = G.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    g.connect(dest);
    return g;
  }
  function osc(type, f, t, dur, dest, detune = 0) {
    const o = G.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.detune.value = detune;
    o.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }
  function lowpass(f, q, dest) {
    const b = G.ctx.createBiquadFilter();
    b.type = 'lowpass';
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(dest);
    return b;
  }
  function noise(t, dur, type, f, peak, dest) {
    const s = G.ctx.createBufferSource();
    s.buffer = G.noise;
    const b = G.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    s.connect(b).connect(env(t, peak, 0.002, 0, dur, dest));
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }

  const kick = (t) => {
    const o = osc('sine', 160, t, 0.4, env(t, 1, 0.003, 0.02, 0.32, G.layers.drums));
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  };
  const snare = (t) => {
    noise(t, 0.2, 'bandpass', 1900, 0.55, G.layers.drums);
    const o = osc('triangle', 200, t, 0.12, env(t, 0.3, 0.002, 0, 0.1, G.layers.drums));
    o.frequency.exponentialRampToValueAtTime(150, t + 0.1);
  };
  const hat = (t, open) => noise(t, open ? 0.18 : 0.035, 'highpass', 7500, open ? 0.12 : 0.1, G.layers.drums);

  function bass(t, note, len, accent) {
    const cut = song.padCut < 1000 ? 380 : 520; // darker for the boss
    const f = lowpass(cut, 7, env(t, accent ? 0.42 : 0.32, 0.004, len * 0.4, len * 0.55, G.layers.bass));
    f.frequency.setValueAtTime(cut * 3, t); // a quick filter 'pluck' on every note
    f.frequency.exponentialRampToValueAtTime(cut, t + len * 0.8);
    osc('sawtooth', hz(note), t, len, f);
    osc('square', hz(note - 12), t, len, f);
  }
  function pad(t, notes, len) {
    const dest = lowpass(song.padCut, 0.7, env(t, 0.055, 0.35, len - 0.5, 0.9, G.layers.pad));
    for (const n of notes) for (const d of [-9, 9]) osc('sawtooth', hz(n), t, len + 0.9, dest, d);
  }
  const arpNote = (t, note) => osc('square', hz(note), t, 0.14, lowpass(2600, 1, env(t, 0.09, 0.003, 0.02, 0.1, G.layers.arp)));
  function stab(t, notes) {
    const dest = lowpass(1100, 2, env(t, 0.07, 0.004, 0.03, 0.22, G.layers.stab));
    for (const n of notes) for (const d of [-14, 14]) osc('sawtooth', hz(n), t, 0.3, dest, d);
  }
  function bell(t, note) {
    for (const [ratio, peak] of [[1, 0.12], [2.76, 0.05], [5.4, 0.02]]) osc('sine', hz(note) * ratio, t, 2.2, env(t, peak, 0.003, 0, 2, G.layers.stab));
  }

  function playStep(s, t) {
    if (s === 0 && pendingSong) { song = pendingSong; pendingSong = null; bar = 0; } // change songs on a bar line
    const [root, quality] = song.chords[bar % song.chords.length];
    const chord = quality.map((i) => root + 24 + i);
    if (s === 0) {
      pad(t, [root + 12, ...chord], stepLen * 16);
      if (song.bell) bell(t, root + 12);
    }
    if (song.kick.includes(s)) kick(t);
    if (song.snare.includes(s)) snare(t);
    if (song.hat.includes(s)) hat(t, false);
    if (song.openHat.includes(s)) hat(t, true);
    if (song.bass === 'eighths' && s % 2 === 0) bass(t, root - 12 + (s === 6 || s === 14 ? 12 : 0), stepLen * 2, s % 4 === 0);
    if (song.bass === 'octaves') bass(t, root - 12 + (s % 2 ? 12 : 0), stepLen, s % 4 === 0);
    if (song.bass === 'sixteenths') bass(t, root - 12, stepLen, s % 4 === 0);
    if (song.arp.length) {
      const tones = [...chord, chord[0] + 12];
      arpNote(t, tones[song.arp[s]] + 12);
    }
    if (song.stab.includes(s)) stab(t, chord.map((n) => n + 12));
  }

  return {
    // same shape as the track player (tracks.js), which replaces this when music files exist
    tracks: [], nowPlaying: null, jukeboxTrack: null, playTrack() {}, stopJukebox() {},
    // state: { scene, bpm, diving, paused }; call every frame
    update({ scene: next, bpm, diving, paused }) {
      if (!G) { const out = audioOut(); if (!out) return; build(out); }
      const now = G.ctx.currentTime;
      const sc = SCENES[next] ?? SCENES.title;
      if (next !== scene) {
        scene = next;
        if (SONGS[sc.song] !== song) pendingSong = SONGS[sc.song];
      }
      for (const [name, level] of Object.entries(sc.layers)) {
        const target = name === 'arp' && next === 'attack' && diving ? 0.45 : level;
        G.layers[name].gain.setTargetAtTime(target, now, 0.6);
      }
      // paused: muffled
      G.filter.frequency.setTargetAtTime(paused ? 600 : 18000, now, 0.15);
      stepLen = 60 / bpm / 4;
      G.delay.delayTime.setTargetAtTime(stepLen * 3, now, 0.1);

      if (nextTime < now) nextTime = now + 0.05; // fell behind (hidden tab): skip ahead rather than burst
      while (nextTime < now + 0.15) {
        playStep(step, nextTime);
        nextTime += stepLen;
        step = (step + 1) % 16;
        if (step === 0) bar++;
      }
    },

    // briefly dip the music under a big sound
    duck(depth = 0.45, secs = 0.7) {
      if (!G) return;
      const g = G.duck.gain, now = G.ctx.currentTime;
      g.cancelScheduledValues(now);
      g.setValueAtTime(depth, now);
      g.linearRampToValueAtTime(1, now + secs);
    },
  };
}
