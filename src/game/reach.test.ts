import { expect, it } from 'vitest';
import { DOORS, ROOMS, SUSPECTS, isCorridor, roomAt } from './data';
import { newGame, reachable } from './engine';

it('every door joins a hall square to its room, and every room has two', () => {
  for (const d of DOORS) {
    expect(isCorridor(d.cell)).toBe(true);
    expect([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => roomAt({ x: d.cell.x + a, y: d.cell.y + b }))).toContain(d.room);
  }
  for (const r of ROOMS) expect(DOORS.filter((d) => d.room === r).length).toBeGreaterThanOrEqual(2);
});

it('a roll of 12 reaches every room from every start, with all six playing', () => {
  const s = newGame(SUSPECTS.map((x) => ({ id: x, suspect: x })));
  for (const who of SUSPECTS) for (const room of ROOMS) expect(reachable(s, who, 12, false), `${who} to ${room}`).toContainEqual({ room });
});
