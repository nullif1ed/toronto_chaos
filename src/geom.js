import * as THREE from '../vendor/three.module.min.js';

// Smooth body through cross sections [z, halfWidth, yBottom, yTop, squareness]
export function loft(sections, n = 24) {
  const pos = [], idx = [];
  for (const [z, hw, y0, y1, p = 3] of sections) {
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(hw * Math.sign(c) * Math.abs(c) ** (2 / p), (y0 + y1) / 2 + (y1 - y0) / 2 * Math.sign(s) * Math.abs(s) ** (2 / p), z);
    }
  }
  for (let k = 0; k < sections.length - 1; k++) for (let i = 0; i < n; i++) {
    const a = k * n + i, b = k * n + (i + 1) % n;
    idx.push(a, b, b + n, a, b + n, a + n);
  }
  for (const [k, flip] of [[0, true], [sections.length - 1, false]]) {
    const [z, , y0, y1] = sections[k], c = pos.length / 3;
    pos.push(0, (y0 + y1) / 2, z);
    for (let i = 0; i < n; i++) { const a = k * n + i, b = k * n + (i + 1) % n; flip ? idx.push(c, b, a) : idx.push(c, a, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Concatenate geometries (positions and normals, optional uv)
export function merge(geos) {
  const pos = [], nrm = [], uv = [];
  for (const g of geos) {
    const n = g.index ? g.toNonIndexed() : g;
    for (const v of n.attributes.position.array) pos.push(v);
    for (const v of n.attributes.normal.array) nrm.push(v);
    const u = n.attributes.uv;
    for (let i = 0; i < n.attributes.position.count; i++) uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return out;
}

// Merge the meshes inside every group by material, to keep draw calls low
export function optimize(root) {
  for (const child of [...root.children]) if (!child.isMesh) optimize(child);
  const byMat = new Map();
  for (const m of [...root.children]) {
    if (!m.isMesh || m.children.length) continue;
    if (!byMat.has(m.material)) byMat.set(m.material, []);
    byMat.get(m.material).push(m);
  }
  for (const [material, meshes] of byMat) {
    if (meshes.length < 2) continue;
    const geo = merge(meshes.map(m => { m.updateMatrix(); return m.geometry.clone().applyMatrix4(m.matrix); }));
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = mesh.receiveShadow = true;
    for (const m of meshes) root.remove(m);
    root.add(mesh);
  }
}
