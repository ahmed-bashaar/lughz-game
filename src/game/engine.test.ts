import { describe, expect, it } from 'vitest';
import { apply, matching, newGame, reachable, type State } from './engine';
import { ROOMS } from './data';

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
    const s = game(); // qurmuz at (15,0)
    const r = reachable(s, 'qurmuz', 2);
    expect(r).toContainEqual({ x: 15, y: 2 });
    expect(r).toContainEqual({ x: 16, y: 1 });
    expect(r).not.toContainEqual({ x: 15, y: 3 });
    expect(r).not.toContainEqual({ x: 15, y: 0 });
  });
  it('enters a room through a door, costing one step', () => {
    const s = game(); // diwan door at (16,3): 4 steps from (15,0) to the door, 5 to enter
    expect(reachable(s, 'qurmuz', 4)).not.toContainEqual({ room: 'diwan' });
    expect(reachable(s, 'qurmuz', 5)).toContainEqual({ room: 'diwan' });
  });
  it('is blocked by other tokens', () => {
    const s = game();
    s.tokens.lulu = { x: 15, y: 1 };
    s.tokens.kahraman = { x: 16, y: 0 };
    expect(reachable(s, 'qurmuz', 6)).toEqual([]);
  });
  it('leaves a room through any door', () => {
    const s = game();
    s.tokens.qurmuz = { room: 'sahn' };
    const r = reachable(s, 'qurmuz', 1);
    expect(r).toEqual(expect.arrayContaining([{ x: 11, y: 8 }, { x: 8, y: 11 }, { x: 15, y: 12 }, { x: 12, y: 15 }]));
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
    expect(() => apply(r, 0, { t: 'move', to: { x: 15, y: 5 } })).toThrow('unreachable');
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
    s = apply(apply(s, 1, { t: 'roll', value: 1 }), 1, { t: 'move', to: { x: 1, y: 15 } });
    s = apply(s, 1, { t: 'end' }); // banafsaj, summoned into diwan
    s = apply(s, 2, { t: 'suggest', suspect: 'qurmuz', weapon: 'sayf' });
    expect(s.suggestion!.room).toBe('diwan');
  });

  it('secret passage moves to the opposite corner room', () => {
    let s = toDiwan();
    s = apply(s, 0, { t: 'end' });
    s = apply(apply(s, 1, { t: 'roll', value: 1 }), 1, { t: 'move', to: { x: 1, y: 15 } });
    s = apply(apply(s, 1, { t: 'end' }), 2, { t: 'roll', value: 1 });
    s = apply(apply(s, 2, { t: 'move', to: { x: 1, y: 7 } }), 2, { t: 'end' });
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
    s = apply(apply(s, 1, { t: 'roll', value: 1 }), 1, { t: 'move', to: { x: 1, y: 15 } });
    s = apply(apply(s, 1, { t: 'end' }), 2, { t: 'roll', value: 1 });
    s = apply(apply(s, 2, { t: 'move', to: { x: 1, y: 7 } }), 2, { t: 'end' });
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
