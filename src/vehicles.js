import * as THREE from '../vendor/three.module.min.js';
import { RoundedBoxGeometry } from '../vendor/addons/geometries/RoundedBoxGeometry.js';
import { PHOTO } from './graphics.js';

// reload in seconds, spread in radians, blast radius. pen and dmg act on the
// materials in materials.js; power is used against response vehicle armour.
export const WEAPONS = {
  cannon120: { name: '120 mm main gun', reload: 3.2, shell: 320, radius: 8, pen: 5, dmg: 80, power: 12, flash: 5, sound: 'cannon', recoil: 1 },
  autocannon25: { name: '25 mm autocannon', reload: 0.3, shell: 420, radius: 2.6, pen: 3, dmg: 8, power: 2, flash: 2.2, sound: 'auto', recoil: 0.25 },
  chain30: { name: '30 mm chain gun', reload: 0.11, shell: 380, radius: 2.6, pen: 3, dmg: 8, power: 2, flash: 1.6, sound: 'auto', spread: 0.01 },
  grenade40: { name: '40 mm grenade launcher', reload: 0.35, shell: 110, drop: 9, radius: 3.5, pen: 2, dmg: 10, power: 2, flash: 1, sound: 'thump', spread: 0.012 },
  hmg: { name: '.50 cal M2 heavy MG', reload: 0.12, radius: 0.9, pen: 2, dmg: 2.5, power: 1, car: 9, flash: 1.3, sound: 'hmg', spread: 0.006 },
  mg: { name: '7.62 mm machine gun', reload: 0.075, radius: 0.6, pen: 1, dmg: 1, power: 1, car: 4, flash: 0.9, sound: 'mg', spread: 0.009 },
  coax: { name: '7.62 mm coaxial MG', reload: 0.075, radius: 0.6, pen: 1, dmg: 1, power: 1, car: 4, flash: 0.9, sound: 'mg', spread: 0.004 },
  minigun: { name: '7.62 mm M134 minigun', reload: 0.025, radius: 0.8, pen: 1, dmg: 1, power: 1, car: 3, flash: 1, sound: 'mini', spread: 0.015 },
  rockets: { name: '70 mm Hydra rockets', reload: 0.16, ammo: 14, refill: 5, shell: 190, radius: 6, pen: 4, dmg: 30, power: 8, flash: 1.5, sound: 'rocket', spread: 0.015, trail: true },
  missile: { name: 'Hellfire missile', reload: 2.5, shell: 160, radius: 11, pen: 5, dmg: 110, power: 20, flash: 2, sound: 'rocket', trail: true, guided: true },
  tow: { name: 'TOW anti-tank missile', reload: 4, shell: 150, radius: 9, pen: 5, dmg: 90, power: 14, flash: 2, sound: 'rocket', trail: true, guided: true },
};

// guns are [left mouse, right mouse, F]
export const VEHICLES = [
  { id: 'leopard', hp: 1400, resist: 0.05, name: 'Leopard 2A6M', nation: 'Canadian Army', type: 'Main battle tank', kind: 'tank', speed: 16, accel: 7, turn: 1.1, mass: 62, guns: ['cannon120', 'coax', 'hmg'], color: 0x4d5538, barrel: 6.4 },
  { id: 'abrams', hp: 1500, resist: 0.05, name: 'M1A2 Abrams', nation: 'US Army', type: 'Main battle tank', kind: 'tank', speed: 18, accel: 8, turn: 1.15, mass: 66, guns: ['cannon120', 'coax', 'hmg'], color: 0xa89467, barrel: 5.4 },
  { id: 'lav6', hp: 800, resist: 0.3, name: 'LAV 6.0', nation: 'Canadian Army', type: '8×8 APC', kind: 'wheeled', axles: 4, speed: 26, accel: 11, turn: 1.25, mass: 28, guns: ['autocannon25', 'coax', 'tow'], color: 0x47503a, barrel: 3.6 },
  { id: 'stryker', hp: 700, resist: 0.35, name: 'M1126 Stryker', nation: 'US Army', type: '8×8 APC', kind: 'wheeled', axles: 4, speed: 27, accel: 12, turn: 1.3, mass: 19, guns: ['hmg', 'grenade40', 'tow'], color: 0x6b6a4a, barrel: 1.8, rws: true },
  { id: 'tapv', hp: 600, resist: 0.4, name: 'TAPV', nation: 'Canadian Army', type: 'Armoured patrol vehicle (MRAP)', kind: 'wheeled', axles: 2, speed: 29, accel: 13, turn: 1.4, mass: 18, guns: ['grenade40', 'mg', 'hmg'], color: 0x525a41, barrel: 1.4, rws: true },
  { id: 'matv', hp: 600, resist: 0.4, name: 'Oshkosh M-ATV', nation: 'US Army', type: 'MRAP', kind: 'wheeled', axles: 2, speed: 30, accel: 14, turn: 1.45, mass: 15, guns: ['hmg', 'mg', 'grenade40'], color: 0xb39f74, barrel: 1.6, rws: true },
  { id: 'jltv', hp: 450, resist: 0.55, name: 'JLTV', nation: 'US Marine Corps', type: 'Light tactical vehicle', kind: 'wheeled', axles: 2, small: true, speed: 35, accel: 17, turn: 1.6, mass: 10, guns: ['hmg', 'minigun', 'tow'], color: 0x8f8160, barrel: 1.6, rws: true },
  { id: 'apache', hp: 500, resist: 0.5, name: 'AH-64E Apache', nation: 'US Army', type: 'Attack helicopter', kind: 'heli', speed: 55, accel: 22, turn: 1.8, mass: 8, guns: ['chain30', 'rockets', 'missile'], color: 0x3f4535 },
  { id: 'littlebird', hp: 320, resist: 0.9, name: 'AH-6 Little Bird', nation: 'US Army special ops', type: 'Light attack helicopter', kind: 'heli', small: true, speed: 62, accel: 30, turn: 2.4, mass: 3, guns: ['minigun', 'rockets', 'missile'], color: 0x24262a },
  { id: 'griffon', hp: 420, resist: 0.75, name: 'CH-146 Griffon', nation: 'Royal Canadian Air Force', type: 'Utility helicopter', kind: 'heli', utility: true, speed: 48, accel: 18, turn: 1.6, mass: 5, guns: ['minigun', 'rockets', 'hmg'], color: 0x4a5240 },
];

export function buildModel(v) {
  const g = new THREE.Group();
  const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0.08 });
  const paint = mat(new THREE.Color(v.color).multiplyScalar(1.35)), dark = mat(new THREE.Color(v.color).multiplyScalar(0.85)), black = mat(0x16171a), glass = new THREE.MeshStandardMaterial({ color: 0x1c2b36, roughness: 0.15, metalness: 0.7 });
  const add = (parent, geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh;
  };
  // rounded edges catch highlights the way real armour plate does
  const box = (parent, w, h, d, m, x, y, z, rx, ry, rz) => add(parent, PHOTO ? new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.18) : new THREE.BoxGeometry(w, h, d), m, x, y, z, rx, ry, rz);
  const cyl = (parent, r, h, m, x, y, z, rx, ry, rz, r2 = r) => add(parent, new THREE.CylinderGeometry(r, r2, h, 14), m, x, y, z, rx, ry, rz);
  // Side profile [z, y] extruded across the width
  const hull = (parent, pts, width, m, y = 0) => {
    const s = new THREE.Shape(pts.map(([z, h]) => new THREE.Vector2(z, h)));
    const geo = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 1 });
    geo.translate(0, 0, -width / 2).rotateY(-Math.PI / 2);
    return add(parent, geo, m, 0, y, 0);
  };
  const turret = new THREE.Group(), gun = new THREE.Group();
  const model = { group: g, turret, gun, wheels: [], rotors: [], muzzles: [] };
  const muzzle = (parent, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return o; };
  const wheel = (x, y, z, r, w) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z); g.add(pivot);
    cyl(pivot, r, w, black, 0, 0, 0, 0, 0, Math.PI / 2); box(pivot, w + 0.06, r * 0.9, r * 0.18, dark, 0, 0, 0);
    model.wheels.push({ pivot, r });
  };

  if (v.kind === 'tank') {
    hull(g, [[-3.9, 0.8], [-3.9, 1.65], [2.6, 1.7], [4, 1.15], [3.4, 0.6], [-3.4, 0.6]], 2.5, paint);
    for (const s of [-1, 1]) {
      box(g, 0.75, 0.9, 7.4, black, s * 1.6, 0.6, 0);
      box(g, 0.12, 0.6, 7.8, paint, s * 2.02, 1.15, 0);
      box(g, 0.85, 0.12, 7.9, dark, s * 1.65, 1.5, 0);
      for (let i = 0; i < 7; i++) wheel(s * 1.75, 0.5, -3 + i, 0.45, 0.5);
    }
    turret.position.set(0, 1.75, -0.2);
    const leo = v.id === 'leopard';
    hull(turret, leo ? [[-2.9, 0], [-2.9, 0.95], [1, 0.95], [2.7, 0.4], [1.4, 0]] : [[-2.8, 0.1], [-2.8, 0.9], [0.4, 1], [2.3, 0.5], [2.1, 0]], 2.7, paint);
    box(turret, 2.4, 0.4, 0.8, dark, 0, 0.5, -3.1);
    cyl(turret, 0.4, 0.25, dark, -0.65, 1.1, -0.6); cyl(turret, 0.32, 0.25, dark, 0.65, 1.1, -0.5);
    box(turret, 0.12, 0.12, 1.2, black, -0.65, 1.45, -0.1); cyl(turret, 0.02, 1.8, black, 1.1, 1.9, -2.3);
    gun.position.set(0, 0.5, 1.6);
    box(gun, 0.8, 0.6, 0.9, paint, 0, 0, 0.2);
    cyl(gun, 0.14, v.barrel, paint, 0, 0, v.barrel / 2 + 0.4, Math.PI / 2);
    cyl(gun, 0.22, 0.9, dark, 0, 0, v.barrel * 0.62, Math.PI / 2);
    cyl(gun, 0.055, 1.5, black, 0.55, 0.05, 1.15, Math.PI / 2);
    model.muzzles = [muzzle(gun, 0, 0, v.barrel + 0.6), muzzle(gun, 0.55, 0.05, 1.95), muzzle(turret, -0.65, 1.45, 0.7)];
  } else if (v.kind === 'wheeled') {
    const lav = v.axles === 4, r = lav ? 0.62 : v.small ? 0.6 : 0.72;
    if (lav) {
      hull(g, [[-3.7, 0.9], [-3.7, 2.35], [1.4, 2.35], [3.8, 1.55], [3.2, 0.8], [-3.3, 0.7]], 2.5, paint);
      for (const s of [-1, 1]) { box(g, 0.14, 0.5, 5.4, dark, s * 1.38, 2, -0.9); for (let i = 0; i < 4; i++) wheel(s * 1.35, r, -2.7 + i * 1.75, r, 0.5); }
      turret.position.set(0, 2.38, -0.4);
    } else {
      const k = v.small ? 0.85 : 1;
      hull(g, [[-2.8, 1], [-2.8, 1.9], [-1.2, 1.9], [-1.1, 2.75], [0.9, 2.75], [1.4, 1.95], [2.9, 1.75], [2.9, 0.95], [2, 0.75], [-2, 0.75]].map(([z, y]) => [z * k, y * k]), 2.3 * k, paint);
      for (const s of [-1, 1]) {
        for (const z of [-1, 0]) box(g, 0.1, 0.55 * k, 0.8, glass, s * 1.24 * k, 2.3 * k, z * 0.9 * k + 0.2);
        for (const z of [-1.85, 1.95]) { wheel(s * 1.3 * k, r, z * k, r, 0.55); box(g, 0.6, 0.15, 1.6 * k, dark, s * 1.3 * k, r * 2 + 0.12, z * k); }
      }
      box(g, 1.9 * k, 0.6 * k, 0.1, glass, 0, 2.33 * k, 1.22 * k, -0.52);
      box(g, 2.2 * k, 0.35, 0.25, black, 0, 1, 2.95 * k);
      turret.position.set(0, 2.75 * k, -0.2);
    }
    if (v.rws) { // remote weapon station
      cyl(turret, 0.55, 0.2, dark, 0, 0.1, 0); box(turret, 0.3, 0.6, 0.4, dark, -0.35, 0.45, 0); box(turret, 0.35, 0.35, 0.4, black, 0.4, 0.65, 0.1); box(turret, 0.28, 0.2, 0.05, glass, 0.4, 0.68, 0.32);
      gun.position.set(0, 0.65, 0); box(gun, 0.3, 0.3, 0.9, black, 0, 0, 0); cyl(gun, 0.07, v.barrel, black, 0, 0, v.barrel / 2 + 0.4, Math.PI / 2); box(gun, 0.25, 0.35, 0.4, dark, 0.28, -0.05, -0.1);
    } else {
      hull(turret, [[-1.3, 0], [-1.3, 0.75], [0.6, 0.75], [1.3, 0.2], [1.1, 0]], 1.8, paint);
      for (const s of [-1, 1]) box(turret, 0.35, 0.4, 1.1, dark, s * 1.15, 0.45, -0.2);
      cyl(turret, 0.02, 1.6, black, -0.7, 1.5, -1.1);
      gun.position.set(0, 0.4, 1); cyl(gun, 0.09, v.barrel, black, 0, 0, v.barrel / 2, Math.PI / 2); box(gun, 0.4, 0.35, 0.6, dark, 0, 0, 0);
    }
    model.muzzles = [muzzle(gun, 0, 0, v.barrel + 0.4), muzzle(gun, 0.35, 0.05, 1), muzzle(turret, lav ? 1.15 : 0.55, 0.6, 0.6)];
  } else {
    const k = v.small ? 0.65 : 1;
    const body = new THREE.Group(); body.scale.setScalar(k); g.add(body);
    if (v.id === 'apache') {
      hull(body, [[-2.6, -0.6], [-2.6, 0.7], [0, 1], [1.6, 0.7], [4, 0], [4.1, -0.5], [2.5, -0.9]], 1.15, paint);
      for (const [z, y] of [[2, 0.85], [0.7, 1.2]]) box(body, 0.9, 0.6, 1.3, glass, 0, y, z, 0.18);
      for (const s of [-1, 1]) { box(body, 0.6, 0.6, 2.2, dark, s * 0.9, 0.6, -0.9); cyl(body, 0.06, 1.5, black, s * 0.9, -1.1, 0.5, 0.25, 0, -s * 0.35); }
    } else if (v.utility) {
      hull(body, [[-2.8, -0.9], [-3.2, 0.6], [-1.5, 1.5], [1.6, 1.4], [3.4, 0.2], [3.3, -0.7], [2, -1]], 2.4, paint);
      box(body, 2.2, 0.8, 0.1, glass, 0, 0.75, 2.55, -0.93);
      for (const s of [-1, 1]) { box(body, 0.06, 1.3, 1.8, black, s * 1.3, 0.1, -0.4); box(body, 0.06, 0.8, 0.9, glass, s * 1.3, 0.55, 1.3); }
    } else {
      add(body, new THREE.SphereGeometry(1.35, 18, 12).scale(0.9, 0.95, 1.4), paint, 0, 0.1, 0.4);
      add(body, new THREE.SphereGeometry(1.2, 18, 12).scale(0.85, 0.85, 1), glass, 0, 0.35, 1.25);
    }
    for (const s of [-1, 1]) { // skids, stub wings and weapon pods
      cyl(body, 0.07, 4.2, black, s * 1.15, -1.75, 0.3, Math.PI / 2);
      for (const z of [-0.8, 1.4]) cyl(body, 0.05, 1.1, black, s * 0.85, -1.3, z, 0, 0, s * 0.55);
      box(body, 1.5, 0.14, 0.8, paint, s * 1.7, -0.15, -0.2);
      cyl(body, 0.33, 1.5, dark, s * 2, -0.55, 0, Math.PI / 2); cyl(body, 0.27, 0.05, black, s * 2, -0.55, 0.78, Math.PI / 2);
    }
    cyl(body, 0.18, 5.5, paint, 0, 0.2, -5, Math.PI / 2, 0, 0, 0.4);
    box(body, 0.12, 1.8, 0.8, paint, 0, 1, -7.6, -0.3); box(body, 2.4, 0.1, 0.6, paint, 0, 0.3, -6.6);
    cyl(body, 0.16, 0.9, black, 0, 1.5, -0.4);
    const rotor = (x, y, z, len, blades, axis) => {
      const r = new THREE.Group(); r.position.set(x, y, z); body.add(r);
      for (let i = 0; i < blades; i++) {
        const b = new THREE.Group(); r.add(b);
        if (axis === 'y') { b.rotation.y = i * Math.PI * 2 / blades; box(b, len, 0.05, 0.32, black, len / 2, 0, 0); }
        else { b.rotation.x = i * Math.PI * 2 / blades; box(b, 0.05, len, 0.16, black, 0, len / 2, 0); }
      }
      model.rotors.push({ r, axis });
    };
    rotor(0, 2, -0.4, 6.8, 4, 'y'); rotor(0.22, 1, -7.7, 1.2, 4, 'x');
    turret.position.set(0, -0.95 * k, 2.4 * k); turret.scale.setScalar(k);
    cyl(turret, 0.25, 0.3, dark, 0, 0, 0);
    gun.position.set(0, -0.25, 0); cyl(gun, 0.09, 1.5, black, 0, 0, 0.75, Math.PI / 2); box(gun, 0.3, 0.3, 0.5, black, 0, 0, 0);
    model.muzzles = [muzzle(gun, 0, 0, 1.6), muzzle(body, 2, -0.55, 0.9), muzzle(body, -2, -0.55, 0.9)];
  }
  turret.add(gun); g.add(turret);
  return model;
}
