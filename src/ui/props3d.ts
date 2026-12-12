import * as THREE from 'three';
import type { Room } from '../game/data';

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
  if (!mats.has(k)) mats.set(k, new THREE.MeshLambertMaterial(glow ? { color, emissive: color, emissiveIntensity: 1.2 } : { color }));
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
function rug(g: G, w: number, d: number, color: string, x: number, z: number) {
  box(g, w + 0.16, 0.02, d + 0.16, C.gold, x, 0.012, z);
  box(g, w, 0.025, d, color, x, 0.015, z);
}
/** A hanging or standing lantern: brass cage with a glowing core. Returns where its light sits. */
function lantern(g: G, x: number, y: number, z: number) {
  cyl(g, 0.12, 0.16, 0.05, C.brass, x, y, z, 8);
  cyl(g, 0.11, 0.11, 0.26, '#ffbf5a', x, y + 0.05, z, 8, true);
  cyl(g, 0.02, 0.14, 0.12, C.brass, x, y + 0.31, z, 8);
  return new THREE.Vector3(x, y + 0.2, z);
}
function shelf(g: G, w: number, x: number, z: number, books = true) {
  box(g, w, 1.3, 0.4, C.darkWood, x, 0, z);
  if (books)
    [C.red, C.blue, C.green, C.cream].forEach((col, r) => r < 3 && box(g, w - 0.12, 0.28, 0.06, [C.red, C.indigo, C.green][(r + Math.round(x)) % 3], x, 0.14 + r * 0.4, z + 0.2));
}
function cushion(g: G, w: number, d: number, x: number, z: number, color = C.red) {
  box(g, w, 0.22, d, color, x, 0, z);
  box(g, w, 0.04, d, C.gold, x, 0.22, z).scale.set(0.96, 1, 0.9);
}
function palm(g: G, x: number, z: number) {
  cyl(g, 0.07, 0.12, 1.5, C.wood, x, 0, z, 8);
  for (let i = 0; i < 6; i++) {
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.1, 4), mat(C.leaf));
    leaf.position.set(x + Math.cos((i * Math.PI) / 3) * 0.4, 1.5, z + Math.sin((i * Math.PI) / 3) * 0.4);
    leaf.rotation.set(Math.sin((i * Math.PI) / 3) * 1.2, 0, -Math.cos((i * Math.PI) / 3) * 1.2);
    g.add(leaf);
  }
}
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

/** Furniture for one room, plus the spots its lanterns light.
 * Room sizes come from the board map; pieces use the south-west (suspects) and east (weapons),
 * and the north wall's middle holds the room's painting. */
export function furnish(room: Room, w: number, h: number): { group: G; lights: THREE.Vector3[] } {
  const g = new THREE.Group();
  const lights: THREE.Vector3[] = [];
  switch (room) {
    case 'maktaba': // 7x5
      for (const x of [0.6, 1.7, 5.3, 6.4]) shelf(g, 1.0, x, 0.3);
      rug(g, 2.6, 1.4, C.deepRed, 3.5, 2.4);
      box(g, 0.45, 0.75, 0.35, C.wood, 3.5, 0, 1.5); box(g, 0.6, 0.06, 0.45, C.darkWood, 3.5, 0.75, 1.5).rotation.x = -0.4;
      box(g, 0.42, 0.04, 0.3, C.cream, 3.5, 0.79, 1.5).rotation.x = -0.4;
      lights.push(lantern(g, 0.4, 0, 1.3));
      break;
    case 'majlis': // 5x8
      rug(g, 3.2, 3.2, C.red, 2.5, 3.2);
      cushion(g, w - 0.4, 0.6, w / 2, 0.45); box(g, w - 0.4, 0.4, 0.16, C.deepRed, w / 2, 0, 0.1);
      cushion(g, 0.6, 2.6, 0.45, 2.3); box(g, 0.16, 0.4, 2.6, C.deepRed, 0.1, 0, 2.3);
      cyl(g, 0.12, 0.16, 0.3, C.darkWood, 2.3, 0, 2.8, 10); cyl(g, 0.55, 0.55, 0.05, C.brass, 2.3, 0.3, 2.8, 24);
      cyl(g, 0.07, 0.1, 0.22, C.brass, 2.1, 0.35, 2.7, 10); cyl(g, 0.06, 0.06, 0.08, C.cream, 2.5, 0.35, 2.9, 8);
      lights.push(lantern(g, 2.5, 1.5, 2.2));
      break;
    case 'diwan': // 6x5
      for (const x of [0.35, w - 0.35]) { cyl(g, 0.14, 0.17, 1.5, C.cream, x, 0, 0.35, 12); box(g, 0.42, 0.12, 0.42, C.gold, x, 1.5, 0.35); }
      box(g, 3.4, 0.3, 0.7, C.red, w / 2, 0, 0.55); box(g, 3.4, 0.5, 0.18, C.deepRed, w / 2, 0, 0.18);
      rug(g, 3.0, 1.6, C.indigo, w / 2, 2.3);
      lights.push(lantern(g, w / 2, 1.5, 1.9));
      break;
    case 'bustan': // 5x8
      palm(g, 0.7, 0.7); palm(g, 4.3, 0.7);
      fountain(g, 2.1, 2.7, 0.7);
      for (const [x, z] of [[0.5, 4.0], [w - 0.45, h - 0.45], [0.45, 1.9]]) { ball(g, 0.36, C.green, x, 0, z, 0.9); ball(g, 0.07, C.red, x + 0.2, 0.45, z + 0.2); ball(g, 0.07, C.red, x - 0.15, 0.55, z); }
      lights.push(lantern(g, w - 0.4, 0, 5.0));
      break;
    case 'sahn': // 9x7
      fountain(g, w / 2 + 0.3, 3.0, 0.9, 8, C.blue);
      for (const x of [0.35, w - 0.35]) cyl(g, 0.14, 0.17, 1.5, C.cream, x, 0, 0.35, 12);
      for (const [x, z] of [[1.6, 0.5], [7.4, 0.5], [w - 0.5, h - 0.5]]) { cyl(g, 0.2, 0.15, 0.3, C.clay, x, 0, z, 10); ball(g, 0.3, C.leaf, x, 0.25, z, 1.1); }
      lights.push(new THREE.Vector3(w / 2 + 0.3, 1.6, 3.0));
      break;
    case 'qaa': // 5x6
      rug(g, 3.6, 0.9, C.red, 2.2, 1.3);
      for (let i = 0; i < 4; i++) {
        cyl(g, 0.28, 0.28, 0.04, C.brass, 0.8 + i * 0.9, 0.03, 1.3, 20);
        ball(g, 0.11, [C.clay, C.sand, C.green][i % 3], 0.8 + i * 0.9, 0.06, 1.3, 0.6);
        cushion(g, 0.6, 0.4, 0.8 + i * 0.9, 0.45, C.deepRed);
      }
      lights.push(lantern(g, 2.2, 1.5, 1.6));
      break;
    case 'matbakh': // 6x5
      ball(g, 0.8, C.clay, 0.9, 0, 0.9, 0.85);
      ball(g, 0.28, '#ff7a2a', 1.4, 0.05, 1.35, 0.7, true);
      box(g, 1.6, 0.08, 0.7, C.wood, 3.0, 0.62, 1.5); for (const [x, z] of [[2.3, 1.25], [3.7, 1.25], [2.3, 1.75], [3.7, 1.75]]) box(g, 0.08, 0.62, 0.08, C.darkWood, x, 0, z);
      cyl(g, 0.2, 0.17, 0.26, C.copper, 2.6, 0.7, 1.45, 14); cyl(g, 0.15, 0.15, 0.15, C.copper, 3.2, 0.7, 1.6, 14); jar(g, 3.6, 1.4, 0.55, C.clay, 0.7);
      box(g, 1.6, 0.08, 0.35, C.darkWood, 4.8, 1.0, 0.2); for (let i = 0; i < 3; i++) jar(g, 4.3 + i * 0.5, 0.2, 0.55, [C.clay, C.teal, C.copper][i], 1.08);
      lights.push(new THREE.Vector3(1.4, 0.6, 1.4));
      break;
    case 'makhzan': // 5x6
      for (const [x, z, y] of [[0.75, 0.45, 0], [1.8, 0.45, 0], [0.75, 0.45, 0.6]]) { box(g, 1.0, 0.55, 0.6, C.wood, x, y, z); box(g, 1.03, 0.06, 0.63, C.gold, x, y + 0.42, z); }
      ball(g, 0.32, C.sand, 2.9, 0, 1.2, 0.85); ball(g, 0.3, C.sand, 2.3, 0, 1.4, 0.85);
      jar(g, 3.6, 0.4, 1.3); jar(g, 4.4, 0.45, 1.5);
      lights.push(lantern(g, 0.4, 0, 1.4));
      break;
    case 'sath': // 7x5
      cushion(g, 4.2, 0.6, w / 2, 0.45, C.deepRed); box(g, 4.2, 0.4, 0.16, C.red, w / 2, 0, 0.1);
      rug(g, 2.6, 1.4, C.indigo, w / 2, 2.0);
      cyl(g, 0.4, 0.4, 0.05, C.brass, w / 2, 0.2, 2.0, 20); cyl(g, 0.1, 0.12, 0.2, C.darkWood, w / 2, 0, 2.0, 8);
      lights.push(lantern(g, 0.4, 0, 0.4), lantern(g, w - 0.4, 0, 0.4));
      break;
  }
  return { group: g, lights };
}

/** A raised garden bed filling one empty cell, with a bush or a small palm. */
export function gardenBed(seed: number): G {
  const g = new THREE.Group();
  box(g, 1, 0.22, 1, C.stone, 0.5, 0, 0.5);
  box(g, 0.86, 0.04, 0.86, '#2b3d22', 0.5, 0.22, 0.5);
  if (seed % 5 === 0) palm(g, 0.5, 0.5);
  else if (seed % 2) ball(g, 0.3, seed % 3 ? C.green : C.leaf, 0.5, 0.22, 0.5, 0.85);
  return g;
}


/** The plaza's fountain, filling the 2x2 block in the middle where everyone starts; origin at its centre. */
export function plazaFountain(): G {
  const g = new THREE.Group();
  cyl(g, 1.0, 1.0, 0.12, C.stone, 0, 0, 0, 8);
  fountain(g, 0, 0, 0.85, 8, C.blue);
  for (let i = 0; i < 4; i++) lantern(g, Math.cos(i * Math.PI / 2 + Math.PI / 4) * 0.9, 0.12, Math.sin(i * Math.PI / 2 + Math.PI / 4) * 0.9);
  return g;
}
