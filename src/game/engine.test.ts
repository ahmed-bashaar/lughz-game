import { describe, expect, it } from 'vitest';
import { apply, matching, newGame, reachable, type State } from './engine';
import { DOORS, ROOMS, ROOM_CELLS, SIZE, STARTS, SUSPECTS, isCorridor } from './data';

const game = () =>
  newGame(
    [
      { id: 'a', suspect: 'banafsaj' },
      { id: 'b', suspect: 'qurmuz' },
      { id: 'c', suspect: 'fayruz' },
    ],
  );

describe('setup', () => {
  it('seats players in suspect order', () => {
    expect(game().players.map((p) => p.suspect)).toEqual(['qurmuz', 'fayruz', 'banafsaj']);
  });
  it('rejects bad player counts and duplicates', () => {
    expect(() => newGame([{ id: 'a', suspect: 'lulu' }])).toThrow();
    expect(() => newGame([{ id: 'a', suspect: 'lulu' }, { id: 'b', suspect: 'qurmuz' }])).toThrow(); // 3 at least
    expect(() => newGame([{ id: 'a', suspect: 'lulu' }, { id: 'b', suspect: 'lulu' }, { id: 'c', suspect: 'qurmuz' }])).toThrow();
  });
});

describe('movement', () => {
  it('reaches corridor cells up to the roll, not past it', () => {
    const s = game(); // qurmuz at (8,7)
    const r = reachable(s, 'qurmuz', 2);
    expect(r).toContainEqual({ x: 8, y: 5 });
    expect(r).toContainEqual({ x: 7, y: 6 });
    expect(r).not.toContainEqual({ x: 8, y: 4 });
    expect(r).not.toContainEqual({ x: 8, y: 7 });
  });
  it('enters a room through a door, costing one step', () => {
    const s = game(); // diwan door at (7,4): 4 steps from (8,7) to the door, 5 to enter
    expect(reachable(s, 'qurmuz', 4)).not.toContainEqual({ room: 'diwan' });
    expect(reachable(s, 'qurmuz', 5)).toContainEqual({ room: 'diwan' });
  });
  it('treats a room as one tile: its door square is one step out', () => {
    const s = game();
    s.tokens.qurmuz = { room: 'qaa' }; // doors at (12,5) and (11,7)
    expect(reachable(s, 'qurmuz', 1)).not.toContainEqual({ x: 11, y: 5 });
    expect(reachable(s, 'qurmuz', 2)).toEqual(expect.arrayContaining([{ x: 11, y: 5 }, { x: 10, y: 7 }]));
  });
  it("passes through other players' tokens but never stops on one", () => {
    const s = newGame(['qurmuz', 'lulu', 'zumurrud', 'kahraman'].map((suspect, i) => ({ id: String(i), suspect: suspect as 'lulu' })));
    s.tokens.lulu = { x: 7, y: 7 };
    s.tokens.zumurrud = { x: 8, y: 6 }; // kahraman starts at (9,7); the fountain is south
    expect(reachable(s, 'qurmuz', 1)).toEqual([]);
    const r = reachable(s, 'qurmuz', 2);
    expect(r).toEqual(expect.arrayContaining([{ x: 6, y: 7 }, { x: 8, y: 5 }, { x: 10, y: 7 }]));
    for (const c of [{ x: 7, y: 7 }, { x: 8, y: 6 }, { x: 9, y: 7 }]) expect(r).not.toContainEqual(c);
  });
  it('leaves a room through a door a piece stands on, and shares rooms', () => {
    const s = newGame(['qurmuz', 'lulu', 'zumurrud'].map((suspect, i) => ({ id: String(i), suspect: suspect as 'lulu' })));
    s.tokens.qurmuz = { room: 'qaa' };
    s.tokens.lulu = { x: 11, y: 7 }; // on one of the qaa's doors
    const r = reachable(s, 'qurmuz', 2);
    expect(r).not.toContainEqual({ x: 11, y: 7 });
    expect(r).toContainEqual({ x: 10, y: 7 }); // through lulu's door
    s.tokens.lulu = { room: 'majlis' };
    s.tokens.qurmuz = { x: 11, y: 4 }; // next to the majlis door at (11,3)
    expect(reachable(s, 'qurmuz', 2)).toContainEqual({ room: 'majlis' });
  });
  it('is not blocked by pieces nobody plays', () => {
    const s = game(); // lulu, zumurrud and kahraman are not playing
    s.tokens.lulu = { x: 7, y: 7 };
    s.tokens.zumurrud = { x: 8, y: 6 };
    expect(reachable(s, 'qurmuz', 1)).toEqual(expect.arrayContaining([{ x: 7, y: 7 }, { x: 8, y: 6 }, { x: 9, y: 7 }]));
  });
  it('is not blocked by an eliminated player', () => {
    const s = game();
    s.tokens.banafsaj = { x: 9, y: 7 };
    expect(reachable(s, 'qurmuz', 1)).not.toContainEqual({ x: 9, y: 7 });
    s.players.find((p) => p.suspect === 'banafsaj')!.out = true;
    expect(reachable(s, 'qurmuz', 1)).toContainEqual({ x: 9, y: 7 });
  });
  it('leaves a room only through its doors, never straight into the next room', () => {
    const s = game();
    s.tokens.qurmuz = { room: 'qaa' };
    const r = reachable(s, 'qurmuz', 1);
    expect(r).toEqual(expect.arrayContaining([{ x: 12, y: 5 }, { x: 11, y: 7 }]));
    for (const room of ['qaa', 'majlis', 'sahn'] as const) expect(r).not.toContainEqual({ room });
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
    expect(() => apply(r, 0, { t: 'move', to: { x: 11, y: 6 } })).toThrow('unreachable');
    expect(() => apply(r, 0, { t: 'end' })).toThrow('must move first');
    expect(() => apply(s, 0, { t: 'roll', value: 13 })).toThrow('bad roll');
    expect(() => apply(s, 0, { t: 'roll', value: 1 })).toThrow('bad roll');
    expect(() => apply(s, 0, { t: 'roll', value: 7, dice: [3, 3] })).toThrow('bad roll');
  });

  it('a room entered last turn is closed on the next, unless summoned there', () => {
    let s = apply(toDiwan(), 0, { t: 'suggest', suspect: 'qurmuz', weapon: 'samm' });
    s = apply(apply(s, 1, { t: 'refute', shown: false }), 2, { t: 'refute', shown: false });
    s = apply(s, 0, { t: 'end' });
    expect(s.barred).toEqual({ qurmuz: 'diwan' });
    s.tokens.qurmuz = { x: 10, y: 5 }; // as if summoned away: the diwan's door square is one step off
    const nearDoor = { ...s, turn: 0, phase: 'start' as const };
    expect(reachable(nearDoor, 'qurmuz', 2)).not.toContainEqual({ room: 'diwan' });
    expect(reachable({ ...nearDoor, barred: {} }, 'qurmuz', 2)).toContainEqual({ room: 'diwan' });
    // Fayruz suggests Qurmuz in the diwan: summoned there, it is open again.
    const f = apply({ ...s, tokens: { ...s.tokens, fayruz: { room: 'diwan' } }, turn: 1, phase: 'act', canSuggest: true }, 1, { t: 'suggest', suspect: 'qurmuz', weapon: 'samm' });
    expect(f.barred).toEqual({});
  });

  it('entering a room means suggesting: the turn cannot end first', () => {
    expect(() => apply(toDiwan(), 0, { t: 'end' })).toThrow('must suggest');
  });

  it('suggest pulls the suspect and weapon, then refuters go in seat order', () => {
    let s = apply(toDiwan(), 0, { t: 'suggest', suspect: 'banafsaj', weapon: 'samm' });
    expect(s.tokens.banafsaj).toEqual({ room: 'diwan' });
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

  it('a summoned player rolls, then may enter the room they stand in and suggest there', () => {
    let s = apply(toDiwan(), 0, { t: 'suggest', suspect: 'banafsaj', weapon: 'samm' });
    s = apply(s, 1, { t: 'refute', shown: true });
    s = apply(s, 0, { t: 'end' }); // fayruz
    s = apply(apply(s, 1, { t: 'roll', value: 2 }), 1, { t: 'move', to: { x: 8, y: 12 } });
    s = apply(s, 1, { t: 'end' }); // banafsaj, summoned into diwan
    expect(() => apply(s, 2, { t: 'suggest', suspect: 'qurmuz', weapon: 'sayf' })).toThrow(); // not before the roll
    s = apply(s, 2, { t: 'roll', value: 2 });
    expect(reachable(s, 'banafsaj', 2)).toContainEqual({ room: 'diwan' });
    s = apply(s, 2, { t: 'move', to: { room: 'diwan' } });
    expect(s.log.at(-1)).toMatchObject({ t: 'move' });
    s = apply(s, 2, { t: 'suggest', suspect: 'qurmuz', weapon: 'sayf' });
    expect(s.suggestion!.room).toBe('diwan');
    expect(s.summoned.banafsaj).toBeUndefined();
  });

  it('after the roll, the trapdoor tunnel to the opposite corner room is one of the moves', () => {
    let s = apply(toDiwan(), 0, { t: 'suggest', suspect: 'qurmuz', weapon: 'samm' });
    s = apply(apply(s, 1, { t: 'refute', shown: false }), 2, { t: 'refute', shown: false });
    s = apply(s, 0, { t: 'end' });
    s = apply(apply(s, 1, { t: 'roll', value: 2 }), 1, { t: 'move', to: { x: 8, y: 12 } });
    s = apply(apply(s, 1, { t: 'end' }), 2, { t: 'roll', value: 2 });
    s = apply(apply(s, 2, { t: 'move', to: { x: 7, y: 10 } }), 2, { t: 'end' });
    s.tokens.qurmuz = { room: 'majlis' };
    s = apply(s, 0, { t: 'roll', value: 2 });
    expect(reachable(s, 'qurmuz', 2)).toContainEqual({ room: 'matbakh' });
    s = apply(s, 0, { t: 'move', to: { room: 'matbakh' } });
    expect(s.tokens.qurmuz).toEqual({ room: 'matbakh' });
    expect(s.canSuggest).toBe(true);
    expect(s.log.at(-1)).toEqual({ t: 'passage', p: 0, to: 'matbakh' });
  });
});

describe('accusation', () => {
  const atEnd = (s: State): State => ({ ...s, phase: 'post' }); // a turn's moves done: accusing is open

  it('accusing waits for the end of the turn', () => {
    expect(() => apply(game(), 0, { t: 'accuse', suspect: 'lulu', weapon: 'samm', room: 'sahn', correct: false })).toThrow('cannot accuse now');
    expect(() => apply(toDiwan(), 0, { t: 'accuse', suspect: 'lulu', weapon: 'samm', room: 'sahn', correct: false })).toThrow('cannot accuse now');
  });

  it('wrong accusation eliminates; eliminated seats are skipped but still refute', () => {
    let s = apply(atEnd(game()), 0, { t: 'accuse', suspect: 'lulu', weapon: 'samm', room: 'sahn', correct: false });
    expect(s.players[0].out).toBe(true);
    expect(s.turn).toBe(1);
    s = apply(apply(s, 1, { t: 'roll', value: 2 }), 1, { t: 'move', to: { x: 8, y: 12 } });
    s = apply(apply(s, 1, { t: 'end' }), 2, { t: 'roll', value: 2 });
    s = apply(apply(s, 2, { t: 'move', to: { x: 7, y: 10 } }), 2, { t: 'end' });
    expect(s.turn).toBe(1);
    s.tokens.fayruz = { room: 'bustan' };
    s.phase = 'act';
    s.canSuggest = true;
    s = apply(s, 1, { t: 'suggest', suspect: 'lulu', weapon: 'samm' });
    s = apply(s, 2, { t: 'refute', shown: false });
    expect(s.suggestion!.refuter).toBe(0);
  });

  it('correct accusation wins', () => {
    const s = apply(atEnd(game()), 0, { t: 'accuse', suspect: 'lulu', weapon: 'samm', room: 'sahn', correct: true });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
  });

  it('game ends with no winner when all are eliminated', () => {
    let s = game();
    for (const p of [0, 1, 2]) s = apply(atEnd(s), p, { t: 'accuse', suspect: 'lulu', weapon: 'samm', room: 'sahn', correct: false });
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
  it('rooms are connected, doors join neighbours, the hall is connected', () => {
    const adj = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y) === 1;
    for (const r of ROOMS) {
      const cells = ROOM_CELLS[r];
      const seen = new Set([0]);
      for (let grew = true; grew; ) {
        grew = false;
        cells.forEach((c, i) => {
          if (!seen.has(i) && [...seen].some((j) => adj(c, cells[j]))) seen.add(i), (grew = true);
        });
      }
      expect(seen.size, r).toBe(cells.length);
      expect(DOORS.some((d) => d.room === r), r).toBe(true);
    }
    for (const { room, cell } of DOORS) {
      expect(isCorridor(cell)).toBe(true);
      expect(ROOM_CELLS[room].some((c) => adj(c, cell)), room).toBe(true);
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

it('draws the turn order at random when asked', () => {
  const ps = (['qurmuz', 'lulu', 'fayruz'] as const).map((suspect, i) => ({ id: String(i), suspect }));
  expect(newGame(ps, () => 0).players.map((p) => p.suspect)).not.toEqual(newGame(ps).players.map((p) => p.suspect));
});
