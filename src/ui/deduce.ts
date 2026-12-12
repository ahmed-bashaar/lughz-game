import { ROOMS, SUSPECTS, WEAPONS, type Card } from '../game/data';
import type { State } from '../game/engine';

export type Cell = 'has' | 'not' | '';
export const CATEGORIES = [SUSPECTS, WEAPONS, ROOMS] as const;

/** What `me` can be sure of: who holds which card, who holds none of a suggestion's cards,
 * and which cards must be in the envelope. */
export function deduce(s: State, me: number, hand: Card[], shown: { by: number; card: Card }[]) {
  const n = s.players.length;
  const grid = new Map<Card, Cell[]>();
  for (const cat of CATEGORIES) for (const c of cat) grid.set(c, Array(n).fill(''));
  const own = (c: Card, p: number) => grid.get(c)!.forEach((_, i, row) => (row[i] = i === p ? 'has' : 'not'));

  for (const c of grid.keys()) grid.get(c)![me] = 'not'; // I know my whole hand
  hand.forEach((c) => own(c, me));
  shown.forEach(({ by, card }) => own(card, by));
  let last: Card[] = [];
  for (const e of s.log) {
    if (e.t === 'suggest') last = [e.s.suspect, e.s.weapon, e.s.room];
    if (e.t === 'pass') for (const c of last) if (grid.get(c)![e.p] === '') grid.get(c)![e.p] = 'not';
  }

  // Envelope: nobody holds it, or it is the only card of its kind left unowned.
  const solved = new Set<Card>();
  for (const cat of CATEGORIES) {
    const free = cat.filter((c) => !grid.get(c)!.includes('has'));
    for (const c of free) if (free.length === 1 || grid.get(c)!.every((v) => v === 'not')) solved.add(c);
  }
  return { grid, solved };
}
