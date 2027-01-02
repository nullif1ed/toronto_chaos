// Procedural military and police vehicles. Local +z is forward, +x is the left side.
import * as THREE from '../vendor/three.module.min.js';
import { RoundedBoxGeometry } from '../vendor/addons/geometries/RoundedBoxGeometry.js';
import { loft, optimize } from './geom.js';
import { PHOTO } from './graphics.js';

const V = THREE.Vector3, HALF = Math.PI / 2;

let linkTexture;
function trackTexture() {
  if (!linkTexture) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#1c1c1d'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#4a4846'; g.fillRect(4, 0, 30, 64);
    g.fillStyle = '#2c2b2a'; g.fillRect(4, 28, 30, 8);
    g.fillStyle = '#6a655e'; g.fillRect(40, 10, 10, 44);
    linkTexture = new THREE.CanvasTexture(c);
    linkTexture.wrapS = linkTexture.wrapT = THREE.RepeatWrapping; linkTexture.colorSpace = THREE.SRGBColorSpace;
  }
  const t = linkTexture.clone(); t.needsUpdate = true;
  return t;
}
// A continuous track loop around the front and rear wheels
function trackLoop(z0, z1, y, r, width) {
  const path = [];
  for (let i = 0; i <= 12; i++) { const a = -HALF + i / 12 * Math.PI; path.push([z1 + Math.cos(a) * r, y + Math.sin(a) * r]); }
  for (let i = 0; i <= 12; i++) { const a = HALF + i / 12 * Math.PI; path.push([z0 + Math.cos(a) * r, y + Math.sin(a) * r]); }
  path.push(path[0]);
  const pos = [], uv = [], idx = [];
  let u = 0;
  path.forEach(([z, h], i) => {
    if (i) u += Math.hypot(z - path[i - 1][0], h - path[i - 1][1]);
    pos.push(-width / 2, h, z, width / 2, h, z); uv.push(u * 4.5, 0, u * 4.5, 1);
    if (i) { const n = i * 2; idx.push(n - 2, n - 1, n + 1, n - 2, n + 1, n); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function kit(color) {
  const std = (c, roughness = 0.82, metalness = 0.12) => new THREE.MeshStandardMaterial({ color: c, roughness, metalness });
  const base = new THREE.Color(color);
  const M = {
    paint: std(base.clone().multiplyScalar(1.3)), dark: std(base.clone().multiplyScalar(0.8)), light: std(base.clone().multiplyScalar(1.6)),
    black: std(0x17181a, 0.9), rubber: std(0x121213, 0.97, 0), steel: std(0x55585c, 0.45, 0.8), glass: std(0x1a2a36, 0.08, 0.85),
    lamp: std(0xdfe8ee, 0.2, 0.4), red: std(0x7a1410, 0.4, 0.2),
  };
  const add = (p, geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = mesh.receiveShadow = true; p.add(mesh); return mesh;
  };
  const box = (p, w, h, d, m, x, y, z, rx, ry, rz) => add(p, PHOTO && Math.min(w, h, d) > 0.09 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.14) : new THREE.BoxGeometry(w, h, d), m, x, y, z, rx, ry, rz);
  const cyl = (p, r, h, m, x, y, z, rx, ry, rz, r2 = r, seg = 16) => add(p, new THREE.CylinderGeometry(r, r2, h, seg), m, x, y, z, rx, ry, rz);
  // side profile [z, y] extruded across the width, optionally narrowing toward the top
  const hull = (p, pts, width, m, x = 0, y = 0, z = 0, taper = 0) => {
    const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
    const geo = new THREE.ExtrudeGeometry(s, { depth: width - 0.12, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2 });
    geo.translate(0, 0, -(width - 0.12) / 2).rotateY(-HALF);
    if (taper) {
      const ys = pts.map(q => q[1]), lo = Math.min(...ys), hi = Math.max(...ys), a = geo.attributes.position;
      for (let i = 0; i < a.count; i++) a.setX(i, a.getX(i) * (1 - taper * Math.max(0, (a.getY(i) - lo) / (hi - lo))));
      geo.computeVertexNormals();
    }
    return add(p, geo, m, x, y, z);
  };
  const group = (p, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };
  const marker = (p, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); p.add(o); return o; };
  return { M, add, box, cyl, hull, group, marker };
}

// Tyre with tread blocks, dished rim and wheel bolts. Returns steering pivot and spinner.
function wheel(K, model, parent, x, y, z, r, w, steer = 0) {
  const { M, add, box, cyl, group } = K;
  const pivot = group(parent, x, y, z), spin = group(pivot), side = Math.sign(x);
  const profile = [[r * 0.6, -w / 2], [r * 0.9, -w / 2], [r * 0.99, -w * 0.38], [r, 0], [r * 0.99, w * 0.38], [r * 0.9, w / 2], [r * 0.6, w / 2]].map(([a, b]) => new THREE.Vector2(a, b));
  add(spin, new THREE.LatheGeometry(profile, 24).rotateZ(HALF), M.rubber);
  for (let i = 0; i < 20; i++) {
    const a = i / 20 * Math.PI * 2;
    box(spin, w * 0.82, 0.07, r * 0.17, M.rubber, 0, Math.cos(a) * r, Math.sin(a) * r, a);
  }
  cyl(spin, r * 0.6, w * 0.5, M.dark, side * w * 0.1, 0, 0, 0, 0, HALF);
  cyl(spin, r * 0.24, w * 0.9, M.paint, side * w * 0.12, 0, 0, 0, 0, HALF);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; cyl(spin, r * 0.05, w * 0.72, M.steel, side * w * 0.12, Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42, 0, 0, HALF, r * 0.05, 8); }
  model.wheels.push({ pivot, spin, r, steer, side });
  model.parts.push({ obj: pivot, kind: 'wheel' });
}
const part = (K, model, parent, kind, build, x = 0, y = 0, z = 0) => {
  const g = K.group(parent, x, y, z); build(g); model.parts.push({ obj: g, kind }); return g;
};
const zone = (model, name, w, h, d, x, y, z) => model.boxes.push({ zone: name, box: new THREE.Box3(new V(x - w / 2, y - h / 2, z - d / 2), new V(x + w / 2, y + h / 2, z + d / 2)) });

function smokeLaunchers(K, p, x, y, z) {
  for (let i = 0; i < 4; i++) K.cyl(p, 0.07, 0.34, K.M.dark, x + Math.sign(x) * (i % 2) * 0.14, y + (i > 1 ? 0.14 : 0), z + (i % 2) * 0.1, 1.1, 0, -Math.sign(x) * 0.6);
}
function headlight(K, p, x, y, z) {
  K.box(p, 0.34, 0.26, 0.14, K.M.dark, x, y, z - 0.05);
  K.cyl(p, 0.09, 0.05, K.M.lamp, x, y, z + 0.04, HALF);
  for (const dy of [-0.12, 0.12]) K.box(p, 0.4, 0.025, 0.12, K.M.black, x, y + dy, z + 0.05);
}
const periscope = (K, p, x, y, z, ry = 0) => { K.box(p, 0.2, 0.12, 0.12, K.M.dark, x, y, z, 0, ry); K.box(p, 0.15, 0.06, 0.02, K.M.glass, x + Math.sin(ry) * 0.07, y + 0.01, z + Math.cos(ry) * 0.07, 0, ry); };

// Pintle-mounted gun that can swing to the aim point on its own
function pintle(K, parent, x, y, z) {
  const post = K.group(parent, x, y, z);
  K.cyl(post, 0.04, 0.4, K.M.black, 0, 0.2, 0);
  const mount = K.group(post, 0, 0.42, 0);
  K.box(mount, 0.14, 0.16, 0.6, K.M.black, 0, 0, 0.05);
  K.cyl(mount, 0.032, 0.9, K.M.black, 0, 0.02, 0.75, HALF);
  K.box(mount, 0.16, 0.2, 0.22, K.M.dark, 0.16, -0.02, 0);
  K.box(mount, 0.3, 0.3, 0.03, K.M.dark, 0, 0.06, 0.28);
  return { o: K.marker(mount, 0, 0.02, 1.22), mount };
}

function tank(K, model, spec) {
  const { M, box, cyl, hull, group, marker } = K, { body } = model, leo = spec.id === 'leopard';
  hull(body, [[-3.85, 0.95], [-3.9, 1.6], [-3.6, 1.72], [2.3, 1.75], [3.95, 1.28], [3.85, 1.05], [3.1, 0.55], [-3.3, 0.55]], 2.55, M.paint);
  hull(body, [[-3.8, 1.5], [-3.8, 1.72], [2.4, 1.74], [3.8, 1.34], [3.8, 1.3], [-3.6, 1.45]], 3.7, M.paint);
  for (const s of [-1, 1]) {
    const mat = new THREE.MeshStandardMaterial({ map: trackTexture(), roughness: 0.75, metalness: 0.45, side: THREE.DoubleSide });
    part(K, model, body, 'track', g => K.add(g, trackLoop(-3.25, 3.25, 0.62, 0.6, 0.62), mat, s * 1.62, 0, 0));
    model.tracks.push({ mat, side: s });
    for (let i = 0; i < 7; i++) {
      const spin = group(model.group, s * 1.62, 0.52, -2.75 + i * 0.92);
      cyl(spin, 0.46, 0.4, M.rubber, 0, 0, 0, 0, 0, HALF, 0.46, 20);
      cyl(spin, 0.34, 0.46, M.paint, 0, 0, 0, 0, 0, HALF);
      cyl(spin, 0.12, 0.56, M.dark, 0, 0, 0, 0, 0, HALF);
      for (let k = 0; k < 6; k++) cyl(spin, 0.025, 0.5, M.steel, 0, Math.cos(k * 1.05) * 0.22, Math.sin(k * 1.05) * 0.22, 0, 0, HALF, 0.025, 6);
      model.wheels.push({ pivot: spin, spin, r: 0.46, steer: 0, side: s });
      if (i % 2 === 0) model.parts.push({ obj: spin, kind: 'wheel' });
    }
    for (const z of [-3.25, 3.25]) {
      const spin = group(model.group, s * 1.62, 0.62, z);
      cyl(spin, 0.4, 0.3, M.dark, 0, 0, 0, 0, 0, HALF, 0.4, 14);
      for (let k = 0; k < 12; k++) box(spin, 0.32, 0.16, 0.08, M.steel, 0, Math.cos(k * 0.524) * 0.46, Math.sin(k * 0.524) * 0.46, k * 0.524);
      model.wheels.push({ pivot: spin, spin, r: 0.5, steer: 0, side: s });
    }
    // bolted side skirts that can be shot off
    for (let i = 0; i < 6; i++) part(K, model, body, 'panel', g => {
      box(g, 0.09, leo && i > 3 ? 0.72 : 0.6, 1.24, M.paint, 0, 0, 0);
      for (const dz of [-0.45, 0.45]) cyl(g, 0.035, 0.12, M.dark, s * 0.02, 0.2, dz, 0, 0, HALF, 0.035, 8);
    }, s * 2.0, 1.22, -3.15 + i * 1.28);
    headlight(K, body, s * 1.35, 1.55, 3.55);
    cyl(body, 0.05, 2.6, M.steel, s * 1.2, 1.82, -1.6, HALF); // tow cable
    box(body, 0.6, 0.2, 1.1, M.dark, s * 1.5, 1.85, -2.7);
    box(body, 0.16, 0.24, 0.2, M.steel, s * 0.9, 1.2, 3.9);
  }
  // engine deck louvres, exhaust grilles and driver's station
  for (let i = 0; i < 11; i++) box(body, 2.1, 0.06, 0.1, M.black, 0, 1.77, -3.55 + i * 0.17);
  for (const x of [-0.75, 0.75]) { box(body, 0.9, 0.35, 0.08, M.black, x, 1.35, -3.9); for (let i = 0; i < 4; i++) box(body, 0.86, 0.03, 0.06, M.steel, x, 1.24 + i * 0.08, -3.93); }
  part(K, model, body, 'hatch', g => { cyl(g, 0.34, 0.1, M.dark, 0, 0, 0); box(g, 0.3, 0.06, 0.08, M.steel, 0, 0.08, -0.15); }, leo ? 0.55 : 0, 1.8, 1.9);
  for (const a of [-0.6, 0, 0.6]) periscope(K, body, (leo ? 0.55 : 0) + Math.sin(a) * 0.45, 1.84, 1.9 + Math.cos(a) * 0.45, a);

  const turret = group(body, 0, 1.76, -0.25);
  model.turret = turret; model.turretPart = turret;
  cyl(turret, 1.3, 0.16, M.dark, 0, 0.06, 0, 0, 0, 0, 1.3, 28);
  if (leo) {
    hull(turret, [[-2.9, 0.18], [-2.9, 0.95], [0.7, 0.98], [1.35, 0.8], [1.35, 0.12]], 2.7, M.paint, 0, 0, 0, 0.1);
    for (const s of [-1, 1]) { // arrowhead add-on armour
      const w = group(turret, s * 0.88, 0.14, 1.35); w.rotation.y = s * 0.5;
      hull(w, [[-0.2, 0], [1.25, 0.28], [0.25, 0.8], [-0.35, 0.78]], 1.05, M.paint);
    }
  } else {
    hull(turret, [[-2.85, 0.2], [-2.85, 0.92], [0.5, 1.0], [2.15, 0.62], [2.3, 0.3], [1.7, 0.08]], 2.85, M.paint, 0, 0, 0, 0.14);
    for (const s of [-1, 1]) box(turret, 0.28, 0.6, 2.4, M.paint, s * 1.38, 0.5, -0.5, 0, s * -0.06);
  }
  // bustle rack with stowage
  for (const y of [0.35, 0.75]) box(turret, 2.7, 0.05, 0.05, M.steel, 0, y, -3.45);
  for (let i = 0; i < 9; i++) box(turret, 0.04, 0.45, 0.04, M.steel, -1.32 + i * 0.33, 0.55, -3.45);
  for (const [x, w, m] of [[-0.75, 0.8, M.dark], [0.2, 0.7, M.light], [0.95, 0.55, M.dark]]) part(K, model, turret, 'stowage', g => box(g, w, 0.4, 0.42, m, 0, 0, 0), x, 0.55, -3.15);
  // commander's cupola, loader's hatch, sights
  cyl(turret, 0.46, 0.18, M.paint, -0.62, 1.05, -0.65);
  for (let i = 0; i < 7; i++) periscope(K, turret, -0.62 + Math.sin(i * 0.9) * 0.42, 1.18, -0.65 + Math.cos(i * 0.9) * 0.42, i * 0.9);
  part(K, model, turret, 'hatch', g => { cyl(g, 0.3, 0.09, M.dark, 0, 0, 0); box(g, 0.25, 0.06, 0.07, M.steel, 0, 0.08, 0); }, -0.62, 1.2, -0.65);
  part(K, model, turret, 'hatch', g => cyl(g, 0.36, 0.09, M.dark, 0, 0, 0), 0.65, 1.04, -0.6);
  part(K, model, turret, 'sight', g => { box(g, 0.46, 0.34, 0.5, M.paint, 0, 0, 0); box(g, 0.3, 0.2, 0.03, M.glass, 0, 0, 0.27); }, -0.75, 1.15, 0.35);
  for (const s of [-1, 1]) {
    smokeLaunchers(K, turret, s * 1.42, 0.55, 0.35);
    part(K, model, turret, 'antenna', g => { cyl(g, 0.05, 0.2, M.black, 0, 0.1, 0); cyl(g, 0.012, 1.9, M.black, 0, 1.1, 0, 0, 0, 0, 0.018, 6); }, s * 1.05, 0.95, -2.5);
  }
  const gun = group(turret, 0, 0.52, leo ? 1.45 : 1.75), len = spec.barrel;
  model.gun = gun;
  box(gun, 0.95, 0.62, 0.7, M.paint, 0, 0, 0);
  cyl(gun, 0.2, 1.1, M.dark, 0, 0, 0.85, HALF);
  cyl(gun, 0.115, len, M.paint, 0, 0, len / 2 + 0.4, HALF, 0, 0, 0.135);
  cyl(gun, 0.2, 0.85, M.paint, 0, 0, len * 0.6, HALF);
  cyl(gun, 0.14, 0.22, M.dark, 0, 0, len + 0.35, HALF);
  cyl(gun, 0.085, 0.04, M.black, 0, 0, len + 0.48, HALF);
  cyl(gun, 0.045, 1.1, M.black, 0.55, 0.05, 0.75, HALF);
  model.muzzles = [{ o: marker(gun, 0, 0, len + 0.55), kind: 'main' }, { o: marker(gun, 0.55, 0.05, 1.35), kind: 'main' }, { ...pintle(K, turret, -0.62, 1.15, -0.1), kind: 'pintle' }];
  zone(model, 'hull', 3.2, 1.25, 7.8, 0, 1.15, 0); zone(model, 'turret', 3, 1.15, 4.6, 0, 2.35, -0.7);
  for (const s of [-1, 1]) zone(model, 'track', 0.75, 1.3, 7.8, s * 1.75, 0.65, 0);
  Object.assign(model, { hl: 3.9, hw: 2.05, wheelbase: 5.5 });
}

function wheeled(K, model, spec) {
  const { M, box, cyl, hull, group, marker } = K, { body } = model, lav = spec.axles === 4, k = spec.small ? 0.86 : 1;
  const r = lav ? 0.64 : spec.small ? 0.62 : 0.74;
  let turretPos;
  if (lav) {
    hull(body, [[-3.7, 1.0], [-3.75, 2.3], [-3.4, 2.42], [1.2, 2.42], [2.1, 2.22], [3.85, 1.65], [3.8, 1.3], [3.1, 0.8], [-3.35, 0.78]], 2.55, M.paint, 0, 0, 0, 0.13);
    hull(body, [[-3.7, 1.45], [-3.7, 1.75], [3.2, 1.75], [3.75, 1.5], [3.5, 1.35]], 2.9, M.paint);
    [2.55, 0.95, -0.9, -2.45].forEach((z, i) => {
      for (const s of [-1, 1]) {
        wheel(K, model, model.group, s * 1.38, r, z, r, 0.5, i === 0 ? 1 : i === 1 ? 0.55 : 0);
        box(body, 0.6, 0.08, 1.45, M.dark, s * 1.43, r * 2 + 0.13, z);
        box(body, 0.56, 0.28, 0.05, M.rubber, s * 1.43, r * 2 - 0.1, z - 0.76);
      }
    });
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) part(K, model, body, 'panel', g => { box(g, 0.16, 0.42, 1.15, M.dark, 0, 0, 0); box(g, 0.02, 0.05, 0.9, M.steel, s * 0.09, 0.12, 0); }, s * 1.3, 2.05, -2.9 + i * 1.22);
      headlight(K, body, s * 0.95, 1.72, 3.5);
      part(K, model, body, 'mirror', g => { cyl(g, 0.02, 0.5, M.black, 0, 0.2, 0, 0, 0, -s * 0.4); box(g, 0.09, 0.3, 0.18, M.black, s * 0.15, 0.45, 0); }, s * 1.25, 2.1, 2.5);
    }
    // rear ramp, exhaust and driver's hatch
    box(body, 1.5, 1.2, 0.08, M.dark, 0, 1.6, -3.78); box(body, 0.5, 0.06, 0.08, M.steel, 0, 1.9, -3.84);
    cyl(body, 0.16, 1.4, M.black, -1.28, 2.05, 0.2, HALF);
    part(K, model, body, 'hatch', g => cyl(g, 0.34, 0.1, M.dark, 0, 0, 0), 0.6, 2.4, 1.15);
    for (const a of [-0.7, 0, 0.7]) periscope(K, body, 0.6 + Math.sin(a) * 0.44, 2.46, 1.15 + Math.cos(a) * 0.44, a);
    turretPos = [0, 2.44, -0.6];
  } else {
    const sc = pts => pts.map(([z, y]) => [z * k, y * k]);
    hull(body, sc([[-2.85, 1.05], [-2.85, 1.95], [2.9, 1.8], [2.95, 1.1], [2.1, 0.8], [-2.2, 0.8]]), 2.35 * k, M.paint);
    hull(body, sc([[-2.8, 1.9], [-2.6, 2.75], [0.65, 2.8], [1.35, 1.92]]), 2.25 * k, M.paint, 0, 0, 0, 0.14);
    for (const s of [-1, 1]) {
      for (const z of [-1.4, -0.2]) part(K, model, body, 'door', g => {
        box(g, 0.07, 1.25 * k, 1.05 * k, M.paint, 0, 0, 0); box(g, 0.03, 0.42 * k, 0.7 * k, M.glass, s * 0.045, 0.3 * k, 0);
        box(g, 0.05, 0.06, 0.18, M.black, s * 0.05, -0.1, -0.32);
      }, s * 1.12 * k, 2.0 * k, (z + 0.2) * k);
      for (const [z, steer] of [[1.95, 1], [-1.9, 0]]) {
        wheel(K, model, model.group, s * 1.33 * k, r, z * k, r, 0.56, steer);
        hull(body, [[-0.95, 0], [-0.6, 0.3], [0.6, 0.3], [0.95, 0], [0.75, 0], [0.5, 0.18], [-0.5, 0.18], [-0.75, 0]], 0.65, M.dark, s * 1.3 * k, r * 1.75, z * k);
      }
      headlight(K, body, s * 0.85 * k, 1.5 * k, 2.98 * k);
      box(body, 0.08, 0.3, 0.2, M.red, s * 1.05 * k, 1.6 * k, -2.88 * k);
      part(K, model, body, 'mirror', g => { cyl(g, 0.02, 0.45, M.black, s * 0.15, 0, 0, 0, 0, HALF); box(g, 0.1, 0.42, 0.22, M.black, s * 0.4, 0, 0); }, s * 1.15 * k, 2.25 * k, 1.25 * k);
      box(body, 0.3, 0.1, 2.0 * k, M.dark, s * 1.28 * k, 0.75, 0.05);
    }
    for (const s of [-1, 1]) { // split armoured windscreen on the sloped face
      const w = group(body, s * 0.48 * k, 2.38 * k, 1.01 * k); w.rotation.x = -0.67;
      box(w, 0.86 * k, 0.5 * k, 0.05, M.black, 0, 0, 0.02); box(w, 0.76 * k, 0.4 * k, 0.02, M.glass, 0, 0, 0.05);
    }
    for (let i = 0; i < 6; i++) box(body, 1.2 * k, 0.05, 0.05, M.black, 0, (1.2 + i * 0.09) * k, 2.98 * k);
    part(K, model, body, 'panel', g => { box(g, 2.3 * k, 0.28, 0.25, M.black, 0, 0, 0); for (const x of [-0.8, 0.8]) box(g, 0.12, 0.18, 0.2, M.steel, x * k, 0, 0.18); }, 0, 1.0 * k, 3.02 * k);
    part(K, model, body, 'panel', g => { cyl(g, r * 0.85, 0.42, M.rubber, 0, 0, 0, HALF, 0, 0, r * 0.85, 20); cyl(g, r * 0.4, 0.46, M.dark, 0, 0, 0, HALF); }, 0, 1.9 * k, -3.05 * k);
    cyl(body, 0.1, 1.5, M.black, -1.22 * k, 1.95 * k, 2.0 * k, HALF);
    turretPos = [0, 2.82 * k, -0.45];
  }
  const turret = group(body, ...turretPos); model.turret = turret; model.turretPart = turret;
  const gun = group(turret, 0, 0, 0); model.gun = gun;
  const len = spec.barrel;
  if (spec.rws) { // remote weapon station
    cyl(turret, 0.6, 0.18, M.dark, 0, 0.08, 0);
    for (const s of [-1, 1]) box(turret, 0.12, 0.62, 0.4, M.dark, s * 0.28, 0.45, 0);
    gun.position.set(0, 0.68, 0);
    box(gun, 0.26, 0.28, 0.85, M.black, 0, 0, 0.05); cyl(gun, 0.05, len, M.black, 0, 0, len / 2 + 0.45, HALF); cyl(gun, 0.07, 0.2, M.steel, 0, 0, len + 0.4, HALF);
    box(gun, 0.24, 0.34, 0.4, M.paint, -0.28, -0.04, -0.05);
    part(K, model, gun, 'sight', g => { box(g, 0.3, 0.3, 0.34, M.dark, 0, 0, 0); box(g, 0.2, 0.14, 0.02, M.glass, 0, 0.03, 0.18); }, 0.5, 0.08, 0.05);
    for (const s of [-1, 1]) smokeLaunchers(K, turret, s * 0.75, 0.2, -0.1);
  } else {
    hull(turret, [[-1.35, 0], [-1.45, 0.7], [0.5, 0.8], [1.25, 0.45], [1.15, 0]], 1.75, M.paint, 0, 0, 0, 0.2);
    for (const s of [-1, 1]) {
      part(K, model, turret, 'launcher', g => { box(g, 0.34, 0.4, 1.15, M.dark, 0, 0, 0); for (const y of [-0.09, 0.09]) cyl(g, 0.08, 0.04, M.black, 0, y, 0.59, HALF); }, s * 1.12, 0.45, -0.25);
      smokeLaunchers(K, turret, s * 0.86, 0.35, 0.6);
    }
    cyl(turret, 0.34, 0.12, M.dark, -0.42, 0.82, -0.5);
    part(K, model, turret, 'sight', g => { box(g, 0.36, 0.34, 0.36, M.paint, 0, 0, 0); box(g, 0.24, 0.18, 0.02, M.glass, 0, 0, 0.19); }, 0.5, 0.95, 0.1);
    gun.position.set(0, 0.38, 1.05);
    box(gun, 0.42, 0.34, 0.6, M.dark, 0, 0, 0);
    cyl(gun, 0.06, len, M.black, 0, 0, len / 2 + 0.2, HALF, 0, 0, 0.085); cyl(gun, 0.085, 0.22, M.black, 0, 0, len + 0.25, HALF);
    cyl(gun, 0.03, 0.6, M.black, 0.3, 0.02, 0.55, HALF);
  }
  for (const s of [-1, 1]) part(K, model, body, 'antenna', g => { cyl(g, 0.05, 0.2, M.black, 0, 0.1, 0); cyl(g, 0.012, 1.7, M.black, 0, 1, 0, 0, 0, 0, 0.018, 6); }, s * 0.9 * k, lav ? 2.4 : 2.75 * k, lav ? -3.3 : -2.3 * k);
  const tipZ = spec.rws ? len + 0.55 : len + 0.4;
  let missile;
  if (spec.rws && spec.guns.includes('tow')) { // missile tube beside the weapon station
    cyl(gun, 0.13, 1.2, M.paint, 0.62, -0.05, 0.1, HALF); cyl(gun, 0.14, 0.08, M.black, 0.62, -0.05, 0.72, HALF);
    missile = { o: marker(gun, 0.62, -0.05, 0.8), kind: 'main' };
  } else if (!spec.rws) missile = { o: marker(turret, 1.12, 0.45, 0.4), kind: 'launcher' };
  model.muzzles = [{ o: marker(gun, 0, 0, tipZ), kind: 'main' }, { o: marker(gun, spec.rws ? -0.28 : 0.3, 0.02, spec.rws ? 0.35 : 0.95), kind: 'main' }, { ...pintle(K, turret, lav ? -0.42 : 0.52, lav ? 0.86 : 0.05, lav ? -0.5 : -0.35), kind: 'pintle' }];
  if (spec.guns[2] === 'tow') model.muzzles[2] = missile;
  const top = lav ? 2.4 : 2.8 * k, hl = lav ? 3.8 : 3.05 * k, hw = lav ? 1.65 : 1.65 * k;
  zone(model, 'hull', 2.6, top - 0.8, hl * 2, 0, (top + 0.8) / 2, 0); zone(model, 'turret', 2.2, 1.1, 2.4, 0, top + 0.55, -0.4);
  for (const s of [-1, 1]) zone(model, 'track', 0.6, r * 2, hl * 2 - 0.4, s * (hw - 0.28), r, 0);
  Object.assign(model, { hl, hw, wheelbase: lav ? 4.6 : 3.85 * k });
}

function helicopter(K, model, spec) {
  const { M, add, box, cyl, group, marker } = K, { body } = model;
  const k = spec.small ? 0.68 : 1, frame = group(body); frame.scale.setScalar(k);
  const rotor = (parent, x, y, z, len, blades, axis, chord) => {
    const r = group(parent, x, y, z);
    for (let i = 0; i < blades; i++) {
      const arm = group(r);
      if (axis === 'y') arm.rotation.y = i * Math.PI * 2 / blades; else arm.rotation.x = i * Math.PI * 2 / blades;
      const blade = group(arm);
      if (axis === 'y') { box(blade, len, 0.035, chord, M.black, len / 2 + 0.35, 0, 0); box(blade, 0.4, 0.04, chord, M.light, len + 0.2, 0, 0); box(arm, 0.5, 0.08, 0.12, M.steel, 0.3, 0, 0); }
      else box(blade, 0.04, len, chord, M.black, 0, len / 2, 0);
      model.parts.push({ obj: blade, kind: axis === 'y' ? 'blade' : 'tailblade' });
    }
    cyl(r, 0.24, 0.16, M.steel, 0, 0, 0, axis === 'x' ? 0 : 0, 0, axis === 'x' ? HALF : 0);
    model.rotors.push({ r, axis });
  };
  if (spec.id === 'apache') {
    add(frame, loft([[-2.7, 0.55, -0.55, 0.7], [-1.2, 0.75, -0.8, 0.85], [0.8, 0.72, -0.85, 0.75], [2.4, 0.58, -0.8, 0.35], [3.6, 0.42, -0.65, 0.05], [4.25, 0.16, -0.45, -0.12]]), M.paint);
    add(frame, loft([[0.1, 0.4, 0.55, 1.15, 2.5], [0.8, 0.46, 0.55, 1.5, 2.5], [1.6, 0.44, 0.45, 1.18, 2.5], [2.5, 0.4, 0.2, 0.98, 2.5], [3.2, 0.28, 0.0, 0.4, 2.5]]), M.glass);
    for (const z of [0.75, 1.65, 2.55]) box(frame, 0.92 - (z - 0.75) * 0.08, 0.05, 0.06, M.dark, 0, z === 0.75 ? 1.5 : z === 1.65 ? 1.18 : 0.96, z);
    for (const s of [-1, 1]) {
      add(frame, loft([[-2.2, 0.22, 0.2, 0.75, 2.5], [-1.4, 0.36, 0.1, 0.98, 2.8], [0.2, 0.34, 0.12, 0.92, 2.8], [0.55, 0.2, 0.22, 0.8, 2.5]]), M.paint, s * 0.88, 0, -0.35);
      cyl(frame, 0.24, 0.12, M.black, s * 0.88, 0.52, 0.22, HALF); cyl(frame, 0.22, 0.4, M.black, s * 0.92, 0.6, -2.7, 1.2, 0, s * -0.3);
      box(frame, 0.22, 0.5, 2.6, M.paint, s * 0.78, -0.25, 0.9);
      cyl(frame, 0.07, 1.1, M.dark, s * 1.05, -1.15, 1.25, 0.15, 0, -s * 0.5);
      cyl(frame, 0.33, 0.2, M.rubber, s * 1.35, -1.6, 1.35, 0, 0, HALF);
    }
    cyl(frame, 0.05, 0.9, M.dark, 0, -0.7, -6.2, 0.4); cyl(frame, 0.18, 0.12, M.rubber, 0, -1.1, -6.4, 0, 0, HALF);
    part(K, model, frame, 'sensor', g => { cyl(g, 0.3, 0.42, M.dark, 0, 0, 0, 0, 0, HALF); box(g, 0.28, 0.28, 0.3, M.black, 0, 0, 0.18); box(g, 0.16, 0.14, 0.02, M.glass, 0, 0.02, 0.34); }, 0, -0.25, 4.35);
    part(K, model, frame, 'sensor', g => { cyl(g, 0.16, 0.3, M.dark, 0, 0, 0); box(g, 0.16, 0.1, 0.02, M.glass, 0, 0, 0.16); }, 0, 0.55, 3.35);
  } else if (spec.utility) {
    add(frame, loft([[-3.0, 0.7, -0.55, 0.75], [-2.2, 1.18, -0.95, 1.35, 4], [1.5, 1.22, -1.0, 1.35, 4], [2.6, 1.05, -0.95, 0.75, 3], [3.35, 0.7, -0.8, 0.15], [3.7, 0.2, -0.55, -0.25]]), M.paint);
    add(frame, loft([[1.9, 1.06, 0.15, 1.2, 3.5], [2.6, 0.98, 0.0, 0.84, 3], [3.35, 0.62, -0.1, 0.22]]), M.glass);
    box(frame, 0.08, 0.9, 0.1, M.paint, 0, 0.65, 2.75, -0.9);
    add(frame, loft([[-2.1, 0.5, 1.2, 1.6, 2.5], [-1.2, 0.8, 1.25, 2.0, 3], [1.0, 0.75, 1.25, 1.95, 3], [1.5, 0.4, 1.25, 1.6, 2.5]]), M.paint);
    for (const s of [-1, 1]) {
      for (const z of [-1.2, 0.05]) { box(frame, 0.04, 1.35, 1.0, M.black, s * 1.22, 0.1, z); box(frame, 0.05, 0.6, 0.75, M.glass, s * 1.235, 0.4, z); }
      box(frame, 0.05, 0.7, 0.7, M.glass, s * 1.18, 0.4, 1.35);
      cyl(frame, 0.22, 0.5, M.black, s * 0.4, 1.65, -2.2, HALF);
    }
  } else { // egg-shaped light scout
    add(frame, loft([[-1.6, 0.35, -0.3, 0.7, 2], [-0.8, 0.95, -0.9, 1.15, 2.3], [0.6, 1.12, -1.0, 1.2, 2.3], [1.6, 0.95, -0.9, 0.85, 2.2], [2.25, 0.55, -0.65, 0.35, 2], [2.5, 0.12, -0.35, 0, 2]]), M.paint);
    add(frame, loft([[0.55, 1.14, -0.25, 1.21, 2.3], [1.6, 0.97, -0.4, 0.86, 2.2], [2.25, 0.56, -0.3, 0.36, 2], [2.44, 0.2, -0.22, 0.08, 2]]), M.glass);
    box(frame, 0.07, 0.07, 1.4, M.paint, 0, 1.05, 1.5, 0.45);
    for (const s of [-1, 1]) box(frame, 0.04, 1.1, 0.9, M.black, s * 1.1, 0, -0.1);
  }
  for (const s of [-1, 1]) {
    if (spec.id !== 'apache') { // skids
      cyl(frame, 0.07, 3.9, M.black, s * 1.15, -1.75, 0.35, HALF);
      cyl(frame, 0.07, 0.5, M.black, s * 1.15, -1.66, 2.4, HALF - 0.6);
      for (const z of [-0.8, 1.4]) cyl(frame, 0.05, 1.15, M.black, s * 0.85, -1.3, z, 0, 0, s * 0.55);
    }
    // stub wings with rocket pods and missile rails
    box(frame, 1.6, 0.12, 0.75, M.paint, s * 1.75, -0.2, -0.2);
    const pylon = part(K, model, frame, 'pod', g => {
      cyl(g, 0.31, 1.5, M.dark, 0, 0, 0, HALF); cyl(g, 0.28, 0.04, M.black, 0, 0, 0.77, HALF);
      for (let i = 0; i < 7; i++) cyl(g, 0.055, 0.05, M.steel, i ? Math.cos(i) * 0.17 : 0, i ? Math.sin(i) * 0.17 : 0, 0.79, HALF, 0, 0, 0.055, 8);
    }, s * 1.75, -0.6, -0.15);
    model.pylons.push({ pylon, o: marker(pylon, 0, 0, 0.95) });
    part(K, model, frame, 'missiles', g => {
      for (const [x, y] of [[-0.14, 0], [0.14, 0], [-0.14, -0.26], [0.14, -0.26]]) { cyl(g, 0.085, 1.45, M.dark, x, y, 0, HALF); cyl(g, 0.01, 0.2, M.black, x, y, 0.82, HALF, 0, 0, 0.085); }
    }, s * 2.4, -0.45, -0.1);
  }
  part(K, model, frame, 'tail', g => {
    add(g, loft([[-5.6, 0.14, -0.05, 0.4, 2], [-3.4, 0.2, -0.1, 0.55, 2.3], [0.9, 0.42, -0.25, 0.75, 2.5]]), M.paint, 0, 0, -2.0);
    box(g, 0.1, 1.9, 0.75, M.paint, 0, 1.05, -7.55, -0.35);
    box(g, 2.5, 0.08, 0.6, M.paint, 0, 0.25, -6.8);
    rotor(g, 0.24, 1.15, -7.7, 1.15, 4, 'x', 0.16);
  });
  cyl(frame, 0.14, 0.9, M.steel, 0, 1.55, -0.3);
  rotor(frame, 0, 2.05, -0.3, 6.5, 4, 'y', 0.34);
  const turret = group(body, 0, -0.98 * k, 2.4 * k); turret.scale.setScalar(k);
  model.turret = turret;
  cyl(turret, 0.24, 0.28, M.dark, 0, 0, 0);
  const gun = group(turret, 0, -0.24, 0); model.gun = gun;
  box(gun, 0.28, 0.28, 0.5, M.black, 0, 0, 0);
  for (let i = 0; i < 6; i++) cyl(gun, 0.025, 1.25, M.black, Math.cos(i * 1.047) * 0.065, Math.sin(i * 1.047) * 0.065, 0.85, HALF, 0, 0, 0.025, 8);
  cyl(gun, 0.1, 0.06, M.steel, 0, 0, 1.35, HALF);
  model.muzzles = [{ o: marker(gun, 0, 0, 1.55), kind: 'main' }, { o: model.pylons[1].o, kind: 'pod', pylon: model.pylons[1].pylon }, { o: model.pylons[0].o, kind: 'pod', pylon: model.pylons[0].pylon }];
  zone(model, 'hull', 2.6 * k, 2.6 * k, 7 * k, 0, 0.1, 0.6 * k); zone(model, 'wing', 5.4 * k, 1.1 * k, 1.8 * k, 0, -0.4 * k, -0.2 * k);
  zone(model, 'tail', 0.9 * k, 1.2 * k, 5.4 * k, 0, 0.3 * k, -5.6 * k); zone(model, 'rotor', 5 * k, 0.5, 5 * k, 0, 2.05 * k, -0.3 * k);
  Object.assign(model, { hl: 4 * k, hw: 2.4 * k, wheelbase: 0 });
}

export function buildModel(spec) {
  const K = kit(spec.color);
  const group = new THREE.Group(), body = K.group(group);
  const model = { spec, group, body, wheels: [], tracks: [], rotors: [], parts: [], boxes: [], muzzles: [], pylons: [] };
  (spec.kind === 'tank' ? tank : spec.kind === 'wheeled' ? wheeled : helicopter)(K, model, spec);
  optimize(group);
  return model;
}

export function policeModel(swat) {
  const K = kit(swat ? 0x1b1d22 : 0x14161b), { M, add, box, cyl, hull, group, marker } = K;
  const root = new THREE.Group(), body = group(root);
  const model = { group: root, body, wheels: [], tracks: [], rotors: [], parts: [], boxes: [], muzzles: [] };
  const white = new THREE.MeshStandardMaterial({ color: 0xe9ebee, roughness: 0.3, metalness: 0.3 });
  const red = new THREE.MeshBasicMaterial({ color: 0xff2020 }), blue = new THREE.MeshBasicMaterial({ color: 0x2060ff });
  model.lights = [red, blue];
  if (swat) {
    hull(body, [[-2.9, 0.75], [-2.9, 2.6], [1.4, 2.65], [2.1, 1.9], [3.3, 1.7], [3.35, 0.75]], 2.4, M.paint, 0, 0, 0, 0.08);
    box(body, 2.42, 0.22, 4.2, white, 0, 1.55, -0.7);
    const w = group(body, 0, 2.28, 1.77); w.rotation.x = -0.75; box(w, 1.9, 0.6, 0.05, M.glass, 0, 0, 0.04);
    for (const s of [-1, 1]) for (const z of [0.6, -0.9]) box(body, 0.04, 0.45, 0.8, M.glass, s * 1.18, 2.1, z);
  } else {
    add(body, loft([[-2.4, 0.78, 0.5, 0.95], [-2.2, 0.95, 0.38, 1.05, 4], [0.9, 0.97, 0.36, 1.05, 4], [2.1, 0.92, 0.4, 0.9, 4], [2.42, 0.7, 0.48, 0.74]]), M.paint);
    add(body, loft([[-1.55, 0.8, 1.0, 1.12, 4], [-0.95, 0.76, 1.0, 1.58, 4], [0.15, 0.76, 1.0, 1.6, 4], [1.05, 0.84, 1.0, 1.08, 4]]), M.glass);
    box(body, 1.5, 0.08, 1.15, white, 0, 1.6, -0.4);
    for (const s of [-1, 1]) part(K, model, body, 'door', g => box(g, 0.06, 0.62, 1.9, white, 0, 0, 0), s * 0.955, 0.76, -0.15);
    part(K, model, body, 'panel', g => { for (const x of [-0.55, 0.55]) box(g, 0.08, 0.5, 0.08, M.black, x, 0, 0); box(g, 1.4, 0.08, 0.08, M.black, 0, 0.18, 0); }, 0, 0.68, 2.5);
  }
  const y = swat ? 2.75 : 1.72;
  part(K, model, body, 'lightbar', g => { box(g, 1.3, 0.07, 0.34, M.black, 0, 0, 0); box(g, 0.5, 0.16, 0.3, red, -0.36, 0.11, 0); box(g, 0.5, 0.16, 0.3, blue, 0.36, 0.11, 0); }, 0, y, -0.3);
  for (const s of [-1, 1]) {
    for (const [z, steer] of [[swat ? 2.2 : 1.5, 1], [swat ? -1.8 : -1.5, 0]]) wheel(K, model, root, s * (swat ? 1.15 : 0.9), swat ? 0.55 : 0.39, z, swat ? 0.55 : 0.39, swat ? 0.42 : 0.28, steer);
    headlight(K, body, s * 0.65, swat ? 1.3 : 0.74, swat ? 3.35 : 2.34);
    box(body, 0.34, 0.14, 0.06, M.red, s * 0.65, swat ? 1.3 : 0.85, swat ? -2.93 : -2.38);
  }
  const hl = swat ? 3.35 : 2.45, hw = swat ? 1.3 : 1;
  zone(model, 'hull', hw * 2, swat ? 2.2 : 1.3, hl * 2, 0, swat ? 1.6 : 1, 0);
  for (const s of [-1, 1]) zone(model, 'track', 0.4, 0.9, hl * 2 - 0.4, s * (hw - 0.1), 0.45, 0);
  Object.assign(model, { hl, hw, wheelbase: swat ? 4 : 3 });
  optimize(root);
  return model;
}
