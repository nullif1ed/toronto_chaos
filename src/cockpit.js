// The view from inside: a tank or carrier turret, a truck cab, or a helicopter cockpit.
// Interiors live in their own little scene, drawn over the world with the crew member's
// head at the origin, so they can be detailed at arm's length without depth trouble.
// Local +z is forward and +x is left, as for the vehicles.
import * as THREE from '../vendor/three.module.min.js';
import { clamp, rand } from './util.js';

const V = THREE.Vector3, HALF = Math.PI / 2;

// Where the crew member's head is, in the vehicle's own coordinates
const SEATS = {
  tank: { layout: 'turret', on: 'turret', eye: new V(0, 3.15, -0.2) },
  apc: { layout: 'turret', on: 'turret', eye: new V(0, 3.35, -0.2) },
  mrap: { layout: 'cab', on: 'hull', eye: new V(0.5, 2.75, 1.4) },
  jltv: { layout: 'cab', on: 'hull', eye: new V(0.45, 2.3, 0.5) },
  heli: { layout: 'heli', on: 'hull', eye: new V(0.25, 0.9, 2.6) },
};
export const seatKind = id => ({ leopard: 'tank', abrams: 'tank', lav6: 'apc', stryker: 'apc', tapv: 'mrap', matv: 'mrap', jltv: 'jltv' })[id] || 'heli';

function materials() {
  const m = (color, roughness = 0.75, metalness = 0.25, extra) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  // worn paint and grime
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) { const v = rand(110, 255) | 0; g.fillStyle = `rgba(${v},${v},${v},.35)`; g.fillRect(rand(0, 256), rand(0, 256), rand(1, 5), rand(1, 3)); }
  for (let i = 0; i < 40; i++) { g.strokeStyle = 'rgba(70,60,50,.35)'; g.beginPath(); const x = rand(0, 256), y = rand(0, 256); g.moveTo(x, y); g.lineTo(x + rand(-18, 18), y + rand(-6, 6)); g.stroke(); }
  const wear = new THREE.CanvasTexture(c); wear.colorSpace = THREE.SRGBColorSpace; wear.wrapS = wear.wrapT = THREE.RepeatWrapping;
  return {
    wall: m(0x9aa08c, 0.82, 0.1, { map: wear }), olive: m(0x4d5440, 0.8, 0.15, { map: wear }), dark: m(0x26282a, 0.7, 0.35),
    black: m(0x101112, 0.9, 0.05), pad: m(0x2b2a24, 0.97, 0), steel: m(0x7c8084, 0.35, 0.85, { map: wear }), brass: m(0xb98d3e, 0.35, 0.9),
    red: m(0x8c1f17, 0.5, 0.2), lamp: new THREE.MeshBasicMaterial({ color: 0xff5a38 }), green: new THREE.MeshBasicMaterial({ color: 0x57ff8c }),
    amber: new THREE.MeshBasicMaterial({ color: 0xffb637 }),
    glass: m(0x9fc4d8, 0.04, 0.6, { transparent: true, opacity: 0.06, depthWrite: false }),
  };
}

// A screen drawn on a canvas a dozen times a second
function screen(w = 320, h = 240) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  return { canvas, g: canvas.getContext('2d'), texture, material: new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }) };
}

function builder(M, root) {
  const add = (p, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const mesh = new THREE.Mesh(geo, mat); mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); p.add(mesh); return mesh; };
  const box = (p, w, h, d, mat, x, y, z, rx, ry, rz) => add(p, new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz);
  const cyl = (p, r, h, mat, x, y, z, rx, ry, rz, r2 = r, seg = 14) => add(p, new THREE.CylinderGeometry(r, r2, h, seg), mat, x, y, z, rx, ry, rz);
  // a bar from one point to another
  const bar = (p, a, b, t, mat) => { const from = new V(...a), to = new V(...b), mesh = add(p, new THREE.BoxGeometry(t, t, from.distanceTo(to)), mat); mesh.position.copy(from).lerp(to, 0.5); mesh.lookAt(to.clone().add(p.getWorldPosition(new V()))); return mesh; };
  const pipe = (p, points, r, mat) => add(p, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(q => new V(...q))), 24, r, 6), mat);
  const group = (p, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };
  // a screen in a bezel, facing back toward the crew
  const monitor = (p, s, w, h, x, y, z, tilt = 0, yaw = 0) => {
    const g = group(p, x, y, z); g.rotation.set(tilt, yaw, 0, 'YXZ');
    box(g, w + 0.05, h + 0.05, 0.05, M.dark, 0, 0, 0.03);
    add(g, new THREE.PlaneGeometry(w, h), s.material, 0, 0, -0.001, 0, Math.PI, 0);
    for (let i = 0; i < 5; i++) box(g, 0.022, 0.016, 0.015, i === 1 ? M.green : M.black, -w / 2 + 0.04 + i * (w - 0.08) / 4, -h / 2 - 0.018, 0);
    return g;
  };
  const switches = (p, x, y, z, cols, rows, rx = 0) => {
    const g = group(p, x, y, z); g.rotation.x = rx;
    box(g, cols * 0.04 + 0.03, rows * 0.045 + 0.02, 0.03, M.dark, 0, 0, 0.01);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const lit = (i * 7 + j * 3) % 11;
      box(g, 0.014, 0.022, 0.028, lit === 0 ? M.green : lit === 5 ? M.amber : M.steel, (i - (cols - 1) / 2) * 0.04, (j - (rows - 1) / 2) * 0.045, -0.012);
    }
  };
  return { add, box, cyl, bar, pipe, group, monitor, switches };
}

// Turret crew station: a wide forward block, periscopes all round, the breech ahead.
function turret(K, M, root, screens, moving, tank) {
  const { box, cyl, pipe, group, monitor, switches, add } = K;
  const R = 1.08, sill = -0.3, head = 0.36;
  // eight faces; the forward one is a wide armoured window
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4, side = group(root); side.rotation.y = a;
    const W = 2 * R * Math.tan(Math.PI / 8) + 0.02, front = k === 0, near = k === 1 || k === 7;
    const open = front ? W - 0.08 : near ? W - 0.22 : W * 0.5;
    const lo = front ? sill - 0.04 : near ? sill + 0.06 : -0.16, hi = front ? head + 0.04 : near ? head - 0.08 : 0.16;
    box(side, W, lo + 1.15, 0.07, M.wall, 0, (lo - 1.15) / 2, R + 0.035);
    box(side, W, 0.62 - hi, 0.07, M.wall, 0, (hi + 0.62) / 2, R + 0.035);
    for (const s of [-1, 1]) box(side, (W - open) / 2, hi - lo, 0.07, M.wall, s * (open + (W - open) / 2) / 2, (lo + hi) / 2, R + 0.035);
    // thick frame around each block of glass, with its padding
    for (const [y, h] of [[lo, 0.035], [hi, 0.035]]) box(side, open + 0.06, h, 0.09, M.dark, 0, y, R - 0.01);
    for (const s of [-1, 1]) box(side, 0.035, hi - lo, 0.09, M.dark, s * open / 2, (lo + hi) / 2, R - 0.01);
    add(side, new THREE.PlaneGeometry(open, hi - lo), M.glass, 0, (lo + hi) / 2, R + 0.03, 0, Math.PI, 0);
    if (!front) box(side, open, 0.09, 0.13, M.pad, 0, hi + 0.08, R - 0.05); // brow pad
    for (let i = -3; i <= 3; i++) cyl(side, 0.012, 0.03, M.steel, i * W / 7.4, lo - 0.08, R - 0.01, HALF);
    if (k === 2 || k === 6) switches(side, 0, -0.46, R - 0.03, 7, 3);
    if (k === 3 || k === 5) { box(side, 0.5, 0.3, 0.16, M.olive, 0, -0.52, R - 0.1); box(side, 0.4, 0.03, 0.02, M.black, 0, -0.44, R - 0.19); }
  }
  box(root, 2.5, 0.05, 2.5, M.wall, 0, 0.66, 0); // roof
  cyl(root, 0.4, 0.05, M.olive, 0, 0.62, -0.05); // hatch, with ring and lever
  add(root, new THREE.TorusGeometry(0.42, 0.035, 8, 32), M.dark, 0, 0.6, -0.05, HALF);
  box(root, 0.34, 0.035, 0.05, M.steel, 0, 0.575, -0.05, 0, 0.7, 0);
  box(root, 2.4, 0.05, 2.4, M.black, 0, -1.18, 0);
  // the breech of the main gun (or the autocannon's receiver), which recoils
  const breech = group(root, -0.06, -0.72, 0.72);
  moving.breech = breech;
  if (tank) {
    box(breech, 0.4, 0.34, 0.52, M.steel, 0, 0, 0); box(breech, 0.24, 0.22, 0.04, M.dark, 0, 0, -0.27);
    cyl(breech, 0.075, 0.05, M.black, 0, 0, -0.29, HALF); box(breech, 0.05, 0.2, 0.05, M.red, 0.24, -0.02, -0.18, 0, 0, 0.3);
    cyl(breech, 0.13, 0.5, M.dark, 0, 0.02, 0.5, HALF);
  } else {
    box(breech, 0.22, 0.2, 0.62, M.dark, 0, 0.05, 0); cyl(breech, 0.055, 0.5, M.steel, 0, 0.06, 0.55, HALF);
    for (let i = 0; i < 12; i++) cyl(breech, 0.018, 0.14, M.brass, 0.16 + Math.sin(i / 11 * 2) * 0.12, 0.02 - i * 0.022, -0.1, HALF);
  }
  for (const s of [-1, 1]) { pipe(root, [[s * 0.34 - 0.06, -0.62, 1.0], [s * 0.34 - 0.06, -0.62, 0.35], [s * 0.34 - 0.06, -0.9, 0.22]], 0.022, M.steel); }
  // ready ammunition behind
  if (tank) for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) {
    const x = -0.45 + i * 0.18, y = -0.86 + j * 0.2;
    cyl(root, 0.07, 0.34, M.brass, x, y, -0.86, HALF); cyl(root, 0.072, 0.03, M.steel, x, y, -0.675, HALF);
  }
  // sights and screens either side of the gun
  monitor(root, screens[0], 0.32, 0.23, 0.35, -0.46, 0.88, 0.36, 0.3);
  monitor(root, screens[1], 0.32, 0.23, -0.46, -0.46, 0.86, 0.36, -0.4);
  box(root, 0.16, 0.14, 0.24, M.dark, -0.28, -0.4, 0.92); cyl(root, 0.04, 0.08, M.black, -0.28, -0.4, 0.78, HALF); // gunner's eyepiece
  // control handles
  const grip = group(root, 0.34, -0.64, 0.6); moving.grip = grip;
  box(grip, 0.22, 0.05, 0.08, M.dark, 0, 0, 0);
  for (const s of [-1, 1]) { cyl(grip, 0.022, 0.14, M.black, s * 0.11, 0.05, 0); box(grip, 0.018, 0.02, 0.02, M.red, s * 0.11, 0.12, -0.015); }
  pipe(root, [[0.95, 0.5, 0.35], [1.0, 0.3, 0], [0.92, -0.4, -0.3], [0.8, -1.1, -0.4]], 0.02, M.black);
  pipe(root, [[-0.9, 0.52, 0.4], [-0.6, 0.55, -0.5], [0.3, 0.55, -0.85], [0.9, -0.2, -0.55]], 0.016, M.black);
  pipe(root, [[-1.0, -0.2, 0.2], [-0.85, -0.75, 0.45], [-0.5, -1.1, 0.5]], 0.03, M.dark);
  cyl(root, 0.06, 0.04, M.dark, 0.5, 0.62, -0.5); cyl(root, 0.035, 0.03, M.lamp, 0.5, 0.595, -0.5); // dome lamp
  cyl(root, 0.06, 0.3, M.red, -0.92, -0.7, -0.35); // extinguisher
  // outside: the gun and the front of the turret, seen through the forward block
  const gun = group(root, -0.06, -0.72, 1.45); moving.gun = gun;
  cyl(gun, tank ? 0.1 : 0.05, tank ? 4.6 : 2.4, M.olive, 0, 0, tank ? 2.4 : 1.3, HALF);
  if (tank) { cyl(gun, 0.14, 0.7, M.olive, 0, 0, 2.6, HALF); cyl(gun, 0.115, 0.16, M.dark, 0, 0, 4.7, HALF); box(gun, 0.62, 0.42, 0.4, M.olive, 0, 0, 0.15); }
  box(root, 1.7, 0.08, 0.9, M.olive, 0, -0.98, 1.6, 0.24);
}

// Driver's seat of a protected patrol vehicle or light tactical truck
function cab(K, M, root, screens, moving) {
  const { box, cyl, bar, pipe, group, monitor, switches, add } = K;
  const x = -0.5; // the cab is centred to the driver's right
  // windscreen frame
  for (const s of [-1, 1]) { bar(root, [x + s * 1.12, -0.34, 1.0], [x + s * 0.96, 0.42, 0.78], 0.11, M.olive); bar(root, [x + s * 0.96, 0.42, 0.78], [x + s * 0.98, 0.42, -0.9], 0.1, M.olive); }
  bar(root, [x, -0.34, 1.02], [x, 0.42, 0.8], 0.07, M.olive);
  box(root, 2.1, 0.12, 0.14, M.olive, x, 0.46, 0.76); box(root, 2.4, 0.1, 0.14, M.olive, x, -0.37, 1.02);
  for (const s of [-1, 1]) add(root, new THREE.PlaneGeometry(0.98, 0.76), M.glass, x + s * 0.52, 0.04, 0.9, 0.28, Math.PI, 0);
  // wipers
  for (const s of [-1, 1]) bar(root, [x + s * 0.5, -0.3, 0.99], [x + s * 0.5 - 0.34, -0.06, 0.92], 0.012, M.black);
  // roof, sides and floor
  box(root, 2.2, 0.07, 1.9, M.wall, x, 0.53, -0.18);
  add(root, new THREE.TorusGeometry(0.3, 0.035, 8, 24), M.dark, x, 0.49, -0.35, HALF);
  for (const s of [-1, 1]) {
    const wx = x + s * 1.1;
    box(root, 0.08, 0.75, 2.0, M.olive, wx, -0.68, 0);
    box(root, 0.09, 0.9, 0.12, M.olive, wx, 0.1, 0.12); box(root, 0.09, 0.9, 0.3, M.olive, wx, 0.1, -0.85);
    box(root, 0.09, 0.09, 2.0, M.dark, wx, -0.3, 0); // window sill
    box(root, 0.06, 0.04, 0.2, M.steel, wx - s * 0.07, -0.48, 0.25); // door handle
    // wing mirror
    bar(root, [wx, -0.12, 0.85], [wx + s * 0.28, -0.05, 0.95], 0.03, M.black); box(root, 0.16, 0.28, 0.05, M.black, wx + s * 0.32, -0.02, 0.96);
  }
  box(root, 2.3, 0.05, 2.2, M.black, x, -1.2, 0);
  box(root, 2.2, 1.9, 0.08, M.olive, x, -0.3, -1.15);
  // dashboard
  box(root, 2.16, 0.07, 0.3, M.dark, x, -0.43, 0.9, -0.08);
  box(root, 2.16, 0.4, 0.08, M.dark, x, -0.64, 0.79, 0.25);
  monitor(root, screens[0], 0.24, 0.16, -0.31, -0.47, 0.72, 0.28, -0.15);
  monitor(root, screens[1], 0.28, 0.2, -0.64, -0.45, 0.72, 0.22, -0.35);
  switches(root, -0.92, -0.58, 0.72, 6, 3, 0.25);
  switches(root, x, 0.46, 0.5, 9, 2, -1.2);
  pipe(root, [[x - 1.0, 0.46, 0.7], [x - 0.5, 0.48, 0.1], [x - 0.9, 0.3, -0.9]], 0.018, M.black);
  // steering wheel and the hands on it
  const column = group(root, 0, -0.41, 0.63); column.rotation.x = -0.4;
  const wheel = group(column); moving.wheel = wheel;
  add(wheel, new THREE.TorusGeometry(0.19, 0.022, 10, 36), M.black);
  for (const a of [0, 2.2, -2.2]) box(wheel, 0.024, 0.18, 0.02, M.dark, Math.sin(a) * -0.09, Math.cos(a) * -0.09, 0, 0, 0, a);
  cyl(wheel, 0.05, 0.04, M.dark, 0, 0, 0, HALF);
  for (const s of [-1, 1]) {
    const hand = group(wheel, s * 0.19, 0.03, -0.01);
    box(hand, 0.06, 0.09, 0.07, M.pad, 0, 0, 0, 0, 0, s * 0.3);
    bar(root, [s * 0.19, -0.39, 0.63], [s * 0.34, -0.72, 0.22], 0.085, M.olive);
  }
  bar(column, [0, 0, 0], [0, 0, 0.3], 0.07, M.dark);
  cyl(root, 0.02, 0.26, M.steel, -0.3, -0.76, 0.42, -0.2); cyl(root, 0.045, 0.07, M.black, -0.3, -0.62, 0.4);
  // bonnet ahead of the windscreen
  box(root, 2.0, 0.1, 1.5, M.olive, x, -0.74, 1.9, 0.09);
  for (const s of [-1, 1]) box(root, 0.34, 0.18, 1.2, M.olive, x + s * 1.0, -0.8, 1.8, 0.09);
  box(root, 0.5, 0.05, 0.5, M.black, x, -0.68, 1.8, 0.09);
}

function cockpit(K, M, root, screens, moving) {
  const { box, cyl, bar, pipe, group, monitor, switches, add } = K;
  const x = -0.25;
  // canopy framing: as thin as it can be, so the city shows through
  for (const s of [-1, 1]) {
    bar(root, [x + s * 0.92, -0.42, 1.05], [x + s * 0.62, 0.52, 0.5], 0.045, M.black);
    bar(root, [x + s * 0.62, 0.52, 0.5], [x + s * 0.7, 0.58, -0.7], 0.05, M.black);
    bar(root, [x + s * 0.92, -0.42, 1.05], [x + s * 1.0, -0.5, -0.5], 0.06, M.dark);
    bar(root, [x + s * 0.92, -0.42, 1.05], [x + s * 0.4, -1.05, 1.0], 0.04, M.black);
    bar(root, [x + s * 0.93, -0.45, -0.25], [x + s * 0.7, 0.57, -0.4], 0.07, M.black);
  }
  bar(root, [x, -0.34, 1.12], [x, 0.52, 0.55], 0.03, M.black);
  bar(root, [x - 0.62, 0.52, 0.5], [x + 0.62, 0.52, 0.5], 0.05, M.black);
  box(root, 1.3, 0.05, 1.1, M.dark, x, 0.62, -0.25);
  switches(root, x, 0.58, 0.12, 10, 3, -1.35);
  for (const s of [-1, 1]) { box(root, 0.07, 0.04, 0.34, M.red, x + s * 0.22, 0.56, 0.3); } // engine levers
  // glareshield and instrument panel
  box(root, 0.92, 0.07, 0.24, M.black, x, -0.4, 0.86, -0.12);
  box(root, 0.82, 0.38, 0.06, M.dark, x, -0.61, 0.82, 0.18);
  monitor(root, screens[0], 0.28, 0.23, x + 0.2, -0.6, 0.76, 0.2);
  monitor(root, screens[1], 0.28, 0.23, x - 0.2, -0.6, 0.76, 0.2);
  box(root, 0.07, 0.06, 0.03, M.black, x, -0.34, 0.8); cyl(root, 0.012, 0.005, M.green, x, -0.34, 0.783, HALF);
  box(root, 0.24, 0.5, 0.5, M.dark, x, -0.95, 0.45, 0.4); switches(root, x, -0.76, 0.34, 4, 5, 1.1); // centre console
  box(root, 2.0, 0.05, 1.6, M.black, x, -1.25, -0.2);
  box(root, 1.7, 1.7, 0.08, M.olive, x, -0.35, -0.75);
  // cyclic between the knees, collective on the left, pedals ahead
  const stick = group(root, 0, -1.15, 0.42); moving.stick = stick;
  pipe(stick, [[0, 0, 0], [0, 0.3, 0.03], [0, 0.48, -0.03]], 0.016, M.black);
  box(stick, 0.045, 0.12, 0.05, M.black, 0, 0.53, -0.035); box(stick, 0.02, 0.02, 0.015, M.red, 0, 0.59, -0.05);
  box(stick, 0.075, 0.07, 0.08, M.pad, 0, 0.51, -0.05); bar(root, [0, -0.62, 0.38], [0.22, -0.92, 0.05], 0.09, M.olive);
  const collective = group(root, 0.34, -0.95, 0.0); moving.collective = collective;
  bar(collective, [0, 0, 0], [0, 0.08, 0.42], 0.035, M.black); box(collective, 0.07, 0.07, 0.13, M.pad, 0, 0.09, 0.44);
  for (const s of [-1, 1]) { box(root, 0.14, 0.05, 0.2, M.steel, s * 0.17, -1.14, 0.9, -0.6); box(root, 0.16, 0.09, 0.5, M.olive, s * 0.17, -0.98, 0.3, 0.35); }
  // nose and rotor mast outside
  box(root, 0.7, 0.22, 0.9, M.olive, x, -0.86, 1.55, 0.2);
}

const LAYOUTS = { turret, cab, heli: cockpit };

export class Cockpit {
  constructor(renderer, envMap) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.02, 30);
    this.scene.environment = envMap || null;
    this.scene.add(new THREE.HemisphereLight(0xcfd8e0, 0x3a352c, 1.7));
    this.window = new THREE.DirectionalLight(0xfff1da, 1.3); this.window.position.set(0.4, 0.9, 1.5); this.scene.add(this.window);
    this.lamp = new THREE.PointLight(0xff8a60, 0.5, 3); this.lamp.position.set(0.4, 0.45, -0.4); this.scene.add(this.lamp);
    this.flash = new THREE.PointLight(0xffb060, 0, 5); this.flash.position.set(0, -0.2, 1.6); this.scene.add(this.flash);
    this.M = materials();
    this.screens = [screen(), screen()];
    this.built = {};
    this.head = new V(); this.sway = new V(); this.lastVelocity = new V(); this.kick = 0; this.time = 0; this.drawIn = 0;
  }
  interior(id) {
    const kind = seatKind(id);
    if (!this.built[kind]) {
      const root = new THREE.Group(), moving = {};
      LAYOUTS[SEATS[kind].layout](builder(this.M, root), this.M, root, this.screens, moving, kind === 'tank');
      this.scene.add(root);
      this.built[kind] = { root, moving, seat: SEATS[kind] };
    }
    for (const k in this.built) this.built[k].root.visible = k === kind;
    return this.built[kind];
  }
  // The head position in the world, and the frame the interior is bolted to
  place(player, camera) {
    const inside = this.interior(player.spec.id), { seat } = inside, model = player.model;
    model.group.updateMatrixWorld(true);
    const frame = seat.on === 'turret' ? model.turret : model.body;
    const q = frame.getWorldQuaternion(new THREE.Quaternion());
    // the eye turns with the turret about its ring
    let at;
    if (seat.on === 'turret') {
      const ring = model.turret.getWorldPosition(new V());
      at = new V(0, seat.eye.y - (ring.y - player.pos.y), 0).applyQuaternion(q).add(ring);
    } else at = model.body.localToWorld(seat.eye.clone());
    camera.position.copy(at).add(this.head.clone().applyQuaternion(q));
    this.frame = q;
    this.current = inside;
    return camera.position;
  }
  fire(weight) { this.kick = Math.max(this.kick, weight); }

  // Head and body react to how the vehicle moves: lag under acceleration, engine
  // shudder, bumps in the road and the recoil of the gun.
  update(dt, state, player, camera, shake) {
    if (!this.current) return;
    this.time += dt;
    const { moving, root, seat } = this.current, t = this.time;
    const local = this.frame.clone().invert();
    const velocity = player.velocity(), accel = velocity.clone().sub(this.lastVelocity).divideScalar(Math.max(dt, 1e-3)).applyQuaternion(local);
    this.lastVelocity.copy(velocity);
    const pace = Math.min(1, player.speedNow() / player.spec.speed), heli = player.flying;
    const goal = new V(clamp(-accel.x * 0.004, -0.06, 0.06), clamp(-accel.y * 0.003, -0.05, 0.05), clamp(-accel.z * 0.006, -0.09, 0.09));
    this.sway.lerp(goal, 1 - Math.exp(-dt * 6));
    const buzz = heli ? 0.0045 : 0.0015 + pace * 0.004;
    const bumps = heli ? 0 : Math.sin(t * 13.1) * Math.sin(t * 7.3) * pace * 0.014;
    this.head.set(
      this.sway.x + Math.sin(t * (heli ? 71 : 47)) * buzz * 0.6 + rand(-shake, shake) * 0.06,
      this.sway.y + Math.sin(t * (heli ? 97 : 61)) * buzz + bumps + rand(-shake, shake) * 0.06,
      this.sway.z - this.kick * 0.05);
    this.kick *= Math.exp(-7 * dt);
    // aiming high, the head tips back with the sights so the roof never hides the target
    const elevation = Math.asin(clamp(new V(0, 0, -1).applyQuaternion(camera.quaternion).y, -1, 1));
    const tilt = Math.max(0, elevation - (heli ? 0.3 : 0.08));
    root.rotation.x = -tilt;
    // what moves inside
    if (moving.breech) moving.breech.position.z = 0.72 - this.kick * 0.28;
    if (moving.gun) { moving.gun.rotation.x = player.model.gun.rotation.x + tilt; moving.gun.position.z = 1.45 - this.kick * 0.3; }
    if (moving.wheel) moving.wheel.rotation.z = -player.steer * 5;
    if (moving.grip) moving.grip.rotation.set(state.throttle * 0.08, 0, -state.turn * 0.15);
    if (moving.stick) moving.stick.rotation.set(state.throttle * 0.16, 0, -state.turn * 0.16);
    if (moving.collective) moving.collective.rotation.x = -0.1 - state.lift * 0.18;
    this.flash.intensity = this.kick * 6;
    const hurt = player.hp < player.spec.hp * 0.3;
    this.lamp.intensity = hurt ? 0.6 + Math.max(0, Math.sin(t * 6)) * 2.5 : 0.5;
    this.lamp.color.set(hurt ? 0xff2a1a : 0xff8a60);
    // the view from the head, relative to the interior
    this.camera.quaternion.copy(local).multiply(camera.quaternion);
    this.camera.position.copy(this.head);
    this.camera.fov = camera.fov; this.camera.aspect = camera.aspect; this.camera.updateProjectionMatrix();
    if ((this.drawIn -= dt) <= 0) { this.drawIn = 0.09; this.draw(state, player, seat.layout); }
  }

  // Instruments
  draw(state, player, layout) {
    const [a, b] = this.screens;
    const text = (g, s, x, y, size = 18, color = '#7dffa8', align = 'left') => { g.fillStyle = color; g.font = `600 ${size}px ui-monospace, Menlo, monospace`; g.textAlign = align; g.fillText(s, x, y); };
    const bearing = ((Math.round(180 - state.yaw * 180 / Math.PI) % 360) + 360) % 360;
    let g = a.g;
    g.fillStyle = '#06120b'; g.fillRect(0, 0, 320, 240);
    if (layout === 'heli') { // attitude, speed, height
      g.save(); g.translate(160, 118); g.beginPath(); g.rect(-100, -96, 200, 192); g.clip(); g.rotate(-state.roll); g.translate(0, state.pitch * 220);
      g.fillStyle = '#1d4a78'; g.fillRect(-300, -300, 600, 300); g.fillStyle = '#5a4526'; g.fillRect(-300, 0, 600, 300);
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-300, 0); g.lineTo(300, 0);
      for (let k = -4; k <= 4; k++) if (k) { g.moveTo(-24, k * 38); g.lineTo(24, k * 38); }
      g.stroke(); g.restore();
      g.strokeStyle = '#ffd21f'; g.lineWidth = 4; g.beginPath(); g.moveTo(112, 118); g.lineTo(145, 118); g.lineTo(160, 130); g.lineTo(175, 118); g.lineTo(208, 118); g.stroke();
      text(g, `${Math.round(state.speed * 1.944)}`, 8, 112, 24); text(g, 'KT', 8, 132, 13);
      text(g, `${Math.round(state.altitude * 3.281)}`, 312, 112, 24, '#7dffa8', 'right'); text(g, 'FT', 312, 132, 13, '#7dffa8', 'right');
      text(g, `HDG ${String(bearing).padStart(3, '0')}`, 160, 18, 17, '#7dffa8', 'center');
      text(g, `VS ${state.climb >= 0 ? '+' : ''}${Math.round(state.climb * 196.85)}`, 160, 232, 15, '#7dffa8', 'center');
    } else {
      text(g, `${Math.round(Math.abs(state.speed) * 3.6)}`, 160, 96, 76, '#7dffa8', 'center'); text(g, 'km/h', 160, 122, 18, '#7dffa8', 'center');
      text(g, `HDG ${String(bearing).padStart(3, '0')}`, 12, 24); text(g, state.speed < -0.3 ? 'R' : Math.abs(state.speed) < 0.3 ? 'N' : 'D', 300, 24, 22, '#ffb637', 'right');
      player.guns.forEach((w, i) => {
        const ready = w.cool <= 0 || w.reload < 0.5;
        text(g, w.name.slice(0, 22), 12, 162 + i * 26, 15, ready ? '#7dffa8' : '#ffb637');
        text(g, w.ammo ? `${Math.max(0, w.left)}` : ready ? 'RDY' : 'LOAD', 308, 162 + i * 26, 15, ready ? '#7dffa8' : '#ffb637', 'right');
      });
    }
    a.texture.needsUpdate = true;
    g = b.g;
    g.fillStyle = '#0a1410'; g.fillRect(0, 0, 320, 240);
    if (state.map) { // moving map, heading up
      g.save(); g.translate(160, 140); g.rotate(state.yaw + Math.PI); g.scale(0.85, 0.85); g.translate(-player.pos.x, -player.pos.z);
      g.globalAlpha = 0.85; g.drawImage(state.map, -state.map.width / 2, -state.map.height / 2); g.globalAlpha = 1; g.restore();
    }
    g.fillStyle = '#7dffa8'; g.beginPath(); g.moveTo(160, 126); g.lineTo(169, 150); g.lineTo(151, 150); g.fill();
    const frac = clamp(player.hp / player.spec.hp, 0, 1);
    g.fillStyle = '#06120b'; g.fillRect(0, 208, 320, 32);
    g.fillStyle = frac > 0.5 ? '#7dffa8' : frac > 0.25 ? '#ffb637' : '#ff4b3a'; g.fillRect(86, 218, 224 * frac, 12);
    text(g, 'HULL', 12, 230, 15);
    b.texture.needsUpdate = true;
  }

  render() {
    const r = this.renderer, auto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(null);
    r.clearDepth();
    r.render(this.scene, this.camera);
    r.autoClear = auto;
  }
}
