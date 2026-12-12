import { describe, expect, it } from 'vitest';
import { apply, newGame } from '../game/engine';
import { deduce } from './deduce';

const game = () =>
  newGame([{ id: 'a', suspect: 'qurmuz' }, { id: 'b', suspect: 'fayruz' }, { id: 'c', suspect: 'banafsaj' }]);

describe('deduce', () => {
  it('marks my hand, shown cards, and passes', () => {
    let s = apply(game(), 0, { t: 'roll', value: 5 });
    s = apply(s, 0, { t: 'move', to: { room: 'diwan' } });
    s = apply(s, 0, { t: 'suggest', suspect: 'lulu', weapon: 'samm' });
    s = apply(s, 1, { t: 'refute', shown: false });
    const { grid } = deduce(s, 0, ['qurmuz', 'sayf'], [{ by: 2, card: 'habl' }]);
    expect(grid.get('qurmuz')).toEqual(['has', 'not', 'not']);
    expect(grid.get('habl')).toEqual(['not', 'not', 'has']);
    expect(grid.get('lulu')).toEqual(['not', 'not', '']);
    expect(grid.get('diwan')).toEqual(['not', 'not', '']);
  });
  it('finds the envelope card when no one can hold it', () => {
    let s = apply(game(), 0, { t: 'roll', value: 5 });
    s = apply(s, 0, { t: 'move', to: { room: 'diwan' } });
    s = apply(s, 0, { t: 'suggest', suspect: 'lulu', weapon: 'samm' });
    s = apply(s, 1, { t: 'refute', shown: false });
    s = apply(s, 2, { t: 'refute', shown: false });
    const { solved } = deduce(s, 0, ['qurmuz'], []);
    expect([...solved].sort()).toEqual(['diwan', 'lulu', 'samm']);
  });
});
