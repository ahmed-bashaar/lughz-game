// Pass-and-play on one device: this module knows every hand and checks card claims.
import type { Card, Suspect } from './game/data';
import { dealLocal, type Envelope } from './game/deal';
import { apply, matching, newGame, weaponRoomsFrom, type State } from './game/engine';
import type { Intent, Mark, Session } from './session';

const die = () => 1 + Math.floor(Math.random() * 6);

export class LocalSession implements Session {
  state: State;
  readonly shared = true;
  private hands: Card[][];
  private envelope: Envelope;
  private seen: { by: number; card: Card }[][];
  private marks: Record<string, Mark>[];
  private subs: (() => void)[] = [];
  solution?: Envelope;

  constructor(suspects: Suspect[], rand: () => number = Math.random) {
    this.state = newGame(suspects.map((s, i) => ({ id: `p${i}`, suspect: s })), weaponRoomsFrom(rand));
    const d = dealLocal(suspects.length, rand);
    this.hands = d.hands;
    this.envelope = d.envelope;
    this.seen = this.hands.map(() => []);
    this.marks = this.hands.map((h) => Object.fromEntries(h.map((c) => [c, 'x' as Mark])));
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
  setNote(card: Card, m: Mark) {
    this.marks[this.me][card] = m;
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
        this.state = apply(s, me, { t: 'roll', value: die() });
        break;
      case 'refute': {
        const can = matching(this.hands[me], s.suggestion!);
        if (i.card === null ? can.length : !can.includes(i.card)) throw new Error('invalid refute');
        this.state = apply(s, me, { t: 'refute', shown: i.card !== null });
        if (i.card) {
          this.seen[s.suggestion!.by].push({ by: me, card: i.card });
          this.marks[s.suggestion!.by][i.card] = 'x';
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
