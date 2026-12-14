// Pass-and-play on one device: this module knows every hand and checks card claims.
import type { Card, Suspect } from './game/data';
import { dealLocal, type Envelope } from './game/deal';
import { apply, matching, newGame, type State } from './game/engine';
import type { Intent, Session } from './session';

const die = () => 1 + Math.floor(Math.random() * 6);

export class LocalSession implements Session {
  state: State;
  readonly shared = true;
  private hands: Card[][];
  private envelope: Envelope;
  private seen: { by: number; card: Card }[][];
  private marks: Record<string, string>[];
  private subs: (() => void)[] = [];
  solution?: Envelope;

  /** `order` draws the turn order; `null` keeps the suspect order (tests). */
  constructor(suspects: Suspect[], rand: () => number = Math.random, order: (() => number) | null = rand) {
    this.state = newGame(suspects.map((s, i) => ({ id: `p${i}`, suspect: s })), order ?? undefined);
    const d = dealLocal(suspects.length, rand);
    this.hands = d.hands;
    this.envelope = d.envelope;
    this.seen = this.hands.map(() => []);
    this.marks = this.hands.map(() => ({}));
  }

  get me() {
    const s = this.state;
    return s.phase === 'refute' ? s.suggestion!.refuter : s.turn;
  }
  hand() {
    return this.hands[this.me];
  }
  shown() {
    return this.seen[this.me];
  }
  notes() {
    return this.marks[this.me];
  }
  setNote(key: string, value: string) {
    this.marks[this.me][key] = value;
    this.emit();
  }
  onChange(cb: () => void) {
    this.subs.push(cb);
  }
  private emit() {
    this.subs.forEach((f) => f());
  }

  async send(i: Intent) {
    const me = this.me;
    const s = this.state;
    switch (i.t) {
      case 'roll':
        const dice: [number, number] = [die(), die()];
        this.state = apply(s, me, { t: 'roll', value: dice[0] + dice[1], dice });
        break;
      case 'refute': {
        const can = matching(this.hands[me], s.suggestion!);
        if (i.card === null ? can.length : !can.includes(i.card)) throw new Error('invalid refute');
        this.state = apply(s, me, { t: 'refute', shown: i.card !== null });
        if (i.card) {
          this.seen[s.suggestion!.by].push({ by: me, card: i.card });
        }
        break;
      }
      case 'accuse': {
        const e = this.envelope;
        const correct = e.suspect === i.suspect && e.weapon === i.weapon && e.room === i.room;
        this.state = apply(s, me, { ...i, correct });
        break;
      }
      default:
        this.state = apply(s, me, i);
    }
    if (this.state.phase === 'over') this.solution = this.envelope;
    this.emit();
  }
}
