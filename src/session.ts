// What the UI talks to. Local and network games both implement Session.
import type { Card, Room, Suspect, Weapon } from './game/data';
import type { Envelope } from './game/deal';
import type { Pos, State } from './game/engine';

export type Intent =
  | { t: 'roll' }
  | { t: 'move'; to: Pos }
  | { t: 'suggest'; suspect: Suspect; weapon: Weapon }
  | { t: 'refute'; card: Card | null }
  | { t: 'accuse'; suspect: Suspect; weapon: Weapon; room: Room }
  | { t: 'end' };

/** Reactions a player can throw to the table. */
export const EMOTES = ['gasp', 'laugh', 'hmm', 'bravo'] as const;
export type Emote = (typeof EMOTES)[number];

/** Notebook marks: check (holds it), cross, maybe, and a player's own flag. */
export type Mark = '' | 'v' | 'x' | '?' | '!';

export interface Session {
  readonly state: State;
  /** Seat this screen acts for right now. */
  readonly me: number;
  /** Local play hands the device around: the UI curtains when `me` changes. */
  readonly shared: boolean;
  /** After a suggestion is answered, the table gets time to note it: 'mine' while this screen has yet to continue, 'others' while it waits for the rest. */
  review(): 'mine' | 'others' | null;
  /** Continue after the review. */
  ack(): void;
  /** The person at a seat, when they gave a name. */
  playerName(seat: number): string;
  /** The computer plays this seat right now. */
  isBot(seat: number): boolean;
  hand(): Card[];
  /** Cards shown privately to `me`, in order. */
  shown(): { by: number; card: Card }[];
  notes(): Record<string, string>;
  /** Manual notebook notes: `card@seat` holds a Mark, `card@seat#` a number 1-5 (or ''). */
  setNote(key: string, value: string): void;
  solution?: Envelope;
  send(i: Intent): Promise<void>;
  onChange(cb: () => void): void;
  /** Network games only: a shared device has nobody to react to. */
  emote?(k: Emote): void;
  onEmote?(cb: (seat: number, k: Emote) => void): void;
}
