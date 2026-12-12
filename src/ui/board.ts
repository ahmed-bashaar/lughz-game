import { COLORS, DOORS, PASSAGES, ROOMS, ROOM_RECTS, SIZE, SUSPECTS, WEAPONS, isCorridor, type Room, type Suspect } from '../game/data';
import { inRoom, type Pos, type State } from '../game/engine';
import { nameOf } from '../i18n';

export type Images = Partial<Record<string, HTMLImageElement>>;

/** Draws the board into a canvas and maps clicks back to board positions. */
export class Board {
  readonly canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private cell = 20;
  highlights: Pos[] = [];
  onPick?: (p: Pos) => void;
  images: Images = {};

  constructor(private getState: () => State) {
    this.canvas.className = 'board';
    this.canvas.addEventListener('click', (e) => {
      const r = this.canvas.getBoundingClientRect();
      const x = Math.floor(((e.clientX - r.left) / r.width) * SIZE);
      const y = Math.floor(((e.clientY - r.top) / r.height) * SIZE);
      const room = ROOMS.find((k) => {
        const q = ROOM_RECTS[k];
        return x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h;
      });
      const pos: Pos = room ? { room } : { x, y };
      const hit = this.highlights.find((h) => (inRoom(h) ? inRoom(pos) && h.room === pos.room : !inRoom(pos) && h.x === pos.x && h.y === pos.y));
      if (hit) this.onPick?.(hit);
    });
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
    c.fillStyle = '#1c1530';
    c.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Corridors: alternating sand tiles.
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++)
        if (isCorridor({ x, y })) {
          c.fillStyle = (x + y) % 2 ? '#e9d9b4' : '#e2cfa4';
          c.fillRect(x * u, y * u, u, u);
        }

    for (const room of ROOMS) this.drawRoom(room, s);

    // Doors: a gold bar on the room edge facing the corridor cell.
    c.fillStyle = '#d4a63c';
    for (const d of DOORS) {
      const q = ROOM_RECTS[d.room];
      const { x, y } = d.cell;
      if (x === q.x - 1) c.fillRect(q.x * u - u * 0.12, y * u + u * 0.15, u * 0.24, u * 0.7);
      else if (x === q.x + q.w) c.fillRect(x * u - u * 0.12, y * u + u * 0.15, u * 0.24, u * 0.7);
      else if (y === q.y - 1) c.fillRect(x * u + u * 0.15, q.y * u - u * 0.12, u * 0.7, u * 0.24);
      else c.fillRect(x * u + u * 0.15, y * u - u * 0.12, u * 0.7, u * 0.24);
    }

    for (const h of this.highlights) {
      c.fillStyle = 'rgba(212,166,60,0.55)';
      if (inRoom(h)) {
        const q = ROOM_RECTS[h.room];
        c.strokeStyle = '#ffd36b';
        c.lineWidth = u * 0.25;
        c.strokeRect(q.x * u + u * 0.15, q.y * u + u * 0.15, q.w * u - u * 0.3, q.h * u - u * 0.3);
      } else c.fillRect(h.x * u + 1, h.y * u + 1, u - 2, u - 2);
    }

    // Tokens: corridor tokens on their cell; room tokens laid out in the room.
    const inside: Partial<Record<Room, Suspect[]>> = {};
    for (const who of SUSPECTS) {
      const p = s.tokens[who];
      if (inRoom(p)) (inside[p.room] ??= []).push(who);
      else this.drawToken(who, (p.x + 0.5) * u, (p.y + 0.5) * u, u * 0.42, s);
    }
    for (const room of ROOMS) {
      const q = ROOM_RECTS[room];
      (inside[room] ?? []).forEach((who, i) => {
        const cx = q.x + 1 + (i % 3) * 1.6;
        const cy = q.y + q.h - 1.4 - Math.floor(i / 3) * 1.5;
        this.drawToken(who, cx * u, cy * u, u * 0.62, s);
      });
    }
  }

  private drawRoom(room: Room, s: State) {
    const c = this.ctx;
    const u = this.cell;
    const q = ROOM_RECTS[room];
    const img = this.images[`room-${room}`];
    c.save();
    c.beginPath();
    c.rect(q.x * u, q.y * u, q.w * u, q.h * u);
    c.clip();
    if (img?.complete && img.naturalWidth) {
      c.drawImage(img, q.x * u, q.y * u, q.w * u, q.h * u);
      c.fillStyle = 'rgba(20,12,36,0.35)';
      c.fillRect(q.x * u, q.y * u, q.w * u, q.h * u);
    } else {
      c.fillStyle = room === 'sahn' ? '#2f5a4a' : '#3b2a5c';
      c.fillRect(q.x * u, q.y * u, q.w * u, q.h * u);
    }
    c.restore();
    c.strokeStyle = '#d4a63c';
    c.lineWidth = Math.max(1, u * 0.08);
    c.strokeRect(q.x * u + 1, q.y * u + 1, q.w * u - 2, q.h * u - 2);

    c.fillStyle = '#f6ecd2';
    c.font = `600 ${u * 0.62}px "Noto Naskh Arabic", system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'top';
    c.fillText(nameOf(room), (q.x + q.w / 2) * u, q.y * u + u * 0.3);

    // Weapons resting here.
    const ws = WEAPONS.filter((w) => s.weapons[w] === room);
    c.font = `${u * 0.45}px system-ui, sans-serif`;
    ws.forEach((w, i) => {
      const wi = this.images[`weapon-${w}`];
      const x = (q.x + q.w - 1.2) * u;
      const y = (q.y + 1.3 + i * 1.1) * u;
      if (wi?.complete && wi.naturalWidth) c.drawImage(wi, x - u * 0.5, y - u * 0.1, u, u);
      else {
        c.fillStyle = '#f6ecd2';
        c.fillText(nameOf(w), x, y);
      }
    });

    if (PASSAGES[room]) {
      const corner = { maktaba: [q.w - 1, q.h - 1], sath: [0, 0], majlis: [0, q.h - 1], matbakh: [q.w - 1, 0] }[room as 'maktaba'];
      c.fillStyle = 'rgba(212,166,60,0.85)';
      c.font = `${u * 0.7}px system-ui, sans-serif`;
      c.textBaseline = 'middle';
      c.fillText('⤡', (q.x + corner[0] + 0.5) * u, (q.y + corner[1] + 0.5) * u);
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
      c.drawImage(img, x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
    }
    c.restore();
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.lineWidth = active ? r * 0.3 : r * 0.15;
    c.strokeStyle = active ? '#ffd36b' : '#1c1530';
    c.stroke();
    if (!img?.naturalWidth) {
      c.fillStyle = who === 'lulu' || who === 'kahraman' ? '#1c1530' : '#fff';
      c.font = `700 ${r}px "Noto Naskh Arabic", system-ui, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(nameOf(who).replace(/^ال/, '').slice(0, 1), x, y + r * 0.05);
    }
  }
}
