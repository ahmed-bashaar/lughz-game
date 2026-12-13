import { describe, expect, it } from 'vitest';
import { walkPath } from './path';

describe('walkPath', () => {
  it('steps cell by cell along the hall', () => {
    expect(walkPath({ x: 8, y: 7 }, { x: 8, y: 5 })).toEqual([{ x: 8, y: 6 }, { x: 8, y: 5 }]);
  });
  it('walks from the hall into a room through its door', () => {
    expect(walkPath({ x: 7, y: 6 }, { room: 'diwan' })).toEqual([{ x: 7, y: 5 }, { x: 7, y: 4 }, { room: 'diwan' }]);
  });
  it('leaves a room by its nearest door', () => {
    expect(walkPath({ room: 'maktaba' }, { x: 5, y: 5 })).toEqual([{ room: 'maktaba' }, { x: 5, y: 4 }, { x: 5, y: 5 }]);
  });
});
