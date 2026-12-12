import { describe, expect, it } from 'vitest';
import { apply, matching, newGame, reachable, type State } from './engine';
import { DOORS, ROOMS, ROOM_RECTS, SIZE, STARTS, SUSPECTS, isCorridor } from './data';

const rooms = ROOMS.slice(0, 6) as unknown as (typeof ROOMS)[number][];
const game = () =>
  newGame(
    [
      { id: 'a', suspect: 'banafsaj' },
      { id: 'b', suspect: 'qurmuz' },
      { id: 'c', suspect: 'fayruz' },
    ],
    rooms,
  );

describe('setup', () => {
  it('seats players in suspect order', () => {
    expect(game().players.map((p) => p.suspect)).toEqual(['qurmuz', 'fayruz', 'banafsaj']);
  });
  it('rejects bad player counts and duplicates', () => {
    expect(() => newGame([{ id: 'a', suspect: 'lulu' }], rooms)).toThrow();
    expect(() => newGame([{ id: 'a', suspect: 'lulu' }, { id: 'b', suspect: 'lulu' }], rooms)).toThrow();
  });
});

describe('movement', () => {
  it('reaches corridor cells up to the roll, not past it', () => {
    const s = game(); // qurmuz at (8,0)
    const r = reachable(s, 'qurmuz', 2);
    expect(r).toContainEqual({ x: 8, y: 2 });
    expect(r).toContainEqual({ x: 9, y: 1 });
    expect(r).not.toContainEqual({ x: 8, y: 3 });
    expect(r).not.toContainEqual({ x: 8, y: 0 });
  });
  it('enters a room through a door, costing one step', () => {
    const s = game(); // diwan door at (9,3): 4 steps from (8,0) to the door, 5 to enter
    expect(reachable(s, 'qurmuz', 4)).not.toContainEqual({ room: 'diwan' });
    expect(reachable(s, 'qurmuz', 5)).toContainEqual({ room: 'diwan' });
  });
  it('is blocked by other tokens', () => {
    const s = game();
    s.tokens.lulu = { x: 8, y: 1 };
    s.tokens.kahraman = { x: 9, y: 0 };
    expect(reachable(s, 'qurmuz', 6)).toEqual([]);
  });
  it('leaves a room through any door', () => {
    const s = game();
    s.tokens.qurmuz = { room: 'sahn' };
    const r = reachable(s, 'qurmuz', 1);
    expect(r).toEqual(expect.arrayContaining([{ x: 12, y: 7 }, { x: 7, y: 11 }, { x: 17, y: 12 }, { x: 12, y: 15 }]));
    expect(r).not.toContainEqual({ room: 'sahn' });
  });
});

function toDiwan(): State {
  let s = game();
  s = apply(s, 0, { t: 'roll', value: 5 });
  return apply(s, 0, { t: 'move', to: { room: 'diwan' } });
}

describe('turns', () => {
  it('rejects acting out of turn and illegal moves', () => {
    const s = game();
    expect(() => apply(s, 1, { t: 'roll', value: 3 })).toThrow('not your turn');
    const r = apply(s, 0, { t: 'roll', value: 2 });
    expect(() => apply(r, 0, { t: 'move', to: { x: 8, y: 5 } })).toThrow('unreachable');
    expect(() => apply(r, 0, { t: 'end' })).toThrow('must move first');
    expect(() => apply(s, 0, { t: 'roll', value: 7 })).toThrow('bad roll');
  });

  it('suggest pulls the suspect and weapon, then refuters go in seat order', () => {
    let s = apply(toDiwan(), 0, { t: 'suggest', suspect: 'banafsaj', weapon: 'samm' });
    expect(s.tokens.banafsaj).toEqual({ room: 'diwan' });
    expect(s.weapons.samm).toBe('diwan');
    expect(s.summoned.banafsaj).toBe(true);
    expect(s.phase).toBe('refute');
    expect(s.suggestion!.refuter).toBe(1);
    expect(() => apply(s, 2, { t: 'refute', shown: true })).toThrow();
    s = apply(s, 1, { t: 'refute', shown: false });
    expect(s.suggestion!.refuter).toBe(2);
    s = apply(s, 2, { t: 'refute', shown: true });
    expect(s.phase).toBe('post');
    expect(s.log.at(-1)).toEqual({ t: 'show', p: 2, to: 0 });
    s = apply(s, 0, { t: 'end' });
    expect(s.turn).toBe(1);
  });

  it('records no refute when everyone passes', () => {
    let s = apply(toDiwan(), 0, { t: 'suggest', suspect: 'lulu', weapon: 'samm' });
    s = apply(s, 1, { t: 'refute', shown: false });
    s = apply(s, 2, { t: 'refute', shown: false });
    expect(s.phase).toBe('post');
    expect(s.log.at(-1)).toEqual({ t: 'noRefute', p: 0 });
  });

  it('only one suggestion per room entry', () => {
    let s = apply(toDiwan(), 0, { t: 'suggest', suspect: 'lulu', weapon: 'samm' });
    s = apply(s, 1, { t: 'refute', shown: true });
    expect(() => apply(s, 0, { t: 'suggest', suspect: 'lulu', weapon: 'sayf' })).toThrow();
  });

  it('a summoned player may suggest at the start of their turn', () => {
    let s = apply(toDiwan(), 0, { t: 'suggest', suspect: 'banafsaj', weapon: 'samm' });
    s = apply(s, 1, { t: 'refute', shown: true });
    s = apply(s, 0, { t: 'end' }); // fayruz
    s = apply(apply(s, 1, { t: 'roll', value: 1 }), 1, { t: 'move', to: { x: 1, y: 16 } });
    s = apply(s, 1, { t: 'end' }); // banafsaj, summoned into diwan
    s = apply(s, 2, { t: 'suggest', suspect: 'qurmuz', weapon: 'sayf' });
    expect(s.suggestion!.room).toBe('diwan');
  });

  it('secret passage moves to the opposite corner room', () => {
    let s = toDiwan();
    s = apply(s, 0, { t: 'end' });
    s = apply(apply(s, 1, { t: 'roll', value: 1 }), 1, { t: 'move', to: { x: 1, y: 16 } });
    s = apply(apply(s, 1, { t: 'end' }), 2, { t: 'roll', value: 1 });
    s = apply(apply(s, 2, { t: 'move', to: { x: 1, y: 5 } }), 2, { t: 'end' });
    s.tokens.qurmuz = { room: 'majlis' };
    s = apply(s, 0, { t: 'passage' });
    expect(s.tokens.qurmuz).toEqual({ room: 'matbakh' });
    expect(s.canSuggest).toBe(true);
  });
});

describe('accusation', () => {
  it('wrong accusation eliminates; eliminated seats are skipped but still refute', () => {
    let s = apply(game(), 0, { t: 'accuse', suspect: 'lulu', weapon: 'samm', room: 'sahn', correct: false });
    expect(s.players[0].out).toBe(true);
    expect(s.turn).toBe(1);
    s = apply(apply(s, 1, { t: 'roll', value: 1 }), 1, { t: 'move', to: { x: 1, y: 16 } });
    s = apply(apply(s, 1, { t: 'end' }), 2, { t: 'roll', value: 1 });
    s = apply(apply(s, 2, { t: 'move', to: { x: 1, y: 5 } }), 2, { t: 'end' });
    expect(s.turn).toBe(1);
    s.tokens.fayruz = { room: 'bustan' };
    s.phase = 'act';
    s.canSuggest = true;
    s = apply(s, 1, { t: 'suggest', suspect: 'lulu', weapon: 'samm' });
    s = apply(s, 2, { t: 'refute', shown: false });
    expect(s.suggestion!.refuter).toBe(0);
  });

  it('correct accusation wins', () => {
    const s = apply(game(), 0, { t: 'accuse', suspect: 'lulu', weapon: 'samm', room: 'sahn', correct: true });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
  });

  it('game ends with no winner when all are eliminated', () => {
    let s = game();
    for (const p of [0, 1, 2]) s = apply(s, p, { t: 'accuse', suspect: 'lulu', weapon: 'samm', room: 'sahn', correct: false });
    expect(s.phase).toBe('over');
    expect(s.winner).toBeUndefined();
  });
});

it('matching finds cards in a hand', () => {
  expect(matching(['lulu', 'sayf', 'sahn'], { suspect: 'lulu', weapon: 'samm', room: 'sahn' })).toEqual(['lulu', 'sahn']);
});

import { dealLocal } from './deal';
it('dealLocal hides one of each kind and deals the other 18', () => {
  const { envelope, hands } = dealLocal(4, Math.random);
  const all = hands.flat();
  expect(all).toHaveLength(18);
  expect(new Set(all).size).toBe(18);
  expect(all).not.toContain(envelope.suspect);
  expect(hands.map((h) => h.length).sort()).toEqual([4, 4, 5, 5]);
});

describe('board', () => {
  it('rooms are solid rectangles, doors touch their room, corridors are connected', () => {
    for (const r of ROOMS) {
      const q = ROOM_RECTS[r];
      for (let y = q.y; y < q.y + q.h; y++) for (let x = q.x; x < q.x + q.w; x++) expect(isCorridor({ x, y })).toBe(false);
    }
    for (const { room, cell: { x, y } } of DOORS) {
      const q = ROOM_RECTS[room];
      expect(isCorridor({ x, y })).toBe(true);
      const side = (x === q.x - 1 || x === q.x + q.w) && y >= q.y && y < q.y + q.h;
      const end = (y === q.y - 1 || y === q.y + q.h) && x >= q.x && x < q.x + q.w;
      expect(side || end).toBe(true);
    }
    const cells: string[] = [];
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (isCorridor({ x, y })) cells.push(`${x},${y}`);
    const seen = new Set([cells[0]]);
    const stack = [cells[0]];
    while (stack.length) {
      const [x, y] = stack.pop()!.split(',').map(Number);
      for (const [a, b] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const k = `${a},${b}`;
        if (isCorridor({ x: a, y: b }) && !seen.has(k)) { seen.add(k); stack.push(k); }
      }
    }
    expect(seen.size).toBe(cells.length);
    for (const s of SUSPECTS) expect(isCorridor(STARTS[s])).toBe(true);
  });
});
