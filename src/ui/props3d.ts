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
function jar(g: G, x: number, z: number, s = 1, color = C.clay) {
  ball(g, 0.22 * s, color, x, 0, z, 1.3);
  cyl(g, 0.08 * s, 0.12 * s, 0.18 * s, color, x, 0.5 * s, z, 10);
}

/** Furniture for one room, plus the spots its lanterns light. */
export function furnish(room: Room, w: number, h: number): { group: G; lights: THREE.Vector3[] } {
  const g = new THREE.Group();
  const lights: THREE.Vector3[] = [];
  switch (room) {
    case 'maktaba':
      shelf(g, 1.5, 0.9, 0.3); shelf(g, 1.5, 2.5, 0.3); shelf(g, 1.5, 4.1, 0.3);
      rug(g, 2.6, 1.8, C.deepRed, 2.6, 2.5);
      box(g, 0.45, 0.75, 0.35, C.wood, 3.4, 0, 2.2); box(g, 0.6, 0.06, 0.45, C.darkWood, 3.4, 0.75, 2.2).rotation.x = -0.4;
      box(g, 0.42, 0.04, 0.3, C.cream, 3.4, 0.79, 2.2).rotation.x = -0.4;
      lights.push(lantern(g, 0.5, 0, 1.4));
      break;
    case 'majlis':
      rug(g, 3.6, 3, C.red, 2.9, 3);
      cushion(g, 4.4, 0.6, 2.8, 0.45); box(g, 4.4, 0.45, 0.18, C.deepRed, 2.8, 0, 0.12);
      cushion(g, 0.6, 3.2, 0.45, 2.6); box(g, 0.18, 0.45, 3.2, C.deepRed, 0.12, 0, 2.6);
      cyl(g, 0.12, 0.16, 0.3, C.darkWood, 2.9, 0, 2.4, 10); cyl(g, 0.55, 0.55, 0.05, C.brass, 2.9, 0.3, 2.4, 24);
      cyl(g, 0.07, 0.1, 0.22, C.brass, 2.7, 0.35, 2.3, 10); cyl(g, 0.06, 0.06, 0.08, C.cream, 3.1, 0.35, 2.5, 8);
      lights.push(lantern(g, 2.9, 1.4, 1.6));
      break;
    case 'diwan':
      for (const x of [1, 3, 5]) { cyl(g, 0.14, 0.17, 1.35, C.cream, x + 0.5, 0, 0.35, 12); box(g, 0.42, 0.12, 0.42, C.gold, x + 0.5, 1.35, 0.35); }
      box(g, 0.75, 0.32, 3.4, C.red, 0.5, 0, 3.6); box(g, 0.2, 0.55, 3.4, C.deepRed, 0.18, 0, 3.6);
      rug(g, 3.2, 2.2, C.indigo, 3.2, 3.6);
      lights.push(lantern(g, 3.5, 1.5, 2.6));
      break;
    case 'bustan':
      palm(g, 0.8, 0.8); palm(g, 3.9, 0.6);
      fountain(g, 2.4, 2.0, 0.75);
      for (const [x, z] of [[5.6, 5.2], [6.3, 4.4], [0.5, 5.4]]) { ball(g, 0.38, C.green, x, 0, z, 0.9); ball(g, 0.07, C.red, x + 0.2, 0.45, z + 0.2); ball(g, 0.07, C.red, x - 0.15, 0.55, z); }
      lights.push(lantern(g, 5.6, 0, 0.5));
      break;
    case 'sahn':
      fountain(g, 2.6, 1.7, 0.8, 8, C.blue);
      for (const [x, z] of [[0.35, 0.35], [w - 0.35, 0.35]]) cyl(g, 0.14, 0.17, 1.35, C.cream, x, 0, z, 12);
      for (const [x, z] of [[0.45, 2.8], [5.5, 5.5]]) { cyl(g, 0.2, 0.15, 0.3, C.clay, x, 0, z, 10); ball(g, 0.3, C.leaf, x, 0.25, z, 1.1); }
      lights.push(lantern(g, 0.4, 0, 1.4));
      break;
    case 'qaa':
      rug(g, 4.2, 1.2, C.red, 2.6, 1.5);
      for (let i = 0; i < 5; i++) {
        cyl(g, 0.3, 0.3, 0.04, C.brass, 0.9 + i * 0.85, 0.03, 1.5, 20);
        ball(g, 0.12, [C.clay, C.sand, C.green][i % 3], 0.9 + i * 0.85, 0.06, 1.5, 0.6);
        cushion(g, 0.6, 0.45, 0.9 + i * 0.85, 0.55, C.deepRed);
      }
      lights.push(lantern(g, 1.6, 1.5, 1.5), lantern(g, 3.6, 1.5, 1.5));
      break;
    case 'matbakh':
      ball(g, 0.85, C.clay, 0.95, 0, 0.95, 0.85);
      ball(g, 0.3, '#ff7a2a', 1.45, 0.05, 1.4, 0.7, true);
      box(g, 1.7, 0.08, 0.9, C.wood, 3.2, 0.62, 2.0); for (const [x, z] of [[2.45, 1.65], [3.95, 1.65], [2.45, 2.35], [3.95, 2.35]]) box(g, 0.08, 0.62, 0.08, C.darkWood, x, 0, z);
      cyl(g, 0.2, 0.17, 0.28, C.copper, 2.8, 0.7, 1.9, 14); cyl(g, 0.16, 0.16, 0.16, C.copper, 3.4, 0.7, 2.15, 14); jar(g, 3.8, 1.85, 0.6);
      box(g, 2.2, 0.08, 0.35, C.darkWood, 3.6, 1.0, 0.2); for (let i = 0; i < 4; i++) jar(g, 2.8 + i * 0.5, 0.2, 0.55, [C.clay, C.teal, C.sand, C.copper][i]);
      lights.push(new THREE.Vector3(1.4, 0.5, 1.4), lantern(g, 3.2, 1.6, 2.0));
      break;
    case 'makhzan':
      for (const [x, z, y] of [[0.75, 0.45, 0], [1.95, 0.45, 0], [0.75, 0.45, 0.6]]) { box(g, 1.05, 0.55, 0.6, C.wood, x, y, z); box(g, 1.08, 0.06, 0.63, C.gold, x, y + 0.42, z); }
      for (const [x, z] of [[0.45, 2.0], [0.95, 2.5], [0.45, 2.9]]) ball(g, 0.34, C.sand, x, 0, z, 0.85);
      jar(g, 3.2, 0.4, 1.4); jar(g, 3.9, 0.4, 1.2); jar(g, 4.5, 0.45, 1.5);
      lights.push(lantern(g, 2.6, 0, 0.5));
      break;
    case 'sath':
      cushion(g, 3.6, 0.7, 2.6, 0.5, C.deepRed); box(g, 3.6, 0.4, 0.16, C.red, 2.6, 0, 0.12);
      for (const x of [1.2, 2.6, 4.0]) ball(g, 0.22, [C.gold, C.teal, C.red][Math.round(x) % 3], x, 0.2, 0.6, 0.7);
      rug(g, 2.6, 1.6, C.indigo, 2.6, 2.0);
      cyl(g, 0.4, 0.4, 0.05, C.brass, 2.6, 0.2, 2.0, 20); cyl(g, 0.1, 0.12, 0.2, C.darkWood, 2.6, 0, 2.0, 8);
      lights.push(lantern(g, 0.6, 0, 1.5), lantern(g, 4.6, 0, 0.5));
      break;
  }
  return { group: g, lights };
}
