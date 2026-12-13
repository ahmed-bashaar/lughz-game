import * as THREE from 'three';
import { SIZE, isGarden, type Room } from '../game/data';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { model, surface } from './models3d';

// Room furniture built from simple shapes, coloured from the art's palette.
// Coordinates are room-local cells: x east, z south, y up; origin at the room's north-west corner.
// Pieces stand in the south-west (suspects) and east (weapons), so props keep to the walls.

const C = {
  wood: '#6b4428', darkWood: '#4a2e1b', red: '#8e2a2a', deepRed: '#5e1c22', gold: '#d4a63c', brass: '#c99a34',
  cream: '#efe3c6', sand: '#d9c39a', stone: '#9b8f80', indigo: '#2f2452', blue: '#3a5f9a', water: '#3a7ca5',
  green: '#2f6b45', leaf: '#3f8a4a', clay: '#b5653a', copper: '#b8693a', teal: '#2a8f8f',
};
const mats = new Map<string, THREE.Material>();
const mat = (color: string, glow = false) => {
  const k = color + glow;
  if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial(glow ? { color, emissive: color, emissiveIntensity: 1.2 } : { color }));
  return mats.get(k)!;
};

type G = THREE.Group;
function box(g: G, w: number, h: number, d: number, color: string, x: number, y: number, z: number, glow = false) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, glow));
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}
function cyl(g: G, rt: number, rb: number, h: number, color: string, x: number, y: number, z: number, seg = 16, glow = false) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(color, glow));
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}
function ball(g: G, r: number, color: string, x: number, y: number, z: number, sy = 1, glow = false) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat(color, glow));
  m.scale.y = sy;
  m.position.set(x, y + r * sy, z);
  g.add(m);
  return m;
}
/** A photographed rug (public/tex/rug-*), flat on the floor; `color` shows until it loads. */
function rug(g: G, w: number, d: number, key: string, x: number, z: number, color = C.red) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), surface(new THREE.MeshStandardMaterial({ color, roughness: 1 }), key));
  m.position.set(x, 0.022, z);
  g.add(m);
}
/** Generated model `key` at (x, y, z), turned by `rot`. `blocks` draws stand-in shapes (room coordinates) until it loads, or for good if it can't. */
function glb(g: G, key: string, x: number, z: number, fit: { h?: number; w?: number }, blocks: (s: G) => void, rot = 0, y = 0, glow = '') {
  const spot = new THREE.Group();
  spot.position.set(x, y, z); // the board keeps or drops furniture by this position
  const stand = new THREE.Group();
  stand.position.set(-x, -y, -z);
  blocks(stand);
  spot.add(stand);
  g.add(spot);
  model(key, fit)
    .then((m) => {
      m.rotation.y = rot;
      if (glow)
        m.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const lit = (mesh.material as THREE.MeshStandardMaterial).clone();
          Object.assign(lit, { emissive: new THREE.Color(glow), emissiveMap: lit.map, emissiveIntensity: 1.6 });
          mesh.material = lit;
        });
      spot.remove(stand);
      spot.add(m);
    })
    .catch(() => {}); // offline or missing: the blocks stay
}
/** Water arcing out of a fountain's spout at height `top` and falling back `drop` into its basin, `reach` out.
 * The board calls userData.animate(seconds) each frame. */
function spray(g: G, x: number, z: number, top: number, reach: number, drop: number) {
  const N = 60;
  const pos = new Float32Array(N * 3);
  const pts = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)),
    new THREE.PointsMaterial({ color: '#d8f0ff', size: 0.045, transparent: true, opacity: 0.75, depthWrite: false }),
  );
  pts.frustumCulled = false; // the drops move, so the geometry's bounds never settle
  pts.position.set(x, top, z);
  const seeds = Array.from({ length: N }, (_, i) => [i / N, (i * 2.399) % (Math.PI * 2), 0.75 + ((i * 7) % 10) / 40]);
  pts.userData.animate = (t: number) => {
    seeds.forEach(([phase, ang, sp], i) => {
      const f = (t * 0.8 + phase) % 1; // each drop's life, spout to basin
      pos[i * 3] = Math.cos(ang) * f * reach * sp;
      pos[i * 3 + 1] = 0.3 * f - (0.3 + drop) * f * f;
      pos[i * 3 + 2] = Math.sin(ang) * f * reach * sp;
    });
    pts.geometry.attributes.position.needsUpdate = true;
  };
  g.add(pts);
}
/** A hanging or standing lantern. Returns where its light sits. */
function lantern(g: G, x: number, y: number, z: number) {
  glb(g, 'lantern', x, z, { h: 0.55 }, (s) => {
    cyl(s, 0.12, 0.16, 0.05, C.brass, x, y, z, 8);
    cyl(s, 0.11, 0.11, 0.26, '#ffbf5a', x, y + 0.05, z, 8, true);
    cyl(s, 0.02, 0.14, 0.12, C.brass, x, y + 0.31, z, 8);
  }, 0, y, '#ffb35c');
  return new THREE.Vector3(x, y + 0.2, z);
}
function shelf(g: G, w: number, x: number, z: number, books = true) {
  box(g, w, 1.3, 0.4, C.darkWood, x, 0, z);
  if (books)
    [C.red, C.blue, C.green, C.cream].forEach((col, r) => r < 3 && box(g, w - 0.12, 0.28, 0.06, [C.red, C.indigo, C.green][(r + Math.round(x)) % 3], x, 0.14 + r * 0.4, z + 0.2));
}
/** A run of majlis floor seats `len` long, centred on (x, z), backs to the wall behind `rot`. */
function seats(g: G, len: number, x: number, z: number, rot = 0, size = 1.15) {
  const n = Math.max(1, Math.round(len / size));
  const step = len / n;
  for (let i = 0; i < n; i++) {
    const o = -len / 2 + step * (i + 0.5);
    const side = Math.abs(Math.sin(rot)) > 0.5; // along an east or west wall
    const [sx, sz] = side ? [x, z + o] : [x + o, z];
    glb(g, 'floorseat', sx, sz, { w: step * 0.98 }, (s) => box(s, side ? 0.6 : step, 0.22, side ? step : 0.6, C.red, sx, 0, sz), rot);
  }
}
let flagMat: THREE.Material | undefined;
const flagstone = () => (flagMat ??= surface(new THREE.MeshStandardMaterial({ roughness: 0.9 }), 'plaster', 0.5, 0.5, 1.4, '#b9ae9c'));
/** A walk of flat, slightly uneven stepping stones from (x0, z0) to (x1, z1). */
function path(g: G, x0: number, z0: number, x1: number, z1: number) {
  const n = Math.max(2, Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.5));
  for (let i = 0; i <= n; i++) {
    const t = i / n, k = Math.sin(i * 2.7 + x0);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.2 + 0.03 * k, 0.21 + 0.03 * k, 0.04, 7), flagstone());
    m.position.set(x0 + (x1 - x0) * t + 0.05 * k, 0.025, z0 + (z1 - z0) * t - 0.05 * k);
    m.rotation.y = i * 1.3;
    m.scale.x = 1.15;
    g.add(m);
  }
}
/** A paved round of stone under a fountain. */
function paving(g: G, x: number, z: number, r: number, seg = 24) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.03, seg), flagstone());
  m.position.set(x, 0.02, z);
  g.add(m);
}
function palm(g: G, x: number, z: number, y = 0, h = 2.4) {
  glb(g, 'palm', x, z, { h }, (s) => cyl(s, 0.07, 0.12, 1.5, C.wood, x, y, z, 8), (x * 7 + z * 3) % 6, y);
}
/** A flat gallery roof along the north wall, resting on the columns, with a gilt fascia along its front. */
function arcadeRoof(g: G, x0: number, x1: number, d: number, top: number) {
  const w = x1 - x0;
  const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), surface(new THREE.MeshStandardMaterial({ roughness: 0.9 }), 'plaster', 2, 0.4, 0.6, '#d8ccb4'));
  slab.position.set(x0 + w / 2, top + 0.06, d / 2);
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(w, 0.07, 0.04), new THREE.MeshStandardMaterial({ color: C.gold, metalness: 0.7, roughness: 0.35 }));
  fascia.position.set(x0 + w / 2, top + 0.06, d - 0.02);
  slab.castShadow = fascia.castShadow = true;
  g.add(slab, fascia);
}
const column = (g: G, x: number, z: number) => glb(g, 'column', x, z, { h: 1.65 }, (s) => cyl(s, 0.14, 0.17, 1.5, C.cream, x, 0, z, 12));
const plant = (g: G, x: number, z: number, h = 0.85) => glb(g, 'pottedplant', x, z, { h }, (s) => ball(s, 0.3, C.leaf, x, 0.25, z, 1.1), x);
function fountain(g: G, x: number, z: number, r: number, seg = 24, rim = C.stone) {
  cyl(g, r, r * 1.08, 0.3, rim, x, 0, z, seg);
  cyl(g, r * 0.85, r * 0.85, 0.02, C.water, x, 0.3, z, seg);
  cyl(g, 0.08, 0.14, 0.55, rim, x, 0.3, z, 8);
  cyl(g, 0.26, 0.2, 0.06, rim, x, 0.85, z, 12);
}
function jar(g: G, x: number, z: number, s = 1, color = C.clay, y = 0) {
  ball(g, 0.22 * s, color, x, y, z, 1.3);
  cyl(g, 0.08 * s, 0.12 * s, 0.18 * s, color, x, y + 0.5 * s, z, 10);
}

const tree = (g: G, x: number, z: number, h = 1.3) =>
  glb(g, 'pomegranate', x, z, { h, w: h * 0.92 }, (s) => { ball(s, 0.36, C.green, x, 0, z, 0.9); ball(s, 0.07, C.red, x + 0.2, 0.45, z + 0.2); }); // flat-ish: keep it facing the camera
const urn = (g: G, x: number, z: number, h = 0.9, rot = 0) => glb(g, 'jar', x, z, { h }, (s) => jar(s, x, z, h * 1.35), rot);
const sack = (g: G, x: number, z: number, rot = 0) => glb(g, 'sack', x, z, { h: 0.6 }, (s) => ball(s, 0.3, C.sand, x, 0, z, 0.85), rot);
const chest = (g: G, x: number, z: number, rot = 0, y = 0) =>
  glb(g, 'chest', x, z, { w: 1.0 }, (s) => { box(s, 1.0, 0.55, 0.6, C.wood, x, y, z); box(s, 1.03, 0.06, 0.63, C.gold, x, y + 0.42, z); }, rot, y);
const E = Math.PI / 2; // turn a model to face east (-E: west, N: north; 0 faces south)
const N = Math.PI;
const piece = (key: string, fit: { h?: number; w?: number }) => (g: G, x: number, z: number, rot = 0) => glb(g, key, x, z, fit, () => {}, rot);
const sufra = piece('sufra', { w: 2.8 });
const cabinet = piece('cabinet', { w: 1.2 });
const counter = piece('counter', { w: 1.4 });
const desk = piece('desk', { w: 1.3 });
const storeshelf = piece('storeshelf', { h: 1.7 });
const bench = piece('bench', { w: 1.6 });
const brazier = piece('brazier', { w: 0.6 });
const armchair = piece('armchair', { h: 1.0 });
const lectern = piece('lectern', { h: 1.1 });
const tray = (g: G, x: number, z: number, w = 0.6) => glb(g, 'traytable', x, z, { w }, (s) => cyl(s, w / 2, w / 2, 0.3, C.brass, x, 0, z, 16));
/** A small jar standing on a surface `y` high. */
const pot = (g: G, x: number, z: number, y: number, h = 0.3, rot = 0) => glb(g, 'jar', x, z, { h }, (s) => jar(s, x, z, h * 1.35, C.copper, y), rot, y);
/** A globe on a turned wooden stand. */
function globe(g: G, x: number, z: number) {
  cyl(g, 0.16, 0.2, 0.04, C.darkWood, x, 0, z, 16);
  cyl(g, 0.03, 0.04, 0.6, C.darkWood, x, 0.04, z, 8);
  ball(g, 0.22, C.blue, x, 0.6, z);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.012, 6, 32), mat(C.brass));
  ring.position.set(x, 0.82, z);
  ring.rotation.set(0.4, 0, 0.2);
  g.add(ring);
}
/** A stack of books on the floor. */
function books(g: G, x: number, z: number, n = 4) {
  for (let i = 0; i < n; i++) box(g, 0.34 - (i % 2) * 0.05, 0.07, 0.24, [C.red, C.indigo, C.green, C.deepRed][i % 4], x + (i % 2) * 0.02, i * 0.07, z).rotation.y = i * 0.35;
}
/** A lamp on a stone post, for walks and terraces. */
function bollard(g: G, x: number, z: number) {
  cyl(g, 0.09, 0.12, 0.6, C.cream, x, 0, z, 8);
  lantern(g, x, 0.6, z);
}

/** Furniture for one room, plus the spots its lanterns light.
 * Room sizes come from the board map; pieces use the south-west (suspects) and east (weapons),
 * and the north wall's middle holds the room's painting. Suspects stand in the middle, so furniture keeps to the walls. */
export function furnish(room: Room, w: number, h: number): { group: G; lights: THREE.Vector3[] } {
  const g = new THREE.Group();
  const lights: THREE.Vector3[] = [];
  switch (room) {
    case 'maktaba': // 6x4 study: books on two walls, a writing desk, a reading chair
      for (const x of [0.6, 1.7, 2.8]) glb(g, 'bookcase', x, 0.3, { h: 1.6, w: 1.0 }, (s) => shelf(s, 1.0, x, 0.3));
      for (const z of [1.6, 2.7]) glb(g, 'bookcase', 0.3, z, { h: 1.6, w: 1.0 }, (s) => shelf(s, 1.0, 0.3, z), E);
      desk(g, w - 0.45, 1.6, -E);
      armchair(g, w - 1.3, 1.6, E);
      rug(g, 2.6, 1.46, 'rug-wine', 2.6, 2.2, C.deepRed);
      armchair(g, 3.0, h - 0.4, N);
      lectern(g, w - 0.6, h - 0.6, -E - 0.5);
      globe(g, w - 1.6, 0.5);
      books(g, 1.25, h - 0.35); books(g, 3.9, 0.85, 3);
      lantern(g, w - 0.45, 0, 0.45);
      lights.push(lantern(g, 0.4, 0, h - 0.4));
      break;
    case 'majlis': // 6x4 sitting room: floor seats round two walls, coffee on the brazier
      seats(g, 3.4, 3.9, 0.45);
      seats(g, 2.2, w - 0.45, 2.0, -E);
      rug(g, 3.0, 2.2, 'rug-majlis', 3.3, 2.0);
      glb(g, 'traytable', 3.9, 1.3, { w: 0.8 }, () => {});
      brazier(g, 0.5, 1.4);
      urn(g, w - 0.45, 0.45, 0.85);
      plant(g, 0.5, h - 0.5);
      tray(g, w - 1.3, 3.4, 0.5);
      lantern(g, w - 0.45, 0, h - 0.45);
      lights.push(lantern(g, 1.5, 0, 0.4));
      break;
    case 'diwan': // 10x6 reception hall: the host's sofa between armchairs, cabinets down the sides
      for (const x of [0.35, w - 0.35]) column(g, x, 0.35);
      glb(g, 'sofa', w / 2, 0.5, { w: 2.8 }, (s) => box(s, 3.4, 0.5, 0.7, C.red, w / 2, 0, 0.5));
      for (const x of [w / 2 - 2.3, w / 2 + 2.3]) armchair(g, x, 0.6);
      cabinet(g, 1.35, 3.6, E); cabinet(g, w - 1.35, 3.6, -E);
      plant(g, 1.4, 4.6); plant(g, w - 1.4, 4.6);
      urn(g, 3.4, 5.5, 0.8); urn(g, 6.6, 5.5, 0.8, 2); // either side of the way in
      rug(g, 3.6, 2.0, 'rug-indigo', w / 2, 2.4, C.indigo);
      for (const x of [w / 2 - 3.3, w / 2 + 3.3]) lantern(g, x, 0, 0.45);
      for (const x of [w / 2 - 2.3, w / 2 + 2.3]) tray(g, x, 1.45, 0.5);
      pot(g, 1.35, 3.6, 0.95); pot(g, w - 1.35, 3.6, 0.95, 0.3, 2); // on the cabinets
      lights.push(lantern(g, w / 2, 1.5, 1.9));
      break;
    case 'bustan': // 9x8 garden room: a fountain to sit by, palms in the corners
      paving(g, 1.9, 3.2, 1.25);
      glb(g, 'tierfountain', 1.9, 3.2, { w: 1.7 }, (s) => fountain(s, 1.9, 3.2, 0.7));
      spray(g, 1.9, 3.2, 1.3, 0.45, 0.45);
      // Stepping-stone walks from both doors to the fountain, and on to the benches.
      path(g, 0.25, 6.5, 2.2, 4.5); // in from the garden gate
      path(g, 6.8, 1.5, 3.1, 2.6); path(g, 7.8, 4.5, 3.1, 3.8); path(g, 5.3, 1.9, 5.4, 1.1);
      bench(g, 0.45, 2.4, E);
      bench(g, 5.4, 0.45);
      palm(g, 0.7, 0.7); palm(g, 6.4, h - 0.7); // the south-west corner is left clear for the gate
      for (const x of [2.0, 5.0]) tree(g, x, h - 0.5); // a row of pomegranates along the south wall
      tree(g, 7.5, 2.9);
      urn(g, 0.45, 1.5, 0.7); urn(g, 4.6, 0.45, 0.7, 1.4); // beside the benches
      bollard(g, 3.1, 4.6);
      lights.push(lantern(g, 4.4, 0, 5.3));
      break;
    case 'sahn': // 9x5 courtyard: an arcade on the north side, the fountain in the open
      for (const x of [1.35, 3.3, 7.0, w - 1.1]) column(g, x, 0.35); // the last one clear of the east gate's swing
      arcadeRoof(g, 1, w - 1, 0.75, 1.65); // from where the north row starts to just short of the east gate
      paving(g, 3.5, 3.9, 1.15, 8);
      glb(g, 'starfountain', 3.5, 3.9, { w: 1.7 }, (s) => fountain(s, 3.5, 3.9, 0.7, 8, C.blue));
      spray(g, 3.5, 3.9, 0.9, 0.6, 0.4);
      bench(g, w - 0.45, 2.0, -E);
      palm(g, 7.6, 3.8);
      for (const x of [2.3, 5.2]) plant(g, x, 0.9, 0.7); // potted between the arches
      plant(g, 0.45, 2.6);
      urn(g, w - 0.45, 0.9, 0.75);
      for (const x of [2.3, 5.2]) lantern(g, x, 1.2, 0.35); // hung under the arcade
      lights.push(new THREE.Vector3(3.5, 1.6, 3.4));
      break;
    case 'qaa': // 7x6 dining hall: a low table laid for a feast, seats along the wall, a sideboard
      seats(g, 3.0, 3.5, 0.45);
      sufra(g, 4.1, 1.35);
      for (let i = 0; i < 3; i++) {
        const x = 3.2 + i * 0.9;
        glb(g, 'feasttray', x, 1.35, { w: 0.6 }, () => {}, i * 1.7, 0.3);
      }
      cabinet(g, 3.6, h - 0.35, N);
      plant(g, w - 0.5, 0.5);
      rug(g, 3.6, 1.1, 'rug-runner', 4.1, 1.35, C.deepRed);
      pot(g, 3.2, h - 0.35, 0.95); pot(g, 4.0, h - 0.35, 0.95, 0.35, 1);
      plant(g, 0.5, h - 0.5); urn(g, w - 0.5, h - 0.5, 0.85);
      lantern(g, 0.45, 0, 0.45);
      lights.push(lantern(g, 4.1, 1.5, 2.2));
      break;
    case 'matbakh': // 7x8 kitchen: a counter under the spice shelf, the bread oven, a work table with stores
      counter(g, 3.0, 0.4);
      glb(g, 'spiceshelf', 4.8, 0.2, { h: 1.05 }, (s) => box(s, 1.6, 0.08, 0.35, C.darkWood, 4.8, 1.0, 0.2), 0, 0.3);
      glb(g, 'oven', 0.8, 3.0, { h: 1.6, w: 1.5 }, (s) => ball(s, 0.8, C.clay, 0.8, 0, 3.0, 0.85), Math.PI / 4);
      glb(g, 'kitchentable', 1.9, 5.9, { w: 1.6 }, (s) => box(s, 1.6, 0.08, 0.7, C.wood, 1.9, 0.62, 5.9), E);
      sack(g, 0.4, h - 0.5); sack(g, 0.45, h - 1.2, 1);
      urn(g, 0.4, 4.4, 0.75, 1);
      urn(g, 3.5, 5.0, 0.8);
      pot(g, 1.6, 5.9, 0.7); pot(g, 2.2, 5.85, 0.7, 0.25, 1); // on the work table
      sack(g, w - 0.5, h - 0.5, 2); urn(g, w - 0.5, h - 1.3, 0.7);
      brazier(g, 6.2, 0.5);
      lights.push(new THREE.Vector3(1.3, 0.6, 3.4));
      break;
    case 'makhzan': // 12x6 storeroom: shelves on the back wall, chests at one end, jars at the other; the middle row is the way through
      for (const x of [1.5, 2.7, 3.9, 8.1, 9.3, 10.5]) storeshelf(g, x, h - 0.35, N);
      chest(g, 0.6, 1.4, E); chest(g, 0.6, 2.4, E); chest(g, 0.6, 1.4, E + 0.1, 0.6);
      sack(g, 1.7, 1.3, 0.6); sack(g, 2.3, 1.5, 2); sack(g, 1.9, 2.1, 4);
      chest(g, w - 2.6, 1.3); urn(g, 6.0, h - 0.5, 1.0);
      urn(g, w - 0.5, 1.4, 1.1, 1.2); urn(g, w - 1.4, 1.3, 0.9, 2.4); urn(g, w - 0.5, 2.3, 0.95);
      sack(g, 5.0, h - 0.5, 1); sack(g, 7.0, h - 0.45, 3);
      lantern(g, 0.45, 0, h - 0.45); lantern(g, w - 0.45, 0, h - 0.45);
      lights.push(lantern(g, 6.0, 0, 1.3));
      break;
    case 'sath': // 6x5 roof terrace: low seats along the parapet, plants in pots
      seats(g, 2.4, w - 0.45, 2.8, -E);
      rug(g, 2.0, 1.4, 'rug-indigo', 3.6, 2.8, C.indigo);
      glb(g, 'traytable', 4.4, 2.8, { w: 0.7 }, () => {});
      plant(g, 2.5, h - 0.5); plant(g, w - 0.5, 0.5);
      bollard(g, 0.4, h - 0.4); bollard(g, w - 0.4, h - 0.4);
      urn(g, 0.45, 1.6, 0.7);
      lights.push(lantern(g, 1.4, 0, 0.4));
      break;
  }
  return { group: g, lights };
}

/** The plaza's fountain, filling the 2x2 block in the middle where everyone starts; origin at its centre. */
export function plazaFountain(): G {
  const g = new THREE.Group();
  glb(g, 'starfountain', 0, 0, { w: 2.0 }, (s) => fountain(s, 0, 0, 0.85, 8, C.blue));
  spray(g, 0, 0, 1.07, 0.7, 0.45);
  for (let i = 0; i < 4; i++) lantern(g, Math.cos(i * Math.PI / 2 + Math.PI / 4) * 0.9, 0.12, Math.sin(i * Math.PI / 2 + Math.PI / 4) * 0.9);
  return g;
}

/** The garden around the house, so the table sits in grounds rather than a void: lawn, a hedge ring, trees. Origin at the board's centre. */
export function grounds(half: number): G {
  const g = new THREE.Group();
  // The garden is the board's own: it ends at a carved walnut frame with a brass inlay, on a dark table.
  const B = half + 10.5;
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(2 * B, 2 * B), surface(new THREE.MeshStandardMaterial({ color: '#1b2a19', roughness: 1 }), 'bustan', (30 * B) / 45, (30 * B) / 45, 1, '#6f8a6c'));
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.y = -0.02;
  g.add(lawn);
  const table = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: '#1a0f09', roughness: 0.55, metalness: 0.1 }));
  table.rotation.x = -Math.PI / 2;
  table.position.y = -0.9;
  g.add(table);
  const walnut = new THREE.MeshStandardMaterial({ color: '#4a2a16', roughness: 0.5, metalness: 0.05 });
  const brass = new THREE.MeshStandardMaterial({ color: C.gold, metalness: 0.8, roughness: 0.3 });
  const W = 1.3; // the frame's width
  for (const s of [-1, 1])
    for (const [w, d, x, z] of [[2 * B + 2 * W, W, 0, s * (B + W / 2)], [W, 2 * B, s * (B + W / 2), 0]]) {
      const rail = new THREE.Mesh(new RoundedBoxGeometry(w, 1.25, d, 3, 0.12), walnut);
      rail.position.set(x, -0.9 + 0.625, z);
      // A brass line inlaid along the top, and a second, finer one nearer the garden.
      const inlay = new THREE.Mesh(new THREE.BoxGeometry(w === W ? 0.09 : w - 0.5, 0.02, w === W ? d - 0.5 : 0.09), brass);
      inlay.position.set(x, 0.36, z);
      const fine = new THREE.Mesh(new THREE.BoxGeometry(w === W ? 0.04 : w - 1.6, 0.02, w === W ? d - 1.6 : 0.04), brass);
      fine.position.set(x - (w === W ? s * 0.38 : 0), 0.36, z - (w === W ? 0 : s * 0.38));
      g.add(rail, inlay, fine);
    }
  // A brass eight-pointed star set into each corner of the frame.
  const star = new THREE.Shape(Array.from({ length: 16 }, (_, i) => new THREE.Vector2(Math.cos((i * Math.PI) / 8) * (i % 2 ? 0.34 : 0.45), Math.sin((i * Math.PI) / 8) * (i % 2 ? 0.34 : 0.45))));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(star, { depth: 0.03, bevelEnabled: false }).rotateX(-Math.PI / 2), brass);
    m.position.set(x * (B + W / 2), 0.35, z * (B + W / 2));
    g.add(m);
  }
  // A few palms in the corners where the house steps in.
  for (let y = 1; y < SIZE; y += 3)
    for (let x = 1; x < SIZE; x += 3) if (isGarden({ x, y })) palm(g, ((x + 0.5) * 2 * half) / SIZE - half, ((y + 0.5) * 2 * half) / SIZE - half, 0, 2.3);
  const r = half + 1.8;
  const hedge = surface(new THREE.MeshStandardMaterial({ color: '#21401f', roughness: 0.95 }), 'hedge', 6, 1, 1.5, '#9cb098');
  // Hedges on all four sides, broken by a gap in the middle of each like garden walks.
  for (const side of [-1, 1])
    for (const seg of [-1, 1]) {
      const len = half - 0.6;
      const mid = seg * (half / 2 + 0.6);
      for (const [w, d, x, z] of [[len, 0.8, mid, side * r], [0.8, len, side * r, mid]]) {
        const m = new THREE.Mesh(new RoundedBoxGeometry(w, 0.75, d, 3, 0.18), hedge);
        m.position.set(x, -0.12 + 0.375, z);
        g.add(m);
      }
    }
  // shortcut: a fixed scatter of trees, not a planned garden; fine for a backdrop.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.min(half + 3.5 + rnd() * 7, B - 2); // inside the frame
    const [x, z] = [Math.cos(a) * d * 1.05, Math.sin(a) * d];
    if (i % 3) glb(g, 'pomegranate', x, z, { h: 1.6 + rnd(), w: 2.4 }, (s) => ball(s, 0.6, C.green, x, -0.12, z, 0.9), 0, -0.12);
    else palm(g, x, z, -0.12, 2.6 + rnd());
  }

  // A gravel walk round the house, and four walks out through the hedge gaps to gates in an outer garden wall.
  const R = half + 6.5;
  const walk = (w: number, d: number, x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.03, d), flagstone());
    m.position.set(x, -0.005, z);
    m.receiveShadow = true;
    g.add(m);
  };
  const ring = half + 0.85;
  for (const s of [-1, 1]) {
    walk(2 * ring + 1, 1, 0, s * ring);
    walk(1, 2 * ring + 1, s * ring, 0);
    walk(1.6, R - ring, 0, (s * (R + ring)) / 2);
    walk(R - ring, 1.6, (s * (R + ring)) / 2, 0.5); // centred on the house's east and west gates
  }
  // Stone kerbs edging the walk round the house, open where the other walks cross.
  const kerb = new THREE.MeshStandardMaterial({ color: '#cfc2a8', roughness: 0.8 });
  const edge = (vertical: boolean, at: number, from: number, to: number) => {
    if (to - from < 0.05) return;
    const m = new THREE.Mesh(new THREE.BoxGeometry(vertical ? 0.08 : to - from, 0.07, vertical ? to - from : 0.08), kerb);
    m.position.set(vertical ? at : (from + to) / 2, 0.035, vertical ? (from + to) / 2 : at);
    g.add(m);
  };
  for (const s of [-1, 1]) {
    for (const o of [ring + 0.54, ring - 0.54]) {
      const n = o > ring ? ring + 0.58 : ring - 0.5;
      edge(false, s * o, -n, o > ring ? -0.85 : n); if (o > ring) edge(false, s * o, 0.85, n);
      edge(true, s * o, -n, -1.3); // clear of the house's gate and the walk out edge(true, s * o, 1.35, n);
    }
    for (const e of [-1, 1]) {
      bollard(g, s * (half + 1.8), e * (half + 1.8));
      for (const [x, z] of [[e * 1.25, s * (half + 1.85)], [s * (half + 1.85), 0.5 + e * 1.25]]) plant(g, x, z, 0.9);
    }
  }
  const plasterWall = surface(new THREE.MeshStandardMaterial({ roughness: 0.85 }), 'plaster', 2, 0.4, 0.6, '#e9dcc4');
  const gilt = new THREE.MeshStandardMaterial({ color: C.gold, metalness: 0.7, roughness: 0.35 });
  const GATE = 1.4; // half the gate's width
  for (const s of [-1, 1])
    for (const e of [-1, 1]) {
      const len = R - GATE;
      const mid = e * (GATE + len / 2);
      for (const [w, d, x, z] of [[len, 0.35, mid, s * R], [0.35, len, s * R, mid]]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 1.3, d), plasterWall);
        wall.position.set(x, 0.65, z);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.08, d + 0.06), gilt);
        cap.position.set(x, 1.34, z);
        g.add(wall, cap);
      }
      // Gate pillars topped with lanterns, and a cypress standing guard on each side.
      for (const [x, z] of [[e * GATE, s * R], [s * R, e * GATE]]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.7, 0.55), plasterWall);
        pillar.position.set(x, 0.85, z);
        g.add(pillar);
        lantern(g, x, 1.7, z);
        const [cx, cz] = x === e * GATE ? [e * (GATE + 0.9), s * (R - 1)] : [s * (R - 1), e * (GATE + 0.9)];
        const cypress = new THREE.Mesh(new THREE.CylinderGeometry(0, 0.42, 2.8, 10), hedge);
        cypress.position.set(cx, 1.4, cz);
        g.add(cypress);
      }
    }
  // Beds of flowers along the outer walks: pomegranate red, jasmine white, violet.
  const blooms: [number, number][] = [];
  for (const s of [-1, 1])
    for (const e of [-1, 1])
      for (let t = half + 2.6; t < R - 1.6; t += 0.55) {
        blooms.push([e * 1.25, s * t], [s * t, e * 1.25]);
      }
  const petals = ['#c8323a', '#f4efe4', '#8a5bb8', '#e0a030'];
  const flower = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 6, 4), new THREE.MeshStandardMaterial({ roughness: 0.7 }), blooms.length * 4);
  const leaf = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 6, 4), new THREE.MeshStandardMaterial({ color: '#2e5a2a', roughness: 0.9 }), blooms.length);
  const m4 = new THREE.Matrix4();
  blooms.forEach(([x, z], i) => {
    leaf.setMatrixAt(i, m4.makeScale(1, 0.6, 1).setPosition(x, 0.06, z));
    for (let k = 0; k < 4; k++) {
      const a = k * 1.7 + i;
      flower.setMatrixAt(i * 4 + k, m4.makeTranslation(x + Math.cos(a) * 0.12, 0.16 + (k % 2) * 0.04, z + Math.sin(a) * 0.12));
      flower.setColorAt(i * 4 + k, new THREE.Color(petals[(i + k) % petals.length]));
    }
  });
  g.add(leaf, flower);
  // Fireflies drifting over the garden.
  const N = 70;
  const home = Array.from({ length: N }, () => {
    const a = rnd() * Math.PI * 2;
    const d = half + 1.5 + rnd() * 6;
    return [Math.cos(a) * d, 0.4 + rnd() * 1.4, Math.sin(a) * d, rnd() * 10];
  });
  const fpos = new Float32Array(N * 3);
  const flies = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(fpos, 3)),
    new THREE.PointsMaterial({ color: '#e9ff9c', size: 0.11, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
  );
  flies.frustumCulled = false;
  flies.userData.animate = (t: number) => {
    home.forEach(([x, y, z, p], i) => {
      fpos[i * 3] = x + Math.sin(t * 0.3 + p) * 0.8;
      fpos[i * 3 + 1] = y + Math.sin(t * 0.7 + p * 2) * 0.25;
      fpos[i * 3 + 2] = z + Math.cos(t * 0.25 + p) * 0.8;
    });
    flies.geometry.attributes.position.needsUpdate = true;
    (flies.material as THREE.PointsMaterial).opacity = 0.6 + 0.3 * Math.sin(t * 2.1);
  };
  flies.userData.animate(0);
  g.add(flies);
  return g;
}
