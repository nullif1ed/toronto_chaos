// All sounds are synthesised, so there are no audio files to load.
let ac, out, noise, engine, engineGain;
export function initAudio() {
  if (ac) { ac.resume(); return; }
  ac = new AudioContext();
  out = ac.createDynamicsCompressor(); out.connect(ac.destination);
  noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  engine = ac.createOscillator(); engine.type = 'sawtooth';
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180;
  engineGain = ac.createGain(); engineGain.gain.value = 0;
  engine.connect(lp).connect(engineGain).connect(out); engine.start();
}
function burst(freq, dur, vol, type = 'lowpass') {
  const s = ac.createBufferSource(); s.buffer = noise;
  const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq;
  const g = ac.createGain(); g.gain.setValueAtTime(vol, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
  s.connect(f).connect(g).connect(out); s.start(0, Math.random() * 0.5); s.stop(ac.currentTime + dur);
}
const SOUNDS = { cannon: [350, 1.1, 1], auto: [900, 0.18, 0.5], hmg: [1300, 0.12, 0.35], mg: [2200, 0.07, 0.25], mini: [1800, 0.05, 0.18], thump: [500, 0.2, 0.5], rocket: [1500, 0.6, 0.3], boom: [260, 1.4, 0.9], collapse: [140, 4, 1] };
export function sound(name, distance = 0) {
  if (!ac) return;
  const [f, d, v] = SOUNDS[name];
  const vol = v / (1 + distance / 70);
  if (vol > 0.02) burst(f, d, vol);
}
export function setEngine(on, freq, vol) {
  if (!ac) return;
  engine.frequency.setTargetAtTime(freq, ac.currentTime, 0.1);
  engineGain.gain.setTargetAtTime(on ? vol : 0, ac.currentTime, 0.1);
}
