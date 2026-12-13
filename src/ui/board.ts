import {
  COLORS, PASSAGES, ROOMS, ROOM_CELLS, ROOM_RECTS, ROOM_SPOTS, SIZE, SUSPECTS, isCorridor, isFountain, roomAt, roomCentre, wallEdges,
  type Room, type Suspect,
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

    for (const h of this.highlights) {
      const k = JSON.stringify(h);
      c.fillStyle = k === JSON.stringify(this.selected) ? 'rgba(255,42,42,0.85)' : k === JSON.stringify(this.hover) ? 'rgba(160,240,255,0.8)' : 'rgba(95,227,255,0.45)';
      for (const p of inRoom(h) ? ROOM_CELLS[h.room] : [h]) c.fillRect(p.x * u + 1, p.y * u + 1, u - 2, u - 2);
    }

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

    const m = roomCentre(room);
    c.fillStyle = '#f6ecd2';
    c.font = `600 ${u * 0.62}px "Reem Kufi", Cinzel, serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(nameOf(room), m.x * u, m.y * u - u * 1.2);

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
