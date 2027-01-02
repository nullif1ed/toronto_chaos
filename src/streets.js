// Street surface detail: weathering that hides tile repeats, sidewalk slabs and road furniture.
import * as THREE from '../vendor/three.module.min.js';
import { rand } from './util.js';

const canvas = size => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };

// Large-scale blotches and fine wear, in world metres, so no two blocks look alike
export function weather(material, amount, wear = 0) {
  material.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vGround;
float ghash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(ghash(i), ghash(i + vec2(1, 0)), f.x), mix(ghash(i + vec2(0, 1)), ghash(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float blot = gnoise(vGround * 0.045) * 0.55 + gnoise(vGround * 0.31) * 0.3 + gnoise(vGround * 1.9) * 0.15;
diffuseColor.rgb *= 1.0 + (blot - 0.5) * ${amount.toFixed(2)};
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07), ${wear.toFixed(2)} * smoothstep(0.42, 0.75, gnoise(vGround * 2.7) * 0.6 + gnoise(vGround * 0.4) * 0.4));`);
  };
  material.customProgramCacheKey = () => `ground ${amount} ${wear}`;
  return material;
}

// Poured concrete sidewalk: 1.5 m slabs with tooled joints; one tile is 3 m
export function sidewalk(assets) {
  const size = 512, half = size / 2, c = canvas(size), g = c.getContext('2d'), nc = canvas(size), n = nc.getContext('2d');
  if (assets) { g.drawImage(assets.sidewalk.color.image, 0, 0, size, size); n.drawImage(assets.sidewalk.normal.image, 0, 0, size, size); }
  else { g.fillStyle = '#a5a29b'; g.fillRect(0, 0, size, size); n.fillStyle = 'rgb(128,128,255)'; n.fillRect(0, 0, size, size); }
  g.fillStyle = 'rgba(225,222,214,.22)'; g.fillRect(0, 0, size, size);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '40,36,30' : '255,252,244'},${rand(0.03, 0.12)})`; g.fillRect(i * half, j * half, half, half); }
  for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(40,36,30,${rand(0.05, 0.25)})`; g.fillRect(rand(0, size), rand(0, size), 1.5, 1.5); }
  for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(30,28,26,.35)'; g.beginPath(); g.arc(rand(8, size - 8), rand(8, size - 8), rand(1.5, 4), 0, 7); g.fill(); } // old gum
  for (const p of [0, half, size]) {
    g.fillStyle = 'rgba(45,40,34,.6)'; g.fillRect(p - 2, 0, 4, size); g.fillRect(0, p - 2, size, 4);
    n.fillStyle = 'rgb(60,128,220)'; n.fillRect(p, 0, 3, size); n.fillStyle = 'rgb(196,128,220)'; n.fillRect(p - 3, 0, 3, size);
    n.fillStyle = 'rgb(128,196,220)'; n.fillRect(0, p, size, 3); n.fillStyle = 'rgb(128,60,220)'; n.fillRect(0, p - 3, size, 3);
  }
  const map = new THREE.CanvasTexture(c), normalMap = assets ? new THREE.CanvasTexture(nc) : null;
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, normalMap]) if (t) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; t.repeat.setScalar(1 / 3); }
  return { map, ...(normalMap && { normalMap }), roughness: 0.92, color: 0xaeaba4 };
}

// Manholes, drain grates, repair patches and sealed cracks scattered along the streets
const DECALS = {
  manhole: [128, (g, s) => {
    const disc = (r, c) => { g.fillStyle = c; g.beginPath(); g.arc(64, 64, r, 0, 7); g.fill(); };
    disc(62, '#55524d'); disc(54, '#35322e'); disc(48, '#4b443c');
    g.strokeStyle = '#2b2723'; g.lineWidth = 4; g.save(); g.beginPath(); g.arc(64, 64, 45, 0, 7); g.clip();
    for (let i = -s; i < s * 2; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.moveTo(i, s); g.lineTo(i + s, 0); g.stroke(); } g.restore();
    disc(7, '#25221f');
  }],
  drain: [128, g => {
    g.fillStyle = '#4a4742'; g.fillRect(20, 4, 88, 120); g.fillStyle = '#0d0c0b';
    for (let y = 14; y < 112; y += 16) g.fillRect(30, y, 68, 8);
  }],
  patch: [256, g => {
    g.fillStyle = 'rgba(12,12,14,.62)'; g.fillRect(18, 14, 220, 228);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '150,148,142'},.25)`; g.fillRect(rand(18, 236), rand(14, 240), 2, 2); }
    g.strokeStyle = 'rgba(5,5,5,.75)'; g.lineWidth = 5; g.strokeRect(18, 14, 220, 228);
  }],
  crack: [256, g => {
    g.strokeStyle = 'rgba(6,6,7,.8)'; g.lineCap = 'round';
    let x = 128; g.beginPath(); g.moveTo(x, 4);
    for (let y = 20; y <= 252; y += 16) { x += rand(-22, 22); x = Math.max(30, Math.min(226, x)); g.lineTo(x, y); if (Math.random() < 0.18) { g.moveTo(x, y); g.lineTo(x + rand(-70, 70), y + rand(-14, 30)); g.moveTo(x, y); } }
    g.lineWidth = 6; g.stroke();
  }],
};

export function roadDetails(scene, streets, widthOf) {
  const spots = { manhole: [], drain: [], patch: [], crack: [] };
  for (const r of streets) for (let i = 1; i < r.p.length; i++) {
    const [ax, az] = r.p[i - 1], [bx, bz] = r.p[i], len = Math.hypot(bx - ax, bz - az);
    if (len < 6) continue;
    const ux = (bx - ax) / len, uz = (bz - az) / len, w = widthOf(r), yaw = Math.atan2(ux, uz);
    // s metres along, o metres right of the centreline, then size across and along
    const put = (kind, s, o, sx, sz, turn = 0) => spots[kind].push([ax + ux * s - uz * o, az + uz * s + ux * o, yaw + turn, sx, sz]);
    for (let s = rand(4, 40); s < len - 2; s += rand(28, 55)) put('manhole', s, rand(-w / 4, w / 4), 0.85, 0.85, rand(0, 6));
    for (let s = rand(5, 30); s < len - 3; s += 32) for (const side of [-1, 1]) put('drain', s, side * (w / 2 - 0.3), 0.6, 0.9);
    for (let s = rand(8, 60); s < len - 5; s += rand(30, 90)) put('patch', s, rand(-w / 3, w / 3), rand(1, 2.6), rand(1.5, 6));
    for (let s = rand(3, 25); s < len - 5; s += rand(12, 40)) put('crack', s, rand(-w / 2.6, w / 2.6), rand(0.8, 2), rand(3, 7), Math.random() < 0.3 ? Math.PI / 2 : rand(-0.1, 0.1));
  }
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), dummy = new THREE.Object3D();
  for (const [kind, list] of Object.entries(spots)) {
    if (!list.length) continue;
    const [size, draw] = DECALS[kind], c = canvas(size); draw(c.getContext('2d'), size);
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const iron = kind === 'manhole' || kind === 'drain';
    const mesh = new THREE.InstancedMesh(plane, new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: iron ? 0.55 : 0.9, metalness: iron ? 0.5 : 0,
      polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -32 }), list.length);
    list.forEach(([x, z, yaw, sx, sz], i) => {
      dummy.position.set(x, 0.09 + (iron ? 0.004 : 0), z); dummy.rotation.y = yaw; dummy.scale.set(sx, 1, sz); dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.receiveShadow = true; mesh.renderOrder = 1;
    mesh.computeBoundingSphere();
    scene.add(mesh);
  }
}
