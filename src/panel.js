import * as THREE from 'three';

// A flat in-world text panel backed by a 2D canvas. Draw on ctx, then call refresh().
export function createPanel(pxW, pxH, metresW, metresH) {
  const canvas = document.createElement('canvas');
  canvas.width = pxW;
  canvas.height = pxH;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(metresW, metresH),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, fog: false }),
  );
  return { mesh, canvas, ctx: canvas.getContext('2d'), refresh: () => { texture.needsUpdate = true; } };
}
