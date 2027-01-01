// Keyboard + gamepad (the browser's standard mapping: Xbox, PlayStation, Switch Pro and most others) merged
// into one state, polled once per frame.
const held = new Set();
const tapped = new Set();
// keys whose usual effect in the browser is stopped: scrolling, and Esc leaving fullscreen (see main.js)
const OURS = ['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape', 'Tab'];

if (globalThis.addEventListener) {
  addEventListener('keydown', (e) => {
    if (e.code === 'Tab' && (e.ctrlKey || e.altKey || e.metaKey)) return; // switching tabs or apps
    if (OURS.includes(e.code)) e.preventDefault();
    if (!e.repeat) tapped.add(e.code);
    held.add(e.code);
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => held.clear());
}

const KEY_ACTIONS = {
  start: ['Enter', 'Space'], pause: ['Escape', 'Tab'], perf: ['KeyP'], bench: ['KeyB'], stress: ['KeyT'],
  recenter: ['KeyC'], muteMusic: ['KeyM'], sfxVol: ['KeyV'],
  // the play-again prompt: Space isn't an answer, so holding fire through a game over doesn't restart
  yes: ['KeyY', 'Enter'], no: ['KeyN'], missile: ['KeyX'],
  up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'], left: ['ArrowLeft'], right: ['ArrowRight'], back: ['Backspace'],
};
// Standard gamepad buttons by position: 0 bottom, 1 right, 2 left, 3 top face button, 4 LB, 5 RB, 7 RT, 8 View, 9 Menu,
// 12-15 d-pad up/down/left/right. What they're called depends on the controller: see LABELS.
// up/down/left/right (menu navigation) also come from the left stick, as edges.
const PAD_ACTIONS = {
  start: [0], pause: [9], back: [1], missile: [2], recenter: [3], perf: [8],
  yes: [3], no: [1], // Y and B on the play-again prompt (A fires, so it isn't an answer)
  up: [12], down: [13], left: [14], right: [15],
};
const STICK = { left: [0, -1], right: [0, 1], up: [1, -1], down: [1, 1] }; // action: [axis, direction]
let stickHeld = {};

// button names as printed on each family of controller, for on-screen hints (positions as above)
const LABELS = {
  xbox: { south: 'A', east: 'B', west: 'X', north: 'Y', menu: 'Menu', view: 'View' },
  playstation: { south: '✕', east: '○', west: '□', north: '△', menu: 'Options', view: 'Create' },
  nintendo: { south: 'B', east: 'A', west: 'Y', north: 'X', menu: '+', view: '−' },
};
// (Xbox first: a PS4 pad calls itself just "Wireless Controller", which an Xbox one's name also contains)
const padStyleOf = (id) => (/xbox|045e/i.test(id) ? 'xbox' : /dualsense|dualshock|playstation|054c|wireless controller/i.test(id) ? 'playstation'
  : /pro controller|nintendo|057e|joy-con/i.test(id) ? 'nintendo' : 'xbox');

let prevButtons = [];
let pad = null;

export const input = {
  moveX: 0,
  moveY: 0, // forwards (+) and back, within the player's two rows
  fire: false,
  actions: new Set(),
  padId: 'none',
  typed: [],
  padStyle: 'none', // 'xbox' (also anything unrecognised), 'playstation', 'nintendo', or 'none' with no controller
  // a button's name for hints, e.g. label('south') is A, ✕ or B; with no controller, both common names (A/✕)
  label(pos) {
    if (this.padStyle !== 'none') return LABELS[this.padStyle][pos];
    const x = LABELS.xbox[pos], p = LABELS.playstation[pos];
    return x === p ? x : `${x}/${p}`;
  },
  // set each frame by the VR hand tracking: u = where the pinching hand wants the ship (or null), pinch = firing
  hand: { u: null, v: null, pinch: false },
  touch: { x: 0, y: 0, fire: false }, // the on-screen stick and fire button
  targetU: null,
  targetV: null,

  update() {
    this.actions.clear();
    pad = [...(globalThis.navigator?.getGamepads?.() ?? [])].find((p) => p?.connected) ?? null;
    const btn = (i) => !!pad?.buttons[i]?.pressed;
    const edge = (i) => btn(i) && !prevButtons[i];

    let mx = (held.has('ArrowRight') || held.has('KeyD') ? 1 : 0) - (held.has('ArrowLeft') || held.has('KeyA') ? 1 : 0);
    let my = (held.has('ArrowUp') || held.has('KeyW') ? 1 : 0) - (held.has('ArrowDown') || held.has('KeyS') ? 1 : 0);
    let fire = held.has('Space');
    if (pad) {
      const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0;
      if (Math.abs(ax) > 0.18) mx += ax;
      if (Math.abs(ay) > 0.25) my -= ay; // stick up is negative
      mx += (btn(15) ? 1 : 0) - (btn(14) ? 1 : 0);
      my += (btn(12) ? 1 : 0) - (btn(13) ? 1 : 0);
      fire ||= btn(0) || btn(7);
    }
    mx += this.touch.x; my += this.touch.y; fire ||= this.touch.fire; // on-screen controls (touch.js)
    this.moveX = Math.max(-1, Math.min(1, mx));
    this.moveY = Math.max(-1, Math.min(1, my));
    this.fire = fire || this.hand.pinch;
    // a pinching hand steers, unless the controller or keyboard is being used
    this.targetU = mx === 0 && this.hand.pinch ? this.hand.u : null;
    this.targetV = my === 0 && this.hand.pinch ? this.hand.v : null;

    for (const [a, codes] of Object.entries(KEY_ACTIONS)) if (codes.some((c) => tapped.has(c))) this.actions.add(a);
    if (pad) {
      for (const [a, ids] of Object.entries(PAD_ACTIONS)) if (ids.some(edge)) this.actions.add(a);
      for (const [a, [axis, dir]] of Object.entries(STICK)) { // stick flicks, with hysteresis
        const v = (pad.axes[axis] ?? 0) * dir;
        if (v > 0.6 && !stickHeld[a]) { stickHeld[a] = true; this.actions.add(a); }
        if (v < 0.3) stickHeld[a] = false;
      }
    }

    prevButtons = pad ? pad.buttons.map((b) => b.pressed) : [];
    this.padId = pad ? pad.id : 'none';
    this.padStyle = pad ? padStyleOf(pad.id) : 'none';
    this.typed = [...tapped].filter((c) => /^Key[A-Z]$/.test(c)).map((c) => c[3]); // letters, for initials
    tapped.clear();
  },

  // Controller rumble where the browser supports it; silently ignored elsewhere.
  rumble(strong, weak, ms) {
    pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {});
  },
};
