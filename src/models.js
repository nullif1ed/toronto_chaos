// Military and police vehicles. Local +z is forward, +x is the left side.
// Most are textured models (see tools/build-models.mjs) rigged here with weapons,
// steering and parts that break off. The Little Bird is built from primitives.
import * as THREE from '../vendor/three.module.min.js';
import { RoundedBoxGeometry } from '../vendor/addons/geometries/RoundedBoxGeometry.js';
import { loft, optimize } from './geom.js';
import { MODELS } from './assets3d.js';
import { carve } from './damage.js';
import { PHOTO } from './graphics.js';

const V = THREE.Vector3, HALF = Math.PI / 2;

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

const part = (K, model, parent, kind, build, x = 0, y = 0, z = 0) => {
  const g = K.group(parent, x, y, z); build(g); model.parts.push({ obj: g, kind }); return g;
};
const zone = (model, name, w, h, d, x, y, z) => model.boxes.push({ zone: name, box: new THREE.Box3(new V(x - w / 2, y - h / 2, z - d / 2), new V(x + w / 2, y + h / 2, z + d / 2)) });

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


// ---------- textured models ----------
// A private copy of a loaded model, so parts can be tinted, moved and torn off.
function instance(name, tint) {
  const root = MODELS[name].clone(true), mats = new Map();
  root.traverse(o => {
    if (!o.isMesh) return;
    if (!mats.has(o.material)) {
      const m = o.material.clone();
      if (tint && !/Tyre|Steel|Lens|Lamp|Glass|Track|Decal/.test(m.name)) m.color.multiply(new THREE.Color(...tint));
      if (m.name === 'Track' && m.map) { m.map = m.map.clone(); m.map.wrapS = m.map.wrapT = THREE.RepeatWrapping; }
      mats.set(o.material, m);
    }
    o.material = mats.get(o.material);
  });
  return { root, mats: [...mats.values()] };
}
const blank = (root, body) => ({ group: root, body, wheels: [], tracks: [], rotors: [], parts: [], boxes: [], muzzles: [], pylons: [] });
// Height of the top surface of `node` at a point, for mounting extra equipment
function topOf(model, node, x, z, fallback) {
  model.group.updateMatrixWorld(true);
  const hit = new THREE.Raycaster(new V(x, 20, z), new V(0, -1, 0)).intersectObject(node, true)[0];
  return hit ? hit.point.y : fallback;
}
// Put each wheel on a pivot so it can steer and spin
function rigWheels(model, wheels, steering) {
  for (const w of wheels) {
    const pivot = new THREE.Group();
    pivot.position.copy(w.position);
    model.group.add(pivot);
    pivot.add(w); w.position.set(0, 0, 0);
    const side = Math.sign(pivot.position.x) || 1;
    model.wheels.push({ pivot, spin: w, r: pivot.position.y, steer: steering(pivot.position), side });
    model.parts.push({ obj: pivot, kind: 'wheel' });
  }
}
// Slices of the shell that can be blown off: [kind, test(point)]
function cutParts(model, node, regions) {
  for (const [kind, test] of regions) {
    const piece = carve(model.group, node, test);
    if (piece) model.parts.push({ obj: piece, kind });
  }
}
const slab = (x0, x1, y0, y1, z0, z1) => p => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 && p.z >= z0 && p.z <= z1;
const bounds = obj => new THREE.Box3().setFromObject(obj);

function tow(K, model, parent, x, y, z) {
  K.cyl(parent, 0.14, 1.3, K.M.dark, x, y, z, HALF);
  K.cyl(parent, 0.12, 0.06, K.M.black, x, y, z + 0.66, HALF);
  return { o: K.marker(parent, x, y, z + 0.75), kind: 'launcher' };
}
function remoteStation(K, model, x, y, z, barrel) {
  const turret = K.group(model.body, x, y, z);
  K.cyl(turret, 0.55, 0.18, K.M.dark, 0, 0.08, 0);
  for (const s of [-1, 1]) K.box(turret, 0.12, 0.62, 0.4, K.M.dark, s * 0.28, 0.45, 0);
  const gun = K.group(turret, 0, 0.68, 0);
  K.box(gun, 0.26, 0.28, 0.85, K.M.black, 0, 0, 0.05);
  K.cyl(gun, 0.05, barrel, K.M.black, 0, 0, barrel / 2 + 0.45, HALF);
  K.cyl(gun, 0.07, 0.2, K.M.steel, 0, 0, barrel + 0.4, HALF);
  K.box(gun, 0.24, 0.34, 0.4, K.M.paint, -0.28, -0.04, -0.05);
  Object.assign(model, { turret, gun, turretPart: turret });
  optimize(turret);
  return { main: { o: K.marker(gun, 0, 0, barrel + 0.55), kind: 'main' }, second: { o: K.marker(gun, -0.28, 0.02, 0.35), kind: 'main' } };
}

const TINTS = {
  leopard: [0.52, 0.66, 0.42], abrams: null, lav6: null, stryker: [1.45, 1.35, 1.05],
  tapv: [0.6, 0.72, 0.48], matv: null, jltv: null,
};

function tank(K, model, spec, root) {
  const hull = root.getObjectByName('Hull'), turret = root.getObjectByName('Turret'), gun = root.getObjectByName('Gun');
  Object.assign(model, { turret, gun, turretPart: turret });
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) cutParts(model, hull, [['panel', p => p.x * s > 1.72 && p.y > 0.95 && p.y < 1.75 && p.z >= -3.6 + i * 1.75 && p.z < -1.85 + i * 1.75]]);
    cutParts(model, hull, [['stowage', slab(s > 0 ? 0.4 : -2.1, s > 0 ? 2.1 : -0.4, 1.5, 3, -3.9, -3)], ['mirror', slab(s > 0 ? 0.9 : -1.8, s > 0 ? 1.8 : -0.9, 1.45, 2.2, 3.2, 3.9)]]);
    cutParts(model, turret, [['stowage', p => p.x * s > 0.9 && p.z < -2.2 && p.y < 3.2], ['antenna', p => p.x * s > 0.3 && p.y > 3.25 && p.z < -1.4]]);
  }
  for (const m of model.group.userData.mats) if (m.name === 'Track' && m.map) model.tracks.push({ mat: m, side: 0 });
  const roof = turret.worldToLocal(new V(-0.65, topOf(model, turret, -0.65, -0.9, 2.9), -0.9));
  model.muzzles = [
    { o: K.marker(gun, 0, 0, 4.75), kind: 'main' },
    { o: K.marker(gun, 0.34, 0.06, 0.75), kind: 'main' },
    { ...pintle(K, turret, roof.x, roof.y - 0.1, roof.z), kind: 'pintle' },
  ];
  K.cyl(gun, 0.045, 0.8, K.M.black, 0.34, 0.06, 0.35, HALF); // coaxial barrel
  zone(model, 'hull', 3.3, 1.3, 7.7, 0, 1.15, 0); zone(model, 'turret', 3, 1.2, 4.6, 0, 2.35, -0.7);
  for (const s of [-1, 1]) zone(model, 'track', 0.75, 1.3, 7.7, s * 1.7, 0.65, 0);
  Object.assign(model, { hl: 3.9, hw: 2.05, wheelbase: 5.5 });
}

function apc(K, model, spec, root) {
  const hull = root.getObjectByName('Hull'), turret = root.getObjectByName('Turret'), gun = root.getObjectByName('Gun');
  Object.assign(model, { turret, gun, turretPart: turret });
  const wheels = root.children.flatMap(c => [c, ...c.children]).filter(o => /^Wheel_/.test(o.name));
  rigWheels(model, wheels, p => p.z > 2 ? 1 : p.z > 0.8 ? 0.55 : 0);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) cutParts(model, hull, [['panel', p => p.x * s > 1.05 && p.y > 1.35 && p.y < 2.35 && p.z >= -3.2 + i * 1.5 && p.z < -1.7 + i * 1.5]]);
    cutParts(model, hull, [['antenna', p => p.x * s > 0.3 && p.y > 3 && p.z < -1.5], ['stowage', p => p.x * s > 0.2 && p.y > 2.3 && p.z < -2.2]]);
  }
  const main = { o: K.marker(gun, 0, 0, 2.28), kind: 'main' }, second = { o: K.marker(gun, 0.17, 0.02, 0.9), kind: 'main' };
  model.muzzles = [main, second];
  if (spec.guns[2] === 'tow') model.muzzles.push(tow(K, model, turret, 1.05, 0.35, 0));
  optimize(turret);
  zone(model, 'hull', 2.7, 1.6, 7.9, 0, 1.6, 0); zone(model, 'turret', 2, 0.9, 2.4, 0, 2.75, -0.2);
  for (const s of [-1, 1]) zone(model, 'track', 0.6, 1.2, 6.6, s * 1.25, 0.6, 0);
  Object.assign(model, { hl: 4, hw: 1.5, wheelbase: 4.6 });
}

function mrap(K, model, spec, root) {
  const hull = root.getObjectByName('Hull'), turret = root.getObjectByName('Turret'), gun = root.getObjectByName('Gun');
  Object.assign(model, { turret, gun, turretPart: turret });
  const wheels = root.children.flatMap(c => [c, ...c.children]).filter(o => /^Wheel_/.test(o.name));
  rigWheels(model, wheels, p => p.z > 0 ? 1 : 0);
  for (const s of [-1, 1]) {
    cutParts(model, hull, [
      ['door', p => p.x * s > 1 && p.y > 1.4 && p.y < 2.75 && p.z > 0 && p.z < 1.3],
      ['door', p => p.x * s > 1 && p.y > 1.4 && p.y < 2.75 && p.z > -1.4 && p.z < 0],
      ['panel', p => p.x * s > 0.6 && p.y < 1.9 && p.z > 2.9],
      ['mirror', p => p.x * s > 1.3 && p.y > 2 && p.z > 0.6],
      ['antenna', p => p.x * s > 0.2 && p.y > 3.2 && p.z < -2],
    ]);
  }
  model.muzzles = [
    { o: K.marker(gun, 0.07, 0, 0.95), kind: 'main' },
    { o: K.marker(gun, -0.14, 0.02, 0.5), kind: 'main' },
    { ...pintle(K, model.body, 0.5, topOf(model, hull, 0.5, -2, 3) - 0.1, -2), kind: 'pintle' },
  ];
  zone(model, 'hull', 2.6, 2.2, 7.4, 0, 1.9, 0); zone(model, 'turret', 1.5, 1, 1.8, 0, 3.4, -0.6);
  for (const s of [-1, 1]) zone(model, 'track', 0.55, 1.2, 6, s * 1.15, 0.6, 0);
  Object.assign(model, { hl: 3.7, hw: 1.5, wheelbase: 4.4 });
}

function jltv(K, model, spec, root) {
  const body = root.getObjectByName('body'), wheels = root.children.filter(o => /^wheel/.test(o.name));
  rigWheels(model, wheels, p => p.z > 0 ? 1 : 0);
  for (const s of [-1, 1]) {
    cutParts(model, body, [
      ['door', p => p.x * s > 0.9 && p.y > 1 && p.y < 2.3 && p.z > -0.2 && p.z < 0.9],
      ['door', p => p.x * s > 0.9 && p.y > 1 && p.y < 2.3 && p.z > -1.2 && p.z < -0.2],
      ['panel', p => p.x * s > 0.6 && p.y < 1.9 && p.z > 2.4],
    ]);
  }
  cutParts(model, body, [['stowage', p => p.z < -2.5 && p.y > 1]]);
  const { main, second } = remoteStation(K, model, 0, topOf(model, body, 0, -0.2, 2.6) - 0.15, -0.2, spec.barrel);
  model.muzzles = [main, second, tow(K, model, model.gun, 0.55, -0.05, 0.1)];
  zone(model, 'hull', 2.4, 1.9, 6, 0, 1.55, 0); zone(model, 'turret', 1.3, 1, 1.6, 0, 3, -0.2);
  for (const s of [-1, 1]) zone(model, 'track', 0.55, 1.2, 5, s * 1.05, 0.6, 0);
  Object.assign(model, { hl: 3.05, hw: 1.3, wheelbase: 3.55 });
}

// Apache and Griffon. The airframe is dropped so the origin sits mid-fuselage.
function gunship(K, model, spec, root) {
  const apache = spec.id === 'apache';
  const frame = K.group(model.body, 0, apache ? -2.9 : -2.4, 0);
  frame.add(root);
  const airframe = root.getObjectByName('body'), main = root.getObjectByName('rotor'), tail = root.getObjectByName('tailrotor');
  model.rotors.push({ r: main, axis: 'y' }, { r: tail, axis: 'x' });
  model.parts.push({ obj: main, kind: 'blade' }, { obj: tail, kind: 'tailblade' });
  for (const [kind, test] of [['tail', p => p.z < -3.6], ['pod', p => p.x > 1.9 && p.z > -1.5 && p.z < 3 && p.y < 4], ['missiles', p => p.x < -1.9 && p.z > -1.5 && p.z < 3 && p.y < 4], ['sensor', p => p.z > 5.6]]) {
    const piece = carve(root, airframe, test);
    if (piece) model.parts.push({ obj: piece, kind });
  }
  // the tail takes its rotor with it
  const boom = model.parts.find(q => q.kind === 'tail');
  if (boom) { boom.obj.updateMatrixWorld(true); root.updateMatrixWorld(true); boom.obj.attach(tail); }
  // weapon mounts: [x, y, z] of the chin gun and of the rocket and missile stations
  const chin = apache ? [0, 1.75, 4.6] : [0, 1.05, 5.3], podAt = apache ? [2.7, 2.55, 1] : [2.25, 1.9, 0.2], outer = apache ? 3.7 : 2.9;
  if (!apache) for (const s of [-1, 1]) {
    K.box(frame, 1.9, 0.12, 0.6, K.M.paint, s * 2, 2.15, 0.2);
    K.cyl(frame, 0.3, 1.5, K.M.dark, s * podAt[0], podAt[1], podAt[2], HALF);
    K.cyl(frame, 0.27, 0.04, K.M.black, s * podAt[0], podAt[1], podAt[2] + 0.77, HALF);
    for (const dy of [0, -0.25]) K.cyl(frame, 0.085, 1.45, K.M.dark, s * outer, podAt[1] + dy, podAt[2], HALF);
  }
  const turret = K.group(frame, ...chin);
  K.cyl(turret, 0.24, 0.3, K.M.dark, 0, 0, 0);
  const gun = K.group(turret, 0, -0.26, 0);
  K.box(gun, 0.28, 0.28, 0.5, K.M.black, 0, 0, 0);
  for (let i = 0; i < 6; i++) K.cyl(gun, 0.028, 1.35, K.M.black, Math.cos(i * 1.047) * 0.07, Math.sin(i * 1.047) * 0.07, 0.9, HALF, 0, 0, 0.028, 8);
  Object.assign(model, { turret, gun });
  const station = x => { const pylon = K.group(frame, x, podAt[1], podAt[2]); return { o: K.marker(pylon, 0, 0, 1.1), kind: 'pod', pylon }; };
  model.muzzles = [{ o: K.marker(gun, 0, 0, 1.65), kind: 'main' }, station(podAt[0]), station(-podAt[0])];
  zone(model, 'hull', 2.8, 3.4, 8.6, 0, 0.2, 1.4); zone(model, 'wing', 2 * outer + 0.8, 1.1, 2, 0, -0.2, podAt[2]);
  zone(model, 'tail', 1, 2.2, 6, 0, 0.4, -5); zone(model, 'rotor', 11, 0.6, 11, 0, apache ? 5.4 : 3.6, apache ? 0.75 : 1.5);
  Object.assign(model, { hl: 7, hw: apache ? 4.4 : 2.9, wheelbase: 0 });
}

const BUILDERS = { leopard: ['tank', tank], abrams: ['tank', tank], lav6: ['apc', apc], stryker: ['apc', apc], tapv: ['mrap', mrap], matv: ['mrap', mrap], jltv: ['jltv', jltv], apache: ['apache', gunship], griffon: ['huey', gunship] };

export function buildModel(spec) {
  const K = kit(spec.color);
  const group = new THREE.Group(), body = K.group(group);
  const model = { spec, ...blank(group, body) };
  const [name, builder] = BUILDERS[spec.id] || [];
  if (!name) { helicopter(K, model, spec); optimize(group); return model; }
  const tint = spec.id === 'apache' ? [0.5, 0.55, 0.42] : spec.id === 'griffon' ? [0.8, 0.82, 0.78] : TINTS[spec.id];
  const { root, mats } = instance(name, tint);
  group.userData.mats = mats;
  if (spec.kind !== 'heli') body.add(root);
  builder(K, model, spec, root);
  return model;
}

export function policeModel(swat) {
  const K = kit(swat ? 0x1b1d22 : 0x14161b), { M, box } = K;
  const group = new THREE.Group(), body = K.group(group), model = blank(group, body);
  const { root, mats } = instance(swat ? 'swat' : 'police');
  group.userData.mats = mats;
  body.add(root);
  const shell = root.getObjectByName('body');
  rigWheels(model, root.children.filter(o => /^wheel/.test(o.name)), p => p.z > 0 ? 1 : 0);
  const hl = swat ? 3.1 : 2.67, hw = swat ? 1.32 : 1.02, top = bounds(shell).max.y;
  for (const s of [-1, 1]) cutParts(model, shell, [
    ['door', p => p.x * s > hw * 0.72 && p.y > 0.45 && p.y < top * 0.68 && p.z > -0.1 && p.z < hl * 0.35],
    ['door', p => p.x * s > hw * 0.72 && p.y > 0.45 && p.y < top * 0.68 && p.z > -hl * 0.45 && p.z < -0.1],
    ['mirror', p => p.x * s > hw * 0.9 && p.y > top * 0.55 && p.z > 0.2 && p.z < hl * 0.5],
  ]);
  cutParts(model, shell, [['panel', p => p.z > hl * 0.52 && p.y > top * 0.5], ['panel', p => p.z > hl * 0.84], ['panel', p => p.z < -hl * 0.85]]);
  // emergency lights that flash
  const red = new THREE.MeshBasicMaterial({ color: 0xff2020 }), blue = new THREE.MeshBasicMaterial({ color: 0x2060ff });
  model.lights = [red, blue];
  const y = topOf(model, shell, 0.2, swat ? 0.3 : -0.25, top) + 0.06;
  const bar = K.group(body, 0, y, swat ? 0.3 : -0.25);
  box(bar, 1.2, 0.06, 0.3, M.black, 0, 0, 0); box(bar, 0.45, 0.13, 0.27, red, -0.33, 0.08, 0); box(bar, 0.45, 0.13, 0.27, blue, 0.33, 0.08, 0);
  model.parts.push({ obj: bar, kind: 'lightbar' });
  zone(model, 'hull', hw * 2, swat ? 2.6 : 1.4, hl * 2, 0, swat ? 1.7 : 0.95, 0);
  for (const s of [-1, 1]) zone(model, 'track', 0.4, 0.9, hl * 2 - 0.4, s * (hw - 0.1), 0.45, 0);
  Object.assign(model, { hl, hw, wheelbase: swat ? 3.5 : 2.95 });
  return model;
}
