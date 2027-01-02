import * as THREE from '../vendor/three.module.min.js';
import { World } from './world.js';
import { Effects } from './effects.js';
import { Roads } from './roads.js';
import { Pedestrians, Traffic } from './actors.js';
import { VEHICLES, WEAPONS, buildModel } from './vehicles.js';
import { Response } from './response.js';
import { initAudio, sound, setEngine } from './audio.js';
import { rand, clamp, angleDiff } from './util.js';
import { GFX, PHOTO, loadAssets, createPipeline, rememberGraphics } from './graphics.js';

const V = THREE.Vector3;
const $ = id => document.getElementById(id);
const CITIES = {
  toronto: { name: 'Toronto', canada: true, spawn: [-150, 60] },
  vancouver: { name: 'Vancouver', canada: true, spawn: [0, 0] },
  montreal: { name: 'Montréal', canada: true, spawn: [0, 0] },
  ottawa: { name: 'Ottawa', canada: true, spawn: [0, 60] },
  newyork: { name: 'New York', canada: false, spawn: [0, 0] },
  chicago: { name: 'Chicago', canada: false, spawn: [0, 0] },
};
const params = new URLSearchParams(location.search);
const cityId = Object.hasOwn(CITIES, params.get('city')) ? params.get('city') : 'toronto';
const city = CITIES[cityId];
const BOUNDS = { x: 830, z: 900 };

const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, PHOTO ? 1.5 : 1.25));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xb4bfca, 0.00125);
const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
const SUN = new V(180, 240, 150).normalize(); // replaced by the captured sun in photo mode
let pipeline = null;
const skyMaterial = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { sun: { value: SUN } },
  vertexShader: 'varying vec3 p; void main(){ p=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform vec3 sun; varying vec3 p;
    float hash(vec2 q){ return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453); }
    float noise(vec2 q){ vec2 i=floor(q), f=fract(q); f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
    void main(){
      vec3 d=normalize(p); float h=max(d.y,0.);
      vec3 col=mix(vec3(.46,.52,.60), vec3(.10,.22,.44), pow(h,.55));
      vec2 q=d.xz/(h+.12)*1.4; float n=0., a=.5;
      for(int i=0;i<5;i++){ n+=a*noise(q); q*=2.03; a*=.5; }
      col=mix(col, vec3(.72,.73,.76), smoothstep(.48,.78,n)*smoothstep(.01,.12,h)*.85);
      float s=max(dot(d,sun),0.); col+=vec3(1.,.85,.6)*(pow(s,900.)*6.+pow(s,12.)*.18);
      if(d.y<0.) col=mix(col, vec3(.16,.15,.14), smoothstep(0.,.15,-d.y));
      gl_FragColor=vec4(col,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), skyMaterial);
scene.add(sky);
// glass, paint and water reflect the sky
const skyScene = new THREE.Scene(); skyScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMaterial));
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(skyScene, 0, 1, 1000).texture;
scene.environmentIntensity = 0.9;
const fill = new THREE.HemisphereLight(0xc4d6f2, 0x6e6458, 1.1);
scene.add(fill);
const sun = new THREE.DirectionalLight(0xffe6c4, 3.4);
sun.castShadow = true; sun.shadow.mapSize.setScalar(PHOTO ? 4096 : 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.6;
const reach = PHOTO ? 130 : 160;
Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 10, far: 900 });
scene.add(sun, sun.target);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  pipeline?.resize();
}
addEventListener('resize', resize); resize();
function usePhotoSky(assets) {
  sky.visible = false;
  scene.background = assets.sky; scene.environment = assets.sky;
  scene.environmentIntensity = 1.5; scene.backgroundIntensity = 0.85;
  SUN.copy(assets.sun);
  fill.intensity = 0.9; sun.intensity = 3.6; sun.color.set(0xfff0dc);
  scene.fog.color.set(0xaab8c8); scene.fog.density = 0.0009;
  renderer.toneMappingExposure = 1.15;
  window.sunDirection = SUN;
  pipeline = createPipeline(renderer, scene, camera);
  pipeline.resize();
}

let world, fx, peds, traffic, response, player, started = false, paused = true, shake = 0;
const keys = {}, mouse = [false, false, false];
const look = { yaw: 0, pitch: 0.18, first: false, dist: 1, scope: false, zoom: 1 };
const ZOOM = [3, 6, 12]; // gun sight magnifications
const shells = [];

// ---------- player ----------
class Player {
  constructor(spec, pos, yaw) {
    this.spec = spec; this.flying = spec.kind === 'heli';
    this.model = buildModel(spec); scene.add(this.model.group);
    this.pos = pos.clone(); this.pos.y = this.flying ? Math.max(pos.y, 60) : 0;
    this.yaw = yaw; this.speed = 0; this.vel = new V(); this.tilt = { x: 0, z: 0 };
    this.guns = spec.guns.map((id, i) => ({ ...WEAPONS[id], cool: 0, left: WEAPONS[id].ammo, slot: i }));
    this.radius = this.flying ? 4 : spec.kind === 'tank' ? 2.6 : spec.small ? 1.8 : 2.2;
    this.aim = new V(); this.side = 1;
    this.hp = spec.hp; this.unhit = 0;
  }
  center() { return new V(this.pos.x, this.pos.y + (this.flying ? 0 : 1.8), this.pos.z); }
  velocity() { return this.flying ? this.vel.clone() : new V(Math.sin(this.yaw) * this.speed, 0, Math.cos(this.yaw) * this.speed); }
  speedNow() { return this.flying ? this.vel.length() : Math.abs(this.speed); }
  // Armour shrugs off most small-arms fire but not explosives.
  damage(amount, explosive) {
    if (this.hp <= 0) return;
    this.hp -= explosive ? amount * (0.5 + this.spec.resist * 0.5) : amount * this.spec.resist;
    this.unhit = 0;
    shake = Math.max(shake, explosive ? 0.6 : 0.08);
    $('hurt').style.opacity = explosive ? 0.9 : 0.45;
    if (this.hp <= 0) wreckPlayer();
  }
  remove() { scene.remove(this.model.group); }
  drive(dt) {
    const s = this.spec, f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const t = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
    const boost = keys.KeyX ? 1.25 : 1;
    const want = f > 0 ? s.speed * boost : f < 0 ? -s.speed * 0.4 : 0;
    const rate = keys.Space ? s.accel * 3 : f ? s.accel : s.accel * 0.7;
    this.speed += clamp((keys.Space ? 0 : want) - this.speed, -rate * dt, rate * dt);
    // tracked vehicles can pivot on the spot; wheeled ones need to be rolling
    const grip = s.kind === 'tank' ? 1 : clamp(this.speed / 7, -1, 1);
    this.yaw += t * s.turn * grip * dt;
    const before = this.pos.clone();
    this.pos.x += Math.sin(this.yaw) * this.speed * dt; this.pos.z += Math.cos(this.yaw) * this.speed * dt;
    const probe = new V();
    for (const off of [2.4, -2.4, 0]) {
      probe.set(this.pos.x + Math.sin(this.yaw) * off, 0, this.pos.z + Math.cos(this.yaw) * off);
      const px = probe.x, pz = probe.z;
      const hit = world.collide(probe, this.radius, 1.5);
      if (!hit) continue;
      const force = Math.abs(this.speed) * s.mass;
      if (hit.b && force > (hit.b.mat === 'wood' ? 60 : hit.b.mat === 'brick' ? 120 : 280)) { // ramming
        world.damage(new V(hit.x, 2, hit.z), { radius: 2 + force / 400, pen: force > 500 ? 4 : 3, dmg: force / 12 });
        fx.dust(hit.x, 2, hit.z, 3, 3); shake = Math.max(shake, 0.3); sound('boom', 60);
        this.speed *= 0.55;
      } else this.speed *= 0.9;
      this.pos.x += probe.x - px; this.pos.z += probe.z - pz;
    }
    if (world.isWater(this.pos.x, this.pos.z)) { this.pos.copy(before); this.speed = 0; }
    for (const c of traffic.list) {
      const dx = c.pos.x - this.pos.x, dz = c.pos.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d < this.radius + 1.4 && c.pos.y < 2) {
        const push = Math.max(3, Math.abs(this.speed));
        c.pos.x += dx / d * (this.radius + 1.4 - d); c.pos.z += dz / d * (this.radius + 1.4 - d);
        if (Math.abs(this.speed) > 4) { traffic.destroy(c, dx / d * push * 0.8, push * 0.25, dz / d * push * 0.8); this.speed *= 1 - 3 / (s.mass + 5); }
        else this.speed *= 0.9;
      }
    }
    if (Math.abs(this.speed) > 2) for (const p of peds.list) {
      if (p.state === 'ragdoll' && p.timer < 0.6) continue;
      if (Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z) < this.radius + 0.4)
        peds.ragdoll(p, Math.sin(this.yaw) * this.speed * 0.9, 3, Math.cos(this.yaw) * this.speed * 0.9);
    }
    world.props.ram(this.pos, this.radius, this.speed, this.yaw);
    for (const w of this.model.wheels) w.pivot.rotation.x += this.speed * dt / w.r;
    setEngine(true, 35 + Math.abs(this.speed) * 3, 0.16);
  }
  fly(dt) {
    const s = this.spec;
    const f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const r = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
    const up = (keys.Space ? 1 : 0) - (keys.KeyC ? 1 : 0);
    this.yaw += angleDiff(look.yaw, this.yaw) * Math.min(1, dt * s.turn * 2);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const want = new V(sy * f - cy * r, 0, cy * f + sy * r).multiplyScalar(s.speed);
    want.y = up * 18;
    const dv = want.sub(this.vel), max = s.accel * dt;
    if (dv.length() > max) dv.setLength(max);
    this.vel.add(dv);
    this.pos.addScaledVector(this.vel, dt);
    this.pos.y = clamp(this.pos.y, 4, 620);
    const hit = world.collide(this.pos, this.radius, this.pos.y - 1);
    if (hit) { this.vel.multiplyScalar(0.4); shake = Math.max(shake, 0.2); }
    const roof = world.buildingAt(this.pos.x, this.pos.z);
    if (roof && this.pos.y < roof.h + 3) { this.pos.y = roof.h + 3; this.vel.y = Math.max(0, this.vel.y); }
    const lf = this.vel.x * sy + this.vel.z * cy, lr = -this.vel.x * cy + this.vel.z * sy;
    this.tilt.x += (lf / s.speed * 0.25 - this.tilt.x) * Math.min(1, dt * 4);
    this.tilt.z += (lr / s.speed * 0.35 - this.tilt.z) * Math.min(1, dt * 4);
    for (const { r: rotor, axis } of this.model.rotors) rotor.rotation[axis] += dt * 31;
    setEngine(true, 46 + 7 * Math.sin(performance.now() / 22), 0.2);
  }
  update(dt) {
    if ((this.unhit += dt) > 15) this.hp = Math.min(this.spec.hp, this.hp + this.spec.hp * 0.02 * dt); // field repairs
    this.flying ? this.fly(dt) : this.drive(dt);
    this.pos.x = clamp(this.pos.x, -BOUNDS.x, BOUNDS.x); this.pos.z = clamp(this.pos.z, -BOUNDS.z, BOUNDS.z);
    const m = this.model, g = m.group;
    g.position.copy(this.pos);
    g.rotation.order = 'YXZ'; g.rotation.set(this.tilt.x, this.yaw, this.tilt.z);
    // slew the turret toward the aim point
    g.updateMatrixWorld(true);
    const local = g.worldToLocal(this.aim.clone()).sub(m.turret.position);
    const yaw = Math.atan2(local.x, local.z);
    const pitch = Math.atan2(local.y - m.gun.position.y, Math.hypot(local.x, local.z));
    const slew = this.flying ? 12 : this.spec.kind === 'tank' ? 1.8 : 3.2;
    m.turret.rotation.y += clamp(angleDiff(yaw, m.turret.rotation.y), -slew * dt, slew * dt);
    m.gun.rotation.x += clamp(-clamp(pitch, this.flying ? -1.3 : -0.2, this.flying ? 0.4 : 1.1) - m.gun.rotation.x, -slew * dt, slew * dt);
    g.updateMatrixWorld(true);
    const held = [mouse[0], mouse[2] || keys.KeyE, keys.KeyF];
    this.guns.forEach((w, i) => {
      w.cool -= dt;
      if (w.ammo && w.left <= 0 && w.cool <= 0) w.left = w.ammo;
      if (held[i] && w.cool <= 0) this.fire(w, i);
    });
  }
  fire(w, slot) {
    const m = this.model;
    // helicopter pods alternate left and right
    let muzzle = m.muzzles[slot];
    if (this.flying && slot > 0) muzzle = m.muzzles[(this.side = 3 - this.side)];
    const from = muzzle.getWorldPosition(new V());
    const barrelled = !this.flying && (slot === 0 || (slot === 1 && this.spec.kind === 'tank'));
    const dir = barrelled ? new V(0, 0, 1).applyQuaternion(m.gun.getWorldQuaternion(new THREE.Quaternion())) : this.aim.clone().sub(from).normalize();
    if (w.spread) dir.set(dir.x + rand(-w.spread, w.spread), dir.y + rand(-w.spread, w.spread), dir.z + rand(-w.spread, w.spread)).normalize();
    w.cool = w.reload;
    if (w.ammo && --w.left <= 0) w.cool = w.refill;
    sound(w.sound);
    fx.muzzle(from, dir, w.flash);
    if (w.recoil) { shake = Math.max(shake, w.recoil * 0.5); if (!this.flying) this.speed -= w.recoil * 1.2 * Math.cos(m.turret.rotation.y); }
    scare(this.pos.x, this.pos.z, w.radius > 2 ? 110 : 65);
    if (w.shell) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, w.trail ? 1.6 : 0.9), new THREE.MeshBasicMaterial({ color: w.trail ? 0x333333 : 0xffc766 }));
      mesh.position.copy(from); scene.add(mesh);
      shells.push({ mesh, pos: from.clone(), vel: dir.multiplyScalar(w.shell), w, life: 6 });
    } else hitscan(w, from, dir);
  }
}

// ---------- combat ----------
function trace(o, d, max, pad) {
  let best = world.raycast(o, d, max);
  for (const h of [world.props.raycast(o, d, best ? best.t : max), peds.raycast(o, d, best ? best.t : max, pad), traffic.raycast(o, d, best ? best.t : max), response.raycast(o, d, best ? best.t : max, pad)])
    if (h && (!best || h.t < best.t)) best = h;
  return best;
}
function scare(x, z, r) { peds.scare(x, z, r); traffic.scare(x, z, r); }
let toastTimer = 0;
function notify(text) { $('toast').textContent = text; $('toast').style.opacity = 1; toastTimer = 4; }
function wreckPlayer() {
  fx.explosion(player.pos.x, player.pos.y + 2, player.pos.z, 8); fx.fireAt(player.pos.x, player.pos.y + 1, player.pos.z);
  sound('boom', 0);
  $('deadStats').textContent = `${world.levelled} buildings levelled · ${response.killed} response vehicles destroyed`;
  setTimeout(() => show('dead'), 900);
}

function hitscan(w, from, dir) {
  const h = trace(from, dir, 500, 0.5);
  const to = h ? h.point : from.clone().addScaledVector(dir, 500);
  fx.tracer(from, to);
  if (!h) return;
  const p = h.point;
  scare(p.x, p.z, 30);
  if (h.part) { world.props.hit(h.part, w, dir); fx.sparks(p.x, p.y, p.z, 2); }
  else if (h.unit) { response.hurt(h.unit, w.car, w.power); fx.sparks(p.x, p.y, p.z, 4); }
  else if (h.ped) (response.forces.list.includes(h.ped) ? response.forces : peds).ragdoll(h.ped, dir.x * 7, 2.5, dir.z * 7);
  else if (h.car) { traffic.shoot(h.car, w.car); fx.sparks(p.x, p.y, p.z, 5); }
  else {
    fx.sparks(p.x, p.y, p.z, 3);
    if (Math.random() < 0.3) fx.dust(p.x, p.y, p.z, 0.8, 1);
    if (h.b) world.strike(h, w);
  }
}

function explode(p, w, hostile = false) {
  const { radius, power } = w;
  if (!hostile) response.blast(p, radius, power);
  fx.explosion(p.x, Math.max(p.y, 1), p.z, radius * 0.75);
  // enemy weapons list their damage to walls separately from damage to the player
  world.damage(p, { radius, pen: w.pen, dmg: w.wall ?? w.dmg });
  peds.blast(p.x, p.y, p.z, radius);
  traffic.blast(p.x, p.y, p.z, radius);
  scare(p.x, p.z, 70 + radius * 10);
  const d = player.pos.distanceTo(p);
  sound('boom', d);
  shake = Math.max(shake, clamp(radius / 8 * (1 - d / 180), 0, 0.8));
  if (p.y < 2 && radius > 5) fx.fireAt(p.x, 0.5, p.z, 10);
}

// Returns how far along this step an enemy shell meets the player, or null.
function meetsPlayer(from, dir, step) {
  const c = player.center(), t = clamp(c.clone().sub(from).dot(dir), 0, step);
  return from.clone().addScaledVector(dir, t).distanceTo(c) < player.radius + 0.6 ? t : null;
}
function fireShell(from, dir, w) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, w.trail ? 1.6 : 0.9), new THREE.MeshBasicMaterial({ color: w.trail ? 0x333333 : 0xff8855 }));
  mesh.position.copy(from); scene.add(mesh);
  shells.push({ mesh, pos: from.clone(), vel: dir.clone().multiplyScalar(w.shell), w, life: 6, hostile: true });
}
function updateShells(dt) {
  for (const s of shells) {
    const w = s.w;
    s.life -= dt;
    if (w.guided && !s.hostile) { // steer toward the crosshair
      const want = player.aim.clone().sub(s.pos);
      if (want.length() > 6) s.vel.lerp(want.setLength(w.shell), Math.min(1, dt * 3.5)).setLength(w.shell);
    }
    if (w.drop) s.vel.y -= w.drop * dt;
    const step = s.vel.length() * dt, dir = s.vel.clone().normalize();
    const h = s.hostile ? world.raycast(s.pos, dir, step) : trace(s.pos, dir, step, 0.8);
    const struck = s.hostile ? meetsPlayer(s.pos, dir, step) : null;
    if (h || struck !== null || s.life <= 0 || s.pos.y < 0) {
      s.dead = true; scene.remove(s.mesh); s.mesh.geometry.dispose(); s.mesh.material.dispose();
      const p = struck !== null ? s.pos.clone().addScaledVector(dir, struck) : h ? h.point : s.pos.clone();
      p.y = Math.max(p.y, 0.3);
      explode(p, w, s.hostile);
      if (struck !== null) player.damage(w.dmg, true);
      continue;
    }
    s.pos.addScaledVector(s.vel, dt);
    s.mesh.position.copy(s.pos); s.mesh.lookAt(s.pos.clone().add(s.vel));
    if (w.trail) fx.smoke.emit({ x: s.pos.x, y: s.pos.y, z: s.pos.z, r: 0.75, g: 0.74, b: 0.72, a: 0.55, s: 0.8, grow: 2.5, life: rand(0.5, 1.3) });
    if (w.trail) fx.fire.emit({ x: s.pos.x, y: s.pos.y, z: s.pos.z, r: 1, g: 0.6, b: 0.2, s: 1, life: 0.06 });
  }
  for (let i = shells.length - 1; i >= 0; i--) if (shells[i].dead) shells.splice(i, 1);
}

// ---------- camera ----------
function updateCamera(dt) {
  const heli = player.flying;
  const dir = new V(Math.sin(look.yaw) * Math.cos(look.pitch), -Math.sin(look.pitch), Math.cos(look.yaw) * Math.cos(look.pitch));
  const goal = player.pos.clone(); goal.y += heli ? 1 : 3.6;
  if (!player.follow || player.follow.distanceTo(goal) > 25) player.follow = goal.clone();
  else player.follow.lerp(goal, 1 - Math.exp(-dt * 11));
  const focus = player.follow.clone();
  if (look.scope) { // through the gunner's sight, mounted just above the gun
    const m = player.model;
    m.group.updateMatrixWorld(true);
    m.gun.getWorldPosition(camera.position);
    camera.position.y += heli ? -0.5 : 0.7;
  } else if (look.first) {
    camera.position.copy(focus).addScaledVector(new V(dir.x, 0, dir.z).normalize(), heli ? 4 : 1.5);
    camera.position.y += heli ? -1.4 : 0.6;
  } else {
    let dist = (heli ? 24 : 15) * look.dist;
    const back = dir.clone().negate();
    // keep the camera out of buildings
    const h = world.raycast(focus, back, dist);
    if (h && h.b) dist = Math.max(4, h.t - 1);
    camera.position.copy(focus).addScaledVector(back, dist);
    camera.position.y = Math.max(1, camera.position.y + (heli ? 5 : 2));
  }
  shake *= Math.exp(-5 * dt);
  const jolt = look.scope ? shake * 0.15 : shake; // stabilised sight
  camera.position.x += rand(-jolt, jolt); camera.position.y += rand(-jolt, jolt);
  camera.lookAt(camera.position.clone().add(dir));
  const scoped = Math.atan(Math.tan(Math.PI / 6) / ZOOM[look.zoom]) * 360 / Math.PI;
  if (look.scope) camera.fov = scoped;
  else camera.fov += ((keys.KeyZ ? 28 : 60) - Math.max(camera.fov, 28)) * Math.min(1, dt * 10) + Math.max(0, 28 - camera.fov); camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  // aim at whatever is under the crosshair, ignoring things behind the vehicle
  const skip = look.first || look.scope ? 0 : camera.position.distanceTo(focus);
  const start = camera.position.clone().addScaledVector(dir, skip);
  const hit = trace(start, dir, 800, 0.6);
  player.aim.copy(hit ? hit.point : start.addScaledVector(dir, 800));
  model_visibility();
  sun.target.position.copy(player.pos); sun.target.position.y = 0;
  sun.position.copy(sun.target.position).addScaledVector(SUN, 400);
}
function model_visibility() {
  player.model.group.visible = !(look.scope || (look.first && player.flying));
  $('scope').hidden = !look.scope; $('crosshair').style.display = look.scope ? 'none' : '';
}

// ---------- HUD ----------
const map = $('map').getContext('2d');
let mapImage;
function drawMapImage() {
  const c = document.createElement('canvas'); c.width = 1900; c.height = 2000;
  const g = c.getContext('2d'); g.translate(950, 1000);
  g.fillStyle = '#6d6a64'; g.fillRect(-950, -1000, 1900, 2000);
  const path = p => { g.beginPath(); p.forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); };
  const fill = (list, col) => { g.fillStyle = col; for (const p of list) { path(p); g.fill(); } };
  fill(world.data.parks, '#4f6b38'); fill(world.water, '#2c5570');
  g.strokeStyle = '#26282b'; g.lineWidth = 9;
  for (const r of world.data.roads) if (!/footway|pedestrian|service/.test(r.k)) { path(r.p); g.stroke(); }
  mapImage = c;
}
function drawHud() {
  const W = 200, scale = 0.55;
  map.save();
  map.clearRect(0, 0, W, W);
  map.beginPath(); map.arc(W / 2, W / 2, W / 2, 0, Math.PI * 2); map.clip();
  map.translate(W / 2, W / 2); map.rotate(look.yaw + Math.PI); map.scale(scale, scale); map.translate(-player.pos.x, -player.pos.z);
  map.drawImage(mapImage, -950, -1000);
  map.fillStyle = '#c9c2b4';
  for (const b of world.grid.query(player.pos.x - 260, player.pos.z - 260, player.pos.x + 260, player.pos.z + 260)) {
    if (b.dead) continue;
    map.beginPath(); b.p.forEach(([x, z], i) => i ? map.lineTo(x, z) : map.moveTo(x, z)); map.fill();
  }
  map.fillStyle = '#ff3b30';
  for (const u of response.units) if (!u.dead) map.fillRect(u.pos.x - 7, u.pos.z - 7, 14, 14);
  for (const p of response.forces.list) if (p.state === 'advance' || p.state === 'shoot') map.fillRect(p.pos.x - 3, p.pos.z - 3, 6, 6);
  map.translate(player.pos.x, player.pos.z); map.rotate(-player.yaw);
  map.fillStyle = '#fff'; map.beginPath(); map.moveTo(0, 16); map.lineTo(9, -10); map.lineTo(-9, -10); map.fill();
  map.restore();
  $('stats').textContent = `Buildings levelled ${world.levelled} · Wall sections destroyed ${world.panelsBroken} · Cars wrecked ${traffic.wrecked} · People knocked down ${peds.hit}`;
  const frac = clamp(player.hp / player.spec.hp, 0, 1);
  $('hp').style.width = `${frac * 100}%`; $('hp').style.background = frac > 0.5 ? '#d8d8d2' : frac > 0.25 ? '#d6a35c' : '#c8463c';
  $('wanted').textContent = response.level ? `Response level ${response.level} of 5` : '';
  $('speed').textContent = player.flying ? `ALT ${Math.round(player.pos.y)} m · ${Math.round(player.vel.length() * 3.6)} km/h` : `${Math.round(Math.abs(player.speed) * 3.6)} km/h`;
  $('weapons').innerHTML = player.guns.map((w, i) => {
    const ready = w.cool <= 0 || w.reload < 0.5 && !(w.ammo && w.left <= 0);
    const state = w.ammo ? (w.left > 0 ? `${w.left}/${w.ammo}` : 'reloading') : ready ? 'ready' : 'loading';
    return `<div class="${ready ? '' : 'busy'}"><kbd>${['LMB', 'RMB', 'F'][i]}</kbd> ${w.name}<span>${state}</span></div>`;
  }).join('');
  if (look.scope) $('range').textContent = `${ZOOM[look.zoom]}×  ·  ${player.aim.distanceTo(camera.position) < 790 ? Math.round(player.aim.distanceTo(camera.position)) + ' m' : '— m'}`;
  const m = player.model.muzzles[0].getWorldPosition(new V());
  const barrel = new V(0, 0, 1).applyQuaternion(player.model.gun.getWorldQuaternion(new THREE.Quaternion()));
  const at = m.addScaledVector(barrel, m.distanceTo(player.aim)).project(camera);
  const marker = $('barrel');
  marker.style.display = at.z < 1 ? 'block' : 'none';
  marker.style.left = `${(at.x + 1) * 50}%`; marker.style.top = `${(1 - at.y) * 50}%`;
}

// ---------- menus ----------
let selected = VEHICLES.some(v => v.id === params.get('v')) ? params.get('v') : 'leopard';
function buildMenu() {
  $('cities').innerHTML = Object.entries(CITIES).map(([id, c]) => `<button class="city${id === cityId ? ' on' : ''}" data-id="${id}">${c.name}</button>`).join('');
  for (const el of $('cities').children) el.onclick = () => { if (el.dataset.id !== cityId) location.search = `?city=${el.dataset.id}&v=${selected}&gfx=${GFX}`; };
  for (const el of $('modes').children) {
    el.classList.toggle('on', el.dataset.id === GFX);
    el.onclick = () => { if (el.dataset.id !== GFX) location.search = `?city=${cityId}&v=${selected}&gfx=${el.dataset.id}`; };
  }
  $('vehicles').innerHTML = VEHICLES.map(v => `<button class="card" data-id="${v.id}"><b>${v.name}</b><i>${v.nation} · ${v.type}</i><small>${v.guns.map(g => WEAPONS[g].name).join('<br>')}</small></button>`).join('');
  for (const el of $('vehicles').children) {
    el.onclick = () => { selected = el.dataset.id; markSelected(); };
    el.ondblclick = () => deploy();
  }
  markSelected();
}
function markSelected() { for (const el of $('vehicles').children) el.classList.toggle('on', el.dataset.id === selected); }
function show(id) {
  if (id === 'help' && world) $('stats').hidden = !player;
  paused = !!id;
  for (const m of ['menu', 'help', 'dead']) $(m).hidden = m !== id;
  $('hud').hidden = !!id || !player;
  if (id) { document.exitPointerLock?.(); setEngine(false, 40, 0); mouse.fill(false); for (const k in keys) keys[k] = false; }
}
function lock() { try { renderer.domElement.requestPointerLock()?.catch?.(() => {}); } catch { /* not supported */ } }
function deploy() {
  initAudio();
  const spec = VEHICLES.find(v => v.id === selected);
  const pos = player ? player.pos.clone() : new V(spawn.x, 0, spawn.z);
  const yaw = player ? player.yaw : spawn.yaw;
  if (player && player.flying && spec.kind !== 'heli') Object.assign(pos, safeSpot(pos.x, pos.z));
  if (player && player.hp <= 0) { response.reset(); for (const s of shells) scene.remove(s.mesh); shells.length = 0; Object.assign(pos, safeSpot(pos.x + rand(-300, 300), pos.z + rand(-300, 300))); pos.y = 0; }
  player?.remove();
  player = new Player(spec, pos, yaw);
  look.yaw = yaw; look.pitch = player.flying ? 0.3 : 0.12; look.scope = false;
  if (!started) { started = true; peds.start(pos.x, pos.z); traffic.start(pos.x, pos.z); }
  $('vname').textContent = spec.name;
  show(null); lock();
}
// Nearest point on a road, clear of buildings and water
function safeSpot(x, z) {
  let best = { x: 0, z: 0 }, bd = 1e9;
  for (const e of world.roads.edges) {
    const d = Math.hypot(e.a.x - x, e.a.z - z);
    if (d < bd && !world.buildingAt(e.a.x, e.a.z, 1) && !world.isWater(e.a.x, e.a.z)) { bd = d; best = { x: e.a.x, z: e.a.z, yaw: Math.atan2(e.dx, e.dz) }; }
  }
  return best;
}
let spawn, helpFrom = 'menu';
$('deploy').onclick = deploy;
$('openHelp').onclick = () => { helpFrom = 'menu'; show('help'); };
$('closeHelp').onclick = () => { if (helpFrom === 'menu') show('menu'); else { show(null); lock(); } };
$('restart').onclick = () => location.reload();
$('respawn').onclick = () => show('menu');

addEventListener('keydown', e => {
  if (!world) return;
  if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat || (player && player.hp <= 0)) return;
  if (e.code === 'KeyH' && player) { if ($('help').hidden) { helpFrom = paused ? 'menu' : 'game'; show('help'); } else $('closeHelp').click(); }
  if ((e.code === 'Tab' || e.code === 'KeyM') && player) { if ($('menu').hidden) show('menu'); else { show(null); lock(); } }
  if (paused) return;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { look.scope = !look.scope; hudTime = 0; }
  if (e.code === 'KeyV') { look.first = !look.first; look.scope = false; }
  if (e.code === 'KeyR') { Object.assign(player.pos, safeSpot(player.pos.x, player.pos.z), {}); player.pos.y = player.flying ? 60 : 0; player.speed = 0; player.vel.set(0, 0, 0); }
});
addEventListener('keyup', e => keys[e.code] = false);
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.fill(false); });
renderer.domElement.addEventListener('mousedown', e => {
  if (paused) return;
  if (document.pointerLockElement !== renderer.domElement) lock();
  mouse[e.button] = true;
});
addEventListener('mouseup', e => mouse[e.button] = false);
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => {
  // with pointer lock the mouse aims freely; without it, drag to aim
  if (paused || (document.pointerLockElement !== renderer.domElement && !e.buttons)) return;
  const k = look.scope ? 0.0023 / ZOOM[look.zoom] : keys.KeyZ ? 0.0009 : 0.0023;
  look.yaw -= e.movementX * k;
  look.pitch = clamp(look.pitch + e.movementY * k, -0.9, 1.35);
});
let wheel = 0;
addEventListener('wheel', e => {
  if (!look.scope) { look.dist = clamp(look.dist * (e.deltaY > 0 ? 1.1 : 0.9), 0.5, 2.5); return; }
  // trackpads send many small steps, so add them up before changing magnification
  wheel += e.deltaY;
  if (Math.abs(wheel) > 60) { look.zoom = clamp(look.zoom - Math.sign(wheel), 0, ZOOM.length - 1); wheel = 0; }
}, { passive: true });
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && !paused) { helpFrom = 'game'; show('help'); } // Esc pauses
});

// ---------- loop ----------
let last = performance.now(), hudTime = 0, tally = 0, slow = 0;
// If the machine cannot keep up, trade resolution and then shadows for speed.
function adapt(seconds) {
  slow = seconds > 0.038 && !paused ? slow + seconds : Math.max(0, slow - seconds);
  if (slow < 4) return;
  slow = 0;
  const ratio = renderer.getPixelRatio();
  if (ratio > 1) { renderer.setPixelRatio(Math.max(1, ratio - 0.25)); resize(); }
  else if (pipeline?.reduce()) return;
  else if (ratio > 0.75) { renderer.setPixelRatio(0.75); resize(); }
  else sun.castShadow = false;
}
function frame(now) {
  adapt(Math.min((now - last) / 1000, 1));
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  if (player && !paused) step(dt);
  else if (!player) { // slow orbit behind the menu
    const a = now * 0.00004;
    camera.position.set(Math.sin(a) * 650 - 150, 330, Math.cos(a) * 650 + 150); camera.lookAt(-150, 60, 150);
  }
  pipeline ? pipeline.render(now / 1000) : renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
function step(dt) {
  updateCamera(dt);
  player.update(dt);
  updateShells(dt);
  peds.update(dt, player.pos);
  traffic.update(dt, player.pos, player, response.units.filter(u => u.type !== 'heli').map(u => ({ x: u.pos.x, z: u.pos.z, r: 2 })));
  response.update(dt, player);
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) $('toast').style.opacity = 0;
  $('hurt').style.opacity = Math.max(0, $('hurt').style.opacity - dt * 1.5);
  world.update(dt);
  fx.update(dt);
  const total = world.panelsBroken + world.levelled * 40 + traffic.wrecked * 8 + peds.hit * 6;
  if (total > tally) response.crime(total - tally);
  tally = total;
  for (const m of [fx.smoke, fx.fire]) m.mat.uniforms.scale.value = renderer.domElement.height / 2 / Math.tan(camera.fov * Math.PI / 360);
  if ((hudTime -= dt) <= 0) { hudTime = 0.07; drawHud(); }
}

async function load() {
  const res = await fetch(`data/${cityId}.json`);
  if (!res.ok) throw new Error(`map data: HTTP ${res.status}`);
  const data = await res.json();
  let assets = null;
  if (PHOTO) {
    $('loading').textContent = 'Loading photorealistic textures and sky…';
    try { assets = await loadAssets(); usePhotoSky(assets); } catch (e) { console.warn('Photorealistic assets unavailable, using standard graphics', e); }
  }
  rememberGraphics();
  [BOUNDS.x, BOUNDS.z] = data.half;
  fx = new Effects(scene);
  world = new World(scene, data, fx, assets);
  const roads = world.roads = new Roads(data);
  peds = new Pedestrians(scene, world, roads, fx);
  traffic = new Traffic(scene, world, roads, fx);
  response = new Response(scene, world, roads, fx, peds, { canada: city.canada, notify, fireShell, explode: (p, w) => explode(p, w, true) });
  world.onCollapse = b => { scare(b.cx, b.cz, 160); sound('collapse', player ? player.pos.distanceTo(new V(b.cx, 0, b.cz)) : 0); peds.blast(b.cx, 1, b.cz, Math.min(b.x1 - b.x0, b.z1 - b.z0) / 2 + 2); traffic.blast(b.cx, 1, b.cz, Math.min(b.x1 - b.x0, b.z1 - b.z0) / 2 + 2); };
  world.onImpact = (p, r) => { peds.blast(p.x, p.y, p.z, r); traffic.blast(p.x, p.y, p.z, r); };
  traffic.onExplode = c => { peds.blast(c.pos.x, 1, c.pos.z, 4); peds.scare(c.pos.x, c.pos.z, 60); if (player) sound('boom', player.pos.distanceTo(c.pos)); };
  drawMapImage();
  $('trafficCredit').textContent = data.traffic ? `Traffic volumes: ${data.traffic.credit}.` : 'Traffic volumes here are estimated from road type.';
  spawn = safeSpot(...city.spawn);
  buildMenu();
  $('loading').remove();
  $('deploy').disabled = false;
  show('menu');
  requestAnimationFrame(frame);
  // test hook
  window.game = { get player() { return player; }, response, world, peds, traffic, look, keys, mouse, step, deploy: id => { selected = id; deploy(); } };
}
load().catch(e => { $('loading').textContent = `Could not load the game: ${e.message}`; console.error(e); });
