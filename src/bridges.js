// Everything that crosses overhead: expressway decks and their ramps, enclosed walkways
// and footbridges between buildings, and railway bridges. Decks and piers can be shot out.
import * as THREE from '../vendor/three.module.min.js';
import { rand, inPoly, Grid } from './util.js';
import { roadWidth, isElevated } from './roads.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);
// deck height, steepest climb to reach it, and what it takes to bring it down
const KINDS = {
  road: { height: 9.2, slope: 0.08, deck: 1.1, hp: 160, pen: 4, pier: 300 },
  walk: { height: 6.4, slope: 0.22, deck: 0.35, hp: 30, pen: 2, pier: 80 },
  rail: { height: 5.6, slope: 1, deck: 0.9, hp: 220, pen: 4, pier: 300 },
};
const key = p => p[0] + ',' + p[1];

export class Bridges {
  constructor(scene, data, fx, roads, inBuilding) {
    this.scene = scene; this.fx = fx;
    this.pieces = []; this.piers = []; this.falling = [];
    this.grid = new Grid(30); this.pierGrid = new Grid(30);
    const o = new THREE.Object3D();
    const batch = { concrete: [], metal: [], glass: [] };
    const add = (owner, type, color, x, y, z, yaw, pitch, w, h, d) => {
      o.position.set(x, y, z); o.rotation.set(pitch, yaw, 0, 'YXZ'); o.scale.set(w, h, d); o.updateMatrix();
      owner.boxes.push({ type, i: batch[type].length });
      batch[type].push({ m: o.matrix.clone(), color });
    };

    const ways = data.roads.filter(isElevated).map(r => ({ r, kind: /motorway|trunk/.test(r.k) ? 'road' : 'walk', p: r.p }));
    ways.push(...(data.railBridges || []).map(p => ({ r: {}, kind: 'rail', p })));

    // where a span meets something on the ground it has to ramp down to it
    const grounded = new Set();
    for (const r of data.roads) if (!isElevated(r)) for (const p of r.p) if (!inBuilding(p[0], p[1])) grounded.add(key(p));
    const heightsFor = kind => {
      const spec = KINDS[kind], nodes = new Map(), list = ways.filter(w => w.kind === kind);
      for (const w of list) for (let i = 0; i < w.p.length; i++) {
        const k = key(w.p[i]);
        if (!nodes.has(k)) nodes.set(k, { h: kind !== 'rail' && !w.r.cov && grounded.has(k) ? 0.15 : spec.height, next: [] });
        if (!i) continue;
        const a = nodes.get(key(w.p[i - 1])), b = nodes.get(k), len = Math.hypot(w.p[i][0] - w.p[i - 1][0], w.p[i][1] - w.p[i - 1][1]);
        a.next.push([b, len]); b.next.push([a, len]);
      }
      // climb away from the ground at no more than the allowed slope
      const queue = [...nodes.values()].filter(n => n.h < spec.height);
      while (queue.length) {
        const n = queue.shift();
        for (const [m, len] of n.next) if (m.h > n.h + len * spec.slope + 0.01) { m.h = n.h + len * spec.slope; queue.push(m); }
      }
      return nodes;
    };

    for (const kind of Object.keys(KINDS)) {
      const spec = KINDS[kind], nodes = heightsFor(kind);
      for (const w of ways.filter(x => x.kind === kind)) {
        const width = kind === 'road' ? roadWidth(w.r) + 1.6 : kind === 'rail' ? 5 : w.r.cov ? 4.6 : Math.max(2.8, roadWidth(w.r));
        let run = 10;
        for (let i = 1; i < w.p.length; i++) {
          const a = w.p[i - 1], b = w.p[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len < 0.4) continue;
          const ha = nodes.get(key(a)).h, hb = nodes.get(key(b)).h;
          const at = t => Math.min(spec.height, ha + spec.slope * t, hb + spec.slope * (len - t));
          const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len, yaw = Math.atan2(ux, uz), n = Math.ceil(len / 9);
          for (let s = 0; s < n; s++) {
            const t0 = len * s / n, t1 = len * (s + 1) / n, l = t1 - t0, h0 = at(t0), h1 = at(t1), y = (h0 + h1) / 2;
            const x = a[0] + ux * (t0 + l / 2), z = a[1] + uz * (t0 + l / 2), pitch = -Math.atan2(h1 - h0, l), long = Math.hypot(l, h1 - h0) + 0.15;
            const piece = { x, y, z, yaw, ux, uz, len: l, width, kind, hp: spec.hp, boxes: [], dead: false, covered: !!w.r.cov, pier: null };
            const side = (off, type, color, dy, bw, bh) => add(piece, type, color, x - uz * off, y + dy, z + ux * off, yaw, pitch, bw, bh, long);
            side(0, 'concrete', kind === 'road' ? 0x8d8a84 : kind === 'rail' ? 0x6f6a62 : 0xa9a59d, -spec.deck / 2, width, spec.deck);
            if (kind === 'road') {
              side(0, 'concrete', 0x3c3e40, 0.03, width - 1.4, 0.06);
              side(0, 'concrete', 0xb08d2e, 0.07, 0.25, 0.03);
              for (const s2 of [-1, 1]) side(s2 * (width / 2 - 0.2), 'concrete', 0xb5b1a8, 0.5, 0.35, 1);
              if (y > 4) for (const s2 of [-1, 1]) side(s2 * (width / 2 - 2), 'concrete', 0x77736b, -spec.deck - 0.45, 0.8, 0.9); // girders
            } else if (kind === 'rail') {
              for (const s2 of [-0.72, 0.72]) side(s2, 'metal', 0x4a4744, 0.18, 0.1, 0.16);
              for (const s2 of [-1, 1]) side(s2 * (width / 2), 'metal', 0x55504a, 0.35, 0.25, 1.6); // plate girders
            } else if (w.r.cov) { // glazed walkway
              side(0, 'metal', 0xb8bcc0, 3.15, width + 0.3, 0.3);
              for (const s2 of [-1, 1]) {
                side(s2 * width / 2, 'glass', 0x9fc4d8, 1.55, 0.08, 2.9);
                side(s2 * width / 2, 'metal', 0x50555b, 0.12, 0.2, 0.3);
                side(s2 * width / 2, 'metal', 0x50555b, 1.15, 0.14, 0.1);
                for (let k = -0.5; k <= 0.5; k += 0.5) add(piece, 'metal', 0x50555b, x - uz * s2 * width / 2 + ux * k * l, y + 1.55, z + ux * s2 * width / 2 + uz * k * l, yaw, 0, 0.16, 3, 0.16);
              }
            } else for (const s2 of [-1, 1]) { // open footbridge with railings
              side(s2 * width / 2, 'metal', 0x4c5258, 1.1, 0.1, 0.12);
              side(s2 * width / 2, 'metal', 0x4c5258, 0.55, 0.06, 0.06);
              for (let k = -0.5; k < 0.5; k += 0.25) add(piece, 'metal', 0x4c5258, x - uz * s2 * width / 2 + ux * k * l, y + 0.55, z + ux * s2 * width / 2 + uz * k * l, yaw, 0, 0.08, 1.1, 0.08);
            }
            this.pieces.push(piece);
            this.grid.insert(piece, x - l - width, z - l - width, x + l + width, z + l + width);

            // piers, kept clear of the streets underneath
            run += l;
            const every = kind === 'road' ? 26 : kind === 'rail' ? 18 : 30;
            if (run < every || y < 2.5 || inBuilding(x, z)) continue;
            const legs = (kind === 'road' ? [-1, 1] : [0]).map(s2 => [x - uz * s2 * (width / 2 - 1.4), z + ux * s2 * (width / 2 - 1.4)])
              .filter(([px, pz]) => !roads.onRoad(px, pz, 0.6) && !inBuilding(px, pz));
            if (!legs.length) continue;
            run = 0;
            const pier = { x, z, kind, hp: spec.pier, boxes: [], legs, dead: false, r: kind === 'walk' ? 0.25 : 0.9, h: y - spec.deck };
            for (const [px, pz] of legs) add(pier, kind === 'walk' ? 'metal' : 'concrete', kind === 'walk' ? 0x5a6066 : 0x9a968e, px, pier.h / 2, pz, yaw, 0, pier.r * 2, pier.h, pier.r * 2);
            if (kind !== 'walk') add(pier, 'concrete', 0x8f8b83, x, pier.h - 0.5, z, yaw, 0, width - 0.6, 1, 1.5); // cap beam
            this.piers.push(pier);
            for (const [px, pz] of legs) this.pierGrid.insert(pier, px - 2, pz - 2, px + 2, pz + 2);
          }
        }
      }
    }
    // each stretch of deck rests on the nearest pier
    for (const p of this.pieces) {
      let best = 30;
      for (const q of this.piers) if (q.kind === p.kind) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < best) { best = d; p.pier = q; } }
    }

    const materials = {
      concrete: new THREE.MeshStandardMaterial({ roughness: 0.92 }),
      metal: new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.55 }),
      glass: new THREE.MeshStandardMaterial({ roughness: 0.08, metalness: 0.6, transparent: true, opacity: 0.45, depthWrite: false }),
    };
    this.meshes = {};
    const colour = new THREE.Color();
    for (const [type, list] of Object.entries(batch)) {
      const mesh = new THREE.InstancedMesh(BOX, materials[type], Math.max(1, list.length));
      list.forEach((b, i) => { mesh.setMatrixAt(i, b.m); mesh.setColorAt(i, colour.set(b.color)); });
      mesh.count = list.length;
      mesh.castShadow = type !== 'glass'; mesh.receiveShadow = true;
      mesh.frustumCulled = false; // one batch spans the whole map
      scene.add(mesh);
      this.meshes[type] = mesh;
    }
  }

  // Move a span's or pier's boxes out of the static batches so they can fall
  loosen(owner) {
    const group = new THREE.Group(), m = new THREE.Matrix4(), c = new THREE.Color(), none = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const { type, i } of owner.boxes) {
      const batch = this.meshes[type];
      batch.getMatrixAt(i, m); batch.getColorAt(i, c);
      const mesh = new THREE.Mesh(BOX, new THREE.MeshStandardMaterial({ color: c.clone(), roughness: batch.material.roughness, metalness: batch.material.metalness, transparent: batch.material.transparent, opacity: batch.material.opacity }));
      m.decompose(mesh.position, mesh.quaternion, mesh.scale);
      mesh.position.x -= owner.x; mesh.position.z -= owner.z; mesh.position.y -= owner.y ?? 0;
      mesh.castShadow = true;
      group.add(mesh);
      batch.setMatrixAt(i, none); batch.instanceMatrix.needsUpdate = true;
    }
    group.position.set(owner.x, owner.y ?? 0, owner.z);
    this.scene.add(group);
    return group;
  }

  drop(piece, delay = 0) {
    if (piece.dead) return;
    piece.dead = true; this.broken = (this.broken || 0) + 1;
    this.falling.push({ piece, group: this.loosen(piece), delay, v: 0, tip: rand(-0.5, 0.5), roll: rand(-0.35, 0.35) });
  }

  breakPier(pier) {
    pier.dead = true;
    const group = this.loosen(pier);
    this.scene.remove(group);
    for (const [x, z] of pier.legs) for (let n = 0; n < 12; n++)
      this.fx.rubble.add(x + rand(-1.5, 1.5), rand(0.3, pier.h * 0.6), z + rand(-1.5, 1.5), rand(0.4, 1.6), rand(0.3, 1), rand(0.4, 1.4), 0x8a867e, rand(-4, 4), rand(0, 4), rand(-4, 4));
    this.fx.dust(pier.x, 2, pier.z, 5, 3);
    // what it carried follows, a moment apart
    let k = 0;
    for (const p of this.pieces) if (p.pier === pier) this.drop(p, 0.25 + k++ * 0.12);
  }

  // Explosive damage, as for buildings
  damage({ x, y, z }, { radius, pen, dmg }) {
    for (const q of [...this.pierGrid.query(x - radius, z - radius, x + radius, z + radius)]) {
      if (q.dead || pen < KINDS[q.kind].pen || y > q.h + radius) continue;
      if (Math.min(...q.legs.map(([a, b]) => Math.hypot(a - x, b - z))) > radius * 0.7 + q.r) continue;
      if ((q.hp -= dmg) <= 0) this.breakPier(q);
    }
    for (const p of [...this.grid.query(x - radius, z - radius, x + radius, z + radius)]) {
      if (p.dead || pen < KINDS[p.kind].pen || Math.hypot(p.x - x, p.y - y, p.z - z) > radius + p.width / 2) continue;
      if ((p.hp -= dmg) <= 0) this.drop(p);
    }
  }

  // Nearest deck or pier along a ray, closer than `max`
  raycast(o, d, max) {
    let best = max, hit = null;
    const set = new Set(), steps = Math.ceil(Math.hypot(d.x, d.z) * max / 24) + 1;
    for (let i = 0; i <= steps; i++) {
      const t = max * i / steps, x = o.x + d.x * t, z = o.z + d.z * t;
      this.grid.query(x - 13, z - 13, x + 13, z + 13, set);
    }
    for (const p of set) {
      if (p.dead) continue;
      // the underside or the top of the deck, and the wall of an enclosed walkway
      for (const level of p.covered ? [p.y - 0.3, p.y + 1.5, p.y + 3.3] : [p.y - KINDS[p.kind].deck, p.y]) {
        const t = (level - o.y) / (d.y || 1e-6);
        if (t <= 0 || t >= best) continue;
        const dx = o.x + d.x * t - p.x, dz = o.z + d.z * t - p.z;
        if (Math.abs(dx * p.ux + dz * p.uz) > p.len / 2 || Math.abs(dx * -p.uz + dz * p.ux) > p.width / 2) continue;
        best = t; hit = p;
      }
    }
    const flat = d.x * d.x + d.z * d.z;
    if (flat > 1e-6) for (const q of this.piers) {
      if (q.dead) continue;
      for (const [x, z] of q.legs) {
        const wx = o.x - x, wz = o.z - z, half = wx * d.x + wz * d.z, disc = half * half - flat * (wx * wx + wz * wz - q.r * q.r);
        if (disc < 0) continue;
        const t = (-half - Math.sqrt(disc)) / flat, y = o.y + d.y * t;
        if (t > 0 && t < best && y > 0 && y < q.h) { best = t; hit = q; }
      }
    }
    return hit ? { t: best, special: hit } : null;
  }

  collide(pos, radius, y) {
    let hit = null;
    for (const q of this.pierGrid.query(pos.x - radius, pos.z - radius, pos.x + radius, pos.z + radius)) {
      if (q.dead || y > q.h) continue;
      for (const [x, z] of q.legs) {
        const dx = pos.x - x, dz = pos.z - z, d = Math.hypot(dx, dz), min = radius + q.r;
        if (d < min && d > 1e-3) { pos.x = x + dx / d * min; pos.z = z + dz / d * min; hit = { x, z }; }
      }
    }
    return hit;
  }

  update(dt, onImpact) {
    for (const f of this.falling) {
      if ((f.delay -= dt) > 0) continue;
      const { piece: p, group } = f;
      f.v += 14 * dt; group.position.y -= f.v * dt;
      group.rotation.x += f.tip * dt; group.rotation.z += f.roll * dt;
      if (group.position.y > KINDS[p.kind].deck) continue;
      group.position.y = KINDS[p.kind].deck * 0.8;
      f.done = true;
      this.fx.dust(p.x, 1, p.z, 5, 4);
      for (let n = 0; n < 8; n++) this.fx.rubble.add(p.x + rand(-4, 4), rand(0.2, 1.5), p.z + rand(-4, 4), rand(0.3, 1.4), rand(0.2, 0.7), rand(0.3, 1.2), 0x827e76, rand(-5, 5), rand(1, 5), rand(-5, 5));
      onImpact?.({ x: p.x, y: 1, z: p.z }, p.width / 2 + 2);
    }
    this.falling = this.falling.filter(f => !f.done);
  }
}
