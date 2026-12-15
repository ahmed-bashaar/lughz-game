import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  COLORS, PASSAGES, ROOMS, ROOM_CELLS, ROOM_RECTS, ROOM_SPOTS, SIZE, SUSPECTS, isCorridor, isFountain, isOpening, roomAt, roomCentre, TRAPDOORS, wallEdges,
  type Room, type Suspect, type XY,
} from '../game/data';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { HorizontalTiltShiftShader } from 'three/examples/jsm/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from 'three/examples/jsm/shaders/VerticalTiltShiftShader.js';
import { inRoom, type Pos, type State } from '../game/engine';
import { nameOf } from '../i18n';
import type { Images } from './board';
import { model, modelsLoaded, shade, surface } from './models3d';
import { furnish, grounds, plazaFountain } from './props3d';
import { walkPath } from './path';
import { plaqueCanvas } from './plaque';
import { asset } from '../asset';
import { sfx } from '../audio';
import { heat } from './heat';

const HALF = SIZE / 2;
/** World units per board square: the house keeps one size whatever the grid, so props, figures and camera are set in house units. */
const U = 24 / SIZE;
const HW = HALF * U; // half the house's width, in world units
const STEP_S = 0.35; // a walk takes this long per square, eased over the whole path, within WALK_MIN_S..WALK_MAX_S
const WALK_MIN_S = 0.6;
const WALK_MAX_S = 2.4;
const SLIDE_S = 0.7;
const WALL_BACK = 1.7;
const MOON = new THREE.Vector3(-10, 12, -9);
/** Rooms under the sky; the rest are roofed, so the moon doesn't reach inside. */
const LABEL_PX = 34; // room plaques' least height on screen, in CSS pixels; larger boards get larger plaques, the same at every zoom
const OPEN_AIR: Room[] = ['bustan', 'sahn', 'sath'];
/** Grand rooms stand taller than the house's middle height, service rooms lower. */
const ROOM_H: Partial<Record<Room, number>> = { diwan: 2.45, majlis: 2.45, qaa: 2.45, maktaba: 2.15, matbakh: 2.1, makhzan: 2.1 } // every roof clears a figure's head (1.84);
const roomH = (r: Room) => ROOM_H[r] ?? WALL_BACK;
/** A wall stands as tall as the taller roofed room it bounds. */
const wallH = (a: XY, b: XY) => Math.max(...[roomAt(a), roomAt(b)].map((r) => (r && !OPEN_AIR.includes(r) ? roomH(r) : 0))) || WALL_BACK;
/** The roofed rooms just south of a room, between it and the camera: opened with it so its floor is not hidden behind their roofs. */
const fronts = new Map<Room, Set<Room>>();
const inFront = (room: Room) => {
  if (!fronts.has(room)) fronts.set(room, new Set(ROOM_CELLS[room].map((c) => roomAt({ x: c.x, y: c.y + 1 })!).filter((r) => r && r !== room && !OPEN_AIR.includes(r))));
  return fronts.get(room)!;
};
/** Gateways in from the grounds, at the west and east walks: the line x of the vertical edge, its row, and which way is in. */
const GATES = [{ x: 0, y: 8, inward: 1 }, { x: SIZE, y: 8, inward: -1 }];
const tilt = (deg: number) => new THREE.Vector3(0, Math.sin(THREE.MathUtils.degToRad(deg)), Math.cos(THREE.MathUtils.degToRad(deg)));
// The camera tilts with the moment, always from the south: 60° over the whole board, 72° to choose a move, 45° up close.
const OVERVIEW_DIR = tilt(60);
const CHOOSE_DIR = tilt(72);
const OVERVIEW_AT = new THREE.Vector3(0, 0, -1.5);
// Corners of the house, roofs and dome included: the overview keeps them all in frame.
const HOUSE = [-HW, HW].flatMap((x) => [-HW, HW].flatMap((z) => [0, 2.45].map((y) => new THREE.Vector3(x, y, z))));
const VIEW_DIR = tilt(45);
const at = (x: number, y: number, h = 0) => new THREE.Vector3((x - HALF) * U, h, (y - HALF) * U);
const BAND = 0.26; // height of the tiled dado along the foot of the walls
/** A strip of zellige, wrapped round a wall's foot; the pattern repeats every 0.4 along its length. */
function tileBand(w: number, d: number, c: THREE.Vector3) {
  const g = new THREE.BoxGeometry(w, BAND, d).translate(c.x, BAND / 2, c.z);
  const uv = g.attributes.uv;
  const len = Math.max(w, d) / 0.4;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len);
  return g;
}
/** The two arcs of a pointed (Islamic) arch of half-width r springing at height s, left foot to right foot. */
function archPoints(r: number, s: number, e = 0.1, n = 10) {
  const R = r + e;
  const top = Math.acos(e / R);
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = Math.PI - (Math.PI - Math.acos(-e / R)) * (i / n);
    pts.push(new THREE.Vector2(e + R * Math.cos(a), s + R * Math.sin(a)));
  }
  for (let i = 1; i <= n; i++) {
    const a = top * (1 - i / n);
    pts.push(new THREE.Vector2(-e + R * Math.cos(a), s + R * Math.sin(a)));
  }
  return pts;
}
const ARCH_R = 0.4;
const ARCH_SPRING = 1.0;
const archCache = new Map<number, { wall: THREE.BufferGeometry; trim: THREE.BufferGeometry }>();
/** The wall over a doorway with a pointed arch cut out, and the gilt band around the arch; along x, centred on the wall line. */
function doorArch(h: number) {
  const hit = archCache.get(h);
  if (hit) return hit;
  const spring = Math.min(ARCH_SPRING, h - 0.62); // a low wall springs its arch lower, so the point stays inside the wall
  const wall = new THREE.Shape([
    new THREE.Vector2(-U / 2, 0), new THREE.Vector2(-ARCH_R, 0), ...archPoints(ARCH_R, spring),
    new THREE.Vector2(ARCH_R, 0), new THREE.Vector2(U / 2, 0), new THREE.Vector2(U / 2, h), new THREE.Vector2(-U / 2, h),
  ]);
  const band = new THREE.Shape([...archPoints(ARCH_R + 0.05, spring), ...archPoints(ARCH_R, spring).reverse()]);
  const extrude = (sh: THREE.Shape, d: number) => new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2);
  // Slightly thinner than the wall, so its faces never fight the walls beside it.
  // An alfiz: the gilt frame squaring off the arch, as over Andalusian and Maghrebi doors.
  const top = Math.min(spring + 0.62, h - 0.1);
  const fx = ARCH_R + 0.17; // the frame's sides, a little outside the arch's widest point
  const frame = [[-fx, top / 2, 0.03, top], [fx, top / 2, 0.03, top], [0, top, 2 * fx + 0.03, 0.03]].map(([x, y, w, fh]) => new THREE.BoxGeometry(w, fh, 0.17).translate(x, y, 0).toNonIndexed());
  const arch = { wall: extrude(wall, 0.13), trim: mergeGeometries([extrude(band, 0.17), ...frame])! };
  archCache.set(h, arch);
  return arch;
}
let lattice: THREE.Texture | undefined;
/** A mashrabiya window with lamplight behind the lattice; clear outside the arch. */
function windowTexture() {
  if (lattice) return lattice;
  const W = 64, H = 112;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const arch = () => {
    g.beginPath();
    const pts = archPoints(26, 60, 6).map((p) => [W / 2 + p.x, H - p.y] as const);
    g.moveTo(W / 2 - 26, H - 4);
    for (const [x, y] of pts) g.lineTo(x, y);
    g.lineTo(W / 2 + 26, H - 4);
    g.closePath();
  };
  arch();
  const glow = g.createRadialGradient(W / 2, H * 0.6, 4, W / 2, H * 0.6, 60);
  glow.addColorStop(0, '#ffe2a0');
  glow.addColorStop(1, '#d9812a');
  g.fillStyle = glow;
  g.fill();
  g.save();
  g.clip();
  g.strokeStyle = '#3a2414';
  g.lineWidth = 2.5;
  for (let i = -H; i < W + H; i += 9) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke();
    g.beginPath(); g.moveTo(i, H); g.lineTo(i + H, 0); g.stroke();
  }
  g.restore();
  arch();
  g.lineWidth = 6;
  g.strokeStyle = '#4a2c18';
  g.stroke();
  g.lineWidth = 1.5;
  g.strokeStyle = '#d4a63c';
  g.stroke();
  lattice = new THREE.CanvasTexture(c);
  lattice.colorSpace = THREE.SRGBColorSpace;
  return lattice;
}
/** A turquoise dome on a zellige drum, ringed in gold, with a gilt finial; sits on y = 0. */
function dome(r: number) {
  const g = new THREE.Group();
  const gilt = new THREE.MeshStandardMaterial({ color: '#d4a63c', metalness: 0.85, roughness: 0.28 });
  const drumGeo = new THREE.CylinderGeometry(r, r, 0.34, 40, 1, true);
  const uv = drumGeo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 10);
  const drum = new THREE.Mesh(drumGeo, new THREE.MeshStandardMaterial({ map: zellige(), roughness: 0.3 }));
  drum.position.y = 0.17;
  const shell = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#2b7d8f', roughness: 0.3, metalness: 0.15 }));
  shell.scale.y = 1.25;
  shell.position.y = 0.34;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.045, 8, 48), gilt);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.34;
  const rim = ring.clone();
  rim.position.y = 0.02;
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.05, 0.4, 8), gilt);
  spire.position.y = 0.34 + r * 1.25 + 0.15;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), gilt);
  ball.position.y = 0.34 + r * 1.25 + 0.08;
  for (const m of [drum, shell, ring, rim, spire, ball]) m.castShadow = true;
  g.add(drum, shell, ring, rim, spire, ball);
  return g;
}
let tiles: THREE.Texture | undefined;
/** Zellige: eight-point stars in indigo and teal on cream, between dark borders. */
function zellige() {
  if (tiles) return tiles;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 84;
  const g = c.getContext('2d')!;
  g.fillStyle = '#efe6d2';
  g.fillRect(0, 0, 128, 84);
  g.fillStyle = '#1f2a5c';
  g.fillRect(0, 0, 128, 9);
  g.fillRect(0, 75, 128, 9);
  g.fillStyle = '#d4a63c';
  g.fillRect(0, 9, 128, 2);
  g.fillRect(0, 73, 128, 2);
  const star = (x: number, y: number, r: number, fill: string) => {
    g.fillStyle = fill;
    for (const rot of [0, Math.PI / 4]) {
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      g.fillRect(-r, -r, 2 * r, 2 * r);
      g.restore();
    }
  };
  for (const x of [0, 64, 128]) {
    star(x, 42, 22, '#1f2a5c');
    star(x, 42, 15, '#2a8f8f');
    star(x, 42, 6, '#efe6d2');
  }
  // Small diamonds between the stars.
  g.fillStyle = '#b5653a';
  g.save();
  g.translate(32, 42);
  g.rotate(Math.PI / 4);
  g.fillRect(-7, -7, 14, 14);
  g.restore();
  g.save();
  g.translate(96, 42);
  g.rotate(Math.PI / 4);
  g.fillRect(-7, -7, 14, 14);
  g.restore();
  tiles = new THREE.CanvasTexture(c);
  tiles.colorSpace = THREE.SRGBColorSpace;
  tiles.wrapS = THREE.RepeatWrapping;
  tiles.anisotropy = 8;
  return tiles;
}
let glow: THREE.Texture | undefined;
/** A lantern-gold line, bright down the middle and fading out to both sides (v runs across it). */
function glowLine() {
  if (glow) return glow;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, 'rgba(255,190,90,0)');
  grad.addColorStop(0.25, 'rgba(255,190,90,0.45)');
  grad.addColorStop(0.38, 'rgba(255,211,107,1)');
  grad.addColorStop(0.5, 'rgba(255,236,170,1)');
  grad.addColorStop(0.62, 'rgba(255,211,107,1)');
  grad.addColorStop(0.75, 'rgba(255,190,90,0.45)');
  grad.addColorStop(1, 'rgba(255,190,90,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 64);
  glow = new THREE.CanvasTexture(c);
  glow.colorSpace = THREE.SRGBColorSpace;
  return glow;
}
/** Ribbons along the outer edge of `cells`, `inset` inside it, meeting cleanly at outer and inner corners; only where `keep` says. */
function outline(cells: XY[], inset: number, width = 0.2, keep = (_c: XY, _q: XY) => true) {
  const has = (x: number, y: number) => cells.some((c) => c.x === x && c.y === y);
  const pos: number[] = [];
  const uv: number[] = [];
  for (const c of cells)
    for (const [nx, ny] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      if (has(c.x + nx, c.y + ny) || !keep(c, { x: c.x + nx, y: c.y + ny })) continue;
      const [tx, ty] = [-ny, nx];
      // Each end: shorten at an outer corner, lengthen at an inner one, overrun by half the width at either so ribbons overlap.
      const end = (s: number) => {
        const [ax, ay] = [c.x + s * tx, c.y + s * ty];
        if (!has(ax, ay)) return s * (0.5 - inset + width / 2);
        if (has(ax + nx, ay + ny)) return s * (0.5 + inset + width / 2);
        return s * 0.5;
      };
      const [cx, cy] = [c.x + 0.5 + nx * (0.5 - inset), c.y + 0.5 + ny * (0.5 - inset)];
      const [a, b] = [end(-1), end(1)];
      const w = width / 2;
      const q = [[a, -w, 0], [b, -w, 0], [b, w, 1], [a, w, 1]];
      for (const i of [0, 2, 1, 0, 3, 2]) {
        const [t, n, v] = q[i];
        pos.push(cx + tx * t + nx * n - HALF, 0, cy + ty * t + ny * n - HALF);
        uv.push(0.5, v);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g.scale(U, 1, U);
}
/** A square's rounded tile, `inset` inside it with corner radius `r`; with `rim`, only a ring that wide round its edge. */
function roundTile(p: XY, inset: number, r: number, rim = 0) {
  const box = (k: number, rr: number) => {
    const [x, y, w] = [p.x + inset + k - HALF, p.y + inset + k - HALF, 1 - 2 * (inset + k)];
    const sh = new THREE.Path();
    sh.moveTo(x + rr, y);
    sh.lineTo(x + w - rr, y), sh.quadraticCurveTo(x + w, y, x + w, y + rr);
    sh.lineTo(x + w, y + w - rr), sh.quadraticCurveTo(x + w, y + w, x + w - rr, y + w);
    sh.lineTo(x + rr, y + w), sh.quadraticCurveTo(x, y + w, x, y + w - rr);
    sh.lineTo(x, y + rr), sh.quadraticCurveTo(x, y, x + rr, y);
    return sh;
  };
  const shape = new THREE.Shape(box(0, r).getPoints(4));
  if (rim) shape.holes.push(box(rim, Math.max(0, r - rim)));
  return bare(new THREE.ShapeGeometry(shape, 4).rotateX(Math.PI / 2)).scale(U, 1, U); // the shape's y runs down the board
}
/** Positions only, unindexed, so tiles, room floors and ribbons merge into one mesh. */
function bare(g: THREE.BufferGeometry) {
  const out = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(out.attributes)) if (k !== 'position') out.deleteAttribute(k);
  return out;
}
let soft: THREE.Texture | undefined;
/** A round shadow, dark at the middle and fading to nothing. */
function softShadow() {
  if (soft) return soft;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(0,0,0,0.55)');
  r.addColorStop(0.55, 'rgba(0,0,0,0.3)');
  r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return (soft = new THREE.CanvasTexture(c));
}
const dieFaces = new Map<number, THREE.Texture>();
/** Ivory die face with `n` pips, matching the 2D die. */
function dieFace(n: number) {
  if (dieFaces.has(n)) return dieFaces.get(n)!;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 128, 128);
  bg.addColorStop(0, '#fbf3df');
  bg.addColorStop(1, '#d9c79c');
  g.fillStyle = bg;
  g.fillRect(0, 0, 128, 128);
  const spots: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  g.fillStyle = '#3b1f1a';
  for (const i of spots[n]) {
    g.beginPath();
    g.arc(32 + (i % 3) * 32, 32 + Math.floor(i / 3) * 32, 11, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  dieFaces.set(n, t);
  return t;
}

/** Flat tiles over the given cells, as one geometry; UVs span the room's bounding box. */
function cellsGeometry(cells: XY[], box = ROOM_RECTS[roomAt(cells[0])!] ?? { x: 0, y: 0, w: SIZE, h: SIZE }, inset = 0) {
  const parts = cells.map((c) => {
    const g = new THREE.PlaneGeometry(1 - inset, 1 - inset);
    g.rotateX(-Math.PI / 2);
    g.translate(c.x + 0.5 - HALF, 0, c.y + 0.5 - HALF);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (c.x - box.x + uv.getX(i)) / box.w, 1 - (c.y - box.y + 1 - uv.getY(i)) / box.h);
    return g;
  });
  return mergeGeometries(parts)!.scale(U, 1, U);
}

/** A room's floor pattern: planks, tiles, carpet or grass, painted once into a texture. */
function floorTexture(room: Room, w: number, h: number) {
  const P = 64;
  const c = document.createElement('canvas');
  c.width = w * P;
  c.height = h * P;
  const g = c.getContext('2d')!;
  const tiles = (a: string, b: string, n: number, grout: string) => {
    const t = P / n;
    for (let y = 0; y < h * n; y++)
      for (let x = 0; x < w * n; x++) {
        g.fillStyle = (x + y) % 2 ? a : b;
        g.fillRect(x * t, y * t, t, t);
      }
    g.strokeStyle = grout;
    g.lineWidth = 2;
    for (let i = 0; i <= w * n; i++) g.strokeRect(i * t, 0, 0, c.height);
    for (let i = 0; i <= h * n; i++) g.strokeRect(0, i * t, c.width, 0);
  };
  const planks = (a: string, b: string) => {
    for (let y = 0; y < h * 4; y++) {
      const off = (y * 37) % P;
      for (let x = -off; x < c.width; x += P * 1.5) {
        g.fillStyle = (y + Math.round(x)) % 3 ? a : b;
        g.fillRect(x, y * (P / 4), P * 1.5 - 2, P / 4 - 2);
      }
    }
  };
  g.fillStyle = '#2a1d14';
  g.fillRect(0, 0, c.width, c.height);
  switch (room) {
    case 'maktaba': case 'makhzan': planks('#6e4a2c', '#5e3e24'); break;
    case 'sahn': tiles('#e8dcc0', '#3a5f9a', 2, '#9b8f80'); break;
    case 'diwan': tiles('#e8dcc0', '#9e4a2e', 2, '#7d6650'); break;
    case 'qaa': tiles('#dccfae', '#2a8f8f', 2, '#7d6650'); break;
    case 'matbakh': tiles('#a8583a', '#94492f', 1, '#5e3020'); break;
    case 'sath': tiles('#8f806b', '#86775f', 1, '#6b5e4c'); break;
    case 'majlis':
      g.fillStyle = '#6e1f26'; g.fillRect(0, 0, c.width, c.height);
      g.strokeStyle = '#d4a63c'; g.lineWidth = 6; g.strokeRect(P * 0.3, P * 0.3, c.width - P * 0.6, c.height - P * 0.6);
      break;
    case 'bustan':
      g.fillStyle = '#2f5a2f'; g.fillRect(0, 0, c.width, c.height);
      for (let i = 0; i < w * h * 30; i++) {
        g.fillStyle = i % 2 ? '#3a6b38' : '#264a26';
        g.fillRect(((i * 7919) % 1000) / 1000 * c.width, ((i * 104729) % 997) / 997 * c.height, 4, 4);
      }
      break;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Per room: board cells one texture tile spans, and roughness (glazed tile shines, carpet and grass don't). */
const FLOOR_FINISH: Record<Room, [number, number]> = {
  diwan: [1.25, 0.45], sahn: [1.25, 0.65], qaa: [1.25, 0.45], matbakh: [2, 0.75], sath: [3, 0.9], // glazed tiles at a tile's real size
  maktaba: [3, 0.45], makhzan: [3, 0.85], majlis: [2.5, 1], bustan: [3, 1],
};

const suspectSpot = (room: Room, i: number) => {
  const c = ROOM_SPOTS[room][i + 1];
  return at(c.x + 0.5, c.y + 0.5);
};

/** Profile of a piece's plinth, turned on a lathe: foot, cove, gilt-banded step, top. */
const PLINTH = [[0, 0], [0.4, 0], [0.41, 0.03], [0.39, 0.06], [0.35, 0.08], [0.33, 0.11], [0.34, 0.13], [0.32, 0.14], [0, 0.14]].map(([x, y]) => new THREE.Vector2(x, y));

type Piece = { obj: THREE.Object3D; card: THREE.Object3D; tilt: THREE.Object3D; land: number; phase: number; key: string; path: THREE.Vector3[]; seg: number; hop: boolean; tunnel?: [Room, Room];
  walk?: { cum: number[]; t: number; dur: number } }; // a walk: distance along the path at each point, time so far, total time
const TUNNEL_DEPTH = -2.4; // deep enough to drop out of sight under the floor

/** A room's name on its plaque, as a texture. */
function labelTexture(text: string, lit = false, red = false) {
  const c = plaqueCanvas(text, lit, red);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return { t, aspect: c.width / c.height };
}

/** The board as a 3D table: rooms with low walls, cardboard standees that hop along corridors.
 * Same surface as the 2D Board: highlights, onPick, draw(). Throws if WebGL is unavailable. */
let entrance = true; // the camera's entrance has yet to play
const ENTER_AT = new THREE.Vector3(0, 1.2, HW * 0.6);
const ENTER_OFF = tilt(9).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -0.9).multiplyScalar(44);

export class Board3D {
  readonly canvas = document.createElement('canvas');
  highlights: Pos[] = [];
  onPick?: (p: Pos) => void;
  onHover?: (p?: Pos) => void;
  selected?: Pos; // the choice tapped, waiting for the move to be confirmed
  private hover?: Pos; // the choice under the pointer
  private idlers: (() => void)[] = []; // waiting for every piece to stop and the tap flash to fade
  private hot = new THREE.Group(); // its brighter mark
  private burst?: { obj: THREE.Object3D; t: number }; // the flash where a choice was tapped

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  private controls: OrbitControls;
  private marks = new THREE.Group();
  private gem = new THREE.Group(); // over the chosen square; kept, not rebuilt each draw
  private labels = new THREE.Group();
  private labelLang = '';
  private pieces = new Map<string, Piece>();
  private lids = new Map<Room, THREE.Group>();
  private ring: THREE.Mesh;
  private seenLog = -1;
  private last = performance.now();
  private dirty = true;
  private sky = new THREE.HemisphereLight(0x8a9cd0, 0x2a1a20, 0.3);
  private wasConnected = false;
  private textures = new Map<string, THREE.Texture>();
  private wide: THREE.Vector3 | null = OVERVIEW_DIR; // the tilt of the whole-board view the camera is in, if it is
  private look = OVERVIEW_DIR; // the camera's current tilt
  private focus: Room | null = null; // the room the camera has come in to see
  // The camera rig: where it should look and from where (goal), a smoothed goal (mid), and where it is (cur).
  // The camera only ever eases toward the goal, twice smoothed, so it starts and stops gently and a change of mind never cuts.
  private rig = [0, 1, 2].map(() => ({ t: OVERVIEW_AT.clone(), off: OVERVIEW_DIR.clone().multiplyScalar(42) }));
  private rate = 4.7; // how briskly it eases: about 4.7 / seconds to settle
  private enter = entrance && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  private afterRoll = 0;
  private enterEnd = 0; // until then a tap skips the entrance
  private swayK = 0; // how much of the idle sway is applied, eased so it never jumps
  private lastTurn = -1;
  private lastChoices = '';
  private follow: { piece: Piece; dist: number } | null = null;
  private seenModels = 0;
  private flames: { l: THREE.PointLight; s: number; base: number }[] = [];
  /** Each roofed room's roof, parapet and camera-facing walls; faded out for the camera (never for the light) when the room must be seen. */
  private shells = new Map<Room, { group: THREE.Group; k: number }>();
  private reveal = new Set<Room>();
  private animated: ((t: number) => void)[] = [];
  private dice: { mesh: THREE.Mesh; t0: number; from: THREE.Vector3; to: THREE.Vector3; q0: THREE.Quaternion; q1: THREE.Quaternion; axis: THREE.Vector3 }[] = [];
  private composer?: EffectComposer;
  private tilt: ShaderPass[] = [];
  private overlay = new THREE.Scene();

  constructor(private getState: () => State, private images: Images) {
    this.canvas.className = 'board board3d';
    Object.assign(this.canvas, { view: this }); // lets e2e scripts find screen spots
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    // Filmic tone, soft shadows and a studio environment for reflections: what lifts it past flat, early-3D shading.
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // redrawn only when something moved: the flicker and breathing don't need it
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.22; // enough for gilt and glaze to catch a highlight
    pmrem.dispose();
    // Night indigo: the far garden melts into it.
    this.scene.background = new THREE.Color('#141033');
    this.scene.fog = new THREE.Fog('#141033', 48, 85);
    this.scene.add(this.sky);
    const moon = new THREE.DirectionalLight(0xc8d4ff, 2.6);
    moon.position.copy(MOON); // from behind the house and to the side, so shadows fall toward the viewer where they can be seen
    moon.castShadow = true;
    Object.assign(moon.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 50 });
    moon.shadow.camera.updateProjectionMatrix(); // bounds only take effect after this
    moon.shadow.camera.layers.enable(1); // shells faded out for the camera still shade
    moon.shadow.mapSize.set(2048, 2048);
    moon.shadow.bias = -0.0004;
    moon.shadow.normalBias = 0.02;
    moon.shadow.radius = 3;
    // Contact shadows and lantern glow. shortcut: off on touch devices to spare phone GPUs; revisit if mid-range phones cope.
    if (!matchMedia('(pointer: coarse)').matches) {
      this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      const ao = new GTAOPass(this.scene, this.camera);
      ao.updateGtaoMaterial({ radius: 0.25, distanceExponent: 2, thickness: 0.6, scale: 1, samples: 16 });
      ao.blendIntensity = 0.45;
      this.composer.addPass(ao);
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.4, 1.0));
      // Tilt-shift: soft at the top and bottom of the frame, so the house reads as a tabletop model.
      this.tilt = [new ShaderPass(HorizontalTiltShiftShader), new ShaderPass(VerticalTiltShiftShader)];
      for (const t of this.tilt) {
        t.uniforms.r.value = 0.5;
        this.composer.addPass(t);
      }
      this.composer.addPass(new OutputPass());
    }
    this.scene.add(moon, this.marks, this.hot, this.gem);
    this.gem.visible = false;
    // A cut ruby, the 2D board's seen from the side: an eight-sided crown with a flat table, over a long point aimed down at the square.
    // Lit from within so it glows through the bloom.
    const ruby = new THREE.Mesh(
      mergeGeometries([
        new THREE.CylinderGeometry(0.19, 0.34, 0.3, 8).translate(0, 0.15, 0),
        new THREE.ConeGeometry(0.34, 1.25, 8).rotateX(Math.PI).translate(0, -0.625, 0),
      ])!,
      new THREE.MeshPhysicalMaterial({ color: '#e3122d', emissive: '#8a0014', emissiveIntensity: 0.9, roughness: 0.12, metalness: 0.1, clearcoat: 1, flatShading: true }),
    );
    this.gem.add(ruby);
    this.overlay.add(this.labels); // drawn after post-processing, so names stay crisp

    this.camera.position.copy(OVERVIEW_AT).addScaledVector(OVERVIEW_DIR, 42);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.canvas.style.cursor = ''; // the controls put the system arrow on the canvas; ours comes from the stylesheet
    // The camera is directed, not steered: it shows what's happening or the whole board.
    Object.assign(this.controls, { enabled: false, enableDamping: true, minDistance: 8, maxDistance: 200, minPolarAngle: 0.1, maxPolarAngle: 1.2 });
    this.controls.target.copy(OVERVIEW_AT); // frame the whole table, near edge included
    this.controls.addEventListener('change', () => {
      this.controls.target.clamp(new THREE.Vector3(-HW, 0, -HW), new THREE.Vector3(HW, 0, HW));
      this.dirty = true;
    });

    this.buildTable();
    for (const s of SUSPECTS) this.pieces.set(s, this.makeStandee(s));
    shade(this.scene, this.renderer.capabilities.getMaxAnisotropy());
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 8, 32), new THREE.MeshBasicMaterial({ color: '#ffd36b' }));
    this.ring.rotation.x = Math.PI / 2;
    this.ring.position.y = 0.06;
    this.scene.add(this.ring);

    // A tap (not a drag) picks the square under it.
    let down: { x: number; y: number } | null = null;
    this.canvas.addEventListener('pointerdown', (e) => {
      if (performance.now() < this.enterEnd) {
        // A tap skips the entrance.
        this.enterEnd = 0;
        for (const q of this.rig.slice(1)) q.t.copy(this.rig[0].t), q.off.copy(this.rig[0].off);
        return;
      }
      down = { x: e.clientX, y: e.clientY };
    });
    if (this.enter) for (const q of this.rig.slice(1)) q.t.copy(ENTER_AT), q.off.copy(ENTER_OFF);
    this.canvas.addEventListener('pointerup', (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) this.pick(e);
      down = null;
    });
    this.canvas.addEventListener('mousemove', (e) => this.setHover(e.buttons ? undefined : this.hitAt(e)));
    this.canvas.addEventListener('mouseleave', () => this.setHover(undefined));
    // Props that move on their own (fountain spray) carry userData.animate.
    this.scene.traverse((o) => o.userData.animate && this.animated.push(o.userData.animate));
    this.renderer.setAnimationLoop(() => this.tick());
  }

  draw() {
    const s = this.getState();
    // As the case heats up the night closes in: less sky light, so the lantern pools stand out.
    const sky = 0.3 - 0.08 * heat(s);
    if (this.sky.intensity !== sky) (this.sky.intensity = sky), (this.scene.environmentIntensity = 0.22 - 0.05 * heat(s)), (this.dirty = true);
    if (this.hover && !this.highlights.some((p) => JSON.stringify(p) === JSON.stringify(this.hover))) this.setHover(undefined);
    this.drawMarks();
    if (this.labelLang !== nameOf('maktaba')) this.buildLabels();

    const fresh = this.seenLog < 0 ? [] : s.log.slice(this.seenLog);
    const walked = new Set(fresh.flatMap((e) => (e.t === 'move' ? [s.players[e.p].suspect] : [])));
    const tunnelled = new Set(fresh.flatMap((e) => (e.t === 'passage' ? [s.players[e.p].suspect] : [])));
    const first = this.seenLog < 0;
    this.seenLog = s.log.length;

    const inside = new Map<Room, Suspect[]>();
    const playing = SUSPECTS.filter((w) => s.players.some((pl) => pl.suspect === w && !pl.out)); // eliminated pieces leave the board
    for (const who of SUSPECTS) this.pieces.get(who)!.obj.visible = playing.includes(who); // nobody plays them: no piece
    for (const who of playing) {
      const p = s.tokens[who];
      const target = inRoom(p) ? suspectSpot(p.room, push(inside, p.room, who)) : at(p.x + 0.5, p.y + 0.5);
      const piece = this.pieces.get(who)!;
      const key = JSON.stringify(p);
      const from: Pos | undefined = piece.key ? JSON.parse(piece.key) : undefined;
      if (key !== piece.key && tunnelled.has(who) && from && inRoom(from) && inRoom(p) && TRAPDOORS[from.room] && TRAPDOORS[p.room]) {
        // Down through one trapdoor, along the tunnel out of sight, up through the other.
        const [a, b] = [TRAPDOORS[from.room]!, TRAPDOORS[p.room]!].map((c) => at(c.x + 0.5, c.y + 0.5));
        this.moveTo(piece, [a, a.clone().setY(TUNNEL_DEPTH), b.clone().setY(TUNNEL_DEPTH), b, target], false);
        piece.tunnel = [from.room, p.room];
      } else if (key !== piece.key && walked.has(who) && from) {
        // Hop along the corridors: room stops use their spot, the rest are cell centres.
        const steps = walkPath(from, p)
          .filter((c) => !(inRoom(c) && inRoom(from) && c.room === from.room)) // already standing there
          .map((c) => (inRoom(c) ? target : at(c.x + 0.5, c.y + 0.5)));
        this.moveTo(piece, steps.length ? steps : [target], steps.length > 0);
      } else if (key !== piece.key && from && !first && inRoom(p) && !(inRoom(from) && from.room === p.room)) {
        // Summoned to a suggestion: sinks through the floor where they stand and rises in the room.
        this.moveTo(piece, [piece.obj.position.clone().setY(TUNNEL_DEPTH), target.clone().setY(TUNNEL_DEPTH), target], false);
      } else if (!piece.obj.position.equals(target) && !(piece.path.length && piece.path[piece.path.length - 1].equals(target))) {
        this.moveTo(piece, [target], false, first);
      }
      piece.key = key;
    }
    const roll = fresh.findLast((e): e is Extract<typeof e, { t: 'roll' }> => e.t === 'roll');
    if (roll && !first) {
      const near = this.pieces.get(s.players[roll.p].suspect)!.obj.position;
      const dice = roll.dice ?? [Math.ceil(roll.value / 2), Math.floor(roll.value / 2)];
      this.throwDice(near, dice);
      // The camera leans in on the throw; the choices are framed once the dice have landed.
      this.flyTo(near.clone().setY(0).add(new THREE.Vector3(0.9, 0, 0.4)), 11, 0.7);
      clearTimeout(this.afterRoll);
      this.afterRoll = window.setTimeout(() => (this.highlights.length ? this.frameChoices() : this.flyTo(near.clone().setY(0), 22, 1.2, OVERVIEW_DIR)), 1300);
      if (dice[0] === dice[1]) this.flash(near.clone().add(new THREE.Vector3(1, 0.8, 0.5))); // doubles
    }
    const active = s.players[s.turn];
    this.ring.visible = !!active && s.phase !== 'over';

    // Directed camera: into the room for a suggestion, riding along with a walk or a tunnel trip,
    // over the squares you can reach when it's your move, and back to the whole board on a new turn.
    const scene = fresh.findLast((e) => e.t === 'suggest');
    const mover = [...tunnelled].pop() ?? [...walked].pop();
    const choices = JSON.stringify(this.highlights);
    if (scene) {
      const p = s.tokens[s.players[scene.p].suspect];
      if (inRoom(p)) {
        const q = ROOM_RECTS[p.room];
        this.flyTo(at(q.x + q.w / 2, q.y + q.h / 2 - 0.4, 0.5), 9 + Math.max(q.w, q.h) * 0.6, 1.2);
        this.focus = p.room;
      }
    } else if (mover && this.pieces.get(mover)!.path.length) {
      this.wide = null;
      this.look = VIEW_DIR;
      this.rate = 4;
      this.follow = { piece: this.pieces.get(mover)!, dist: tunnelled.has(mover) ? 10 : 15 };
      const to = s.tokens[mover as Suspect];
      this.focus = inRoom(to) ? to.room : null;
    } else if (!first && s.turn !== this.lastTurn && active) {
      // A new turn: glide over to whoever's turn it is.
      this.flyTo(this.pieces.get(active.suspect)!.obj.position.clone().setY(0), 22, 1.4, OVERVIEW_DIR);
      this.focus = null;
    }
    else if (choices !== this.lastChoices && this.highlights.length && !(roll && !first)) this.frameChoices();
    // 5: an accusation: close on the accuser, alone in the light.
    const accuser = fresh.findLast((e) => e.t === 'accuse');
    if (accuser && !first) this.flyTo(this.pieces.get(s.players[accuser.p].suspect)!.obj.position.clone().setY(0.6), 8, 0.9);
    // Roofs stay on over the whole board; every roof lifts while anyone chooses a move or walks it, and the one over the room the camera came in to see.
    const offered = this.highlights.flatMap((p) => (inRoom(p) ? [p.room] : []));
    this.reveal = new Set(this.highlights.length || s.phase === 'move' ? ROOMS : this.focus ? [this.focus] : []);
    for (const sp of this.labels.children as THREE.Sprite[]) {
      const on = !this.highlights.length ? undefined : offered.includes(sp.userData.room);
      const chosen = this.selected && inRoom(this.selected) && this.selected.room === sp.userData.room;
      sp.material.map = chosen ? sp.userData.red : on ? sp.userData.lit : sp.userData.base;
    }
    this.lastTurn = s.turn;
    this.lastChoices = choices;
    this.dirty = true;
  }

  /** Frame the squares and rooms on offer, close enough to tap; the whole board when they spread wide. */
  private frameChoices() {
    const box = new THREE.Box2();
    for (const h of this.highlights) {
      const q = inRoom(h) ? ROOM_RECTS[h.room] : { x: h.x, y: h.y, w: 1, h: 1 };
      box.expandByPoint(new THREE.Vector2(q.x, q.y)).expandByPoint(new THREE.Vector2(q.x + q.w, q.y + q.h));
    }
    const size = box.getSize(new THREE.Vector2());
    const span = Math.max(size.x, size.y * 1.3);
    if (span > 16) return this.flyTo(OVERVIEW_AT, 0, 1.0, CHOOSE_DIR);
    const c = box.getCenter(new THREE.Vector2());
    this.flyTo(at(c.x, c.y), Math.min(28, 10 + span * 1.1), 1.0, CHOOSE_DIR);
  }

  /** Fades each shell toward hidden when its room must be seen (someone inside, a choice there, a tunnel trip through it). True while any is moving. */
  private fadeShells(dt: number) {
    const open = new Set(this.follow?.piece.path.length ? ROOMS : this.reveal);
    for (const p of this.pieces.values()) if (p.tunnel && p.path.length) p.tunnel.forEach((r) => open.add(r));
    if (this.look !== CHOOSE_DIR) for (const r of [...open]) inFront(r).forEach((f) => open.add(f)); // seen steeply, rooms to the south hide nothing
    let busy = false;
    for (const [room, sh] of this.shells) {
      const want = open.has(room) ? 0 : 1;
      if (sh.k === want) continue;
      busy = true;
      sh.k = want > sh.k ? Math.min(want, sh.k + dt * 3) : Math.max(want, sh.k - dt * 3);
      sh.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        // Off the camera's layer once gone, but still on the shadow camera's.
        m.layers.set(sh.k > 0 ? 0 : 1);
        for (const mat of [m.material].flat() as THREE.Material[]) {
          const see = sh.k < 1;
          if (mat.transparent !== see) mat.needsUpdate = true;
          mat.transparent = see;
          mat.depthWrite = !see;
          mat.opacity = sh.k;
        }
      });
    }
    return busy;
  }

  /** Glide to look at `target` from `dist` away along `dir`; a `dist` of 0 frames the whole board. */
  private flyTo(target: THREE.Vector3, dist: number, dur: number, dir = VIEW_DIR) {
    this.follow = null;
    this.wide = dist ? null : dir;
    this.look = dir;
    this.rate = 4.7 / Math.max(dur, 0.01);
    const [goal, mid, cur] = this.rig;
    goal.t.copy(target);
    if (dist) goal.off.copy(dir).multiplyScalar(dist);
    else goal.off.copy(this.overviewPos(dir)).sub(target);
    if (dur < 0.05) for (const q of [mid, cur]) q.t.copy(goal.t), q.off.copy(goal.off); // at once
  }

  /** Where the overview stands for this canvas's shape: as close as it can with every room in frame. */
  private overviewPos(dir: THREE.Vector3) {
    const cam = this.camera.clone();
    cam.updateProjectionMatrix();
    const fits = (d: number) => {
      cam.position.copy(OVERVIEW_AT).addScaledVector(dir, d);
      cam.lookAt(OVERVIEW_AT);
      cam.updateMatrixWorld();
      return HOUSE.every((c) => {
        const q = c.clone().project(cam);
        return Math.abs(q.x) <= 0.97 && Math.abs(q.y) <= 0.97;
      });
    };
    let [lo, hi] = [10, 150];
    for (let i = 0; i < 20; i++) {
      const m = (lo + hi) / 2;
      if (fits(m)) hi = m;
      else lo = m;
    }
    return OVERVIEW_AT.clone().addScaledVector(dir, hi);
  }

  private moveTo(piece: Piece, path: THREE.Vector3[], hop: boolean, snap = false) {
    if (snap) {
      piece.obj.position.copy(path[path.length - 1]);
      piece.path = [];
      return;
    }
    piece.path = [piece.obj.position.clone(), ...path];
    piece.seg = 0;
    piece.hop = hop;
    piece.tunnel = undefined;
    piece.walk = undefined;
    if (hop) {
      // One smooth glide at an even pace, easing in and out over the whole walk rather than at every square.
      const cum = [0];
      for (let i = 1; i < piece.path.length; i++) cum.push(cum[i - 1] + piece.path[i].distanceTo(piece.path[i - 1]));
      piece.walk = { cum, t: 0, dur: THREE.MathUtils.clamp(STEP_S * (piece.path.length - 1), WALK_MIN_S, WALK_MAX_S) };
    }
  }

  private tick() {
    if (!this.canvas.isConnected) {
      this.idlers.splice(0).forEach((r) => r()); // off the page: nobody waits on it
      if (this.wasConnected) this.dispose();
      return;
    }
    this.wasConnected = true;
    const now = performance.now();
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) {
      this.renderer.setSize(w, h, false);
      this.composer?.setPixelRatio(this.renderer.getPixelRatio());
      this.composer?.setSize(w, h);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      if (this.wide) this.rig[0].off.copy(this.overviewPos(this.wide)).sub(this.rig[0].t); // a new shape needs a new distance to keep every room in frame
      this.dirty = true;
    }
    let moving = false;
    let cast = false; // something that throws a shadow moved; the camera gliding does not redraw the shadow map
    if (this.fadeShells(dt)) moving = true;
    const [goal, mid, cur] = this.rig;
    if (this.enter) {
      // The entrance, once per visit: from low outside the garden gate, the camera rises and swings round over the house.
      // It waits behind a hand-off dialog or the opening scene, so nobody misses it.
      if (document.querySelector('.modal-back, .scene.intro')) for (const q of [mid, cur]) q.t.copy(ENTER_AT), q.off.copy(ENTER_OFF);
      else {
        this.enter = entrance = false;
        this.rate = 4.7 / 2.2; // brief
        this.enterEnd = now + 2200;
        sfx('whoosh', 0.4), sfx('fanfare', 0.7);
      }
    }
    if (this.follow) {
      // Ride along with the piece; where it stops is where the camera settles.
      const { piece, dist } = this.follow;
      goal.t.copy(piece.obj.position).setY(0);
      goal.off.copy(VIEW_DIR).multiplyScalar(dist);
      if (!piece.path.length) this.follow = null;
    }
    // While a painted scene or a hand-over covers the board the camera waits, so its glide is seen afterwards instead of landing as a cut.
    const covered = !!(this.canvas.closest('.stage, .board-wrap')?.querySelector('.scene:not(.toast, .beat)') || document.querySelector('.finale, .curtain'));
    const k = covered ? 0 : 1 - Math.exp(-dt * this.rate * 2); // each stage twice as brisk, so the pair settles at `rate`; the same glide whatever the frame rate
    mid.t.lerp(goal.t, k), mid.off.lerp(goal.off, k);
    cur.t.lerp(mid.t, k), cur.off.lerp(mid.off, k);
    if (cur.t.distanceToSquared(goal.t) + cur.off.distanceToSquared(goal.off) > 1e-5) moving = true;
    // At rest the camera sways very slowly round what it looks at, so the house never sits quite still;
    // eased away while a move is being chosen, so nothing shifts under a finger about to tap.
    const still = this.highlights.length || matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.swayK += ((still ? 0 : 1) - this.swayK) * (1 - Math.exp(-dt * 2));
    this.controls.target.copy(cur.t);
    this.camera.position.copy(cur.off).applyAxisAngle(THREE.Object3D.DEFAULT_UP, 0.035 * this.swayK * Math.sin(now / 7000)).add(cur.t);
    this.controls.update(dt);
    // Plaques keep one size on screen whatever the zoom, so they never shrink out of reach.
    const perUnit = h / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
    const px = Math.max(LABEL_PX, h * 0.07);
    // Plaques never touch: where they would, all shrink together to part with a clear gap; past the least legible size,
    // the ones still touching are nudged apart up and down the screen.
    const GAP = 6;
    const lit = [this.hover, this.selected].flatMap((p) => (p && inRoom(p) ? [p.room] : [])); // under the pointer or chosen
    this.camera.updateMatrixWorld();
    const rects = this.labels.children.map((sp) => {
      const q = (sp.userData.home as THREE.Vector3).clone().project(this.camera);
      // The plaque inside the texture's shadow margin.
      return { x: q.x * w * 0.5, y: q.y * h * 0.5, dy: 0, hw: px * (sp.scale.x / sp.scale.y) * 0.5 - px * 0.12, hh: px * 0.38 };
    });
    let f = 1;
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const [a, b] = [rects[i], rects[j]];
        f = Math.min(f, Math.max((Math.abs(a.x - b.x) - GAP) / (a.hw + b.hw), (Math.abs(a.y - b.y) - GAP) / (a.hh + b.hh)));
      }
    f = Math.max(f, 0.6, 22 / px);
    for (let pass = 0; pass < 6; pass++)
      for (let i = 0; i < rects.length; i++)
        for (let j = i + 1; j < rects.length; j++) {
          const [a, b] = [rects[i], rects[j]];
          const over = f * (a.hh + b.hh) + GAP - Math.abs(a.y + a.dy - (b.y + b.dy));
          if (over <= 0 || Math.abs(a.x - b.x) >= f * (a.hw + b.hw) + GAP) continue;
          const up = a.y + a.dy >= b.y + b.dy ? 1 : -1;
          a.dy += (up * over) / 2;
          b.dy -= (up * over) / 2;
        }
    const screenUp = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    this.labels.children.forEach((sp, i) => {
      const home = sp.userData.home as THREE.Vector3;
      const d = home.distanceTo(this.camera.position);
      const want = home.clone().addScaledVector(screenUp, (rects[i].dy * d) / perUnit);
      if (sp.position.distanceToSquared(want) > 1e-6) (sp.position.copy(want), (this.dirty = true));
      const k = ((lit.includes(sp.userData.room) ? 1.15 : 1) * f * px * d) / perUnit; // the plaque of the room under the pointer, or chosen, lifts
      if (Math.abs(sp.scale.y - k) > 0.005) (sp.scale.set((k * sp.scale.x) / sp.scale.y, k, 1), (this.dirty = true));
    });
    if (this.tilt.length) {
      // Depth of field only for close-ups: none on the full board or when the camera frames a wide area.
      const k = 1 - THREE.MathUtils.smoothstep(this.camera.position.distanceTo(this.controls.target), 14, 24);
      this.tilt[0].uniforms.h.value = (2.5 * k) / w;
      this.tilt[1].uniforms.v.value = (2.5 * k) / h;
      for (const t of this.tilt) t.enabled = k > 0.02;
    }

    for (const p of this.pieces.values()) {
      if (!p.path.length) continue;
      moving = cast = true;
      if (p.walk) {
        const w = p.walk;
        w.t += dt;
        const f = Math.min(w.t / w.dur, 1);
        const d = f * f * (3 - 2 * f) * w.cum[w.cum.length - 1];
        let i = 0;
        while (i < w.cum.length - 2 && w.cum[i + 1] < d) i++;
        const span = w.cum[i + 1] - w.cum[i];
        const g = span > 1e-6 ? (d - w.cum[i]) / span : 1;
        p.obj.position.lerpVectors(p.path[i], p.path[i + 1], g);
        p.obj.position.y = Math.abs(Math.sin(Math.PI * d)) * 0.06; // a light step, once per square
        p.seg = f >= 1 ? p.path.length - 1 : i + g;
      } else {
        p.seg += dt / SLIDE_S;
        const i = Math.min(Math.floor(p.seg), p.path.length - 2);
        const f = Math.min(p.seg - i, 1);
        p.obj.position.lerpVectors(p.path[i], p.path[i + 1], f * f * (3 - 2 * f));
      }
      if (p.seg >= p.path.length - 1) {
        p.obj.position.copy(p.path[p.path.length - 1]);
        p.path = [];
        p.tunnel = undefined;
        p.walk = undefined;
        p.land = now;
      }
    }
    for (const d of this.dice) {
      // Thrown in from the camera side, two bounces, settling with the rolled face up; then they shrink away.
      const k = (now - d.t0) / 1000;
      const f = Math.min(Math.max(k, 0) / 1.1, 1); // the second die leaves a beat later
      const e = 1 - (1 - f) ** 3;
      d.mesh.position.lerpVectors(d.from, d.to, e);
      d.mesh.position.y = d.to.y + 2.6 * (1 - f) ** 2 * Math.abs(Math.cos(2.5 * Math.PI * f));
      d.mesh.quaternion.slerpQuaternions(d.q0, d.q1, e).premultiply(new THREE.Quaternion().setFromAxisAngle(d.axis, 9 * (1 - e)));
      const gone = Math.max(0, (k - 3.2) / 0.3);
      d.mesh.scale.setScalar(Math.max(0, 1 - gone));
      if (gone >= 1) {
        this.scene.remove(d.mesh);
        this.dice = this.dice.filter((x) => x !== d);
      }
      moving = cast = true;
    }
    // The house and its people never quite hold still: lanterns flicker, fountains run, figures breathe.
    // Every frame, so nothing steps: a lower rate here read as jitter.
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const live = !calm;
    if (live || moving) {
      const t = now / 1000;
      if (!calm) {
        for (const { l, s, base } of this.flames) l.intensity = base * (0.88 + 0.08 * Math.sin(t * 9 + s) + 0.04 * Math.sin(t * 23 + s * 1.7));
        for (const a of this.animated) a(t);
      }
      for (const p of this.pieces.values()) this.pose(p, now, calm);
    }
    // Trapdoors swing open while someone goes through them: the near one on the way down, the far one on the way up.
    for (const [room, lid] of this.lids) {
      const using = [...this.pieces.values()].some((p) => p.tunnel && ((p.tunnel[0] === room && p.seg < 2.2) || (p.tunnel[1] === room && p.seg > 1.6)));
      const want = using ? -1.9 : 0;
      if (Math.abs(lid.rotation.x - want) > 0.001) {
        lid.rotation.x += (want - lid.rotation.x) * Math.min(dt * 6, 1);
        moving = cast = true;
      }
    }
    // Pulse the highlighted squares so the choices read at a glance.
    if (this.burst) {
      const b = this.burst;
      b.t += dt / 0.55;
      b.obj.scale.setScalar(1 + b.t * 0.5);
      ((b.obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - b.t;
      if (b.t >= 1) (this.scene.remove(b.obj), clear(b.obj), (this.burst = undefined));
      moving = true;
    }
    if (this.idlers.length && !this.burst && ![...this.pieces.values()].some((p) => p.path.length)) this.idlers.splice(0).forEach((r) => r());
    if (this.gem.visible) {
      // Floats over the square, turning slowly and bobbing.
      this.gem.position.y = this.gem.userData.bob + 0.1 * Math.sin(now / 300);
      this.gem.rotation.y = now / 400;
    }

    const s = this.getState();
    const active = s.players[s.turn];
    if (active) this.ring.position.set(this.pieces.get(active.suspect)!.obj.position.x, 0.06, this.pieces.get(active.suspect)!.obj.position.z);

    if (!moving && !live && !this.marks.children.length && !this.dirty && modelsLoaded() === this.seenModels) return;
    // A painted scene covering the board hides it: skip drawing until it's gone, so the GPU is free for the scene.
    if (covered && !document.querySelector('.curtain')) return void (this.dirty = true);
    if (cast || this.dirty || modelsLoaded() !== this.seenModels) this.renderer.shadowMap.needsUpdate = true;
    this.seenModels = modelsLoaded();
    // Standees and weapon cards turn to face the camera, like cardboard on a swivel base.
    for (const p of this.pieces.values()) {
      const d = this.camera.position.clone().sub(p.obj.position);
      p.card.rotation.y = Math.atan2(d.x, d.z);
    }
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    this.renderer.autoClear = false;
    this.renderer.render(this.overlay, this.camera);
    this.renderer.autoClear = true;
    this.dirty = false;
  }

  private pick(e: PointerEvent) {
    const hit = this.hitAt(e);
    if (!hit) return;
    // A ring of light bursts outward from the choice as the move starts.
    const g = inRoom(hit) ? outline(ROOM_CELLS[hit.room], 0.22, 0.3) : outline([hit], 0.05, 0.3);
    g.computeBoundingBox();
    const c = g.boundingBox!.getCenter(new THREE.Vector3());
    g.translate(-c.x, 0, -c.z);
    const obj = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: glowLine(), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
    obj.position.set(c.x, 0.06, c.z);
    if (this.burst) (this.scene.remove(this.burst.obj), clear(this.burst.obj));
    this.burst = { obj, t: 0 };
    this.scene.add(obj);
    this.onPick?.(hit);
  }

  /** Resolves once every piece has stopped and the tap flash has faded. */
  idle() {
    return new Promise<void>((r) => this.idlers.push(r));
  }

  private setHover(p?: Pos) {
    if (JSON.stringify(p) === JSON.stringify(this.hover)) return;
    this.hover = p;
    this.canvas.classList.toggle('can-pick', !!p);
    this.drawMarks(); // the choice under the pointer is drawn brighter
    this.onHover?.(p);
    this.dirty = true;
  }

  /** The highlighted square under the pointer, if any. */
  private hitAt(e: MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    // A lit room plaque picks its room.
    for (const { object } of ray.intersectObjects(this.labels.children)) {
      const choice = this.highlights.find((h) => inRoom(h) && h.room === object.userData.room);
      if (choice) return choice;
    }
    const hitAt = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!hitAt) return;
    const x = Math.floor(hitAt.x / U + HALF);
    const y = Math.floor(hitAt.z / U + HALF);
    const room = roomAt({ x, y });
    return this.highlights.find((h) => (inRoom(h) ? h.room === room : !room && h.x === x && h.y === y));
  }

  private texture(key: string, onLoad?: (img: HTMLImageElement) => void) {
    const img = this.images[key];
    if (!img) return null;
    let t = this.textures.get(key);
    if (!t) {
      t = new THREE.Texture(img);
      t.colorSpace = THREE.SRGBColorSpace;
      this.textures.set(key, t);
    }
    const tex = t;
    const ready = () => {
      tex.needsUpdate = true;
      onLoad?.(img);
      this.dirty = true;
    };
    if (img.complete && img.naturalWidth) ready();
    else img.addEventListener('load', ready, { once: true });
    return tex;
  }

  private buildTable() {
    // Corridor floor: stone tiles painted once into a texture; empty cells hold garden beds.
    // Each walkway cell is its own limestone slab, cut from the plaster photo, with grout on the cell edges so steps can be counted.
    const P = 96;
    const c = document.createElement('canvas');
    c.width = c.height = SIZE * P;
    const g = c.getContext('2d')!;
    // As on the flat board: cream marble, fine grout, a small brass diamond where four slabs meet; under the fountain too.
    const hallAt = (x: number, y: number) => isCorridor({ x, y }) || isFountain({ x, y });
    const paint = (stone?: HTMLImageElement) => {
      g.fillStyle = '#8c6d45';
      g.fillRect(0, 0, c.width, c.height);
      for (let y = 0; y < SIZE; y++)
        for (let x = 0; x < SIZE; x++) {
          if (!hallAt(x, y)) continue;
          const grad = g.createLinearGradient(x * P, y * P, (x + 1) * P, (y + 1) * P);
          grad.addColorStop(0, (x + y) % 2 ? '#f1e6cb' : '#e9dab7');
          grad.addColorStop(1, (x + y) % 2 ? '#e4d4ae' : '#dac79f');
          g.fillStyle = grad;
          g.fillRect(x * P + 1.5, y * P + 1.5, P - 3, P - 3);
          if (stone) {
            // The photo's veining, faintly, over the cream.
            const k = (x * 7 + y * 13) % 16;
            g.globalAlpha = 0.28;
            g.globalCompositeOperation = 'multiply';
            g.drawImage(stone, (k % 4) * 256, Math.floor(k / 4) * 256, 256, 256, x * P + 1.5, y * P + 1.5, P - 3, P - 3);
            g.globalCompositeOperation = 'source-over';
            g.globalAlpha = 1;
          }
        }
      const d = P * 0.1;
      for (let y = 1; y < SIZE; y++)
        for (let x = 1; x < SIZE; x++) {
          const four = [[x - 1, y - 1], [x, y - 1], [x - 1, y], [x, y]];
          if (!four.every(([a, b]) => isCorridor({ x: a, y: b }))) continue;
          g.beginPath();
          g.moveTo(x * P, y * P - d), g.lineTo(x * P + d, y * P), g.lineTo(x * P, y * P + d), g.lineTo(x * P - d, y * P);
          g.closePath();
          g.fillStyle = '#c9962f';
          g.fill();
          g.lineWidth = 1.5;
          g.strokeStyle = '#6e4a16';
          g.stroke();
        }
    };
    paint();
    const stone = new Image();
    stone.onload = () => { paint(stone); floorTex.needsUpdate = true; this.dirty = true; };
    stone.src = asset('tex/plaster.webp');
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        if (isFountain({ x, y })) {
          if (!isFountain({ x: x - 1, y }) && !isFountain({ x, y: y - 1 })) {
            const f = plazaFountain();
            f.position.copy(at(x + 1, y + 1));
            this.scene.add(f);
          }
        }
      }
    const floorTex = new THREE.CanvasTexture(c);
    floorTex.colorSpace = THREE.SRGBColorSpace;
    // Only under the walkway and fountain: the garden shows through wherever the house steps in.
    const hall: XY[] = [];
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (isCorridor({ x, y }) || isFountain({ x, y })) hall.push({ x, y });
    const floor = new THREE.Mesh(cellsGeometry(hall, { x: 0, y: 0, w: SIZE, h: SIZE }), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.32 }));
    this.scene.add(floor);

    this.scene.add(grounds(HW));

    // Dust drifting in the lamplight over the hall, barely there.
    const motes = hall.filter((_, i) => i % 2 === 0).map((c, i) => [c.x + ((i * 0.37) % 1), 0.4 + ((i * 0.61) % 1) * 2.2, c.y + ((i * 0.83) % 1), i * 1.3]);
    const mpos = new Float32Array(motes.length * 3);
    const dust = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(mpos, 3)),
      new THREE.PointsMaterial({ color: '#ffe2a8', size: 0.05, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    dust.userData.animate = (t: number) => {
      motes.forEach(([x, y, z, ph], i) => {
        const v = at(x + 0.3 * Math.sin(t * 0.13 + ph), z + 0.3 * Math.cos(t * 0.11 + ph), y + 0.25 * Math.sin(t * 0.17 + ph * 0.7));
        mpos.set([v.x, v.y, v.z], i * 3);
      });
      dust.geometry.attributes.position.needsUpdate = true;
    };
    dust.userData.animate(0);
    dust.geometry.computeBoundingSphere();
    dust.frustumCulled = false;
    this.scene.add(dust);

    const lamps: THREE.Vector3[] = [];
    const inlay: THREE.BufferGeometry[] = [];
    const brass: THREE.BufferGeometry[] = [];
    for (const room of ROOMS) {
      const q = ROOM_RECTS[room];
      // The painted pattern shows until the room's photographed surface loads.
      const [cells, rough] = FLOOR_FINISH[room];
      const fm = new THREE.MeshStandardMaterial({ map: floorTexture(room, q.w, q.h), roughness: rough });
      const rf = new THREE.Mesh(cellsGeometry(ROOM_CELLS[room]), surface(fm, room, (q.w * U) / cells, (q.h * U) / cells));
      rf.position.y = 0.01;
      this.scene.add(rf);
      // An inlaid border just inside the walls: a dark walnut ribbon between two brass lines, broken at each door.
      if (room !== 'bustan') {
        const keep = (c: XY, q: XY) => !isOpening(c, q);
        inlay.push(outline(ROOM_CELLS[room], 0.2, 0.09, keep));
        brass.push(outline(ROOM_CELLS[room], 0.145, 0.022, keep), outline(ROOM_CELLS[room], 0.255, 0.022, keep));
      }

      // shortcut: block furniture laid out on the bounding box, kept only where it lands in the room; generated models replace it.
      const { group, lights } = furnish(room, q.w * U, q.h * U);
      group.position.copy(at(q.x, q.y, 0.01));
      for (const m of [...group.children]) if (roomAt({ x: Math.floor(q.x + m.position.x / U), y: Math.floor(q.y + m.position.z / U) }) !== room) group.remove(m);
      this.scene.add(group);
      const lamp = lights.find((v) => roomAt({ x: Math.floor(q.x + v.x / U), y: Math.floor(q.y + v.z / U) }) === room);
      if (lamp && OPEN_AIR.includes(room)) lamps.push(lamp.add(at(q.x, q.y))); // a roofed room is lit by its ceiling lamp alone: every light costs every pixel

      // On the tall back wall; the study's is lined with books instead.
      const top = room === 'maktaba' ? [] : ROOM_CELLS[room].filter((c) => c.y === q.y && c.y <= 2);
      if (top.length) this.hangPainting(room, (top[0].x + top[top.length - 1].x + 1) / 2, q.y);

      if (!OPEN_AIR.includes(room)) {
        // A flat roof resting on the wall caps, overhanging them a little.
        const roof = new THREE.Mesh(cellsGeometry(ROOM_CELLS[room], undefined, -0.18), surface(new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), 'plaster', 2, 2, 0.6, '#d8ccb4'));
        roof.position.y = roomH(room) + 0.07;
        roof.castShadow = true;
        const shell = new THREE.Group();
        // A low parapet round the roof's edge, crowned with stepped merlons.
        const roofTrim: THREE.BufferGeometry[] = [];
        const roofGilt: THREE.BufferGeometry[] = [];
        const caps: THREE.BufferGeometry[] = [];
        const TOP = roomH(room) + 0.07;
        const mine = new Set(ROOM_CELLS[room].map((c) => `${c.x},${c.y}`));
        for (const c of ROOM_CELLS[room])
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (mine.has(`${c.x + dx},${c.y + dy}`)) continue;
            const alongZ = dx !== 0; // the edge runs north-south
            const e = at(c.x + 0.5 + dx / 2, c.y + 0.5 + dy / 2);
            const box = (len: number, h: number, y: number, off = 0) =>
              roofTrim.push(new THREE.BoxGeometry(alongZ ? 0.12 : len, h, alongZ ? len : 0.12).translate(e.x + (alongZ ? 0 : off), y + h / 2, e.z + (alongZ ? off : 0)));
            box(U + 0.12, 0.16, TOP);
            roofGilt.push(new THREE.BoxGeometry(alongZ ? 0.15 : U + 0.12, 0.02, alongZ ? U + 0.12 : 0.15).translate(e.x, TOP + 0.17, e.z)); // gilt coping under the merlons
            for (const off of [-U / 4, U / 4]) {
              box(0.26, 0.07, TOP + 0.16, off);
              box(0.14, 0.08, TOP + 0.23, off);
            }
          }
        // A little turret on each outer corner: a square drum under a glazed teal pyramid and a gilt finial.
        for (const c of ROOM_CELLS[room])
          for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
            if (mine.has(`${c.x + dx},${c.y}`) || mine.has(`${c.x},${c.y + dy}`)) continue;
            const p = at(c.x + 0.5 + dx / 2, c.y + 0.5 + dy / 2);
            roofTrim.push(new THREE.BoxGeometry(0.3, 0.44, 0.3).translate(p.x, TOP + 0.22, p.z));
            roofGilt.push(new THREE.BoxGeometry(0.34, 0.03, 0.34).translate(p.x, TOP + 0.455, p.z), new THREE.SphereGeometry(0.045, 12, 8).translate(p.x, TOP + 0.8, p.z));
            caps.push(new THREE.ConeGeometry(0.25, 0.3, 4).rotateY(Math.PI / 4).translate(p.x, TOP + 0.62, p.z));
          }
        if (room === 'diwan') {
          const m = roomCentre(room);
          const d = dome(1.0);
          d.position.copy(at(m.x, m.y - 1.1, TOP)); // toward the back, clear of the room's name plaque
          shell.add(d);
        }
        const trim = new THREE.Mesh(mergeGeometries(roofTrim)!, surface(new THREE.MeshStandardMaterial({ roughness: 0.85 }), 'plaster', 1, 1, 0.6));
        trim.castShadow = true;
        const gilt = new THREE.Mesh(mergeGeometries(roofGilt.map((g) => g.index ? g.toNonIndexed() : g))!, new THREE.MeshStandardMaterial({ color: '#d4a63c', metalness: 0.85, roughness: 0.28 }));
        const glaze = new THREE.Mesh(mergeGeometries(caps)!, new THREE.MeshStandardMaterial({ color: '#2b7d8f', roughness: 0.25, metalness: 0.15 }));
        gilt.castShadow = glaze.castShadow = true;
        shell.add(roof, trim, gilt, glaze);
        this.shells.set(room, { group: shell, k: 1 });
        // Under the roof, a hanging lamp lights the room instead.
        const ceiling = new THREE.PointLight(0xffc27a, 4, Math.max(q.w, q.h) + 2, 1.2);
        const c = roomCentre(room);
        ceiling.position.copy(at(c.x, c.y, roomH(room) - 0.2));
        this.scene.add(shell, ceiling);
        this.flames.push({ l: ceiling, s: this.flames.length * 2.3, base: 4 }); // its flame flickers too
      }

      const trap = TRAPDOORS[room];
      if (PASSAGES[room] && trap) this.buildTrapdoor(room, trap);
    }

    const strip = (geos: THREE.BufferGeometry[], y: number, m: THREE.MeshStandardMaterial) => {
      const geo = mergeGeometries(geos)!;
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, Object.assign(m, { side: THREE.DoubleSide }));
      mesh.position.y = y;
      this.scene.add(mesh);
    };
    strip(inlay, 0.016, new THREE.MeshStandardMaterial({ color: '#4a2c18', roughness: 0.35 }));
    strip(brass, 0.018, new THREE.MeshStandardMaterial({ color: '#d4a63c', metalness: 0.85, roughness: 0.28 }));

    // Dollhouse walls, all full height and open at doorways. A roofed room's south walls face the camera, so they go in its shell.
    const parts = () => ({ walls: [] as THREE.BufferGeometry[], caps: [] as THREE.BufferGeometry[], bands: [] as THREE.BufferGeometry[], arches: [] as THREE.BufferGeometry[], trims: [] as THREE.BufferGeometry[], windows: [] as THREE.BufferGeometry[] });
    const solid = parts();
    const facingBy = new Map<Room, ReturnType<typeof parts>>();
    const setFor = (vertical: boolean, north: XY) => {
      const r = roomAt(north);
      if (vertical || !r || !this.shells.has(r)) return solid;
      if (!facingBy.has(r)) facingBy.set(r, parts());
      return facingBy.get(r)!;
    };
    // Where two open-air spaces meet (garden, courtyard or rooftop against the hall or the grounds), a railing instead of a wall.
    const openAir = (p: XY) => !roomAt(p) || OPEN_AIR.includes(roomAt(p)!);
    const railStone: THREE.BufferGeometry[] = [];
    const railIron: THREE.BufferGeometry[] = [];
    const along = (vertical: boolean, len: number, h: number, thick: number, c: THREE.Vector3, y: number, off = 0) =>
      new THREE.BoxGeometry(vertical ? thick : len, h, vertical ? len : thick).translate(c.x + (vertical ? 0 : off), y + h / 2, c.z + (vertical ? off : 0));
    const fence = (vertical: boolean, c: THREE.Vector3) => {
      railStone.push(along(vertical, U + 0.04, 0.16, 0.18, c, 0));
      for (let i = 0; i < 8; i++) railIron.push(along(vertical, 0.03, 0.6, 0.03, c, 0.16, -U / 2 + 0.1 + (i * (U - 0.2)) / 7));
      solid.caps.push(along(vertical, U + 0.04, 0.04, 0.06, c, 0.76));
      for (const off of [-U / 2, U / 2]) railStone.push(along(vertical, 0.1, 0.84, 0.1, c, 0, off));
    };
    // The ways in, for show: gateways from the walks into the garden and the courtyard, their iron gates swung open.
    const gate = (c: THREE.Vector3, inward: number) => {
      const gilt = (geo: THREE.BufferGeometry) => solid.caps.push(geo);
      const L = (U - 0.26) / 2; // each leaf fills half the way between the piers
      for (const off of [-U / 2, U / 2]) {
        railStone.push(along(true, 0.26, 1.3, 0.26, c, 0, off));
        gilt(along(true, 0.32, 0.06, 0.32, c, 1.3, off));
        gilt(new THREE.SphereGeometry(0.07, 12, 8).translate(c.x, 1.43, c.z + off));
        // A leaf hinged on the pier, opened inward.
        const leaf = [along(true, L, 0.035, 0.035, c, 0.1), along(true, L, 0.035, 0.035, c, 0.95), ...[0, 1, 2, 3, 4].map((i) => along(true, 0.025, 0.85, 0.025, c, 0.1, -L / 2 + 0.03 + (i * (L - 0.06)) / 4))];
        for (const g of leaf)
          railIron.push(g.translate(-c.x, 0, -c.z - L / 2).rotateY(inward * (off > 0 ? -1.15 : -(Math.PI - 1.15))).translate(c.x, 0, c.z + off - Math.sign(off) * 0.13));
      }
      railIron.push(new THREE.TorusGeometry(U / 2, 0.03, 8, 24, Math.PI).rotateY(Math.PI / 2).translate(c.x, 1.3, c.z));
      railStone.push(new THREE.BoxGeometry(0.5, 0.02, U).translate(c.x - 0.2 * inward, 0.01, c.z)); // a threshold out to the walk
    };
    // A two-step moulding under each wall's gilt cap.
    const cornice = (set: ReturnType<typeof parts>, w: number, d: number, c: THREE.Vector3, h: number) =>
      set.walls.push(new THREE.BoxGeometry(w + 0.05, 0.045, d + 0.05).translate(c.x, h - 0.0225, c.z), new THREE.BoxGeometry(w + 0.025, 0.035, d + 0.025).translate(c.x, h - 0.0625, c.z));
    // Where wall runs end: which ways they run from each grid point, how tall, and which set (a fading shell wins, so its corners fade with it).
    const joints = new Map<string, { x: number; y: number; ns: boolean; ew: boolean; h: number; set: ReturnType<typeof parts> }>();
    const corner = (p: XY, vertical: boolean, h: number, set: ReturnType<typeof parts>) => {
      const k = `${p.x},${p.y}`;
      const v = joints.get(k) ?? { x: p.x, y: p.y, ns: false, ew: false, h: 0, set };
      if (vertical) v.ns = true;
      else v.ew = true;
      v.h = Math.max(v.h, h);
      if (set !== solid) v.set = set;
      joints.set(k, v);
    };
    for (const { a, b } of wallEdges()) {
      const vertical = a.x !== b.x; // wall runs north-south along x = b.x
      const set = setFor(vertical, a);
      const [w, d] = vertical ? [0.14, U + 0.14] : [U + 0.14, 0.14];
      const c = vertical ? at(b.x, b.y + 0.5) : at(b.x + 0.5, b.y);
      if (openAir(a) && openAir(b)) {
        const g = vertical ? GATES.find((q) => q.x === b.x && q.y === b.y) : undefined;
        if (g) gate(c, g.inward);
        else fence(vertical, c);
        continue;
      }
      const h = wallH(a, b);
      set.walls.push(new THREE.BoxGeometry(w, h, d).translate(c.x, h / 2, c.z));
      set.bands.push(tileBand(w + 0.012, d + 0.012, c));
      set.caps.push(new THREE.BoxGeometry(w + 0.04, 0.06, d + 0.04).translate(c.x, h + 0.03, c.z));
      cornice(set, w, d, c, h);
      set.caps.push(new THREE.BoxGeometry(w + 0.03, 0.022, d + 0.03).translate(c.x, BAND + 0.011, c.z)); // a gilt rail along the top of the tiles
      corner(b, vertical, h, set);
      corner(vertical ? { x: b.x, y: b.y + 1 } : { x: b.x + 1, y: b.y }, vertical, h, set);
      // Lit lattice windows on every other stretch of a roofed room's wall onto the courtyard or the garden.
      const roofed = (p: XY) => !!roomAt(p) && !OPEN_AIR.includes(roomAt(p)!);
      const out = roofed(a) && !roomAt(b) ? 1 : roofed(b) && !roomAt(a) ? -1 : 0;
      if (out && (a.x + a.y) % 2 === 0) {
        const win = new THREE.PlaneGeometry(0.34, 0.6).rotateY(vertical ? (out * Math.PI) / 2 : out > 0 ? 0 : Math.PI);
        set.windows.push(win.translate(c.x + (vertical ? out * 0.073 : 0), 0.95, c.z + (vertical ? 0 : out * 0.073)));
      }
    }
    // A stone sill across every doorway, and the wall carrying on over it.
    const sills: THREE.BufferGeometry[] = [];
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++)
        for (const q of [{ x: x + 1, y }, { x, y: y + 1 }])
          if (isOpening({ x, y }, q)) {
            const vertical = q.x > x;
            sills.push(vertical ? new THREE.BoxGeometry(0.22, 0.035, 0.92).translate(...at(q.x, y + 0.5, 0.018).toArray()) : new THREE.BoxGeometry(0.92, 0.035, 0.22).translate(...at(x + 0.5, q.y, 0.018).toArray()));
            const set = setFor(vertical, { x, y });
            const c = vertical ? at(q.x, y + 0.5) : at(x + 0.5, q.y);
            if (openAir({ x, y }) && openAir(q)) {
              // A gateway in the railing: stone piers with gilt caps.
              for (const off of [-U / 2, U / 2]) {
                railStone.push(along(vertical, 0.18, 0.95, 0.18, c, 0, off));
                solid.caps.push(along(vertical, 0.24, 0.05, 0.24, c, 0.95, off));
              }
              continue;
            }
            const [w, d] = vertical ? [0.14, U + 0.14] : [U + 0.14, 0.14];
            const place = (geo: THREE.BufferGeometry) => geo.clone().rotateY(vertical ? Math.PI / 2 : 0).translate(c.x, 0, c.z);
            const h = wallH({ x, y }, q);
            set.arches.push(place(doorArch(h).wall));
            set.trims.push(place(doorArch(h).trim));
            set.caps.push(new THREE.BoxGeometry(w + 0.04, 0.06, d + 0.04).translate(c.x, h + 0.03, c.z));
            cornice(set, w, d, c, h);
            corner(vertical ? { x: q.x, y } : { x, y: q.y }, vertical, h, set);
            corner(vertical ? { x: q.x, y: y + 1 } : { x: x + 1, y: q.y }, vertical, h, set);
          }
    // A pilaster with a gilt capital wherever walls meet at a corner or a T.
    for (const v of joints.values()) {
      if (!v.ns || !v.ew) continue;
      const p = at(v.x, v.y);
      v.set.walls.push(new THREE.BoxGeometry(0.21, v.h + 0.08, 0.21).translate(p.x, (v.h + 0.08) / 2, p.z));
      v.set.caps.push(new THREE.BoxGeometry(0.25, 0.04, 0.25).translate(p.x, v.h + 0.1, p.z), new THREE.BoxGeometry(0.24, 0.03, 0.24).translate(p.x, BAND + 0.015, p.z));
    }
    this.scene.add(new THREE.Mesh(mergeGeometries(sills)!, surface(new THREE.MeshStandardMaterial({ roughness: 0.5 }), 'plaster', 0.3, 0.3, 1, '#e6dccb')));
    if (railStone.length) {
      const piers = new THREE.Mesh(mergeGeometries(railStone)!, surface(new THREE.MeshStandardMaterial({ roughness: 0.8 }), 'plaster', 0.5, 0.5, 0.8, '#e2d6bf'));
      const rails = new THREE.Mesh(mergeGeometries(railIron)!, new THREE.MeshStandardMaterial({ color: '#2b2622', metalness: 0.6, roughness: 0.45 }));
      piers.castShadow = rails.castShadow = true;
      this.scene.add(piers, rails);
    }
    const build = (set: ReturnType<typeof parts>) => {
      const meshes: THREE.Mesh[] = [];
      const add = (geos: THREE.BufferGeometry[], mat: THREE.MeshStandardMaterial, shade = true) => {
        if (!geos.length) return;
        const m = new THREE.Mesh(mergeGeometries(geos)!, mat);
        m.castShadow = shade;
        meshes.push(m);
      };
      const plaster = () => surface(new THREE.MeshStandardMaterial({ roughness: 0.85 }), 'plaster', 1, 1, 0.6);
      const gold = () => new THREE.MeshStandardMaterial({ color: '#d4a63c', metalness: 0.85, roughness: 0.28 });
      add(set.walls, plaster());
      add(set.caps, gold(), false);
      add(set.bands, new THREE.MeshStandardMaterial({ map: zellige(), roughness: 0.3 }), false);
      add(set.arches, plaster());
      add(set.trims, gold());
      add(set.windows, new THREE.MeshStandardMaterial({ map: windowTexture(), emissiveMap: windowTexture(), emissive: '#ffffff', emissiveIntensity: 0.9, alphaTest: 0.5, roughness: 0.6 }), false);
      return meshes;
    };
    this.scene.add(...build(solid));
    for (const [room, set] of facingBy) this.shells.get(room)!.group.add(...build(set));

    // Night: dim moonlight, warm lantern pools in each room and along the courtyard walks.
    // Life in the lamplight: moths circling each lantern, and glints on the plaza fountain's water.
    const pools = [...lamps, at(7, 6, 1.2), at(16, 6, 1.2), at(7, 17, 1.2), at(16, 17, 1.2)].map((v) => v.clone());
    const N_MOTH = 3, N_GLINT = 14;
    const lpos = new Float32Array((pools.length * N_MOTH + N_GLINT) * 3);
    const life = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(lpos, 3)),
      new THREE.PointsMaterial({ color: '#fff1c4', size: 0.07, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    const fount = at(SIZE / 2, SIZE / 2, 0.42);
    life.userData.animate = (t: number) => {
      pools.forEach((c, i) => {
        for (let m = 0; m < N_MOTH; m++) {
          const a = t * (1.3 + m * 0.4) + i * 2.1 + m * 2.4, r = 0.32 + 0.14 * Math.sin(t * 0.9 + m + i);
          lpos.set([c.x + Math.cos(a) * r, c.y + 0.12 * Math.sin(t * 2.3 + m * 1.7 + i), c.z + Math.sin(a) * r], (i * N_MOTH + m) * 3);
        }
      });
      for (let g = 0; g < N_GLINT; g++) {
        // Each glint holds a spot on the water for a moment, then jumps to another.
        const spot = Math.floor(t * 1.5 + g * 0.37) * 12.9898 + g * 78.233, a = spot % (Math.PI * 2), r = 0.25 + ((spot * 0.61) % 0.6);
        const on = (t * 1.5 + g * 0.37) % 1 < 0.45;
        lpos.set([fount.x + Math.cos(a) * r, on ? fount.y : -5, fount.z + Math.sin(a) * r], (pools.length * N_MOTH + g) * 3);
      }
      life.geometry.attributes.position.needsUpdate = true;
    };
    life.userData.animate(0);
    life.frustumCulled = false;
    this.scene.add(life);
    for (const v of [...lamps, at(12, 12, 1.6), at(7, 6, 1.2), at(16, 6, 1.2), at(7, 17, 1.2), at(16, 17, 1.2)]) {
      const l = new THREE.PointLight(0xffb35c, 3.5, 5.5, 1.6);
      l.position.copy(v);
      this.scene.add(l);
      this.flames.push({ l, s: this.flames.length * 2.3, base: 3.5 });
    }
  }

  /** A hatch in the floor over a dark shaft, hinged on its north edge so it can swing up. */
  private buildTrapdoor(room: Room, c: XY) {
    const S = 0.8;
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(S, S), new THREE.MeshBasicMaterial({ color: '#050308' }));
    hole.rotation.x = -Math.PI / 2;
    hole.position.copy(at(c.x + 0.5, c.y + 0.5, 0.016));
    const rim = new THREE.MeshStandardMaterial({ color: '#c9962f', metalness: 0.75, roughness: 0.35 }); // brass, like the flat board's hatch
    const frame = mergeGeometries([0, 1, 2, 3].map((i) => {
      const side = i % 2 ? new THREE.BoxGeometry(0.08, 0.05, S + 0.16) : new THREE.BoxGeometry(S + 0.16, 0.05, 0.08);
      const o = (S + 0.08) / 2 * (i < 2 ? -1 : 1);
      return side.translate(i % 2 ? o : 0, 0.025, i % 2 ? 0 : o);
    }))!;
    const rimMesh = new THREE.Mesh(frame, rim);
    rimMesh.position.copy(at(c.x + 0.5, c.y + 0.5, 0.01));
    const lid = new THREE.Group(); // pivots on the hinge edge
    lid.position.copy(at(c.x + 0.5, c.y + 0.5 - S / 2, 0.03));
    const plank = new THREE.Mesh(new THREE.BoxGeometry(S, 0.05, S), new THREE.MeshStandardMaterial({ color: '#4a2e1b', roughness: 0.8 }));
    plank.position.set(0, 0.025, S / 2);
    lid.add(plank);
    // A brass arrow on the lid, toward the room the passage leads to.
    const to = roomCentre(PASSAGES[room]!);
    const head = new THREE.Shape([[0.26, 0], [0.02, -0.17], [0.02, -0.07], [-0.24, -0.07], [-0.24, 0.07], [0.02, 0.07], [0.02, 0.17]].map(([x, y]) => new THREE.Vector2(x, y)));
    const arrow = new THREE.Mesh(
      new THREE.ShapeGeometry(head).rotateX(-Math.PI / 2).rotateY(Math.atan2(-(to.y - c.y - 0.5), to.x - c.x - 0.5)),
      new THREE.MeshStandardMaterial({ color: '#e3b54f', emissive: '#5c3d12', emissiveIntensity: 0.6, metalness: 0.7, roughness: 0.3 }),
    );
    arrow.position.set(0, 0.052, S / 2);
    lid.add(arrow);
    model('trapdoor', { w: S + 0.02 })
      .then((m) => {
        m.position.set(0, 0, S / 2);
        lid.remove(plank);
        lid.add(m);
        arrow.position.y = new THREE.Box3().setFromObject(m).max.y - lid.getWorldPosition(new THREE.Vector3()).y + 0.006; // on the hatch's top
      })
      .catch(() => {});
    this.lids.set(room, lid);
    this.scene.add(hole, rimMesh, lid);
  }

  /** The room's painting, framed on its back wall, centred on the longest stretch of wall. */
  private hangPainting(room: Room, cx: number, y: number) {
    const S = 1.15;
    const tex = this.texture(`room-${room}`);
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(S, S), new THREE.MeshStandardMaterial(tex ? { map: tex } : { color: '#3b2a5c' }));
    const fr = new THREE.Mesh(new THREE.BoxGeometry(S + 0.16, S + 0.16, 0.05), new THREE.MeshStandardMaterial({ color: '#b08a3a' }));
    fr.position.copy(at(cx, y + 0.1, roomH(room) - 0.12 - S / 2));
    pic.position.copy(at(cx, y + 0.13, roomH(room) - 0.12 - S / 2));
    this.scene.add(fr, pic);
  }

  private buildLabels() {
    const lang = (this.labelLang = nameOf('maktaba'));
    // Draw once the heading face is in, or the plaques come out in a fallback font.
    const names = ROOMS.map(nameOf).join(' ');
    Promise.all(['"Reem Kufi"', 'Cinzel'].map((f) => document.fonts.load(`700 52px ${f}`, names)))
      .catch(() => [])
      .then(() => {
        if (this.labelLang !== lang) return;
        this.labels.clear();
        for (const room of ROOMS) {
          const m = roomCentre(room);
          const { t, aspect } = labelTexture(nameOf(room));
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, toneMapped: false, transparent: true }));
          sp.userData = { room, base: t, lit: labelTexture(nameOf(room), true).t, red: labelTexture(nameOf(room), false, true).t };
          sp.scale.set(0.8 * aspect, 0.8, 1);
          sp.position.copy(at(m.x, m.y + (room === 'diwan' ? 0.9 : -0.6), OPEN_AIR.includes(room) ? 1.9 : roomH(room) + 0.2)); // in front of the diwan's dome
          sp.userData.home = sp.position.clone(); // where it stands unless it must step aside for a neighbour
          sp.renderOrder = 2;
          this.labels.add(sp);
        }
        this.dirty = true;
      });
  }

  /** Body language: lean into a move and waddle step to step, squash on each landing, sway gently at rest. */
  private pose(p: Piece, now: number, calm: boolean) {
    let rx = 0;
    let rz = 0;
    let sq = 0;
    if (p.path.length) {
      const i = Math.min(Math.floor(p.seg), p.path.length - 2);
      const f = Math.min(p.seg - i, 1);
      const d = p.path[i + 1].clone().sub(p.path[i]).setY(0);
      if (d.lengthSq() > 1e-6) d.normalize();
      rx = d.z * 0.08;
      rz = -d.x * 0.08;
      if (p.hop) {
        const w = (i % 2 ? 1 : -1) * Math.sin(Math.PI * f) * 0.05; // a gentle sway from step to step
        rx += d.x * w;
        rz += d.z * w;
      }
    } else if (p.land >= 0 && now - p.land < 600) {
      const k = (now - p.land) / 1000;
      sq = 0.16 * Math.exp(-k * 9) * Math.cos(k * 28);
    } else if (!calm) {
      rz = Math.sin(now / 1100 + p.phase) * 0.03;
      rx = Math.sin(now / 1500 + p.phase * 2) * 0.015;
      sq = Math.sin(now / 800 + p.phase) * 0.012;
    }
    p.tilt.rotation.set(rx, 0, rz);
    p.tilt.scale.set(1 + sq / 2, 1 - sq, 1 + sq / 2);
  }

  /** A burst of gold light at `p` that dies away in under a second. */
  private flash(p: THREE.Vector3) {
    const l = new THREE.PointLight(0xffd36b, 0, 9, 1.4);
    l.position.copy(p);
    this.scene.add(l);
    const t0 = performance.now() + 700; // as the dice land
    const step = () => {
      const k = (performance.now() - t0) / 800;
      l.intensity = k < 0 ? 0 : 60 * (1 - k);
      this.dirty = true;
      if (k < 1 && this.canvas.isConnected) requestAnimationFrame(step);
      else this.scene.remove(l);
    };
    step();
  }

  /** Roll a die onto the table beside the roller, landing with `value` up. */
  private throwDice(near: THREE.Vector3, values: number[]) {
    for (const d of this.dice) this.scene.remove(d.mesh);
    this.dice = values.map((v, i) => this.throwDie(near, v, i));
  }

  private throwDie(near: THREE.Vector3, value: number, i: number) {
    const S = 0.42;
    const up = new THREE.Vector3(0, 1, 0);
    // Opposite faces sum to seven; material order is +x, -x, +y, -y, +z, -z.
    const faces = [3, 4, 1, 6, 2, 5];
    const normals = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), up, new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(S, S, S, 3, 0.06), faces.map((n) => new THREE.MeshStandardMaterial({ map: dieFace(n), roughness: 0.35 })));
    mesh.castShadow = true;
    const to = near.clone().add(new THREE.Vector3(0.75 + 0.55 * i, S / 2, 0.35 + 0.3 * i)); // side by side, a little apart
    const q1 = new THREE.Quaternion().setFromUnitVectors(normals[faces.indexOf(value)], up).premultiply(new THREE.Quaternion().setFromAxisAngle(up, Math.random() * Math.PI * 2));
    const q0 = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
    this.scene.add(mesh);
    return { mesh, t0: performance.now() + 90 * i, from: to.clone().add(new THREE.Vector3(-1.5, 2.6, 2.2)), to, q0, q1, axis: new THREE.Vector3(1, 0, 0.4 + 0.3 * i).normalize() };
  }

  private makeStandee(who: Suspect): Piece {
    const obj = new THREE.Group();
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: softShadow(), transparent: true, depthWrite: false })); // a soft contact shadow
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    // A turned, enamelled plinth with a gilt rim, in the suspect's colour.
    const base = new THREE.Group();
    base.add(
      new THREE.Mesh(new THREE.LatheGeometry(PLINTH, 48), new THREE.MeshStandardMaterial({ color: COLORS[who], roughness: 0.3, metalness: 0.2 })),
      new THREE.Mesh(new THREE.TorusGeometry(0.385, 0.018, 8, 48).rotateX(Math.PI / 2).translate(0, 0.05, 0), new THREE.MeshStandardMaterial({ color: '#d4a63c', roughness: 0.3, metalness: 0.9 })),
    );
    const card = new THREE.Group();
    const H = 1.7;
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, H),
      new THREE.MeshBasicMaterial({ color: COLORS[who], transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }),
    );
    plane.position.y = 0.12 + H / 2;
    plane.scale.x = H * 0.36;
    const tex = this.texture(`standee-${who}`, (img) => (plane.scale.x = (H * img.naturalWidth) / img.naturalHeight));
    if (tex) Object.assign(plane.material, { map: tex, color: new THREE.Color('#ffffff') });
    card.add(plane);
    // The 3D figure takes the cardboard's place once it loads; offline, the standee stays.
    model(who, { h: 1.7 })
      .then((fig) => {
        fig.position.y = 0.14;
        card.remove(plane);
        card.add(fig);
      })
      .catch(() => {});
    const tilt = new THREE.Group(); // pivots on the floor, so the piece rocks on its plinth's edge
    tilt.add(base, card);
    obj.add(shadow, tilt);
    this.scene.add(obj);
    return { obj, card, tilt, land: -1, phase: SUSPECTS.indexOf(who) * 1.7, key: '', path: [], seg: 0, hop: false };
  }

  private drawMarks() {
    clear(this.marks);
    this.gem.visible = false;
    if (!this.highlights.length) return;
    // As on the flat board: gold, brighter under the pointer, red once chosen. A square is a rounded tile with a fine rim;
    // a room one unbroken fill with a band just inside its edge, broken at its doors.
    const key = (p?: Pos) => JSON.stringify(p);
    const sel = this.selected && this.highlights.find((h) => key(h) === key(this.selected));
    const looks = [
      { of: (h: Pos) => h !== sel && key(h) !== key(this.hover), fill: '#ffbe3c', alpha: 0.42, rim: '#ffd66b' },
      { of: (h: Pos) => h !== sel && key(h) === key(this.hover), fill: '#ffd66b', alpha: 0.75, rim: '#fff0c0' },
      { of: (h: Pos) => h === sel, fill: '#e61e2d', alpha: 0.38, rim: '#ff2a2a' },
    ];
    const flat = { transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide } as const;
    for (const { of, fill, alpha, rim } of looks) {
      const hs = this.highlights.filter(of);
      if (!hs.length) continue;
      // Squares are nearly opaque, so each looks the same whatever shadow or paving lies under it; a room keeps its floor showing through.
      const fills = [true, false].flatMap((room) => {
        const part = hs.filter((h) => inRoom(h) === room);
        return part.length ? [new THREE.Mesh(mergeGeometries(part.map((h) => (inRoom(h) ? bare(cellsGeometry(ROOM_CELLS[h.room])) : roundTile(h, 0.08, 0.14))))!,
          new THREE.MeshBasicMaterial({ color: fill, opacity: room ? alpha : Math.min(0.9, alpha + 0.36), ...flat }))] : [];
      });
      const rims = new THREE.Mesh(mergeGeometries(hs.map((h) => (inRoom(h) ? bare(outline(ROOM_CELLS[h.room], 0.05, 0.1, (c, q) => !isOpening(c, q))) : roundTile(h, 0.08, 0.14, 0.05))))!,
        new THREE.MeshBasicMaterial({ color: rim, ...flat }));
      fills.forEach((f) => (f.position.y = 0.03));
      rims.position.y = 0.036;
      this.marks.add(...fills, rims);
    }
    if (sel && !inRoom(sel)) {
      // A square has no label to turn red: a ruby floats over it instead.
      this.gem.visible = true;
      this.gem.position.copy(at(sel.x + 0.5, sel.y + 0.5, 1.75)); // the point hangs half a square over the tile
      this.gem.userData.bob = this.gem.position.y;
    }
  }

  private dispose() {
    this.renderer.setAnimationLoop(null);
    this.controls.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) ((mat as THREE.MeshBasicMaterial).map?.dispose(), mat.dispose());
    });
    this.composer?.dispose();
    this.renderer.dispose();
  }
}

/** Empties a group of throwaway marks and frees their geometry and materials (shared textures stay). */
function clear(g: THREE.Object3D) {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) (m.geometry.dispose(), [m.material].flat().forEach((x) => x.dispose()));
  });
  g.clear();
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const list = m.get(k) ?? [];
  list.push(v);
  m.set(k, list);
  return list.length - 1;
}
