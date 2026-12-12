import { describe, expect, it } from 'vitest';
import { walkPath } from './path';

describe('walkPath', () => {
  it('steps cell by cell along a corridor', () => {
    expect(walkPath({ x: 11, y: 10 }, { x: 11, y: 8 })).toEqual([{ x: 11, y: 9 }, { x: 11, y: 8 }]);
  });
  it('walks from a corridor into a room through its door', () => {
    expect(walkPath({ x: 11, y: 8 }, { room: 'diwan' })).toEqual([{ x: 11, y: 7 }, { x: 11, y: 6 }, { room: 'diwan' }]);
  });
  it('leaves a room by its nearest door', () => {
    expect(walkPath({ room: 'maktaba' }, { x: 3, y: 6 })).toEqual([{ room: 'maktaba' }, { x: 3, y: 5 }, { x: 3, y: 6 }]);
  });
});
