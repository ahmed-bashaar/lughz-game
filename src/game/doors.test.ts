import { expect, it } from 'vitest';
import { newGame, reachable, inRoom } from './engine';
import { DOORS, SIZE, SUSPECTS, isCorridor } from './data';

it('a reachable room always has its door square highlighted too (unless you stand on it)', () => {
  const bad: string[] = [];
  const s = newGame([{ id: 'a', suspect: SUSPECTS[0] }, { id: 'b', suspect: SUSPECTS[1] }, { id: 'c', suspect: SUSPECTS[2] }]);
  const who = SUSPECTS[0];
  for (const o of SUSPECTS) if (o !== who) s.tokens[o] = { x: -10, y: -10 } as never; // out of the way
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      if (!isCorridor({ x, y })) continue;
      s.tokens[who] = { x, y };
      for (let n = 1; n <= 6; n++) {
        const r = reachable(s, who, n);
        for (const h of r) if (inRoom(h)) {
          const doors = DOORS.filter((d) => d.room === h.room);
          const lit = doors.some((d) => (d.cell.x === x && d.cell.y === y) || r.some((c) => !inRoom(c) && c.x === d.cell.x && c.y === d.cell.y));
          if (!lit) bad.push(`${x},${y} roll ${n} -> ${h.room}`);
        }
      }
    }
  expect(bad.slice(0, 10)).toEqual([]);
});
