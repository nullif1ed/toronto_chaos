import * as THREE from '../vendor/three.module.min.js';
import { rand, pick, clamp, inPoly, signedArea, closest, Grid } from './util.js';
import { MATERIALS } from './materials.js';
import { Props } from './props.js';
import { roadWidth, isElevated } from './roads.js';
import { landmark } from './landmarks.js';
import { Bridges } from './bridges.js';
import { makeFrame, furnish, framed, standing, stability, buckle, lift, instances } from './structure.js';

// Inside a footprint, not counting courtyards
const contains = (b, x, z) => inPoly(x, z, b.p) && !b.holes?.some(h => inPoly(x, z, h));

const PANEL_W = 5, FLOOR_H = 4, CHUNK = 220;
// Each wall bay is a structural support whose strength depends on its material.
const SECTORS = 12, SECTOR_HP = 60, STYLES = 7;
const WOOD_SIDING = 4, CLASSICAL = 6;

// Facade atlas: seven styles across (glass, brick, stone, plain, wood siding, ribbon windows, classical),
// intact on the top row and shot-out on the bottom row.
function facadeAtlas(assets) {
  const T = assets ? 512 : 256; // pixels per tile; everything below draws in 256 units
  const c = document.createElement('canvas'); c.width = T * STYLES; c.height = T * 2;
  const g = c.getContext('2d');
  // photo mode also gets a normal map: wall texture plus recessed windows
  const nm = document.createElement('canvas'); nm.width = assets ? c.width : 2; nm.height = assets ? c.height : 2;
  const n = nm.getContext('2d'); n.fillStyle = 'rgb(128,128,255)'; n.fillRect(0, 0, nm.width, nm.height);
  // second map: green = roughness, blue = metalness, so only glass reflects sharply
  const rm = document.createElement('canvas'); rm.width = c.width; rm.height = c.height;
  const s = rm.getContext('2d'); s.fillStyle = 'rgb(0,235,0)'; s.fillRect(0, 0, rm.width, rm.height);
  g.scale(T / 256, T / 256);
  // sides of the window opening, as surface directions
  const reveal = (x, y, w, h) => {
    if (!assets) return;
    n.setTransform(g.getTransform());
    n.fillStyle = 'rgb(128,128,255)'; n.fillRect(x, y, w, h);
    n.fillStyle = 'rgb(218,128,200)'; n.fillRect(x - 5, y, 5, h);
    n.fillStyle = 'rgb(38,128,200)'; n.fillRect(x + w, y, 5, h);
    n.fillStyle = 'rgb(128,38,200)'; n.fillRect(x, y - 5, w, 5);
    n.fillStyle = 'rgb(128,218,200)'; n.fillRect(x, y + h, w, 6);
  };
  // wall finish: a photograph in photo mode, flat colour otherwise
  const wall = (x, name, flat) => {
    const a = assets?.[name];
    if (!a) { g.fillStyle = flat; g.fillRect(x, 0, 256, 256); return; }
    g.drawImage(a.color.image, x, 0, 256, 256);
    n.setTransform(g.getTransform()); n.drawImage(a.normal.image, x, 0, 256, 256);
  };
  const noise = (x0, y0, n, a) => { for (let i = 0; i < n; i++) { const v = Math.random() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${a})`; g.fillRect(x0 + rand(0, 254), y0 + rand(0, 254), 2, 2); } };
  const pane = (x, y, w, h, broken) => {
    reveal(x, y, w, h);
    if (!broken) {
      const gr = g.createLinearGradient(x, y, x + w, y + h);
      gr.addColorStop(0, '#8fb0c4'); gr.addColorStop(0.45, '#3d5568'); gr.addColorStop(1, '#22313e');
      g.fillStyle = gr; g.fillRect(x, y, w, h);
      // blinds and lit rooms break up the repetition
      g.fillStyle = 'rgba(220,214,196,.35)'; if (Math.random() < 0.5) g.fillRect(x, y, w, h * rand(0.15, 0.55));
      s.setTransform(g.getTransform()); s.fillStyle = 'rgb(0,18,215)'; s.fillRect(x, y, w, h);
      return;
    }
    g.clearRect(x, y, w, h);
    g.fillStyle = '#9ec4d6'; // shards left in the frame
    for (let i = 0; i < 12; i++) {
      const side = i % 4, t = rand(0, 1);
      const px = side < 2 ? x + t * w : side === 2 ? x : x + w, py = side >= 2 ? y + t * h : side ? y + h : y;
      g.beginPath(); g.moveTo(px - (side < 2 ? 9 : 0), py - (side >= 2 ? 9 : 0)); g.lineTo(px + (side < 2 ? 9 : 0), py + (side >= 2 ? 9 : 0));
      g.lineTo(px + (side === 2 ? rand(6, 22) : side === 3 ? -rand(6, 22) : 0), py + (side === 0 ? rand(8, 30) : side === 1 ? -rand(8, 30) : 0)); g.fill();
    }
  };
  for (const broken of [false, true]) {
    const y0 = broken ? 256 : 0;
    g.save(); g.translate(0, y0);
    g.fillStyle = '#c9d2d8'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3; i++) pane(i * 85 + 4, 6, 80, 196, broken);
    g.fillStyle = '#5b6a74'; g.fillRect(0, 206, 256, 50);
    wall(256, 'brick', '#b4684b');
    if (!assets) {
      g.fillStyle = 'rgba(60,30,20,.35)';
      for (let y = 0; y < 256; y += 16) { g.fillRect(256, y, 256, 2); for (let x = (y / 16) % 2 * 16; x < 256; x += 32) g.fillRect(256 + x, y, 2, 16); }
    }
    wall(512, 'concrete', '#d8cfbd');
    wall(768, 'concrete', '#b9b9b6');
    wall(1024, 'wood', '#b58a5c');
    if (!assets) { g.fillStyle = 'rgba(70,40,15,.45)'; for (let y = 0; y < 256; y += 22) g.fillRect(1024, y, 256, 3); }
    for (const x0 of [256, 512, 1024]) for (const dx of [24, 150]) {
      g.fillStyle = '#eee9df'; g.fillRect(x0 + dx - 6, 44, 94, 156);
      pane(x0 + dx, 50, 82, 144, broken);
      g.fillStyle = '#eee9df'; g.fillRect(x0 + dx + 39, 50, 4, 144); g.fillRect(x0 + dx, 108, 82, 4);
    }
    // continuous bands of glass between concrete spandrels
    wall(1280, 'concrete', '#cfc9bd');
    for (let i = 0; i < 4; i++) pane(1280 + i * 64 + 2, 62, 60, 132, broken);
    g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(1280, 196, 256, 7);
    noise(1280, 0, 1500, 0.07);
    // cut limestone with pilasters, tall arched windows and a cornice
    const X = 1536;
    g.fillStyle = '#e6ded0'; g.fillRect(X, 0, 256, 256);
    g.fillStyle = 'rgba(90,78,60,.22)';
    for (let y = 0; y < 256; y += 32) { g.fillRect(X, y, 256, 2); for (let x = (y / 32) % 2 * 32; x < 256; x += 64) g.fillRect(X + x, y, 2, 32); }
    for (const x of [0, 118, 236]) { // pilasters
      g.fillStyle = '#f1ebdf'; g.fillRect(X + x, 24, 20, 232); g.fillRect(X + x - (x ? 4 : 0), 24, x && x < 236 ? 28 : 24, 12);
      g.fillStyle = 'rgba(70,60,45,.3)'; g.fillRect(X + x + 6, 40, 3, 212); g.fillRect(X + x + 13, 40, 3, 212);
    }
    for (const dx of [40, 156]) {
      g.fillStyle = '#cfc4ae'; g.beginPath(); g.arc(X + dx + 30, 92, 40, Math.PI, 0); g.fill(); g.fillRect(X + dx - 10, 90, 80, 132);
      pane(X + dx, 92, 60, 124, broken);
      g.save(); g.beginPath(); g.arc(X + dx + 30, 92, 30, Math.PI, 0); g.clip(); pane(X + dx, 62, 60, 30, broken); g.restore();
      g.fillStyle = '#d9d0bd'; g.fillRect(X + dx + 28, 66, 4, 150); g.fillRect(X + dx, 92, 60, 4); g.fillRect(X + dx, 154, 60, 4);
      g.fillStyle = '#f1ebdf'; g.fillRect(X + dx - 12, 216, 84, 10); g.fillRect(X + dx + 22, 44, 16, 20); // sill and keystone
    }
    g.fillStyle = '#f4efe4'; g.fillRect(X, 0, 256, 18); g.fillStyle = 'rgba(50,42,30,.45)'; g.fillRect(X, 18, 256, 8);
    for (let x = 4; x < 256; x += 22) g.fillRect(X + x, 14, 10, 8);
    noise(X, 0, 2600, 0.07);
    if (broken) for (const x0 of [256, 512, 1024]) for (let i = 0; i < 40; i++) {
      g.fillStyle = 'rgba(25,18,14,.75)'; g.beginPath(); g.arc(x0 + rand(8, 248), rand(8, 248), rand(2, 7), 0, 7); g.fill();
    }
    noise(256, 0, 1500, 0.08); noise(512, 0, 1500, 0.07); noise(768, 0, 3000, 0.1); noise(1024, 0, 1200, 0.07);
    g.restore();
  }
  // grime toward the base of every storey and soft shadow under sills
  for (const y0 of [0, 256]) {
    const gr = g.createLinearGradient(0, y0, 0, y0 + 256);
    gr.addColorStop(0, 'rgba(0,0,0,.18)'); gr.addColorStop(0.15, 'rgba(0,0,0,0)'); gr.addColorStop(0.75, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(30,24,18,.28)');
    g.fillStyle = gr; g.fillRect(256, y0, 256 * 6, 256);
  }
  const map = new THREE.CanvasTexture(c), orm = new THREE.CanvasTexture(rm);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = orm.anisotropy = assets ? 16 : 8;
  const normal = assets ? new THREE.CanvasTexture(nm) : null;
  if (normal) normal.anisotropy = 16;
  return { map, orm, normal };
}
// Tiling surface detail for streets and ground, drawn once
function surface(base, grain, draw, metres) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) { g.fillStyle = Math.random() < 0.5 ? `rgba(0,0,0,${grain})` : `rgba(255,255,255,${grain * 0.7})`; const r = rand(1, 3.5); g.fillRect(rand(0, 512), rand(0, 512), r, r); }
  for (let i = 0; i < 40; i++) { const x = rand(0, 512), y = rand(0, 512), r = rand(20, 90), gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},.07)`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  draw?.(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.setScalar(1 / metres);
  return t;
}
const uvRange = style => [(style + 0.012) / STYLES, (style + 0.988) / STYLES];

// Repeatable choices, so the tiers of one building match
const seeded = n => () => (n = (n * 16807 + 11) % 2147483647) / 2147483647;
const cssColor = v => { const t = v?.toLowerCase(); return t && (/^#([0-9a-f]{3}){1,2}$/.test(t) || Object.hasOwn(THREE.Color.NAMES, t)) ? new THREE.Color().setStyle(t) : null; };

// Facade and structure from whatever is known: landmark list, map tags, then height and use.
// Small houses are timber, towers are steel framed, the rest brick or concrete.
function classify(src, h, footprint, chance) {
  const known = landmark(src.n), m = src.m || '';
  if (!known && (/wood|timber/.test(m) || (h < 13 && (/^(house|detached|semidetached_house|shed|garage|garages|cabin|hut|kiosk)$/.test(src.t) || (footprint < 140 && chance() < 0.6)))))
    return { mat: 'wood', style: WOOD_SIDING };
  const heritage = /church|cathedral|chapel|townhall|government|museum|train_station|synagogue/.test(src.t);
  const style = known ? known.style
    : /brick/.test(m) ? 1 : /glass|metal|steel/.test(m) ? 0 : /stone|marble|granite|masonry/.test(m) ? 2 : /concrete/.test(m) ? (h > 30 ? 5 : 3)
    : heritage ? 2
    : h > 45 || /office|commercial|hotel/.test(src.t) ? (chance() < 0.62 ? 0 : chance() < 0.6 ? 5 : 2)
    : h < 16 && chance() < 0.6 ? 1 : 2;
  // named masonry and civic buildings get the classical stone front
  if (style === 2 && (known || heritage || /stone|marble|granite|masonry/.test(m))) return { mat: h > 60 ? 'steel' : 'concrete', style: CLASSICAL, known };
  return { mat: style === 0 || h > 60 ? 'steel' : style === 1 ? 'brick' : 'concrete', style, known };
}

// Small waves, as a tiling normal map built from a few sine trains
function rippleTexture() {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N);
  const waves = [[3, 1], [1, 4], [5, -3], [-7, 2], [8, 9], [-11, 6]];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let dx = 0, dy = 0;
    for (const [a, b] of waves) { const k = Math.cos((a * x + b * y) / N * Math.PI * 2) / Math.hypot(a, b); dx += a * k; dy += b * k; }
    img.data.set([128 + dx * 16, 128 + dy * 16, 255, 255], (y * N + x) * 4);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.setScalar(1 / 22);
  return t;
}

export class World {
  constructor(scene, data, fx, assets, roads) {
    this.scene = scene; this.fx = fx; this.data = data; this.assets = assets; this.roads = roads;
    this.grid = new Grid(25);
    this.buildings = []; this.collapsing = []; this.slabsFalling = []; this.levelled = 0; this.panelsBroken = 0;
    const atlas = facadeAtlas(this.assets);
    this.mat = new THREE.MeshStandardMaterial({ map: atlas.map, roughnessMap: atlas.orm, metalnessMap: atlas.orm, roughness: 1, metalness: 1, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5 });
    if (atlas.normal) this.mat.normalMap = atlas.normal;
    // Back faces are the inside of a gutted building, so draw them dim.
    this.mat.onBeforeCompile = s => {
      s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n if(!gl_FrontFacing) gl_FragColor.rgb *= 0.35;');
    };
    this.buildGround();
    this.buildBuildings();
    this.buildTower();
    this.buildColumns();
    this.bridges = new Bridges(scene, data, fx, roads, (x, z) => !!this.buildingAt(x, z));
    this.buildTrees();
    this.props = new Props(scene, this, fx);
  }

  flat(rings, color, y, order) {
    const pos = [], idx = [];
    for (const r of rings) {
      if (r.length < 3) continue;
      const base = pos.length / 3;
      for (const [x, z] of r) pos.push(x, y, z);
      for (const f of THREE.ShapeUtils.triangulateShape(r.map(p => new THREE.Vector2(p[0], p[1])), [])) {
        const [a, b, c] = f;
        const cr = (r[b][0] - r[a][0]) * (r[c][1] - r[a][1]) - (r[b][1] - r[a][1]) * (r[c][0] - r[a][0]);
        idx.push(base + a, base + (cr < 0 ? b : c), base + (cr < 0 ? c : b));
      }
    }
    this.layer(pos, idx, color, order);
  }
  ribbons(lines, widthOf, color, y, order) {
    const pos = [], idx = [];
    for (const l of lines) {
      const w = widthOf(l) / 2;
      const pts = l.p || l;
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
        const len = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / len, uz = (bz - az) / len;
        const e = w * 0.6; // overlap segments to hide joint gaps
        const n = pos.length / 3;
        pos.push(ax - ux * e - uz * w, y, az - uz * e + ux * w, ax - ux * e + uz * w, y, az - uz * e - ux * w,
          bx + ux * e + uz * w, y, bz + uz * e - ux * w, bx + ux * e - uz * w, y, bz + uz * e + ux * w);
        idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
      }
    }
    this.layer(pos, idx, color, order);
  }
  layer(pos, idx, style, order) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    // world-space texture coordinates (metres)
    const uv = new Float32Array(pos.length / 3 * 2);
    for (let i = 0; i < uv.length / 2; i++) { uv[i * 2] = pos[i * 3]; uv[i * 2 + 1] = pos[i * 3 + 2]; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, ...style, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -order, polygonOffsetUnits: -order * 4 }));
    m.receiveShadow = true;
    this.scene.add(m);
  }

  // Painted stripes across the road where streets meet
  crosswalks(streets, width) {
    const ends = new Map();
    for (const r of streets) r.p.forEach(([x, z], i) => {
      const k = x + ',' + z;
      if (!ends.has(k)) ends.set(k, []);
      for (const j of [i - 1, i + 1]) if (r.p[j]) ends.get(k).push({ x, z, to: r.p[j], w: width(r), name: r.n });
    });
    const stripes = [];
    for (const list of ends.values()) {
      if (list.length < 3 || new Set(list.map(a => a.name)).size < 2) continue;
      for (const a of list) {
        const len = Math.hypot(a.to[0] - a.x, a.to[1] - a.z);
        if (len < 14) continue;
        const ux = (a.to[0] - a.x) / len, uz = (a.to[1] - a.z) / len, d = Math.max(...list.map(b => b.w)) / 2 + 2.5;
        for (let o = -a.w / 2 + 0.6; o < a.w / 2 - 0.3; o += 1.2) {
          const x = a.x + ux * d - uz * o, z = a.z + uz * d + ux * o;
          stripes.push([[x - ux * 1.4, z - uz * 1.4], [x + ux * 1.4, z + uz * 1.4]]);
        }
      }
    }
    this.ribbons(stripes, () => 0.55, { color: 0xc9c9c4 }, 0.13, 8);
  }
  dashes(lines, offset) {
    const out = [];
    for (const r of lines) for (let i = 1; i < r.p.length; i++) {
      const [ax, az] = r.p[i - 1], [bx, bz] = r.p[i], len = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / len, uz = (bz - az) / len;
      for (let s = 3; s < len - 5; s += 9) for (const side of [-offset, offset])
        out.push([[ax + ux * s - uz * side, az + uz * s + ux * side], [ax + ux * (s + 3) - uz * side, az + uz * (s + 3) + ux * side]]);
    }
    return out;
  }

  buildGround() {
    const d = this.data;
    const slabs = g => { g.strokeStyle = 'rgba(40,36,32,.35)'; g.lineWidth = 3; for (let i = 0; i <= 512; i += 128) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.moveTo(0, i); g.lineTo(512, i); g.stroke(); } };
    const A = this.assets;
    const photo = (name, metres, extra) => {
      const map = A[name].color.clone(), normalMap = A[name].normal.clone();
      for (const t of [map, normalMap]) { t.repeat.setScalar(1 / metres); t.needsUpdate = true; }
      return { map, normalMap, ...extra };
    };
    const asphalt = A ? photo('asphalt', 7, { roughness: 0.82, color: 0xffffff }) : { map: surface('#46484a', 0.22, null, 14), roughness: 0.88 };
    const walk = A ? photo('pavement', 4, { roughness: 0.9 }) : { map: surface('#a5a29b', 0.14, slabs, 6) };
    const grass = A ? photo('grass', 5, { roughness: 1 }) : { map: surface('#56682f', 0.3, null, 9), roughness: 1 };
    const pavement = A ? photo('pavement', 7, { roughness: 0.95, color: 0xe0dcd4 }) : { map: surface('#827f79', 0.18, slabs, 12), roughness: 0.96 };
    const water = { color: 0x1d3c4e, roughness: 0.08, metalness: 0.75 };
    if (A) this.ripples = water.normalMap = rippleTexture();
    const plane = new THREE.PlaneGeometry(5000, 5000);
    // the plane's own coordinates run 0..1, so convert the per-metre repeat
    for (const t of [pavement.map, pavement.normalMap]) t?.repeat.multiplyScalar(5000);
    const ground = new THREE.Mesh(plane, new THREE.MeshStandardMaterial(pavement));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; this.scene.add(ground);
    this.water = d.water;
    this.flat(d.parks, grass, 0.02, 1);
    this.flat(this.water, water, 0.04, 2);
    const foot = r => r.k === 'footway' || r.k === 'pedestrian';
    const ground2 = d.roads.filter(r => !isElevated(r)), streets = ground2.filter(r => !foot(r)), through = streets.filter(r => r.k !== 'service');
    this.ribbons(ground2.filter(foot), roadWidth, walk, 0.05, 3);
    this.ribbons(through, r => roadWidth(r) + 5.4, { color: 0xc6c2ba }, 0.055, 4); // curb stone
    this.ribbons(through, r => roadWidth(r) + 5, walk, 0.06, 5);
    this.ribbons(through, r => roadWidth(r) + 0.5, { color: 0x77756f }, 0.07, 6); // gutter
    this.ribbons(streets, roadWidth, asphalt, 0.08, 7);
    const major = streets.filter(r => /primary|secondary|tertiary|trunk|motorway/.test(r.k));
    this.ribbons(major.filter(r => !r.o), () => 0.35, { color: 0xb08d2e, roughness: 0.8 }, 0.1, 8);
    this.ribbons(this.dashes(major.filter(r => !r.o && roadWidth(r) >= 11), 3.4), () => 0.14, { color: 0xb9b9b4 }, 0.11, 8);
    this.ribbons(this.dashes(major.filter(r => r.o && roadWidth(r) >= 8), 1.7), () => 0.14, { color: 0xb9b9b4 }, 0.11, 8);
    this.crosswalks(through, roadWidth);
    this.stopLines();
    this.ribbons(d.rails, () => 1.5, { color: 0x5c5a57, roughness: 0.6, metalness: 0.4 }, 0.12, 9);
  }

  stopLines() {
    const lines = [];
    for (const s of this.roads.signals) for (const out of s.node.any) {
      if (out.len < 12) continue;
      const d = Math.max(5, out.width * 0.6) + 0.4, w = out.width / 2 - 0.4;
      // traffic arrives against this edge, on its right-hand side (our left)
      const x = s.node.x + out.dx * d, z = s.node.z + out.dz * d;
      lines.push([[x + out.dz * 0.3, z - out.dx * 0.3], [x + out.dz * w, z - out.dx * w]]);
    }
    this.ribbons(lines, () => 0.4, { color: 0xc9c9c4 }, 0.13, 8);
  }

  buildBuildings() {
    const chunks = new Map();
    for (const src of this.data.buildings) {
      if (src.n === 'CN Tower') continue; // modelled separately
      let p = src.p;
      if (signedArea(p) < 0) p = [...p].reverse();
      const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cz = p.reduce((s, q) => s + q[1], 0) / p.length;
      const base = Math.min(src.b || 0, src.h - 1), h = src.h;
      // pitched and domed roofs sit on top of the walls
      let rise = 0;
      if (src.r && !src.holes) {
        const wide = Math.min(Math.max(...p.map(q => q[0])) - Math.min(...p.map(q => q[0])), Math.max(...p.map(q => q[1])) - Math.min(...p.map(q => q[1])));
        rise = Math.min(src.rh ?? (src.r === 'dome' ? wide * 0.3 : Math.min(4, wide * 0.25)), (h - base) * 0.6);
      }
      const wallTop = h - rise;
      const floors = Math.max(1, Math.round((wallTop - base) / FLOOR_H)), fh = (wallTop - base) / floors;
      const edges = []; let segs = 0;
      const holes = (src.holes || []).map(h => signedArea(h) > 0 ? [...h].reverse() : h);
      for (const ring of [p, ...holes]) for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 0.1) continue;
        const n = Math.max(1, Math.round(len / PANEL_W));
        edges.push({ a, b, n, first: segs, nx: (b[1] - a[1]) / len, nz: -(b[0] - a[0]) / len, len });
        segs += n;
      }
      const chance = seeded(src.g ? src.g * 7919 : Math.abs(Math.round(cx * 131 + cz * 17)) + 1);
      chance(); chance();
      const { mat, style, known } = classify(src, src.gh || h, Math.abs(signedArea(p)), chance);
      const tones = style === WOOD_SIDING ? [0xffffff, 0xd8e4d0, 0xcfd8e6, 0xf0d0b0] : style === 0 ? [0xffffff, 0xbcd8e8, 0x9fc4b8, 0x8c98a8, 0xd8c7a0]
        : style === 1 ? [0xffffff, 0xd9a08a, 0xc9b49a] : [0xffffff, 0xe6ded0, 0xc4c4c4, 0xd6c3a5];
      const mapped = cssColor(src.c);
      // textures carry their own colour, so a mapped colour is softened toward white
      const tint = known ? new THREE.Color(known.color) : mapped ? mapped.lerp(new THREE.Color(0xffffff), 0.25) : new THREE.Color(tones[Math.floor(chance() * tones.length)]);
      const roofTint = cssColor(src.rc) || (known?.roof ? new THREE.Color(known.roof) : null);
      const b = { p, holes, cx, cz, h: wallTop, rise, roof: src.r, roofTint, base, floors, fh, edges, segs, style, mat, tint, name: src.n, dead: false,
        hp: new Float32Array(segs * floors).fill(MATERIALS[mat].hp), glazed: new Uint8Array(segs * floors).fill(1),
        x0: Math.min(...p.map(q => q[0])), x1: Math.max(...p.map(q => q[0])),
        z0: Math.min(...p.map(q => q[1])), z1: Math.max(...p.map(q => q[1])) };
      this.buildings.push(b);
      this.grid.insert(b, b.x0, b.z0, b.x1, b.z1);
      const k = `${Math.floor(cx / CHUNK)},${Math.floor(cz / CHUNK)}`;
      if (!chunks.has(k)) chunks.set(k, []);
      chunks.get(k).push(b);
    }
    for (const list of chunks.values()) this.buildChunk(list);
    const stadium = this.buildings.filter(b => b.name === 'Rogers Centre').sort((a, b) => b.segs - a.segs)[0];
    if (stadium) this.addDome(stadium);
  }

  buildChunk(list) {
    const pos = [], nrm = [], uv = [], colr = [], idx = [];
    const vert = (x, y, z, nx, ny, nz, u, v, c, s = 1) => { pos.push(x, y, z); nrm.push(nx, ny, nz); uv.push(u, v); colr.push(c.r * s, c.g * s, c.b * s); };
    for (const b of list) {
      b.wallStart = pos.length / 3;
      const [u0, u1] = uvRange(b.style);
      for (let f = 0; f < b.floors; f++) {
        const y0 = b.base + f * b.fh, y1 = y0 + b.fh;
        for (const e of b.edges) for (let s = 0; s < e.n; s++) {
          const t0 = s / e.n, t1 = (s + 1) / e.n, n = pos.length / 3;
          const ax = e.a[0] + (e.b[0] - e.a[0]) * t0, az = e.a[1] + (e.b[1] - e.a[1]) * t0;
          const bx = e.a[0] + (e.b[0] - e.a[0]) * t1, bz = e.a[1] + (e.b[1] - e.a[1]) * t1;
          const shade = f === 0 ? 0.7 : 1;
          // v 0.5..1 is the intact row of the atlas
          vert(ax, y0, az, e.nx, 0, e.nz, u0, 0.5, b.tint, shade); vert(bx, y0, bz, e.nx, 0, e.nz, u1, 0.5, b.tint, shade);
          vert(bx, y1, bz, e.nx, 0, e.nz, u1, 1, b.tint, shade); vert(ax, y1, az, e.nx, 0, e.nz, u0, 1, b.tint, shade);
          idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
        }
      }
      // floor slabs (seen once walls break) and the roof
      const contour = b.p.map(q => new THREE.Vector2(q[0], q[1])), inner = b.holes.map(h => h.map(q => new THREE.Vector2(q[0], q[1])));
      const tris = THREE.ShapeUtils.triangulateShape(contour, inner);
      const ring = [contour, ...inner].flat().map(v => [v.x, v.y]);
      const roofCol = b.roofTint || new THREE.Color(pick(b.rise ? [0x4c4f54, 0x5d4a40, 0x6b6e72] : [0x777a7d, 0x9a9690, 0x5f6266, 0x8a7f72]));
      const slabCol = new THREE.Color(0x8c867c);
      b.slabs = [];
      for (let f = 0; f < b.floors; f++) {
        const y = b.base + (f + 1) * b.fh - (f === b.floors - 1 ? 0 : 0.15), n = pos.length / 3;
        for (const [x, z] of ring) vert(x, y, z, 0, 1, 0, 3.5 / STYLES, 0.75, f === b.floors - 1 ? roofCol : slabCol);
        for (const [i, j, k] of tris) {
          const cr = (ring[j][0] - ring[i][0]) * (ring[k][1] - ring[i][1]) - (ring[j][1] - ring[i][1]) * (ring[k][0] - ring[i][0]);
          idx.push(n + i, n + (cr < 0 ? j : k), n + (cr < 0 ? k : j));
        }
        const slab = { start: n, count: ring.length, tris, gone: false };
        if (f === b.floors - 1 && b.rise) this.pitchedRoof(b, slab, vert, idx, () => pos.length / 3, roofCol);
        b.slabs.push(slab);
      }
      b.vertEnd = pos.length / 3;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.mat);
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
    for (const b of list) b.geo = g;
  }

  // Roof faces are stored with the top floor slab, so they fall and vanish with it.
  pitchedRoof(b, slab, vert, idx, count, color) {
    const p = b.p, n = p.length, y = b.h, top = b.h + b.rise, faces = [];
    const at = (q, h) => [q[0], h, q[1]];
    if (b.roof === 'dome' || b.roof === 'onion') {
      const RINGS = 5;
      const ring = k => { const t = k / RINGS * Math.PI / 2, s = Math.cos(t); return p.map(q => [b.cx + (q[0] - b.cx) * s, y + Math.sin(t) * b.rise, b.cz + (q[1] - b.cz) * s]); };
      for (let k = 0; k < RINGS; k++) {
        const lo = ring(k), hi = ring(k + 1);
        for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push(k === RINGS - 1 ? [lo[i], lo[j], [b.cx, top, b.cz]] : [lo[i], lo[j], hi[j], hi[i]]); }
      }
    } else if (/gabled|hipped|half-hipped|mansard|gambrel|round|saltbox/.test(b.roof)) {
      // a ridge along the longest wall
      let long = [1, 0], best = 0;
      p.forEach((q, i) => { const r = p[(i + 1) % n], d = Math.hypot(r[0] - q[0], r[1] - q[1]); if (d > best) { best = d; long = [(r[0] - q[0]) / d, (r[1] - q[1]) / d]; } });
      const along = p.map(q => (q[0] - b.cx) * long[0] + (q[1] - b.cz) * long[1]), across = p.map(q => Math.abs((q[0] - b.cx) * long[1] - (q[1] - b.cz) * long[0]));
      const half = Math.max(...along.map(Math.abs)), reach = Math.max(0, half - (b.roof === 'gabled' ? 0 : Math.max(...across)));
      const ridge = p.map((q, i) => { const t = clamp(along[i], -reach, reach); return [b.cx + long[0] * t, top, b.cz + long[1] * t]; });
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push([at(p[i], y), at(p[j], y), ridge[j], ridge[i]]); }
    } else for (let i = 0; i < n; i++) faces.push([at(p[i], y), at(p[(i + 1) % n], y), [b.cx, top, b.cz]]);
    for (const f of faces) {
      const u = new THREE.Vector3(...f[1]).sub(new THREE.Vector3(...f[0])), v = new THREE.Vector3(...f[f.length - 1]).sub(new THREE.Vector3(...f[0]));
      const m = u.cross(v).normalize();
      if (m.y < 0) { m.negate(); f.reverse(); } // faces must wind upward
      const first = count();
      for (const [x, h, z] of f) vert(x, h, z, m.x, m.y, m.z, 3.5 / STYLES, 0.75, color);
      const rel = first - slab.start;
      for (let k = 1; k < f.length - 1; k++) { idx.push(first, first + k, first + k + 1); slab.tris.push([rel, rel + k, rel + k + 1]); }
      slab.count += f.length;
    }
  }

  addDome(b) {
    const parts = this.buildings.filter(o => o.name === 'Rogers Centre');
    const cx = parts.reduce((s, o) => s + o.cx, 0) / parts.length, cz = parts.reduce((s, o) => s + o.cz, 0) / parts.length;
    const r = 95;
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xe8e8e4 }));
    this.dome.scale.y = 0.38; this.dome.position.set(cx, 30, cz); this.dome.castShadow = true;
    this.scene.add(this.dome);
    this.domeInfo = { x: cx, z: cz, r, owner: b };
  }

  buildTower() {
    const src = this.data.buildings.find(b => b.n === 'CN Tower');
    if (!src) return;
    const x = src.p.reduce((s, q) => s + q[0], 0) / src.p.length, z = src.p.reduce((s, q) => s + q[1], 0) / src.p.length;
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const concrete = new THREE.MeshLambertMaterial({ color: 0xc3bfb5 }), dark = new THREE.MeshLambertMaterial({ color: 0x35424f }), red = new THREE.MeshLambertMaterial({ color: 0xb23a32 });
    const cyl = (rt, rb, h, y, m, seg = 24) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); c.position.y = y + h / 2; c.castShadow = true; g.add(c); };
    cyl(7, 13, 335, 0, concrete, 6);
    for (let i = 0; i < 3; i++) { // the three buttress fins
      const fin = new THREE.Mesh(new THREE.CylinderGeometry(1, 2.5, 335, 4), concrete);
      const a = i * Math.PI * 2 / 3;
      fin.position.set(Math.cos(a) * 13, 167, Math.sin(a) * 13);
      fin.rotation.z = Math.cos(a) * 0.026; fin.rotation.x = -Math.sin(a) * 0.026; g.add(fin);
    }
    cyl(25, 11, 8, 330, concrete); cyl(27, 25, 5, 338, red); cyl(23, 27, 10, 343, dark); cyl(14, 23, 8, 353, concrete);
    cyl(5, 6, 85, 361, concrete, 8); cyl(9, 8, 10, 443, dark); cyl(1.2, 3, 60, 453, concrete, 8); cyl(0.4, 1, 40, 513, red, 6);
    this.scene.add(g);
    this.tower = { g, x, z, r: 14, sectors: new Array(SECTORS).fill(SECTOR_HP), falling: 0, dead: false };
  }

  // Colonnades: free-standing stone columns
  buildColumns() {
    const list = this.data.columns || [];
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.85, 1, 1, 16).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xcbc0a6, roughness: 0.85 }), list.length);
    const o = new THREE.Object3D();
    list.forEach(([x, z, r, h, base], i) => { o.position.set(x, base, z); o.scale.set(r, h - base, r); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.columns = { list: list.map(([x, z, r, h, base]) => ({ x, z, r, h, base, dead: false })), mesh };
  }
  damageColumns({ x, y, z }, { radius, pen }) {
    const c = this.columns;
    if (!c || pen < 3) return;
    c.list.forEach((p, i) => {
      if (p.dead || Math.hypot(p.x - x, p.z - z) > radius * 0.7 + p.r || y > p.h + radius) return;
      p.dead = true;
      c.mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0)); c.mesh.instanceMatrix.needsUpdate = true;
      for (let k = 0; k < 9; k++) this.fx.rubble.add(p.x + rand(-1, 1), rand(p.base, p.h), p.z + rand(-1, 1), p.r * rand(0.6, 1.6), rand(0.4, 1.4), p.r * rand(0.6, 1.6), 0xb9ae95, rand(-5, 5), rand(-1, 4), rand(-5, 5));
      this.fx.dust(p.x, p.h / 2, p.z, 3, 3);
    });
  }

  buildTrees() {
    const spots = [], mapped = this.data.trees || [];
    const clear = (x, z) => !this.roads.onRoad(x, z, 0.9) && !this.buildingAt(x, z) && !this.isWater(x, z);
    const plant = (x, z, s) => { if (spots.length < 3200 && clear(x, z)) spots.push({ x, z, s, dead: false }); };
    const stride = Math.max(1, mapped.length / 2800);
    for (let i = 0; i < mapped.length; i += stride) plant(...mapped[Math.floor(i)], rand(0.7, 1.15));
    // parks with no individually mapped trees get a light scatter
    for (const p of this.data.parks) {
      const xs = p.map(q => q[0]), zs = p.map(q => q[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      if (mapped.filter(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1).length > 2) continue;
      const n = Math.min(30, (x1 - x0) * (z1 - z0) / 260);
      for (let i = 0; i < n; i++) { const x = rand(x0, x1), z = rand(z0, z1); if (inPoly(x, z, p)) plant(x, z, rand(0.7, 1.2)); }
    }
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.34, 3.6, 7).translate(0, 1.8, 0), new THREE.MeshStandardMaterial({ color: 0x4a382a, roughness: 1 }), spots.length);
    // a crown of many small leaf clusters reads far better than one solid ball
    const leaf = new THREE.OctahedronGeometry(1.15), parts = [];
    for (let i = 0; i < 26; i++) {
      const u = rand(-1, 1), a = rand(0, Math.PI * 2), r = Math.cbrt(Math.random()), q = Math.sqrt(1 - u * u);
      parts.push(leaf.clone().rotateX(rand(0, 6)).rotateY(rand(0, 6)).scale(rand(0.4, 0.8), rand(0.2, 0.45), rand(0.4, 0.8)).translate(Math.cos(a) * q * r * 2.5, 4.9 + u * r * 2, Math.sin(a) * q * r * 2.5));
    }
    const foliage = new THREE.BufferGeometry(), pos = [];
    for (const p of parts) pos.push(...p.attributes.position.array);
    foliage.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    foliage.computeVertexNormals();
    const crown = new THREE.InstancedMesh(foliage, new THREE.MeshStandardMaterial({ color: 0x4c6630, roughness: 1, side: THREE.DoubleSide }), spots.length);
    const o = new THREE.Object3D(), tint = new THREE.Color();
    spots.forEach((t, i) => { o.position.set(t.x, 0, t.z); o.scale.setScalar(t.s); o.rotation.y = rand(0, 6); o.updateMatrix(); trunk.setMatrixAt(i, o.matrix); crown.setMatrixAt(i, o.matrix); crown.setColorAt(i, tint.setHSL(0, 0, rand(0.55, 1))); });
    crown.castShadow = trunk.castShadow = true;
    this.scene.add(trunk, crown);
    this.trees = { spots, trunk, crown };
  }

  buildingAt(x, z, y = null) {
    for (const b of this.grid.query(x, z, x, z))
      if (!b.dead && (y === null || (y < b.h && y >= b.base)) && contains(b, x, z)) return b;
    return null;
  }
  isWater(x, z) { return this.water.some(w => inPoly(x, z, w)); }

  // Push a circle at height y out of standing walls. Returns the wall hit, if any.
  collide(pos, radius, y = 1) {
    let hit = null;
    for (const b of this.grid.query(pos.x - radius, pos.z - radius, pos.x + radius, pos.z + radius)) {
      if (b.dead || y > b.h || y < b.base - 2) continue;
      const floor = clamp(Math.floor((y - b.base) / b.fh), 0, b.floors - 1);
      for (const e of b.edges) {
        const [qx, qz] = closest(pos.x, pos.z, e.a, e.b);
        let dx = pos.x - qx, dz = pos.z - qz;
        const d = Math.hypot(dx, dz);
        const inside = dx * e.nx + dz * e.nz < 0;
        if (d >= radius || (inside && d > 1.5)) continue;
        const s = clamp(Math.floor(Math.hypot(qx - e.a[0], qz - e.a[1]) / e.len * e.n), 0, e.n - 1);
        if (!b.hp[floor * b.segs + e.first + s]) continue; // drive through breached walls
        if (inside || d < 1e-3) { dx = e.nx; dz = e.nz; pos.x = qx + dx * radius; pos.z = qz + dz * radius; }
        else { pos.x = qx + dx / d * radius; pos.z = qz + dz / d * radius; }
        hit = { b, x: qx, z: qz };
      }
      if (b.frame) for (let i = 0; i < b.frame.supports.length; i++) {
        const c = b.frame.supports[i];
        if (c.kind === 'wall' || !standing(b, floor, i)) continue;
        const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx, dz), min = radius + (c.kind === 'core' ? c.len / 2 : c.r);
        if (d < min && d > 1e-3) { pos.x = c.x + dx / d * min; pos.z = c.z + dz / d * min; hit = { b, x: c.x, z: c.z }; }
      }
    }
    if (this.tower && !this.tower.dead && y < 340) {
      const dx = pos.x - this.tower.x, dz = pos.z - this.tower.z, d = Math.hypot(dx, dz), r = this.tower.r + radius;
      if (d < r) { pos.x = this.tower.x + dx / (d || 1) * r; pos.z = this.tower.z + dz / (d || 1) * r; hit = { x: pos.x, z: pos.z }; }
    }
    hit = this.bridges.collide(pos, radius, y) || hit;
    return hit;
  }

  // First solid thing along a ray: {t, point, b?}
  raycast(o, d, max) {
    let best = d.y < -1e-4 ? Math.min(max, -o.y / d.y) : max, hit = d.y < -1e-4 && best < max ? { ground: true } : null;
    const set = new Set();
    const horiz = Math.hypot(d.x, d.z) * max, steps = Math.ceil(horiz / 20) + 1;
    for (let i = 0; i <= steps; i++) {
      const t = max * i / steps, x = o.x + d.x * t, z = o.z + d.z * t;
      this.grid.query(x - 12, z - 12, x + 12, z + 12, set);
    }
    for (const b of set) {
      if (b.dead) continue;
      for (const e of b.edges) {
        const ex = e.b[0] - e.a[0], ez = e.b[1] - e.a[1], den = d.x * ez - d.z * ex;
        if (Math.abs(den) < 1e-9) continue;
        const wx = e.a[0] - o.x, wz = e.a[1] - o.z;
        const t = (wx * ez - wz * ex) / den, u = (wx * d.z - wz * d.x) / den;
        if (t <= 0 || t >= best || u < 0 || u > 1) continue;
        const y = o.y + d.y * t;
        if (y < b.base || y > b.h) continue;
        const f = Math.min(b.floors - 1, Math.floor((y - b.base) / b.fh));
        const n = Math.min(e.n - 1, Math.floor(u * e.n));
        if (!b.hp[f * b.segs + e.first + n]) continue;
        best = t; hit = { b, e, f, s: n };
      }
      const fr = b.frame, flat2 = d.x * d.x + d.z * d.z;
      if (fr && flat2 > 1e-6) for (let i = 0; i < fr.supports.length; i++) {
        const c = fr.supports[i];
        if (c.kind === 'wall') continue;
        const r = c.kind === 'core' ? c.len / 2 : c.r + 0.1, wx = o.x - c.x, wz = o.z - c.z;
        const half = wx * d.x + wz * d.z, disc = half * half - flat2 * (wx * wx + wz * wz - r * r);
        if (disc < 0) continue;
        const t = (-half - Math.sqrt(disc)) / flat2;
        if (t <= 0 || t >= best) continue;
        const y = o.y + d.y * t, f = Math.floor((y - b.base) / b.fh);
        if (y < b.base || y > b.h || f >= b.floors || !standing(b, f, i)) continue;
        best = t; hit = { b, col: i, f };
      }
      if (d.y < -1e-4) {
        const t = (b.h - o.y) / d.y;
        if (t > 0 && t < best && !b.slabs[b.floors - 1].gone && contains(b, o.x + d.x * t, o.z + d.z * t)) { best = t; hit = { b }; }
      }
    }
    for (const [obj, cy, ry] of [[this.tower, null, 0], [this.domeInfo, 30, 36]]) {
      if (!obj || obj.dead) continue;
      for (let t = 0; t < best; t += 3) {
        const x = o.x + d.x * t - obj.x, y = o.y + d.y * t, z = o.z + d.z * t - obj.z;
        const r = Math.hypot(x, z);
        const inside = cy === null ? y < 455 && (r < (y > 330 && y < 361 ? 26 : 13)) : (r / obj.r) ** 2 + ((y - cy) / ry) ** 2 < 1 && y >= cy;
        if (inside) { best = t; hit = { special: obj }; break; }
      }
    }
    const deck = this.bridges.raycast(o, d, best);
    if (deck) { best = deck.t; hit = { special: deck.special }; }
    return hit ? { ...hit, t: best, point: new THREE.Vector3(o.x + d.x * best, o.y + d.y * best, o.z + d.z * best) } : null;
  }

  // Columns, core, floor beams and furnishings, built when a building is first opened
  open(b) {
    if (b.frame || b.dead) return b.frame;
    b.frame = makeFrame(b);
    this.scene.add(furnish(b));
    return b.frame;
  }
  // Damage one column or core wall; true if that was the end of it
  hurtSupport(b, f, i, dmg) {
    const fr = b.frame, k = f * fr.supports.length + i, s = fr.supports[i];
    if (s.kind === 'wall' || !(fr.hp[k] > 0)) return false;
    if ((fr.hp[k] -= dmg) > 0) return false;
    buckle(b, f, i);
    const y = b.base + (f + 0.5) * b.fh, color = MATERIALS[b.mat].debris;
    for (let n = 0; n < 6; n++) this.fx.debris.add(s.x, y + rand(-1.5, 1.5), s.z, rand(0.15, 0.6), rand(0.15, 0.6), rand(0.15, 0.6), color, rand(-5, 5), rand(-1, 4), rand(-5, 5));
    this.fx.dust(s.x, y, s.z, 2.5, 1);
    this.panelsBroken++;
    return true;
  }
  // Can floor f still hold up what is above it?
  check(b, f) {
    if (b.dead || f >= b.floors || !b.frame) return false;
    const fail = stability(b, f);
    if (fail) this.collapse(b, f, null, fail.tip);
    return !!fail;
  }

  zero(geo, start, count) {
    const a = geo.attributes.position, x = a.getX(start), y = a.getY(start), z = a.getZ(start);
    for (let i = 1; i < count; i++) a.setXYZ(start + i, x, y, z);
    a.addUpdateRange(start * 3, count * 3); a.needsUpdate = true;
  }

  breakPanel(b, f, e, s, from, debris = 1) {
    const i = f * b.segs + e.first + s;
    if (!b.hp[i]) return;
    this.open(b);
    b.hp[i] = 0; this.panelsBroken++;
    // solid walls come away as slabs; curtain walls burst into glass
    if (debris && b.style !== 0) this.dropSlab(b, e, b.wallStart + i * 4, from);
    this.zero(b.geo, b.wallStart + i * 4, 4);
    const t = (s + 0.5) / e.n, x = e.a[0] + (e.b[0] - e.a[0]) * t, z = e.a[1] + (e.b[1] - e.a[1]) * t, y = b.base + (f + 0.5) * b.fh;
    this.shatter(b, f, e, s);
    const color = MATERIALS[b.mat].debris;
    if (debris && b.style === 0) for (let k = 0; k < 9; k++) this.fx.debris.add(x + rand(-2, 2), y + rand(-1.8, 1.8), z + rand(-2, 2), rand(0.15, 0.7), 0.04, rand(0.15, 0.7), MATERIALS.glass.debris, e.nx * rand(0, 6) + rand(-2, 2), rand(-1, 3), e.nz * rand(0, 6) + rand(-2, 2));
    let dx = e.nx, dz = e.nz;
    if (from) { const l = Math.hypot(x - from.x, z - from.z) || 1; dx = (dx + (x - from.x) / l) / 2; dz = (dz + (z - from.z) / l) / 2; }
    for (let k = 0; k < 4 * debris; k++)
      this.fx.debris.add(x + rand(-2, 2), y + rand(-1.5, 1.5), z + rand(-2, 2), rand(0.4, 1.8), rand(0.15, 0.5), rand(0.4, 1.5),
        k || b.mat === 'wood' ? color : 0x77736c, dx * rand(0, 7) + rand(-3, 3), rand(-2, 5), dz * rand(0, 7) + rand(-3, 3));
    if (Math.random() < 0.25) this.fx.dust(x, y, z, 3, 1);
  }

  // A whole wall section tipping out of the facade
  dropSlab(b, e, start, from) {
    if (this.slabsFalling.length >= 45) return;
    const src = b.geo.attributes, corners = [0, 1, 2, 3].map(k => new THREE.Vector3().fromBufferAttribute(src.position, start + k));
    const centre = corners.reduce((a, c) => a.addScaledVector(c, 0.25), new THREE.Vector3());
    const pos = [], nrm = [], uv = [], col = [], idx = [];
    for (const [depth, flip] of [[0, 1], [-0.28, -1]]) {
      const n = pos.length / 3;
      corners.forEach((c, k) => {
        pos.push(c.x - centre.x + e.nx * depth, c.y - centre.y, c.z - centre.z + e.nz * depth);
        nrm.push(e.nx * flip, 0, e.nz * flip); uv.push(src.uv.getX(start + k), src.uv.getY(start + k));
        col.push(src.color.getX(start + k), src.color.getY(start + k), src.color.getZ(start + k));
      });
      idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
    }
    for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; idx.push(k, j, j + 4, k, j + 4, k + 4); } // broken edges
    const g = new THREE.BufferGeometry();
    for (const [name, arr, size] of [['position', pos, 3], ['normal', nrm, 3], ['uv', uv, 2], ['color', col, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(arr, size));
    g.setIndex(idx);
    const mesh = new THREE.Mesh(g, this.mat); mesh.position.copy(centre); mesh.castShadow = true;
    this.scene.add(mesh);
    let dx = e.nx, dz = e.nz;
    if (from) { const l = Math.hypot(centre.x - from.x, centre.z - from.z) || 1; dx = (dx + (centre.x - from.x) / l) / 2; dz = (dz + (centre.z - from.z) / l) / 2; }
    this.slabsFalling.push({ mesh, mat: b.mat, v: new THREE.Vector3(dx * rand(1, 5), rand(-1, 2), dz * rand(1, 5)),
      axis: new THREE.Vector3(e.nz, 0, -e.nx).normalize(), turn: rand(1.2, 3.5), twist: rand(-1.5, 1.5), half: b.fh / 2 });
  }
  updateSlabs(dt) {
    for (const p of this.slabsFalling) {
      p.v.y -= 16 * dt;
      p.mesh.position.addScaledVector(p.v, dt);
      p.mesh.rotateOnWorldAxis(p.axis, p.turn * dt); p.mesh.rotation.y += p.twist * dt * 0.3;
      const { x, y, z } = p.mesh.position;
      if (y > p.half * 0.6) continue;
      // it smashes where it lands
      p.done = true; this.scene.remove(p.mesh); p.mesh.geometry.dispose();
      const color = MATERIALS[p.mat].debris;
      for (let k = 0; k < 7; k++) this.fx.rubble.add(x + rand(-2, 2), rand(0.2, 1.2), z + rand(-2, 2), rand(0.4, 1.5), rand(0.15, 0.6), rand(0.4, 1.4), color, p.v.x * rand(0, 1) + rand(-4, 4), rand(1, 6), p.v.z * rand(0, 1) + rand(-4, 4));
      this.fx.dust(x, 0.8, z, 3, 2);
    }
    this.slabsFalling = this.slabsFalling.filter(p => !p.done);
  }

  // Knock the windows out of one wall section, leaving its structure standing.
  shatter(b, f, e, s) {
    const i = f * b.segs + e.first + s;
    if (!b.glazed[i]) return;
    this.open(b);
    b.glazed[i] = 0;
    this.onGlass?.(e.a[0], e.a[1]);
    const uv = b.geo.attributes.uv, start = b.wallStart + i * 4;
    for (let k = 0; k < 4; k++) uv.setY(start + k, uv.getY(start + k) - 0.5);
    uv.addUpdateRange(start * 2, 8); uv.needsUpdate = true;
    if (Math.random() < 0.5) {
      const t = (s + 0.5) / e.n, x = e.a[0] + (e.b[0] - e.a[0]) * t, z = e.a[1] + (e.b[1] - e.a[1]) * t, y = b.base + (f + 0.5) * b.fh;
      for (let k = 0; k < 3; k++) this.fx.debris.add(x + rand(-2, 2), y + rand(-1.5, 1.5), z + rand(-2, 2), rand(0.15, 0.5), 0.04, rand(0.15, 0.5), MATERIALS.glass.debris, e.nx * rand(0, 4), rand(-1, 2), e.nz * rand(0, 4));
    }
  }

  // A bullet hitting one wall section or column.
  strike(hit, w) {
    const { b, e, f, s, col } = hit, m = MATERIALS[b.mat];
    if (col !== undefined) {
      if (w.pen >= m.pen && this.hurtSupport(b, f, col, w.dmg)) this.check(b, f);
      return;
    }
    if (!e) return; // roofs absorb small arms
    const i = f * b.segs + e.first + s;
    this.shatter(b, f, e, s);
    if (!b.hp[i] || w.pen < m.pen) return; // ricochets off masonry and steel
    if (b.hp[i] > w.dmg) { b.hp[i] -= w.dmg; return; }
    this.breakPanel(b, f, e, s, null);
    this.check(b, f);
  }

  // Explosive damage: w = { radius, pen, dmg }.
  damage(point, w) {
    const { x, y, z } = point, { radius, pen, dmg } = w;
    // overpressure breaks windows much farther out than it breaks walls
    const glassRadius = radius > 2 ? radius * 2.2 : radius;
    const hitList = this.grid.query(x - glassRadius, z - glassRadius, x + glassRadius, z + glassRadius);
    for (const b of hitList) {
      if (b.dead || y - glassRadius > b.h || y + glassRadius < b.base) continue;
      const m = MATERIALS[b.mat];
      let budget = 10; // cap debris per building per blast
      const floorAt = v => clamp(Math.floor((v - b.base) / b.fh), 0, b.floors - 1);
      const f0 = floorAt(y - radius), f1 = floorAt(y + radius);
      for (const e of b.edges) {
        const [qx, qz] = closest(x, z, e.a, e.b);
        if (Math.hypot(qx - x, qz - z) > glassRadius) continue;
        for (let s = 0; s < e.n; s++) {
          const t = (s + 0.5) / e.n, px = e.a[0] + (e.b[0] - e.a[0]) * t, pz = e.a[1] + (e.b[1] - e.a[1]) * t;
          for (let f = floorAt(y - glassRadius); f <= floorAt(y + glassRadius); f++) {
            const dist = Math.hypot(px - x, b.base + (f + 0.5) * b.fh - y, pz - z);
            if (dist > glassRadius + 1.5) continue;
            this.shatter(b, f, e, s);
            const i = f * b.segs + e.first + s;
            if (dist > radius + 1.5 || !b.hp[i] || pen < m.pen) continue;
            const hurt = dist < radius * 0.6 ? dmg : dmg * rand(0.2, 0.6);
            if (b.hp[i] > hurt) b.hp[i] -= hurt;
            else {
              this.breakPanel(b, f, e, s, point, budget-- > 0 ? 1 : 0);
              if (b.mat === 'wood' && pen >= 2 && Math.random() < 0.15) this.fx.fireAt(px, b.base + f * b.fh + 1, pz, 15);
            }
          }
        }
      }
      // columns and core walls take the blast too, behind the cladding or not
      if (pen >= m.pen && x > b.x0 - radius && x < b.x1 + radius && z > b.z0 - radius && z < b.z1 + radius && this.open(b)) {
        b.frame.supports.forEach((c, i) => {
          const flat = Math.hypot(c.x - x, c.z - z) - (c.kind === 'core' ? c.len / 2 : 0);
          for (let f = f0; f <= f1 && flat < radius; f++) {
            const dist = Math.hypot(Math.max(0, flat), Math.max(0, Math.abs(b.base + (f + 0.5) * b.fh - y) - b.fh / 2));
            if (dist < radius) this.hurtSupport(b, f, i, dist < radius * 0.6 ? dmg : dmg * rand(0.2, 0.6));
          }
        });
        for (let f = f0; f <= f1; f++) if (this.check(b, f)) break;
      }
    }
    this.damageTower(point, w);
    this.damageColumns(point, w);
    this.bridges.damage(point, w);
    this.props.damage(point, w);
    const tr = this.trees; let changed = false;
    if (radius > 2.5 && y < 10) tr.spots.forEach((t, i) => {
      if (!t.dead && Math.hypot(t.x - x, t.z - z) < radius) {
        t.dead = true; changed = true;
        const m = new THREE.Matrix4().makeScale(0, 0, 0);
        tr.trunk.setMatrixAt(i, m); tr.crown.setMatrixAt(i, m);
        for (let k = 0; k < 4; k++) this.fx.debris.add(t.x, 3, t.z, 0.3, rand(1, 2.5), 0.3, k % 2 ? 0x47692f : 0x5a4330, rand(-6, 6), rand(2, 8), rand(-6, 6));
      }
    });
    if (changed) tr.trunk.instanceMatrix.needsUpdate = tr.crown.instanceMatrix.needsUpdate = true;
  }

  // The CN Tower stands on its base: only heavy hits low down cut into it.
  damageTower({ x, y, z }, { radius, pen, dmg }) {
    const t = this.tower;
    if (!t || t.dead || pen < 4 || y > 40 || Math.hypot(x - t.x, z - t.z) > radius + 16) return;
    const hit = Math.floor((Math.atan2(z - t.z, x - t.x) + Math.PI) / (Math.PI * 2) * SECTORS) % SECTORS;
    for (const [k, share] of [[0, 1], [-1, 0.25], [1, 0.25]]) {
      const i = (hit + k + SECTORS) % SECTORS;
      if (t.sectors[i] <= 0) continue;
      t.sectors[i] -= dmg * 0.15 * share;
      if (t.sectors[i] > 0) continue;
      const a = (i + 0.5) / SECTORS * Math.PI * 2 - Math.PI;
      const hole = new THREE.Mesh(new THREE.BoxGeometry(3, 12, 7), new THREE.MeshBasicMaterial({ color: 0x14110f }));
      hole.position.set(Math.cos(a) * 13, 6, Math.sin(a) * 13); hole.rotation.y = -a; t.g.add(hole);
      for (let n = 0; n < 14; n++) this.fx.debris.add(t.x + Math.cos(a) * 14, rand(1, 12), t.z + Math.sin(a) * 14, rand(1, 3), rand(0.5, 2), rand(1, 3), 0xbdb8ac, Math.cos(a) * rand(2, 9), rand(-1, 5), Math.sin(a) * rand(2, 9));
    }
    const gone = t.sectors.map((hp, i) => hp <= 0 ? i : -1).filter(i => i >= 0);
    if (gone.length < 7) return;
    t.dead = true; this.levelled++;
    // topple toward the side that has been cut away
    const angles = gone.map(i => (i + 0.5) / SECTORS * Math.PI * 2 - Math.PI);
    t.dir = Math.atan2(angles.reduce((s, a) => s + Math.sin(a), 0), angles.reduce((s, a) => s + Math.cos(a), 0));
  }

  // Everything from floor f upward comes down. With `tip` the upper part rotates about
  // the edge of the supports still standing; otherwise it drops onto what is below.
  collapse(b, f, lean = null, tip = null) {
    if (b.dead || f >= b.floors) return;
    this.open(b);
    // A small mass breaking off up high only takes the top with it. A large one
    // crushes everything underneath and the whole building comes down. A toppling top
    // leaves the floors under the break standing.
    const partial = f > 0 && (!!tip || b.floors - f < Math.max(3, b.floors * 0.25));
    if (!partial) { f = 0; b.dead = true; this.levelled++; }
    const cut = b.base + f * b.fh;
    // the falling mass is cut into blocks of storeys, which are crushed in turn
    const per = Math.max(1, Math.ceil((b.floors - f) / 7)), blocks = [];
    for (let lo = f; lo < b.floors; lo += per) blocks.push(this.block(b, lo, Math.min(b.floors, lo + per)));
    const heap = partial ? 0 : clamp((b.h - b.base) * 0.08, 1, 6);
    const away = lean || [rand(-1, 1), rand(-1, 1)], l = Math.hypot(...away) || 1;
    this.collapsing.push({ blocks, b: { ...b }, partial, v: 2, sunk: 0, t: 0, heap, lx: away[0] / l, lz: away[1] / l,
      tip: tip && { x: tip.x, y: cut, z: tip.z, h: Math.max(4, b.h - cut), over: tip.over, angle: 0, spin: 0, axis: new THREE.Vector3(tip.dz, 0, -tip.dx).normalize() },
      // a part that breaks off up high topples clear of the walls below
      drift: partial ? 5 : lean ? 1.6 : 0.4 });
    // the dome rests on the stadium's main structure
    const d = this.domeInfo;
    if (d && !d.dead && !partial && b === d.owner) {
      d.dead = true;
      this.collapsing.push({ blocks: [{ mesh: this.dome, x: this.dome.position.x, y: this.dome.position.y, z: this.dome.position.z, sx: 0, sz: 0, area: 8000 }],
        b: { x0: d.x - 60, x1: d.x + 60, z0: d.z - 60, z1: d.z + 60, h: 60 }, v: 0, sunk: 0, t: 0, heap: 0, lx: 0, lz: 0, drift: 0 });
    }
    // Remove the static copy of what is falling, leaving a few ground-floor stubs.
    for (let k = f; k < b.floors; k++) {
      for (const e of b.edges) for (let n = 0; n < e.n; n++) {
        const i = k * b.segs + e.first + n;
        if (b.hp[i] && (k > 0 || partial || Math.random() < 0.6)) { b.hp[i] = 0; this.zero(b.geo, b.wallStart + i * 4, 4); }
      }
      b.slabs[k].gone = true; this.zero(b.geo, b.slabs[k].start, b.slabs[k].count);
    }
    // Upper sections modelled as separate parts lose their support too.
    for (const o of [...this.grid.query(b.x0, b.z0, b.x1, b.z1)])
      if (o !== b && !o.dead && o.base > 0 && o.base >= cut - 2 && o.base <= b.h + 2 && inPoly(o.cx, o.cz, b.p)) this.collapse(o, 0, lean, tip);
    if (partial) { b.h = cut; b.floors = f; } // the floor below is now the top
    if (!partial || tip) this.onCollapse?.(b);
  }

  // Storeys [lo, hi) of a building as one falling mesh
  block(b, lo, hi) {
    const src = b.geo.attributes, pos = [], nrm = [], uv = [], col = [], idx = [];
    const y0 = b.base + lo * b.fh;
    const take = i => { pos.push(src.position.getX(i) - b.cx, src.position.getY(i) - y0, src.position.getZ(i) - b.cz);
      nrm.push(src.normal.getX(i), src.normal.getY(i), src.normal.getZ(i)); uv.push(src.uv.getX(i), src.uv.getY(i)); col.push(src.color.getX(i), src.color.getY(i), src.color.getZ(i)); };
    for (let i = lo * b.segs; i < hi * b.segs; i++) if (b.hp[i]) {
      const n = pos.length / 3, s = b.wallStart + i * 4;
      for (let k = 0; k < 4; k++) take(s + k);
      idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
    }
    for (let k = lo; k < hi; k++) {
      const s = b.slabs[k], n = pos.length / 3;
      for (let i = 0; i < s.count; i++) take(s.start + i);
      for (const [i, j, l] of s.tris) idx.push(n + i, n + j, n + l);
    }
    const g = new THREE.BufferGeometry();
    for (const [name, arr, size] of [['position', pos, 3], ['normal', nrm, 3], ['uv', uv, 2], ['color', col, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(arr, size));
    g.setIndex(idx);
    const mesh = new THREE.Mesh(g, this.mat); mesh.position.set(b.cx, y0, b.cz); mesh.castShadow = true;
    const inside = lift(b, lo, hi);
    if (inside.length) mesh.add(instances(inside, mesh.position));
    this.scene.add(mesh);
    return { mesh, height: (hi - lo) * b.fh, x: b.cx, y: y0, z: b.cz, sx: rand(-0.09, 0.09), sz: rand(-0.09, 0.09), area: Math.abs(signedArea(b.p)) };
  }
  // A block of storeys reaching the heap breaks apart
  crush(c, block, at = block.mesh.position) {
    const b = c.b, { x, z } = at, ox = x - block.x, oz = z - block.z;
    const n = clamp(block.area / 18, 10, 90);
    for (let i = 0; i < n; i++) {
      const px = rand(b.x0, b.x1), pz = rand(b.z0, b.z1);
      if (b.p && !contains(b, px, pz)) continue;
      // chunks pile highest in the middle and spill out past the walls
      const out = rand(0, 1) ** 2 * 9, dx = px - block.x, dz = pz - block.z, l = Math.hypot(dx, dz) || 1;
      this.fx.rubble.add(px + ox, rand(0.5, c.heap + 2), pz + oz, rand(0.6, 3.4), rand(0.25, 1), rand(0.6, 2.8),
        pick([0x8a857b, 0x6f6a63, 0x9c968a, 0x7d5e4c, 0x5a5650]), dx / l * out, rand(0, 5), dz / l * out);
    }
    const r = Math.sqrt(block.area) / 2;
    for (let i = 0; i < 14; i++) { // dust rolls out along the streets
      const a = rand(0, Math.PI * 2), speed = rand(6, 18), g = rand(0.46, 0.6);
      this.fx.smoke.emit({ x: block.x + ox + Math.cos(a) * r, y: rand(1, 5), z: block.z + oz + Math.sin(a) * r, vx: Math.cos(a) * speed, vy: rand(0.5, 3), vz: Math.sin(a) * speed,
        r: g, g: g * 0.95, b: g * 0.88, a: 0.7, s: clamp(r * 0.5, 3, 10), grow: 6, drag: 0.9, life: rand(3, 7) });
    }
    for (const child of [...block.mesh.children]) child.dispose();
    this.scene.remove(block.mesh);
    if (block.mesh !== this.dome) block.mesh.geometry.dispose();
    this.onImpact?.({ x: block.x + ox, y: 1, z: block.z + oz }, r);
  }

  // A rigid top section pivoting on its hinge: slow at first, then faster as its weight
  // swings out, while the hinge itself gives way and lets it drop.
  topple(c, dt) {
    const t = c.tip, up = new THREE.Vector3(), centre = new THREE.Vector3();
    c.t += dt;
    t.spin += Math.min(1.4, 21 / t.h * (Math.sin(t.angle) + 2 * t.over / t.h * Math.cos(t.angle)) + 0.02) * dt;
    t.angle += t.spin * dt;
    if (t.angle > 0.15) { c.v += 9 * dt * Math.min(1, (t.angle - 0.15) * 2.5); c.sunk += c.v * dt; }
    const q = new THREE.Quaternion().setFromAxisAngle(t.axis, t.angle);
    c.blocks = c.blocks.filter(k => {
      k.mesh.position.set(k.x - t.x, k.y - t.y, k.z - t.z).applyQuaternion(q).add(up.set(t.x, t.y - c.sunk, t.z));
      k.mesh.quaternion.copy(q);
      centre.set(0, k.height / 2, 0).applyQuaternion(q).add(k.mesh.position);
      if (centre.y > c.heap + Math.min(5, k.height / 2) && t.angle < 1.55) return true;
      this.crush(c, k, centre);
      // what lands on the neighbours damages them
      if (!contains(c.b, centre.x, centre.z)) this.damage(new THREE.Vector3(centre.x, Math.max(2, centre.y), centre.z), { radius: clamp(Math.sqrt(k.area) * 0.4, 3, 9), pen: 4, dmg: 90 });
      return false;
    });
  }

  update(dt) {
    this.updateSlabs(dt);
    this.bridges.update(dt, this.onImpact);
    if (this.ripples) { this.ripples.offset.x += dt * 0.012; this.ripples.offset.y += dt * 0.007; }
    for (const c of this.collapsing) {
      const b = c.b, w = b.x1 - b.x0, dp = b.z1 - b.z0;
      if (c.tip) this.topple(c, dt);
      else { c.v += 10 * dt; c.sunk += c.v * dt; c.t += dt; }
      if (!c.tip) c.blocks.forEach((k, i) => {
        const slide = c.drift * c.t * c.t * (1 + i * 0.25);
        k.mesh.position.set(k.x + c.lx * slide, k.y - c.sunk, k.z + c.lz * slide);
        const lean = Math.min(0.5, c.t * c.t * 0.04 * c.drift);
        k.mesh.rotation.set(k.sx * c.t + c.lz * lean, 0, k.sz * c.t - c.lx * lean);
      });
      // the lowest block is crushed as it meets the heap, which slows the rest
      while (!c.tip && c.blocks.length && c.blocks[0].y - c.sunk <= c.heap) { this.crush(c, c.blocks.shift()); c.v *= 0.8; }
      for (let i = 0; i < 3; i++) {
        const side = Math.random() < 0.5;
        const x = side ? rand(b.x0, b.x1) : pick([b.x0, b.x1]), z = side ? pick([b.z0, b.z1]) : rand(b.z0, b.z1);
        const dustY = c.partial ? Math.max(0, b.h - c.sunk) : 0;
        if (Math.random() < dt * 30) this.fx.dust(x, dustY + rand(0, 6), z, clamp((w + dp) / 10, 4, 10), 1);
        if (Math.random() < dt * 30) this.fx.debris.add(x, rand(2, Math.max(3, b.h - c.sunk)), z, rand(0.5, 2), rand(0.3, 1), rand(0.5, 2), 0x8f897e, rand(-7, 7), rand(-2, 3), rand(-7, 7));
      }
      if (!c.blocks.length) { c.done = true; this.fx.dust((b.x0 + b.x1) / 2, 4, (b.z0 + b.z1) / 2, 14, 16); }
    }
    this.collapsing = this.collapsing.filter(c => !c.done);
    const t = this.tower;
    if (t?.dead && t.falling < Math.PI / 2) {
      t.speed = (t.speed || 0.03) + dt * 0.25 * Math.sin(t.falling + 0.05);
      t.falling = Math.min(Math.PI / 2, t.falling + t.speed * dt);
      t.g.quaternion.setFromAxisAngle(new THREE.Vector3(Math.sin(t.dir), 0, -Math.cos(t.dir)), t.falling);
      this.fx.dust(t.x, 5, t.z, 10, 1);
      if (t.falling === Math.PI / 2) for (let s = 10; s < 520; s += 8) {
        const p = new THREE.Vector3(t.x + Math.cos(t.dir) * s, 3, t.z + Math.sin(t.dir) * s);
        this.damage(p, { radius: 12, pen: 5, dmg: 110 }); this.fx.dust(p.x, 3, p.z, 12, 2); this.onImpact?.(p, 14);
      }
    }
  }
}
