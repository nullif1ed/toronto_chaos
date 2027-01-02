// Turns downloaded 3D models into game assets: wheels and rotors become separate
// nodes, sizes are set to the real vehicle's, meshes are simplified and textures
// shrunk. Output goes to assets/models/. See assets/models/CREDITS.md for sources.
//
//   npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
//   node tools/build-models.mjs
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, textureCompress, dedup, prune } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const CACHE = new URL('.cache/models/', import.meta.url), OUT = new URL('../assets/models/', import.meta.url);
const MINT = s => `https://mint.gg/free-3d-models/download/${s}.glb`;
const VINISH = s => `https://models.vinish.dev/military/${s}.glb`;

// length and width: real size in metres (AI-made meshes run wide). Wheel radius and rotor regions are
// in the source model's own units.
const MODELS = {
  sedan: { width: 1.95, src: MINT('silver-sedan-car'), length: 4.85, wheels: 0.145, tris: 5000 },
  coupe: { width: 1.95, src: MINT('realistic-modern-car'), length: 4.75, wheels: 0.145, tris: 5000 },
  taxi: { width: 1.9, src: MINT('white-taxi-sedan'), length: 4.7, wheels: 0.155, tris: 5000 },
  suv: { width: 2.1, src: MINT('black-suv'), length: 4.9, wheels: 0.185, tris: 5000 },
  crossover: { width: 1.95, src: MINT('compact-suv'), length: 4.5, wheels: 0.17, tris: 5000 },
  pickup: { width: 2.15, src: MINT('blue-pickup-truck'), length: 5.7, wheels: 0.17, tris: 5500 },
  van: { width: 2.1, src: MINT('white-delivery-van'), length: 5.9, wheels: 0.125, tris: 5000 },
  bus: { width: 2.8, src: MINT('blue-city-bus'), length: 12, tris: 6500 }, // wheels sit inside the arches, so they stay put
  police: { width: 2.05, src: MINT('black-and-white-police-car'), length: 5.35, wheels: 0.135, tris: 8000 },
  swat: { width: 2.65, src: MINT('swat-armored-truck'), length: 6.2, wheels: 0.21, tris: 9000 },
  jltv: { width: 2.6, src: MINT('military-utility-4x4'), length: 6.2, wheels: 0.19, tris: 14000, tex: 1024 },
  huey: { src: MINT('military-transport-helicopter'), length: 13.4, tris: 18000, tex: 1024,
    rotor: { above: 0.325, hub: [0, 0.37, 0.243], clear: z => z > -0.6 },
    tail: { test: (x, y, z) => x > 0.028 && Math.hypot(z + 0.817, y - 0.21) < 0.24, hub: [0.045, 0.21, -0.817] } },
  apache: { src: MINT('attack-helicopter'), length: 14.8, tris: 18000, tex: 1024,
    rotor: { above: 0.392, hub: [0, 0.48, 0.117], clear: () => true },
    tail: { test: (x, y, z) => x < -0.33 && Math.hypot(z + 0.83, y - 0.1) < 0.22, hub: [-0.36, 0.1, -0.83] } },
};
// models that are already rigged and to scale
const READY = { tank: VINISH('battle-tank'), apc: VINISH('apc-8x8'), mrap: VINISH('mrap-4x4') };

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
mkdirSync(CACHE, { recursive: true }); mkdirSync(OUT, { recursive: true });
async function download(name, url) {
  const file = new URL(`${name}.glb`, CACHE);
  if (!existsSync(file)) {
    const r = await fetch(url, { headers: { 'User-Agent': 'city-chaos-game/1.0' } });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  return readFileSync(file);
}

// Split triangles among named groups; returns { name: triangle index list }
function split(pos, idx, spec) {
  const tris = []; for (let t = 0; t < idx.length; t += 3) tris.push([idx[t], idx[t + 1], idx[t + 2]]);
  const at = (v, k) => pos[v * 3 + k];
  let minY = Infinity; for (let i = 1; i < pos.length; i += 3) minY = Math.min(minY, pos[i]);
  const groups = { body: [] }, hubs = {};
  let pick = () => 'body';
  if (spec.wheels) {
    // wheel centres come from where the model touches the ground
    const contact = [[], [], [], []];
    for (let v = 0; v < pos.length / 3; v++) if (at(v, 1) < minY + 0.012) contact[(at(v, 2) > 0 ? 0 : 2) + (at(v, 0) > 0 ? 1 : 0)].push(v);
    const r = spec.wheels;
    const wheels = contact.map((c, i) => {
      if (!c.length) throw new Error('no ground contact for a wheel');
      const xs = c.map(v => at(v, 0)), zs = c.map(v => at(v, 2));
      const x0 = Math.min(...xs), x1 = Math.max(...xs), side = i % 2 ? 1 : -1;
      return { side, z: (Math.min(...zs) + Math.max(...zs)) / 2, y: minY + r, x: (x0 + x1) / 2, inner: Math.min(Math.abs(x0), Math.abs(x1)) - 0.035 };
    });
    wheels.forEach((w, i) => hubs[`wheel${i}`] = [w.x, w.y, w.z]);
    pick = tri => {
      const i = wheels.findIndex(w => tri.every(v => at(v, 0) * w.side > w.inner && Math.hypot(at(v, 1) - w.y, at(v, 2) - w.z) < r * 1.05));
      return i < 0 ? 'body' : `wheel${i}`;
    };
  } else if (spec.rotor) {
    hubs.rotor = spec.rotor.hub; hubs.tailrotor = spec.tail.hub;
    pick = tri => {
      const c = [0, 1, 2].map(k => (at(tri[0], k) + at(tri[1], k) + at(tri[2], k)) / 3);
      if (spec.tail.test(...c)) return 'tailrotor';
      return c[1] > spec.rotor.above && spec.rotor.clear(c[2]) ? 'rotor' : 'body';
    };
  }
  for (const tri of tris) (groups[pick(tri)] ||= []).push(...tri);
  return { groups, hubs, minY };
}

for (const [name, spec] of Object.entries(MODELS)) {
  const doc = await io.readBinary(await download(name, spec.src));
  await doc.transform(weld());
  const mesh = doc.getRoot().listMeshes()[0], prim = mesh.listPrimitives()[0];
  const attrs = prim.listSemantics().map(s => [s, prim.getAttribute(s)]);
  const pos = prim.getAttribute('POSITION').getArray(), { groups, hubs, minY } = split(pos, prim.getIndices().getArray(), spec);
  let z0 = Infinity, z1 = -Infinity;
  for (const i of groups.body) { z0 = Math.min(z0, pos[i * 3 + 2]); z1 = Math.max(z1, pos[i * 3 + 2]); }
  let x0 = Infinity, x1 = -Infinity;
  for (const i of groups.body) { x0 = Math.min(x0, pos[i * 3]); x1 = Math.max(x1, pos[i * 3]); }
  const scale = spec.length / (z1 - z0), centre = [0, minY, (z0 + z1) / 2];
  const stretch = [spec.width ? spec.width / ((x1 - x0) * scale) : 1, 1, 1];
  const buffer = doc.getRoot().listBuffers()[0], scene = doc.getRoot().listScenes()[0];
  for (const n of scene.listChildren()) n.dispose();
  for (const [part, list] of Object.entries(groups)) {
    const used = new Map(); const index = list.map(v => { if (!used.has(v)) used.set(v, used.size); return used.get(v); });
    const hub = hubs[part] || centre;
    const p = doc.createPrimitive().setMaterial(prim.getMaterial())
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(index)).setBuffer(buffer));
    for (const [semantic, acc] of attrs) {
      const size = acc.getElementSize(), src = acc.getArray(), out = new src.constructor(used.size * size);
      for (const [from, to] of used) for (let k = 0; k < size; k++) {
        let v = src[from * size + k];
        if (semantic === 'POSITION') v = (v - hub[k]) * scale * stretch[k];
        else if (semantic === 'NORMAL') v /= stretch[k];
        out[to * size + k] = v;
      }
      if (semantic === 'NORMAL') for (let i = 0; i < used.size; i++) {
        const l = Math.hypot(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]) || 1;
        for (let k = 0; k < 3; k++) out[i * 3 + k] /= l;
      }
      p.setAttribute(semantic, doc.createAccessor().setType(acc.getType()).setNormalized(acc.getNormalized()).setArray(out).setBuffer(buffer));
    }
    const node = doc.createNode(part).setMesh(doc.createMesh(part).addPrimitive(p));
    if (hubs[part]) node.setTranslation(hubs[part].map((v, k) => (v - centre[k]) * scale * stretch[k]));
    scene.addChild(node);
  }
  mesh.dispose();
  const total = Object.values(groups).reduce((s, g) => s + g.length / 3, 0);
  await MeshoptSimplifier.ready;
  await doc.transform(prune(), simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, spec.tris / total), error: 0.012 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [spec.tex || 512, spec.tex || 512], quality: 86 }), dedup(), prune());
  doc.getRoot().getAsset().copyright = 'CC0 1.0 (mint.gg), rigged and simplified for City Chaos';
  await io.write(new URL(`${name}.glb`, OUT).pathname, doc);
  const count = n => doc.getRoot().listNodes().find(x => x.getName() === n)?.getMesh()?.listPrimitives()[0].getIndices().getCount() / 3 || 0;
  console.log(name, 'tris', Object.keys(groups).map(n => `${n}:${count(n)}`).join(' '));
}
for (const [name, url] of Object.entries(READY)) {
  const doc = await io.readBinary(await download(name, url));
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 86 }), prune());
  await io.write(new URL(`${name}.glb`, OUT).pathname, doc);
  console.log(name, 'copied');
}
writeFileSync(new URL('CREDITS.md', OUT), `# 3D model credits

- \`tank.glb\`, \`apc.glb\`, \`mrap.glb\`: "Main Battle Tank", "8x8 Armoured Carrier" and "4x4 Patrol Vehicle"
  by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0. Textures recompressed; tinted in game.
- All other models: Mint (https://mint.gg), CC0 1.0. Rigged, rescaled and simplified.

Rebuild with \`node tools/build-models.mjs\`.
`);
