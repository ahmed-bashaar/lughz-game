import {
  COLORS, PASSAGES, ROOMS, ROOM_CELLS, ROOM_RECTS, ROOM_SPOTS, SIZE, SUSPECTS, isCorridor, isFountain, roomAt, roomCentre, wallEdges,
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
  private gemAt?: XY; // the chosen square the ruby hangs over
  private under?: ImageData; // that square as painted beneath the ruby
  private spinning = false;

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
      if (hit) this.onPick?.(hit);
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

    c.strokeStyle = '#d4a63c';
    c.lineWidth = Math.max(1, u * 0.12);
    c.lineCap = 'round';
    c.beginPath();
    for (const { a, b } of wallEdges()) {
      if (a.x !== b.x) c.moveTo(b.x * u, b.y * u), c.lineTo(b.x * u, (b.y + 1) * u);
      else c.moveTo(b.x * u, b.y * u), c.lineTo((b.x + 1) * u, b.y * u);
    }
    c.stroke();

    // Gold like the 3D board's: a square is one tile, a room one unbroken fill; brighter under the pointer, red once chosen.
    for (const h of this.highlights) {
      const k = JSON.stringify(h);
      c.fillStyle = k === JSON.stringify(this.selected) ? 'rgba(230,30,45,0.38)' : k === JSON.stringify(this.hover) ? 'rgba(255,214,107,0.75)' : 'rgba(255,190,60,0.42)';
      c.beginPath();
      if (inRoom(h)) for (const p of ROOM_CELLS[h.room]) c.rect(p.x * u, p.y * u, u + 0.5, u + 0.5);
      else c.rect(h.x * u + 1, h.y * u + 1, u - 2, u - 2);
      c.fill();
      // And an outline round the whole of it, as on the 3D board.
      const cells = inRoom(h) ? ROOM_CELLS[h.room] : [h];
      const has = (x: number, y: number) => cells.some((p) => p.x === x && p.y === y);
      const d = u * 0.06; // drawn just inside the edge
      c.beginPath();
      for (const { x, y } of cells) {
        if (!has(x, y - 1)) (c.moveTo(x * u, y * u + d), c.lineTo((x + 1) * u, y * u + d));
        if (!has(x, y + 1)) (c.moveTo(x * u, (y + 1) * u - d), c.lineTo((x + 1) * u, (y + 1) * u - d));
        if (!has(x - 1, y)) (c.moveTo(x * u + d, y * u), c.lineTo(x * u + d, (y + 1) * u));
        if (!has(x + 1, y)) (c.moveTo((x + 1) * u - d, y * u), c.lineTo((x + 1) * u - d, (y + 1) * u));
      }
      c.lineWidth = u * 0.12;
      c.lineCap = 'square';
      c.strokeStyle = k === JSON.stringify(this.selected) ? '#ff2a2a' : k === JSON.stringify(this.hover) ? '#fff0c0' : '#ffd66b';
      c.stroke();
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
    this.gemAt = sel && !inRoom(sel) ? sel : undefined;
    if (!this.gemAt) return;
    // Keep the tile as painted, so each frame of the gem's spin and float repaints only that square.
    const g = this.gemAt;
    this.under = c.getImageData(Math.floor(g.x * u), Math.floor(g.y * u), Math.ceil(u) + 1, Math.ceil(u) + 1);
    this.drawGem(g, performance.now());
    if (!this.spinning && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.spinning = true;
      const frame = (now: number) => {
        const p = this.gemAt;
        if (!p || !this.under || !this.canvas.isConnected) return void (this.spinning = false);
        c.putImageData(this.under, Math.floor(p.x * this.cell), Math.floor(p.y * this.cell));
        this.drawGem(p, now);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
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
  /** The ruby over the chosen square, spinning and floating as on the 3D board (same rates): it rises off its shadow and turns. */
  private drawGem(p: XY, now: number) {
    const c = this.ctx;
    const u = this.cell;
    const lift = 0.5 + 0.5 * Math.sin(now / 300);
    const [x, y, r] = [(p.x + 0.5) * u, (p.y + 0.5) * u - u * (0.06 + 0.06 * lift), u * 0.3];
    c.beginPath();
    c.ellipse((p.x + 0.5) * u, (p.y + 0.62) * u, r * (0.85 - 0.15 * lift), r * (0.4 - 0.08 * lift), 0, 0, Math.PI * 2);
    c.fillStyle = 'rgba(40,6,16,0.35)';
    c.fill();
    // A brilliant seen from above: an octagon girdle round a smaller table, facets between.
    const spin = Math.PI / 8 + now / 400;
    const ring = (k: number, rot: number) => Array.from({ length: 8 }, (_, i) => [x + k * Math.cos(rot + (i * Math.PI) / 4), y + k * Math.sin(rot + (i * Math.PI) / 4)]);
    const girdle = ring(r, spin), table = ring(r * 0.55, spin);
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
