// Music from audio files in music/level, music/boss and music/menu. The server lists them at
// music/tracks.json each time it's asked, so new files are picked up on the next page load.
//
// Tracks are decoded into Web Audio buffers rather than played by <audio> elements: buffers play as soon
// as the audio context is unlocked (one click or key, or the Enter VR button), while Safari only lets an
// <audio> element start from a click or key press, which a gamepad press isn't. Decoded audio is big
// (about 23 MB a minute), so only the last few tracks are kept.
//
// Two channels: 'game' plays level tracks in random order (never the same one twice in a row) or a
// looping boss track; 'menu' plays a menu track while paused or on the title, a game over track from game
// over until the next game starts (through the title screen and the menu too), or a track picked in the
// jukebox. Winning (the mega boss) plays a victory track in the same way as game over. With no tracks for
// either, they get menu music. Pausing fades the game channel out and keeps its place; resuming carries on from there.
import { audioOut } from './audio.js';

const FADE = 1.2, BOSS_FADE = 1.5, QUICK = 0.6, KEEP = 4;

export async function loadTrackList() {
  try {
    const res = await fetch('music/tracks.json', { cache: 'no-store' });
    if (!res.ok) return [];
    const list = await res.json();
    return ['level', 'boss', 'menu', 'gameover', 'victory'].flatMap((cat) => (list[cat] ?? []).map((url) => ({
      cat, url, name: decodeURIComponent(url.split('/').pop()).replace(/\.[^.]+$/, ''), bad: false,
    })));
  } catch {
    return [];
  }
}

export function createTrackPlayer(tracks) {
  let ctx = null, game = null, menu = null, duckGain = null;
  let mode = null, jukebox = null, ending = null; // ending: 'gameover' or 'victory', until the next game starts
  const nextUp = { level: null, boss: null };
  const cache = new Map(); // url -> Promise<AudioBuffer>, least recently used first

  const playable = (cat) => tracks.filter((t) => t.cat === cat && !t.bad);
  function pick(cat, avoid) {
    const list = playable(cat);
    const pool = list.length > 1 ? list.filter((t) => t !== avoid) : list;
    return pool[Math.floor(Math.random() * pool.length)] ?? null;
  }
  // level and boss tracks are chosen one ahead, so they can be decoded before they're needed
  function take(cat, avoid) {
    let t = nextUp[cat];
    if (!t || t.bad || (t === avoid && playable(cat).length > 1)) t = pick(cat, avoid);
    nextUp[cat] = pick(cat, t);
    if (nextUp[cat]) load(nextUp[cat]).catch(() => {});
    return t;
  }

  function load(track) {
    let p = cache.get(track.url);
    if (p) { cache.delete(track.url); cache.set(track.url, p); return p; }
    p = fetch(track.url)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
      .then((data) => ctx.decodeAudioData(data))
      .catch((err) => {
        track.bad = true;
        cache.delete(track.url);
        console.warn(`music: can't play ${track.url}:`, err);
        throw err;
      });
    cache.set(track.url, p);
    const inUse = new Set([game.track, menu.track, nextUp.level, nextUp.boss, track].map((t) => t?.url));
    for (const url of [...cache.keys()]) {
      if (cache.size <= KEEP) break;
      if (!inUse.has(url)) cache.delete(url);
    }
    return p;
  }

  function channel(dest) {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(dest);
    return { gain, track: null, loop: false, src: null, startedAt: 0, offset: 0, playing: false, req: 0, timer: 0 };
  }
  function fade(ch, to, secs) {
    const g = ch.gain.gain, now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(to, now + secs);
  }
  // run fn after secs, unless something else is scheduled on this channel first
  function later(ch, secs, fn) {
    const my = ++ch.timer;
    setTimeout(() => { if (my === ch.timer) fn(); }, secs * 1000);
  }
  const cancel = (ch) => { ch.timer++; };
  function stopSource(ch) {
    if (!ch.src) return;
    const s = ch.src;
    ch.src = null;
    s.onended = null;
    try { s.stop(); } catch { /* already stopped */ }
    s.disconnect(); // so it can't be heard even if the browser doesn't honour the stop (two tracks at once, seen on iPhone)
  }
  async function start(ch, track, { loop = false, offset = 0, fadeIn = FADE } = {}) {
    stopSource(ch);
    cancel(ch);
    ch.track = track;
    ch.loop = loop;
    ch.offset = offset;
    ch.playing = !!track;
    const my = ++ch.req;
    if (!track) return;
    let buf;
    try {
      buf = await load(track);
    } catch {
      if (my === ch.req) ch.onBad?.();
      return;
    }
    if (my !== ch.req) return; // something else was started or stopped meanwhile
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    src.connect(ch.gain);
    src.onended = () => { if (ch.src === src) { ch.src = null; ch.playing = false; ch.onEnd?.(); } };
    const at = offset % buf.duration;
    src.start(0, at);
    ch.src = src;
    ch.startedAt = ctx.currentTime - at;
    ch.gain.gain.setValueAtTime(0, ctx.currentTime);
    fade(ch, 1, fadeIn);
  }
  // stop, remembering where it was so it can carry on later
  function hold(ch) {
    if (ch.src) ch.offset = ctx.currentTime - ch.startedAt;
    stopSource(ch);
    ch.playing = false;
    ch.req++;
  }
  function fadeAndHold(ch, secs, unless) {
    if (!ch.playing) return;
    fade(ch, 0, secs);
    later(ch, secs, () => { if (!unless()) hold(ch); });
  }
  const isEnding = (m) => m === 'gameover' || m === 'victory';
  const inMenu = () => mode === 'menu' || mode === 'jukebox' || isEnding(mode);

  function enter(next) {
    const prev = mode;
    mode = next;
    if (inMenu()) {
      fadeAndHold(game, QUICK, () => !inMenu());
      if (next === 'jukebox') start(menu, jukebox, { loop: true, fadeIn: 0.3 });
      else if (isEnding(next)) { if (menu.track?.cat !== next || !menu.playing) start(menu, pick(next, menu.track), { loop: true }); }
      else if (prev !== 'menu') start(menu, pick('menu', menu.track), { loop: true });
      return;
    }
    fadeAndHold(menu, QUICK, inMenu);
    const want = next; // 'level' or 'boss'
    const fresh = () => start(game, take(want, game.track), { loop: want === 'boss', fadeIn: want === 'boss' ? BOSS_FADE : FADE });
    if (game.track?.cat === want && !game.track.bad) { // carry on where it was (back from the menu)
      cancel(game);
      if (game.playing) fade(game, 1, QUICK);
      else start(game, game.track, { loop: game.loop, offset: game.offset, fadeIn: QUICK });
    } else if (game.playing) { // level <-> boss: fade one out, then bring the other in
      fade(game, 0, BOSS_FADE);
      later(game, BOSS_FADE, () => { hold(game); if (mode === want) fresh(); });
    } else {
      fresh();
    }
  }

  function build() {
    const out = audioOut();
    if (!out) return false;
    ctx = out.ctx;
    duckGain = ctx.createGain();
    duckGain.connect(out.bus);
    game = channel(duckGain);
    menu = channel(out.bus);
    game.onEnd = () => { if (mode === 'level') start(game, take('level', game.track), { fadeIn: 0.3 }); };
    game.onBad = () => { if (mode === 'level' || mode === 'boss') start(game, take(mode, game.track), { loop: mode === 'boss' }); };
    menu.onBad = () => { if (mode === 'menu' || isEnding(mode)) start(menu, pick(mode, menu.track), { loop: true }); };
    // decode the first level and boss tracks now, so they're ready when needed
    for (const cat of ['level', 'boss']) { nextUp[cat] = pick(cat); if (nextUp[cat]) load(nextUp[cat]).catch(() => {}); }
    return true;
  }

  return {
    tracks,
    update({ scene, paused }) {
      if (!ctx && !build()) return; // waits for the audio context to be unlocked
      const outOfPlay = paused || scene === 'title' || isEnding(scene);
      // game over (or victory) music runs from the end of the game until a new game starts, title screen and menu included
      if (isEnding(scene) && game.track && !game.playing) game.track = null; // the next game starts a fresh track
      if (isEnding(scene)) ending = scene;
      else if (!outOfPlay) ending = null;
      const next = jukebox ? 'jukebox' : ending && outOfPlay && playable(ending).length ? ending : outOfPlay ? 'menu'
        : scene === 'boss' ? 'boss' : 'level';
      if (next !== mode) enter(next);
    },
    duck(depth = 0.45, secs = 0.7) {
      if (!ctx) return;
      const g = duckGain.gain, now = ctx.currentTime;
      g.cancelScheduledValues(now);
      g.setValueAtTime(depth, now);
      g.linearRampToValueAtTime(1, now + secs);
    },
    // jukebox: play one track on its own, looping, until stopJukebox
    playTrack(track) { jukebox = track; mode = null; },
    stopJukebox() { if (jukebox) { jukebox = null; mode = null; } },
    get jukeboxTrack() { return jukebox; },
    get nowPlaying() { return !ctx ? null : inMenu() ? menu.track : game.track; },
  };
}
