import * as THREE from 'three';
import { PROFILES, SIZES, FIELD, opts } from './config.js';

// Where the playfield sits. Desktop and VR keep separate, saved layouts. In VR the layout is relative to
// your eyes, measured when you enter VR or recenter, so it works seated or standing. The `stage` group
// is re-anchored to your head position and facing on recenter; the playfield and anything that should
// move with it live inside the stage.
const KEY = 'neonSwarmView';

export function createView({ renderer, scene, camera, playfield, field }) {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  const prof = { desktop: { ...PROFILES.desktop, ...saved.desktop }, vr: { ...PROFILES.vr, ...saved.vr } };
  if (!SIZES.includes(prof.vr.size)) prof.vr.size = SIZES.at(-1); // saved when there were bigger ones
  const stage = new THREE.Group();
  scene.add(stage);
  stage.add(playfield.group);

  let eyeY = opts.eyeHeight;
  let recenterPending = false;
  const q = new THREE.Quaternion(), f = new THREE.Vector3();
  const mode = () => (renderer.xr.isPresenting ? 'vr' : 'desktop');
  const save = () => localStorage.setItem(KEY, JSON.stringify(prof));

  // Place the playfield from a properly tracked head pose. The first poses of a session can come before
  // tracking has settled (visionOS has put the playfield behind the player that way), so wait a moment
  // and skip poses marked as estimated. If the headset later moves its origin (a 'reset' event, e.g.
  // after tracking was lost), place it again.
  let settle = 0;
  renderer.xr.addEventListener('sessionstart', () => {
    recenterPending = true;
    settle = 0.4;
    const space = renderer.xr.getReferenceSpace();
    space?.addEventListener?.('reset', () => { recenterPending = true; settle = 0.2; });
  });
  renderer.xr.addEventListener('sessionend', () => {
    stage.position.set(0, 0, 0);
    stage.rotation.set(0, 0, 0);
    eyeY = opts.eyeHeight;
    place(); // back to the desktop layout before the camera is aimed at it
  });

  function place(jolt) {
    const pr = prof[mode()];
    field.distance = pr.distance;
    field.tilt = pr.tilt;
    field.height = mode() === 'vr' ? eyeY - pr.below : pr.height;
    field.scale = mode() === 'vr' ? pr.size : 1; // without two eyes it would look the same at any size
    field.eyeY = eyeY;
    playfield.apply(jolt);
  }

  const head = new THREE.Object3D(); // the player's head in world space, either mode
  head.position.set(0, eyeY, 0);

  return {
    stage,
    head,
    get mode() { return mode(); },
    get eyeY() { return eyeY; },
    recenter() { recenterPending = true; },

    // once per frame, before game update
    update(frame, jolt) {
      if (renderer.xr.isPresenting) {
        const pose = frame?.getViewerPose(renderer.xr.getReferenceSpace());
        if (pose) {
          const { position: p, orientation: o } = pose.transform;
          head.position.set(p.x, p.y, p.z);
          head.quaternion.set(o.x, o.y, o.z, o.w);
          settle -= 1 / 90;
          if (recenterPending && settle <= 0 && (!pose.emulatedPosition || settle < -1.5)) { // after 2 s, take what we have
            recenterPending = false;
            eyeY = p.y;
            f.set(0, 0, -1).applyQuaternion(q.set(o.x, o.y, o.z, o.w));
            stage.position.set(p.x, 0, p.z);
            stage.rotation.y = Math.atan2(-f.x, -f.z);
          }
        }
      } else {
        head.position.copy(camera.position);
        head.quaternion.copy(camera.quaternion);
      }
      head.updateMatrixWorld();
      stage.updateMatrixWorld();

      place(jolt);
    },

    adjust(action) {
      const pr = prof[mode()];
      const vr = mode() === 'vr';
      const step = { heightUp: 0.05, heightDown: -0.05 }[action];
      if (step) { if (vr) pr.below = Math.max(-0.5, pr.below - step); else pr.height = Math.max(0.2, pr.height + step); }
      if (action === 'tiltUp') pr.tilt = Math.min(60, pr.tilt + 2.5);
      if (action === 'tiltDown') pr.tilt = Math.max(-10, pr.tilt - 2.5);
      if (action === 'farther') pr.distance = Math.min(4, pr.distance + 0.1);
      if (action === 'nearer') pr.distance = Math.max(0.3, pr.distance - 0.1);
      const size = { bigger: 1, smaller: -1 }[action];
      if (size && vr) pr.size = SIZES[Math.min(SIZES.length - 1, Math.max(0, SIZES.indexOf(pr.size) + size))];
      if (action === 'reset') Object.assign(pr, PROFILES[mode()]);
      save();
    },

    // the menu's values: height is how far below the eyes in VR, height off the floor on desktop
    get layout() {
      const pr = prof[mode()], k = field.scale, m = (x, digits) => `${(x * k).toFixed(digits)} m`;
      return {
        size: `${Math.round(FIELD.width * k)} x ${Math.round(FIELD.length * k)} m`,
        height: mode() === 'vr' ? `${m(pr.below, 2)} below eyes` : m(pr.height, 2),
        distance: m(pr.distance, 1),
        tilt: `${pr.tilt}°`,
      };
    },
    describe() {
      const pr = prof[mode()];
      const h = mode() === 'vr' ? `${pr.below.toFixed(2)} m below eyes` : `${pr.height.toFixed(2)} m high`;
      return `near edge ${pr.distance.toFixed(1)} m away, ${h}, tilt ${pr.tilt}°`;
    },
  };
}
