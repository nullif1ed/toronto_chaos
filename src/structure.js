// What holds a building up, and what is inside it. Steel and concrete buildings stand on
// a frame of columns around a core, and their walls are only cladding. Brick and timber
// buildings carry their load on the walls, helped by a few posts. The frame and rooms
// are built the first time a building is opened up.
import * as THREE from '../vendor/three.module.min.js';
import { clamp, inPoly, closest, signedArea } from './util.js';
import { MATERIALS } from './materials.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const PAINT = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.1 });
const STYLE = {
  steel: { size: 0.5, column: 0x7a3b2c, beam: 0x8a4433 },
  concrete: { size: 0.65, column: 0xa7a299, beam: 0x97928a },
  brick: { size: 0.28, column: 0x6e5137, beam: 0x80603f },
  wood: { size: 0.22, column: 0xa57c4e, beam: 0x93703f },
};
const seeded = n => () => (n = (n * 48271) % 2147483647) / 2147483647;
const o = new THREE.Object3D(), colour = new THREE.Color();

export const framed = b => b.mat === 'steel' || b.mat === 'concrete';

const contains = (b, x, z) => inPoly(x, z, b.p) && !b.holes.some(h => inPoly(x, z, h));
const clearance = (b, x, z) => Math.min(...b.edges.map(e => { const [qx, qz] = closest(x, z, e.a, e.b); return Math.hypot(qx - x, qz - z); }));

// Area centroid: where the weight of the floors above acts
function centreOfMass(p) {
  let a = 0, x = 0, z = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const f = p[j][0] * p[i][1] - p[i][0] * p[j][1];
    a += f; x += (p[j][0] + p[i][0]) * f; z += (p[j][1] + p[i][1]) * f;
  }
  return a ? [x / (3 * a), z / (3 * a)] : p[0];
}

// The grid follows the longest wall, as real column grids do.
function gridAxes(b) {
  const e = b.edges.reduce((m, q) => q.len > m.len ? q : m);
  return [(e.b[0] - e.a[0]) / e.len, (e.b[1] - e.a[1]) / e.len];
}

export function makeFrame(b) {
  const area = Math.abs(signedArea(b.p)), [ux, uz] = gridAxes(b), [mx, mz] = centreOfMass(b.p);
  const supports = [], beams = [], core = [];
  const add = s => (supports.push(s), supports.length - 1);
  const heavy = framed(b);
  // a concrete service core with the lifts and stairs
  let half = 0;
  if (heavy && b.floors >= 4 && area > 250) {
    half = clamp(Math.sqrt(area) * 0.16, 2.5, 9);
    const at = (s, t) => [mx + ux * s - uz * t, mz + uz * s + ux * t];
    if ([[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([s, t]) => { const p = at(s * (half + 1), t * (half + 1)); return contains(b, p[0], p[1]); }))
      for (const [s, t, turn] of [[0, -1, 0], [1, 0, 1], [0, 1, 0], [-1, 0, 1]]) {
        const [x, z] = at(s * half, t * half);
        core.push(add({ x, z, cap: Math.max(2, half / 2), r: 0.8, kind: 'core', turn, len: half * 2 }));
      }
    else half = 0;
  }
  // interior columns on a regular grid
  const spacing = heavy ? clamp(Math.sqrt(area) / 6, 7, 11) : 6, cells = new Map();
  const reach = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / spacing + 1 | 0;
  for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
    const s = (i + 0.5) * spacing, t = (j + 0.5) * spacing;
    const x = mx + ux * s - uz * t, z = mz + uz * s + ux * t;
    if (half && Math.abs(s) < half + 1.5 && Math.abs(t) < half + 1.5) continue;
    if (!contains(b, x, z) || clearance(b, x, z) < 2.2) continue;
    cells.set(`${i},${j}`, add({ x, z, cap: heavy ? 1 : 0.6, r: STYLE[b.mat].size / 2, kind: 'column' }));
  }
  for (const [key, from] of cells) {
    const [i, j] = key.split(',').map(Number);
    for (const next of [`${i + 1},${j}`, `${i},${j + 1}`]) if (cells.has(next)) beams.push([from, cells.get(next)]);
  }
  if (heavy) {
    // columns just inside the facade, one at each corner and about every two window bays
    for (const e of b.edges) {
      const n = Math.max(1, Math.round(e.len / 8)), line = [];
      for (let k = 0; k <= n; k++) {
        const t = k / n, x = e.a[0] + (e.b[0] - e.a[0]) * t - e.nx * 0.5, z = e.a[1] + (e.b[1] - e.a[1]) * t - e.nz * 0.5;
        let i = supports.findIndex(s => Math.abs(s.x - x) < 1.5 && Math.abs(s.z - z) < 1.5 && s.kind !== 'core');
        if (i < 0) i = add({ x, z, cap: 1, r: STYLE[b.mat].size / 2, kind: 'column' });
        line.push(i);
      }
      for (let k = 1; k < line.length; k++) if (line[k] !== line[k - 1]) beams.push([line[k - 1], line[k]]);
    }
  } else {
    // each wall bay is a support: it stands or falls with the wall itself
    for (const e of b.edges) for (let s = 0; s < e.n; s++) {
      const t = (s + 0.5) / e.n;
      add({ x: e.a[0] + (e.b[0] - e.a[0]) * t, z: e.a[1] + (e.b[1] - e.a[1]) * t, cap: 1, r: 0.2, kind: 'wall', panel: e.first + s });
    }
  }
  const hp = new Float32Array(supports.length * b.floors);
  supports.forEach((s, i) => { for (let f = 0; f < b.floors; f++) hp[f * supports.length + i] = MATERIALS[b.mat].hp * (s.kind === 'core' ? 4 : 2); });
  return { supports, beams, hp, axes: [ux, uz], com: [mx, mz], size: Math.sqrt(area) / 2 || 1, mesh: null, items: [] };
}

export const standing = (b, f, i) => {
  const s = b.frame.supports[i];
  return s.kind === 'wall' ? b.hp[f * b.segs + s.panel] > 0 : b.frame.hp[f * b.frame.supports.length + i] > 0;
};

// Convex hull (monotone chain), anticlockwise in (x, z)
function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = list => { const h = []; for (const q of list) { while (h.length > 1 && cross(h.at(-2), h.at(-1), q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  return [...half(p), ...half([...p].reverse())];
}

// Can floor f still carry what is above it?
//   null            yes
//   { crush: true } too little strength left: it pancakes
//   { tip }         the weight now hangs outside what remains, so the top rotates
//                   about the edge of the surviving supports
export function stability(b, f) {
  const fr = b.frame, [cx, cz] = fr.com;
  let total = 0, left = 0, x = 0, z = 0, ax = 0, az = 0;
  const points = [];
  fr.supports.forEach((s, i) => {
    total += s.cap; ax += s.x * s.cap; az += s.z * s.cap;
    if (!standing(b, f, i)) return;
    left += s.cap; x += s.x * s.cap; z += s.z * s.cap;
    // a core wall has width of its own
    if (s.kind === 'core') { const [ux, uz] = fr.axes, dx = (s.turn ? -uz : ux) * s.len / 2, dz = (s.turn ? ux : uz) * s.len / 2; points.push([s.x - dx, s.z - dz], [s.x + dx, s.z + dz]); }
    else points.push([s.x, s.z]);
  });
  const ratio = left / total;
  if (ratio > 0.78) return null;
  if (ratio < 0.3) return { crush: true };
  // which way the support has been lost
  let dx = ax / total - x / left, dz = az / total - z / left;
  const drift = Math.hypot(dx, dz) / fr.size;
  if (drift < 0.16) return ratio < 0.45 ? { crush: true } : null;
  const h = hull(points);
  if (h.length < 3) return { crush: true };
  // the hull edge the weight has gone farthest over (or comes closest to)
  let best = -Infinity, pivot = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], c = h[(i + 1) % h.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    const nx = (c[1] - a[1]) / len, nz = -(c[0] - a[0]) / len; // outward for an anticlockwise hull
    const over = (cx - a[0]) * nx + (cz - a[1]) * nz;
    // only edges on the side that lost its support can be the hinge
    if (nx * dx + nz * dz > 0 && over > best) { best = over; pivot = { x: cx - nx * over, z: cz - nz * over, dx: nx, dz: nz }; }
  }
  // columns near the edge are overloaded well before the weight is fully outside them
  if (!pivot || best < -fr.size * 0.22) return ratio < 0.45 ? { crush: true } : null;
  return { tip: { ...pivot, over: Math.max(best, fr.size * 0.08) } };
}

// ---------- what you can see ----------
function place(x, y, z, yaw, sx, sy, sz, rx = 0, rz = 0) {
  o.position.set(x, y, z); o.rotation.set(rx, yaw, rz, 'YXZ'); o.scale.set(sx, sy, sz); o.updateMatrix();
  return o.matrix;
}

// Every box inside the building: { f, c, m } plus what it belongs to
export function furnish(b) {
  const fr = b.frame, style = STYLE[b.mat], items = [], [ux, uz] = fr.axes, yaw = Math.atan2(-uz, ux);
  const item = (f, c, m, tag = {}) => items.push({ f, c, m: m.clone(), ...tag });
  const rand = seeded(Math.abs(Math.round(b.cx * 97 + b.cz * 13)) + 7);
  const area = Math.abs(signedArea(b.p));
  const homes = b.mat === 'wood' || b.mat === 'brick';
  // room for furniture: points well inside the walls and clear of the supports
  const spots = [];
  for (let k = 0; k < 300 && spots.length < clamp(area / 28, 2, 28); k++) {
    const x = b.x0 + rand() * (b.x1 - b.x0), z = b.z0 + rand() * (b.z1 - b.z0);
    if (contains(b, x, z) && clearance(b, x, z) > 1.4 && !fr.supports.some(s => Math.hypot(s.x - x, s.z - z) < (s.kind === 'core' ? s.len * 0.75 : 1.4)) && !spots.some(s => Math.hypot(s[0] - x, s[1] - z) < 2.6)) spots.push([x, z, rand()]);
  }
  const floors = Math.min(b.floors, 90);
  for (let f = 0; f < floors; f++) {
    const y = b.base + f * b.fh, top = y + b.fh - 0.15;
    fr.supports.forEach((s, i) => {
      if (s.kind === 'wall') return;
      if (s.kind === 'core') {
        const turn = s.turn ? yaw + Math.PI / 2 : yaw;
        item(f, 0xb4afa5, place(s.x, y + b.fh / 2, s.z, turn, s.len + 0.35, b.fh, 0.35), { support: i });
        if (i % 2 === 0) item(f, 0x4a4e54, place(s.x, y + 1.2, s.z, turn, 1.6, 2.3, 0.45), { support: i }); // lift or stair door
        return;
      }
      item(f, style.column, place(s.x, y + b.fh / 2, s.z, yaw, style.size, b.fh, style.size), { support: i });
      if (b.mat === 'steel') item(f, style.column, place(s.x, y + b.fh / 2, s.z, yaw, style.size * 1.8, b.fh, 0.1), { support: i }); // flange
    });
    for (const [i, j] of fr.beams) {
      const a = fr.supports[i], c = fr.supports[j], len = Math.hypot(c.x - a.x, c.z - a.z);
      item(f, style.beam, place((a.x + c.x) / 2, top - 0.25, (a.z + c.z) / 2, Math.atan2(-(c.z - a.z), c.x - a.x), len, 0.45, 0.24), { beam: [i, j], len });
    }
    for (const [x, z, r] of spots) {
      const turn = yaw + Math.floor(r * 4 + f) * Math.PI / 2, kind = (r * 5 + f) % 5 | 0;
      const at = (dx, dz) => [x + Math.cos(turn) * dx + Math.sin(turn) * dz, z - Math.sin(turn) * dx + Math.cos(turn) * dz];
      const put = (c, dx, h, dz, w, t, d) => { const [px, pz] = at(dx, dz); item(f, c, place(px, y + h, pz, turn, w, t, d), { loose: true }); };
      if (kind === 0) put(homes ? 0xd8d2c4 : 0x9aa3ad, 0, b.fh / 2 - 0.2, 0, 3.2, b.fh - 0.5, 0.14); // partition
      else if (kind === 1) { put(homes ? 0x8c4a3c : 0x35506b, 0, 0.35, 0, 2, 0.5, 0.8); put(homes ? 0x8c4a3c : 0x35506b, 0, 0.75, -0.35, 2, 0.6, 0.2); } // sofa
      else if (kind === 2) { put(0x6a5033, 0, 1.0, 0, 1.6, 2, 0.4); for (let k = 0; k < 3; k++) put(0x2f6a55, -0.5 + k * 0.5, 0.55 + k * 0.55, 0.22, 0.4, 0.35, 0.06); } // shelves
      else { // desk or table with a chair and a screen
        put(0xb89a72, 0, 0.75, 0, 1.6, 0.08, 0.8); put(0x3a3d42, -0.72, 0.37, 0, 0.08, 0.74, 0.7); put(0x3a3d42, 0.72, 0.37, 0, 0.08, 0.74, 0.7);
        put(0x22252a, 0, 1.05, -0.2, 0.6, 0.4, 0.05); put(0x2b2e33, 0, 0.45, 0.75, 0.55, 0.1, 0.55); put(0x2b2e33, 0, 0.8, 1.0, 0.55, 0.6, 0.08);
      }
    }
    for (let k = 0; k < spots.length; k += 3) item(f, 0xfff6da, place(spots[k][0], top - 0.08, spots[k][1], yaw, 1.4, 0.05, 0.25), { loose: true }); // light fitting
  }
  fr.items = items;
  fr.mesh = instances(items);
  return fr.mesh;
}

export function instances(items, offset) {
  const mesh = new THREE.InstancedMesh(BOX, PAINT, Math.max(1, items.length));
  items.forEach((it, i) => {
    o.matrix.copy(it.m);
    if (offset) { o.matrix.elements[12] -= offset.x; o.matrix.elements[13] -= offset.y; o.matrix.elements[14] -= offset.z; }
    mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, colour.set(it.c));
  });
  mesh.count = items.length;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

// A support has just failed: it buckles, and the beams resting on it sag.
export function buckle(b, f, i) {
  const fr = b.frame;
  if (!fr.mesh) return;
  const s = fr.supports[i], y = b.base + f * b.fh;
  fr.items.forEach((it, k) => {
    if (it.f !== f) return;
    if (it.support === i) {
      // what is left is a bent stub
      fr.mesh.setMatrixAt(k, place(s.x + 0.2, y + 0.5, s.z, i * 1.7, s.kind === 'core' ? s.len * 0.6 : 0.35, 1, 0.35, 0.25, 0.35));
    } else if (it.beam?.includes(i)) {
      const j = it.beam[0] === i ? it.beam[1] : it.beam[0], far = fr.supports[j];
      const drop = Math.min(b.fh * 0.7, 2.2), lean = Math.atan2(drop, it.len);
      const held = standing(b, f, j);
      fr.mesh.setMatrixAt(k, place((s.x + far.x) / 2, y + b.fh - 0.4 - (held ? drop / 2 : drop), (s.z + far.z) / 2,
        Math.atan2(-(far.z - s.z), far.x - s.x), it.len, 0.45, 0.24, 0, held ? lean : 0));
    } else return;
    fr.mesh.instanceMatrix.needsUpdate = true;
  });
}

// Take the floors in [lo, hi) out of the standing building and return their boxes
export function lift(b, lo, hi) {
  const fr = b.frame;
  if (!fr?.mesh) return [];
  const taken = [];
  const m = new THREE.Matrix4(), none = new THREE.Matrix4().makeScale(0, 0, 0);
  fr.items.forEach((it, k) => {
    if (it.f < lo || it.f >= hi || it.gone) return;
    fr.mesh.getMatrixAt(k, m);
    taken.push({ c: it.c, m: m.clone() });
    it.gone = true; fr.mesh.setMatrixAt(k, none);
  });
  fr.mesh.instanceMatrix.needsUpdate = true;
  return taken;
}
