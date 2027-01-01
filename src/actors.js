import * as THREE from '../vendor/three.module.min.js';
import { rand, pick, clamp, angleDiff } from './util.js';

const V = THREE.Vector3;
const dummy = new THREE.Object3D(), m4 = new THREE.Matrix4(), ax = new V(), ay = new V(), az = new V(), mid = new V();
const color = new THREE.Color();
const HEAD = 0, CHEST = 1, HIP = 2, LH = 3, RH = 4, LF = 5, RF = 6;
const LIMBS = [[CHEST, HEAD, 0.28, 0.28], [HIP, CHEST, 0.46, 0.26], [CHEST, LH, 0.13, 0.13], [CHEST, RH, 0.13, 0.13], [HIP, LF, 0.18, 0.18], [HIP, RF, 0.18, 0.18]];
const STICKS = [[HEAD, CHEST], [CHEST, HIP], [CHEST, LH], [CHEST, RH], [HIP, LF], [HIP, RF]];
const SKIN = [0xe0ac84, 0xc68863, 0x8d5a3b, 0xf1c7a5, 0x6e442c];
const SHIRT = [0x2f4b73, 0x8c2f2a, 0xe2e2dc, 0x222326, 0x3f6b4a, 0xc9912f, 0x6a5a8c, 0x5c7c99, 0x123a8f];
const PANTS = [0x23262e, 0x39465c, 0x5a5348, 0x1b1b1d, 0x6b6f76];

function instanced(scene, geo, n, mat = new THREE.MeshLambertMaterial()) {
  const m = new THREE.InstancedMesh(geo, mat, n);
  m.frustumCulled = false; m.castShadow = true;
  for (let i = 0; i < n; i++) m.setColorAt(i, color.set(0xffffff));
  scene.add(m);
  return m;
}

export class Pedestrians {
  constructor(scene, world, roads, fx, count = 320) {
    this.world = world; this.roads = roads; this.fx = fx; this.hit = 0;
    this.mesh = instanced(scene, new THREE.BoxGeometry(1, 1, 1), count * 6);
    this.list = Array.from({ length: count }, (_, i) => ({ i, pts: Array.from({ length: 7 }, () => new V()), prev: Array.from({ length: 7 }, () => new V()), pos: new V() }));
  }
  start(x, z) { for (const p of this.list) this.spawn(p, x, z, 5); }
  paint(p, colors) {
    colors.forEach((c, k) => this.mesh.setColorAt(p.i * 6 + k, color.set(c)));
    this.mesh.instanceColor.needsUpdate = true;
  }
  spawn(p, x, z, min = 120) {
    const e = this.roads.near(this.roads.walk, x, z, min, 260) || pick(this.roads.walk);
    p.edge = e; p.t = Math.random(); p.dir = Math.random() < 0.5 ? 1 : -1; p.side = Math.random() < 0.5 ? 1 : -1;
    p.pos.set(e.a.x + (e.b.x - e.a.x) * p.t - e.dz * e.side * p.side, 0, e.a.z + (e.b.z - e.a.z) * p.t + e.dx * e.side * p.side);
    p.state = 'walk'; p.phase = rand(0, 6); p.yaw = 0; p.speed = rand(1.1, 1.8); p.panic = 0; p.timer = 0;
    if (this.world.buildingAt(p.pos.x, p.pos.z, 1)) this.world.collide(p.pos, 2);
    const shirt = pick(SHIRT), pants = pick(PANTS), skin = pick(SKIN);
    this.paint(p, [skin, shirt, shirt, shirt, pants, pants]);
  }
  pose(p) {
    const moving = !['cower', 'call', 'shoot'].includes(p.state), run = p.state === 'flee' || p.state === 'advance';
    const s = moving ? Math.sin(p.phase) : 0, swing = run ? 0.65 : 0.32;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), rx = fz, rz = -fx;
    const drop = p.state === 'cower' ? 0.55 : Math.abs(Math.cos(p.phase)) * (run ? 0.09 : 0.03);
    const lean = run ? 0.28 : p.state === 'cower' ? 0.35 : 0;
    const set = (k, f, r, y) => p.pts[k].set(p.pos.x + fx * f + rx * r, p.pos.y + y, p.pos.z + fz * f + rz * r);
    set(HIP, 0, 0, 0.92 - drop); set(CHEST, lean, 0, 1.47 - drop); set(HEAD, lean * 1.3, 0, 1.82 - drop);
    set(LF, s * swing, -0.14, 0.05 + Math.max(0, s) * (run ? 0.3 : 0.08)); set(RF, -s * swing, 0.14, 0.05 + Math.max(0, -s) * (run ? 0.3 : 0.08));
    if (p.state === 'cower') { set(LH, 0.35, -0.2, 1.25); set(RH, 0.35, 0.2, 1.25); }
    else if (p.state === 'call') { set(LH, 0.05, -0.3, 0.85); set(RH, 0.08, 0.14, 1.78); } // phone to ear
    else if (p.state === 'shoot') { set(LH, 0.55, -0.05, 1.42); set(RH, 0.5, 0.12, 1.4); }
    else { set(LH, -s * swing + lean, -0.32, run ? 1.25 - drop : 0.85); set(RH, s * swing + lean, 0.32, run ? 1.25 - drop : 0.85); }
  }
  // Switch to a physics ragdoll thrown with velocity v
  ragdoll(p, vx, vy, vz) {
    if (p.state === 'ragdoll') {
      p.pts.forEach((q, k) => { p.prev[k].x -= vx * 0.012; p.prev[k].y -= vy * 0.012; p.prev[k].z -= vz * 0.012; });
      p.still = 0; return;
    }
    this.pose(p);
    p.state = 'ragdoll'; p.still = 0; p.timer = 0; this.hit++;
    p.len = STICKS.map(([a, b]) => p.pts[a].distanceTo(p.pts[b]));
    p.pts.forEach((q, k) => p.prev[k].set(q.x - (vx + rand(-2.5, 2.5)) / 60, q.y - (vy + rand(-1, 3)) / 60, q.z - (vz + rand(-2.5, 2.5)) / 60));
  }
  simulate(p, dt) {
    let move = 0;
    for (let k = 0; k < 7; k++) {
      const q = p.pts[k], o = p.prev[k];
      const vx = (q.x - o.x) * 0.995, vy = (q.y - o.y) * 0.995, vz = (q.z - o.z) * 0.995;
      move += Math.abs(vx) + Math.abs(vy) + Math.abs(vz);
      o.copy(q); q.x += vx; q.y += vy - 18 * dt * dt; q.z += vz;
    }
    for (let it = 0; it < 4; it++) {
      STICKS.forEach(([a, b], s) => this.stick(p.pts[a], p.pts[b], p.len[s], false));
      this.stick(p.pts[HEAD], p.pts[HIP], 0.7, true); this.stick(p.pts[LF], p.pts[RF], 0.2, true);
      this.stick(p.pts[LH], p.pts[HIP], 0.25, true); this.stick(p.pts[RH], p.pts[HIP], 0.25, true);
      for (let k = 0; k < 7; k++) {
        const q = p.pts[k], o = p.prev[k];
        if (q.y < 0.12) { q.y = 0.12; o.x += (q.x - o.x) * 0.35; o.z += (q.z - o.z) * 0.35; }
      }
    }
    const before = p.pts[HIP].clone();
    if (this.world.collide(p.pts[HIP], 0.25, Math.max(0.5, p.pts[HIP].y))) {
      const dx = p.pts[HIP].x - before.x, dz = p.pts[HIP].z - before.z;
      for (let k = 0; k < 7; k++) if (k !== HIP) { p.pts[k].x += dx; p.pts[k].z += dz; }
      for (const o of p.prev) { o.x = THREE.MathUtils.lerp(o.x, p.pts[HIP].x, 0.3); o.z = THREE.MathUtils.lerp(o.z, p.pts[HIP].z, 0.3); }
    }
    p.pos.set(p.pts[HIP].x, 0, p.pts[HIP].z);
    if (move < 0.05) p.still += dt;
  }
  stick(a, b, len, onlyPush) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1e-4;
    if (onlyPush && d >= len) return;
    const k = (d - len) / d / 2;
    a.x += dx * k; a.y += dy * k; a.z += dz * k; b.x -= dx * k; b.y -= dy * k; b.z -= dz * k;
  }
  // Something frightening happened at (x,z)
  scare(x, z, radius) {
    for (const p of this.list) {
      if (p.state === 'ragdoll') continue;
      const d = Math.hypot(p.pos.x - x, p.pos.z - z);
      if (d > radius) continue;
      if (p.state !== 'flee' && p.state !== 'cower' && p.state !== 'call') {
        if (d < 8 && Math.random() < 0.25) { p.state = 'cower'; p.timer = rand(1, 3); }
        else { p.state = 'flee'; p.speed = rand(4, 7); }
        p.weave = rand(-0.5, 0.5);
      }
      p.panic = rand(9, 16); p.fx = x; p.fz = z;
    }
  }
  blast(x, y, z, radius) {
    for (const p of this.list) {
      const c = p.state === 'ragdoll' ? p.pts[CHEST] : mid.set(p.pos.x, 1.2, p.pos.z);
      const dx = c.x - x, dy = c.y - y, dz = c.z - z, d = Math.hypot(dx, dy, dz);
      if (d < radius * 1.3) {
        const f = (1 - d / (radius * 1.3)) * (6 + radius * 1.6), l = d || 1;
        this.ragdoll(p, dx / l * f, 3 + f * 0.6, dz / l * f);
      }
    }
  }
  // First pedestrian within `pad` of the ray
  raycast(o, d, max, pad = 0.45) {
    let best = max, hit = null;
    for (const p of this.list) {
      const c = p.state === 'ragdoll' ? p.pts[CHEST] : mid.set(p.pos.x, 1.1, p.pos.z);
      const t = (c.x - o.x) * d.x + (c.y - o.y) * d.y + (c.z - o.z) * d.z;
      if (t < 0 || t > best) continue;
      const ex = o.x + d.x * t - c.x, ey = o.y + d.y * t - c.y, ez = o.z + d.z * t - c.z;
      if (ex * ex + ez * ez < pad * pad && Math.abs(ey) < 0.9) { best = t; hit = p; }
    }
    return hit ? { t: best, ped: hit, point: o.clone().addScaledVector(d, best) } : null;
  }
  update(dt, focus) {
    for (const p of this.list) {
      const far = Math.hypot(p.pos.x - focus.x, p.pos.z - focus.z) > 280;
      if (p.state === 'ragdoll') {
        p.timer += dt;
        if (p.still < 1) this.simulate(p, Math.min(dt, 1 / 30));
        if (p.timer > 45 || (far && p.timer > 5)) this.spawn(p, focus.x, focus.z);
      } else {
        if (far) this.spawn(p, focus.x, focus.z);
        if (p.state === 'call') {
          // standing still, talking to the 911 operator
          if ((p.timer -= dt) <= 0) { p.state = 'flee'; p.speed = rand(4, 7); this.onReport?.(p); }
        } else if (p.state === 'cower') {
          if ((p.timer -= dt) <= 0) { p.state = 'flee'; p.speed = rand(4, 7); }
        } else if (p.state === 'flee') {
          const want = Math.atan2(p.pos.x - p.fx, p.pos.z - p.fz) + p.weave;
          p.yaw += angleDiff(want, p.yaw) * Math.min(1, dt * 6);
          const ox = p.pos.x, oz = p.pos.z;
          p.pos.x += Math.sin(p.yaw) * p.speed * dt; p.pos.z += Math.cos(p.yaw) * p.speed * dt;
          // slide along walls and turn when blocked
          if (this.world.collide(p.pos, 0.5) && Math.hypot(p.pos.x - ox, p.pos.z - oz) < p.speed * dt * 0.6) p.weave = rand(-2, 2);
          if ((p.panic -= dt) <= 0) { p.state = 'return'; p.speed = rand(1.2, 1.8); p.edge = this.roads.nearestWalk(p.pos.x, p.pos.z); }
        } else {
          const e = p.edge;
          if (p.state === 'walk') {
            p.t += p.dir * p.speed * dt / e.len;
            if (p.t > 1 || p.t < 0) { p.dir *= -1; p.t = clamp(p.t, 0, 1); p.state = 'return'; p.edge = this.nextEdge(e, p.t > 0.5 ? e.b : e.a, p); }
          }
          const g = p.edge, tx = g.a.x + (g.b.x - g.a.x) * p.t - g.dz * g.side * p.side, tz = g.a.z + (g.b.z - g.a.z) * p.t + g.dx * g.side * p.side;
          const dx = tx - p.pos.x, dz = tz - p.pos.z, d = Math.hypot(dx, dz);
          if (d < 0.4) p.state = 'walk';
          else {
            const step = Math.min(d, p.speed * dt * (p.state === 'walk' ? 2 : 1));
            p.pos.x += dx / d * step; p.pos.z += dz / d * step;
            p.yaw += angleDiff(Math.atan2(dx, dz), p.yaw) * Math.min(1, dt * 8);
            this.world.collide(p.pos, 0.4);
          }
        }
        p.phase += dt * p.speed * (p.state === 'flee' ? 2.2 : 3.4);
        this.pose(p);
      }
      this.render(p);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  render(p) {
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
      LIMBS.forEach(([a, b, w, d], k) => {
        const A = p.pts[a], B = p.pts[b];
        ay.subVectors(B, A); const len = ay.length(); ay.normalize();
        ax.set(fz, 0, -fx).addScaledVector(ay, -(fz * ay.x - fx * ay.z)).normalize();
        az.crossVectors(ax, ay);
        mid.addVectors(A, B).multiplyScalar(0.5);
        if (k === 0) mid.copy(B);
        m4.makeBasis(ax.multiplyScalar(w), ay.multiplyScalar(k === 0 ? 0.3 : len), az.multiplyScalar(d)).setPosition(mid);
        this.mesh.setMatrixAt(p.i * 6 + k, m4);
      });
  }
  hide(p) {
    m4.makeScale(0, 0, 0);
    for (let k = 0; k < 6; k++) this.mesh.setMatrixAt(p.i * 6 + k, m4);
  }
  nextEdge(e, node, p) {
    const opts = node.out.filter(o => o.b !== (node === e.b ? e.a : e.b));
    if (!opts.length) return e;
    const o = pick(opts), n = { ...o, side: o.side ?? e.side };
    p.t = 0; p.dir = 1;
    return n;
  }
}

const boxAt = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
function merge(geos) {
  const pos = [], nrm = [];
  for (const g of geos) { const n = g.index ? g.toNonIndexed() : g; pos.push(...n.attributes.position.array); nrm.push(...n.attributes.normal.array); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return out;
}

export class Traffic {
  constructor(scene, world, roads, fx, count = 70) {
    this.world = world; this.roads = roads; this.fx = fx; this.wrecked = 0;
    // local +Z is forward
    this.body = instanced(scene, merge([boxAt(2, 0.7, 4.5, 0, 0.75, 0), boxAt(1.9, 0.12, 2.1, 0, 1.75, -0.25)]), count);
    this.glass = instanced(scene, merge([boxAt(1.8, 0.62, 2.3, 0, 1.4, -0.25)]), count, new THREE.MeshPhongMaterial({ shininess: 90 }));
    const wheels = [];
    for (const x of [-0.95, 0.95]) for (const z of [-1.45, 1.45]) wheels.push(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 10).rotateZ(Math.PI / 2).translate(x, 0.42, z));
    this.wheels = instanced(scene, merge(wheels), count);
    for (let i = 0; i < count; i++) { this.wheels.setColorAt(i, color.set(0x17181a)); this.glass.setColorAt(i, color.set(0x2b3a48)); }
    this.list = Array.from({ length: count }, (_, i) => ({ i, pos: new V(), v: new V(), rot: new THREE.Euler(0, 0, 0, 'YXZ'), spin: new V() }));
  }
  start(x, z) { for (const c of this.list) this.spawn(c, x, z, 25); }
  spawn(c, x, z, min = 150) {
    const e = this.roads.near(this.roads.edges, x, z, min, 320) || pick(this.roads.edges);
    this.glass.setColorAt(c.i, color.set(0x2b3a48)); this.glass.instanceColor.needsUpdate = true;
    c.edge = e; c.t = Math.random(); c.speed = 0; c.cruise = rand(8, 13); c.panic = 0; c.wreck = false; c.hp = 40; c.timer = 0;
    this.place(c); c.yaw = Math.atan2(e.dx, e.dz); c.rot.set(0, c.yaw, 0); c.v.set(0, 0, 0); c.pos.copy(c.target);
    const streetcar = Math.random() < 0.06;
    this.body.setColorAt(c.i, color.set(streetcar ? 0xc8202a : pick([0xd9d9d6, 0x1d1f23, 0x8a8f96, 0x9b1f1f, 0x1f3f7a, 0xf2f2ee, 0x355c4a, 0xe8920c])));
    this.body.instanceColor.needsUpdate = true;
  }
  place(c) {
    const e = c.edge;
    c.target ||= new V();
    c.target.set(e.a.x + (e.b.x - e.a.x) * c.t - e.dz * e.lane, 0, e.a.z + (e.b.z - e.a.z) * c.t + e.dx * e.lane);
  }
  scare(x, z, radius) {
    for (const c of this.list) if (!c.wreck && Math.hypot(c.pos.x - x, c.pos.z - z) < radius) { c.panic = 12; c.fx = x; c.fz = z; }
  }
  destroy(c, vx, vy, vz) {
    if (!c.wreck) {
      c.wreck = true; c.timer = 0; this.wrecked++;
      this.body.setColorAt(c.i, color.set(0x24211f)); this.glass.setColorAt(c.i, color.set(0x0c0c0c));
      this.body.instanceColor.needsUpdate = this.glass.instanceColor.needsUpdate = true;
      this.fx.explosion(c.pos.x, 1.5, c.pos.z, 4); this.fx.fireAt(c.pos.x, 1.2, c.pos.z, 30);
      for (let k = 0; k < 8; k++) this.fx.debris.add(c.pos.x, 1.2, c.pos.z, rand(0.2, 1), 0.15, rand(0.2, 0.9), k % 3 ? 0x2a2725 : 0x9fc3d6, rand(-8, 8), rand(2, 10), rand(-8, 8));
      this.onExplode?.(c);
    }
    c.v.x += vx; c.v.y += vy; c.v.z += vz;
    c.spin.set(rand(-1, 1) * vy * 0.25, rand(-2, 2), rand(-1, 1) * vy * 0.25);
  }
  blast(x, y, z, radius) {
    for (const c of this.list) {
      const dx = c.pos.x - x, dz = c.pos.z - z, d = Math.hypot(dx, c.pos.y + 1 - y, dz);
      if (d > radius + 1.5) continue;
      const f = (1 - d / (radius + 1.5)) * radius * 2.2;
      c.hp -= radius * 14;
      if (c.hp <= 0) this.destroy(c, dx / (d || 1) * f, f * 0.7, dz / (d || 1) * f);
    }
  }
  shoot(c, dmg) {
    // the first round through a car takes out its windows
    this.glass.setColorAt(c.i, color.set(0x0c0f12)); this.glass.instanceColor.needsUpdate = true;
    if (!c.wreck && (c.hp -= dmg) <= 0) this.destroy(c, 0, 5, 0);
  }
  raycast(o, d, max) {
    let best = max, hit = null;
    for (const c of this.list) {
      const t = (c.pos.x - o.x) * d.x + (c.pos.y + 1 - o.y) * d.y + (c.pos.z - o.z) * d.z;
      if (t < 0 || t > best) continue;
      const ex = o.x + d.x * t - c.pos.x, ey = o.y + d.y * t - c.pos.y - 1, ez = o.z + d.z * t - c.pos.z;
      if (ex * ex + ey * ey + ez * ez < 4) { best = t; hit = c; }
    }
    return hit ? { t: best, car: hit, point: o.clone().addScaledVector(d, best) } : null;
  }
  update(dt, focus, player) {
    for (const c of this.list) {
      const far = Math.hypot(c.pos.x - focus.x, c.pos.z - focus.z) > 340;
      if (c.wreck) {
        c.timer += dt;
        if (c.pos.y > 0 || c.v.lengthSq() > 0.05) {
          c.v.y -= 18 * dt; c.pos.addScaledVector(c.v, dt);
          c.rot.x += c.spin.x * dt; c.rot.y += c.spin.y * dt; c.rot.z += c.spin.z * dt;
          this.world.collide(c.pos, 1.5, Math.max(1, c.pos.y));
          if (c.pos.y <= 0) {
            c.pos.y = 0; c.v.y = Math.abs(c.v.y) > 4 ? -c.v.y * 0.25 : 0;
            c.v.x *= 0.9; c.v.z *= 0.9; c.spin.multiplyScalar(0.5);
            const k = Math.min(1, dt * 8); c.rot.x -= angleDiff(c.rot.x, 0) * k; c.rot.z -= angleDiff(c.rot.z, 0) * k;
            const f = Math.exp(-3 * dt); c.v.x *= f; c.v.z *= f;
          }
        }
        if (c.timer > 60 || (far && c.timer > 8)) this.spawn(c, focus.x, focus.z);
      } else {
        if (far) this.spawn(c, focus.x, focus.z);
        c.panic = Math.max(0, c.panic - dt);
        let want = c.panic ? 21 : c.cruise;
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
        const ahead = (p, range) => { const dx = p.x - c.pos.x, dz = p.z - c.pos.z, f = dx * fx + dz * fz; return f > 0.5 && f < range && Math.abs(dx * fz - dz * fx) < 2.4; };
        if (this.list.some(o => o !== c && ahead(o.pos, 9))) want = 0;
        if (!player.flying && ahead(player.pos, 13)) want = 0;
        c.speed += clamp(want - c.speed, -18 * dt, (c.panic ? 9 : 4) * dt);
        c.t += c.speed * dt / c.edge.len;
        while (c.t > 1) {
          const node = c.edge.b, over = (c.t - 1) * c.edge.len;
          let opts = node.out.filter(e => e.b !== c.edge.a);
          if (!opts.length) opts = node.out;
          if (!opts.length) { this.spawn(c, focus.x, focus.z); break; }
          // panicked drivers head away from the danger, otherwise mostly go straight
          const score = e => c.panic ? (e.b.x - c.fx) ** 2 + (e.b.z - c.fz) ** 2 : e.dx * c.edge.dx + e.dz * c.edge.dz + Math.random() * 1.5;
          c.edge = opts.reduce((a, b) => score(a) > score(b) ? a : b);
          c.t = over / c.edge.len;
        }
        this.place(c);
        c.pos.lerp(c.target, Math.min(1, dt * 6));
        c.yaw += angleDiff(Math.atan2(c.edge.dx, c.edge.dz), c.yaw) * Math.min(1, dt * 7);
        c.rot.set(0, c.yaw, 0);
      }
      dummy.position.copy(c.pos); dummy.rotation.copy(c.rot); dummy.scale.set(1, c.wreck ? 0.82 : 1, 1); dummy.updateMatrix();
      this.body.setMatrixAt(c.i, dummy.matrix); this.glass.setMatrixAt(c.i, dummy.matrix); this.wheels.setMatrixAt(c.i, dummy.matrix);
    }
    for (const m of [this.body, this.glass, this.wheels]) m.instanceMatrix.needsUpdate = true;
  }
}
