import { asset } from '../asset';
import {
  COLORS, PASSAGES, ROOMS, ROOM_CELLS, ROOM_RECTS, ROOM_SPOTS, SIZE, SUSPECTS, isCorridor, isFountain, isOpening, roomAt, roomCentre, TRAPDOORS, wallEdges,
  type Room, type Suspect, type XY,
} from '../game/data';
import { inRoom, type Pos, type State } from '../game/engine';
import { nameOf } from '../i18n';
import { plaqueCanvas } from './plaque';

/** A garden margin round the house, in squares: room for the outer walls and the inlaid frame. */
const M = 0.6;
const ACROSS = SIZE + 2 * M;
const FOUNTAIN = (() => {
  const cells = Array.from({ length: SIZE * SIZE }, (_, i) => ({ x: i % SIZE, y: Math.floor(i / SIZE) })).filter(isFountain);
  const xs = cells.map((p) => p.x), ys = cells.map((p) => p.y);
  return { x: (Math.min(...xs) + Math.max(...xs) + 1) / 2, y: (Math.min(...ys) + Math.max(...ys) + 1) / 2, r: (Math.max(...xs) - Math.min(...xs) + 1) / 2 };
})();

export type Images = Partial<Record<string, HTMLImageElement>>;

/** Draws the board into a canvas and maps clicks back to board positions. */
export class Board {
  readonly canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private cell = 20;
  highlights: Pos[] = [];
  hover?: Pos; // the choice under the pointer, drawn brighter
  selected?: Pos; // the choice tapped, waiting for the move to be confirmed
  onHover?: (p?: Pos) => void;
  onPick?: (p: Pos) => void;
  images: Images = {};
  private drawn = ''; // what the canvas last showed: the same again isn't repainted
  private burst?: { at: Pos; t0: number }; // the ring of light where a choice was tapped
  private plaques = new Map<string, HTMLCanvasElement>(); // room names on their plaques, by name
  private garden = new Image(); // the hedge texture round the house, as on the 3D board

  constructor(private getState: () => State) {
    this.canvas.className = 'board';
    this.garden.onload = () => ((this.drawn = ''), this.draw());
    this.garden.src = asset('tex/hedge.webp');
    const hitAt = (e: MouseEvent) => {
      const r = this.canvas.getBoundingClientRect();
      const x = Math.floor(((e.clientX - r.left) / r.width) * ACROSS - M);
      const y = Math.floor(((e.clientY - r.top) / r.height) * ACROSS - M);
      const room = roomAt({ x, y });
      return this.highlights.find((h) => (inRoom(h) ? h.room === room : !room && h.x === x && h.y === y));
    };
    this.canvas.addEventListener('click', (e) => {
      const hit = hitAt(e);
      if (!hit) return;
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) this.flash(hit);
      this.onPick?.(hit);
    });
    const hover = (p?: Pos) => {
      if (JSON.stringify(p) === JSON.stringify(this.hover)) return;
      this.hover = p;
      this.canvas.classList.toggle('can-pick', !!p);
      this.onHover?.(p);
      this.draw();
    };
    this.canvas.addEventListener('mousemove', (e) => hover(hitAt(e)));
    this.canvas.addEventListener('mouseleave', () => hover(undefined));
    new ResizeObserver(() => this.draw()).observe(this.canvas);
  }

  draw() {
    const css = this.canvas.clientWidth || 480;
    const dpr = window.devicePixelRatio || 1;
    if (this.canvas.width !== Math.round(css * dpr)) {
      this.canvas.width = this.canvas.height = Math.round(css * dpr);
    }
    const c = this.ctx;
    this.cell = this.canvas.width / ACROSS;
    const u = this.cell;
    const s = this.getState();
    if (this.hover && !this.highlights.some((p) => JSON.stringify(p) === JSON.stringify(this.hover))) (this.hover = undefined), this.onHover?.(undefined);
    if (!this.highlights.length) this.canvas.classList.remove('can-pick');
    const key = JSON.stringify([this.canvas.width, s.tokens, s.turn, s.players.map((p) => [p.suspect, p.out]), this.highlights, this.hover, this.selected, nameOf('maktaba'),
      Object.values(this.images).filter((i) => i?.complete).length, this.garden.complete, this.burst?.t0]);
    if (key === this.drawn && !this.burst) return;
    this.drawn = key;
    c.setTransform(1, 0, 0, 1, 0, 0);
    this.drawGrounds();
    c.translate(M * u, M * u); // board squares from here on

    // The house lifts off the garden on a soft shadow.
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.6)';
    c.shadowBlur = u * 0.6;
    c.shadowOffsetY = u * 0.15;
    c.fillStyle = '#1c1530';
    c.beginPath();
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (roomAt({ x, y }) || isCorridor({ x, y }) || isFountain({ x, y })) c.rect(x * u, y * u, u + 0.5, u + 0.5);
    c.fill();
    c.restore();

    this.drawHall();
    for (const room of ROOMS) this.drawRoom(room);
    this.drawWalls();

    // Gold like the 3D board's, brighter under the pointer, red once chosen. A square is a rounded tile with a fine rim;
    // a room is one unbroken fill, framed by a band inside its edge.
    for (const h of this.highlights) {
      const k = JSON.stringify(h);
      const [fill, rim] = k === JSON.stringify(this.selected) ? ['rgba(230,30,45,0.38)', '#ff2a2a']
        : k === JSON.stringify(this.hover) ? ['rgba(255,214,107,0.75)', '#fff0c0'] : ['rgba(255,190,60,0.42)', '#ffd66b'];
      c.fillStyle = fill;
      if (inRoom(h)) {
        const cells = ROOM_CELLS[h.room];
        c.beginPath();
        for (const p of cells) c.rect(p.x * u, p.y * u, u + 0.5, u + 0.5);
        c.fill();
        this.band(cells, this.edges(cells, (p, q) => !isOpening(p, q)), u * 0.1, rim); // broken at its doors, like the walls
      } else {
        const i = u * 0.08;
        c.beginPath();
        c.roundRect(h.x * u + i, h.y * u + i, u - 2 * i, u - 2 * i, u * 0.14);
        c.fill();
        c.lineWidth = Math.max(1, u * 0.05);
        c.strokeStyle = rim;
        c.stroke();
      }
    }
    const sel = this.selected && this.highlights.find((h) => JSON.stringify(h) === JSON.stringify(this.selected));
    this.drawDoors();
    for (const room of ROOMS) this.drawLabel(room); // over the highlight tint, so it stays readable

    // Tokens: hall tokens on their cell; room tokens on the room's open spots.
    const inside: Partial<Record<Room, Suspect[]>> = {};
    for (const who of SUSPECTS) {
      if (!s.players.some((pl) => pl.suspect === who && !pl.out)) continue; // unplayed or eliminated: no piece
      const p = s.tokens[who];
      if (inRoom(p)) (inside[p.room] ??= []).push(who);
      else this.drawToken(who, (p.x + 0.5) * u, (p.y + 0.5) * u, u * 0.42, s);
    }
    for (const room of ROOMS)
      (inside[room] ?? []).forEach((who, i) => {
        const p = ROOM_SPOTS[room][i + 1];
        this.drawToken(who, (p.x + 0.5) * u, (p.y + 0.5) * u, u * 0.48, s);
      });
    if (sel && !inRoom(sel)) this.drawGem(sel);
    if (this.burst) this.drawBurst(this.burst.at, (performance.now() - this.burst.t0) / 550);
  }

  /** As on the 3D board: a ring of gold light bursts outward from the tapped choice and fades, in about half a second. */
  private flash(at: Pos) {
    const first = !this.burst;
    this.burst = { at, t0: performance.now() };
    if (!first) return;
    const frame = () => {
      if (this.burst && performance.now() - this.burst.t0 >= 550) this.burst = undefined;
      this.drawn = ''; // the ring spills over its neighbours: repaint the board each frame while it lasts
      this.draw();
      if (this.burst) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private drawBurst(at: Pos, t: number) {
    const c = this.ctx;
    const u = this.cell;
    const cells = inRoom(at) ? ROOM_CELLS[at.room] : [at];
    const xs = cells.map((p) => p.x), ys = cells.map((p) => p.y);
    const [cx, cy] = [((Math.min(...xs) + Math.max(...xs) + 1) / 2) * u, ((Math.min(...ys) + Math.max(...ys) + 1) / 2) * u];
    const k = 1 + t * 0.5;
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = Math.max(0, 1 - t);
    c.beginPath();
    for (const [x1, y1, x2, y2] of this.edges(cells, () => true))
      (c.moveTo(cx + (x1 * u - cx) * k, cy + (y1 * u - cy) * k), c.lineTo(cx + (x2 * u - cx) * k, cy + (y2 * u - cy) * k));
    c.lineWidth = u * 0.14;
    c.lineCap = 'square';
    c.strokeStyle = '#ffd66b';
    c.shadowColor = '#ffb020';
    c.shadowBlur = u * 0.4;
    c.stroke();
    c.restore();
  }

  /** Night garden round the house, and an inlaid brass frame at the board's edge. */
  private drawGrounds() {
    const c = this.ctx;
    const u = this.cell;
    const W = this.canvas.width;
    c.fillStyle = '#16261c';
    c.fillRect(0, 0, W, W);
    if (this.garden.complete && this.garden.naturalWidth) {
      const pat = c.createPattern(this.garden, 'repeat')!;
      pat.setTransform(new DOMMatrix().scale((u * 3) / this.garden.naturalWidth));
      c.fillStyle = pat;
      c.fillRect(0, 0, W, W);
    }
    const night = c.createRadialGradient(W / 2, W / 2, W * 0.2, W / 2, W / 2, W * 0.75);
    night.addColorStop(0, 'rgba(12,10,30,0.45)');
    night.addColorStop(1, 'rgba(12,10,30,0.8)');
    c.fillStyle = night;
    c.fillRect(0, 0, W, W);
    // Two brass rules, a rosette at each corner.
    c.strokeStyle = '#c9962f';
    for (const [k, w] of [[0.16, 0.07], [0.32, 0.025]]) {
      c.lineWidth = u * w;
      c.strokeRect(u * k, u * k, W - 2 * u * k, W - 2 * u * k);
    }
    for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) this.star((x > 0 ? 0.24 : ACROSS - 0.24) * u, (y > 0 ? 0.24 : ACROSS - 0.24) * u, u * 0.2, '#e3b54f', '#5c3d12');
  }

  /** An eight-pointed star: two squares, one turned an eighth. */
  private star(x: number, y: number, r: number, fill: string | CanvasGradient, rim: string) {
    const c = this.ctx;
    c.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const k = i % 2 ? r * 0.76 : r;
      c[i ? 'lineTo' : 'moveTo'](x + k * Math.cos(a), y + k * Math.sin(a));
    }
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    c.lineWidth = Math.max(1, r * 0.12);
    c.strokeStyle = rim;
    c.stroke();
  }

  /** The hall: cream marble squares with fine grout, a small inlaid diamond where four meet, and the fountain at its heart. */
  private drawHall() {
    const c = this.ctx;
    const u = this.cell;
    const hall = (x: number, y: number) => isCorridor({ x, y }) || isFountain({ x, y });
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        if (!hall(x, y)) continue;
        const g = c.createLinearGradient(x * u, y * u, (x + 1) * u, (y + 1) * u);
        g.addColorStop(0, (x + y) % 2 ? '#efe3c6' : '#e8d8b3');
        g.addColorStop(1, (x + y) % 2 ? '#e4d4ae' : '#dcc99f');
        c.fillStyle = g;
        c.fillRect(x * u, y * u, u + 0.5, u + 0.5);
      }
    c.beginPath();
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        if (!hall(x, y)) continue;
        if (hall(x + 1, y)) (c.moveTo((x + 1) * u, y * u), c.lineTo((x + 1) * u, (y + 1) * u));
        if (hall(x, y + 1)) (c.moveTo(x * u, (y + 1) * u), c.lineTo((x + 1) * u, (y + 1) * u));
      }
    c.lineWidth = Math.max(1, u * 0.03);
    c.strokeStyle = 'rgba(140,105,55,0.35)';
    c.stroke();
    const d = u * 0.09;
    c.fillStyle = '#b08a3e';
    for (let y = 1; y < SIZE; y++)
      for (let x = 1; x < SIZE; x++)
        if (hall(x - 1, y - 1) && hall(x, y - 1) && hall(x - 1, y) && hall(x, y) && !isFountain({ x, y }) && !isFountain({ x: x - 1, y: y - 1 }) && !isFountain({ x: x - 1, y }) && !isFountain({ x, y: y - 1 })) {
          c.beginPath();
          c.moveTo(x * u, y * u - d), c.lineTo(x * u + d, y * u), c.lineTo(x * u, y * u + d), c.lineTo(x * u - d, y * u);
          c.fill();
        }

    // The fountain: a marble star basin, blue water, a jet at the centre.
    const [fx, fy, R] = [FOUNTAIN.x * u, FOUNTAIN.y * u, FOUNTAIN.r * u * 0.98];
    c.save();
    c.shadowColor = 'rgba(60,40,10,0.45)';
    c.shadowBlur = u * 0.25;
    c.shadowOffsetY = u * 0.06;
    this.star(fx, fy, R, '#f5eedd', '#b08a3e');
    c.restore();
    const water = c.createRadialGradient(fx - R * 0.2, fy - R * 0.2, R * 0.05, fx, fy, R * 0.72);
    water.addColorStop(0, '#7fc4e8');
    water.addColorStop(0.6, '#2f78b0');
    water.addColorStop(1, '#1d4f80');
    this.star(fx, fy, R * 0.74, water, '#d4a63c');
    c.lineWidth = Math.max(1, u * 0.025);
    c.strokeStyle = 'rgba(220,240,255,0.5)';
    for (const k of [0.28, 0.46]) (c.beginPath(), c.arc(fx, fy, R * k, 0, Math.PI * 2), c.stroke());
    c.beginPath();
    c.arc(fx, fy, R * 0.13, 0, Math.PI * 2);
    c.fillStyle = '#f5eedd';
    c.fill();
    c.strokeStyle = '#b08a3e';
    c.stroke();
  }

  private drawRoom(room: Room) {
    const c = this.ctx;
    const u = this.cell;
    const q = ROOM_RECTS[room];
    const img = this.images[`room-${room}`];
    const cells = ROOM_CELLS[room];
    c.save();
    c.beginPath();
    for (const p of cells) c.rect(p.x * u, p.y * u, u + 0.5, u + 0.5);
    c.clip();
    const side = Math.max(q.w, q.h) * u;
    if (img?.complete && img.naturalWidth) {
      c.drawImage(img, (q.x + q.w / 2) * u - side / 2, (q.y + q.h / 2) * u - side / 2, side, side);
      c.fillStyle = 'rgba(20,12,36,0.35)';
    } else c.fillStyle = '#3b2a5c';
    c.fillRect(q.x * u, q.y * u, q.w * u, q.h * u);
    // A soft shade inside the walls, so the picture sits in the room like a floor below them.
    c.beginPath();
    for (const [x1, y1, x2, y2] of this.edges(cells, () => true)) (c.moveTo(x1 * u, y1 * u), c.lineTo(x2 * u, y2 * u));
    c.lineWidth = u * 0.3;
    c.strokeStyle = 'rgba(10,6,22,0.55)';
    c.shadowColor = 'rgba(10,6,22,0.9)';
    c.shadowBlur = u * 0.5;
    c.stroke();
    c.restore();

    const to = PASSAGES[room];
    if (to) {
      const t = roomCentre(to);
      const p = TRAPDOORS[room]!;
      this.drawTrapdoor(p, Math.atan2(t.y - (p.y + 0.5), t.x - (p.x + 0.5)));
    }
  }

  /** A secret passage: a planked hatch in a brass frame, its ring pull, and a brass arrow toward where it leads. */
  private drawTrapdoor(p: XY, toward: number) {
    const c = this.ctx;
    const u = this.cell;
    const [x, y, s] = [(p.x + 0.5) * u, (p.y + 0.5) * u, u * 0.7];
    c.save();
    c.translate(x, y);
    c.shadowColor = 'rgba(0,0,0,0.6)';
    c.shadowBlur = u * 0.15;
    c.shadowOffsetY = u * 0.04;
    c.beginPath();
    c.roundRect(-s / 2, -s / 2, s, s, u * 0.08);
    const wood = c.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
    wood.addColorStop(0, '#6b4424');
    wood.addColorStop(1, '#3d2412');
    c.fillStyle = wood;
    c.fill();
    c.shadowColor = 'transparent';
    c.lineWidth = u * 0.06;
    c.strokeStyle = '#d4a63c';
    c.stroke();
    c.beginPath();
    for (const k of [-1 / 6, 1 / 6]) (c.moveTo(-s / 2 + u * 0.05, k * s), c.lineTo(s / 2 - u * 0.05, k * s));
    c.lineWidth = Math.max(1, u * 0.025);
    c.strokeStyle = 'rgba(20,10,4,0.7)';
    c.stroke();
    c.rotate(toward);
    c.beginPath();
    c.moveTo(s * 0.32, 0), c.lineTo(s * 0.02, -s * 0.2), c.lineTo(s * 0.02, -s * 0.08), c.lineTo(-s * 0.28, -s * 0.08);
    c.lineTo(-s * 0.28, s * 0.08), c.lineTo(s * 0.02, s * 0.08), c.lineTo(s * 0.02, s * 0.2);
    c.closePath();
    c.fillStyle = '#f0c75e';
    c.fill();
    c.lineWidth = Math.max(1, u * 0.02);
    c.strokeStyle = '#5c3d12';
    c.stroke();
    c.restore();
  }

  /** Every wall as one brass rail on a dark shadow, the same weight inside and out; a brass sill and two posts at each door. */
  private drawWalls() {
    const c = this.ctx;
    const u = this.cell;
    c.beginPath();
    for (const { a, b } of wallEdges()) {
      if (a.x !== b.x) (c.moveTo(b.x * u, b.y * u), c.lineTo(b.x * u, (b.y + 1) * u));
      else (c.moveTo(b.x * u, b.y * u), c.lineTo((b.x + 1) * u, b.y * u));
    }
    c.lineCap = 'square';
    c.save();
    c.lineWidth = u * 0.2;
    c.strokeStyle = 'rgba(14,8,26,0.85)';
    c.shadowColor = 'rgba(0,0,0,0.55)';
    c.shadowBlur = u * 0.3;
    c.shadowOffsetY = u * 0.08;
    c.stroke();
    c.restore();
    c.lineWidth = u * 0.12;
    c.strokeStyle = '#c9962f';
    c.stroke();
    c.lineWidth = Math.max(1, u * 0.03);
    c.strokeStyle = 'rgba(255,231,166,0.75)';
    c.stroke();

  }

  /** Doorways: the hall's marble runs a little way into the room between two brass posts. Drawn over the highlights, so a door
   *  always reads as a way in. */
  private drawDoors() {
    const c = this.ctx;
    const u = this.cell;
    for (const room of ROOMS)
      for (const p of ROOM_CELLS[room])
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
          const q = { x: p.x + dx, y: p.y + dy };
          if (!isOpening(p, q)) continue;
          // The doorway's edge, and the way into the room from it.
          const [ex, ey] = [(p.x + 0.5 + dx / 2) * u, (p.y + 0.5 + dy / 2) * u];
          const [ax, ay] = [Math.abs(dy) * u * 0.5, Math.abs(dx) * u * 0.5]; // half the gap, along the wall
          const depth = u * 0.42;
          const g = c.createLinearGradient(ex, ey, ex - dx * depth, ey - dy * depth);
          g.addColorStop(0, 'rgba(232,216,179,0.95)');
          g.addColorStop(1, 'rgba(232,216,179,0)');
          c.fillStyle = g;
          c.beginPath();
          c.moveTo(ex - ax, ey - ay), c.lineTo(ex + ax, ey + ay), c.lineTo(ex + ax - dx * depth, ey + ay - dy * depth), c.lineTo(ex - ax - dx * depth, ey - ay - dy * depth);
          c.fill();
          for (const k of [-1, 1]) {
            c.beginPath();
            c.arc(ex + k * ax, ey + k * ay, u * 0.11, 0, Math.PI * 2);
            c.fillStyle = '#c9962f';
            c.fill();
            c.lineWidth = Math.max(1, u * 0.025);
            c.strokeStyle = '#4a300c';
            c.stroke();
          }
        }
  }

  /** The outer edges of a set of cells, as [x1, y1, x2, y2] in cells, kept where `keep` says so (p inside, q outside). */
  private edges(cells: XY[], keep: (p: XY, q: XY) => boolean) {
    const has = (x: number, y: number) => cells.some((p) => p.x === x && p.y === y);
    const out: number[][] = [];
    for (const p of cells)
      for (const [dx, dy, e] of [[0, -1, [0, 0, 1, 0]], [0, 1, [0, 1, 1, 1]], [-1, 0, [0, 0, 0, 1]], [1, 0, [1, 0, 1, 1]]] as const)
        if (!has(p.x + dx, p.y + dy) && keep(p, { x: p.x + dx, y: p.y + dy })) out.push([p.x + e[0], p.y + e[1], p.x + e[2], p.y + e[3]]);
    return out;
  }

  /** A band of the given width just inside the cells along those edges: stroked twice as wide on the edge, clipped to the cells,
   *  so its corners, inner ones included, meet cleanly. */
  private band(cells: XY[], edges: number[][], width: number, color: string) {
    const c = this.ctx;
    const u = this.cell;
    c.save();
    c.beginPath();
    for (const p of cells) c.rect(p.x * u, p.y * u, u + 0.5, u + 0.5);
    c.clip();
    c.beginPath();
    for (const [x1, y1, x2, y2] of edges) (c.moveTo(x1 * u, y1 * u), c.lineTo(x2 * u, y2 * u));
    c.lineWidth = width * 2;
    c.lineCap = 'butt'; // ends square at a doorway
    c.strokeStyle = color;
    c.stroke();
    c.restore();
  }

  /** A room's name on the same plaque as the 3D board's, as large as fits across the room. */
  private drawLabel(room: Room) {
    const c = this.ctx;
    const u = this.cell;
    const m = roomCentre(room);
    const name = nameOf(room);
    let img = this.plaques.get(name);
    if (!img) this.plaques.set(name, (img = plaqueCanvas(name)));
    const h = Math.min(u * 0.95, (ROOM_RECTS[room].w * u * 0.92 * img.height) / img.width);
    const w = (h * img.width) / img.height;
    c.drawImage(img, m.x * u - w / 2, m.y * u - u * 0.9 - h / 2, w, h);
  }

  /** The chosen square's marker: a small cut ruby in the middle of the tile. */
  private drawGem(p: XY) {
    const c = this.ctx;
    const u = this.cell;
    const [x, y, r] = [(p.x + 0.5) * u, (p.y + 0.5) * u, u * 0.3];
    // A brilliant seen from above: an octagon girdle round a smaller table, facets between.
    const ring = (k: number, rot: number) => Array.from({ length: 8 }, (_, i) => [x + k * Math.cos(rot + (i * Math.PI) / 4), y + k * Math.sin(rot + (i * Math.PI) / 4)]);
    const girdle = ring(r, Math.PI / 8), table = ring(r * 0.55, Math.PI / 8);
    const path = (pts: number[][]) => (c.beginPath(), pts.forEach(([a, b], i) => (i ? c.lineTo(a, b) : c.moveTo(a, b))), c.closePath());
    path(girdle);
    const g = c.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
    g.addColorStop(0, '#ff8d99');
    g.addColorStop(0.55, '#e3122d');
    g.addColorStop(1, '#7a0012');
    c.fillStyle = g;
    c.fill();
    c.lineWidth = Math.max(1, u * 0.045);
    c.strokeStyle = '#2a0610';
    c.stroke();
    c.lineWidth = Math.max(0.5, u * 0.02);
    c.strokeStyle = 'rgba(255,220,225,0.55)';
    path(table);
    c.stroke();
    c.beginPath();
    girdle.forEach(([a, b], i) => (c.moveTo(a, b), c.lineTo(table[i][0], table[i][1])));
    c.stroke();
  }

  private drawToken(who: Suspect, x: number, y: number, r: number, s: State) {
    const c = this.ctx;
    const img = this.images[`suspect-${who}`];
    const active = s.players[s.turn]?.suspect === who;
    c.save();
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = COLORS[who];
    c.shadowColor = 'rgba(0,0,0,0.55)';
    c.shadowBlur = r * 0.5;
    c.shadowOffsetY = r * 0.18;
    c.fill();
    c.shadowColor = 'transparent';
    if (img?.complete && img.naturalWidth) {
      c.clip();
      const d = r * 2 * 1.4286; // normalised cut-out: face centred on the nose (43% of the image height)
      c.drawImage(img, x - d / 2, y - d * 0.43, d, d);
    }
    c.restore();
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.lineWidth = active ? r * 0.3 : r * 0.15;
    c.strokeStyle = active ? '#ffd36b' : '#1c1530';
    c.stroke();
    if (!img?.naturalWidth) {
      c.fillStyle = who === 'lulu' || who === 'kahraman' ? '#1c1530' : '#fff';
      c.font = `700 ${r}px "Reem Kufi", Cinzel, serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(nameOf(who).replace(/^ال/, '').slice(0, 1), x, y + r * 0.05);
    }
  }
}
