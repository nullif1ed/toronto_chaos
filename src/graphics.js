// Graphics modes. "Photorealistic" adds a captured sky, photo textures and
// screen-space effects and is sized for an Apple M-series laptop or better.
import * as THREE from '../vendor/three.module.min.js';
import { EffectComposer } from '../vendor/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/addons/postprocessing/RenderPass.js';
import { GTAOPass } from '../vendor/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from '../vendor/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/addons/postprocessing/OutputPass.js';
import { ShaderPass } from '../vendor/addons/postprocessing/ShaderPass.js';
import { HDRLoader } from '../vendor/addons/loaders/HDRLoader.js';

const requested = new URLSearchParams(location.search).get('gfx');
const saved = (() => { try { return localStorage.getItem('gfx'); } catch { return null; } })();
export const GFX = (requested || saved) === 'standard' ? 'standard' : 'photo';
export const PHOTO = GFX === 'photo';
export function rememberGraphics() { try { localStorage.setItem('gfx', GFX); } catch { /* private window */ } }

export async function loadAssets() {
  const loader = new THREE.TextureLoader(), assets = {};
  await Promise.all(['asphalt', 'sidewalk', 'plaza', 'pavement', 'grass', 'brick', 'brick2', 'stone', 'concrete', 'wood', 'gravel'].map(async name => {
    const [color, normal] = await Promise.all(['color', 'normal'].map(kind => loader.loadAsync(`assets/${name}_${kind}.jpg`)));
    color.colorSpace = THREE.SRGBColorSpace;
    for (const t of [color, normal]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; }
    assets[name] = { color, normal };
  }));
  const sky = await new HDRLoader().setDataType(THREE.FloatType).loadAsync('assets/sky.hdr');
  // Find the sun so shadows fall the right way, then cap it: the directional
  // light supplies direct sunlight, the sky capture only the ambient light.
  const { data, width, height } = sky.image;
  let best = 0, at = 0;
  for (let i = 0; i < data.length; i += 4) {
    const l = data[i] + data[i + 1] + data[i + 2];
    if (l > best) { best = l; at = i / 4; }
    const m = Math.max(data[i], data[i + 1], data[i + 2]);
    if (m > 12) for (let k = 0; k < 3; k++) data[i + k] *= 12 / m;
  }
  const u = (at % width + 0.5) / width, row = (Math.floor(at / width) + 0.5) / height;
  // inverse of three.js equirectangular mapping (the loader's rows run top down)
  const el = (0.5 - row) * Math.PI, az = (u - 0.5) * Math.PI * 2;
  assets.sun = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
  sky.mapping = THREE.EquirectangularReflectionMapping;
  sky.magFilter = sky.minFilter = THREE.LinearFilter;
  sky.needsUpdate = true;
  assets.sky = sky;
  return assets;
}

// Gentle filmic finish: contrast, vignette and a trace of sensor grain
const Grade = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time; varying vec2 vUv;
    void main(){ vec4 c=texture2D(tDiffuse,vUv);
      float l=dot(c.rgb,vec3(.299,.587,.114)); c.rgb=mix(vec3(l),c.rgb,.94);
      c.rgb=mix(c.rgb, c.rgb*c.rgb*(3.-2.*c.rgb), .18);
      vec2 d=vUv-.5; c.rgb*=1.-dot(d,d)*.35;
      c.rgb+=(fract(sin(dot(vUv+fract(time),vec2(12.9898,78.233)))*43758.5453)-.5)*.018;
      gl_FragColor=c; }`,
};

export function createPipeline(renderer, scene, camera) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, size.x, size.y);
  ao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.5, thickness: 1.5, scale: 1, samples: 12 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  composer.addPass(ao);
  const bloom = new UnrealBloomPass(size.clone(), 0.28, 0.5, 1.4);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(Grade);
  composer.addPass(grade);
  let lighten = 0;
  return {
    resize() { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight); },
    render(time) { grade.uniforms.time.value = time; composer.render(); },
    // drop the costliest effects one at a time on machines that cannot keep up
    reduce() { if (lighten === 0) ao.enabled = false; else if (lighten === 1) bloom.enabled = false; else return false; lighten++; return true; },
  };
}
