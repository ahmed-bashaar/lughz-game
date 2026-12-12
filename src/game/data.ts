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

// Board: 24x24 house with rooms around the edge and a plaza in the middle where everyone starts.
// Letters are rooms, '.' is corridor, ' ' is a garden bed and F the plaza fountain (neither walkable).
export const SIZE = 24;
export type XY = { x: number; y: number };

const MAP = [
  'KKKKKK...DDDDDD...MMMMMM',
  'KKKKKK. .DDDDDD. .MMMMMM',
  'KKKKKK. .DDDDDD. .MMMMMM',
  'KKKKKK. .DDDDDD. .MMMMMM',
  'KKKKKK. .DDDDDD. .MMMMMM',
  '....... .DDDDDD. .MMMMMM',
  '........................',
  'BBBBBB..................',
  'BBBBBB... .... ...QQQQQQ',
  'BBBBBB............QQQQQQ',
  'BBBBBB............QQQQQQ',
  'BBBBBB.....FF.....QQQQQQ',
  '...........FF.....QQQQQQ',
  '..................QQQQQQ',
  'SSSSSS............QQQQQQ',
  'SSSSSS... .... .........',
  'SSSSSS..................',
  'SSSSSS............RRRRRR',
  '.........ZZZZZZ...RRRRRR',
  'TTTTTT. .ZZZZZZ. .RRRRRR',
  'TTTTTT. .ZZZZZZ. .RRRRRR',
  'TTTTTT. .ZZZZZZ. .RRRRRR',
  'TTTTTT. .ZZZZZZ. .RRRRRR',
  'TTTTTT...ZZZZZZ...RRRRRR',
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
export const isFountain = ({ x, y }: XY) => MAP[y]?.[x] === 'F';

// Each door joins a room to the corridor cell just outside it.
export const DOORS: { room: Room; cell: XY }[] = [
  { room: 'maktaba', cell: { x: 6, y: 2 } },
  { room: 'maktaba', cell: { x: 3, y: 5 } },
  { room: 'diwan', cell: { x: 8, y: 3 } },
  { room: 'diwan', cell: { x: 15, y: 2 } },
  { room: 'diwan', cell: { x: 11, y: 6 } },
  { room: 'majlis', cell: { x: 17, y: 3 } },
  { room: 'majlis', cell: { x: 20, y: 6 } },
  { room: 'bustan', cell: { x: 2, y: 6 } },
  { room: 'bustan', cell: { x: 6, y: 10 } },
  { room: 'sahn', cell: { x: 3, y: 13 } },
  { room: 'sahn', cell: { x: 6, y: 15 } },
  { room: 'qaa', cell: { x: 20, y: 7 } },
  { room: 'qaa', cell: { x: 17, y: 11 } },
  { room: 'qaa', cell: { x: 20, y: 15 } },
  { room: 'matbakh', cell: { x: 3, y: 18 } },
  { room: 'matbakh', cell: { x: 6, y: 21 } },
  { room: 'makhzan', cell: { x: 11, y: 17 } },
  { room: 'makhzan', cell: { x: 8, y: 21 } },
  { room: 'makhzan', cell: { x: 15, y: 21 } },
  { room: 'sath', cell: { x: 20, y: 16 } },
  { room: 'sath', cell: { x: 17, y: 20 } },
];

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
  kahraman: { x: 13, y: 11 },
  lulu: { x: 13, y: 12 },
  zumurrud: { x: 12, y: 13 },
  fayruz: { x: 10, y: 12 },
  banafsaj: { x: 10, y: 11 },
};
