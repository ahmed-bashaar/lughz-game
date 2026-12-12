import { DOORS, isCorridor, linkedRooms, type Room, type XY } from '../game/data';
import { inRoom, type Pos } from '../game/engine';

/** Shortest corridor walk for animating a move: the cells stepped on, from start to destination
 * (rooms count as one stop each end). Empty when no walk joins them, e.g. a secret passage. */
export function walkPath(from: Pos, to: Pos): Pos[] {
  if (inRoom(from) && inRoom(to) && linkedRooms(from.room).includes(to.room)) return [from, to];
  const key = (c: XY) => `${c.x},${c.y}`;
  const doorsOf = (r: Room) => DOORS.filter((d) => d.room === r).map((d) => d.cell);
  const starts = inRoom(from) ? doorsOf(from.room) : [from];
  const goals = new Set((inRoom(to) ? doorsOf(to.room) : [to]).map(key));
  const prev = new Map<string, string | null>();
  const cells = new Map<string, XY>();
  let frontier = starts;
  for (const c of starts) prev.set(key(c), null), cells.set(key(c), c);
  let hit: string | undefined;
  while (frontier.length && !hit) {
    hit = frontier.map(key).find((k) => goals.has(k));
    if (hit) break;
    const next: XY[] = [];
    for (const c of frontier)
      for (const n of [{ x: c.x + 1, y: c.y }, { x: c.x - 1, y: c.y }, { x: c.x, y: c.y + 1 }, { x: c.x, y: c.y - 1 }]) {
        if (!isCorridor(n) || prev.has(key(n))) continue;
        prev.set(key(n), key(c));
        cells.set(key(n), n);
        next.push(n);
      }
    frontier = next;
  }
  if (!hit) return [];
  const walk: Pos[] = [];
  for (let k: string | null = hit; k; k = prev.get(k) ?? null) walk.unshift(cells.get(k)!);
  if (inRoom(from)) walk.unshift(from);
  else walk.shift(); // the start cell itself is not a step
  if (inRoom(to)) walk.push(to);
  return walk;
}
