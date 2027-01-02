import * as THREE from '../vendor/three.module.min.js';
import { rand, pick, clamp, angleDiff } from './util.js';
import { Path } from './lanes.js';
import { MODELS } from './assets3d.js';
import { carve, crumple } from './damage.js';
import { merge as mergeAll } from './geom.js';

const merge2 = (a, b) => mergeAll([a, b]);

const V = THREE.Vector3;
const dummy = new THREE.Object3D(), m4 = new THREE.Matrix4(), color = new THREE.Color(), UP = new V(0, 1, 0);
const MAX_DAMAGED = 28;

// model name, share of traffic, mass, paint tints (multiplied with the texture)
const NEUTRAL = [0xffffff, 0xffffff, 0xc9ccd1, 0x7d828a, 0x3a3d42, 0x8e2424, 0x28457f, 0x26282b];
const TYPES = [
  ['sedan', 22, 1.6, NEUTRAL], ['coupe', 14, 1.5, NEUTRAL], ['taxi', 8, 1.6, [0xffffff]], ['suv', 18, 2.2, [0xffffff, 0xd8d8d8]],
  ['crossover', 14, 1.8, [0xffffff, 0xbfc4cc]], ['pickup', 9, 2.4, [0xffffff, 0xc4c4c4]], ['van', 9, 2.8, [0xffffff, 0xffffff, 0xd0d2d4, 0x7f9cc8]], ['bus', 3, 9, [0xffffff]],
];

function instanced(scene, geo, n, mat) {
  const m = new THREE.InstancedMesh(geo, mat, n);
  m.frustumCulled = false; m.castShadow = m.receiveShadow = true;
  m4.makeScale(0, 0, 0);
  for (let i = 0; i < n; i++) { m.setColorAt(i, color.set(0xffffff)); m.setMatrixAt(i, m4); }
  scene.add(m);
  return m;
}
const boxAt = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

export class Traffic {
  constructor(scene, world, roads, fx, count = 130, city = '') {
    this.scene = scene; this.world = world; this.roads = roads; this.fx = fx; this.wrecked = 0; this.time = 0;
    this.damaged = [];
    // spread the types evenly through the list
    const total = TYPES.reduce((s, t) => s + t[1], 0), have = TYPES.map(() => 0);
    const styleOf = Array.from({ length: count }, (_, i) => {
      let best = 0;
      TYPES.forEach((t, k) => { if (t[1] / total * (i + 1) - have[k] > TYPES[best][1] / total * (i + 1) - have[best]) best = k; });
      have[best]++;
      return best;
    });
    this.styles = TYPES.map(([name, , mass, paints], k) => {
      const root = MODELS[name], body = root.getObjectByName('body'), n = Math.max(1, have[k]);
      body.geometry.computeBoundingBox();
      const b = body.geometry.boundingBox, hl = b.max.z, hw = b.max.x * 0.93, height = b.max.y;
      const wheels = root.children.filter(o => /^wheel/.test(o.name)).map(w => ({ geo: w.geometry, mat: w.material, at: w.position.clone() }));
      // the taxi fleet is yellow in New York and Chicago
      if (name === 'taxi' && (city === 'newyork' || city === 'chicago')) paints = [0xf6c018];
      return { name, mass, paints, hl, hw, height, body, wheels, r: wheels[0]?.at.y || 0.5, wb: wheels.length ? Math.max(...wheels.map(w => w.at.z)) - Math.min(...wheels.map(w => w.at.z)) : hl * 1.1, next: 0,
        bodyMesh: instanced(scene, body.geometry, n, body.material),
        wheelMesh: wheels.map(w => instanced(scene, w.geo, n, w.mat)),
        tailMesh: instanced(scene, merge2(boxAt(0.3, 0.11, 0.06, -hw * 0.68, height * 0.5, b.min.z + 0.01), boxAt(0.3, 0.11, 0.06, hw * 0.68, height * 0.5, b.min.z + 0.01)), n, new THREE.MeshBasicMaterial()),
      };
    });
    this.list = styleOf.map((style, i) => ({ i, off: true, style, slot: this.styles[style].next++, pos: new V(), v: new V(), rot: new THREE.Euler(0, 0, 0, 'YXZ'), spin: new V(), yaw: 0, speed: 0, mesh: null, paint: 0xffffff }));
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
  remove(c) { this.mend(c); c.off = true; c.pos.set(1e5, 0, 1e5); this.hide(c); }
  hide(c) {
    m4.makeScale(0, 0, 0);
    const s = this.styles[c.style];
    for (const m of [s.bodyMesh, s.tailMesh, ...s.wheelMesh]) m.setMatrixAt(c.slot, m4);
  }
  spawn(c, x, z, min = 150) {
    this.mend(c);
    const s = this.styles[c.style];
    let found, pos;
    for (let tries = 0; tries < 10; tries++) {
      const edge = this.roads.near(this.roads.edges, x, z, min, 320);
      if (!edge || edge.len < 12 || !this.roads.next(edge).length) continue;
      if (s.name === 'bus' && edge.width < 8) continue;
      const path = new Path(Math.random() < 0.5 ? 0 : 1); path.add(edge);
      const d = rand(0, path.length), p = path.at(d);
      if (this.list.some(o => o !== c && !o.off && Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < s.hl + 9)) continue;
      found = path; c.s = d; pos = p; break;
    }
    if (!found) { c.off = true; c.pos.set(1e5, 0, 1e5); this.hide(c); return; }
    c.off = false; c.path = found; c.recent = [];
    c.cruise = rand(8, 13.5); c.speed = c.cruise * 0.6; c.a = 0;
    c.panic = 0; c.mode = null; c.top = undefined; c.reaction = 0; c.hold = 0; c.turning = 0; c.atLight = 0;
    // temperament: how hard this driver pushes when frightened
    c.nerve = Math.random(); c.fleeSpeed = 12 + c.nerve * 12; c.flee = 3.2 + c.nerve * 2.8; c.patience = c.nerve > 0.6 ? rand(0.1, 0.8) : rand(1.5, 5);
    c.wb = s.wb; c.wreck = false; c.hp = s.name === 'bus' ? 120 : 40; c.timer = 0; c.dents = 0;
    c.queued = 0; c.avoid = 0; c.steer = 0; c.reverse = 0; c.stuck = 0; c.roll = 0; c.braking = false; c.blocker = null; c.waited = 0; c.ended = 0;
    c.v.set(0, 0, 0);
    c.pos.set(pos.x, 0, pos.z); c.yaw = Math.atan2(pos.tx, pos.tz); c.rot.set(0, c.yaw, 0);
    c.paint = pick(s.paints);
    s.bodyMesh.setColorAt(c.slot, color.set(c.paint));
    for (const m of s.wheelMesh) { m.setColorAt(c.slot, color.set(0xffffff)); m.instanceColor.needsUpdate = true; }
    s.bodyMesh.instanceColor.needsUpdate = true;
  }

  // ---------- damage ----------
  // Give a car its own mesh, so it can be dented and pulled apart.
  breakable(c) {
    if (c.mesh) return c.mesh;
    const s = this.styles[c.style], group = new THREE.Group();
    const material = s.body.material.clone(); material.color.set(c.paint);
    const body = new THREE.Mesh(s.body.geometry, material);
    body.castShadow = body.receiveShadow = true;
    group.add(body);
    c.shell = body;
    c.wheelMeshes = s.wheels.map(w => { const m = new THREE.Mesh(w.geo, w.mat); m.position.copy(w.at); m.castShadow = true; m.userData.own = false; group.add(m); return m; });
    group.position.copy(c.pos); group.rotation.copy(c.rot);
    this.scene.add(group);
    c.mesh = group;
    this.hide(c);
    this.damaged.push(c);
    if (this.damaged.length > MAX_DAMAGED) {
      // forget the oldest: wrecks are towed away, dented cars are repaired
      const old = this.damaged[0];
      if (old.wreck) this.remove(old); else this.mend(old);
    }
    return group;
  }
  mend(c) {
    if (!c.mesh) return;
    this.scene.remove(c.mesh);
    c.shell.material.dispose();
    c.mesh = null; c.shell = null; c.wheelMeshes = null;
    this.damaged.splice(this.damaged.indexOf(c), 1);
  }
  dent(c, point, dir, radius, depth) {
    if (c.off) return;
    this.breakable(c);
    crumple(c.shell, point, dir, radius, depth);
  }
  // Tear a section of bodywork off and throw it
  tear(c, test, vx, vy, vz) {
    const piece = carve(c.mesh, c.shell, test);
    if (piece) this.wreckage?.detach(piece, vx, vy, vz);
  }
  panels(c, count, force) {
    const s = this.styles[c.style], { hl, hw, height: h } = s;
    const regions = [
      p => p.z > hl * 0.84 && p.y < h * 0.55, p => p.z < -hl * 0.84 && p.y < h * 0.55,
      p => p.z > hl * 0.48 && p.y > h * 0.48, p => p.z < -hl * 0.62 && p.y > h * 0.52,
      p => p.x < -hw * 0.72 && p.z > -hl * 0.05 && p.z < hl * 0.36 && p.y < h * 0.7, p => p.x > hw * 0.72 && p.z > -hl * 0.05 && p.z < hl * 0.36 && p.y < h * 0.7,
      p => p.x < -hw * 0.72 && p.z > -hl * 0.45 && p.z <= -hl * 0.05 && p.y < h * 0.7, p => p.x > hw * 0.72 && p.z > -hl * 0.45 && p.z <= -hl * 0.05 && p.y < h * 0.7,
    ];
    for (let n = 0; n < count && regions.length; n++)
      this.tear(c, regions.splice(Math.random() * regions.length | 0, 1)[0], rand(-force, force), rand(2, force), rand(-force, force));
    for (let k = 0; k < 10; k++) this.fx.debris.add(c.pos.x + rand(-1, 1), c.pos.y + rand(0.8, 1.6), c.pos.z + rand(-1, 1), rand(0.06, 0.22), 0.03, rand(0.06, 0.22), 0xa9c7d6, rand(-5, 5), rand(0, 6), rand(-5, 5));
  }
  destroy(c, vx, vy, vz, from = null) {
    const force = Math.hypot(vx, vy, vz);
    if (!c.wreck) {
      c.wreck = true; c.timer = 0; this.wrecked++; c.mode = null; c.panic = 0;
      this.breakable(c);
      const s = this.styles[c.style], centre = c.pos.clone(); centre.y += s.height * 0.5;
      const hitFrom = from || centre.clone().sub(new V(vx, vy, vz).setLength(s.hl));
      const dir = centre.clone().sub(hitFrom).normalize();
      // the side facing the blast folds in, and the roof sags
      crumple(c.shell, centre.clone().addScaledVector(dir, -s.hw), dir, 2 + Math.min(1.5, force / 12), 0.35 + Math.min(0.5, force / 40));
      crumple(c.shell, c.pos.clone().setY(c.pos.y + s.height), UP.clone().negate(), s.hw * 1.6, rand(0.1, 0.35));
      this.panels(c, 2 + (Math.random() * 4 | 0), 4 + force * 0.5);
      c.shell.material.color.set(0x24211f); c.shell.material.roughness = 1; c.shell.material.metalness = 0.2;
      // wheels tear away
      const loose = c.wheelMeshes.length ? 1 + (Math.random() < 0.4) : 0;
      for (let k = 0; k < loose; k++) {
        const w = c.wheelMeshes.splice(Math.random() * c.wheelMeshes.length | 0, 1)[0];
        this.wreckage?.detach(w, rand(-9, 9), rand(3, 9), rand(-9, 9));
      }
      this.fx.explosion(c.pos.x, 1.5, c.pos.z, 4); this.fx.fireAt(c.pos.x, 1.2, c.pos.z, 30);
      this.onExplode?.(c);
    }
    c.v.x += vx; c.v.y += vy; c.v.z += vz;
    c.spin.set(rand(-1, 1) * vy * 0.25, rand(-2, 2), rand(-1, 1) * vy * 0.25);
  }
  blast(x, y, z, radius) {
    const from = new V(x, y, z);
    for (const c of this.list) {
      if (c.off) continue;
      const dx = c.pos.x - x, dz = c.pos.z - z, d = Math.hypot(dx, c.pos.y + 1 - y, dz);
      if (d > radius + 2.5) continue;
      const f = Math.max(0, 1 - d / (radius + 2.5)) * radius * 2.2;
      c.hp -= radius * 14 * clamp(1.2 - d / (radius + 2.5), 0, 1) * 1.6;
      if (c.hp <= 0) this.destroy(c, dx / (d || 1) * f, f * 0.7, dz / (d || 1) * f, from);
      else if (d < radius + 1) this.dent(c, new V(c.pos.x - dx / (d || 1), c.pos.y + 1, c.pos.z - dz / (d || 1)), new V(dx, 0, dz).normalize(), 2, 0.3);
    }
  }
  shoot(c, dmg, point = null, dir = null) {
    if (point && dir && (c.dents = (c.dents || 0) + 1) < 30) this.dent(c, point, dir, 0.3, 0.09);
    if (!c.wreck && (c.hp -= dmg) <= 0) this.destroy(c, dir ? dir.x * 3 : 0, 4, dir ? dir.z * 3 : 0, point);
    else if (!c.wreck) this.frighten(c, c.pos.x - (dir?.x || 0) * 20, c.pos.z - (dir?.z || 0) * 20);
  }
  raycast(o, d, max) {
    let best = max, hit = null;
    for (const c of this.list) {
      if (c.off) continue;
      // ray against the car's oriented box
      const s = this.styles[c.style];
      const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw), ox = o.x - c.pos.x, oz = o.z - c.pos.z;
      const lo = [ox * cos - oz * sin, o.y - c.pos.y - s.height / 2, ox * sin + oz * cos], ld = [d.x * cos - d.z * sin, d.y, d.x * sin + d.z * cos];
      const half = [s.hw, s.height / 2, s.hl];
      let t0 = 0, t1 = best;
      for (let k = 0; k < 3 && t0 <= t1; k++) {
        const a = (-half[k] - lo[k]) / (ld[k] || 1e-9), b = (half[k] - lo[k]) / (ld[k] || 1e-9);
        t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      }
      if (t0 <= t1 && t0 < best) { best = t0; hit = c; }
    }
    return hit ? { t: best, car: hit, point: o.clone().addScaledVector(d, best) } : null;
  }

  // ---------- frightened drivers ----------
  frighten(c, x, z) {
    if (c.off || c.wreck || c.mode === 'abandoned') return;
    const d = Math.hypot(c.pos.x - x, c.pos.z - z);
    // it takes a moment to notice, longer the farther away it was
    if (!c.panic) c.reaction = rand(0.25, 1.3) + d / 220;
    else if (c.mode === 'stop' && d < 45) c.hold = Math.min(c.hold, rand(0.3, 1.2));
    c.panic = Math.max(c.panic, rand(12, 22)); c.fx = x; c.fz = z;
  }
  scare(x, z, radius) {
    for (const c of this.list) if (!c.off && !c.wreck && Math.hypot(c.pos.x - x, c.pos.z - z) < radius) this.frighten(c, x, z);
  }
  choose(c) {
    const dx = c.fx - c.pos.x, dz = c.fz - c.pos.z, d = Math.hypot(dx, dz) || 1;
    const toward = (Math.sin(c.yaw) * dx + Math.cos(c.yaw) * dz) / d > 0.35;
    const roll = Math.random(), bus = this.styles[c.style].name === 'bus';
    const weights = bus ? [['flee', 0.65], ['pullover', 0.35]]
      : toward && d < 80 ? [['uturn', 0.34], ['reverse', 0.1], ['pullover', 0.2], ['stop', 0.1], ['flee', 0.18], ['abandon', d < 45 ? 0.08 : 0]]
      : [['flee', 0.66], ['pullover', 0.2], ['stop', 0.07], ['abandon', d < 35 ? 0.1 : 0.01]];
    let sum = roll * weights.reduce((s, w) => s + w[1], 0);
    for (const [mode, w] of weights) if ((sum -= w) <= 0) return mode;
    return 'flee';
  }
  think(c, dt) {
    if (c.mode === 'abandoned') { c.top = 0; return; }
    if (!c.panic) { c.mode = null; c.top = undefined; return; }
    c.panic = Math.max(0, c.panic - dt);
    if (c.reaction > 0) { c.reaction -= dt; return; } // still driving as before
    if (!c.mode) { c.mode = this.choose(c); c.hold = c.mode === 'reverse' ? rand(1.5, 3) : rand(3, 9); }
    c.hold -= dt; c.turning -= dt;
    switch (c.mode) {
      case 'flee': c.top = c.turning > 0 ? 4 : undefined; break;
      case 'pullover': { // ease to the right-hand kerb and stop
        const e = c.path.edgeAt(c.s), kerb = Math.max(0, e.width / 2 - c.path.offsetOf(e) - this.styles[c.style].hw - 0.2);
        c.avoidTo = kerb;
        c.top = Math.abs(c.avoid - kerb) < 0.4 || c.hold < 0 ? 0 : 5;
        break;
      }
      case 'stop': c.top = 0; if (c.hold < 0) { c.mode = Math.random() < 0.85 ? 'flee' : 'abandon'; } break;
      case 'reverse':
        c.top = -4;
        if (c.hold < 0) c.mode = 'uturn';
        break;
      case 'uturn': {
        c.top = 3.2;
        if (c.speed > 3.6 || c.speed < -0.3) break;
        const path = c.path.turnBack(c.pos.x, c.pos.z, c.yaw, c.s);
        c.mode = 'flee';
        if (path) { c.path = path; c.s = 0; c.avoid = 0; c.turning = 3.5; c.recent = []; }
        break;
      }
      case 'abandon':
        c.top = 0;
        if (Math.abs(c.speed) < 0.5) {
          const s = this.styles[c.style];
          this.peds?.bailOut(c.pos.x + Math.cos(c.yaw) * (s.hw + 0.5), c.pos.z - Math.sin(c.yaw) * (s.hw + 0.5), c.fx, c.fz);
          c.mode = 'abandoned'; c.timer = 0;
        }
        break;
    }
  }

  // Choose streets a few blocks ahead
  extend(c) {
    const path = c.path;
    while (path.length - c.s < 55) {
      const last = path.last, opts = this.roads.next(last, c.emergency);
      if (!opts.length) return false;
      // fleeing drivers mostly head away from the danger, each with their own idea of a route
      const score = e => (c.panic ? ((e.b.x - c.fx) ** 2 + (e.b.z - c.fz) ** 2) / 900 + Math.random() * 22 : (e.dx * last.dx + e.dz * last.dz) * 1.2 + e.cars + Math.random() * 1.6)
        - (c.recent.includes(e.b) ? 40 : 0) - (this.roads.next(e).length ? 0 : 20);
      let best = opts[0], top = -Infinity;
      for (const e of opts) { const v = score(e); if (v > top) { top = v; best = e; } }
      c.recent.push(best.b); if (c.recent.length > 14) c.recent.shift();
      path.add(best);
    }
    return true;
  }

  // Distance to the first obstacle along the car's own driving line
  ahead(c, obstacles, offset, range) {
    const near = obstacles.filter(o => o.ref !== c && Math.abs(o.x - c.pos.x) < range + 8 && Math.abs(o.z - c.pos.z) < range + 8);
    if (!near.length) return null;
    const nose = c.emergency ? c.model.hl : this.styles[c.style].hl;
    for (let d = 2.5; d <= range + nose; d += 1.5) {
      const p = c.path.at(c.s + d), x = p.x - p.tz * offset, z = p.z + p.tx * offset;
      for (const o of near) {
        if ((o.x - c.pos.x) * Math.sin(c.yaw) + (o.z - c.pos.z) * Math.cos(c.yaw) < 0.5) continue;
        if (Math.hypot(o.x - x, o.z - z) < o.r + 1.05) {
          // two drivers blocking each other: the lower number goes first
          if (o.ref?.blocker === c && c.i < o.ref.i) continue;
          return { gap: d - nose - 0.4, o };
        }
      }
    }
    return null;
  }

  // Cars are driven like the player's: throttle and brakes build up, the front
  // wheels turn at a limited rate, and the car goes where they point.
  drive(c, dt, obstacles) {
    const open = this.extend(c);
    const path = c.path;
    for (let k = 0; k < 2; k++) { // how far along the line we are
      const here = path.at(c.s);
      c.s = clamp(c.s + (c.pos.x - here.x) * here.tx + (c.pos.z - here.z) * here.tz, path.pts[0].s, path.length);
    }
    const here = path.at(c.s), v = c.speed, fleeing = !c.emergency && c.mode === 'flee';
    const hurried = c.emergency || fleeing;
    const range = 7 + Math.abs(v) * 1.6;
    const block = v > -0.5 ? this.ahead(c, obstacles, c.avoid, range) : null;
    c.blocker = block?.o.ref || null;
    let want = c.top ?? (fleeing ? c.fleeSpeed : c.cruise), avoid = c.mode === 'pullover' && c.panic ? c.avoidTo : 0;
    if (block && want > 0) {
      if (hurried) { // overtake on the left, use the kerb only if there is no other way
        const free = [-3, -4.5, 2.6, -6.5, 4.5].find(o => !this.ahead(c, obstacles, o, range) && !this.blocked(c, o));
        if (free !== undefined) { avoid = free; want = Math.min(want, 7 + Math.max(0, block.gap)); }
        else { avoid = c.avoid; want = Math.max(0, Math.sqrt(2 * 5 * Math.max(0, block.gap - 0.5))); }
      } else {
        want = block.gap < 0.8 ? 0 : Math.min(want, Math.sqrt(2 * 3 * (block.gap - 0.8)));
        avoid = c.avoid;
        // calm drivers only squeeze past wrecks and long deadlocks
        const other = block.o.ref;
        if (other && c.waited > (other.wreck || other.mode === 'abandoned' ? 3 : 14)) { avoid = -3.4; want = 3; }
      }
    } else if (c.avoid && c.mode !== 'pullover' && this.ahead(c, obstacles, 0, range + 6)) avoid = c.avoid;
    // how many cars back from a red light we are (0 = not queuing for one)
    const front = c.blocker?.queued;
    c.queued = block && front > 0 && front < 14 ? front + 1 : 0;

    // red lights: calm drivers wait; frightened ones slow, look, then go
    const stop = path.stops.find(s => s.s > c.s + 0.5);
    let waiting = false;
    if (stop && !c.emergency) {
      const gap = stop.s - c.s - (c.wb || 2.8) * 0.8, state = this.roads.light(stop.signal, stop.dx, stop.dz, this.time);
      if (gap > -0.5 && gap < 45 && (state === 'r' || (state === 'y' && gap > v * 1.2)) && !(fleeing && c.atLight > c.patience)) {
        waiting = true;
        want = Math.min(want, gap < 0.6 ? 0 : Math.sqrt(2 * (fleeing ? 5 : 3) * gap));
        if (!block) c.queued = 1;
        if (fleeing && gap < 4) c.atLight += dt;
      }
    }
    if (!waiting && (!stop || stop.s - c.s > 20)) c.atLight = 0;
    c.waited = !c.panic && block && !c.queued && Math.abs(v) < 3.5 ? c.waited + dt : Math.max(0, c.waited - dt * 0.3);
    // slow for bends
    const far = path.at(c.s + 5 + Math.abs(v) * 0.9);
    const bend = Math.acos(clamp(here.tx * far.tx + here.tz * far.tz, -1, 1));
    if (bend > 0.3 && want > 0) want = Math.min(want, hurried ? Math.max(6, 13 - bend * 4.5) : 6);
    if (!open && path.length - c.s < 12) want = Math.min(want, Math.max(0, path.length - c.s - 2));

    c.stuck = hurried && want > 1 && Math.abs(v) < 0.8 ? c.stuck + dt : 0;
    if (c.stuck > 2) { c.reverse = rand(0.9, 1.8); c.stuck = 0; }
    if (c.reverse > 0) { c.reverse -= dt; want = -3.5; }

    // throttle and brake pedals take time to press
    const accel = c.emergency ? 6 : fleeing ? c.flee : 2.4, brake = hurried || c.panic ? 9 : 5;
    const top = Math.max(8, Math.abs(want));
    const pedal = clamp((want - v) * 1.6, -brake, accel * (1 - 0.6 * Math.min(1, Math.abs(v) / top)));
    const jerk = hurried || c.panic ? 11 : 5;
    c.a = clamp(pedal, c.a - jerk * dt, c.a + jerk * dt);
    if (block && block.gap < 1 && v > 0) c.a = -brake;
    c.speed += c.a * dt;
    if (want === 0 && Math.abs(c.speed) < 0.35) { c.speed = 0; c.a = 0; }
    if (v >= 0 && want >= 0 && c.speed < 0) { c.speed = 0; c.a = 0; }
    c.braking = (c.a < -1.2 && c.speed > 0) || (c.speed === 0 && c.mode !== 'abandoned');

    // steer for a point ahead on the lane
    const slide = Math.abs(c.speed) * 0.45 * dt;
    c.avoid += clamp(avoid - c.avoid, -slide, slide);
    const reach = clamp(3.2 + Math.abs(c.speed) * 0.55, 3.5, 13);
    const at = path.at(Math.min(c.s + reach, path.length)), over = Math.max(0, c.s + reach - path.length);
    const gx = at.x + at.tx * over - at.tz * c.avoid - c.pos.x, gz = at.z + at.tz * over + at.tx * c.avoid - c.pos.z;
    const alpha = angleDiff(Math.atan2(gx, gz), c.yaw), lock = 0.65 / (1 + Math.abs(c.speed) / 18);
    let wheel = clamp(Math.atan(2 * (c.wb || 2.8) * Math.sin(alpha) / Math.max(2.5, Math.hypot(gx, gz))), -lock, lock);
    if (c.speed < 0) wheel = 0; else if (Math.abs(alpha) > 1.9) wheel = Math.sign(alpha) * lock;
    c.steer += clamp(wheel - c.steer, -1.6 * dt, 1.6 * dt);
    const grip = 8 / Math.max(1, Math.abs(c.speed));
    const yawRate = clamp(c.speed * Math.tan(c.steer) / (c.wb || 2.8), -grip, grip);
    c.yaw += yawRate * dt;
    c.pos.x += Math.sin(c.yaw) * c.speed * dt; c.pos.z += Math.cos(c.yaw) * c.speed * dt;
    // scrape along walls rather than through them
    if (hurried || c.speed < 0) { const before = c.pos.x + c.pos.z; if (this.world.collide(c.pos, 1, 1) && before !== c.pos.x + c.pos.z) c.speed *= 0.9; }
    c.roll += (clamp(yawRate * c.speed * 0.006, -0.06, 0.06) - c.roll) * Math.min(1, dt * 5);
    c.pitch = (c.pitch || 0) + (clamp(-c.a * 0.005, -0.035, 0.045) - (c.pitch || 0)) * Math.min(1, dt * 6);
    c.rot.set(c.pitch, c.yaw, c.roll);
    path.trim(c.s);
    // wandered too far from the line (shoved, or a wide turn): pick up from here
    const now = path.at(c.s);
    c.lost = Math.hypot(now.x - c.pos.x, now.z - c.pos.z) > 12 ? (c.lost || 0) + dt : 0;
    c.ended = (!open && path.length - c.s < 4) || c.lost > 4 ? c.ended + dt : 0;
  }
  blocked(c, offset) {
    const p = c.path.at(c.s + 7);
    return !!this.world.buildingAt(p.x - p.tz * offset, p.z + p.tx * offset, 1);
  }
  // Moved by a collision
  shove(c, dx, dz) {
    c.pos.x += dx; c.pos.z += dz;
  }

  update(dt, focus, player, extra = []) {
    this.time += dt;
    this.balance(dt, focus);
    const obstacles = [...extra];
    for (const c of this.list) if (!c.off) {
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), s = this.styles[c.style];
      for (const k of s.name === 'bus' ? [-0.7, -0.25, 0.25, 0.7] : [-0.5, 0.5]) obstacles.push({ x: c.pos.x + fx * k * s.hl, z: c.pos.z + fz * k * s.hl, r: s.hw * 0.9, ref: c });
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
            // a hard landing buckles it further
            if (c.v.y < -5 && c.mesh) { crumple(c.shell, c.pos.clone().setY(0.3), UP, 2.2, Math.min(0.4, -c.v.y * 0.03)); this.fx.sparks(c.pos.x, 0.3, c.pos.z, 8); }
            c.pos.y = 0; c.v.y = Math.abs(c.v.y) > 4 ? -c.v.y * 0.25 : 0;
            c.v.x *= 0.9; c.v.z *= 0.9; c.spin.multiplyScalar(0.5);
            const k = Math.min(1, dt * 8); c.rot.x -= angleDiff(c.rot.x, 0) * k; c.rot.z -= angleDiff(c.rot.z, 0) * k;
            const f = Math.exp(-3 * dt); c.v.x *= f; c.v.z *= f;
          }
          c.yaw = c.rot.y;
        }
        if (c.timer > 75 || (far && c.timer > 8)) this.spawn(c, focus.x, focus.z);
      } else {
        const seen = Math.hypot(c.pos.x - focus.x, c.pos.z - focus.z);
        // a car left in the road is towed once nobody is near to see it go
        const towed = c.mode === 'abandoned' && (c.timer += dt) > 45 && seen > 80;
        if (far || towed || (c.ended > (seen > 90 ? 0 : 6))) this.spawn(c, focus.x, focus.z);
        else { this.think(c, dt); this.drive(c, dt, obstacles); }
      }
      if (!c.off) this.pose(c, dt);
    }
    for (const s of this.styles) {
      for (const m of [s.bodyMesh, s.tailMesh, ...s.wheelMesh]) m.instanceMatrix.needsUpdate = true;
      s.tailMesh.instanceColor.needsUpdate = true;
    }
    this.updateSignalLamps();
  }

  pose(c, dt) {
    const s = this.styles[c.style];
    c.wheel = (c.wheel || 0) + (c.speed || 0) * dt / s.r;
    if (c.mesh) { // dented or wrecked: it has its own mesh
      c.mesh.position.copy(c.pos); c.mesh.rotation.copy(c.rot);
      if (!c.wreck) for (const w of c.wheelMeshes) w.rotation.set(c.wheel, w.position.z > 0 ? c.steer : 0, 0, 'YXZ');
      return;
    }
    dummy.position.copy(c.pos); dummy.rotation.copy(c.rot); dummy.updateMatrix();
    s.bodyMesh.setMatrixAt(c.slot, dummy.matrix); s.tailMesh.setMatrixAt(c.slot, dummy.matrix);
    s.tailMesh.setColorAt(c.slot, color.set(c.braking ? 0xff2418 : 0x4a0b08));
    const base = dummy.matrix.clone();
    s.wheels.forEach((w, k) => {
      dummy.position.copy(w.at); dummy.rotation.set(c.wheel, w.at.z > 0 ? c.steer : 0, 0, 'YXZ'); dummy.updateMatrix();
      s.wheelMesh[k].setMatrixAt(c.slot, m4.multiplyMatrices(base, dummy.matrix));
    });
    dummy.rotation.order = 'XYZ';
  }
}
