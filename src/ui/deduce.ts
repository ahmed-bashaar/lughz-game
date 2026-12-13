import { ROOMS, SUSPECTS, WEAPONS, type Card } from '../game/data';
import type { State } from '../game/engine';

export type Cell = 'has' | 'not' | '';
export const CATEGORIES = [SUSPECTS, WEAPONS, ROOMS] as const;

/** What the game tells `me`, and nothing more: a check where a player showed me a card,
 * and crosses on a suggestion's cards for each player who had none of them. */
export function deduce(s: State, shown: { by: number; card: Card }[]) {
  const grid = new Map<Card, Cell[]>();
  for (const cat of CATEGORIES) for (const c of cat) grid.set(c, Array(s.players.length).fill(''));
  let last: Card[] = [];
  for (const e of s.log) {
    if (e.t === 'suggest') last = [e.s.suspect, e.s.weapon, e.s.room];
    if (e.t === 'pass') for (const c of last) grid.get(c)![e.p] = 'not';
  }
  for (const { by, card } of shown) grid.get(card)![by] = 'has';
  // A card someone holds is nobody else's: the game's check crosses the rest of its row.
  for (const row of grid.values()) if (row.includes('has')) row.forEach((v, j) => v || (row[j] = 'not'));
  return grid;
}

/** Cards dealt to seat `i` of `n`: all but the envelope's three go round from seat 0. */
export const handSize = (i: number, n: number) => {
  const dealt = CATEGORIES.reduce((a, c) => a + c.length, 0) - 3;
  return Math.floor(dealt / n) + (i < dealt % n ? 1 : 0);
};
/** A check on a box crosses out the rest of its row, except boxes the game already filled. */
export const crossRest = (row: Cell[], i: number) => row.flatMap((auto, j) => (j !== i && !auto ? [j] : []));
