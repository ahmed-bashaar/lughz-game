import * as THREE from 'three';
import type { Room } from '../game/data';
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
    const [sx, sz] = rot ? [x, z + o] : [x + o, z];
    glb(g, 'floorseat', sx, sz, { w: step * 0.98 }, (s) => box(s, rot ? 0.6 : step, 0.22, rot ? step : 0.6, C.red, sx, 0, sz), rot);
  }
}
function palm(g: G, x: number, z: number, y = 0, h = 2.4) {
  glb(g, 'palm', x, z, { h }, (s) => cyl(s, 0.07, 0.12, 1.5, C.wood, x, y, z, 8), (x * 7 + z * 3) % 6, y);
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
const pouf = (g: G, x: number, z: number) => glb(g, 'pouf', x, z, { w: 0.6 }, (s) => cyl(s, 0.28, 0.3, 0.32, C.clay, x, 0, z, 16));
const E = Math.PI / 2; // turn a model to face east (-E: west)

/** Furniture for one room, plus the spots its lanterns light.
 * Room sizes come from the board map; pieces use the south-west (suspects) and east (weapons),
 * and the north wall's middle holds the room's painting. Suspects stand in the middle, so furniture keeps to the walls. */
export function furnish(room: Room, w: number, h: number): { group: G; lights: THREE.Vector3[] } {
  const g = new THREE.Group();
  const lights: THREE.Vector3[] = [];
  switch (room) {
    case 'maktaba': // 8x6
      for (const x of [0.6, 1.7, 5.3, 6.4]) glb(g, 'bookcase', x, 0.3, { h: 1.6, w: 1.0 }, (s) => shelf(s, 1.0, x, 0.3));
      rug(g, 2.6, 1.46, 'rug-wine', 3.5, 2.4, C.deepRed);
      glb(g, 'lectern', 3.5, 1.5, { h: 0.95 }, (s) => {
        box(s, 0.45, 0.75, 0.35, C.wood, 3.5, 0, 1.5); box(s, 0.6, 0.06, 0.45, C.darkWood, 3.5, 0.75, 1.5).rotation.x = -0.4;
        box(s, 0.42, 0.04, 0.3, C.cream, 3.5, 0.79, 1.5).rotation.x = -0.4;
      });
      for (const z of [1.8, 2.9, 4.0]) {
        glb(g, 'bookcase', 0.3, z, { h: 1.6, w: 1.0 }, (s) => shelf(s, 1.0, 0.3, z), E);
        glb(g, 'bookcase', w - 0.3, z, { h: 1.6, w: 1.0 }, (s) => shelf(s, 1.0, w - 0.3, z), -E);
      }
      pouf(g, 2.0, h - 0.6); pouf(g, w - 2.0, h - 0.6);
      lights.push(lantern(g, 0.4, 0, 1.0));
      break;
    case 'majlis': // 8x6
      rug(g, 3.2, 3.2, 'rug-majlis', 2.5, 3.2);
      seats(g, w - 0.6, w / 2, 0.45);
      seats(g, 2.6, 0.45, 2.3, E);
      glb(g, 'traytable', 2.3, 2.8, { w: 1.2 }, (s) => {
        cyl(s, 0.12, 0.16, 0.3, C.darkWood, 2.3, 0, 2.8, 10); cyl(s, 0.55, 0.55, 0.05, C.brass, 2.3, 0.3, 2.8, 24);
        cyl(s, 0.07, 0.1, 0.22, C.brass, 2.1, 0.35, 2.7, 10); cyl(s, 0.06, 0.06, 0.08, C.cream, 2.5, 0.35, 2.9, 8);
      });
      for (const z of [1.3, 2.4, 3.5]) pouf(g, w - 0.5, z);
      urn(g, w - 0.4, h - 0.45, 0.8); urn(g, 0.45, h - 0.45, 0.7, 1);
      glb(g, 'traytable', w - 1.6, h - 0.8, { w: 0.9 }, () => {});
      lights.push(lantern(g, 2.5, 1.5, 2.2));
      break;
    case 'diwan': // 10x6
      for (const x of [0.35, w - 0.35]) column(g, x, 0.35);
      glb(g, 'sofa', w / 2, 0.5, { w: 2.8 }, (s) => { box(s, 3.4, 0.3, 0.7, C.red, w / 2, 0, 0.55); box(s, 3.4, 0.5, 0.18, C.deepRed, w / 2, 0, 0.18); });
      rug(g, 3.0, 1.69, 'rug-indigo', w / 2, 2.3, C.indigo);
      glb(g, 'sofa', 0.5, 1.9, { w: 2.0 }, () => {}, E);
      glb(g, 'sofa', w - 0.5, 1.9, { w: 2.0 }, () => {}, -E);
      for (const x of [1.7, w - 1.7]) glb(g, 'traytable', x, 1.4, { w: 0.7 }, () => {});
      urn(g, 1.4, 4.5, 0.8); urn(g, w - 1.4, 4.5, 0.8, 2);
      lights.push(lantern(g, w / 2, 1.5, 1.9));
      break;
    case 'bustan': // 9x8
      palm(g, 0.7, 0.7); palm(g, 4.3, 0.7);
      glb(g, 'tierfountain', 2.1, 2.7, { w: 1.7 }, (s) => fountain(s, 2.1, 2.7, 0.7));
      for (const [x, z] of [[0.5, 4.0], [0.45, 1.9], [0.5, 6.0], [0.5, h - 0.5], [2.5, h - 0.5], [5.5, h - 0.5], [w - 1.5, h - 0.5], [6.5, 0.6], [w - 0.5, 2.5]]) tree(g, x, z);
      lights.push(lantern(g, w - 0.4, 0, 5.0));
      break;
    case 'sahn': // 9x5
      // The pieces gather in the middle row, so the fountain sits south of them.
      glb(g, 'starfountain', w / 2, 4.1, { w: 1.7 }, (s) => fountain(s, w / 2, 4.1, 0.7, 8, C.blue));
      for (const x of [1.5, w - 1.5]) tree(g, x, h - 0.5, 1.1);
      for (const x of [0.35, w - 0.35]) column(g, x, 0.35);
      for (const [x, z] of [[1.6, 0.5], [7.4, 0.5], [w - 0.5, h - 0.5]]) plant(g, x, z);
      lights.push(new THREE.Vector3(w / 2, 1.6, 3.6));
      break;
    case 'qaa': // 9x6
      rug(g, 7.4, 0.93, 'rug-runner', 4.0, 1.3);
      for (let i = 0; i < 8; i++) {
        const x = 0.8 + i * 0.9;
        glb(g, 'feasttray', x, 1.3, { w: 0.75 }, (s) => {
          cyl(s, 0.28, 0.28, 0.04, C.brass, x, 0.03, 1.3, 20);
          ball(s, 0.11, [C.clay, C.sand, C.green][i % 3], x, 0.06, 1.3, 0.6);
        }, i * 1.7, 0.03);
      }
      seats(g, 7.4, 4.0, 0.45, 0, 0.92);
      for (const z of [2.5, 3.6]) { pouf(g, 0.45, z); pouf(g, w - 0.45, z); }
      urn(g, 0.45, h - 0.45, 0.8); urn(g, w - 0.45, h - 0.45, 0.8, 1.5);
      lights.push(lantern(g, 2.2, 1.5, 1.6));
      break;
    case 'matbakh': // 9x10
      glb(g, 'oven', 0.9, 0.9, { h: 1.6, w: 1.5 }, (s) => { ball(s, 0.8, C.clay, 0.9, 0, 0.9, 0.85); ball(s, 0.28, '#ff7a2a', 1.4, 0.05, 1.35, 0.7, true); }, Math.PI / 4);
      glb(g, 'kitchentable', 3.0, 1.5, { w: 1.7 }, (s) => {
        box(s, 1.6, 0.08, 0.7, C.wood, 3.0, 0.62, 1.5); for (const [x, z] of [[2.3, 1.25], [3.7, 1.25], [2.3, 1.75], [3.7, 1.75]]) box(s, 0.08, 0.62, 0.08, C.darkWood, x, 0, z);
        cyl(s, 0.2, 0.17, 0.26, C.copper, 2.6, 0.7, 1.45, 14); cyl(s, 0.15, 0.15, 0.15, C.copper, 3.2, 0.7, 1.6, 14); jar(s, 3.6, 1.4, 0.55, C.clay, 0.7);
      });
      glb(g, 'spiceshelf', 4.8, 0.2, { h: 1.05 }, (s) => box(s, 1.6, 0.08, 0.35, C.darkWood, 4.8, 1.0, 0.2), 0, 0.3);
      glb(g, 'kitchentable', 6.6, h - 1.4, { w: 1.7 }, () => {});
      for (const z of [3.5, 4.3, 5.1]) urn(g, 0.4, z, 0.7, z);
      sack(g, 0.6, h - 0.5); sack(g, 1.3, h - 0.45, 1); chest(g, w - 0.6, 4.0, -E);
      lights.push(new THREE.Vector3(1.4, 0.6, 1.4));
      break;
    case 'makhzan': // 12x6
      // The top row is open only in the middle, so the stores sit one row down.
      chest(g, 0.6, 1.4); chest(g, 1.65, 1.4); chest(g, 0.6, 1.4, 0.15, 0.6); chest(g, w - 0.6, 1.4);
      chest(g, w - 0.6, h - 0.5); chest(g, w - 1.65, h - 0.5, -0.1); chest(g, w - 0.6, h - 0.5, 0.2, 0.6);
      sack(g, 2.7, 1.5, 0.6); sack(g, 2.5, 2.2, -0.8); sack(g, w - 0.6, 2.3, 2); sack(g, 0.6, h - 0.6); sack(g, 1.3, h - 0.5, 1); sack(g, 0.5, 3.6, 2.5);
      urn(g, 4.5, 0.45, 0.95); urn(g, 7.5, 0.45, 1.1, 1.2); urn(g, w - 1.6, 1.3, 0.9, 2.4); urn(g, 3.5, h - 0.45, 1.0); urn(g, 8.5, h - 0.45, 0.9, 2);
      lights.push(lantern(g, 0.4, 0, 1.4));
      break;
    case 'sath': // 8x7
      seats(g, 4.4, w / 2, 0.45);
      rug(g, 2.6, 1.46, 'rug-indigo', w / 2, 2.0, C.indigo);
      glb(g, 'traytable', w / 2, 2.0, { w: 0.9 }, (s) => cyl(s, 0.4, 0.4, 0.05, C.brass, w / 2, 0.2, 2.0, 20));
      for (const x of [w / 2 - 1.7, w / 2 + 1.7]) pouf(g, x, 2.3);
      tree(g, 0.5, h - 0.5, 1.2); tree(g, w - 0.5, h - 0.5, 1.2); urn(g, 0.45, 3.0, 0.7); urn(g, w - 0.45, 3.0, 0.7, 2);
      lights.push(lantern(g, 0.4, 0, 0.4), lantern(g, w - 0.4, 0, 0.4));
      break;
  }
  return { group: g, lights };
}

/** The plaza's fountain, filling the 2x2 block in the middle where everyone starts; origin at its centre. */
export function plazaFountain(): G {
  const g = new THREE.Group();
  glb(g, 'starfountain', 0, 0, { w: 2.0 }, (s) => fountain(s, 0, 0, 0.85, 8, C.blue));
  for (let i = 0; i < 4; i++) lantern(g, Math.cos(i * Math.PI / 2 + Math.PI / 4) * 0.9, 0.12, Math.sin(i * Math.PI / 2 + Math.PI / 4) * 0.9);
  return g;
}

/** The garden around the house, so the table sits in grounds rather than a void: lawn, a hedge ring, trees. Origin at the board's centre. */
export function grounds(half: number): G {
  const g = new THREE.Group();
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), surface(new THREE.MeshStandardMaterial({ color: '#1b2a19', roughness: 1 }), 'bustan', 30, 30, 1, '#6f8a6c'));
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.y = -0.12;
  g.add(lawn);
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
  for (let i = 0; i < 28; i++) {
    const a = rnd() * Math.PI * 2;
    const d = half + 3.5 + rnd() * 7;
    const [x, z] = [Math.cos(a) * d * 1.05, Math.sin(a) * d];
    if (i % 3) glb(g, 'pomegranate', x, z, { h: 1.6 + rnd(), w: 2.4 }, (s) => ball(s, 0.6, C.green, x, -0.12, z, 0.9), 0, -0.12);
    else palm(g, x, z, -0.12, 2.6 + rnd());
  }
  return g;
}
