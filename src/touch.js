// On-screen controls for phones and tablets: a thumb stick on one side, fire (and missile, when you have
// any) on the other, a menu button, and play-again buttons at game over. Flip swaps the sides.
// It writes movement and fire into input.touch, and queues one-off actions for flush(), like hands.js.
// Shown on touch-first devices, or from the first touch anywhere; never in VR.
const FLIP_KEY = 'neonSwarmTouchFlip';
const STICK_R = 56; // px the knob travels from the centre for full speed

const CSS = `
#touch { position: fixed; inset: 0; z-index: 6; pointer-events: none; display: none; touch-action: none;
  -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; font-family: ui-monospace, Menlo, monospace; }
#touch.on { display: block; }
#touch .zone { position: absolute; bottom: 0; width: 42%; height: 62%; pointer-events: auto; }
#touch .side-a { left: 0; } #touch .side-b { right: 0; }
#touch .ring { position: absolute; border-radius: 50%; border: 2px solid rgba(60, 240, 255, .45);
  background: rgba(60, 240, 255, .07); pointer-events: none; }
#touch .base { width: ${STICK_R * 2 + 24}px; height: ${STICK_R * 2 + 24}px; }
#touch .knob { width: 58px; height: 58px; background: rgba(60, 240, 255, .3); border-color: rgba(60, 240, 255, .8); }
#touch .fire { width: 112px; height: 112px; border-color: rgba(255, 106, 240, .6); background: rgba(255, 106, 240, .1);
  display: flex; align-items: center; justify-content: center; color: rgba(255, 170, 245, .85); font-size: 15px; font-weight: bold; }
#touch .fire.down { background: rgba(255, 106, 240, .35); }
#touch button { position: absolute; pointer-events: auto; touch-action: none; font: bold 15px ui-monospace, Menlo, monospace;
  color: #9fdfff; background: rgba(4, 8, 32, .7); border: 2px solid rgba(60, 240, 255, .6); border-radius: 14px; padding: 10px 16px; }
#touch button:active, #touch button.down { background: rgba(60, 240, 255, .3); }
#touch .menu { top: calc(10px + env(safe-area-inset-top)); left: calc(10px + env(safe-area-inset-left)); }
/* iPadOS puts its own exit button over the top left corner in fullscreen: move over beside ours */
:is(:fullscreen, :-webkit-full-screen) #touch .menu { left: auto; right: calc(72px + env(safe-area-inset-right)); }
#touch .begin { inset: 0; width: 100%; height: 100%; box-sizing: border-box; display: none; border: 0; border-radius: 0; background: none; font-size: 22px; padding: 45vh 0 0; }
#touch .begin:active { background: none; color: #fff; }
#touch .full { top: calc(10px + env(safe-area-inset-top)); right: calc(10px + env(safe-area-inset-right)); font-size: 20px; padding: 6px 12px; }
#touch .missile { width: 84px; height: 84px; border-radius: 50%; padding: 0; color: #ffb38a; border-color: rgba(255, 138, 80, .75); display: none; }
#touch .prompt { width: max-content; left: 50%; transform: translateX(-50%); bottom: calc(22% + env(safe-area-inset-bottom)); display: none; gap: 18px; pointer-events: none; }
#touch .prompt button { position: static; white-space: nowrap; font-size: 18px; padding: 14px 22px; }
#touch .entry { position: absolute; left: 50%; transform: translateX(-50%); bottom: calc(6% + env(safe-area-inset-bottom));
  display: none; gap: 12px; align-items: center; pointer-events: auto; background: rgba(4, 8, 32, .75); border-radius: 16px; padding: 8px 12px; }
#touch .entry .col { display: flex; flex-direction: column; align-items: center; gap: 4px; }
#touch .entry button { position: static; width: 58px; height: 44px; padding: 0; font-size: 20px; }
#touch .entry .letter { width: 58px; height: 58px; display: flex; align-items: center; justify-content: center;
  font: bold 38px ui-monospace, Menlo, monospace; color: #bff8ff; border-radius: 10px; }
#touch .entry .letter.on { background: rgba(60, 240, 255, .25); color: #fff; }
#touch .entry .ok { width: 76px; height: 76px; font-size: 22px; color: #ff9af5; border-color: rgba(255, 106, 240, .7); }
`;

export function createTouch({ input, onFullscreen, onEntry }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const root = document.createElement('div');
  root.id = 'touch';
  root.innerHTML = `
    <div class="zone side-a"><div class="ring base"></div><div class="ring knob"></div></div>
    <div class="zone side-b"><div class="ring fire">FIRE</div></div>
    <button class="begin">TAP TO BEGIN</button>
    <button class="missile">MSL</button>
    <button class="menu">MENU</button>
    <button class="full" aria-label="Full screen">⛶</button>
    <div class="entry">${[0, 1, 2].map((k) => `<div class="col"><button data-k="${k}" data-d="1">▲</button><div class="letter"></div><button data-k="${k}" data-d="-1">▼</button></div>`).join('')}<button class="ok">OK</button></div>
    <div class="prompt" style="position:absolute"><button class="yes">PLAY AGAIN</button><button class="no">NO</button></div>`;
  document.body.append(root);
  const $ = (s) => root.querySelector(s);
  const [zoneA, zoneB] = [$('.side-a'), $('.side-b')];
  const base = $('.base'), knob = $('.knob'), fireRing = $('.fire');
  const missileBtn = $('.missile'), menuBtn = $('.menu'), prompt = $('.prompt');

  let flipped = localStorage.getItem(FLIP_KEY) === 'on';
  let pending = [];
  let shown = false, wanted = false;
  input.touch = { x: 0, y: 0, fire: false };

  const inset = (side) => `env(safe-area-inset-${side})`;
  function layout() { // which zone is the stick and which is fire, and where things rest
    const stickZone = flipped ? zoneB : zoneA, fireZone = flipped ? zoneA : zoneB;
    stickZone.append(base, knob);
    fireZone.append(fireRing);
    const sNear = flipped ? 'right' : 'left', fNear = flipped ? 'left' : 'right';
    for (const el of [base, knob, fireRing, missileBtn]) { el.style.left = el.style.right = ''; }
    restStick();
    fireRing.style[fNear] = `calc(34px + ${inset(fNear)})`;
    fireRing.style.bottom = `calc(34px + ${inset('bottom')})`;
    missileBtn.style[fNear] = `calc(150px + ${inset(fNear)})`;
    missileBtn.style.bottom = `calc(120px + ${inset('bottom')})`;
    base.dataset.side = sNear;
  }
  function restStick() {
    const side = flipped ? 'right' : 'left', other = flipped ? 'left' : 'right';
    for (const [el, size] of [[base, STICK_R * 2 + 24], [knob, 58]]) {
      el.style[other] = '';
      el.style.top = '';
      el.style[side] = `calc(${34 + (STICK_R * 2 + 24 - size) / 2}px + ${inset(side)})`;
      el.style.bottom = `calc(${34 + (STICK_R * 2 + 24 - size) / 2}px + ${inset('bottom')})`;
    }
  }

  // --- the stick: it centres wherever the thumb lands in its zone, and goes back to rest when let go
  let stickId = null, cx = 0, cy = 0;
  function placeAt(el, size, x, y, zone) {
    const r = zone.getBoundingClientRect();
    el.style.left = `${x - r.left - size / 2}px`;
    el.style.top = `${y - r.top - size / 2}px`;
    el.style.right = el.style.bottom = '';
  }
  function stickDown(e) {
    if (stickId !== null) return;
    stickId = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    cx = e.clientX; cy = e.clientY;
    placeAt(base, STICK_R * 2 + 24, cx, cy, e.currentTarget);
    stickMove(e);
  }
  function stickMove(e) {
    if (e.pointerId !== stickId) return;
    let dx = e.clientX - cx, dy = e.clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > STICK_R) { dx *= STICK_R / len; dy *= STICK_R / len; }
    placeAt(knob, 58, cx + dx, cy + dy, e.currentTarget);
    const dead = (v) => (Math.abs(v) < 0.15 ? 0 : v);
    input.touch.x = dead(dx / STICK_R);
    input.touch.y = dead(-dy / STICK_R); // up the screen is forwards
  }
  function stickUp(e) {
    if (e.pointerId !== stickId) return;
    stickId = null;
    input.touch.x = input.touch.y = 0;
    restStick();
  }

  // --- fire: anywhere in its zone, held to keep firing; a fresh press also starts a game from the title
  const firing = new Set();
  function fireDown(e) {
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!firing.size) pending.push('start');
    firing.add(e.pointerId);
    input.touch.fire = true;
    fireRing.classList.add('down');
  }
  function fireUp(e) {
    firing.delete(e.pointerId);
    input.touch.fire = firing.size > 0;
    fireRing.classList.toggle('down', input.touch.fire);
  }

  const zoneHandlers = (zone) => {
    zone.addEventListener('pointerdown', (e) => ((zone === zoneA) !== flipped ? stickDown(e) : fireDown(e)));
    zone.addEventListener('pointermove', (e) => { if ((zone === zoneA) !== flipped) stickMove(e); });
    for (const ev of ['pointerup', 'pointercancel']) zone.addEventListener(ev, (e) => ((zone === zoneA) !== flipped ? stickUp(e) : fireUp(e)));
  };
  zoneHandlers(zoneA);
  zoneHandlers(zoneB);
  const tapButton = (btn, action) => btn.addEventListener('pointerdown', (e) => { e.preventDefault(); pending.push(typeof action === 'function' ? action() : action); });
  tapButton(missileBtn, 'missile');
  const yesBtn = $('.yes');
  tapButton(yesBtn, 'yes');
  tapButton($('.no'), 'no');
  // initials entry: ▲/▼ change a letter, tapping a letter selects it, OK finishes
  const entryBox = $('.entry'), letterEls = [...root.querySelectorAll?.('.entry .letter') ?? []];
  for (const b of root.querySelectorAll?.('.entry button[data-k]') ?? []) b.addEventListener('pointerdown', (e) => { e.preventDefault(); onEntry?.(+b.dataset.k, +b.dataset.d); });
  letterEls.forEach((el, k) => el.addEventListener('pointerdown', () => onEntry?.(k, 0)));
  $('.ok').addEventListener('pointerdown', (e) => { e.preventDefault(); onEntry?.(3, 0); });
  // the first tap: a real click on a real button, which is what iOS reliably unlocks audio from (audio.js
  // listens for it). Shown once at most, so a device that never unlocks can still play.
  const beginBtn = $('.begin');
  let begun = false;
  beginBtn.addEventListener('click', () => { begun = true; });
  const fullBtn = $('.full');
  if (onFullscreen) fullBtn.addEventListener('click', onFullscreen); // a click: browsers only allow fullscreen from one
  else fullBtn.style.display = 'none';
  let menuOpen = false;
  tapButton(menuBtn, () => (menuOpen ? 'back' : 'pause'));

  // stop Safari zooming or scrolling the page itself; the game does its own pinch zoom
  for (const ev of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(ev, (e) => e.preventDefault());
  document.addEventListener('touchmove', (e) => { if (!e.target.closest?.('#menu-dom .list')) e.preventDefault(); }, { passive: false }); // the menu list scrolls

  function releaseAll() {
    stickId = null; firing.clear();
    input.touch.x = input.touch.y = 0; input.touch.fire = false;
    fireRing.classList.remove('down');
    restStick();
  }

  const coarse = globalThis.matchMedia?.('(pointer: coarse)').matches && !globalThis.matchMedia?.('(any-pointer: fine)').matches;
  wanted = !!coarse;
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') wanted = true; }, { capture: true });
  layout();

  return {
    get enabled() { return wanted; },
    get flipped() { return flipped; },
    flip() {
      flipped = !flipped;
      localStorage.setItem(FLIP_KEY, flipped ? 'on' : 'off');
      releaseAll();
      layout();
    },
    // once per frame: what to show, from the game's state
    update({ xr, menu, playing, missiles, prompting, entering = false, entry = null, offering = false, victory = false, audioOn = true }) {
      const show = wanted && !xr;
      if (show !== shown) {
        shown = show;
        root.classList.toggle('on', show);
        const help = document.getElementById('help'); // keyboard help means nothing here, and sits under the stick
        if (help) help.style.display = show ? 'none' : '';
        if (!show) releaseAll();
      }
      if (!show) return;
      menuOpen = menu;
      menuBtn.textContent = menu ? 'BACK' : 'MENU';
      // the controls step aside while the menu is up, so taps reach it
      if (audioOn || playing) begun = true; // unlocked some other way, or started with a controller
      const begin = !begun && !menu;
      beginBtn.style.display = begin ? 'block' : 'none';
      const controls = !begin && !menu && !prompting && !entering;
      entryBox.style.display = entry && !menu ? 'flex' : 'none';
      if (entry) letterEls.forEach((el, k) => { el.textContent = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[entry.letters[k]]; el.classList.toggle('on', entry.pos === k); });
      zoneA.style.display = zoneB.style.display = controls ? '' : 'none';
      if (!controls && (stickId !== null || firing.size)) releaseAll();
      missileBtn.style.display = controls && playing && missiles > 0 ? 'block' : 'none';
      missileBtn.textContent = `MSL ${missiles}`;
      yesBtn.textContent = offering ? (victory ? 'KEEP PLAYING' : 'CONTINUE') : 'PLAY AGAIN';
      prompt.style.display = prompting && !menu ? 'flex' : 'none';
      prompt.style.pointerEvents = prompting ? 'auto' : 'none';
    },
    flush(input) {
      for (const a of pending) input.actions.add(a);
      pending = [];
    },
  };
}
