import * as THREE from '../vendor/three.module.min.js';
import { rand, pick, clamp, angleDiff } from './util.js';
import { loft, merge } from './geom.js';
import { Path } from './lanes.js';
import { PHOTO } from './graphics.js';

const V = THREE.Vector3, HALF = Math.PI / 2;
const dummy = new THREE.Object3D(), m4 = new THREE.Matrix4(), color = new THREE.Color();

function instanced(scene, geo, n, mat) {
  const m = new THREE.InstancedMesh(geo, mat, n);
  m.frustumCulled = false; m.castShadow = true;
  m4.makeScale(0, 0, 0);
  for (let i = 0; i < n; i++) { m.setColorAt(i, color.set(0xffffff)); m.setMatrixAt(i, m4); }
  scene.add(m);
  return m;
}
const boxAt = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// Three body styles. glass/roof describe the greenhouse, w the wheel positions.
const STYLES = [
  { name: 'sedan', body: [[-2.35, 0.7, 0.5, 0.9], [-2.2, 0.9, 0.34, 1.04, 4], [-1.2, 0.95, 0.3, 1.06, 5], [1.0, 0.95, 0.3, 1.02, 5], [2.05, 0.9, 0.34, 0.86, 4], [2.35, 0.72, 0.42, 0.7]],
    glass: [[-1.7, 0.8, 0.98, 1.08, 4], [-0.95, 0.76, 0.98, 1.52, 3.5], [0.2, 0.76, 0.98, 1.54, 3.5], [1.15, 0.82, 0.96, 1.04, 4]], roof: [-0.95, 0.2, 1.52, 0.72], z: 1.45, hl: 2.35, r: 0.36 },
  { name: 'suv', body: [[-2.3, 0.8, 0.55, 1.1], [-2.2, 0.96, 0.4, 1.2, 5], [1.1, 0.97, 0.38, 1.16, 5], [2.05, 0.93, 0.42, 1.0, 4], [2.3, 0.75, 0.5, 0.82]],
    glass: [[-2.22, 0.86, 1.14, 1.72, 5], [-1.9, 0.86, 1.14, 1.88, 5], [0.25, 0.85, 1.14, 1.9, 5], [1.2, 0.86, 1.12, 1.2, 4]], roof: [-1.9, 0.25, 1.88, 0.8], z: 1.5, hl: 2.3, r: 0.4 },
  { name: 'van', body: [[-2.5, 0.85, 0.5, 1.5, 6], [-2.4, 1.0, 0.4, 1.6, 7], [1.4, 1.0, 0.4, 1.55, 7], [2.2, 0.95, 0.42, 1.15, 5], [2.5, 0.8, 0.5, 0.9]],
    glass: [[-2.35, 0.96, 1.5, 2.12, 7], [0.9, 0.96, 1.5, 2.15, 7], [1.95, 0.9, 1.3, 1.45, 5]], roof: [-2.4, 0.95, 2.12, 0.96], z: 1.65, hl: 2.5, r: 0.4 },
];

export class Traffic {
  constructor(scene, world, roads, fx, count = 130) {
    this.world = world; this.roads = roads; this.fx = fx; this.wrecked = 0; this.time = 0;
    const paint = PHOTO ? new THREE.MeshPhysicalMaterial({ roughness: 0.4, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.07 }) : new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.45 });
    const glass = new THREE.MeshStandardMaterial({ roughness: 0.05, metalness: 0.9 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.8 });
    this.styles = STYLES.map(s => {
      const [z0, z1, y, hw] = s.roof;
      const arches = [];
      for (const x of [-0.93, 0.93]) for (const z of [-s.z, s.z]) arches.push(new THREE.TorusGeometry(s.r + 0.07, 0.07, 6, 16, Math.PI).rotateY(HALF).translate(x, s.r, z));
      const mirrors = [boxAt(0.22, 0.14, 0.12, -1.05, 1.12, 0.85), boxAt(0.22, 0.14, 0.12, 1.05, 1.12, 0.85)];
      return { ...s,
        bodyMesh: instanced(scene, merge([loft(s.body), loft([[z0, hw * 0.94, y - 0.07, y + 0.05, 4], [(z0 + z1) / 2, hw, y - 0.05, y + 0.09, 4], [z1, hw * 0.94, y - 0.07, y + 0.05, 4]])]), count, paint),
        glassMesh: instanced(scene, loft(s.glass), count, glass),
        trimMesh: instanced(scene, merge([...arches, ...mirrors, boxAt(1.7, 0.2, 0.14, 0, 0.5, s.hl - 0.04), boxAt(1.7, 0.2, 0.14, 0, 0.55, -s.hl + 0.03), boxAt(0.9, 0.18, 0.05, 0, 0.7, s.hl + 0.01), boxAt(1.86, 0.1, s.z * 1.4, 0, 0.38, 0)]), count, trim),
        lampMesh: instanced(scene, merge([boxAt(0.4, 0.13, 0.08, -0.52, 0.72, s.hl - 0.04), boxAt(0.4, 0.13, 0.08, 0.52, 0.72, s.hl - 0.04)]), count, new THREE.MeshBasicMaterial()),
        tailMesh: instanced(scene, merge([boxAt(0.36, 0.16, 0.08, -0.62, 0.86, -s.hl + 0.03), boxAt(0.36, 0.16, 0.08, 0.62, 0.86, -s.hl + 0.03)]), count, new THREE.MeshBasicMaterial()),
      };
    });
    const tyre = new THREE.LatheGeometry([[0.62, -0.13], [0.92, -0.13], [1, -0.08], [1, 0.08], [0.92, 0.13], [0.62, 0.13]].map(p => new THREE.Vector2(...p)), 20).rotateZ(HALF);
    const spokes = [new THREE.CylinderGeometry(0.62, 0.62, 0.18, 18).rotateZ(HALF)];
    for (let i = 0; i < 5; i++) spokes.push(boxAt(0.08, 0.16, 0.6, 0.11, 0, 0.3).rotateX(i * Math.PI * 2 / 5));
    this.tyres = instanced(scene, tyre, count * 4, new THREE.MeshStandardMaterial({ roughness: 0.95 }));
    this.hubs = instanced(scene, merge(spokes), count * 4, new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.85 }));
    this.list = Array.from({ length: count }, (_, i) => ({ i, off: true, style: i % 7 === 3 ? 2 : i % 3 === 1 ? 1 : 0, pos: new V(), v: new V(), rot: new THREE.Euler(0, 0, 0, 'YXZ'), spin: new V(), yaw: 0, speed: 0, wheelsOff: [] }));
    for (const c of this.list) for (let k = 0; k < 4; k++) { this.tyres.setColorAt(c.i * 4 + k, color.set(0x151517)); this.hubs.setColorAt(c.i * 4 + k, color.set(0xb4b9bf)); }
    this.buildSignalLamps(scene);
  }
  buildSignalLamps(scene) {
    this.heads = this.world.props.signalHeads;
    this.lamps = instanced(scene, new THREE.SphereGeometry(0.17, 8, 6), Math.max(1, this.heads.length), new THREE.MeshBasicMaterial());
  }
  updateSignalLamps() {
    this.heads.forEach((h, i) => {
      const state = this.roads.light(h.signal, h.dx, h.dz, this.time);
      const alive = !h.prop.parts[0].dead;
      m4.makeScale(alive ? 1 : 0, alive ? 1 : 0, alive ? 1 : 0).setPosition(h.x - h.dx * 0.36, state === 'r' ? 5.45 : state === 'y' ? 5.05 : 4.65, h.z - h.dz * 0.36);
      this.lamps.setMatrixAt(i, m4);
      this.lamps.setColorAt(i, color.set(state === 'r' ? 0xff2a1a : state === 'y' ? 0xffb020 : 0x30ff70));
    });
    this.lamps.instanceMatrix.needsUpdate = this.lamps.instanceColor.needsUpdate = true;
  }

  start(x, z) { for (const c of this.list) this.spawn(c, x, z, 25); this.balanceIn = 0; }
  // Quiet neighbourhoods get a handful of cars, busy ones a full set.
  balance(dt, focus) {
    if ((this.balanceIn = (this.balanceIn || 0) - dt) > 0) return;
    this.balanceIn = 2;
    const target = Math.round(clamp(this.roads.density(this.roads.edges, focus.x, focus.z, 'cars') * 1.4, 0.12, 1) * this.list.length);
    let active = this.list.filter(c => !c.off).length;
    for (const c of this.list) {
      if (active < target && c.off) { this.spawn(c, focus.x, focus.z, 110); if (!c.off) active++; }
      else if (active > target && !c.off && !c.wreck && !c.panic && Math.hypot(c.pos.x - focus.x, c.pos.z - focus.z) > 140) { this.remove(c); active--; }
    }
  }
  remove(c) { c.off = true; c.pos.set(1e5, 0, 1e5); this.hide(c); }
  hide(c) {
    m4.makeScale(0, 0, 0);
    const s = this.styles[c.style];
    for (const m of [s.bodyMesh, s.glassMesh, s.trimMesh, s.lampMesh, s.tailMesh]) m.setMatrixAt(c.i, m4);
    for (let k = 0; k < 4; k++) { this.tyres.setMatrixAt(c.i * 4 + k, m4); this.hubs.setMatrixAt(c.i * 4 + k, m4); }
  }
  spawn(c, x, z, min = 150) {
    let e, pos;
    for (let tries = 0; tries < 10; tries++) {
      const edge = this.roads.near(this.roads.edges, x, z, min, 320);
      if (!edge || edge.len < 12 || !this.roads.next(edge).length) continue;
      const path = new Path(Math.random() < 0.5 ? 0 : 1); path.add(edge);
      const s = rand(0, path.length), p = path.at(s);
      if (this.list.some(o => o !== c && !o.off && Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < 10)) continue;
      e = path; c.s = s; pos = p; break;
    }
    if (!e) { this.remove(c); return; }
    c.off = false; c.path = e; c.recent = [];
    c.speed = 0; c.cruise = rand(8, 13.5); c.panic = 0; c.wreck = false; c.hp = 40; c.timer = 0;
    c.queued = 0; c.avoid = 0; c.steer = 0; c.reverse = 0; c.stuck = 0; c.roll = 0; c.braking = false; c.blocker = null; c.waited = 0; c.ended = 0;
    c.wheelsOff = []; c.v.set(0, 0, 0);
    c.pos.set(pos.x, 0, pos.z); c.yaw = Math.atan2(pos.tx, pos.tz); c.rot.set(0, c.yaw, 0);
    const s = this.styles[c.style];
    s.bodyMesh.setColorAt(c.i, color.set(c.style === 2 && Math.random() < 0.6 ? 0xe4e5e1 : pick([0xcfd0cd, 0x16181c, 0x73787f, 0x7a1618, 0x17305c, 0xe8e8e4, 0x2b4538, 0x9a9ea3])));
    s.glassMesh.setColorAt(c.i, color.set(0x2b3a48));
    s.bodyMesh.instanceColor.needsUpdate = s.glassMesh.instanceColor.needsUpdate = true;
  }
  // Choose streets a few blocks ahead
  extend(c) {
    const path = c.path;
    while (path.length - c.s < 55) {
      const last = path.last, opts = this.roads.next(last);
      if (!opts.length) return false;
      // fleeing drivers head away from the danger; others mostly go straight and avoid loops
      const score = e => (c.panic ? ((e.b.x - c.fx) ** 2 + (e.b.z - c.fz) ** 2) / 500 : (e.dx * last.dx + e.dz * last.dz) * 1.2 + e.cars + Math.random() * 1.6)
        - (c.recent.includes(e.b) ? 40 : 0) - (this.roads.next(e).length ? 0 : 20);
      let best = opts[0], top = -Infinity;
      for (const e of opts) { const v = score(e); if (v > top) { top = v; best = e; } }
      c.recent.push(best.b); if (c.recent.length > 14) c.recent.shift();
      path.add(best);
    }
    return true;
  }
  scare(x, z, radius) {
    for (const c of this.list) if (!c.off && !c.wreck && Math.hypot(c.pos.x - x, c.pos.z - z) < radius) { c.panic = 14; c.fx = x; c.fz = z; }
  }
  destroy(c, vx, vy, vz) {
    if (!c.wreck) {
      c.wreck = true; c.timer = 0; this.wrecked++;
      const s = this.styles[c.style];
      s.bodyMesh.setColorAt(c.i, color.set(0x24211f)); s.glassMesh.setColorAt(c.i, color.set(0x0c0c0c));
      s.bodyMesh.instanceColor.needsUpdate = s.glassMesh.instanceColor.needsUpdate = true;
      this.fx.explosion(c.pos.x, 1.5, c.pos.z, 4); this.fx.fireAt(c.pos.x, 1.2, c.pos.z, 30);
      // one or two wheels and a few panels tear off
      c.wheelsOff = [Math.random() * 4 | 0]; if (Math.random() < 0.5) c.wheelsOff.push((c.wheelsOff[0] + 1) % 4);
      for (const _ of c.wheelsOff) this.onWheel?.(c, s.r);
      for (let k = 0; k < 7; k++) this.fx.debris.add(c.pos.x, 1.2, c.pos.z, rand(0.5, 1.5), 0.08, rand(0.4, 1.1), k % 3 ? 0x2a2725 : 0x9fc3d6, rand(-8, 8), rand(2, 10), rand(-8, 8));
      this.onExplode?.(c);
    }
    c.v.x += vx; c.v.y += vy; c.v.z += vz;
    c.spin.set(rand(-1, 1) * vy * 0.25, rand(-2, 2), rand(-1, 1) * vy * 0.25);
  }
  blast(x, y, z, radius) {
    for (const c of this.list) {
      if (c.off) continue;
      const dx = c.pos.x - x, dz = c.pos.z - z, d = Math.hypot(dx, c.pos.y + 1 - y, dz);
      if (d > radius + 1.5) continue;
      const f = (1 - d / (radius + 1.5)) * radius * 2.2;
      c.hp -= radius * 14;
      if (c.hp <= 0) this.destroy(c, dx / (d || 1) * f, f * 0.7, dz / (d || 1) * f);
    }
  }
  shoot(c, dmg) {
    const s = this.styles[c.style];
    s.glassMesh.setColorAt(c.i, color.set(0x0c0f12)); s.glassMesh.instanceColor.needsUpdate = true;
    if (!c.wreck && (c.hp -= dmg) <= 0) this.destroy(c, 0, 5, 0);
  }
  raycast(o, d, max) {
    let best = max, hit = null;
    for (const c of this.list) {
      if (c.off) continue;
      // ray against the car's oriented box
      const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw), ox = o.x - c.pos.x, oz = o.z - c.pos.z;
      const lo = [ox * cos - oz * sin, o.y - c.pos.y - 0.9, ox * sin + oz * cos], ld = [d.x * cos - d.z * sin, d.y, d.x * sin + d.z * cos];
      const half = [1, 0.85, this.styles[c.style].hl];
      let t0 = 0, t1 = best;
      for (let k = 0; k < 3 && t0 <= t1; k++) {
        const a = (-half[k] - lo[k]) / (ld[k] || 1e-9), b = (half[k] - lo[k]) / (ld[k] || 1e-9);
        t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      }
      if (t0 <= t1 && t0 < best) { best = t0; hit = c; }
    }
    return hit ? { t: best, car: hit, point: o.clone().addScaledVector(d, best) } : null;
  }

  // Distance to the first obstacle along the car's own driving line
  ahead(c, obstacles, offset, range) {
    const near = obstacles.filter(o => o.ref !== c && Math.abs(o.x - c.pos.x) < range + 8 && Math.abs(o.z - c.pos.z) < range + 8);
    if (!near.length) return null;
    for (let d = 2.5; d <= range; d += 1.5) {
      const p = c.path.at(c.s + d), x = p.x - p.tz * offset, z = p.z + p.tx * offset;
      for (const o of near) {
        if ((o.x - c.pos.x) * Math.sin(c.yaw) + (o.z - c.pos.z) * Math.cos(c.yaw) < 0.5) continue;
        if (Math.hypot(o.x - x, o.z - z) < o.r + 1.05) {
          // two drivers blocking each other: the lower number goes first
          if (o.ref?.blocker === c && c.i < o.ref.i) continue;
          return { gap: d - 2.6, o };
        }
      }
    }
    return null;
  }

  drive(c, dt, obstacles) {
    const path = c.path, open = this.extend(c);
    const range = 7 + Math.abs(c.speed) * 1.6;
    const block = this.ahead(c, obstacles, c.avoid, range);
    c.blocker = block?.o.ref || null;
    let want = c.top ?? (c.panic ? 19 : c.cruise), avoid = 0;
    if (block) {
      if (c.panic) { // look for a way round
        const free = [2.8, -2.8, 4.8, -4.8, 7, -7].find(o => !this.ahead(c, obstacles, o, range) && !this.blocked(c, o));
        if (free !== undefined) { avoid = free; want = Math.min(want, 8 + block.gap); }
        else { avoid = c.avoid; want = Math.max(0, Math.sqrt(2 * 8 * Math.max(0, block.gap - 0.5))); }
      } else {
        want = block.gap < 0.8 ? 0 : Math.min(want, Math.sqrt(2 * 4 * (block.gap - 0.8)));
        avoid = c.avoid;
        // calm drivers only squeeze past wrecks and long deadlocks
        const other = block.o.ref;
        if (other && c.waited > (other.wreck ? 3 : 14)) { avoid = -3.4; want = 3; }
      }
    } else if (c.avoid && this.ahead(c, obstacles, 0, range + 6)) avoid = c.avoid;
    // how many cars back from a red light we are (0 = not queuing for one)
    const ahead = c.blocker?.queued;
    c.queued = block && ahead > 0 && ahead < 14 ? ahead + 1 : 0;

    // red lights (fleeing drivers run them)
    const stop = path.stops.find(s => s.s > c.s + 0.5);
    if (stop && !c.panic) {
      const gap = stop.s - c.s - 2.4, state = this.roads.light(stop.signal, stop.dx, stop.dz, this.time);
      if (gap > -0.5 && gap < 45 && (state === 'r' || (state === 'y' && gap > c.speed * 1.2))) {
        want = Math.min(want, gap < 0.6 ? 0 : Math.sqrt(2 * 3.5 * gap));
        if (!block) c.queued = 1;
      }
    }
    c.waited = !c.panic && block && !c.queued && Math.abs(c.speed) < 3.5 ? c.waited + dt : Math.max(0, c.waited - dt * 0.3);
    // slow for bends
    const here = path.at(c.s + 1), far = path.at(c.s + 6 + Math.abs(c.speed));
    const bend = Math.acos(clamp(here.tx * far.tx + here.tz * far.tz, -1, 1));
    if (bend > 0.3) want = Math.min(want, c.panic ? 11 : 6.5);
    if (c.top === 0) want = 0;
    if (!open && path.length - c.s < 12) want = Math.min(want, Math.max(0, path.length - c.s - 2));

    c.stuck = c.panic && Math.abs(c.speed) < 0.8 ? c.stuck + dt : 0;
    if (c.stuck > 1.5) { c.reverse = 1.3; c.stuck = 0; }
    if (c.reverse > 0) { c.reverse -= dt; want = -4; }

    const before = c.speed;
    c.speed += clamp(want - c.speed, -(c.panic ? 13 : 7) * dt, (c.panic ? 7 : 2.8) * dt);
    if (want === 0 && c.speed < 0.3) c.speed = 0;
    c.braking = c.speed < before - 1.5 * dt || c.speed === 0;
    const advance = c.speed * dt;
    c.s = clamp(c.s + advance, path.pts[0].s, path.length);
    const oldAvoid = c.avoid;
    // lateral movement only while rolling, like a real steering input
    const slide = Math.abs(c.speed) * 0.4 * dt;
    c.avoid += clamp(avoid - c.avoid, -slide, slide);

    // front and rear axles both sit on the line, so the body swings through turns naturally
    const front = path.at(c.s + 1.45), rear = path.at(c.s - 1.45), mid = path.at(c.s);
    const x = (front.x + rear.x) / 2 - mid.tz * c.avoid, z = (front.z + rear.z) / 2 + mid.tx * c.avoid;
    let yaw = Math.atan2(front.x - rear.x, front.z - rear.z);
    if (Math.abs(advance) > 1e-4) yaw -= Math.atan2(c.avoid - oldAvoid, Math.abs(advance)) * Math.sign(advance);
    const turned = angleDiff(yaw, c.yaw), maxTurn = Math.abs(advance) / 3.2 + 0.002;
    const step = clamp(turned, -maxTurn, maxTurn);
    c.yaw += step;
    c.pos.set(x, 0, z);
    const curve = Math.abs(advance) > 0.01 ? step / advance : 0;
    c.steer += (clamp(Math.atan(curve * 2.9), -0.6, 0.6) - c.steer) * Math.min(1, dt * 8);
    c.roll += (clamp(curve * c.speed * c.speed * 0.004, -0.06, 0.06) - c.roll) * Math.min(1, dt * 5);
    c.rot.set(0, c.yaw, c.roll);
    path.trim(c.s);
    c.ended = !open && path.length - c.s < 4 ? c.ended + dt : 0;
  }
  blocked(c, offset) {
    const p = c.path.at(c.s + 7);
    return !!this.world.buildingAt(p.x - p.tz * offset, p.z + p.tx * offset, 1);
  }
  // Moved by a collision: express the shove in path coordinates
  shove(c, dx, dz) {
    if (c.wreck) { c.pos.x += dx; c.pos.z += dz; return; }
    const p = c.path.at(c.s);
    c.s = clamp(c.s + dx * p.tx + dz * p.tz, c.path.pts[0].s, c.path.length);
    c.avoid = clamp(c.avoid - dx * p.tz + dz * p.tx, -8, 8);
    c.pos.x += dx; c.pos.z += dz;
  }

  update(dt, focus, player, extra = []) {
    this.time += dt;
    this.balance(dt, focus);
    const obstacles = [...extra];
    for (const c of this.list) if (!c.off) {
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      for (const k of [-1.2, 1.2]) obstacles.push({ x: c.pos.x + fx * k, z: c.pos.z + fz * k, r: 0.9, ref: c });
    }
    if (!player.flying) {
      // a long hull is better described by a few circles than one
      const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw), m = player.model;
      for (const k of [-0.65, 0, 0.65]) obstacles.push({ x: player.pos.x + fx * k * m.hl, z: player.pos.z + fz * k * m.hl, r: m.hw });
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
          c.yaw = c.rot.y;
        }
        if (c.timer > 60 || (far && c.timer > 8)) this.spawn(c, focus.x, focus.z);
      } else {
        c.panic = Math.max(0, c.panic - dt);
        const seen = Math.hypot(c.pos.x - focus.x, c.pos.z - focus.z);
        if (far || (c.ended > (seen > 90 ? 0 : 6))) this.spawn(c, focus.x, focus.z);
        else this.drive(c, dt, obstacles);
      }
      if (!c.off) this.pose(c, dt);
    }
    for (const s of this.styles) {
      for (const m of [s.bodyMesh, s.glassMesh, s.trimMesh, s.lampMesh, s.tailMesh]) m.instanceMatrix.needsUpdate = true;
      s.tailMesh.instanceColor.needsUpdate = true;
    }
    this.tyres.instanceMatrix.needsUpdate = this.hubs.instanceMatrix.needsUpdate = true;
    this.updateSignalLamps();
  }

  pose(c, dt) {
    const s = this.styles[c.style];
    dummy.position.copy(c.pos); dummy.rotation.copy(c.rot); dummy.scale.set(1, c.wreck ? 0.8 : 1, 1); dummy.updateMatrix();
    for (const m of [s.bodyMesh, s.glassMesh, s.trimMesh, s.lampMesh, s.tailMesh]) m.setMatrixAt(c.i, dummy.matrix);
    s.tailMesh.setColorAt(c.i, color.set(c.wreck ? 0x111111 : c.braking ? 0xff2418 : 0x5c0d0a));
    c.wheel = (c.wheel || 0) + (c.speed || 0) * dt / s.r;
    const base = dummy.matrix.clone();
    [[-0.86, s.z], [0.86, s.z], [-0.86, -s.z], [0.86, -s.z]].forEach(([x, z], k) => {
      dummy.position.set(x, s.r, z); dummy.rotation.set(c.wreck ? 0 : c.wheel, k < 2 && !c.wreck ? c.steer : 0, 0, 'YXZ');
      dummy.scale.setScalar(c.wheelsOff.includes(k) ? 0 : s.r); dummy.updateMatrix();
      m4.multiplyMatrices(base, dummy.matrix);
      this.tyres.setMatrixAt(c.i * 4 + k, m4); this.hubs.setMatrixAt(c.i * 4 + k, m4);
    });
    dummy.rotation.order = 'XYZ';
  }
}
