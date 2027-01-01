// All distances in metres. Origin is the player's feet (WebXR 'local-floor'); -z is forward.
const params = new URLSearchParams(globalThis.location?.search ?? '');
const num = (key, fallback) => (params.has(key) ? parseFloat(params.get(key)) : fallback);

// Starting layouts. Adjustments made in-game are saved per mode in localStorage (R resets).
export const PROFILES = {
  desktop: { distance: 0.8, height: 0.9, tilt: 25 }, // height = near edge above the floor
  vr: { distance: 1.2, below: 0.8, tilt: 14.5, size: 1 }, // below = near edge under your eyes; far end ends ~eye height
};

// VR playfield sizes: everything is enlarged this many times around your eyes, so it fills the same part of your
// view but looks that much bigger and further away. (10 and 34 times were tried: no different to look at from 3.)
export const SIZES = [1, 3];

export const FIELD = {
  width: num('width', 2.0),   // playfield width
  length: num('length', 3.2), // how far it runs away from you
};

export const opts = {
  eyeHeight: num('eyeh', 1.55), // desktop camera height
  eye: num('eye', 2048),        // stereo-bench pixels per eye (square)
  fbScale: num('fbscale', 1),   // WebXR framebuffer scale factor
  budgetMs: 10,                 // 100 fps floor
  startWave: Math.max(1, num('wave', 1) | 0), // playtesting: ?wave=4 starts at wave 4 (a bonus stage)
  god: params.has('god'),
  gallery: params.has('ships'),               // ?ships shows every enemy design up close                     // playtesting: ?god=1 makes you invincible
};
