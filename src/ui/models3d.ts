import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

// Generated models from public/models (meshopt + webp). Each loads once; callers get clones.
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<THREE.Object3D>>();
let loaded = 0;
/** Bumps whenever a model lands, so the board knows to redraw. */
export const modelsLoaded = () => loaded;

const texLoader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();
function tex(file: string, srgb: boolean, onLoad: (t: THREE.Texture) => void) {
  const cached = texCache.get(file);
  if (cached) return onLoad(cached);
  texLoader.load(`${import.meta.env.BASE_URL}tex/${file}.webp`, (t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    texCache.set(file, t);
    onLoad(t);
  });
}
/** Give `mat` the PBR surface `key` (colour + normal map from public/tex), repeated `rx` by `ry` times and tinted `tint`. Missing files leave it as it was. */
export function surface(mat: THREE.MeshStandardMaterial, key: string, rx = 1, ry = 1, normal = 1, tint = '#ffffff') {
  const fit = (t: THREE.Texture) => {
    const c = t.clone(); // repeat is per texture, so each surface gets its own view of the shared image
    c.repeat.set(rx, ry);
    return c;
  };
  tex(key, true, (t) => { mat.map = fit(t); mat.color.set(tint); mat.needsUpdate = true; loaded++; });
  tex(`${key}-n`, false, (t) => { mat.normalMap = fit(t); mat.normalScale.setScalar(normal); mat.needsUpdate = true; loaded++; });
  return mat;
}

/** Every opaque mesh under `root` casts and takes shadow; textures stay sharp at a slant. */
export function shade(root: THREE.Object3D, anisotropy: number) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.transparent) return;
    m.castShadow = m.receiveShadow = true;
    if (mat.map) mat.map.anisotropy = anisotropy;
  });
}

function load(key: string) {
  if (!cache.has(key))
    cache.set(
      key,
      loader.loadAsync(`${import.meta.env.BASE_URL}models/${key}.glb`).then((gltf) => {
        const root = gltf.scene;
        // Models made with PBR maps keep their own material; the rest carry base colour only and get a soft matte finish.
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          const own = m.material as THREE.MeshStandardMaterial;
          if (m.isMesh && !own.roughnessMap) m.material = new THREE.MeshStandardMaterial({ map: own.map, roughness: 0.75 });
        });
        shade(root, 4);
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
