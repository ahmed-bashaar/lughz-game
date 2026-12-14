// Pass-and-play on one device: this module knows every hand and checks card claims.
import type { Card, Suspect } from './game/data';
import { dealLocal, type Envelope } from './game/deal';
import { apply, matching, newGame, type State } from './game/engine';
import type { Intent, Session } from './session';
import { botIntent, botStep } from './bot';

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
  private human = 0; // the last seat a person acted for: what the screen shows while bots play
  /** Suspects played by the computer. */
  bots = new Set<Suspect>();

  /** `order` draws the turn order; `null` keeps the suspect order (tests). */
  constructor(suspects: Suspect[], rand: () => number = Math.random, order: (() => number) | null = rand) {
    this.state = newGame(suspects.map((s, i) => ({ id: `p${i}`, suspect: s })), order ?? undefined);
    const d = dealLocal(suspects.length, rand);
    this.hands = d.hands;
    this.envelope = d.envelope;
    this.seen = this.hands.map(() => []);
    this.marks = this.hands.map(() => ({}));
  }

  /** The seat whose move it is. */
  private get actor() {
    const s = this.state;
    return s.phase === 'refute' ? s.suggestion!.refuter : s.turn;
  }
  private gate = false;
  review() {
    return this.gate ? ('mine' as const) : null;
  }
  ack() {
    this.gate = false;
    this.emit();
  }
  /** Names the players typed at the start, by suspect. */
  names: Partial<Record<Suspect, string>> = {};
  playerName(seat: number) {
    return this.names[this.state.players[seat].suspect] ?? '';
  }
  isBot(seat: number) {
    return this.bots.has(this.state.players[seat].suspect);
  }
  get me() {
    if (!this.isBot(this.actor)) this.human = this.actor;
    else if (this.isBot(this.human)) this.human = Math.max(0, this.state.players.findIndex((p) => !this.bots.has(p.suspect)));
    return this.human;
  }
  /** Start the computer players: call once the bots are set. */
  runBots() {
    const seat = this.actor;
    if (this.state.phase === 'over' || this.gate || !this.isBot(seat)) return;
    const seq = this.state.seq;
    botStep(this.state, () => this.state.seq === seq, () => {
      const i = botIntent(this.state, seat, this.hands[seat], this.seen[seat]);
      if (i) void this.send(i);
    });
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
    this.runBots();
  }

  async send(i: Intent) {
    const me = this.actor;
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
        // A bot would play straight on: it waits for the player at the device to note the answer. A player's own turn waits for them anyway.
        this.gate = this.state.phase === 'post' && this.isBot(this.state.turn) && this.bots.size < this.state.players.length;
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
