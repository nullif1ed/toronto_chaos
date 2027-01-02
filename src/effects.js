import * as THREE from '../vendor/three.module.min.js';
import { rand } from './util.js';

const dummy = new THREE.Object3D();
const col = new THREE.Color();

// Lumpy alpha mask so smoke and dust do not look like soft discs
function puffTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 70; i++) {
    const a = rand(0, 7), r = rand(0, 40), x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r, s = rand(8, 24);
    const gr = g.createRadialGradient(x, y, 0, x, y, s); gr.addColorStop(0, 'rgba(255,255,255,.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x - s, y - s, s * 2, s * 2);
  }
  return new THREE.CanvasTexture(c);
}

class Particles {
  constructor(scene, max, additive) {
    this.max = max; this.next = 0;
    this.items = Array.from({ length: max }, () => ({ life: 0 }));
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 600 }, puff: { value: additive ? null : puffTexture() }, soft: { value: additive ? 0 : 1 } },
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute vec4 pcolor; attribute float size; uniform float scale; varying vec4 vC;
        void main(){ vC=pcolor; vec4 mv=modelViewMatrix*vec4(position,1.);
        gl_PointSize=min(size*scale/max(-mv.z,1.),700.); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D puff; uniform float soft; varying vec4 vC; void main(){ float d=length(gl_PointCoord-.5)*2.;
        if(d>1.) discard; float a=soft>.5 ? texture2D(puff, gl_PointCoord).a : 1.-d*d;
        vec3 rgb=vC.rgb*(soft>.5 ? 1.15-gl_PointCoord.y*.4 : 1.); gl_FragColor=vec4(rgb, vC.a*a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  emit(o) {
    const i = this.next; this.next = (i + 1) % this.max;
    Object.assign(this.items[i], { vx: 0, vy: 0, vz: 0, grow: 0, drag: 1, grav: 0, a: 1 }, o, { max: o.life });
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      const p = this.items[i];
      if (p.life <= 0) { this.size[i] = 0; continue; }
      p.life -= dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.grav * dt;
      p.x += p.vx * dt; p.y = Math.max(0.2, p.y + p.vy * dt); p.z += p.vz * dt;
      p.s += p.grow * dt;
      this.pos.set([p.x, p.y, p.z], i * 3);
      this.col.set([p.r, p.g, p.b, p.a * Math.max(0, p.life / p.max)], i * 4);
      this.size[i] = p.s;
    }
    for (const a of Object.values(this.points.geometry.attributes)) a.needsUpdate = true;
  }
}

// Tumbling chunks of masonry and glass that fall and come to rest
class Debris {
  constructor(scene, max, jagged = false) {
    this.max = max; this.next = 0;
    const shape = new THREE.BoxGeometry(1, 1, 1);
    if (jagged) { // knock the corners about so chunks do not look like dice
      const p = shape.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = k => (Math.sin(x * 91 + y * 47 + z * 13 + k * 7) * 437.5) % 1 * 0.42;
        p.setXYZ(i, x * (1 + n(1)), y * (1 + n(2)), z * (1 + n(3)));
      }
      shape.computeVertexNormals();
    }
    this.mesh = new THREE.InstancedMesh(shape, new THREE.MeshLambertMaterial(), max);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true;
    this.items = [];
    dummy.scale.set(0, 0, 0); dummy.updateMatrix();
    for (let i = 0; i < max; i++) { this.mesh.setMatrixAt(i, dummy.matrix); this.mesh.setColorAt(i, col.set(0x888888)); }
    scene.add(this.mesh);
  }
  add(x, y, z, sx, sy, sz, color, vx = 0, vy = 0, vz = 0, resting = false) {
    const i = this.next; this.next = (i + 1) % this.max;
    const p = { x, y, z, sx, sy, sz, vx, vy, vz, rx: rand(0, 6), ry: rand(0, 6), rz: rand(0, 6),
      wx: rand(-5, 5), wy: rand(-5, 5), wz: rand(-5, 5), awake: !resting };
    this.items[i] = p;
    this.mesh.setColorAt(i, col.set(color));
    this.mesh.instanceColor.needsUpdate = true;
    this.write(i, p);
  }
  write(i, p) {
    dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(p.rx, p.ry, p.rz); dummy.scale.set(p.sx, p.sy, p.sz);
    dummy.updateMatrix(); this.mesh.setMatrixAt(i, dummy.matrix); this.mesh.instanceMatrix.needsUpdate = true;
  }
  update(dt) {
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      if (!p || !p.awake) continue;
      p.vy -= 20 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.rx += p.wx * dt; p.ry += p.wy * dt; p.rz += p.wz * dt;
      const floor = Math.min(p.sx, p.sy, p.sz) / 2 + 0.05;
      if (p.y < floor) {
        p.y = floor; p.vy *= -0.25; p.vx *= 0.6; p.vz *= 0.6; p.wx *= 0.5; p.wy *= 0.5; p.wz *= 0.5;
        if (Math.abs(p.vy) < 1.5) {
          p.awake = false;
          // lie flat on the thinnest face
          p.rx = Math.round(p.rx / Math.PI) * Math.PI + rand(-0.15, 0.15);
          p.rz = Math.round(p.rz / Math.PI) * Math.PI + rand(-0.15, 0.15);
        }
      }
      this.write(i, p);
    }
  }
}

export class Effects {
  constructor(scene) {
    this.smoke = new Particles(scene, 2500, false);
    this.fire = new Particles(scene, 1500, true);
    this.debris = new Debris(scene, 2500, true);
    this.rubble = new Debris(scene, 6000, true);
    this.flash = new THREE.PointLight(0xffaa55, 0, 90, 1.5);
    scene.add(this.flash);
    this.tracers = Array.from({ length: 160 }, () => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
      m.visible = false; scene.add(m); return { m, life: 0 };
    });
    this.tracerNext = 0;
    this.burning = [];
  }
  dust(x, y, z, size = 4, n = 3) {
    for (let i = 0; i < n; i++) {
      const g = rand(0.45, 0.62);
      this.smoke.emit({ x: x + rand(-2, 2), y: y + rand(-1, 2), z: z + rand(-2, 2), vx: rand(-4, 4), vy: rand(-0.5, 2), vz: rand(-4, 4),
        r: g, g: g * 0.95, b: g * 0.88, a: 0.65, s: size, grow: size * 0.5, drag: 0.8, life: rand(2, 5) });
    }
  }
  sparks(x, y, z, n = 5) {
    for (let i = 0; i < n; i++)
      this.fire.emit({ x, y, z, vx: rand(-9, 9), vy: rand(-2, 11), vz: rand(-9, 9), r: 1, g: rand(0.6, 0.9), b: 0.3, s: 0.3, grav: 20, life: rand(0.2, 0.6) });
  }
  explosion(x, y, z, r) {
    for (let i = 0; i < 4 + r * 2; i++)
      this.fire.emit({ x, y, z, vx: rand(-r, r) * 1.6, vy: rand(-r * 0.5, r) * 1.6, vz: rand(-r, r) * 1.6,
        r: 1, g: rand(0.3, 0.7), b: 0.08, s: rand(0.4, 0.8) * r, grow: r, drag: 4, life: rand(0.25, 0.7) });
    for (let i = 0; i < 3 + r; i++) {
      const g = rand(0.12, 0.35);
      this.smoke.emit({ x, y, z, vx: rand(-r, r), vy: rand(0, r), vz: rand(-r, r), r: g, g, b: g, a: 0.7, s: r * 0.5, grow: r * 0.6, drag: 1.5, grav: -1.2, life: rand(1.5, 4) });
    }
    this.sparks(x, y, z, 6 + r * 2);
    this.flash.position.set(x, y + 2, z); this.flash.intensity = r * 90;
  }
  muzzle(p, dir, size) {
    for (let i = 0; i < 3; i++)
      this.fire.emit({ x: p.x + dir.x * i * size * 0.4, y: p.y + dir.y * i * size * 0.4, z: p.z + dir.z * i * size * 0.4, r: 1, g: 0.75, b: 0.3, s: size * (1 - i * 0.25), life: 0.07 });
    if (size > 2) for (let i = 0; i < 8; i++)
      this.smoke.emit({ x: p.x, y: p.y, z: p.z, vx: dir.x * rand(2, 14), vy: rand(0, 2), vz: dir.z * rand(2, 14), r: 0.6, g: 0.58, b: 0.55, a: 0.5, s: 1.5, grow: 3, drag: 2, life: rand(0.6, 1.6) });
  }
  tracer(from, to) {
    const t = this.tracers[this.tracerNext]; this.tracerNext = (this.tracerNext + 1) % this.tracers.length;
    const len = from.distanceTo(to);
    t.from = from.clone(); t.dir = to.clone().sub(from).normalize(); t.d = 0; t.len = len; t.life = 1;
    t.m.visible = true; t.m.scale.z = Math.min(6, len);
    t.m.position.copy(from); t.m.lookAt(to);
  }
  fireAt(x, y, z, life = 25) {
    this.burning.push({ x, y, z, life });
    if (this.burning.length > 40) this.burning.shift();
  }
  update(dt) {
    for (const t of this.tracers) {
      if (!t.life) continue;
      t.d += 650 * dt;
      if (t.d >= t.len) { t.life = 0; t.m.visible = false; continue; }
      t.m.position.copy(t.from).addScaledVector(t.dir, t.d);
    }
    for (const f of this.burning) {
      f.life -= dt;
      if (Math.random() < dt * 7) this.fire.emit({ x: f.x + rand(-1, 1), y: f.y, z: f.z + rand(-1, 1), vy: rand(1, 3), r: 1, g: rand(0.3, 0.6), b: 0.05, s: rand(1, 2.2), life: rand(0.3, 0.8) });
      if (Math.random() < dt * 3) this.smoke.emit({ x: f.x, y: f.y + 2, z: f.z, vx: rand(0, 2), vy: rand(2, 4), vz: rand(-1, 1), r: 0.12, g: 0.12, b: 0.12, a: 0.55, s: 2, grow: 1.6, drag: 0.2, life: rand(4, 7) });
    }
    this.burning = this.burning.filter(f => f.life > 0);
    this.flash.intensity *= Math.exp(-12 * dt);
    this.smoke.update(dt); this.fire.update(dt); this.debris.update(dt); this.rubble.update(dt);
  }
}
