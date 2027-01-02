// Police and military response: 911 calls, dispatch, unit AI and enemy fire.
import * as THREE from '../vendor/three.module.min.js';
import { Pedestrians } from './actors.js';
import { VEHICLES } from './vehicles.js';
import { buildModel, policeModel } from './models.js';
import { Path } from './lanes.js';
import { overlap } from './collide.js';
import { crumple } from './damage.js';
import { sound } from './audio.js';
import { rand, pick, clamp, angleDiff } from './util.js';

const V = THREE.Vector3;
const LEVEL_HEAT = [0, 0, 80, 220, 450, 900];
const PLAN = [
  {}, { cruiser: 2 }, { cruiser: 4 }, { cruiser: 3, swat: 2 },
  { swat: 2, jltv: 2, lav: 1 }, { jltv: 1, lav: 2, tank: 2, heli: 2 },
];
const STATUS = ['', 'Police responding', 'Police backup en route', 'Tactical units deployed', 'Military deployed', 'Armour and air assault troops inbound'];

// wire-guided anti-tank missile carried by some soldiers
const ATGM = { shell: 85, radius: 4, power: 10, pen: 5, dmg: 130, wall: 40, sound: 'rocket', trail: true, homing: 1.1 };
// armor is compared with each weapon's penetration (1 rifle calibre ... 5 main gun)
const TYPES = {
  cruiser: { hp: 45, mass: 2, speed: 24, range: 30, armor: 0, crew: 2, heat: 30 },
  swat: { hp: 160, mass: 7, speed: 20, range: 35, armor: 1, crew: 4, heat: 45 },
  jltv: { hp: 230, mass: 12, speed: 22, range: 70, armor: 2, crew: 3, heat: 60, gun: { reload: 0.16, dmg: 7, hit: 0.5, sound: 'hmg' } },
  lav: { hp: 360, mass: 28, speed: 18, range: 120, armor: 3, crew: 4, heat: 100, gun: { reload: 0.45, shell: 300, radius: 2.6, power: 2, pen: 3, dmg: 26, wall: 8, sound: 'auto' } },
  tank: { hp: 820, mass: 64, speed: 13, range: 170, armor: 5, crew: 0, heat: 180, gun: { reload: 5.5, shell: 260, radius: 7, power: 12, pen: 5, dmg: 150, wall: 80, sound: 'cannon' } },
  // transports only: they carry troops in and do not shoot
  heli: { hp: 100, mass: 8, speed: 26, range: 0, armor: 0, crew: 6, heat: 150 },
};
// How much of a hit gets through: heavier weapons than the armour do full damage.
const penetration = (pen, armor) => pen > armor ? 1 : pen === armor ? 0.6 : pen === armor - 1 ? 0.12 : 0;
const localRay = new THREE.Ray(), inverse = new THREE.Matrix4(), hitAt = new V(), grown = new THREE.Box3();

// Officers and soldiers share the pedestrians' bodies and ragdoll physics.
class Forces extends Pedestrians {
  constructor(scene, world, roads, fx) {
    super(scene, world, roads, fx, 48);
    for (const p of this.list) { p.state = 'off'; p.pos.set(0, -50, 0); this.hide(p); }
    // launcher tubes, one slot per figure
    this.tubes = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.11, 1.25, 10).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3d4430, roughness: 0.6, metalness: 0.3 }), this.list.length);
    this.tubes.frustumCulled = false; this.tubes.castShadow = true;
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    this.list.forEach((p, i) => this.tubes.setMatrixAt(i, none));
    scene.add(this.tubes);
  }
  render(p) {
    super.render(p);
    if (p.atgm !== undefined) this.tube(p);
  }
  hide(p) {
    super.hide(p);
    if (this.tubes) this.tube(p, true);
  }
  // Carried on the right shoulder, and laid on the target when firing
  tube(p, hidden = false) {
    const m = new THREE.Matrix4();
    if (hidden || !p.atgm || p.state === 'ragdoll') m.makeScale(0, 0, 0);
    else m.makeRotationY(p.yaw).setPosition(p.pts[1].x + Math.cos(p.yaw) * 0.2, p.pts[1].y + 0.14, p.pts[1].z - Math.sin(p.yaw) * 0.2);
    this.tubes.setMatrixAt(p.i, m);
    this.tubes.instanceMatrix.needsUpdate = true;
  }
  deploy(x, z, soldier, atgm = false) {
    const p = this.list.find(q => q.state === 'off');
    if (!p) return;
    p.state = 'advance'; p.soldier = soldier; p.pos.set(x, 0, z); p.yaw = 0; p.phase = 0; p.timer = 0; p.cool = rand(0.5, 2); p.speed = 4; p.strafe = rand(-0.6, 0.6);
    p.atgm = atgm; p.aiming = 0; p.reloading = rand(2, 5);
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
    this.messageAt = 0;
    this.forces = new Forces(scene, world, roads, fx);
    this.units = [];
    peds.onReport = () => this.report();
    this.reset();
  }
  reset() {
    for (const u of this.units) this.scene.remove(u.model.group);
    this.units = []; this.forces.clear(); this.opts.wreckage?.clear();
    this.heat = 0; this.level = 0; this.reported = false; this.quiet = 0; this.spawnCool = 0; this.airCool = 0; this.callCool = 1; this.calling = null; this.killed = 0;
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
    const e = type === 'heli' ? this.roads.near(this.roads.edges, player.pos.x, player.pos.z, 280, 420) || this.roads.near(this.roads.edges, player.pos.x, player.pos.z, 150, 300)
      : this.roads.near(this.roads.edges, player.pos.x, player.pos.z, 130, 300);
    if (!e || this.world.isWater(e.a.x, e.a.z)) return null;
    const lz = type === 'heli' ? this.landingZone(player) : null;
    if (type === 'heli' && !lz) return null;
    const canada = this.opts.canada;
    let model;
    if (type === 'cruiser' || type === 'swat') model = policeModel(type === 'swat');
    else {
      const id = { jltv: canada ? 'tapv' : 'jltv', lav: canada ? 'lav6' : 'stryker', tank: canada ? 'leopard' : 'abrams', heli: canada ? 'griffon' : 'apache' }[type];
      model = buildModel(VEHICLES.find(v => v.id === id));
    }
    const path = new Path(0); path.add(e);
    const at = path.at(0);
    const u = { type, t, model, hp: t.hp, path, s: 0, speed: 0, avoid: 0, steer: 0, roll: 0, reverse: 0, stuck: 0, waited: 0, ended: 0, recent: [], panic: 1, fx: player.pos.x, fz: player.pos.z, top: t.speed,
      i: 1000 + this.units.length, emergency: true, wb: model.wheelbase, a: 0, pos: new V(at.x, type === 'heli' ? 55 : 0, at.z), lz, phase: 'inbound', wait: 0, rot: new THREE.Euler(), yaw: Math.atan2(at.tx, at.tz), trackHp: t.hp * 0.35, gunHp: t.hp * 0.3, stage: 0,
      cool: rand(2, 4), rcool: rand(4, 8), crew: t.crew, orbit: rand(0, 6), dead: false, timer: 0, vel: new V(), planIn: 0 };
    model.group.position.copy(u.pos); model.group.rotation.y = u.yaw;
    this.scene.add(model.group);
    this.units.push(u);
    return u;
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

  drive(u, dt, player, obstacles) {
    const t = u.t, dist = Math.hypot(player.pos.x - u.pos.x, player.pos.z - u.pos.z);
    const eye = u.pos.clone(); eye.y += 2.8;
    if ((u.seenIn = (u.seenIn || 0) - dt) <= 0) { u.seenIn = 0.4; u.seen = dist < t.range && this.clearShot(eye, player.center()); }
    // plan the shortest route toward the player
    if ((u.planIn -= dt) <= 0) {
      u.planIn = 2;
      const last = u.path.last;
      if (u.path.length - u.s < 70) for (const e of this.roads.route(last, player.pos.x, player.pos.z).slice(0, 8)) u.path.add(e);
    }
    const halt = u.immobile || (u.seen && dist < t.range * 0.8) || dist < 14;
    u.top = halt ? 0 : t.speed;
    u.fx = 2 * u.pos.x - player.pos.x; u.fz = 2 * u.pos.z - player.pos.z; // fallback heading if no route
    const beforeYaw = u.yaw;
    if (!u.immobile) this.opts.traffic.drive(u, dt, obstacles);
    if (halt && Math.abs(u.speed) < 1 && u.crew && (u.seen || dist < 40)) { // dismount
      for (let i = 0; i < u.crew; i++) {
        const side = i % 2 ? 1 : -1, out = u.model.hw + 0.9;
        this.forces.deploy(u.pos.x + Math.cos(u.yaw) * side * out - Math.sin(u.yaw) * (i >> 1) * 1.5, u.pos.z - Math.sin(u.yaw) * side * out - Math.cos(u.yaw) * (i >> 1) * 1.5, t.armor > 0 && u.type !== 'swat', u.type === 'lav' && i === 0);
      }
      u.crew = 0;
    }
    const g = u.model.group;
    g.position.copy(u.pos); g.rotation.y = u.yaw;
    u.model.body.rotation.z = u.roll;
    for (const w of u.model.wheels) { w.spin.rotation.x += u.speed * dt / w.r; if (w.steer) w.pivot.rotation.y = u.steer * w.steer; }
    for (const tr of u.model.tracks) tr.mat.map.offset.x -= (u.speed - tr.side * (u.yaw - beforeYaw) / dt * 1.6) * dt * 4.5;
    if (u.model.lights) {
      const on = (performance.now() / 180 | 0) % 2;
      u.model.lights[0].color.set(on ? 0xff2020 : 0x400808); u.model.lights[1].color.set(on ? 0x081040 : 0x2060ff);
    }
    const gun = t.gun;
    if (!gun || u.disarmed) return;
    const yaw = Math.atan2(player.pos.x - u.pos.x, player.pos.z - u.pos.z) - u.yaw;
    const turret = u.model.turret, off = angleDiff(yaw, turret.rotation.y);
    turret.rotation.y += clamp(off, -1.4 * dt, 1.4 * dt);
    u.model.gun.rotation.x = -Math.atan2(player.center().y - 2.8, dist || 1);
    if ((u.cool -= dt) > 0 || !u.seen || Math.abs(off) > 0.15) return;
    u.cool = gun.reload * rand(1, 1.6);
    g.updateMatrixWorld(true);
    const from = u.model.muzzles[0].o.getWorldPosition(new V());
    gun.shell ? this.launch(from, player, gun) : this.shoot(from, player, gun.dmg, gun.hit, gun.sound);
  }

  // An open stretch of street, preferably an intersection, big enough for the rotor
  landingZone(player) {
    const w = this.world, taken = this.units.filter(u => u.lz && !u.dead);
    const clear = (x, z) => {
      if (Math.abs(x) > w.data.half[0] - 15 || Math.abs(z) > w.data.half[1] - 15 || w.isWater(x, z)) return false;
      for (const r of [0, 5, 9, 12]) for (let a = 0; a < 6.28; a += 0.52) if (w.buildingAt(x + Math.cos(a) * r, z + Math.sin(a) * r)) return false;
      for (const p of w.bridges.grid.query(x - 12, z - 12, x + 12, z + 12)) if (!p.dead && Math.hypot(p.x - x, p.z - z) < 14) return false;
      return !taken.some(u => Math.hypot(u.lz.x - x, u.lz.z - z) < 30);
    };
    const junctions = [], streets = [];
    for (const n of this.roads.nodes.values()) {
      const d = Math.hypot(n.x - player.pos.x, n.z - player.pos.z);
      if (d > 45 && d < 160 && n.any.length) (n.any.length >= 3 ? junctions : streets).push(n);
    }
    for (const list of [junctions, streets]) {
      // some variety, but not too far off
      list.sort((a, b) => Math.hypot(a.x - player.pos.x, a.z - player.pos.z) - Math.hypot(b.x - player.pos.x, b.z - player.pos.z) + rand(-30, 30));
      const spot = list.slice(0, 40).find(n => clear(n.x, n.z));
      if (spot) return { x: spot.x, z: spot.z };
    }
    return null;
  }

  // Fly in, set down on the street, put the troops out, and leave. No weapons.
  fly(u, dt, player) {
    const lz = u.lz, flat = Math.hypot(lz.x - u.pos.x, lz.z - u.pos.z);
    let want, heading = null;
    if (u.phase === 'inbound') {
      // stay above the roofs until over the landing zone
      let height = 45;
      for (const k of [0, 25, 50]) {
        const t = Math.min(1, k / (flat || 1)), h = this.world.buildingAt(u.pos.x + (lz.x - u.pos.x) * t, u.pos.z + (lz.z - u.pos.z) * t);
        if (h) height = Math.max(height, h.h + 15);
      }
      want = new V(lz.x - u.pos.x, (height - u.pos.y) * 0.8, lz.z - u.pos.z);
      heading = Math.atan2(lz.x - u.pos.x, lz.z - u.pos.z);
      if (flat < 3) u.phase = 'descend';
    } else if (u.phase === 'descend') {
      want = new V((lz.x - u.pos.x) * 1.5, -Math.max(1.2, Math.min(9, u.pos.y * 0.35)), (lz.z - u.pos.z) * 1.5);
      if (u.pos.y <= 2.6) { u.phase = 'landed'; u.wait = 1.2; u.dropped = 0; }
    } else if (u.phase === 'landed') {
      want = new V();
      u.vel.set(0, 0, 0); u.pos.y = 2.5;
      if ((u.wait -= dt) <= 0) {
        if (u.crew > 0) { // one at a time, out of alternate doors
          const i = u.dropped++, side = i % 2 ? 1 : -1, back = ((i >> 1) - 1) * 1.6;
          this.forces.deploy(u.pos.x + Math.cos(u.yaw) * side * 3.4 - Math.sin(u.yaw) * back, u.pos.z - Math.sin(u.yaw) * side * 3.4 - Math.cos(u.yaw) * back, true, i < 2);
          u.crew--; u.wait = u.crew ? 0.7 : 4;
        } else u.phase = 'depart';
      }
    } else {
      // climb out, away from the player
      want = new V(u.pos.x - player.pos.x, 0, u.pos.z - player.pos.z).setLength(u.t.speed);
      want.y = u.pos.y < 70 ? 8 : 0;
      if (u.pos.y < 30) { want.x = 0; want.z = 0; }
      else heading = Math.atan2(want.x, want.z);
      if (Math.hypot(u.pos.x - player.pos.x, u.pos.z - player.pos.z) > 400) u.gone = true;
    }
    if (u.tailGone) { u.yaw += dt * 3; want.y = -6; if (u.pos.y <= 2.6) this.kill(u); }
    else if (heading !== null) u.yaw += angleDiff(heading, u.yaw) * Math.min(1, dt * 1.5);
    if (want.length() > u.t.speed) want.setLength(u.t.speed);
    u.vel.lerp(want, Math.min(1, dt * 1.6));
    u.pos.addScaledVector(u.vel, dt);
    const g = u.model.group;
    g.position.copy(u.pos); g.rotation.set(u.phase === 'inbound' ? 0.07 : 0, u.yaw, 0, 'YXZ');
    for (const { r, axis } of u.model.rotors) r.rotation[axis] += dt * 31;
    // downwash kicks up dust near the ground
    if (u.pos.y < 14 && Math.random() < dt * 25) {
      const a = rand(0, Math.PI * 2);
      this.fx.smoke.emit({ x: u.pos.x + Math.cos(a) * 5, y: 0.5, z: u.pos.z + Math.sin(a) * 5, vx: Math.cos(a) * 9, vy: rand(0.3, 1.5), vz: Math.sin(a) * 9, r: 0.6, g: 0.57, b: 0.52, a: 0.3, s: 1.5, grow: 3, drag: 1.2, life: rand(0.8, 1.6) });
    }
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
        // a missile gunner stops well back and shoots from there
        if (p.atgm && (p.look2 = (p.look2 || 0) - dt) <= 0) { p.look2 = 0.5; p.seenFar = dist > 25 && dist < 160 && this.clearShot(eye, player.center()); }
        p.state = (p.seen || (p.atgm && p.seenFar)) && dist > 9 ? 'shoot' : 'advance';
        p.yaw += angleDiff(face + (p.state === 'advance' ? p.strafe : 0), p.yaw) * Math.min(1, dt * 7);
        if (p.state === 'advance' && dist > 9) {
          p.pos.x += Math.sin(p.yaw) * p.speed * dt; p.pos.z += Math.cos(p.yaw) * p.speed * dt;
          p.phase += dt * p.speed * 2.2;
          if (this.world.collide(p.pos, 0.5)) p.strafe = rand(-1.8, 1.8);
        } else if (p.atgm && p.seenFar && (p.reloading -= dt) <= 0) {
          // he has to hold the sight on the target before firing
          if (!p.aiming) this.say('Anti-tank team taking aim!');
          if ((p.aiming += dt) > 2.2) {
            p.aiming = 0; p.reloading = rand(12, 18);
            const from = eye.clone(); from.x += Math.sin(face) * 0.8; from.z += Math.cos(face) * 0.8;
            this.launch(from, player, { ...ATGM, operator: p });
          }
        } else if ((p.cool -= dt) <= 0 && p.seen) {
          const from = eye.clone(); from.x += Math.sin(face) * 0.7; from.z += Math.cos(face) * 0.7;
          p.cool = p.soldier ? rand(0.2, 0.6) : rand(0.6, 1.3);
          this.shoot(from, player, p.soldier ? 3 : 2, p.soldier ? 0.5 : 0.4, p.soldier ? 'mg' : 'thump');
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
      this.quiet += dt; this.airCool -= dt;
      // lie low long enough and the search is called off
      const engaged = this.units.some(u => !u.dead && u.seen) || this.forces.list.some(p => p.state === 'shoot');
      if (this.quiet > 40 && !engaged) { this.opts.notify('The response has stood down.'); this.reset(); return; }
      if ((this.spawnCool -= dt) <= 0) {
        this.spawnCool = 3;
        for (const [type, n] of Object.entries(PLAN[this.level]))
          if (this.units.filter(u => !u.dead && u.type === type).length < n && !(type === 'heli' && (this.airCool > 0))) { if (this.spawn(type, player) && type === 'heli') this.airCool = 20; break; }
      }
    }
    const obstacles = this.units.filter(u => u.type !== 'heli').map(u => ({ x: u.pos.x, z: u.pos.z, r: u.model.hw, ref: u }));
    for (const c of this.opts.traffic.list) if (!c.off) obstacles.push({ x: c.pos.x, z: c.pos.z, r: 1.3, ref: c });
    if (!player.flying) obstacles.push({ x: player.pos.x, z: player.pos.z, r: player.model.hw + 0.4 });
    for (const u of this.units) {
      const smoke = u.hp / u.t.hp;
      if (!u.dead && smoke < 0.5 && Math.random() < dt * (smoke < 0.25 ? 14 : 6))
        this.fx.smoke.emit({ x: u.pos.x, y: u.pos.y + 2, z: u.pos.z, vy: rand(1.5, 3), vx: rand(-0.5, 0.5), r: 0.14, g: 0.14, b: 0.14, a: 0.6, s: 1.2, grow: 1.6, drag: 0.3, life: rand(2, 4) });
      if (u.dead) {
        u.timer += dt;
        if (u.type === 'heli' && !u.crashed) {
          u.vel.y -= 14 * dt; u.pos.addScaledVector(u.vel, dt);
          u.model.group.position.copy(u.pos); u.model.group.rotation.y += dt * 5; u.model.group.rotation.z += dt * 0.6;
          if (u.pos.y <= 1.2 || this.world.buildingAt(u.pos.x, u.pos.z, u.pos.y)) {
            u.crashed = true;
            this.opts.explode(u.pos.clone(), { radius: 7, power: 8, pen: 4, dmg: 30, av: 90 });
            u.pos.y = 1.2; u.model.group.position.y = 1.2; u.model.group.rotation.set(0, u.yaw, 0.6);
            this.opts.wreckage.destroy(u.model); this.fx.fireAt(u.pos.x, 1, u.pos.z);
          }
        }
        continue;
      }
      u.type === 'heli' ? this.fly(u, dt, player) : this.drive(u, dt, player, obstacles);
      if (Math.hypot(u.pos.x - player.pos.x, u.pos.z - player.pos.z) > 450) u.gone = true;
    }
    this.units = this.units.filter(u => {
      if (u.gone || (u.dead && u.timer > 60)) { this.scene.remove(u.model.group); return false; }
      return true;
    });
    this.footSoldiers(dt, player);
  }

  say(text) { if (performance.now() > this.messageAt) { this.messageAt = performance.now() + 2500; this.opts.notify(text); } }

  // One weapon strike. zone: hull, turret, track, tail, rotor or wing. scale < 1 for splash.
  hurt(u, w, zone = 'hull', dir = null, scale = 1, point = null) {
    if (u.dead) return;
    // running gear, tails and rotors are less protected than the hull
    const soft = zone === 'track' || zone === 'tail' || zone === 'rotor';
    const armor = Math.max(0, u.t.armor - (soft ? 1 : 0));
    // thin skin, engines and rotors: even rifle-calibre fire tells on a helicopter
    const fragile = u.type === 'heli' && w.pen <= 2 ? 1.6 : 1;
    let factor = penetration(w.pen, armor);
    if (!factor) { if (scale === 1) this.say('No penetration: use a heavier weapon'); return; }
    if (dir && u.type !== 'heli') { // rear and side armour are thinner
      const along = dir.x * Math.sin(u.yaw) + dir.z * Math.cos(u.yaw);
      factor *= along > 0.5 ? 1.7 : Math.abs(along) < 0.5 ? 1.3 : 1;
    }
    const dmg = w.av * factor * scale * fragile;
    this.quiet = 0;
    // plate buckles where a round gets through
    if (point && dir && (w.av >= 25 || Math.random() < 0.15)) crumple(u.model.group, point, dir, 0.25 + Math.min(0.9, w.av / 400), 0.05 + Math.min(0.25, w.av / 1500));
    u.hp -= dmg * (soft ? 0.5 : 1);
    if (zone === 'track' && (u.trackHp -= dmg) <= 0 && !u.immobile) {
      u.immobile = true; u.speed = 0; this.opts.wreckage.shed(u.model, ['wheel', 'track'], 1, 4); this.say('Running gear destroyed: target immobilised');
    }
    if (zone === 'turret' && (u.gunHp -= dmg) <= 0 && !u.disarmed && u.t.gun) {
      u.disarmed = true; this.opts.wreckage.shed(u.model, ['sight', 'launcher', 'hatch'], 2, 5); this.say('Turret hit: gun disabled');
    }
    if (zone === 'tail' && u.type === 'heli' && u.hp < u.t.hp * 0.6 && !u.tailGone) {
      u.tailGone = true; this.opts.wreckage.shed(u.model, ['tailblade'], 2, 8); this.say('Tail rotor hit: helicopter out of control');
      u.hp = Math.min(u.hp, u.t.hp * 0.25);
    }
    // parts shake loose as the damage mounts
    const stage = Math.floor((1 - Math.max(0, u.hp) / u.t.hp) * 4);
    if (stage > u.stage) { this.opts.wreckage.shed(u.model, ['panel', 'door', 'mirror', 'antenna', 'stowage', 'lightbar'], stage - u.stage, 5); u.stage = stage; }
    if (u.hp <= 0) this.kill(u);
  }
  kill(u) {
    u.dead = true; u.speed = 0; this.killed++; this.crime(u.t.heat);
    this.fx.explosion(u.pos.x, u.pos.y + 1.5, u.pos.z, 5);
    sound('boom', 30);
    if (u.type === 'heli') { u.vel.y = 2; return; }
    this.opts.wreckage.destroy(u.model);
    this.fx.fireAt(u.pos.x, 1.8, u.pos.z, 40);
  }
  blast(p, w, direct = null) {
    for (const u of this.units) {
      if (u === direct) continue;
      const d = Math.hypot(u.pos.x - p.x, u.pos.y + 1.5 - p.y, u.pos.z - p.z);
      if (d < w.radius + 2) this.hurt(u, w, 'hull', null, 0.5 * (1 - d / (w.radius + 4)));
    }
    this.forces.blast(p.x, p.y, p.z, w.radius);
  }
  // Airburst fuze: a cannon shell passing close to a helicopter bursts beside it.
  proximity(from, dir, step) {
    for (const u of this.units) {
      if (u.type !== 'heli' || u.dead) continue;
      const t = clamp(hitAt.copy(u.pos).sub(from).dot(dir), 0, step);
      if (hitAt.copy(from).addScaledVector(dir, t).distanceTo(u.pos) < 5) return { t, unit: u, zone: 'hull', point: hitAt.clone() };
    }
    return null;
  }
  raycast(o, d, max, pad) {
    let best = this.forces.raycast(o, d, max, pad);
    let t0 = best ? best.t : max;
    for (const u of this.units) {
      // skip units nowhere near the ray
      const along = (u.pos.x - o.x) * d.x + (u.pos.y - o.y) * d.y + (u.pos.z - o.z) * d.z;
      if (along < -10 || along > t0 + 10) continue;
      u.model.group.updateMatrixWorld();
      localRay.origin.copy(o); localRay.direction.copy(d);
      localRay.applyMatrix4(inverse.copy(u.model.group.matrixWorld).invert());
      for (const { zone, box } of u.model.boxes) {
        grown.copy(box);
        if (u.type === 'heli') grown.expandByScalar(1);
        if (!localRay.intersectBox(grown, hitAt)) continue;
        const t = hitAt.distanceTo(localRay.origin);
        if (t < t0) { t0 = t; best = { t, unit: u, zone, point: o.clone().addScaledVector(d, t) }; }
      }
    }
    return best;
  }
}
