// @vitest-environment node
import { expect, it, vi } from 'vitest';
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
import { LocalSession } from './local';
import { matching } from './game/engine';

it('local session rejects false refutes and records shown cards', async () => {
  const s = new LocalSession(['qurmuz', 'fayruz', 'banafsaj'], Math.random, null);
  s.state.tokens.qurmuz = { room: 'diwan' };
  s.state.phase = 'act';
  s.state.canSuggest = true;
  await s.send({ t: 'suggest', suspect: 'lulu', weapon: 'sayf' });
  // Walk refuters until someone can show.
  while ((s.state.phase as string) === 'refute') {
    const can = matching(s.hand(), s.state.suggestion!);
    if (can.length) {
      await expect(s.send({ t: 'refute', card: null })).rejects.toThrow('invalid refute');
      const by = s.me;
      await s.send({ t: 'refute', card: can[0] });
      expect(s.me).toBe(0);
      expect(s.shown()).toEqual([{ by, card: can[0] }]);
      return;
    }
    await s.send({ t: 'refute', card: null });
  }
  expect(s.state.log.at(-1)?.t).toBe('noRefute');
});

it('passes automatically only for a refuter with no matching card', async () => {
  const { autoRefute } = await import('./ui/steps');
  const s = new LocalSession(['qurmuz', 'fayruz', 'banafsaj'], Math.random, null);
  s.state.tokens.qurmuz = { room: 'diwan' };
  s.state.phase = 'act';
  s.state.canSuggest = true;
  await s.send({ t: 'suggest', suspect: 'lulu', weapon: 'sayf' });
  // A refuter with no matching card is passed for; any matching card is left to the player to pick.
  while ((s.state.phase as string) === 'refute') {
    const can = matching(s.hand(), s.state.suggestion!);
    const before = s.state.log.length;
    const acted = await autoRefute(s);
    if (can.length) return expect(acted).toBe(false);
    expect(acted).toBe(true);
    expect(s.state.log[before]).toMatchObject({ t: 'pass' });
  }
  expect(await autoRefute(s)).toBe(false); // not refuting any more
});

it('holds the game after a settled suggestion until every person has continued, the suggester first; bots never hold it', async () => {
  const s = new LocalSession(['qurmuz', 'fayruz', 'banafsaj'], Math.random, null);
  s.bots = new Set(['banafsaj']);
  s.state.tokens.qurmuz = { room: 'diwan' };
  s.state.phase = 'act';
  s.state.canSuggest = true;
  await s.send({ t: 'suggest', suspect: 'lulu', weapon: 'sayf' });
  while ((s.state.phase as string) === 'refute') {
    const seat = s.state.suggestion!.refuter;
    const can = matching((s as any).hands[seat], s.state.suggestion!);
    await s.send({ t: 'refute', card: can[0] ?? null });
  }
  expect(s.state.phase).toBe('post');
  expect([s.review(), s.me]).toEqual(['mine', 0]);
  s.ack();
  expect([s.review(), s.me]).toEqual(['mine', 1]);
  s.ack();
  expect(s.review()).toBeNull();
});
