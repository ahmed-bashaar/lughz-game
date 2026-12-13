import { describe, expect, it } from 'vitest';
import { apply, newGame } from '../game/engine';
import { crossRest, deduce, handSize } from './deduce';

const game = () =>
  newGame([{ id: 'a', suspect: 'qurmuz' }, { id: 'b', suspect: 'fayruz' }, { id: 'c', suspect: 'banafsaj' }]);

describe('deduce', () => {
  it('checks a card shown to me, crossing the rest of its row, and crosses cards for a player who passed', () => {
    let s = apply(game(), 0, { t: 'roll', value: 5 });
    s = apply(s, 0, { t: 'move', to: { room: 'diwan' } });
    s = apply(s, 0, { t: 'suggest', suspect: 'lulu', weapon: 'samm' });
    s = apply(s, 1, { t: 'refute', shown: false });
    const grid = deduce(s, [{ by: 2, card: 'habl' }]);
    expect(grid.get('habl')).toEqual(['not', 'not', 'has']);
    expect(grid.get('lulu')).toEqual(['', 'not', '']);
    expect(grid.get('diwan')).toEqual(['', 'not', '']);
    expect(grid.get('qurmuz')).toEqual(['', '', '']);
  });
  it('a check crosses out the rest of the row, sparing boxes the game filled', () => {
    expect(crossRest(['', 'not', '', ''], 0)).toEqual([2, 3]);
    expect(crossRest(['', '', ''], 2)).toEqual([0, 1]);
  });
  it('counts each seat\'s dealt cards', () => {
    expect([0, 1, 2].map((i) => handSize(i, 3))).toEqual([6, 6, 6]);
    expect([0, 1, 2, 3].map((i) => handSize(i, 4))).toEqual([5, 5, 4, 4]);
  });
});
