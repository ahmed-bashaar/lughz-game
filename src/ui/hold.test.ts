import { expect, it, vi } from 'vitest';
import { holdTimer } from './hold';

it('does nothing when released before the hold is complete', () => {
  const done = vi.fn();
  const h = holdTimer(1500, done);
  h.down(0);
  expect(h.frame(1400)).toBeCloseTo(1400 / 1500);
  h.up();
  expect(h.frame(1600)).toBe(0);
  expect(done).not.toHaveBeenCalled();
});

it('fires once when held for the full time', () => {
  const done = vi.fn();
  const h = holdTimer(1500, done);
  h.down(100);
  h.frame(1599);
  expect(done).not.toHaveBeenCalled();
  expect(h.frame(1600)).toBe(1);
  h.frame(2000);
  expect(done).toHaveBeenCalledTimes(1);
});

it('starts over after a release', () => {
  const done = vi.fn();
  const h = holdTimer(1500, done);
  h.down(0);
  h.frame(1000);
  h.up();
  h.down(2000);
  h.frame(3000);
  expect(done).not.toHaveBeenCalled();
  h.frame(3500);
  expect(done).toHaveBeenCalledTimes(1);
});

it('ignores a second press while held (key repeat)', () => {
  const done = vi.fn();
  const h = holdTimer(1500, done);
  h.down(0);
  h.down(1000);
  h.frame(1500);
  expect(done).toHaveBeenCalledTimes(1);
});
