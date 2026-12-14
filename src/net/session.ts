// Session over a Room, for network games.
import type { Envelope } from '../game/deal';
import { EMOTES, type Emote, type Intent, type Session } from '../session';
import { auditRoom } from './audit';
import type { Room } from './room';

export class NetSession implements Session {
  readonly shared = false;
  constructor(readonly room: Room) {}
  get state() {
    return this.room.rs!.game!;
  }
  get me() {
    return this.room.seat;
  }
  review() {
    const acks = this.room.rs!.acks;
    return !acks || this.me < 0 ? null : acks.seats.includes(this.me) ? ('others' as const) : ('mine' as const);
  }
  ack() {
    this.room.intent({ t: 'ack' });
  }
  playerName(seat: number) {
    const rs = this.room.rs!;
    const m = rs.members.find((x) => x.id === rs.seats[seat]);
    return m && !m.bot ? m.name : '';
  }
  isBot(seat: number) {
    return this.room.botSeat(seat);
  }
  hand() {
    return this.room.priv.hand;
  }
  shown() {
    return this.room.priv.seen;
  }
  notes() {
    return this.room.priv.notes;
  }
  setNote(key: string, value: string) {
    this.room.note(key, value);
  }
  get solution(): Envelope | undefined {
    const rs = this.room.rs!;
    if (rs.phase !== 'done') return undefined;
    const [suspect, weapon, room] = auditRoom(rs).envelope as [any, any, any];
    return suspect && { suspect, weapon, room };
  }
  /** True while a multi-device step (dice, accusation, deal) is in flight. */
  get waiting() {
    const rs = this.room.rs!;
    return !!(rs.dice || rs.accuse || rs.phase === 'deal' || rs.phase === 'audit');
  }
  async send(i: Intent) {
    if (i.t === 'refute') this.room.refute(i.card);
    else this.room.intent(i);
  }
  onChange(cb: () => void) {
    this.room.onChange(cb);
  }
  emote(k: Emote) {
    this.room.emote(k);
  }
  onEmote(cb: (seat: number, k: Emote) => void) {
    this.room.onEmote((seat, k) => EMOTES.includes(k as Emote) && cb(seat, k as Emote));
  }
}
