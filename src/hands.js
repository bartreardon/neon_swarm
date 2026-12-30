import * as THREE from 'three';

// Playing with your hands in VR, for when there's no controller. Every pinch on Vision Pro (look and pinch)
// arrives as a WebXR 'transient-pointer' input source, which exists only while the pinch is held. Its
// target ray starts at your eyes, pointing where you looked; its grip space follows your hand.
//   - pinch on a menu row or button: presses it (onPress gets the ray, and returns true if it hit something)
//   - any other pinch: fires for as long as you hold it, and the ship follows your hand left and right,
//     like dragging on a trackpad (it moves from where it is, so you can pinch anywhere)
// Controllers that report select events (other headsets) work the same way.
const GAIN = 3; // ship movement per metre of hand movement, in playfield units

export function createHands({ renderer, toFieldU, playerU, limit, onPress, onPoint }) {
  const held = new Map(); // inputSource -> { ui, handU0, shipU0 }
  const ray = new THREE.Ray(), m = new THREE.Matrix4(), p = new THREE.Vector3();
  let session = null, pending = [];

  function rayFrom(frame, source) {
    const pose = frame?.getPose(source.targetRaySpace, renderer.xr.getReferenceSpace());
    if (!pose) return null;
    m.fromArray(pose.transform.matrix);
    ray.origin.setFromMatrixPosition(m);
    ray.direction.set(0, 0, -1).transformDirection(m);
    return ray;
  }
  function handU(frame, source) {
    const pose = frame?.getPose(source.gripSpace ?? source.targetRaySpace, renderer.xr.getReferenceSpace());
    if (!pose) return null;
    return toFieldU(p.set(pose.transform.position.x, pose.transform.position.y, pose.transform.position.z));
  }

  renderer.xr.addEventListener('sessionstart', () => {
    session = renderer.xr.getSession();
    held.clear();
    session.addEventListener('selectstart', (e) => {
      const r = rayFrom(e.frame, e.inputSource);
      if (r && onPress(r)) { held.set(e.inputSource, { ui: true }); return; }
      // a pinch while the other hand is already steering fires a homing missile
      if ([...held.values()].some((h) => !h.ui && !h.missile)) { held.set(e.inputSource, { ui: true, missile: true }); pending.push('missile'); return; }
      held.set(e.inputSource, { ui: false, handU0: handU(e.frame, e.inputSource), shipU0: playerU() });
      pending.push('start', 'yes'); // starts a game from the title screen, or answers yes to play again
    });
    const release = (e) => held.delete(e.inputSource);
    session.addEventListener('selectend', release);
    session.addEventListener('inputsourceschange', (e) => { for (const s of e.removed) held.delete(s); });
  });
  renderer.xr.addEventListener('sessionend', () => { session = null; held.clear(); });

  return {
    // call before input.update(); fills in input.hand
    update(frame, input) {
      input.hand.pinch = false;
      input.hand.u = null;
      for (const [source, h] of held) {
        if (h.missile) continue;
        if (h.ui) { // a held pinch that started on the menu: keep highlighting what it points at
          const r = rayFrom(frame, source);
          if (r) onPoint?.(r);
          continue;
        }
        const u = handU(frame, source);
        if (u == null) continue;
        if (h.handU0 == null) { h.handU0 = u; h.shipU0 = playerU(); }
        input.hand.pinch = true;
        let target = h.shipU0 + (u - h.handU0) * GAIN;
        // past the edge, drag the anchor along, so moving back responds straight away
        if (Math.abs(target) > limit) { const over = target - Math.sign(target) * limit; h.handU0 += over / GAIN; target -= over; }
        input.hand.u = target;
        break; // one hand steers
      }
    },
    // call after input.update(): actions from pinches (input.update clears the set)
    flush(input) {
      for (const a of pending) input.actions.add(a);
      pending = [];
    },
    get active() { return held.size > 0; },
  };
}
