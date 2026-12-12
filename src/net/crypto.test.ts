import { expect, it } from 'vitest';
import { cardPoint, combine, keypair, lock, pointCard, randScalar, sign, split, unlock, verify } from './crypto';

it('locks commute and unlock in any order', () => {
  const [a, b, c] = [randScalar(), randScalar(), randScalar()];
  const p = cardPoint('sayf');
  const locked = lock(lock(lock(p, a), b), c);
  expect(locked).not.toBe(p);
  expect(pointCard(unlock(unlock(unlock(locked, b), a), c))).toBe('sayf');
  expect(pointCard(unlock(locked, a))).toBeUndefined();
});

it('shamir recovers from any t shares, not t-1', () => {
  const k = randScalar();
  const sh = split(k, 5, 3);
  expect(combine([sh[0], sh[2], sh[4]])).toBe(k);
  expect(combine([sh[1], sh[3], sh[4]])).toBe(k);
  expect(combine([sh[1], sh[3]])).not.toBe(k);
});

it('signs and verifies', () => {
  const { sk, pk } = keypair();
  const s = sign('hello', sk);
  expect(verify(s, 'hello', pk)).toBe(true);
  expect(verify(s, 'hellp', pk)).toBe(false);
});
