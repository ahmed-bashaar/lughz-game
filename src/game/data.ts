// Static game content: cards and board. Names live in i18n.

export const SUSPECTS = ['qurmuz', 'kahraman', 'lulu', 'zumurrud', 'fayruz', 'banafsaj'] as const;
export const WEAPONS = ['khanjar', 'dallah', 'shamadan', 'habl', 'sayf', 'samm'] as const;
export const ROOMS = ['maktaba', 'majlis', 'diwan', 'bustan', 'sahn', 'qaa', 'matbakh', 'makhzan', 'sath'] as const;

export type Suspect = (typeof SUSPECTS)[number];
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

// Board: 24x24 courtyard house. Letters are rooms, '.' is corridor, ' ' is a garden bed (not walkable).
export const SIZE = 24;
export type XY = { x: number; y: number };

const MAP = [
  'KKKKKKK ..DDDDDD ..MMMMM',
  'KKKKKKK ..DDDDDD ..MMMMM',
  'KKKKKKK ..DDDDDD ..MMMMM',
  'KKKKKKK ..DDDDDD ..MMMMM',
  'KKKKKKK...DDDDDD...MMMMM',
  '...................MMMMM',
  '...................MMMMM',
  '     ..............MMMMM',
  'BBBBB ..SSSSSSSSS..     ',
  'BBBBB ..SSSSSSSSS.......',
  'BBBBB ..SSSSSSSSS.......',
  'BBBBB...SSSSSSSSS..QQQQQ',
  'BBBBB ..SSSSSSSSS..QQQQQ',
  'BBBBB ..SSSSSSSSS..QQQQQ',
  'BBBBB ..SSSSSSSSS..QQQQQ',
  'BBBBB .............QQQQQ',
  '...................QQQQQ',
  '  ......................',
  '.........ZZZZZ..........',
  'TTTTTT.. ZZZZZ.. RRRRRRR',
  'TTTTTT.. ZZZZZ.. RRRRRRR',
  'TTTTTT.. ZZZZZ...RRRRRRR',
  'TTTTTT.. ZZZZZ.. RRRRRRR',
  'TTTTTT.. ZZZZZ.. RRRRRRR',
];
const LETTER: Record<Room, string> = {
  maktaba: 'K', majlis: 'M', diwan: 'D', bustan: 'B', sahn: 'S', qaa: 'Q', matbakh: 'T', makhzan: 'Z', sath: 'R',
};

// Bounding box of each room's letters (a test checks they are solid rectangles).
export const ROOM_RECTS = Object.fromEntries(
  ROOMS.map((r) => {
    const pts = MAP.flatMap((row, y) => [...row].flatMap((c, x) => (c === LETTER[r] ? [{ x, y }] : [])));
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const x = Math.min(...xs), y = Math.min(...ys);
    return [r, { x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1 }];
  }),
) as Record<Room, { x: number; y: number; w: number; h: number }>;

export const isCorridor = ({ x, y }: XY) => MAP[y]?.[x] === '.';

// Each door joins a room to the corridor cell just outside it.
export const DOORS: { room: Room; cell: XY }[] = [
  { room: 'maktaba', cell: { x: 7, y: 4 } },
  { room: 'maktaba', cell: { x: 3, y: 5 } },
  { room: 'diwan', cell: { x: 9, y: 3 } },
  { room: 'diwan', cell: { x: 12, y: 5 } },
  { room: 'diwan', cell: { x: 16, y: 4 } },
  { room: 'majlis', cell: { x: 18, y: 2 } },
  { room: 'majlis', cell: { x: 18, y: 6 } },
  { room: 'bustan', cell: { x: 5, y: 11 } },
  { room: 'bustan', cell: { x: 2, y: 16 } },
  { room: 'sahn', cell: { x: 12, y: 7 } },
  { room: 'sahn', cell: { x: 7, y: 11 } },
  { room: 'sahn', cell: { x: 17, y: 12 } },
  { room: 'sahn', cell: { x: 12, y: 15 } },
  { room: 'qaa', cell: { x: 21, y: 10 } },
  { room: 'qaa', cell: { x: 18, y: 14 } },
  { room: 'matbakh', cell: { x: 3, y: 18 } },
  { room: 'matbakh', cell: { x: 6, y: 21 } },
  { room: 'makhzan', cell: { x: 11, y: 17 } },
  { room: 'makhzan', cell: { x: 14, y: 21 } },
  { room: 'sath', cell: { x: 20, y: 18 } },
  { room: 'sath', cell: { x: 16, y: 21 } },
];

// Corner rooms are linked by secret passages.
export const PASSAGES: Partial<Record<Room, Room>> = {
  maktaba: 'sath',
  sath: 'maktaba',
  majlis: 'matbakh',
  matbakh: 'majlis',
};

export const STARTS: Record<Suspect, XY> = {
  qurmuz: { x: 8, y: 0 },
  kahraman: { x: 23, y: 9 },
  lulu: { x: 15, y: 23 },
  zumurrud: { x: 7, y: 23 },
  fayruz: { x: 0, y: 16 },
  banafsaj: { x: 0, y: 5 },
};
