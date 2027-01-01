// Street furniture built from glass, wood and metal parts that break separately.
import * as THREE from '../vendor/three.module.min.js';
import { MATERIALS } from './materials.js';
import { rand, Grid } from './util.js';

const dummy = new THREE.Object3D(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
const COLORS = { glass: 0xa9d4e6, wood: 0x96693c, metal: 0x4a5058 };

// parts: [material, width, height, depth, x, y, z, supports?]. Local +z faces the road.
// When every supporting part is gone, the whole object falls.
const KINDS = {
  shelter: [
    ['metal', 0.1, 2.5, 0.1, -1.6, 1.25, -0.7, true], ['metal', 0.1, 2.5, 0.1, 1.6, 1.25, -0.7, true],
    ['metal', 0.1, 2.5, 0.1, -1.6, 1.25, 0.7, true], ['metal', 0.1, 2.5, 0.1, 1.6, 1.25, 0.7, true],
    ['metal', 3.5, 0.12, 1.7, 0, 2.55, 0], ['glass', 1.55, 1.9, 0.05, -0.8, 1.25, -0.72], ['glass', 1.55, 1.9, 0.05, 0.8, 1.25, -0.72],
    ['glass', 0.05, 1.9, 1.3, -1.62, 1.25, 0], ['glass', 0.05, 1.9, 1.3, 1.62, 1.25, 0], ['wood', 2.4, 0.12, 0.5, 0, 0.55, -0.4],
  ],
  lamp: [['metal', 0.22, 7, 0.22, 0, 3.5, 0, true], ['metal', 0.12, 0.12, 1.8, 0, 6.9, 0.9], ['glass', 0.45, 0.2, 0.6, 0, 6.75, 1.7]],
  bench: [['wood', 1.8, 0.1, 0.55, 0, 0.5, 0], ['wood', 1.8, 0.45, 0.08, 0, 0.9, -0.26], ['metal', 0.08, 0.5, 0.5, -0.8, 0.25, 0, true], ['metal', 0.08, 0.5, 0.5, 0.8, 0.25, 0, true]],
  kiosk: [
    ['wood', 0.14, 2.4, 0.14, -1.2, 1.2, -0.9, true], ['wood', 0.14, 2.4, 0.14, 1.2, 1.2, -0.9, true], ['wood', 0.14, 2.4, 0.14, -1.2, 1.2, 0.9, true], ['wood', 0.14, 2.4, 0.14, 1.2, 1.2, 0.9, true],
    ['wood', 2.8, 0.18, 2.2, 0, 2.45, 0], ['wood', 2.4, 1, 0.08, 0, 0.5, 0.9], ['wood', 2.4, 2.2, 0.08, 0, 1.1, -0.9], ['wood', 0.08, 1, 1.7, -1.2, 0.5, 0], ['wood', 0.08, 1, 1.7, 1.2, 0.5, 0], ['glass', 2.3, 0.9, 0.05, 0, 1.75, 0.9],
  ],
  fence: [['wood', 0.15, 1.5, 0.15, -1.5, 0.75, 0, true], ['wood', 0.15, 1.5, 0.15, 1.5, 0.75, 0, true], ['wood', 3, 0.35, 0.06, 0, 0.45, 0], ['wood', 3, 0.35, 0.06, 0, 0.9, 0], ['wood', 3, 0.35, 0.06, 0, 1.35, 0]],
};

export class Props {
  constructor(scene, world, fx) {
    this.fx = fx; this.parts = []; this.items = []; this.grid = new Grid(20); this.broken = 0;
    this.place(world);
    this.meshes = {};
    for (const mat of Object.keys(COLORS)) {
      const list = this.parts.filter(p => p.mat === mat);
      const material = new THREE.MeshLambertMaterial({ color: COLORS[mat], transparent: mat === 'glass', opacity: mat === 'glass' ? 0.45 : 1 });
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, Math.max(1, list.length));
      mesh.frustumCulled = false; mesh.castShadow = mat !== 'glass';
      list.forEach((p, i) => {
        p.i = i;
        dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.yaw, 0); dummy.scale.set(p.w, p.h, p.d); dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      scene.add(mesh);
      this.meshes[mat] = mesh;
    }
  }
  add(kind, x, z, yaw, world) {
    if (world.buildingAt(x, z, 1) || world.isWater(x, z)) return;
    const item = { kind, x, z, parts: [] }, c = Math.cos(yaw), s = Math.sin(yaw);
    for (const [mat, w, h, d, lx, ly, lz, support] of KINDS[kind]) {
      const p = { mat, w, h, d, x: x + lx * c + lz * s, y: ly, z: z - lx * s + lz * c, yaw, hp: MATERIALS[mat].hp, support, item, dead: false };
      item.parts.push(p); this.parts.push(p);
    }
    this.items.push(item);
    this.grid.insert(item, x - 2, z - 2, x + 2, z + 2);
  }
  place(world) {
    const { roads, stops = [], parks } = world.data;
    const streets = roads.filter(r => /primary|secondary|tertiary|residential|unclassified/.test(r.k));
    // Put an object on the sidewalk beside the nearest point of a segment.
    const beside = (kind, px, pz, a, b, side) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / len * side, nz = (b[0] - a[0]) / len * side;
      this.add(kind, px + nx * 7.5, pz + nz * 7.5, Math.atan2(-nx, -nz), world);
    };
    for (const [x, z] of stops) {
      let best = null, bd = 20;
      for (const r of streets) for (let i = 1; i < r.p.length; i++) {
        const a = r.p[i - 1], b = r.p[i], dx = b[0] - a[0], dz = b[1] - a[1];
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
        const px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(x - px, z - pz);
        if (d < bd) { bd = d; best = [px, pz, a, b, (x - px) * -dz + (z - pz) * dx >= 0 ? 1 : -1]; }
      }
      if (best) beside('shelter', ...best);
    }
    let run = 0, n = 0;
    for (const r of streets) for (let i = 1; i < r.p.length; i++) {
      const a = r.p[i - 1], b = r.p[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (run += len; run > 38 && n < 1100; run -= 38) {
        const t = Math.max(0, 1 - (run - 38) / len), px = a[0] + (b[0] - a[0]) * t, pz = a[1] + (b[1] - a[1]) * t;
        n++;
        beside(n % 9 === 0 ? 'kiosk' : n % 7 === 0 ? 'fence' : n % 5 === 0 ? 'bench' : 'lamp', px, pz, a, b, n % 2 ? 1 : -1);
      }
    }
    for (const p of parks.slice(0, 120)) if (p.length > 3) for (let i = 0; i < p.length && i < 12; i += 4) {
      const [x, z] = p[i], cx = p.reduce((s, q) => s + q[0], 0) / p.length, cz = p.reduce((s, q) => s + q[1], 0) / p.length;
      this.add('bench', x + (cx - x) * 0.15, z + (cz - z) * 0.15, Math.atan2(cx - x, cz - z), world);
    }
  }
  remove(p, vx = 0, vy = 0, vz = 0) {
    if (p.dead) return;
    p.dead = true; this.broken++;
    const mesh = this.meshes[p.mat];
    mesh.setMatrixAt(p.i, zero); mesh.instanceMatrix.needsUpdate = true;
    const glass = p.mat === 'glass';
    for (let k = 0; k < (glass ? 7 : 3); k++) {
      const s = glass ? rand(0.12, 0.4) : 1;
      this.fx.debris.add(p.x + rand(-0.4, 0.4), p.y + rand(-0.5, 0.5) * p.h, p.z + rand(-0.4, 0.4),
        glass ? s : Math.min(p.w, 1.2) * rand(0.5, 1), glass ? 0.03 : Math.min(p.h, 2) * rand(0.2, 0.4), glass ? s : Math.min(p.d, 1.2) * rand(0.5, 1),
        MATERIALS[p.mat].debris, vx + rand(-2, 2), vy + rand(-1, 3), vz + rand(-2, 2));
    }
    if (p.support && p.item.parts.every(q => !q.support || q.dead)) for (const q of p.item.parts) this.remove(q, vx * 0.3, 0, vz * 0.3);
  }
  // A bullet hit on one part
  hit(p, w, dir) {
    if (w.pen < MATERIALS[p.mat].pen) return;
    if ((p.hp -= w.dmg) <= 0) this.remove(p, dir.x * 5, 1, dir.z * 5);
  }
  damage({ x, y, z }, { radius, pen, dmg }) {
    const reach = radius * 2.2;
    for (const item of this.grid.query(x - reach, z - reach, x + reach, z + reach))
      for (const p of item.parts) {
        if (p.dead) continue;
        const d = Math.hypot(p.x - x, p.y - y, p.z - z), glass = p.mat === 'glass';
        if (d > (glass ? reach : radius + 1) || pen < MATERIALS[p.mat].pen) continue;
        const f = radius * 2 / (d + 2);
        if (glass || (p.hp -= d < radius * 0.6 ? dmg : dmg * 0.4) <= 0) this.remove(p, (p.x - x) * f, 3 * f, (p.z - z) * f);
      }
  }
  // Vehicles flatten whatever they drive into.
  ram(pos, radius, speed, yaw) {
    if (Math.abs(speed) < 2) return;
    for (const item of this.grid.query(pos.x - radius - 2, pos.z - radius - 2, pos.x + radius + 2, pos.z + radius + 2))
      if (Math.hypot(item.x - pos.x, item.z - pos.z) < radius + 1.2)
        for (const p of item.parts) this.remove(p, Math.sin(yaw) * speed * 0.6, 2, Math.cos(yaw) * speed * 0.6);
  }
  // Slab test in each part's local frame
  raycast(o, d, max) {
    let best = max, hit = null;
    const set = new Set();
    for (let t = 0; t <= Math.min(max, 500); t += 10) this.grid.query(o.x + d.x * t - 5, o.z + d.z * t - 5, o.x + d.x * t + 5, o.z + d.z * t + 5, set);
    for (const item of set) for (const p of item.parts) {
      if (p.dead) continue;
      const c = Math.cos(p.yaw), s = Math.sin(p.yaw), ox = o.x - p.x, oz = o.z - p.z;
      const lo = [ox * c - oz * s, o.y - p.y, ox * s + oz * c], ld = [d.x * c - d.z * s, d.y, d.x * s + d.z * c];
      // thin parts get a little padding so they can actually be hit
      const half = [Math.max(p.w, 0.25) / 2, p.h / 2, Math.max(p.d, 0.25) / 2];
      let t0 = 0, t1 = best;
      for (let k = 0; k < 3 && t0 <= t1; k++) {
        const a = (-half[k] - lo[k]) / (ld[k] || 1e-9), b = (half[k] - lo[k]) / (ld[k] || 1e-9);
        t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      }
      if (t0 <= t1 && t0 < best) { best = t0; hit = p; }
    }
    return hit ? { t: best, part: hit, point: o.clone().addScaledVector(d, best) } : null;
  }
}
