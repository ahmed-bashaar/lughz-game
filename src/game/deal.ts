// Plain deal for trusted local play (pass and play). Network games deal with crypto.
import { ROOMS, SUSPECTS, WEAPONS, type Card, type Room, type Suspect, type Weapon } from './data';
import { shuffle } from './engine';

export type Envelope = { suspect: Suspect; weapon: Weapon; room: Room };

export function dealLocal(players: number, rand: () => number): { envelope: Envelope; hands: Card[][] } {
  const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
  const envelope = { suspect: pick(SUSPECTS), weapon: pick(WEAPONS), room: pick(ROOMS) };
  const rest = shuffle(
    [...SUSPECTS, ...WEAPONS, ...ROOMS].filter((c) => !Object.values(envelope).includes(c)) as Card[],
    rand,
  );
  const hands: Card[][] = Array.from({ length: players }, () => []);
  rest.forEach((c, i) => hands[i % players].push(c));
  return { envelope, hands };
}
