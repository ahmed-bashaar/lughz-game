import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { COLORS, DOORS, PASSAGES, ROOMS, ROOM_RECTS, SIZE, SUSPECTS, WEAPONS, isCorridor, type Room, type Suspect, type Weapon } from '../game/data';
import { inRoom, type Pos, type State } from '../game/engine';
import { nameOf } from '../i18n';
import type { Images } from './board';
import { furnish, gardenBed } from './props3d';
import { walkPath } from './path';

const HALF = SIZE / 2;
const HOP_S = 0.2; // seconds per step
const SLIDE_S = 0.7;
const WALL_BACK = 1.7;
const OVERVIEW_POS = new THREE.Vector3(0, 30, 30);
const OVERVIEW_AT = new THREE.Vector3(0, 0, -1.5);
const VIEW_DIR = new THREE.Vector3(0, 0.78, 0.62).normalize(); // close-ups look in from the south
const WALL_SIDE = 0.9;
const at = (x: number, y: number, h = 0) => new THREE.Vector3(x - HALF, h, y - HALF);

const inside = (r: Room, x: number, y: number) => {
  const q = ROOM_RECTS[r];
  return x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h;
};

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

const suspectSpot = (room: Room, i: number) => {
  const q = ROOM_RECTS[room];
  return at(q.x + 1.1 + (i % 3) * 1.45, q.y + q.h - 1.2 - Math.floor(i / 3) * 1.6);
};
const weaponSpot = (room: Room, i: number) => {
  const q = ROOM_RECTS[room];
  return at(q.x + q.w - 0.9 - Math.floor(i / 3) * 1.0, q.y + 1.5 + (i % 3) * 1.1);
};

type Piece = { obj: THREE.Object3D; card: THREE.Object3D; key: string; path: THREE.Vector3[]; seg: number; hop: boolean };

function textTexture(text: string, color: string, px = 64) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  const font = `700 ${px}px "Noto Naskh Arabic", system-ui, sans-serif`;
  g.font = font;
  c.width = Math.ceil(g.measureText(text).width) + px;
  c.height = Math.ceil(px * 1.6);
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = px / 6;
  g.strokeStyle = '#1c1530';
  g.strokeText(text, c.width / 2, c.height / 2);
  g.fillStyle = color;
  g.fillText(text, c.width / 2, c.height / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return { t, aspect: c.width / c.height };
}

/** The board as a 3D table: rooms with low walls, cardboard standees that hop along corridors.
 * Same surface as the 2D Board: highlights, onPick, draw(). Throws if WebGL is unavailable. */
export class Board3D {
  readonly canvas = document.createElement('canvas');
  highlights: Pos[] = [];
  onPick?: (p: Pos) => void;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  private controls: OrbitControls;
  private marks = new THREE.Group();
  private labels = new THREE.Group();
  private labelLang = '';
  private pieces = new Map<string, Piece>();
  private ring: THREE.Mesh;
  private seenLog = -1;
  private last = performance.now();
  private dirty = true;
  private wasConnected = false;
  private textures = new Map<string, THREE.Texture>();
  private fly: { p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3; k: number; dur: number } | null = null;
  private lastTurn = -1;

  constructor(private getState: () => State, private images: Images) {
    this.canvas.className = 'board board3d';
    Object.assign(this.canvas, { view: this }); // lets e2e scripts find screen spots
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene.background = new THREE.Color('#0e0b1e');
    this.scene.add(new THREE.HemisphereLight(0x9fb0e0, 0x2a2048, 1.3));
    const moon = new THREE.DirectionalLight(0xb8c8ff, 1.1);
    moon.position.set(10, 20, 6);
    this.scene.add(moon, this.marks, this.labels);

    this.camera.position.copy(OVERVIEW_POS);
    this.controls = new OrbitControls(this.camera, this.canvas);
    Object.assign(this.controls, { enableDamping: true, minDistance: 10, maxDistance: 46, minPolarAngle: 0.1, maxPolarAngle: 1.2 });
    this.controls.target.copy(OVERVIEW_AT); // frame the whole table, near edge included
    this.controls.addEventListener('start', () => (this.fly = null)); // the player's own drag wins
    this.controls.addEventListener('change', () => {
      this.controls.target.clamp(new THREE.Vector3(-HALF, 0, -HALF), new THREE.Vector3(HALF, 0, HALF));
      this.dirty = true;
    });

    this.buildTable();
    for (const s of SUSPECTS) this.pieces.set(s, this.makeStandee(s));
    for (const w of WEAPONS) this.pieces.set(w, this.makeWeapon(w));
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 8, 32), new THREE.MeshBasicMaterial({ color: '#ffd36b' }));
    this.ring.rotation.x = Math.PI / 2;
    this.ring.position.y = 0.06;
    this.scene.add(this.ring);

    // A tap (not a drag) picks the square under it.
    let down: { x: number; y: number } | null = null;
    this.canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
    this.canvas.addEventListener('pointerup', (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) this.pick(e);
      down = null;
    });
    this.renderer.setAnimationLoop(() => this.tick());
  }

  draw() {
    const s = this.getState();
    this.drawMarks();
    if (this.labelLang !== nameOf('maktaba')) this.buildLabels();

    const fresh = this.seenLog < 0 ? [] : s.log.slice(this.seenLog);
    const walked = new Set(fresh.flatMap((e) => (e.t === 'move' ? [s.players[e.p].suspect] : [])));
    const first = this.seenLog < 0;
    this.seenLog = s.log.length;

    const inside = new Map<Room, Suspect[]>();
    for (const who of SUSPECTS) {
      const p = s.tokens[who];
      const target = inRoom(p) ? suspectSpot(p.room, push(inside, p.room, who)) : at(p.x + 0.5, p.y + 0.5);
      const piece = this.pieces.get(who)!;
      const key = JSON.stringify(p);
      if (key !== piece.key && walked.has(who) && piece.key) {
        // Hop along the corridors: room stops use their spot, the rest are cell centres.
        const from: Pos = JSON.parse(piece.key);
        const steps = walkPath(from, p)
          .filter((c) => !(inRoom(c) && inRoom(from) && c.room === from.room)) // already standing there
          .map((c) => (inRoom(c) ? target : at(c.x + 0.5, c.y + 0.5)));
        this.moveTo(piece, steps.length ? steps : [target], steps.length > 0);
      } else if (!piece.obj.position.equals(target) && !(piece.path.length && piece.path[piece.path.length - 1].equals(target))) {
        this.moveTo(piece, [target], false, first);
      }
      piece.key = key;
    }
    const held = new Map<Room, Weapon[]>();
    for (const w of WEAPONS) {
      const target = weaponSpot(s.weapons[w], push(held, s.weapons[w], w));
      const piece = this.pieces.get(w)!;
      if (!piece.obj.position.equals(target)) this.moveTo(piece, [target], false, first);
    }
    const active = s.players[s.turn];
    this.ring.visible = !!active && s.phase !== 'over';

    // Cinematic camera: into the room for a suggestion, after a walker, back out on a new turn.
    const scene = fresh.findLast((e) => e.t === 'suggest' || e.t === 'passage');
    const mover = [...walked].pop();
    if (scene) {
      const p = s.tokens[s.players[scene.p].suspect];
      if (inRoom(p)) {
        const q = ROOM_RECTS[p.room];
        this.flyTo(at(q.x + q.w / 2, q.y + q.h / 2 - 0.4, 0.5), 9 + Math.max(q.w, q.h) * 0.6, 1.2);
      }
    } else if (mover) {
      const end = this.pieces.get(mover)!;
      this.flyTo((end.path.at(-1) ?? end.obj.position).clone().setY(0), 20, 1.0);
    } else if (!first && s.turn !== this.lastTurn) this.flyTo(OVERVIEW_AT, 0, 1.2);
    this.lastTurn = s.turn;
    this.dirty = true;
  }

  /** Glide the camera to look at `target` from `dist` away (0 = the overview). */
  private flyTo(target: THREE.Vector3, dist: number, dur: number) {
    this.fly = {
      p0: this.camera.position.clone(),
      t0: this.controls.target.clone(),
      p1: dist ? target.clone().addScaledVector(VIEW_DIR, dist) : OVERVIEW_POS.clone(),
      t1: target.clone(),
      k: 0,
      dur,
    };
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
  }

  private tick() {
    if (!this.canvas.isConnected) {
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
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.dirty = true;
    }
    let moving = false;
    if (this.fly) {
      const f = this.fly;
      f.k = Math.min(f.k + dt / f.dur, 1);
      const e = f.k * f.k * (3 - 2 * f.k);
      this.camera.position.lerpVectors(f.p0, f.p1, e);
      this.controls.target.lerpVectors(f.t0, f.t1, e);
      if (f.k >= 1) this.fly = null;
      moving = true;
    }
    this.controls.update(dt);

    for (const p of this.pieces.values()) {
      if (!p.path.length) continue;
      moving = true;
      const per = p.hop ? HOP_S : SLIDE_S;
      p.seg += dt / per;
      const i = Math.min(Math.floor(p.seg), p.path.length - 2);
      const f = Math.min(p.seg - i, 1);
      const a = p.path[i];
      const b = p.path[i + 1];
      p.obj.position.lerpVectors(a, b, p.hop ? f : f * f * (3 - 2 * f));
      p.obj.position.y = p.hop ? Math.sin(Math.PI * f) * 0.45 : 0;
      if (p.seg >= p.path.length - 1) {
        p.obj.position.copy(p.path[p.path.length - 1]);
        p.path = [];
      }
    }
    // Pulse the highlighted squares so the choices read at a glance.
    const pulse = 0.7 + 0.2 * Math.sin(now / 220);
    for (const m of this.marks.children) ((m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = pulse;

    const s = this.getState();
    const active = s.players[s.turn];
    if (active) this.ring.position.set(this.pieces.get(active.suspect)!.obj.position.x, 0.06, this.pieces.get(active.suspect)!.obj.position.z);

    if (!moving && !this.marks.children.length && !this.dirty) return;
    // Standees and weapon cards turn to face the camera, like cardboard on a swivel base.
    for (const p of this.pieces.values()) {
      const d = this.camera.position.clone().sub(p.obj.position);
      p.card.rotation.y = Math.atan2(d.x, d.z);
    }
    this.renderer.render(this.scene, this.camera);
    this.dirty = false;
  }

  private pick(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    const hitAt = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!hitAt) return;
    const x = Math.floor(hitAt.x + HALF);
    const y = Math.floor(hitAt.z + HALF);
    const room = ROOMS.find((k) => inside(k, x, y));
    const hit = this.highlights.find((h) => (inRoom(h) ? h.room === room : !room && h.x === x && h.y === y));
    if (hit) this.onPick?.(hit);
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
    const c = document.createElement('canvas');
    c.width = c.height = SIZE * 32;
    const g = c.getContext('2d')!;
    g.fillStyle = '#14101f';
    g.fillRect(0, 0, c.width, c.height);
    let seed = 0;
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        if (isCorridor({ x, y })) {
          g.fillStyle = (x + y) % 2 ? '#e9d9b4' : '#ddc999';
          g.fillRect(x * 32 + 1, y * 32 + 1, 30, 30);
        } else if (!ROOMS.some((r) => inside(r, x, y))) {
          const bed = gardenBed(seed++ * 7 + x);
          bed.position.copy(at(x, y));
          this.scene.add(bed);
        }
      }
    const floorTex = new THREE.CanvasTexture(c);
    floorTex.colorSpace = THREE.SRGBColorSpace;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), new THREE.MeshLambertMaterial({ map: floorTex }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    // Wooden frame around the table.
    const frame = new THREE.MeshLambertMaterial({ color: '#5a3a22' });
    for (const [w, d, x, z] of [[SIZE + 1, 0.5, 0, -HALF - 0.25], [SIZE + 1, 0.5, 0, HALF + 0.25], [0.5, SIZE, -HALF - 0.25, 0], [0.5, SIZE, HALF + 0.25, 0]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.5, d), frame);
      b.position.set(x, 0.1, z);
      this.scene.add(b);
    }

    const wall = new THREE.MeshLambertMaterial({ color: '#c9ad82' });
    const cap = new THREE.MeshLambertMaterial({ color: '#d4a63c' });
    const lamps: THREE.Vector3[] = [];
    for (const room of ROOMS) {
      const q = ROOM_RECTS[room];
      const rf = new THREE.Mesh(new THREE.PlaneGeometry(q.w, q.h), new THREE.MeshLambertMaterial({ map: floorTexture(room, q.w, q.h) }));
      rf.rotation.x = -Math.PI / 2;
      rf.position.copy(at(q.x + q.w / 2, q.y + q.h / 2, 0.01));
      this.scene.add(rf);

      const { group, lights } = furnish(room, q.w, q.h);
      group.position.copy(at(q.x, q.y, 0.01));
      this.scene.add(group);
      lamps.push(...lights.slice(0, 1).map((v) => v.add(at(q.x, q.y))));

      // Dollhouse walls: tall at the back, lower at the sides, a kerb at the front; open at doors.
      const isDoor = (x: number, y: number) => DOORS.some((d) => d.room === room && d.cell.x === x && d.cell.y === y);
      const sides: [number, number, number, number, number, (i: number) => [number, number]][] = [
        [q.x, q.y, 1, 0, WALL_BACK, (i) => [q.x + i, q.y - 1]],
        [q.x, q.y + q.h, 1, 0, 0.3, (i) => [q.x + i, q.y + q.h]],
        [q.x, q.y, 0, 1, WALL_SIDE, (i) => [q.x - 1, q.y + i]],
        [q.x + q.w, q.y, 0, 1, WALL_SIDE, (i) => [q.x + q.w, q.y + i]],
      ];
      for (const [sx, sy, dx, dy, hgt, outside] of sides) {
        const len = dx ? q.w : q.h;
        let run = 0;
        let best = { from: 0, run: 0 };
        for (let i = 0; i <= len; i++) {
          const door = i < len && isDoor(...outside(i));
          if (i < len && !door) { run++; continue; }
          if (run) {
            const from = i - run;
            if (run > best.run) best = { from, run };
            const cx = sx + dx * (from + run / 2);
            const cy = sy + dy * (from + run / 2);
            const size: [number, number] = dx ? [run + 0.14, 0.14] : [0.14, run + 0.14];
            const wl = new THREE.Mesh(new THREE.BoxGeometry(size[0], hgt, size[1]), wall);
            wl.position.copy(at(cx, cy, hgt / 2));
            const cp = new THREE.Mesh(new THREE.BoxGeometry(size[0] + 0.04, 0.07, size[1] + 0.06), cap);
            cp.position.copy(at(cx, cy, hgt + 0.03));
            this.scene.add(wl, cp);
          }
          if (door && hgt > 0.5) {
            // Lintel over the doorway.
            const lt = new THREE.Mesh(new THREE.BoxGeometry(dx ? 1 : 0.2, 0.25, dx ? 0.2 : 1), cap);
            lt.position.copy(at(sx + dx * (i + 0.5), sy + dy * (i + 0.5), hgt - 0.12));
            this.scene.add(lt);
          }
          run = 0;
        }
        if (hgt === WALL_BACK) this.hangPainting(room, q.x + best.from + best.run / 2, q.y);
      }

      if (PASSAGES[room]) {
        // A trapdoor in the corner marks the secret passage.
        const corner = { maktaba: [q.w - 1, q.h - 1], sath: [0, 0], majlis: [0, q.h - 1], matbakh: [q.w - 1, 0] }[room as 'maktaba'];
        const { t } = textTexture('⤡', '#ffd36b', 72);
        const trap = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: t, color: '#ffffff', transparent: true }));
        const back = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ color: '#120c20' }));
        for (const [m, hgt] of [[back, 0.025], [trap, 0.03]] as const) {
          m.rotation.x = -Math.PI / 2;
          m.position.copy(at(q.x + corner[0] + 0.5, q.y + corner[1] + 0.5, hgt));
          this.scene.add(m);
        }
      }
    }

    // Night: dim moonlight, warm lantern pools in each room and along the courtyard walks.
    for (const v of [...lamps, at(7, 7, 1.2), at(17, 7, 1.2), at(7, 16, 1.2), at(17, 17, 1.2)]) {
      const l = new THREE.PointLight(0xffb35c, 5, 7, 1.3);
      l.position.copy(v);
      this.scene.add(l);
    }
  }

  /** The room's painting, framed on its back wall, centred on the longest stretch of wall. */
  private hangPainting(room: Room, cx: number, y: number) {
    const S = 1.15;
    const tex = this.texture(`room-${room}`);
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(S, S), new THREE.MeshLambertMaterial(tex ? { map: tex } : { color: '#3b2a5c' }));
    const fr = new THREE.Mesh(new THREE.BoxGeometry(S + 0.16, S + 0.16, 0.05), new THREE.MeshLambertMaterial({ color: '#b08a3a' }));
    fr.position.copy(at(cx, y + 0.1, WALL_BACK - 0.15 - S / 2));
    pic.position.copy(at(cx, y + 0.13, WALL_BACK - 0.15 - S / 2));
    this.scene.add(fr, pic);
  }

  private buildLabels() {
    this.labelLang = nameOf('maktaba');
    this.labels.clear();
    for (const room of ROOMS) {
      const q = ROOM_RECTS[room];
      const { t, aspect } = textTexture(nameOf(room), '#f6ecd2');
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false }));
      sp.scale.set(0.9 * aspect, 0.9, 1);
      sp.position.copy(at(q.x + q.w / 2, q.y + 0.3, WALL_BACK + 0.55));
      sp.renderOrder = 2;
      this.labels.add(sp);
    }
  }

  private makeStandee(who: Suspect): Piece {
    const obj = new THREE.Group();
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.45, 24), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.35 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.14, 28), new THREE.MeshLambertMaterial({ color: COLORS[who] }));
    base.position.y = 0.07;
    const card = new THREE.Group();
    const H = 2.2;
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, H),
      new THREE.MeshBasicMaterial({ color: COLORS[who], transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }),
    );
    plane.position.y = 0.12 + H / 2;
    plane.scale.x = H * 0.36;
    const tex = this.texture(`standee-${who}`, (img) => (plane.scale.x = (H * img.naturalWidth) / img.naturalHeight));
    if (tex) Object.assign(plane.material, { map: tex, color: new THREE.Color('#ffffff') });
    card.add(plane);
    obj.add(shadow, base, card);
    this.scene.add(obj);
    return { obj, card, key: '', path: [], seg: 0, hop: false };
  }

  private makeWeapon(w: Weapon): Piece {
    const obj = new THREE.Group();
    const card = new THREE.Group();
    const tex = this.texture(`weapon-${w}`);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial(tex ? { map: tex, side: THREE.DoubleSide } : { color: '#d4a63c', side: THREE.DoubleSide }));
    face.position.y = 0.62;
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.08, 0.3), new THREE.MeshLambertMaterial({ color: '#d4a63c' }));
    stand.position.y = 0.04;
    card.add(face);
    obj.add(stand, card);
    this.scene.add(obj);
    return { obj, card, key: '', path: [], seg: 0, hop: false };
  }

  private drawMarks() {
    this.marks.clear();
    for (const h of this.highlights) {
      const [w, d, x, y] = inRoom(h)
        ? [ROOM_RECTS[h.room].w - 0.3, ROOM_RECTS[h.room].h - 0.3, ROOM_RECTS[h.room].x + ROOM_RECTS[h.room].w / 2, ROOM_RECTS[h.room].y + ROOM_RECTS[h.room].h / 2]
        : [0.9, 0.9, h.x + 0.5, h.y + 0.5];
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color: '#5fe3ff', transparent: true, opacity: 0.7, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.copy(at(x, y, 0.03));
      this.marks.add(m);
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
    this.renderer.dispose();
  }
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const list = m.get(k) ?? [];
  list.push(v);
  m.set(k, list);
  return list.length - 1;
}
