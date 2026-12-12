import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

// Generated models from public/models (meshopt + webp). Each loads once; callers get clones.
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<THREE.Object3D>>();
let loaded = 0;
/** Bumps whenever a model lands, so the board knows to redraw. */
export const modelsLoaded = () => loaded;

function load(key: string) {
  if (!cache.has(key))
    cache.set(
      key,
      loader.loadAsync(`${import.meta.env.BASE_URL}models/${key}.glb`).then((gltf) => {
        const root = gltf.scene;
        // Lambert like the rest of the table: cheaper on phones and lit the same way.
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) m.material = new THREE.MeshLambertMaterial({ map: (m.material as THREE.MeshStandardMaterial).map });
        });
        return root;
      }),
    );
  return cache.get(key)!;
}

/** A clone of model `key`, standing on y=0, centred, scaled to `h` tall or to fit `w` across (the smaller wins). */
export async function model(key: string, fit: { h?: number; w?: number }) {
  const obj = new THREE.Group().add((await load(key)).clone());
  obj.rotation.y = -Math.PI / 2; // generated models face +x; turn them to face south, toward the camera
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const s = Math.min(fit.h ? fit.h / size.y : Infinity, fit.w ? fit.w / Math.max(size.x, size.z) : Infinity);
  const centre = box.getCenter(new THREE.Vector3());
  obj.position.set(-centre.x * s, -box.min.y * s, -centre.z * s);
  obj.scale.setScalar(s);
  const g = new THREE.Group();
  g.add(obj);
  loaded++;
  return g;
}
