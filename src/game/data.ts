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

// Board: a dollhouse on an 18x18 grid, coarse enough that a roll of 12 reaches every room from the start. Rooms of any shape sit wall to wall; a small hall runs through the middle,
// where everyone starts around the fountain. Letters are rooms, '.' is hall, F the fountain, ' ' garden outside the house.
export const SIZE = 18;
export type XY = { x: number; y: number };

const MAP = [
  '     DDDDDDDD     ',
  ' KKKKDDDDDDDDMMMM ',
  ' KKKKDDDDDDDDMMMM ',
  ' KKKKK.DDDD.MMMMM ',
  'BBBBB........QQQQ ',
  'BBBBB........QQQQ ',
  'BBBBBB......QQQQQ ',
  'BBBBBB......QQQQQ ',
  'BBBBBB..FF..SSSSSS',
  'BBBBBB..FF..SSSSSS',
  ' TTTTT......SSSSSS',
  ' TTTTT......SSSSSS',
  ' TTTT........RRRR ',
  ' TTTT........RRRR ',
  ' TTTTT.ZZZZ.RRRRR ',
  ' TTTTZZZZZZZZRRRR ',
  '     ZZZZZZZZ     ',
  '     ZZZZZZZZ     ',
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
  { room: 'maktaba', cell: { x: 6, y: 3 } },
  { room: 'maktaba', cell: { x: 5, y: 4 } },
  { room: 'diwan', cell: { x: 7, y: 4 } },
  { room: 'diwan', cell: { x: 10, y: 4 } },
  { room: 'majlis', cell: { x: 11, y: 3 } },
  { room: 'majlis', cell: { x: 12, y: 4 } },
  { room: 'bustan', cell: { x: 5, y: 5 } },
  { room: 'bustan', cell: { x: 6, y: 9 } },
  { room: 'qaa', cell: { x: 12, y: 5 } },
  { room: 'qaa', cell: { x: 11, y: 7 } },
  { room: 'sahn', cell: { x: 11, y: 10 } },
  { room: 'sahn', cell: { x: 12, y: 12 } },
  { room: 'matbakh', cell: { x: 6, y: 10 } },
  { room: 'matbakh', cell: { x: 6, y: 14 } },
  { room: 'makhzan', cell: { x: 7, y: 13 } },
  { room: 'makhzan', cell: { x: 10, y: 13 } },
  { room: 'sath', cell: { x: 11, y: 14 } },
  { room: 'sath', cell: { x: 12, y: 13 } },
];

/** True where a room cell and the hall cell beside it are joined by a doorway. Rooms open only onto the hall. */
export function isOpening(p: XY, q: XY) {
  const same = (a: XY, b: XY) => a.x === b.x && a.y === b.y;
  const rp = roomAt(p), rq = roomAt(q);
  return DOORS.some((d) => (rp === d.room && same(q, d.cell)) || (rq === d.room && same(p, d.cell)));
}

/** Where each secret passage's trapdoor sits, in its room: clear of the room's name, on both boards. */
export const TRAPDOORS: Partial<Record<Room, XY>> = { maktaba: { x: 4, y: 3 }, sath: { x: 13, y: 14 }, majlis: { x: 13, y: 3 }, matbakh: { x: 4, y: 14 } };

// Corner rooms are linked by secret passages.
export const PASSAGES: Partial<Record<Room, Room>> = {
  maktaba: 'sath',
  sath: 'maktaba',
  majlis: 'matbakh',
  matbakh: 'majlis',
};

// Everyone starts around the plaza fountain.
export const STARTS: Record<Suspect, XY> = {
  qurmuz: { x: 8, y: 7 },
  kahraman: { x: 9, y: 7 },
  lulu: { x: 10, y: 9 },
  zumurrud: { x: 9, y: 10 },
  fayruz: { x: 8, y: 10 },
  banafsaj: { x: 7, y: 8 },
};
