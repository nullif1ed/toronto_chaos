// Police and military response: 911 calls, dispatch, unit AI and enemy fire.
import * as THREE from '../vendor/three.module.min.js';
import { Pedestrians } from './actors.js';
import { buildModel, VEHICLES, WEAPONS } from './vehicles.js';
import { sound } from './audio.js';
import { rand, pick, clamp, angleDiff } from './util.js';

const V = THREE.Vector3;
const LEVEL_HEAT = [0, 0, 80, 220, 450, 900];
const PLAN = [
  {}, { cruiser: 2 }, { cruiser: 4 }, { cruiser: 3, swat: 2 },
  { swat: 2, jltv: 2, lav: 1 }, { jltv: 1, lav: 2, tank: 2, heli: 2 },
];
const STATUS = ['', 'Police responding', 'Police backup en route', 'Tactical units deployed', 'Military deployed', 'Armour and air support inbound'];

// armor is the weapon power needed to hurt it at all: 1 any gun, 2 cannon/explosive, 8 anti-armour
const TYPES = {
  cruiser: { hp: 40, speed: 24, range: 30, armor: 0, crew: 2, heat: 30 },
  swat: { hp: 110, speed: 20, range: 35, armor: 1, crew: 4, heat: 45 },
  jltv: { hp: 160, speed: 22, range: 70, armor: 1, crew: 3, heat: 60, gun: { reload: 0.16, dmg: 7, hit: 0.5, sound: 'hmg' } },
  lav: { hp: 280, speed: 18, range: 120, armor: 2, crew: 4, heat: 100, gun: { reload: 0.45, shell: 300, radius: 2.6, power: 2, pen: 3, dmg: 26, wall: 8, sound: 'auto' } },
  tank: { hp: 520, speed: 13, range: 170, armor: 8, crew: 0, heat: 180, gun: { reload: 5.5, shell: 260, radius: 7, power: 12, pen: 5, dmg: 150, wall: 80, sound: 'cannon' } },
  heli: { hp: 170, speed: 40, range: 150, armor: 1, crew: 0, heat: 150, gun: { reload: 0.14, dmg: 6, hit: 0.4, sound: 'auto' }, rocket: { reload: 6, shell: 130, radius: 5, power: 8, pen: 4, dmg: 60, wall: 30, sound: 'rocket', trail: true } },
};

function policeCar(swat) {
  const g = new THREE.Group();
  const m = c => new THREE.MeshLambertMaterial({ color: c });
  const box = (w, h, d, mat, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, y, z); b.castShadow = true; g.add(b); return b; };
  const dark = m(0x15171c), white = m(0xeef0f2), glass = m(0x22313f);
  if (swat) {
    box(2.4, 1.7, 5.4, dark, 0, 1.55, -0.3); box(2.3, 1.2, 1.4, dark, 0, 1.3, 3); box(2.2, 0.6, 0.1, glass, 0, 2, 2.45);
    box(2.42, 0.25, 5.4, white, 0, 1.5, -0.3);
  } else {
    box(2, 0.65, 4.7, dark, 0, 0.75, 0); box(2.04, 0.5, 1.8, white, 0, 0.82, -0.1);
    box(1.8, 0.6, 2.2, glass, 0, 1.38, -0.2); box(1.85, 0.12, 1.9, white, 0, 1.72, -0.2);
  }
  const y = swat ? 2.5 : 1.88, red = new THREE.MeshBasicMaterial({ color: 0xff2020 }), blue = new THREE.MeshBasicMaterial({ color: 0x2060ff });
  box(0.6, 0.18, 0.35, red, -0.35, y, -0.2); box(0.6, 0.18, 0.35, blue, 0.35, y, -0.2);
  for (const x of [-1, 1]) for (const z of [-1.5, 1.5]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.35, 12), dark); w.rotation.z = Math.PI / 2; w.position.set(x * (swat ? 1.15 : 0.95), 0.44, z); g.add(w);
  }
  return { group: g, lights: [red, blue] };
}

// Officers and soldiers share the pedestrians' bodies and ragdoll physics.
class Forces extends Pedestrians {
  constructor(scene, world, roads, fx) {
    super(scene, world, roads, fx, 48);
    for (const p of this.list) { p.state = 'off'; p.pos.set(0, -50, 0); this.hide(p); }
  }
  deploy(x, z, soldier) {
    const p = this.list.find(q => q.state === 'off');
    if (!p) return;
    p.state = 'advance'; p.soldier = soldier; p.pos.set(x, 0, z); p.yaw = 0; p.phase = 0; p.timer = 0; p.cool = rand(0.5, 2); p.speed = 4; p.strafe = rand(-0.6, 0.6);
    const uniform = soldier ? 0x59603f : 0x182238;
    this.paint(p, [0xd9a882, uniform, uniform, uniform, soldier ? 0x4b5136 : 0x111520, soldier ? 0x4b5136 : 0x111520]);
  }
  // Frightened-civilian reactions do not apply
  scare() {}
  clear() { for (const p of this.list) { p.state = 'off'; p.pos.set(0, -50, 0); this.hide(p); } this.mesh.instanceMatrix.needsUpdate = this.heads.instanceMatrix.needsUpdate = true; }
}

export class Response {
  constructor(scene, world, roads, fx, peds, opts) {
    Object.assign(this, { scene, world, roads, fx, peds, opts });
    this.forces = new Forces(scene, world, roads, fx);
    this.units = [];
    peds.onReport = () => this.report();
    this.reset();
  }
  reset() {
    for (const u of this.units) this.scene.remove(u.model.group);
    this.units = []; this.forces.clear();
    this.heat = 0; this.level = 0; this.reported = false; this.quiet = 0; this.spawnCool = 0; this.callCool = 1; this.calling = null; this.killed = 0;
  }
  // The player did something a witness would report.
  crime(amount) { this.heat += amount; this.quiet = 0; }
  report() {
    if (this.reported) return;
    this.reported = true; this.level = 1; this.spawnCool = 4; this.quiet = 0;
    this.opts.notify('A witness reached 911. Police are on the way.');
  }

  civilians(dt, player) {
    if (this.calling && this.calling.state !== 'call') this.calling = null;
    if (this.reported || this.heat < 3 || this.calling || (this.callCool -= dt) > 0) return;
    const near = this.peds.list.filter(p => (p.state === 'flee' || p.state === 'cower') && (d => d > 18 && d < 110)(Math.hypot(p.pos.x - player.pos.x, p.pos.z - player.pos.z)));
    if (!near.length) { this.callCool = 1; return; }
    const p = pick(near);
    p.state = 'call'; p.timer = 5; p.yaw = Math.atan2(player.pos.x - p.pos.x, player.pos.z - p.pos.z);
    this.calling = p; this.callCool = 2;
    this.opts.notify('Someone is calling 911…');
  }

  spawn(type, player) {
    const t = TYPES[type];
    const e = this.roads.near(this.roads.edges, player.pos.x, player.pos.z, 140, 300);
    if (!e || this.world.isWater(e.a.x, e.a.z)) return;
    const canada = this.opts.canada;
    let model;
    if (type === 'cruiser' || type === 'swat') model = policeCar(type === 'swat');
    else {
      const id = { jltv: canada ? 'tapv' : 'jltv', lav: canada ? 'lav6' : 'stryker', tank: canada ? 'leopard' : 'abrams', heli: canada ? 'griffon' : 'apache' }[type];
      model = buildModel(VEHICLES.find(v => v.id === id));
    }
    const u = { type, t, model, hp: t.hp, edge: e, s: 0, pos: new V(e.a.x, type === 'heli' ? 90 : 0, e.a.z), yaw: Math.atan2(e.dx, e.dz),
      cool: rand(2, 4), rcool: rand(4, 8), crew: t.crew, orbit: rand(0, 6), dead: false, timer: 0, vel: new V() };
    model.group.position.copy(u.pos);
    this.scene.add(model.group);
    this.units.push(u);
  }

  clearShot(from, target) {
    const dir = target.clone().sub(from), d = dir.length();
    const h = this.world.raycast(from, dir.divideScalar(d), d);
    return !h || h.t > d - 5 || h.ground;
  }

  // Direct fire either hits by chance or passes close by.
  shoot(from, player, dmg, hit, snd) {
    const target = player.center(), d = from.distanceTo(target);
    const chance = hit * clamp(1.2 - d / 160, 0.25, 1) * (player.speedNow() > 12 ? 0.5 : 1);
    const landed = Math.random() < chance;
    if (!landed) target.add(new V(rand(-6, 6), rand(-2, 4), rand(-6, 6)));
    this.fx.tracer(from, target);
    this.fx.muzzle(from, target.clone().sub(from).normalize(), 0.7);
    sound(snd, player.pos.distanceTo(from));
    if (landed) { this.fx.sparks(target.x, target.y, target.z, 2); player.damage(dmg, false); }
  }

  launch(from, player, w) {
    const target = player.center().add(new V(rand(-3, 3), rand(-1, 1), rand(-3, 3)));
    // lead a moving target
    target.addScaledVector(player.velocity(), from.distanceTo(target) / w.shell);
    const dir = target.sub(from).normalize();
    this.fx.muzzle(from, dir, w.radius > 5 ? 4 : 1.5);
    sound(w.sound, player.pos.distanceTo(from));
    this.opts.fireShell(from, dir, w);
  }

  drive(u, dt, player) {
    const t = u.t, dist = Math.hypot(player.pos.x - u.pos.x, player.pos.z - u.pos.z);
    const eye = u.pos.clone(); eye.y += 2.8;
    u.seen = (u.seenTimer -= dt) > 0 ? u.seen : (u.seenTimer = 0.4, dist < t.range && this.clearShot(eye, player.center()));
    u.seenTimer ||= 0;
    if (!u.seen || dist > t.range * 0.8) {
      u.s += t.speed * dt;
      while (u.s > u.edge.len) {
        u.s -= u.edge.len;
        const node = u.edge.b;
        let opts = node.any.filter(e => e.b !== u.edge.a);
        if (!opts.length) opts = node.any;
        const score = e => Math.hypot(e.b.x - player.pos.x, e.b.z - player.pos.z) + Math.random() * 45;
        u.edge = opts.reduce((a, b) => score(a) < score(b) ? a : b);
      }
      const e = u.edge;
      const tx = e.a.x + e.dx * u.s - e.dz * 1.8, tz = e.a.z + e.dz * u.s + e.dx * 1.8;
      u.pos.x += (tx - u.pos.x) * Math.min(1, dt * 5); u.pos.z += (tz - u.pos.z) * Math.min(1, dt * 5);
      u.yaw += angleDiff(Math.atan2(e.dx, e.dz), u.yaw) * Math.min(1, dt * 6);
    } else if (u.crew) { // dismount
      for (let i = 0; i < u.crew; i++) {
        const side = i % 2 ? 1 : -1;
        this.forces.deploy(u.pos.x + Math.cos(u.yaw) * side * 2.2 - Math.sin(u.yaw) * (i >> 1) * 1.5, u.pos.z - Math.sin(u.yaw) * side * 2.2 - Math.cos(u.yaw) * (i >> 1) * 1.5, t.armor > 0 && u.type !== 'swat');
      }
      u.crew = 0;
    }
    const g = u.model.group;
    g.position.copy(u.pos); g.rotation.y = u.yaw;
    if (u.model.lights) {
      const on = (performance.now() / 180 | 0) % 2;
      u.model.lights[0].color.set(on ? 0xff2020 : 0x400808); u.model.lights[1].color.set(on ? 0x081040 : 0x2060ff);
    }
    const gun = t.gun;
    if (!gun) return;
    const yaw = Math.atan2(player.pos.x - u.pos.x, player.pos.z - u.pos.z) - u.yaw;
    const turret = u.model.turret, off = angleDiff(yaw, turret.rotation.y);
    turret.rotation.y += clamp(off, -1.4 * dt, 1.4 * dt);
    u.model.gun.rotation.x = -Math.atan2(player.center().y - 2.8, dist || 1);
    if ((u.cool -= dt) > 0 || !u.seen || Math.abs(off) > 0.15) return;
    u.cool = gun.reload * rand(1, 1.6);
    g.updateMatrixWorld(true);
    const from = u.model.muzzles[0].getWorldPosition(new V());
    gun.shell ? this.launch(from, player, gun) : this.shoot(from, player, gun.dmg, gun.hit, gun.sound);
  }

  fly(u, dt, player) {
    u.orbit += dt * 0.28;
    const want = new V(player.pos.x + Math.cos(u.orbit) * 85, Math.max(55, player.pos.y + 20), player.pos.z + Math.sin(u.orbit) * 85);
    const h = this.world.buildingAt(u.pos.x, u.pos.z);
    if (h) want.y = Math.max(want.y, h.h + 20);
    const step = want.sub(u.pos);
    if (step.length() > u.t.speed) step.setLength(u.t.speed);
    u.vel.lerp(step, Math.min(1, dt));
    u.pos.addScaledVector(u.vel, dt);
    const g = u.model.group;
    u.yaw += angleDiff(Math.atan2(player.pos.x - u.pos.x, player.pos.z - u.pos.z), u.yaw) * Math.min(1, dt * 2);
    g.position.copy(u.pos); g.rotation.set(0.1, u.yaw, 0, 'YXZ');
    for (const { r, axis } of u.model.rotors) r.rotation[axis] += dt * 31;
    const from = u.pos.clone(); from.y -= 1.5;
    u.cool -= dt; u.rcool -= dt;
    if (from.distanceTo(player.center()) > u.t.range || !this.clearShot(from, player.center())) return;
    // short bursts with pauses between
    if (u.cool <= 0 && (performance.now() / 1000 + u.orbit) % 3 < 1.2) { u.cool = u.t.gun.reload; this.shoot(from, player, u.t.gun.dmg, u.t.gun.hit, u.t.gun.sound); }
    if (u.rcool <= 0) { u.rcool = u.t.rocket.reload * rand(1, 1.5); this.launch(from, player, u.t.rocket); }
  }

  footSoldiers(dt, player) {
    const f = this.forces;
    for (const p of f.list) {
      if (p.state === 'off') continue;
      const dist = Math.hypot(player.pos.x - p.pos.x, player.pos.z - p.pos.z);
      if (p.state === 'ragdoll') {
        p.timer += dt;
        if (!p.counted) { p.counted = true; this.crime(12); }
        if (p.still < 1) f.simulate(p, Math.min(dt, 1 / 30));
        if (p.timer > 25) { p.state = 'off'; p.counted = false; p.pos.y = -50; f.hide(p); continue; }
      } else {
        if (dist > 330) { p.state = 'off'; f.hide(p); continue; }
        const range = p.soldier ? 80 : 40;
        const face = Math.atan2(player.pos.x - p.pos.x, player.pos.z - p.pos.z);
        const eye = p.pos.clone(); eye.y = 1.5;
        if ((p.look = (p.look || 0) - dt) <= 0) { p.look = rand(0.4, 0.8); p.seen = dist < range && this.clearShot(eye, player.center()); }
        p.state = p.seen && dist > 9 ? 'shoot' : 'advance';
        p.yaw += angleDiff(face + (p.state === 'advance' ? p.strafe : 0), p.yaw) * Math.min(1, dt * 7);
        if (p.state === 'advance' && dist > 9) {
          p.pos.x += Math.sin(p.yaw) * p.speed * dt; p.pos.z += Math.cos(p.yaw) * p.speed * dt;
          p.phase += dt * p.speed * 2.2;
          if (this.world.collide(p.pos, 0.5)) p.strafe = rand(-1.8, 1.8);
        } else if ((p.cool -= dt) <= 0 && p.seen) {
          const from = eye.clone(); from.x += Math.sin(face) * 0.7; from.z += Math.cos(face) * 0.7;
          // some soldiers carry anti-tank launchers
          if (p.soldier && this.level >= 4 && Math.random() < 0.06) { p.cool = 7; this.launch(from, player, { shell: 110, radius: 4, power: 8, pen: 4, dmg: 70, wall: 30, sound: 'rocket', trail: true }); }
          else { p.cool = p.soldier ? rand(0.2, 0.6) : rand(0.6, 1.3); this.shoot(from, player, p.soldier ? 3 : 2, p.soldier ? 0.5 : 0.4, p.soldier ? 'mg' : 'thump'); }
        }
        f.pose(p);
      }
      f.render(p);
    }
    f.mesh.instanceMatrix.needsUpdate = f.heads.instanceMatrix.needsUpdate = true;
  }

  update(dt, player) {
    this.civilians(dt, player);
    if (this.reported) {
      while (this.level < 5 && this.heat >= LEVEL_HEAT[this.level + 1]) {
        this.level++;
        this.opts.notify(STATUS[this.level]);
      }
      this.quiet += dt;
      // lie low long enough and the search is called off
      const engaged = this.units.some(u => !u.dead && u.seen) || this.forces.list.some(p => p.state === 'shoot');
      if (this.quiet > 40 && !engaged) { this.opts.notify('The response has stood down.'); this.reset(); return; }
      if ((this.spawnCool -= dt) <= 0) {
        this.spawnCool = 3;
        for (const [type, n] of Object.entries(PLAN[this.level]))
          if (this.units.filter(u => !u.dead && u.type === type).length < n) { this.spawn(type, player); break; }
      }
    }
    for (const u of this.units) {
      if (u.dead) {
        u.timer += dt;
        if (u.type === 'heli' && u.pos.y > 0) {
          u.vel.y -= 14 * dt; u.pos.addScaledVector(u.vel, dt);
          u.model.group.position.copy(u.pos); u.model.group.rotation.y += dt * 5;
          if (u.pos.y <= 0 || this.world.buildingAt(u.pos.x, u.pos.z, u.pos.y)) {
            this.opts.explode(u.pos.clone(), { radius: 7, power: 8, pen: 4, dmg: 30 });
            u.pos.y = 0; u.model.group.position.y = 0.8; u.model.group.rotation.z = 0.7; this.fx.fireAt(u.pos.x, 1, u.pos.z);
          }
        }
        continue;
      }
      u.type === 'heli' ? this.fly(u, dt, player) : this.drive(u, dt, player);
      if (Math.hypot(u.pos.x - player.pos.x, u.pos.z - player.pos.z) > 450) u.gone = true;
    }
    this.units = this.units.filter(u => {
      if (u.gone || (u.dead && u.timer > 30)) { this.scene.remove(u.model.group); return false; }
      return true;
    });
    this.footSoldiers(dt, player);
  }

  hurt(u, amount, power) {
    if (u.dead || power < u.t.armor) return;
    u.hp -= amount; this.quiet = 0;
    if (u.hp > 0) return;
    u.dead = true; this.killed++; this.crime(u.t.heat);
    u.model.group.traverse(o => { if (o.material) { o.material = o.material.clone(); o.material.color.multiplyScalar(0.18); } });
    this.fx.explosion(u.pos.x, u.pos.y + 1.5, u.pos.z, 5);
    sound('boom', 30);
    if (u.type === 'heli') u.vel.y = 2;
    else this.fx.fireAt(u.pos.x, 1.5, u.pos.z, 30);
  }
  blast(p, radius, power) {
    for (const u of this.units) {
      const d = Math.hypot(u.pos.x - p.x, u.pos.y + 1.5 - p.y, u.pos.z - p.z);
      if (d < radius + 2) this.hurt(u, radius * (power >= 8 ? 22 : 9) * (1 - d / (radius + 4)), power);
    }
    this.forces.blast(p.x, p.y, p.z, radius);
  }
  raycast(o, d, max, pad) {
    let best = this.forces.raycast(o, d, max, pad);
    let t0 = best ? best.t : max;
    for (const u of this.units) {
      const cy = u.pos.y + 1.6, t = (u.pos.x - o.x) * d.x + (cy - o.y) * d.y + (u.pos.z - o.z) * d.z;
      if (t < 0 || t > t0) continue;
      const ex = o.x + d.x * t - u.pos.x, ey = o.y + d.y * t - cy, ez = o.z + d.z * t - u.pos.z;
      const r = u.type === 'cruiser' ? 2.2 : 3;
      if (ex * ex + ey * ey + ez * ez < r * r) { t0 = t; best = { t, unit: u, point: o.clone().addScaledVector(d, t) }; }
    }
    return best;
  }
}
