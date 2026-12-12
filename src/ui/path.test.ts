import { describe, expect, it } from 'vitest';
import { walkPath } from './path';

describe('walkPath', () => {
  it('steps cell by cell along a corridor', () => {
    expect(walkPath({ x: 7, y: 0 }, { x: 7, y: 3 })).toEqual([{ x: 7, y: 1 }, { x: 7, y: 2 }, { x: 7, y: 3 }]);
  });
  it('walks from a corridor into a room through its door', () => {
    expect(walkPath({ x: 7, y: 1 }, { room: 'maktaba' })).toEqual([{ x: 7, y: 2 }, { x: 7, y: 3 }, { room: 'maktaba' }]);
  });
  it('leaves a room by its nearest door', () => {
    expect(walkPath({ room: 'maktaba' }, { x: 7, y: 5 })).toEqual([{ room: 'maktaba' }, { x: 7, y: 3 }, { x: 7, y: 4 }, { x: 7, y: 5 }]);
  });
});
