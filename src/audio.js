// Recorded sound (see tools/build-audio.py): one-shot effects with distance delay
// and muffling, and layered engine loops that follow revs and load.
const LOOPS = ['diesel_idle', 'diesel_load', 'tank_drive', 'tank_idle', 'tracks', 'turbine', 'rotor', 'minigun', 'siren'];
const SHOTS = ['cannon', 'auto', 'hmg', 'mg', 'thump', 'rocket', 'missile', 'boom', 'boom_big', 'collapse', 'crash', 'crunch', 'glass'];
// volume of each effect at the vehicle
const LEVEL = { cannon: 1, auto: 0.8, hmg: 0.7, mg: 0.5, thump: 0.7, rocket: 0.7, missile: 0.7, boom: 0.9, boom_big: 1, collapse: 1, crash: 0.8, crunch: 0.5, glass: 0.4 };

let ac, out, cabin, inside = false;
const buffers = {}, layers = {}, playing = {};
let minigunUntil = 0;

// Blend the end of a clip into its start so it repeats without a click
function seamless(buffer, seconds = 0.35) {
  const n = Math.min(Math.floor(seconds * buffer.sampleRate), buffer.length >> 2);
  const out = ac.createBuffer(buffer.numberOfChannels, buffer.length - n, buffer.sampleRate);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const a = buffer.getChannelData(c), b = out.getChannelData(c);
    b.set(a.subarray(0, out.length));
    for (let i = 0; i < n; i++) { const t = i / n; b[i] = a[i] * Math.sin(t * Math.PI / 2) + a[out.length + i] * Math.cos(t * Math.PI / 2); }
  }
  return out;
}
// Recordings differ a lot in level
function normalise(buffer, peak) {
  let max = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) for (const v of buffer.getChannelData(c)) max = Math.max(max, Math.abs(v));
  for (let c = 0; c < buffer.numberOfChannels; c++) { const d = buffer.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= peak / (max || 1); }
  return buffer;
}

export function initAudio() {
  if (ac) { ac.resume(); return; }
  ac = new AudioContext();
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -10; limiter.ratio.value = 8;
  limiter.connect(ac.destination);
  // inside armour or a canopy the high notes are dulled
  cabin = ac.createBiquadFilter(); cabin.type = 'lowpass'; cabin.frequency.value = inside ? 2600 : 20000; cabin.connect(limiter);
  out = ac.createGain(); out.gain.value = 0.9; out.connect(cabin);
  for (const name of [...LOOPS, ...SHOTS]) {
    fetch(`assets/audio/${name}.mp3`).then(r => r.arrayBuffer()).then(data => ac.decodeAudioData(data)).then(b => {
      if (!LOOPS.includes(name)) { buffers[name] = normalise(b, 0.9); return; }
      buffers[name] = normalise(seamless(b), 0.7);
      const source = ac.createBufferSource(), gain = ac.createGain();
      source.buffer = buffers[name]; source.loop = true; gain.gain.value = 0;
      source.connect(gain).connect(out); source.start(0, Math.random() * buffers[name].duration);
      layers[name] = { source, gain };
    }).catch(e => console.warn(`sound ${name} unavailable`, e));
  }
}

export function setCabin(on) {
  if (on === inside) return;
  inside = on;
  cabin?.frequency.setTargetAtTime(on ? 2600 : 20000, ac.currentTime, 0.1);
}

function set(name, volume, rate = 1) {
  const l = layers[name];
  if (!l) return;
  l.gain.gain.setTargetAtTime(volume, ac.currentTime, 0.08);
  l.source.playbackRate.setTargetAtTime(rate, ac.currentTime, 0.12);
}

export function sound(name, distance = 0) {
  if (!ac) return;
  if (name === 'mini') { minigunUntil = ac.currentTime + 0.09; if (distance < 5) set('minigun', 0.8); return; }
  if (name === 'boom' && distance < 60 && Math.random() < 0.5) name = 'boom_big';
  const buffer = buffers[name];
  const volume = LEVEL[name] / (1 + distance / 60);
  // keep rapid fire from piling up
  if (!buffer || volume < 0.03 || (playing[name] || 0) >= (name === 'mg' || name === 'hmg' ? 6 : 4)) return;
  const source = ac.createBufferSource(), gain = ac.createGain(), muffle = ac.createBiquadFilter();
  source.buffer = buffer; source.playbackRate.value = 0.93 + Math.random() * 0.14;
  gain.gain.value = volume;
  // air swallows the high notes of distant sounds, and they arrive late
  muffle.type = 'lowpass'; muffle.frequency.value = Math.max(500, 16000 / (1 + distance / 45));
  source.connect(muffle).connect(gain).connect(out);
  playing[name] = (playing[name] || 0) + 1;
  source.onended = () => playing[name]--;
  source.start(ac.currentTime + Math.min(1.5, distance / 343));
}

const ENGINE = ['diesel_idle', 'diesel_load', 'tank_drive', 'tank_idle', 'tracks', 'turbine', 'rotor'];
// kind: 'diesel-tank' | 'turbine-tank' | 'wheeled' | 'heli' | null. rev, load and speed are 0..1.
export function setEngine(kind, rev = 0, load = 0, speed = 0) {
  if (!ac) return;
  const mix = {};
  if (kind === 'diesel-tank') { // V12 diesel: a heavy rumble that climbs under load
    mix.tank_idle = [0.55 * (1 - rev * 0.7), 0.8 + rev * 0.3];
    mix.diesel_load = [0.15 + 0.5 * load, 0.62 + rev * 0.45];
    mix.tank_drive = [0.1 + 0.5 * rev, 0.72 + rev * 0.5];
    mix.tracks = [Math.min(0.55, speed * 1.1), 0.55 + speed * 0.8];
  } else if (kind === 'turbine-tank') { // gas turbine: whine that spools up, quieter than a diesel
    mix.turbine = [0.4 + 0.3 * load, 0.75 + rev * 0.55];
    mix.tank_drive = [0.08 + 0.2 * rev, 0.8 + rev * 0.4];
    mix.tracks = [Math.min(0.6, speed * 1.2), 0.55 + speed * 0.85];
  } else if (kind === 'wheeled') {
    mix.diesel_idle = [0.6 * (1 - rev) + 0.1, 0.85 + rev * 0.5];
    mix.diesel_load = [0.1 + 0.55 * load + 0.2 * rev, 0.72 + rev * 0.75];
  } else if (kind === 'heli') {
    mix.rotor = [0.75, 0.96 + load * 0.1];
    mix.turbine = [0.14, 1.35 + rev * 0.1];
  }
  for (const name of ENGINE) set(name, ...(mix[name] || [0]));
  if (!kind) set('minigun', 0);
}

// Other things that can be heard around you, by distance to the nearest one
export function ambience({ siren = Infinity }) {
  if (!ac) return;
  set('siren', siren < 300 ? 0.22 / (1 + siren / 50) : 0);
  if (ac.currentTime > minigunUntil) set('minigun', 0);
}
