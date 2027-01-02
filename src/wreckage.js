// Parts that break off vehicles and tumble as separate objects.
import * as THREE from '../vendor/three.module.min.js';
import { rand } from './util.js';
import { crumple } from './damage.js';

const V = THREE.Vector3, box = new THREE.Box3(), size = new V();

export class Wreckage {
  constructor(scene, fx) { this.scene = scene; this.fx = fx; this.pieces = []; }
  detach(obj, vx, vy, vz) {
    if (!obj.parent) return;
    obj.parent.updateWorldMatrix(true, true);
    this.scene.attach(obj);
    box.setFromObject(obj); box.getSize(size);
    const centre = box.getCenter(new V());
    this.pieces.push({ obj, v: new V(vx, vy, vz), spin: new V(rand(-5, 5), rand(-4, 4), rand(-5, 5)),
      offset: centre.sub(obj.position).length(), r: Math.max(0.08, Math.min(size.x, size.y, size.z) / 2), life: 60, rest: false });
    if (this.pieces.length > 160) this.scene.remove(this.pieces.shift().obj);
  }
  // Knock off up to n of a model's remaining parts of the given kinds
  shed(model, kinds, n, force = 6) {
    for (; n > 0; n--) {
      const options = model.parts.filter(p => !p.gone && kinds.includes(p.kind));
      if (!options.length) return;
      const p = options[(Math.random() * options.length) | 0];
      p.gone = true;
      const at = p.obj.getWorldPosition(new V()), centre = model.group.position;
      const out = at.clone().sub(centre); out.y = 0; out.normalize();
      this.detach(p.obj, out.x * rand(2, force) + rand(-2, 2), rand(2, force + 2), out.z * rand(2, force) + rand(-2, 2));
    }
  }
  // Catastrophic kill: burn the paint and throw pieces
  destroy(model) {
    const burnt = new Map();
    model.group.traverse(o => {
      if (!o.material) return;
      if (!burnt.has(o.material)) {
        const m = o.material.clone(); m.color.multiplyScalar(0.14); m.roughness = 1; m.metalness = 0.1;
        burnt.set(o.material, m);
      }
      o.material = burnt.get(o.material);
    });
    const kind = model.spec?.kind;
    // the blast folds the shell in from one side and above (tanks barely bend)
    const centre = model.group.getWorldPosition(new V()); centre.y += kind === 'heli' ? 0 : 1.6;
    const give = kind === 'tank' ? 0.25 : 1, side = new V(rand(-1, 1), 0, rand(-1, 1)).normalize();
    crumple(model.group, centre.clone().addScaledVector(side, -(model.hw || 1.5)), side, 2.6, 0.7 * give);
    crumple(model.group, centre.clone().setY(centre.y + 1.4), new V(0, -1, 0), 2.2, 0.45 * give);
    if (kind === 'heli') {
      this.shed(model, ['blade'], 4, 16); this.shed(model, ['tailblade'], 2, 10);
      if (Math.random() < 0.7) this.shed(model, ['tail'], 1, 5);
      this.shed(model, ['pod', 'missiles', 'sensor'], 3, 8);
    } else {
      this.shed(model, ['wheel'], 2 + (Math.random() * 2 | 0), 9);
      this.shed(model, ['hatch', 'panel', 'door', 'mirror', 'antenna', 'stowage', 'sight', 'launcher', 'lightbar'], 7, 9);
      // ammunition cooking off can blow the turret clean off a tank
      if (kind === 'tank' && Math.random() < 0.65 && model.turretPart?.parent) this.detach(model.turretPart, rand(-4, 4), rand(9, 15), rand(-4, 4));
      else if (model.turretPart) { model.turretPart.rotation.y += rand(-0.6, 0.6); model.turretPart.rotation.z = rand(-0.12, 0.12); }
    }
  }
  clear() { for (const p of this.pieces) this.scene.remove(p.obj); this.pieces = []; }
  update(dt) {
    for (const p of this.pieces) {
      p.life -= dt;
      if (p.rest) continue;
      const o = p.obj;
      p.v.y -= 16 * dt; o.position.addScaledVector(p.v, dt);
      o.rotation.x += p.spin.x * dt; o.rotation.y += p.spin.y * dt; o.rotation.z += p.spin.z * dt;
      if (Math.random() < dt * 2 && p.v.lengthSq() > 40) this.fx.sparks(o.position.x, o.position.y, o.position.z, 2);
      box.setFromObject(o);
      if (box.min.y < 0.03) {
        o.position.y += 0.03 - box.min.y;
        if (p.v.y < -4) { p.v.y *= -0.3; this.fx.dust(o.position.x, 0.4, o.position.z, 1.2, 1); } else p.v.y = 0;
        const grip = Math.exp(-5 * dt); p.v.x *= grip; p.v.z *= grip; p.spin.multiplyScalar(Math.exp(-6 * dt));
        if (p.v.lengthSq() < 0.15 && p.spin.lengthSq() < 0.3) p.rest = true;
      }
    }
    this.pieces = this.pieces.filter(p => { if (p.life > 0) return true; this.scene.remove(p.obj); return false; });
  }
}
