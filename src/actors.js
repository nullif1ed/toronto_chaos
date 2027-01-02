import * as THREE from '../vendor/three.module.min.js';
import { rand, pick, clamp, angleDiff } from './util.js';

const V = THREE.Vector3;
const m4 = new THREE.Matrix4(), ax = new V(), ay = new V(), az = new V(), mid = new V();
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
    this.mesh = instanced(scene, new THREE.CylinderGeometry(0.5, 0.4, 1, 8), count * 6);
    this.heads = instanced(scene, new THREE.SphereGeometry(0.5, 10, 8), count);
    this.list = Array.from({ length: count }, (_, i) => ({ i, pts: Array.from({ length: 7 }, () => new V()), prev: Array.from({ length: 7 }, () => new V()), pos: new V() }));
  }
  start(x, z) { for (const p of this.list) this.spawn(p, x, z, 5); }
  // Crowd size follows how busy the neighbourhood is.
  balance(dt, focus) {
    if ((this.balanceIn = (this.balanceIn || 0) - dt) > 0) return;
    this.balanceIn = 2;
    const target = Math.round(clamp(this.roads.density(this.roads.walk, focus.x, focus.z, 'people') * 1.5, 0.15, 1) * this.list.length);
    let active = this.list.filter(p => p.state !== 'off').length;
    for (const p of this.list) {
      if (active < target && p.state === 'off') { this.spawn(p, focus.x, focus.z, 90); active++; }
      else if (active > target && p.state === 'walk' && Math.hypot(p.pos.x - focus.x, p.pos.z - focus.z) > 130) { p.state = 'off'; p.pos.set(1e5, 0, 1e5); this.hide(p); active--; }
    }
  }
  paint(p, colors) {
    colors.forEach((c, k) => this.mesh.setColorAt(p.i * 6 + k, color.set(c)));
    this.heads.setColorAt(p.i, color.set(colors[0])); this.heads.instanceColor.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
  spawn(p, x, z, min = 120) {
    const e = this.roads.near(this.roads.walk, x, z, min, 260, 'people') || pick(this.roads.walk);
    p.edge = e; p.t = Math.random(); p.side = Math.random() < 0.5 ? 1 : -1; p.lateral = rand(-0.5, 0.5);
    const start = this.target(p);
    p.pos.set(start.x, 0, start.z);
    p.state = 'walk'; p.phase = rand(0, 6); p.yaw = Math.atan2(e.dx, e.dz); p.speed = rand(1.1, 1.8); p.panic = 0; p.timer = 0;
    if (this.world.buildingAt(p.pos.x, p.pos.z, 1)) this.world.collide(p.pos, 2);
    const shirt = pick(SHIRT), pants = pick(PANTS), skin = pick(SKIN);
    this.paint(p, [skin, shirt, shirt, shirt, pants, pants]);
  }
  // A driver leaving their car on foot
  bailOut(x, z, fromX, fromZ) {
    const p = this.list.find(q => q.state === 'off') || this.list.find(q => q.state === 'walk' && Math.hypot(q.pos.x - x, q.pos.z - z) > 150);
    if (!p) return;
    this.spawn(p, x, z, 0);
    p.pos.set(x, 0, z); p.state = 'flee'; p.speed = rand(4.5, 6.5); p.panic = rand(10, 18); p.fx = fromX; p.fz = fromZ; p.weave = rand(-0.4, 0.4);
    p.yaw = Math.atan2(x - fromX, z - fromZ);
  }
  target(p) {
    const e = p.edge, o = e.side * p.side + p.lateral;
    return { x: e.a.x + (e.b.x - e.a.x) * p.t - e.dz * o, z: e.a.z + (e.b.z - e.a.z) * p.t + e.dx * o };
  }
  pose(p) {
    const moving = !['cower', 'call', 'shoot', 'idle'].includes(p.state), run = p.state === 'flee' || p.state === 'advance';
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
      if (p.state === 'ragdoll' || p.state === 'off') continue;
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
    this.balance(dt, focus);
    for (const p of this.list) {
      if (p.state === 'off') continue;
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
        } else if (p.state === 'idle') { // stopped to look at a phone or a window
          if ((p.timer -= dt) <= 0) p.state = 'walk';
        } else {
          if (p.state === 'walk') {
            p.t += p.speed * dt / p.edge.len;
            if (p.t >= 1) this.turn(p);
            else if (Math.random() < dt * 0.012) { p.state = 'idle'; p.timer = rand(2, 7); }
          }
          const goal = this.target(p), dx = goal.x - p.pos.x, dz = goal.z - p.pos.z, d = Math.hypot(dx, dz);
          if (p.state === 'return' && d < 0.5) p.state = 'walk';
          if (d > 0.05) {
            // turn toward the goal at a human rate, then walk the way they face
            p.yaw += clamp(angleDiff(Math.atan2(dx, dz), p.yaw), -4 * dt, 4 * dt);
            const step = Math.min(d, p.speed * dt * 1.5) * Math.max(0, Math.cos(angleDiff(Math.atan2(dx, dz), p.yaw)));
            p.pos.x += Math.sin(p.yaw) * step; p.pos.z += Math.cos(p.yaw) * step;
            this.world.collide(p.pos, 0.4);
          }
        }
        p.phase += dt * p.speed * (p.state === 'flee' ? 2.2 : 3.4);
        this.pose(p);
      }
      this.render(p);
    }
    this.mesh.instanceMatrix.needsUpdate = this.heads.instanceMatrix.needsUpdate = true;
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
        if (k === 0) { // the first slot is the neck; the head is its own mesh
          this.heads.setMatrixAt(p.i, m4.makeScale(0.25, 0.28, 0.25).setPosition(B));
          m4.makeBasis(ax.set(0.11, 0, 0), ay.subVectors(B, A), az.set(0, 0, 0.11)).setPosition(mid.addVectors(A, B).multiplyScalar(0.5));
        }
        this.mesh.setMatrixAt(p.i * 6 + k, m4);
      });
  }
  hide(p) {
    m4.makeScale(0, 0, 0);
    for (let k = 0; k < 6; k++) this.mesh.setMatrixAt(p.i * 6 + k, m4);
    this.heads.setMatrixAt(p.i, m4);
  }
  turn(p) {
    const e = p.edge, opts = e.b.walk.filter(o => o.b !== e.a);
    if (!opts.length) { // dead end: walk back
      p.edge = e.b.walk.find(o => o.b === e.a) || e; p.side = -p.side; p.t = 0;
      return;
    }
    const straight = opts.filter(o => o.dx * e.dx + o.dz * e.dz > 0.6);
    p.edge = straight.length && Math.random() < 0.75 ? pick(straight) : pick(opts);
    p.t = 0; p.state = 'return';
  }
}
