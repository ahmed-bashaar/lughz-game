import {
  COLORS, PASSAGES, ROOMS, ROOM_CELLS, ROOM_RECTS, ROOM_SPOTS, SIZE, SUSPECTS, isCorridor, isFountain, isOpening, roomAt, roomCentre,
  type Room, type Suspect, type XY,
} from '../game/data';
import { inRoom, type Pos, type State } from '../game/engine';
import { nameOf } from '../i18n';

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

  constructor(private getState: () => State) {
    this.canvas.className = 'board';
    const hitAt = (e: MouseEvent) => {
      const r = this.canvas.getBoundingClientRect();
      const x = Math.floor(((e.clientX - r.left) / r.width) * SIZE);
      const y = Math.floor(((e.clientY - r.top) / r.height) * SIZE);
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
    this.cell = this.canvas.width / SIZE;
    const u = this.cell;
    const s = this.getState();
    if (this.hover && !this.highlights.some((p) => JSON.stringify(p) === JSON.stringify(this.hover))) (this.hover = undefined), this.onHover?.(undefined);
    if (!this.highlights.length) this.canvas.classList.remove('can-pick');
    const key = JSON.stringify([this.canvas.width, s.tokens, s.turn, s.players.map((p) => p.suspect), this.highlights, this.hover, this.selected, nameOf('maktaba'),
      Object.values(this.images).filter((i) => i?.complete).length]);
    if (key === this.drawn) return;
    this.drawn = key;
    c.fillStyle = '#1c1530';
    c.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Hall: alternating sand tiles; the fountain in the middle.
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        if (isCorridor({ x, y })) c.fillStyle = (x + y) % 2 ? '#e9d9b4' : '#e2cfa4';
        else if (isFountain({ x, y })) c.fillStyle = '#3a6fa0';
        else continue;
        c.fillRect(x * u, y * u, u, u);
      }

    for (const room of ROOMS) this.drawRoom(room);

    // Each room framed like a picture: a brass band just inside its edge, broken at its doors, with a dark line inside it.
    for (const room of ROOMS) {
      const cells = ROOM_CELLS[room];
      const walls = this.edges(cells, (p, q) => !isOpening(p, q));
      this.band(cells, walls, u * 0.11, 'rgba(20,12,36,0.7)');
      this.band(cells, walls, u * 0.08, '#d4a63c');
    }

    // Gold like the 3D board's, brighter under the pointer, red once chosen. A square is a rounded tile with a fine rim;
    // a room is one unbroken fill, framed by a band inside its whole edge, doors included.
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
        this.band(cells, this.edges(cells, () => true), u * 0.1, rim);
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
    for (const room of ROOMS) this.drawLabel(room); // over the highlight tint, so it stays readable

    // Tokens: hall tokens on their cell; room tokens on the room's open spots.
    const inside: Partial<Record<Room, Suspect[]>> = {};
    for (const who of SUSPECTS) {
      if (!s.players.some((pl) => pl.suspect === who)) continue; // nobody plays them: no piece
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

  private drawRoom(room: Room) {
    const c = this.ctx;
    const u = this.cell;
    const q = ROOM_RECTS[room];
    const img = this.images[`room-${room}`];
    c.save();
    c.beginPath();
    for (const p of ROOM_CELLS[room]) c.rect(p.x * u, p.y * u, u + 0.5, u + 0.5);
    c.clip();
    const side = Math.max(q.w, q.h) * u;
    if (img?.complete && img.naturalWidth) {
      c.drawImage(img, (q.x + q.w / 2) * u - side / 2, (q.y + q.h / 2) * u - side / 2, side, side);
      c.fillStyle = 'rgba(20,12,36,0.4)';
    } else c.fillStyle = '#3b2a5c';
    c.fillRect(q.x * u, q.y * u, q.w * u, q.h * u);
    c.restore();

    const to = PASSAGES[room];
    if (to) {
      // The trapdoor sits in the room's cell nearest the room it leads to.
      const t = roomCentre(to);
      const p = ROOM_CELLS[room].reduce((a, b) => (Math.hypot(b.x - t.x, b.y - t.y) < Math.hypot(a.x - t.x, a.y - t.y) ? b : a));
      c.fillStyle = 'rgba(212,166,60,0.9)';
      c.font = `${u * 0.7}px system-ui, sans-serif`;
      c.fillText('⤡', (p.x + 0.5) * u, (p.y + 0.5) * u);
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

  /** A room's name, as large as fits across its box. */
  private drawLabel(room: Room) {
    const c = this.ctx;
    const u = this.cell;
    const m = roomCentre(room);
    const px = (k: number) => `600 ${k}px "Reem Kufi", Cinzel, serif`;
    c.font = px(u * 0.5);
    c.font = px(u * 0.5 * Math.min(1, (ROOM_RECTS[room].w * u * 0.9) / c.measureText(nameOf(room)).width));
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    // A dark edge keeps the name readable over any fill, the chosen room's red included.
    c.lineWidth = u * 0.07;
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(28,21,48,0.55)';
    c.strokeText(nameOf(room), m.x * u, m.y * u - u * 0.9);
    c.fillStyle = '#f6ecd2';
    c.fillText(nameOf(room), m.x * u, m.y * u - u * 0.9);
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
    c.fill();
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
