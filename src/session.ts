// What the UI talks to. Local and network games both implement Session.
import type { Card, Room, Suspect, Weapon } from './game/data';
import type { Envelope } from './game/deal';
import type { Pos, State } from './game/engine';

export type Intent =
  | { t: 'roll' }
  | { t: 'passage' }
  | { t: 'move'; to: Pos }
  | { t: 'suggest'; suspect: Suspect; weapon: Weapon }
  | { t: 'refute'; card: Card | null }
  | { t: 'accuse'; suspect: Suspect; weapon: Weapon; room: Room }
  | { t: 'end' };

export type Mark = '' | 'x' | '?' | '!';

export interface Session {
  readonly state: State;
  /** Seat this screen acts for right now. */
  readonly me: number;
  /** Local play hands the device around: the UI curtains when `me` changes. */
  readonly shared: boolean;
  hand(): Card[];
  /** Cards shown privately to `me`, in order. */
  shown(): { by: number; card: Card }[];
  notes(): Record<string, Mark>;
  /** Manual notebook marks, keyed `card@seat` (or a bare card). */
  setNote(key: string, m: Mark): void;
  solution?: Envelope;
  send(i: Intent): Promise<void>;
  onChange(cb: () => void): void;
}
