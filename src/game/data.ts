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

// Board: 24x24 grid. Rooms are 3x3 blocks separated by 2-wide corridors.
export const SIZE = 24;
export type XY = { x: number; y: number };

export const ROOM_RECTS: Record<Room, { x: number; y: number; w: number; h: number }> = {
  maktaba: { x: 0, y: 0, w: 7, h: 7 },
  majlis: { x: 9, y: 0, w: 6, h: 7 },
  diwan: { x: 17, y: 0, w: 7, h: 7 },
  bustan: { x: 0, y: 9, w: 7, h: 6 },
  sahn: { x: 9, y: 9, w: 6, h: 6 },
  qaa: { x: 17, y: 9, w: 7, h: 6 },
  matbakh: { x: 0, y: 17, w: 7, h: 7 },
  makhzan: { x: 9, y: 17, w: 6, h: 7 },
  sath: { x: 17, y: 17, w: 7, h: 7 },
};

const CORRIDOR_LINES = [7, 8, 15, 16];
export const isCorridor = ({ x, y }: XY) =>
  x >= 0 && y >= 0 && x < SIZE && y < SIZE && (CORRIDOR_LINES.includes(x) || CORRIDOR_LINES.includes(y));

// Each door joins a room to the corridor cell just outside it.
export const DOORS: { room: Room; cell: XY }[] = [
  { room: 'maktaba', cell: { x: 7, y: 3 } },
  { room: 'maktaba', cell: { x: 3, y: 7 } },
  { room: 'majlis', cell: { x: 8, y: 4 } },
  { room: 'majlis', cell: { x: 11, y: 7 } },
  { room: 'diwan', cell: { x: 16, y: 3 } },
  { room: 'diwan', cell: { x: 20, y: 7 } },
  { room: 'bustan', cell: { x: 3, y: 8 } },
  { room: 'bustan', cell: { x: 7, y: 12 } },
  { room: 'sahn', cell: { x: 11, y: 8 } },
  { room: 'sahn', cell: { x: 8, y: 11 } },
  { room: 'sahn', cell: { x: 15, y: 12 } },
  { room: 'sahn', cell: { x: 12, y: 15 } },
  { room: 'qaa', cell: { x: 20, y: 8 } },
  { room: 'qaa', cell: { x: 16, y: 11 } },
  { room: 'matbakh', cell: { x: 3, y: 16 } },
  { room: 'matbakh', cell: { x: 7, y: 20 } },
  { room: 'makhzan', cell: { x: 11, y: 16 } },
  { room: 'makhzan', cell: { x: 15, y: 20 } },
  { room: 'sath', cell: { x: 16, y: 20 } },
  { room: 'sath', cell: { x: 20, y: 16 } },
];

export const PASSAGES: Partial<Record<Room, Room>> = {
  maktaba: 'sath',
  sath: 'maktaba',
  diwan: 'matbakh',
  matbakh: 'diwan',
};

export const STARTS: Record<Suspect, XY> = {
  qurmuz: { x: 15, y: 0 },
  kahraman: { x: 23, y: 8 },
  lulu: { x: 16, y: 23 },
  zumurrud: { x: 7, y: 23 },
  fayruz: { x: 0, y: 15 },
  banafsaj: { x: 0, y: 7 },
};
