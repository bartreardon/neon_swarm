// Keyboard + gamepad (standard mapping, e.g. Xbox controller) merged into one state, polled once per frame.
const held = new Set();
const tapped = new Set();
const NO_SCROLL = ['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

if (globalThis.addEventListener) {
  addEventListener('keydown', (e) => {
    if (NO_SCROLL.includes(e.code)) e.preventDefault();
    if (!e.repeat) tapped.add(e.code);
    held.add(e.code);
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => held.clear());
}

const KEY_ACTIONS = {
  start: ['Enter', 'Space'], pause: ['Escape'], perf: ['KeyP'], bench: ['KeyB'], stress: ['KeyT'],
  recenter: ['KeyC'], muteMusic: ['KeyM'], reset: ['KeyR'], sfxVol: ['KeyV'],
  // the play-again prompt: Space isn't an answer, so holding fire through a game over doesn't restart
  yes: ['KeyY', 'Enter'], no: ['KeyN'], missile: ['KeyX'],
  tiltUp: ['BracketRight'], tiltDown: ['BracketLeft'], heightUp: ['Equal'], heightDown: ['Minus'],
  farther: ['Period'], nearer: ['Comma'],
  up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'], left: ['ArrowLeft'], right: ['ArrowRight'], back: ['Backspace'],
};
// Standard gamepad buttons: 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 7 RT, 8 View, 9 Menu, 12-15 d-pad up/down/left/right.
// up/down/left/right (menu navigation) also come from the left stick, as edges.
const PAD_ACTIONS = {
  start: [0], pause: [9], back: [1], missile: [2], recenter: [3], perf: [8], tiltDown: [4], tiltUp: [5],
  yes: [3], no: [1], // Y and B on the play-again prompt (A fires, so it isn't an answer)
  up: [12], down: [13], left: [14], right: [15],
};
const STICK = { left: [0, -1], right: [0, 1], up: [1, -1], down: [1, 1] }; // action: [axis, direction]
let stickHeld = {};

let prevButtons = [];
let pad = null;

export const input = {
  moveX: 0,
  moveY: 0, // forwards (+) and back, within the player's two rows
  fire: false,
  actions: new Set(),
  padId: 'none',
  // set each frame by the VR hand tracking: u = where the pinching hand wants the ship (or null), pinch = firing
  hand: { u: null, v: null, pinch: false },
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
    tapped.clear();
  },

  // Controller rumble where the browser supports it; silently ignored elsewhere.
  rumble(strong, weak, ms) {
    pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {});
  },
};
