import * as THREE from 'three';

// Playing with your hands in VR, for when there's no controller. Every pinch on Vision Pro (look and pinch)
// arrives as a WebXR 'transient-pointer' input source, which exists only while the pinch is held. Its
// target ray starts at your eyes, pointing where you looked; its grip space follows your hand.
//   - pinch on a menu row or button: presses it (onPress gets the ray, and returns true if it hit something)
//   - any other pinch: fires for as long as you hold it, and the ship follows your hand left and right,
//     like dragging on a trackpad (it moves from where it is, so you can pinch anywhere)
// Controllers that report select events (other headsets) work the same way.
const GAIN = 3; // ship movement per metre of hand movement, in playfield units
const GAIN_V = 1.5; // forwards and back: there's only 0.3 m of room, so it's less sensitive

// toField(world) gives { u, v } on the playfield; player() the ship's { u, v }; limit { u, vMin, vMax }
export function createHands({ renderer, toField, player, limit, onPress, onPoint }) {
  const held = new Map(); // inputSource -> { ui, missile, hand0, ship0 }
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
  function handAt(frame, source) {
    const pose = frame?.getPose(source.gripSpace ?? source.targetRaySpace, renderer.xr.getReferenceSpace());
    if (!pose) return null;
    return toField(p.set(pose.transform.position.x, pose.transform.position.y, pose.transform.position.z));
  }

  renderer.xr.addEventListener('sessionstart', () => {
    session = renderer.xr.getSession();
    held.clear();
    session.addEventListener('selectstart', (e) => {
      const r = rayFrom(e.frame, e.inputSource);
      if (r && onPress(r)) { held.set(e.inputSource, { ui: true }); return; }
      // a pinch while the other hand is already steering fires a homing missile
      if ([...held.values()].some((h) => !h.ui && !h.missile)) { held.set(e.inputSource, { ui: true, missile: true }); pending.push('missile'); return; }
      held.set(e.inputSource, { ui: false, hand0: handAt(e.frame, e.inputSource), ship0: { ...player() } });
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
      input.hand.u = input.hand.v = null;
      for (const [source, h] of held) {
        if (h.missile) continue;
        if (h.ui) { // a held pinch that started on the menu: keep highlighting what it points at
          const r = rayFrom(frame, source);
          if (r) onPoint?.(r);
          continue;
        }
        const at = handAt(frame, source);
        if (!at) continue;
        if (!h.hand0) { h.hand0 = { ...at }; h.ship0 = { ...player() }; }
        input.hand.pinch = true;
        // past an edge, drag the anchor along, so moving back responds straight away
        let tu = h.ship0.u + (at.u - h.hand0.u) * GAIN;
        if (Math.abs(tu) > limit.u) { const over = tu - Math.sign(tu) * limit.u; h.hand0.u += over / GAIN; tu -= over; }
        let tv = h.ship0.v + (at.v - h.hand0.v) * GAIN_V;
        const cv = Math.min(limit.vMax, Math.max(limit.vMin, tv));
        if (cv !== tv) { h.hand0.v += (tv - cv) / GAIN_V; tv = cv; }
        input.hand.u = tu;
        input.hand.v = tv;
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
