import { expect, it, vi } from 'vitest';
import { SUSPECTS } from './game/data';
import { LocalSession } from './local';

it('bots play a whole game to a correct accusation', () => {
  vi.useFakeTimers();
  for (let g = 0; g < 5; g++) {
    const s = new LocalSession([...SUSPECTS].slice(0, 3 + (g % 4)));
    s.bots = new Set(s.state.players.map((p) => p.suspect));
    s.runBots();
    for (let i = 0; i < 4000 && s.state.phase !== 'over'; i++) vi.advanceTimersByTime(4000);
    expect(s.state.phase).toBe('over');
    expect(s.state.winner).toBeDefined();
    expect(s.state.log.filter((e) => e.t === 'accuse').every((e) => e.t === 'accuse' && e.correct)).toBe(true);
  }
  vi.useRealTimers();
});
