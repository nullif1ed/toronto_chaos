// The facade atlas every building shares. Columns are wall types; rows are upper floors
// (intact, shot out) and street level (intact, shot out). A tile is one 5 m x 4 m bay,
// drawn in 256 x 256 units. Windows that are shot out are cut right through.
import * as THREE from '../vendor/three.module.min.js';
import { rand, pick } from './util.js';

export const COLUMNS = 8, ROWS = 4;
const ROOF = 7, PAD_U = 0.012, PAD_V = 0.004;
export const tileUV = (column, row) => [(column + PAD_U) / COLUMNS, (column + 1 - PAD_U) / COLUMNS,
  1 - (row + 1) / ROWS + PAD_V, 1 - row / ROWS - PAD_V];
export const BROKEN_SHIFT = 1 / ROWS; // subtract from v to show the shot-out tile
export const SLAB_UV = [(3 + 8 / 256) / COLUMNS, 1 - 0.5 / ROWS]; // a patch of bare wall
export const roofUV = (fx, fz) => [(ROOF + 0.02 + 0.96 * fx) / COLUMNS, 1 - (0.02 + 0.96 * fz) / ROWS];

// Street-level tiles each wall type can have
export const STREET = [[0], [1, 2, 1, 2, 5], [3, 2, 3], [5, 3, 5], [4], [5, 3, 5], [6]];

export function facadeAtlas(assets) {
  const T = assets ? 512 : 256;
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const c = canvas(T * COLUMNS, T * ROWS), g = c.getContext('2d');
  // photo mode also gets a normal map: wall texture plus recessed windows
  const nm = canvas(assets ? c.width : 2, assets ? c.height : 2), n = nm.getContext('2d');
  n.fillStyle = 'rgb(128,128,255)'; n.fillRect(0, 0, nm.width, nm.height);
  // second map: green = roughness, blue = metalness, so only glass reflects sharply
  const rm = canvas(c.width / 2, c.height / 2), s = rm.getContext('2d');
  s.fillStyle = 'rgb(0,235,0)'; s.fillRect(0, 0, rm.width, rm.height);

  const at = (column, row) => {
    g.setTransform(T / 256, 0, 0, T / 256, column * T, row * T);
    n.setTransform(T / 256, 0, 0, T / 256, column * T, row * T);
    s.setTransform(T / 512, 0, 0, T / 512, column * T / 2, row * T / 2);
  };
  const box = (x, y, w, h, color) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const noise = (count, alpha) => { for (let i = 0; i < count; i++) box(rand(0, 254), rand(0, 254), 2, 2, `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${alpha})`); };
  // A photograph repeated a whole number of times so neighbouring bays join up
  const wall = (name, nx, ny, flat, courses, x = 0, y = 0, w = 256, h = 256) => {
    const a = assets?.[name];
    if (!a) {
      box(x, y, w, h, flat);
      if (courses) for (let r = 0, j = 0; r < h; r += courses[1], j++) {
        box(x, y + r, w, 1.5, 'rgba(50,30,20,.3)');
        for (let k = (j % 2) * courses[0] / 2; k < w; k += courses[0]) box(x + k, y + r, 1.5, Math.min(courses[1], h - r), 'rgba(50,30,20,.3)');
      }
      return;
    }
    for (const [ctx, img] of [[g, a.color.image], [n, a.normal.image]]) {
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) ctx.drawImage(img, i * 256 / nx, j * 256 / ny, 256 / nx + 0.5, 256 / ny + 0.5);
      ctx.restore();
    }
  };
  // sides of a window opening, as surface directions
  const reveal = (x, y, w, h) => {
    if (!assets) return;
    const f = (x0, y0, w0, h0, col) => { n.fillStyle = col; n.fillRect(x0, y0, w0, h0); };
    f(x, y, w, h, 'rgb(128,128,255)');
    f(x - 4, y, 4, h, 'rgb(218,128,200)'); f(x + w, y, 4, h, 'rgb(38,128,200)');
    f(x, y - 5, w, 5, 'rgb(128,38,200)'); f(x, y + h, w, 6, 'rgb(128,218,200)');
  };

  // Glass with sky and the street reflected in it, and something of the room behind
  const pane = (x, y, w, h, broken) => {
    reveal(x, y, w, h);
    if (broken) {
      g.clearRect(x, y, w, h);
      g.fillStyle = '#9ec4d6'; // shards left in the frame
      for (let i = 0; i < 12; i++) {
        const side = i % 4, t = rand(0, 1), d = rand(5, Math.min(24, w / 2));
        const px = side < 2 ? x + t * w : side === 2 ? x : x + w, py = side >= 2 ? y + t * h : side ? y + h : y;
        g.beginPath(); g.moveTo(px - (side < 2 ? 7 : 0), py - (side >= 2 ? 7 : 0)); g.lineTo(px + (side < 2 ? 7 : 0), py + (side >= 2 ? 7 : 0));
        g.lineTo(px + (side === 2 ? d : side === 3 ? -d : 0), py + (side === 0 ? d : side === 1 ? -d : 0)); g.fill();
      }
      return;
    }
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    const sky = g.createLinearGradient(x, y, x + w * 0.4, y + h);
    sky.addColorStop(0, '#9db6c8'); sky.addColorStop(0.4, '#5d7688'); sky.addColorStop(0.62, '#2b3842'); sky.addColorStop(1, '#182027');
    box(x, y, w, h, sky);
    for (let i = x; i < x + w; i += rand(9, 22)) { // skyline across the street
      const top = y + h * rand(0.35, 0.72), bw = rand(8, 20);
      box(i, top, bw, y + h - top, 'rgba(20,24,28,.38)');
    }
    const room = Math.random();
    if (room < 0.3) box(x, y, w, h * rand(0.15, 0.6), 'rgba(214,206,188,.55)'); // blind
    else if (room < 0.5) { box(x, y, w * 0.2, h, 'rgba(150,120,96,.5)'); box(x + w * 0.8, y, w * 0.2, h, 'rgba(150,120,96,.5)'); }
    else if (room < 0.58) box(x, y, w, h, 'rgba(255,208,140,.22)');
    g.fillStyle = 'rgba(255,255,255,.07)'; g.beginPath(); g.moveTo(x, y + h * 0.7); g.lineTo(x + w, y + h * 0.1); g.lineTo(x + w, y + h * 0.35); g.lineTo(x, y + h * 0.95); g.fill();
    box(x, y, w, 4, 'rgba(0,0,0,.45)'); box(x, y, 3, h, 'rgba(0,0,0,.3)'); // shadow of the reveal
    g.restore();
    s.fillStyle = 'rgb(0,18,215)'; s.fillRect(x, y, w, h);
  };

  // A punched window: lintel, frame, sashes and sill
  const sash = (x, y, w, h, broken, frame = '#e8e4da', trim = '#cfc8b8') => {
    box(x - 8, y - 14, w + 16, 11, trim); box(x - 8, y - 3, w + 16, 3, 'rgba(0,0,0,.35)');
    box(x - 4, y - 3, w + 8, h + 7, frame);
    pane(x, y, w, h, broken);
    box(x + w / 2 - 1.5, y, 3, h, frame); box(x, y + h * 0.42, w, 4, frame);
    box(x - 10, y + h + 4, w + 20, 7, trim); box(x - 10, y + h + 11, w + 20, 5, 'rgba(0,0,0,.3)');
    if (Math.random() < 0.6) { const drip = g.createLinearGradient(0, y + h + 16, 0, y + h + 50); drip.addColorStop(0, 'rgba(30,25,20,.22)'); drip.addColorStop(1, 'rgba(30,25,20,0)'); box(x - 8, y + h + 16, w + 16, 34, drip); }
  };

  const sign = (x, y, w, h, text, back, ink) => {
    box(x, y, w, h, back); box(x, y + h, w, 3, 'rgba(0,0,0,.35)');
    // a bay is wider than it is tall in texture space, so lettering is narrowed to suit
    g.save(); g.translate(x + w / 2, y + h / 2 + 1); g.scale(0.8, 1);
    g.fillStyle = ink; g.font = `bold ${Math.round(h * 0.7)}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 0, 0, w / 0.8 - 10); g.restore();
  };
  // Shop window with goods, a glass door, sign band and sometimes an awning
  const shop = (broken, text, back, ink, awning, doorLeft) => {
    sign(6, 22, 244, 34, text, back, ink);
    const dx = doorLeft ? 14 : 180, wx = doorLeft ? 88 : 14;
    box(wx - 4, 70, 160, 172, '#2a2d30'); pane(wx, 74, 152, 150, broken);
    if (!broken) {
      box(wx, 74, 152, 150, 'rgba(255,214,160,.13)');
      for (let i = wx + 8; i < wx + 140; i += 38) box(i, 80, 22, 3, 'rgba(255,238,200,.75)'); // ceiling lights
      for (const y of [128, 158]) { // stocked shelves at the back of the shop
        box(wx + 6, y, 140, 3, 'rgba(160,130,96,.6)');
        for (let i = wx + 8; i < wx + 138; i += rand(5, 10)) { const h = rand(6, 17); box(i, y - h, rand(4, 7), h, `hsla(${rand(0, 360)},${rand(8, 32)}%,${rand(28, 62)}%,.55)`); }
      }
      box(wx + 4, 190, 96, 34, 'rgba(70,52,38,.75)'); box(wx + 4, 188, 96, 4, 'rgba(190,170,140,.7)'); // counter
    }
    box(wx + 75, 74, 3, 150, '#2a2d30'); box(wx - 4, 224, 160, 18, '#4a4743');
    box(dx - 4, 70, 70, 186, '#2a2d30'); pane(dx + 3, 76, 56, 168, broken);
    box(dx + 3, 150, 56, 5, '#2a2d30'); box(dx + 46, 158, 5, 22, '#c9c6bd');
    if (awning) {
      for (let i = 0; i < 12; i++) box(6 + i * 20.4, 60, 20.6, 26, i % 2 ? awning : '#e9e4d6');
      for (let i = 0; i < 12; i++) { g.fillStyle = i % 2 ? awning : '#e9e4d6'; g.beginPath(); g.arc(16.2 + i * 20.4, 86, 10.2, 0, Math.PI); g.fill(); }
      box(6, 96, 244, 10, 'rgba(0,0,0,.25)');
    }
  };

  // Each column: [upper floor, street level]
  const columns = [
    [b => { // curtain wall: aluminium mullions and a dark spandrel at the floor line
      box(0, 0, 256, 256, '#aab4bb');
      for (let i = 0; i < 3; i++) pane(i * 85.3 + 3, 5, 80, 198, b);
      for (let i = 0; i < 3; i++) box(i * 85.3 + 3, 150, 80, 3, '#aab4bb');
      box(0, 207, 256, 45, '#3f4c56'); box(0, 207, 256, 3, '#d5dde2'); box(0, 252, 256, 4, '#c4ccd2');
    }, b => { // glazed lobby
      box(0, 0, 256, 256, '#8d969c');
      wall('concrete', 2, 2, '#9b9a96', null, 0, 0, 256, 44); box(0, 38, 256, 8, '#2f353a');
      for (let i = 0; i < 4; i++) pane(i * 64 + 3, 52, 58, 192, b);
      box(0, 104, 256, 4, '#5a646b'); box(106, 148, 4, 30, '#d8d8d2'); box(146, 148, 4, 30, '#d8d8d2'); box(0, 246, 256, 10, '#55524e');
    }],
    [b => { // red brick with sash windows
      wall('brick', 5, 4, '#9c5a45', [21, 5]);
      for (const x of [38, 158]) sash(x, 58, 62, 138, b);
    }, b => { wall('brick', 5, 4, '#9c5a45', [21, 5]); shop(b, 'CAFÉ', '#23372c', '#e8dcae', '#2f5d46', false); }],
    [b => { // dressed stone
      wall('stone', 3, 2, '#cfc6b2', [85, 32]);
      for (const x of [36, 156]) sash(x, 52, 66, 150, b, '#4a4a46', '#e3dccb');
      box(0, 244, 256, 12, '#ded6c4'); box(0, 240, 256, 4, 'rgba(0,0,0,.25)');
    }, b => { wall('brick2', 2, 1, '#a8654a', [24, 7]); shop(b, 'PHARMACY', '#e9e6de', '#1c4f8a', null, true); }],
    [b => { // plain concrete with punched windows
      wall('concrete', 2, 2, '#b9b6ad');
      for (const x of [30, 150]) { box(x - 4, 56, 84, 138, '#55595c'); pane(x, 60, 76, 130, b); box(x + 37, 60, 3, 130, '#55595c'); box(x - 6, 194, 88, 5, 'rgba(0,0,0,.3)'); }
      box(0, 248, 256, 3, 'rgba(0,0,0,.18)');
    }, b => { wall('stone', 3, 2, '#cfc6b2', [85, 32]); shop(b, 'BOOKS & NEWS', '#5a2626', '#f1e2c4', '#7c2d2d', false); }],
    [b => { // wood siding
      wall('wood', 1, 1, '#b58a5c');
      if (!assets) for (let y = 0; y < 256; y += 22) box(0, y, 256, 3, 'rgba(70,40,15,.45)');
      for (const x of [34, 156]) sash(x, 62, 60, 124, b, '#f1ede4', '#f1ede4');
    }, b => { // front door with a porch light
      wall('wood', 1, 1, '#b58a5c');
      sash(30, 76, 78, 116, b, '#f1ede4', '#f1ede4');
      box(146, 52, 76, 204, '#f1ede4'); box(154, 62, 60, 194, pick(['#6e2f2a', '#28465a', '#2f4a36', '#3b332c'])); pane(166, 76, 36, 40, b);
      for (const y of [130, 190]) box(164, y, 40, 46, 'rgba(0,0,0,.22)');
      box(202, 168, 5, 10, '#d9b65a'); box(138, 40, 92, 12, '#5a5148'); box(128, 96, 8, 18, '#ffe2a8');
    }],
    [b => { // continuous ribbon windows between concrete spandrels
      wall('concrete', 2, 2, '#c6c0b3');
      box(0, 58, 256, 140, '#3a4147');
      for (let i = 0; i < 4; i++) pane(i * 64 + 2, 62, 60, 132, b);
      box(0, 198, 256, 8, 'rgba(0,0,0,.3)'); box(0, 52, 256, 6, '#d6d1c6');
    }, b => { wall('concrete', 2, 2, '#b9b6ad'); shop(b, 'MARKET', '#c2412d', '#fff4dc', null, false); }],
    [b => { // cut limestone with pilasters, arched windows and a cornice
      wall('stone', 3, 2, '#e6ded0', [64, 32]);
      for (const x of [0, 118, 236]) {
        box(x, 24, 20, 232, '#e9e2d2'); box(x - (x ? 4 : 0), 24, x && x < 236 ? 28 : 24, 12, '#f1ebdf');
        box(x + 6, 40, 3, 212, 'rgba(70,60,45,.3)'); box(x + 13, 40, 3, 212, 'rgba(70,60,45,.3)');
      }
      for (const x of [40, 156]) {
        g.fillStyle = '#cfc4ae'; g.beginPath(); g.arc(x + 30, 92, 40, Math.PI, 0); g.fill(); g.fillRect(x - 10, 90, 80, 132);
        pane(x, 92, 60, 124, b);
        g.save(); g.beginPath(); g.arc(x + 30, 92, 30, Math.PI, 0); g.clip(); pane(x, 62, 60, 30, b); g.restore();
        box(x + 28, 66, 4, 150, '#d9d0bd'); box(x, 92, 60, 4, '#d9d0bd'); box(x, 154, 60, 4, '#d9d0bd');
        box(x - 12, 216, 84, 10, '#f1ebdf'); box(x + 22, 44, 16, 20, '#f1ebdf');
      }
      box(0, 0, 256, 18, '#f4efe4'); box(0, 18, 256, 8, 'rgba(50,42,30,.45)');
      for (let x = 4; x < 256; x += 22) box(x, 14, 10, 8, '#f4efe4');
    }, b => { // rusticated base with a tall doorway
      wall('stone', 2, 2, '#d8d0bf', [128, 42]);
      for (let y = 40; y < 256; y += 42) box(0, y, 256, 5, 'rgba(60,50,38,.4)');
      g.fillStyle = '#b9ae98'; g.beginPath(); g.arc(128, 104, 62, Math.PI, 0); g.fill(); box(66, 104, 124, 152, '#b9ae98');
      g.save(); g.beginPath(); g.arc(128, 104, 48, Math.PI, 0); g.clip(); pane(80, 56, 96, 48, b); g.restore();
      box(80, 104, 96, 152, '#3a2c20'); pane(90, 114, 34, 90, b); pane(132, 114, 34, 90, b); box(126, 104, 4, 152, '#1e1610');
      box(0, 0, 256, 22, '#ece5d6'); box(0, 22, 256, 7, 'rgba(0,0,0,.35)');
    }],
  ];

  for (const broken of [false, true]) columns.forEach(([upper, street], i) => {
    for (const [row, draw] of [[broken ? 1 : 0, upper], [broken ? 3 : 2, street]]) {
      at(i, row); g.save(); g.beginPath(); g.rect(0, 0, 256, 256); g.clip();
      draw(broken);
      if (i) { // grime toward the floor line
        const gr = g.createLinearGradient(0, 0, 0, 256);
        gr.addColorStop(0, 'rgba(0,0,0,.14)'); gr.addColorStop(0.15, 'rgba(0,0,0,0)'); gr.addColorStop(0.78, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(30,24,18,.24)');
        box(0, 0, 256, 256, gr);
        noise(900, 0.07);
        if (broken) for (let k = 0; k < 26; k++) { g.fillStyle = 'rgba(25,18,14,.75)'; g.beginPath(); g.arc(rand(8, 248), rand(8, 248), rand(1.5, 5), 0, 7); g.fill(); }
      }
      g.restore();
    }
  });
  // Gravel-ballasted flat roof with membrane seams, drains, vents and plant
  for (let row = 0; row < ROWS; row++) {
    at(ROOF, row);
    wall('gravel', 4, 4, '#77756f');
    box(0, 0, 256, 256, 'rgba(190,186,176,.28)');
    noise(2500, 0.12);
    for (let x = 32; x < 256; x += 48) box(x, 0, 1.5, 256, 'rgba(0,0,0,.18)');
    for (const [x, y, w, h] of [[40, 50, 46, 30], [150, 44, 30, 30], [160, 160, 58, 36], [56, 178, 22, 22]]) {
      box(x + 6, y + 8, w, h, 'rgba(0,0,0,.35)'); box(x, y, w, h, '#a9aca9'); box(x + 3, y + 3, w - 6, h - 6, '#8c908e');
      for (let k = y + 6; k < y + h - 4; k += 5) box(x + 5, k, w - 10, 2, '#5f6462');
    }
    g.lineWidth = 7; g.strokeStyle = 'rgba(205,200,188,.8)'; g.strokeRect(3, 3, 250, 250); // parapet coping
  }

  const map = new THREE.CanvasTexture(c), orm = new THREE.CanvasTexture(rm);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = orm.anisotropy = assets ? 16 : 8;
  const normal = assets ? new THREE.CanvasTexture(nm) : null;
  if (normal) normal.anisotropy = 16;
  return { map, orm, normal };
}
