// @vitest-environment node
import { expect, it, vi } from 'vitest';
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
import { LocalSession } from './local';
import { matching } from './game/engine';

it('local session rejects false refutes and records shown cards', async () => {
  const s = new LocalSession(['qurmuz', 'fayruz', 'banafsaj']);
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
      expect(s.notes()[can[0]]).toBe('x');
      return;
    }
    await s.send({ t: 'refute', card: null });
  }
  expect(s.state.log.at(-1)?.t).toBe('noRefute');
});
