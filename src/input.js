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
  recenter: ['KeyC'], stars: ['KeyM'], reset: ['KeyR'], musicVol: ['KeyN'], sfxVol: ['KeyV'],
  tiltUp: ['BracketRight'], tiltDown: ['BracketLeft'], heightUp: ['Equal'], heightDown: ['Minus'],
  farther: ['Period'], nearer: ['Comma'],
};
// Standard gamepad buttons: 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 7 RT, 8 View, 9 Menu, 12-15 d-pad up/down/left/right.
// D-pad presses are reported separately (dpadUp...) because the d-pad also moves the ship.
const PAD_ACTIONS = {
  start: [0], pause: [9], exitVR: [1], stars: [2], recenter: [3], perf: [8], tiltDown: [4], tiltUp: [5],
  dpadUp: [12], dpadDown: [13], dpadLeft: [14], dpadRight: [15], musicVol: [6], triggerR: [7],
};

let prevButtons = [];
let pad = null;

export const input = {
  moveX: 0,
  fire: false,
  actions: new Set(),
  padId: 'none',

  update() {
    this.actions.clear();
    pad = [...(globalThis.navigator?.getGamepads?.() ?? [])].find((p) => p?.connected) ?? null;
    const btn = (i) => !!pad?.buttons[i]?.pressed;
    const edge = (i) => btn(i) && !prevButtons[i];

    let mx = (held.has('ArrowRight') || held.has('KeyD') ? 1 : 0) - (held.has('ArrowLeft') || held.has('KeyA') ? 1 : 0);
    let fire = held.has('Space');
    if (pad) {
      const ax = pad.axes[0] ?? 0;
      if (Math.abs(ax) > 0.18) mx += ax;
      mx += (btn(15) ? 1 : 0) - (btn(14) ? 1 : 0);
      fire ||= btn(0) || btn(7);
    }
    this.moveX = Math.max(-1, Math.min(1, mx));
    this.fire = fire;

    for (const [a, codes] of Object.entries(KEY_ACTIONS)) if (codes.some((c) => tapped.has(c))) this.actions.add(a);
    if (pad) for (const [a, ids] of Object.entries(PAD_ACTIONS)) if (ids.some(edge)) this.actions.add(a);

    prevButtons = pad ? pad.buttons.map((b) => b.pressed) : [];
    this.padId = pad ? pad.id : 'none';
    tapped.clear();
  },

  // Controller rumble where the browser supports it; silently ignored elsewhere.
  rumble(strong, weak, ms) {
    pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {});
  },
};
