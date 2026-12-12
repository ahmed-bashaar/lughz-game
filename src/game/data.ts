// Static game content: cards and board. Names live in i18n.

export const SUSPECTS = ['qurmuz', 'kahraman', 'lulu', 'zumurrud', 'fayruz', 'banafsaj'] as const;
export const WEAPONS = ['khanjar', 'dallah', 'shamadan', 'habl', 'sayf', 'samm'] as const;
export const ROOMS = ['maktaba', 'majlis', 'diwan', 'bustan', 'sahn', 'qaa', 'matbakh', 'makhzan', 'sath'] as const;

export type Suspect = (typeof SUSPECTS)[number];
/** The women, for Arabic verb agreement. */
export const FEMALE: ReadonlySet<Suspect> = new Set(['lulu', 'zumurrud', 'fayruz']);
export type Weapon = (typeof WEAPONS)[number];
export type Room = (typeof ROOMS)[number];
export type Card = Suspect | Weapon | Room;
export const ALL_CARDS: readonly Card[] = [...SUSPECTS, ...WEAPONS, ...ROOMS];

export const isSuspect = (c: string): c is Suspect => (SUSPECTS as readonly string[]).includes(c);
export const isWeapon = (c: string): c is Weapon => (WEAPONS as readonly string[]).includes(c);
export const isRoom = (c: string): c is Room => (ROOMS as readonly string[]).includes(c);

export const COLORS: Record<Suspect, string> = {
  qurmuz: '#b3182b',
  kahraman: '#e0a526',
  lulu: '#ece6d6',
  zumurrud: '#1f8a4c',
  fayruz: '#2a9fb5',
  banafsaj: '#7b3fa0',
};

// Board: a dollhouse on a 24x24 grid. Rooms of any shape sit wall to wall; a small hall runs through the middle,
// where everyone starts around the fountain. Letters are rooms, '.' is hall, F the fountain, ' ' garden outside the house.
export const SIZE = 24;
export type XY = { x: number; y: number };

const MAP = [
  '       DDDDDDDDDD       ',
  '       DDDDDDDDDD       ',
  '  KKKKKDDDDDDDDDDMMMMM  ',
  '  KKKKKKDDDDDDDDMMMMMM  ',
  '  KKKKKKDDDDDDDDMMMMMM  ',
  '  KKKKKK..DDDD..MMMMMM  ',
  'BBBBBBB..........QQQQQ  ',
  'BBBBBBB..........QQQQQ  ',
  'BBBBBBBBB......QQQQQQQ  ',
  'BBBBBBBBB......QQQQQQQ  ',
  'BBBBBBBB........QQQQQQ  ',
  'BBBBBBBB...FF...QQQQQQ  ',
  'BBBBBBBB...FF...SSSSSSSS',
  'BBBBBBBB........SSSSSSSS',
  '  TTTTTTT......SSSSSSSSS',
  '  TTTTTTT......SSSSSSSSS',
  '  TTTTT..........SSSSSSS',
  '  TTTTT..........RRRRR  ',
  '  TTTTTT..ZZZZ..RRRRRR  ',
  '  TTTTZZZZZZZZZZZZRRRR  ',
  '  TTTTZZZZZZZZZZZZRRRR  ',
  '  TTTTZZZZZZZZZZZZRRRR  ',
  '      ZZZZZZZZZZZZ      ',
  '      ZZZZZZZZZZZZ      ',
];
const LETTER: Record<Room, string> = {
  maktaba: 'K', majlis: 'M', diwan: 'D', bustan: 'B', sahn: 'S', qaa: 'Q', matbakh: 'T', makhzan: 'Z', sath: 'R',
};
const BY_LETTER = Object.fromEntries(ROOMS.map((r) => [LETTER[r], r])) as Record<string, Room>;

export const isCorridor = ({ x, y }: XY) => MAP[y]?.[x] === '.';
export const isFountain = ({ x, y }: XY) => MAP[y]?.[x] === 'F';
export const isGarden = ({ x, y }: XY) => MAP[y]?.[x] === ' ';
export const roomAt = ({ x, y }: XY): Room | undefined => BY_LETTER[MAP[y]?.[x] ?? ''];
/** What fills a cell: a room letter, '.', 'F', or '' off the board. */
export const areaAt = ({ x, y }: XY) => MAP[y]?.[x] ?? '';

/** Walls: every cell edge with a room on at least one side, a different area on the other, and no doorway. */
export function wallEdges(): { a: XY; b: XY; room: Room }[] {
  const out: { a: XY; b: XY; room: Room }[] = [];
  for (let y = -1; y < SIZE; y++)
    for (let x = -1; x < SIZE; x++)
      for (const b of [{ x: x + 1, y }, { x, y: y + 1 }]) {
        const a = { x, y };
        const room = roomAt(a) ?? roomAt(b);
        if (room && areaAt(a) !== areaAt(b) && !isOpening(a, b)) out.push({ a, b, room });
      }
  return out;
}

export const ROOM_CELLS = Object.fromEntries(
  ROOMS.map((r) => [r, MAP.flatMap((row, y) => [...row].flatMap((c, x) => (c === LETTER[r] ? [{ x, y }] : [])))]),
) as Record<Room, XY[]>;

/** Bounding box of each room. */
export const ROOM_RECTS = Object.fromEntries(
  ROOMS.map((r) => {
    const xs = ROOM_CELLS[r].map((p) => p.x), ys = ROOM_CELLS[r].map((p) => p.y);
    const x = Math.min(...xs), y = Math.min(...ys);
    return [r, { x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1 }];
  }),
) as Record<Room, { x: number; y: number; w: number; h: number }>;

/** Centre of a room's cells, in board units. */
export const roomCentre = (r: Room) => {
  const cs = ROOM_CELLS[r];
  return { x: cs.reduce((t, c) => t + c.x, 0) / cs.length + 0.5, y: cs.reduce((t, c) => t + c.y, 0) / cs.length + 0.5 };
};

const N4 = ({ x, y }: XY) => [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }];

/** Where pieces stand in a room: its cells deepest from the walls first. */
export const ROOM_SPOTS = Object.fromEntries(
  ROOMS.map((r) => {
    const depth = new Map<string, number>();
    let ring = ROOM_CELLS[r].filter((c) => N4(c).some((n) => roomAt(n) !== r));
    for (let d = 0; ring.length; d++) {
      ring.forEach((c) => depth.set(`${c.x},${c.y}`, d));
      ring = [...new Map(ring.flatMap(N4).filter((n) => roomAt(n) === r && !depth.has(`${n.x},${n.y}`)).map((n) => [`${n.x},${n.y}`, n])).values()];
    }
    const q = ROOM_RECTS[r];
    const mid = { x: q.x + q.w / 2 - 0.5, y: q.y + q.h / 2 - 0.5 };
    const score = (c: XY) => depth.get(`${c.x},${c.y}`)! * 10 - Math.hypot(c.x - mid.x, c.y - mid.y);
    return [r, [...ROOM_CELLS[r]].sort((a, b) => score(b) - score(a))];
  }),
) as Record<Room, XY[]>;

// Doors from a room to the hall cell just outside it.
export const DOORS: { room: Room; cell: XY }[] = [
  { room: 'maktaba', cell: { x: 8, y: 5 } },
  { room: 'diwan', cell: { x: 11, y: 6 } },
  { room: 'diwan', cell: { x: 14, y: 5 } },
  { room: 'majlis', cell: { x: 15, y: 5 } },
  { room: 'bustan', cell: { x: 7, y: 7 } },
  { room: 'bustan', cell: { x: 8, y: 10 } },
  { room: 'qaa', cell: { x: 16, y: 7 } },
  { room: 'qaa', cell: { x: 15, y: 10 } },
  { room: 'sahn', cell: { x: 15, y: 13 } },
  { room: 'sahn', cell: { x: 16, y: 16 } },
  { room: 'matbakh', cell: { x: 9, y: 15 } },
  { room: 'matbakh', cell: { x: 7, y: 17 } },
  { room: 'makhzan', cell: { x: 11, y: 17 } },
  { room: 'makhzan', cell: { x: 9, y: 18 } },
  { room: 'sath', cell: { x: 16, y: 17 } },
  { room: 'sath', cell: { x: 15, y: 18 } },
];

// Doors between neighbouring rooms: `ca` in room a, `cb` in room b, side by side. One step through.
export const ROOM_LINKS: { a: Room; b: Room; ca: XY; cb: XY }[] = [
  { a: 'maktaba', b: 'bustan', ca: { x: 3, y: 5 }, cb: { x: 3, y: 6 } },
  { a: 'maktaba', b: 'diwan', ca: { x: 6, y: 2 }, cb: { x: 7, y: 2 } },
  { a: 'diwan', b: 'majlis', ca: { x: 16, y: 2 }, cb: { x: 17, y: 2 } },
  { a: 'majlis', b: 'qaa', ca: { x: 20, y: 5 }, cb: { x: 20, y: 6 } },
  { a: 'bustan', b: 'matbakh', ca: { x: 3, y: 13 }, cb: { x: 3, y: 14 } },
  { a: 'qaa', b: 'sahn', ca: { x: 20, y: 11 }, cb: { x: 20, y: 12 } },
  { a: 'sahn', b: 'sath', ca: { x: 20, y: 16 }, cb: { x: 20, y: 17 } },
  { a: 'matbakh', b: 'makhzan', ca: { x: 5, y: 21 }, cb: { x: 6, y: 21 } },
  { a: 'makhzan', b: 'sath', ca: { x: 17, y: 21 }, cb: { x: 18, y: 21 } },
];
export const linkedRooms = (r: Room) => ROOM_LINKS.flatMap((l) => (l.a === r ? [l.b] : l.b === r ? [l.a] : []));

/** True where two side-by-side cells are joined by a doorway (room to hall, or room to room). */
export function isOpening(p: XY, q: XY) {
  const same = (a: XY, b: XY) => a.x === b.x && a.y === b.y;
  const rp = roomAt(p), rq = roomAt(q);
  return (
    DOORS.some((d) => (rp === d.room && same(q, d.cell)) || (rq === d.room && same(p, d.cell))) ||
    ROOM_LINKS.some((l) => (same(p, l.ca) && same(q, l.cb)) || (same(p, l.cb) && same(q, l.ca)))
  );
}

// Corner rooms are linked by secret passages.
export const PASSAGES: Partial<Record<Room, Room>> = {
  maktaba: 'sath',
  sath: 'maktaba',
  majlis: 'matbakh',
  matbakh: 'majlis',
};

// Everyone starts around the plaza fountain.
export const STARTS: Record<Suspect, XY> = {
  qurmuz: { x: 11, y: 10 },
  kahraman: { x: 12, y: 10 },
  lulu: { x: 13, y: 12 },
  zumurrud: { x: 12, y: 13 },
  fayruz: { x: 11, y: 13 },
  banafsaj: { x: 10, y: 11 },
};
