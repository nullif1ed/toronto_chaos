import * as THREE from '../vendor/three.module.min.js';
import { PHOTO } from './graphics.js';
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

// Lofted car body from a side profile [z, y], slightly narrower at the top
function profile(points, width, taper = 0) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y))),
    { depth: width - 0.16, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.08, bevelSegments: 2 });
  g.translate(0, 0, -(width - 0.16) / 2).rotateY(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - taper * clamp((p.getY(i) - 1) / 0.6, 0, 1)));
  g.computeVertexNormals();
  return g;
}
const WHEELBASE = 2.9, MAX_CURVE = 1 / 4.8; // turning circle of a family car

export class Traffic {
  constructor(scene, world, roads, fx, count = 130) {
    this.world = world; this.roads = roads; this.fx = fx; this.wrecked = 0;
    const paint = PHOTO ? new THREE.MeshPhysicalMaterial({ roughness: 0.42, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.08 }) : new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.45 });
    // local +Z is forward
    this.body = instanced(scene, merge([
      profile([[-2.3, 0.45], [-2.32, 0.95], [-1.7, 1.05], [0.95, 1.04], [2.1, 0.86], [2.32, 0.65], [2.28, 0.4], [1.9, 0.36], [-1.9, 0.36]], 1.9),
      profile([[-1.2, 1.55], [-1.05, 1.64], [0.15, 1.64], [0.35, 1.56]], 1.5),
    ]), count, paint);
    this.glass = instanced(scene, profile([[-1.75, 1.02], [-1.15, 1.57], [0.3, 1.57], [1.1, 1.02]], 1.74, 0.14), count,
      new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 0.85 }));
    const tyre = x => merge([new THREE.CylinderGeometry(0.37, 0.37, 0.26, 16).rotateZ(Math.PI / 2).translate(x, 0, 0)]);
    const rubber = new THREE.MeshStandardMaterial({ roughness: 0.9 }), alloy = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.8 });
    const hub = merge([new THREE.CylinderGeometry(0.22, 0.22, 0.28, 10).rotateZ(Math.PI / 2), new THREE.BoxGeometry(0.29, 0.44, 0.07)]);
    // tyre and hub are separate so each of the four wheels can spin and steer
    this.tyres = instanced(scene, tyre(0), count * 4, rubber);
    this.hubs = instanced(scene, hub, count * 4, alloy);
    this.headlights = instanced(scene, merge([boxAt(0.42, 0.14, 0.06, -0.62, 0.76, 2.33), boxAt(0.42, 0.14, 0.06, 0.62, 0.76, 2.33)]), count, new THREE.MeshBasicMaterial());
    this.taillights = instanced(scene, merge([boxAt(0.4, 0.14, 0.06, -0.66, 0.84, -2.36), boxAt(0.4, 0.14, 0.06, 0.66, 0.84, -2.36)]), count, new THREE.MeshBasicMaterial());
    for (let i = 0; i < count; i++) {
      this.glass.setColorAt(i, color.set(0x2b3a48)); this.headlights.setColorAt(i, color.set(0xe8ecf0));
      for (let k = 0; k < 4; k++) { this.tyres.setColorAt(i * 4 + k, color.set(0x141416)); this.hubs.setColorAt(i * 4 + k, color.set(0xb8bcc2)); }
    }
    this.list = Array.from({ length: count }, (_, i) => ({ i, pos: new V(), v: new V(), rot: new THREE.Euler(0, 0, 0, 'YXZ'), spin: new V() }));
  }
  start(x, z) { for (const c of this.list) this.spawn(c, x, z, 25); this.balanceIn = 0; }
  // Quiet neighbourhoods get a handful of cars, busy ones a full set.
  balance(dt, focus) {
    if ((this.balanceIn = (this.balanceIn || 0) - dt) > 0) return;
    this.balanceIn = 2;
    const target = Math.round(clamp(this.roads.density(this.roads.edges, focus.x, focus.z, 'cars') * 1.4, 0.12, 1) * this.list.length);
    let active = this.list.filter(c => !c.off).length;
    for (const c of this.list) {
      if (active < target && c.off) { this.spawn(c, focus.x, focus.z, 110); active++; }
      else if (active > target && !c.off && !c.wreck && !c.panic && Math.hypot(c.pos.x - focus.x, c.pos.z - focus.z) > 140) {
        c.off = true; c.pos.set(1e5, 0, 1e5); this.hide(c); active--;
      }
    }
  }
  hide(c) {
    m4.makeScale(0, 0, 0);
    for (const m of [this.body, this.glass, this.headlights, this.taillights]) m.setMatrixAt(c.i, m4);
    for (let k = 0; k < 4; k++) { this.tyres.setMatrixAt(c.i * 4 + k, m4); this.hubs.setMatrixAt(c.i * 4 + k, m4); }
  }
  spawn(c, x, z, min = 150) {
    c.off = false;
    let e;
    for (let tries = 0; tries < 8; tries++) {
      e = this.roads.near(this.roads.edges, x, z, min, 320) || pick(this.roads.edges);
      if (!this.list.some(o => o !== c && o.edge && !o.off && Math.hypot(o.pos.x - e.a.x, o.pos.z - e.a.z) < 9)) break;
    }
    c.route = [e]; c.s = Math.random() * e.len; c.edge = e;
    c.speed = 0; c.cruise = rand(8, 13); c.panic = 0; c.wreck = false; c.hp = 40; c.timer = 0;
    c.avoid = 0; c.steer = 0; c.reverse = 0; c.stuck = 0; c.roll = 0; c.braking = false;
    c.pos.set(e.a.x + e.dx * c.s - e.dz * e.lane, 0, e.a.z + e.dz * c.s + e.dx * e.lane);
    c.yaw = Math.atan2(e.dx, e.dz); c.rot.set(0, c.yaw, 0); c.v.set(0, 0, 0);
    const streetcar = Math.random() < 0.06;
    this.body.setColorAt(c.i, color.set(streetcar ? 0xa81c22 : pick([0xcfd0cd, 0x16181c, 0x73787f, 0x7a1618, 0x17305c, 0xe8e8e4, 0x2b4538, 0x9a9ea3])));
    this.glass.setColorAt(c.i, color.set(0x2b3a48));
    this.body.instanceColor.needsUpdate = this.glass.instanceColor.needsUpdate = true;
  }
  // Decide turns a few blocks ahead so the driver can steer into them.
  extend(c) {
    let total = -c.s;
    for (const e of c.route) total += e.len;
    while (total < 40 && c.route.length < 12) {
      const last = c.route.at(-1), node = last.b;
      let opts = node.out.filter(e => e.b !== last.a);
      if (!opts.length) opts = node.any; // dead end: turn around
      if (!opts.length) break;
      // panicked drivers head away from the danger, others mostly go straight
      const score = e => c.panic ? (e.b.x - c.fx) ** 2 + (e.b.z - c.fz) ** 2 : e.dx * last.dx + e.dz * last.dz + e.cars + Math.random() * 1.5;
      const next = opts.reduce((a, b) => score(a) > score(b) ? a : b);
      c.route.push(next); total += next.len;
    }
  }
  // Point `ahead` metres further along the route, in the correct lane
  along(c, ahead, offset) {
    let s = c.s + ahead, k = 0;
    while (s > c.route[k].len && k < c.route.length - 1) s -= c.route[k++].len;
    const e = c.route[k], side = e.lane + offset;
    return { x: e.a.x + e.dx * s - e.dz * side, z: e.a.z + e.dz * s + e.dx * side, e };
  }
  scare(x, z, radius) {
    for (const c of this.list) if (!c.wreck && Math.hypot(c.pos.x - x, c.pos.z - z) < radius) {
      if (!c.panic) c.route.length = 1; // rethink where to go
      c.panic = 14; c.fx = x; c.fz = z;
    }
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

  // Nearest thing in this car's way: {gap, side} in the car's own frame
  obstacle(c, obstacles, range) {
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    let best = null;
    for (const o of obstacles) {
      if (o.ref === c) continue;
      const dx = o.x - c.pos.x, dz = o.z - c.pos.z;
      if (Math.abs(dx) > range + 8 || Math.abs(dz) > range + 8) continue;
      // positive side = to the driver's right
      const ahead = dx * fx + dz * fz, side = -dx * fz + dz * fx;
      if (ahead < 0.5 || Math.abs(side) > o.r + 1.1) continue;
      const gap = ahead - o.r - 2.4;
      if (gap < range && (!best || gap < best.gap)) best = { gap, side, r: o.r, o };
    }
    return best;
  }

  drive(c, dt, obstacles) {
    this.extend(c);
    const first = c.route[0];
    const near = this.obstacle(c, obstacles, 6 + Math.abs(c.speed) * 1.7);
    let want = c.panic ? 19 : c.cruise, avoid = 0;
    if (near) {
      if (c.panic) { // swerve around it, on whichever side has more room
        const dir = near.side > 0.3 ? -1 : near.side < -0.3 ? 1 : -1;
        avoid = clamp(c.avoid + dir * (near.r + 2.4 - Math.abs(near.side)), -8, 8);
        want = near.gap < 2 ? 3 : Math.min(want, 6 + near.gap);
      } else {
        want = near.gap < 1 ? 0 : Math.min(want, Math.sqrt(2 * 5 * (near.gap - 1))); // brake to a stop
        // Nobody waits forever behind a wreck or in a deadlock: ease around it.
        const other = near.o.ref;
        if (other && c.waited > (other.wreck ? 3 : 12)) { avoid = near.side > 0 ? -3.5 : 3.5; want = 3; }
      }
    } else if (c.panic && c.avoid && this.obstacle(c, obstacles, 25)) avoid = c.avoid;
    c.waited = !c.panic && near && Math.abs(c.speed) < 3.5 ? (c.waited || 0) + dt : 0;
    c.avoid += clamp(avoid - c.avoid, -7 * dt, 7 * dt);

    const look = 4 + Math.abs(c.speed) * 0.45;
    const target = this.along(c, look, c.avoid);
    // slow down for corners
    const corner = this.along(c, look + 9, 0).e, turn = Math.acos(clamp(first.dx * corner.dx + first.dz * corner.dz, -1, 1));
    want = Math.min(want, turn > 0.35 ? (c.panic ? 11 : 6) : 99);

    const dx = target.x - c.pos.x, dz = target.z - c.pos.z, dist = Math.hypot(dx, dz) || 1;
    const alpha = angleDiff(Math.atan2(dx, dz), c.yaw);
    let curve = clamp(Math.abs(alpha) > Math.PI / 2 ? Math.sign(alpha) : 2 * Math.sin(alpha) / dist, -MAX_CURVE, MAX_CURVE);

    // a fleeing driver who is boxed in backs up and tries again
    c.stuck = c.panic && Math.abs(c.speed) < 1 ? c.stuck + dt : 0;
    if (c.stuck > 1.2) { c.reverse = 1.4; c.stuck = 0; }
    if (c.reverse > 0) { c.reverse -= dt; want = -5; curve = -curve; }

    const before = c.speed;
    c.speed += clamp(want - c.speed, -(c.panic ? 14 : 9) * dt, (c.panic ? 7 : 3.2) * dt);
    if (want === 0 && c.speed < 0.3) c.speed = 0;
    c.braking = c.speed < before - 2 * dt || c.speed === 0;
    // cars only move where their wheels point
    c.yaw += curve * c.speed * dt;
    c.pos.x += Math.sin(c.yaw) * c.speed * dt; c.pos.z += Math.cos(c.yaw) * c.speed * dt;
    const ox = c.pos.x, oz = c.pos.z;
    if (this.world.collide(c.pos, 1.1, 1)) c.speed *= Math.hypot(c.pos.x - ox, c.pos.z - oz) > 0.02 ? 0.8 : 1;
    c.steer += (Math.atan(curve * WHEELBASE) - c.steer) * Math.min(1, dt * 10);
    c.roll += (clamp(curve * c.speed * c.speed * 0.004, -0.07, 0.07) - c.roll) * Math.min(1, dt * 5);
    c.rot.set(0, c.yaw, c.roll);

    // progress along the route
    const e = c.route[0], t = (c.pos.x - e.a.x) * e.dx + (c.pos.z - e.a.z) * e.dz;
    c.s = Math.max(c.s, Math.min(t, e.len + 1));
    const turnIn = c.route[1] && Math.abs(e.dx * c.route[1].dx + e.dz * c.route[1].dz) < 0.9 ? 3 : 0.5;
    if (c.s > e.len - turnIn && c.route.length > 1) { c.route.shift(); c.s = Math.max(0, (c.pos.x - c.route[0].a.x) * c.route[0].dx + (c.pos.z - c.route[0].a.z) * c.route[0].dz); }
    c.edge = c.route[0];
    const cur = c.edge, off = Math.abs(-(c.pos.x - cur.a.x) * cur.dz + (c.pos.z - cur.a.z) * cur.dx);
    c.lost = off > 22 || (off > 12 && !c.panic) ? (c.lost || 0) + dt : 0;
  }

  update(dt, focus, player, extra = []) {
    this.balance(dt, focus);
    const obstacles = extra.concat(this.list.filter(c => !c.off).map(c => ({ x: c.pos.x, z: c.pos.z, r: c.wreck ? 1.6 : 1, ref: c })));
    if (!player.flying) {
      // a long hull is better described by a few circles than one
      const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
      for (const k of [-2.2, 0, 2.2]) obstacles.push({ x: player.pos.x + fx * k, z: player.pos.z + fz * k, r: player.radius * 0.75 });
    }
    for (const c of this.list) {
      if (c.off) continue;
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
        c.panic = Math.max(0, c.panic - dt);
        if (far || c.lost > 4) this.spawn(c, focus.x, focus.z);
        this.drive(c, dt, obstacles);
      }
      this.pose(c, dt);
    }
    for (const m of [this.body, this.glass, this.tyres, this.hubs, this.headlights, this.taillights]) m.instanceMatrix.needsUpdate = true;
    this.taillights.instanceColor.needsUpdate = true;
  }

  pose(c, dt) {
    dummy.position.copy(c.pos); dummy.rotation.copy(c.rot); dummy.scale.set(1, c.wreck ? 0.82 : 1, 1); dummy.updateMatrix();
    for (const m of [this.body, this.glass, this.headlights, this.taillights]) m.setMatrixAt(c.i, dummy.matrix);
    this.taillights.setColorAt(c.i, color.set(c.wreck ? 0x111111 : c.braking ? 0xff2418 : 0x5c0d0a));
    c.wheel = (c.wheel || 0) + (c.speed || 0) * dt / 0.37;
    const base = dummy.matrix.clone();
    [[-0.86, 1.45], [0.86, 1.45], [-0.86, -1.45], [0.86, -1.45]].forEach(([x, z], k) => {
      dummy.position.set(x, 0.37, z); dummy.rotation.set(c.wreck ? 0 : c.wheel, k < 2 && !c.wreck ? c.steer : 0, 0, 'YXZ'); dummy.scale.setScalar(1); dummy.updateMatrix();
      m4.multiplyMatrices(base, dummy.matrix);
      this.tyres.setMatrixAt(c.i * 4 + k, m4); this.hubs.setMatrixAt(c.i * 4 + k, m4);
    });
    dummy.rotation.order = 'XYZ';
  }
}
