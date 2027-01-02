// Bending and tearing vehicle meshes.
import * as THREE from '../vendor/three.module.min.js';

const V = THREE.Vector3;
const p = new V(), n = new V();

// A copy of some triangles of a geometry, transformed by `matrix`
function subset(geo, list, matrix) {
  const used = new Map(), index = list.map(v => { if (!used.has(v)) used.set(v, used.size); return used.get(v); });
  const out = new THREE.BufferGeometry(), normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
  for (const [name, attr] of Object.entries(geo.attributes)) {
    const size = attr.itemSize, data = new Float32Array(used.size * size);
    for (const [from, to] of used) {
      for (let k = 0; k < size; k++) data[to * size + k] = attr.getComponent(from, k);
      if (name === 'position') p.fromArray(data, to * size).applyMatrix4(matrix).toArray(data, to * size);
      if (name === 'normal') n.fromArray(data, to * size).applyMatrix3(normalMatrix).normalize().toArray(data, to * size);
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  out.setIndex(index);
  return out;
}

const indices = geo => geo.index ? geo.index.array : Array.from({ length: geo.attributes.position.count }, (_, i) => i);

// Cut the part of `node`'s own meshes that satisfies `test` (a point in root
// coordinates) out into a new object. Returns null if there is too little of it.
export function carve(root, node, test) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const piece = new THREE.Group(), box = new THREE.Box3();
  for (const mesh of node.isMesh ? [node] : node.children.filter(c => c.isMesh)) {
    const geo = mesh.geometry, idx = indices(geo), pos = geo.attributes.position;
    const toRoot = inverse.clone().multiply(mesh.matrixWorld), keep = [], cut = [];
    for (let t = 0; t < idx.length; t += 3) {
      p.set(0, 0, 0);
      for (let k = 0; k < 3; k++) p.add(n.fromBufferAttribute(pos, idx[t + k]));
      p.divideScalar(3).applyMatrix4(toRoot);
      (test(p) ? cut : keep).push(idx[t], idx[t + 1], idx[t + 2]);
    }
    if (cut.length < 12) continue;
    // pieces are added under `node`, so express the triangles in its coordinates
    mesh.updateMatrix();
    const part = new THREE.Mesh(subset(geo, cut, mesh === node ? new THREE.Matrix4() : mesh.matrix), mesh.material);
    part.castShadow = true;
    piece.add(part);
    const rest = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(geo.attributes)) rest.setAttribute(name, attr);
    rest.setIndex(keep);
    mesh.geometry = rest;
    part.geometry.computeBoundingBox(); box.union(part.geometry.boundingBox);
  }
  if (!piece.children.length) return null;
  // pivot about its own middle so it tumbles properly
  const centre = box.getCenter(new V());
  for (const m of piece.children) { m.geometry.translate(-centre.x, -centre.y, -centre.z); m.geometry.computeBoundingBox(); }
  piece.position.copy(centre);
  node.add(piece);
  return piece;
}

// Deterministic noise by position, so vertices that share a place move together
const jitter = (x, y, z) => { const s = Math.sin(Math.round(x * 20) * 12.9898 + Math.round(y * 20) * 78.233 + Math.round(z * 20) * 37.719) * 43758.5453; return s - Math.floor(s); };

// Push the sheet metal within `radius` of a world point inward along `dir`.
export function crumple(object, point, dir, radius, depth) {
  object.updateMatrixWorld(true);
  object.traverse(mesh => {
    if (!mesh.isMesh) return;
    const inverse = mesh.matrixWorld.clone().invert();
    const local = point.clone().applyMatrix4(inverse), push = dir.clone().transformDirection(inverse);
    mesh.geometry.computeBoundingSphere();
    const sphere = mesh.geometry.boundingSphere;
    if (sphere.center.distanceTo(local) > sphere.radius + radius) return;
    if (!mesh.userData.own) { mesh.geometry = subset(mesh.geometry, Array.from(indices(mesh.geometry)), new THREE.Matrix4()); mesh.userData.own = true; }
    const pos = mesh.geometry.attributes.position;
    let moved = false;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      const d = p.distanceTo(local);
      if (d >= radius) continue;
      const j = jitter(p.x, p.y, p.z), f = (1 - d / radius) ** 1.4 * depth;
      p.addScaledVector(push, f * (0.5 + j));
      p.y += (j - 0.5) * f * 0.9;
      p.x += (jitter(p.z, p.x, p.y) - 0.5) * f * 0.7;
      pos.setXYZ(i, p.x, p.y, p.z);
      moved = true;
    }
    if (moved) { pos.needsUpdate = true; mesh.geometry.computeVertexNormals(); mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere(); }
  });
}
