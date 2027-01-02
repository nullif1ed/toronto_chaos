// Loads the vehicle models built by tools/build-models.mjs.
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';

const NAMES = ['sedan', 'coupe', 'taxi', 'suv', 'crossover', 'pickup', 'van', 'bus', 'police', 'swat', 'jltv', 'huey', 'apache', 'tank', 'apc', 'mrap'];
export const MODELS = {};

export async function loadModels() {
  const loader = new GLTFLoader();
  await Promise.all(NAMES.map(async name => {
    const { scene } = await loader.loadAsync(`assets/models/${name}.glb`);
    scene.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      o.material.envMapIntensity = 0.9;
      // no face culling: hollow shells show their insides once panels come off
      o.material.side = 2;
    });
    MODELS[name] = scene;
  }));
}
