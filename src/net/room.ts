// The room protocol. Every device runs a Room. The host orders actions and signs
// the shared RoomState; it holds no secrets. All multi-party work (shuffle, deal,
// dice, accusations, audit) is a "job" that every device derives from RoomState
// itself, so a new host simply carries on from the last signed state.
import { ROOMS, SUSPECTS, WEAPONS, isRoom, isSuspect, isWeapon, type Card, type Room as RoomId, type Suspect, type Weapon } from '../game/data';
import { apply, canAccuse, forfeit, matching, newGame, shuffle, type State } from '../game/engine';
import { botIntent, botStep } from '../bot';
import {
  cardPoint, combine, commit, hexScalar, lock, nonce, pointCard, randInt, randScalar, scalarHex, sign, split, unlock, verify,
} from './crypto';

export type Role = 'player' | 'display';
export type Member = { id: string; name: string; pk: string; role: Role; suspect?: Suspect; bot?: true };

export interface Net {
  readonly id: string;
  /** Linked, live peers. */
  peers(): string[];
  send(to: string, msg: Msg): void;
  onMessage(cb: (from: string, msg: Msg) => void): void;
  onPeer(cb: (id: string, up: boolean) => void): void;
  /** Ask the transport to link to a peer (signals through the mesh). */
  connect(id: string): void;
}

export interface Store {
  get(k: string): string | null;
  set(k: string, v: string): void;
}

type Decks = { s: string[]; w: string[]; r: string[] };
export type Deck = {
  r1: Decks[]; // r1[0] plain points; r1[i+1] after seat i locked+shuffled
  envelope?: [string, string, string]; // top of each r1[n] deck, round-1 locks only
  r2: string[][]; // r2[0] = the other 18 merged; r2[i+1] after seat i
  u: string[][]; // u[0] = r2[n]; u[i+1] after seat i unlocked every position not theirs
};

export type Audit = { k1: string; k2: string; refutes: { at: number; card: Card; nonce: string }[] };

export type RoomState = {
  v: number;
  code: string;
  host: string;
  members: Member[]; // rank order: first live member is host
  phase: 'lobby' | 'deal' | 'play' | 'audit' | 'done';
  seats: string[]; // member id for each engine seat
  game?: State;
  deck?: Deck;
  dice?: { seat: number; partner: string; c?: string; by?: string; r2?: number }; // by: who made the commitment c
  accuse?: { seat: number; s: Suspect; w: Weapon; r: RoomId; order: number[]; step: number; vals: string[] };
  refutes: { at: number; seat: number; commit?: string }[]; // at = log index of the suggestion
  acks?: { seats: number[] }; // a suggestion was just answered: play waits until every player here has continued (seats that have)
  autoShown: { at: number; card: Card }[]; // shown on behalf of a seat whose keys are public
  revealed: Record<number, { k1: string; k2: string }>; // keys made public: a bot seat from the start, or one whose player went away (the host plays it until they are back)
  quorum?: number; // key shares needed to rebuild a removed player's keys, fixed at the start
  removal?: { seat: number; shares: Record<number, [number, string, string]> };
  audit: Record<number, Audit>;
  away?: string[]; // seated members who left or whose link dropped: a bot plays for each until they are back
  timer?: boolean; // the host's choice at the start: every step is on a candle clock
};

export type Msg =
  | { t: 'hb' }
  | { t: 'sig'; to: string; from: string; mid: string; data: unknown }
  | { t: 'hello'; m: Member; via?: string }
  | { t: 'rs'; p: string; s: string; by: string }
  | { t: 'intent'; i: RoomIntent }
  | { t: 'res'; key: string; d: any }
  | { t: 'shown'; at: number; card: Card; nonce: string }
  | { t: 'share'; owner: number; x: number; y1: string; y2: string }
  | { t: 'seen'; seen: { by: number; card: Card }[] } // host, to a player who is back: what their bot was shown
  | { t: 'emote'; k: string; by?: string }; // `by` is set only by the host, passing one on to devices the sender has no link to

export type RoomIntent =
  | { t: 'pick'; suspect: Suspect | null }
  | { t: 'start'; timer?: boolean }
  | { t: 'bot' }
  | { t: 'roll' }
  | { t: 'move'; to: any }
  | { t: 'suggest'; suspect: Suspect; weapon: Weapon }
  | { t: 'refute'; shown: boolean; commit?: string }
  | { t: 'accuse'; suspect: Suspect; weapon: Weapon; room: RoomId }
  | { t: 'end' }
  | { t: 'ack' }
  | { t: 'leave'; k1: string; k2: string }
  | { t: 'unbot'; id: string };

type Priv = {
  k1?: string;
  k2?: string;
  hand: Card[];
  seen: { by: number; card: Card }[];
  botSeen?: Record<number, { by: number; card: Card }[]>; // host: cards shown to the seats it plays
  refutes: { at: number; card: Card; nonce: string }[];
  shares: Record<number, [number, string, string]>; // others' key shares held by me
  answered: Record<string, any>; // job key -> my response (resent after a host change)
  notes: Record<string, string>;
  myShares?: { '1'?: [number, string][]; '2'?: [number, string][] };
};

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 6;
/** A bot takes a seat only if its player's link stays down this long (a device stutters while it builds its board). */
export const PAUSE_GRACE_MS = 4000;
export const HOST_GRACE_MS = 1500;
const N_CARDS = SUSPECTS.length + WEAPONS.length + ROOMS.length;

/** Shares needed to rebuild the keys of a player who went away: two of the others, so a game can lose players down to its last two.
 * With two players there is only the other one. */
export const threshold = (humans: number) => (humans > 2 ? 2 : 1);

type Job = { key: string; who: string; seat?: number; kind: string };

export class Room {
  /** Draws the turn order at the start; tests set it to undefined to keep the suspect order. */
  static seatRand: (() => number) | undefined = Math.random;
  rs?: RoomState;
  priv: Priv;
  private subs: (() => void)[] = [];
  private lastSeen = new Map<string, number>();
  private hostTimer?: ReturnType<typeof setTimeout>;
  readonly me: Member;
  private joinCode?: string;
  private guests = new Set<string>(); // linked peers not yet linked to the host
  private gone = new Set<string>(); // host: members who left on purpose, until they link again

  constructor(
    private net: Net,
    me: Omit<Member, 'pk'>,
    private keys: { sk: string; pk: string },
    private store: Store,
    opts: { create?: string; join?: string },
    public now: () => number = Date.now,
  ) {
    const create = opts.create;
    this.joinCode = opts.join;
    this.me = { ...me, pk: keys.pk };
    this.priv = { hand: [], seen: [], refutes: [], shares: {}, answered: {}, notes: {} };
    if (create) {
      this.rs = {
        v: 1, code: create, host: me.id, members: [this.me], phase: 'lobby', seats: [],
        refutes: [], autoShown: [], revealed: {}, audit: {},
      };
      this.load();
    }
    net.onMessage((from, msg) => this.onMsg(from, msg));
    net.onPeer((id, up) => this.onPeer(id, up));
    for (const p of net.peers()) this.onPeer(p, true);
  }

  // ---------- helpers ----------
  get isHost() {
    return this.rs?.host === this.me.id;
  }
  get seat() {
    return this.rs ? this.rs.seats.indexOf(this.me.id) : -1;
  }
  onChange(cb: () => void) {
    this.subs.push(cb);
  }
  private emoteSubs: ((seat: number, k: string) => void)[] = [];
  private lastEmote = new Map<string, number>();
  onEmote(cb: (seat: number, k: string) => void) {
    this.emoteSubs.push(cb);
  }
  /** A reaction for the table. It changes nothing, so it travels outside the signed state: straight to every linked device. */
  emote(k: string) {
    for (const id of this.net.peers()) this.net.send(id, { t: 'emote', k });
    this.gotEmote(this.me.id, k);
  }
  /** One a second per player at most: also drops the second copy when both the sender's and the host's arrive. */
  private gotEmote(from: string, k: string) {
    const seat = this.rs?.seats.indexOf(from) ?? -1;
    if (seat < 0 || this.now() - (this.lastEmote.get(from) ?? -Infinity) < 1000) return;
    this.lastEmote.set(from, this.now());
    this.emoteSubs.forEach((f) => f(seat, k));
  }
  /** Change my name, for everyone. */
  setName(name: string) {
    this.me.name = name;
    if (this.isHost) this.rename(this.me.id, name);
    else if (this.rs) this.net.send(this.rs.host, { t: 'hello', m: this.me });
  }
  note(card: string, mark: string) {
    this.priv.notes[card] = mark;
    this.save();
    this.emit();
  }
  /** Members as this device sees them, with link state. */
  online(id: string) {
    return this.alive(id) || !!this.memberOf(id)?.bot;
  }
  /** In the room unless its link to this device dropped more than a moment ago: a device that stutters (say, while it
   * builds its board) has not left, and one this device never linked to directly (a strict network) is still there. */
  present(id: string, graceMs = 15_000) {
    const gone = this.lastSeen.get(id);
    return this.alive(id) || gone === undefined || this.now() - gone < graceMs;
  }
  /** The host plays this seat: a bot's, or one whose player is away and whose keys are public. */
  botSeat(seat: number, rs = this.rs!) {
    const id = rs.seats[seat];
    return !!rs.revealed[seat] && (!!rs.away?.includes(id) || !!rs.members.find((m) => m.id === id)?.bot);
  }
  /** Members the game is waiting for: away, with keys the others could not rebuild. */
  held(rs = this.rs): string[] {
    return rs?.away?.filter((id) => !rs.revealed[rs.seats.indexOf(id)]) ?? [];
  }
  /** Leave on purpose: publish my keys so a bot can play my seat until I am back. */
  leave() {
    if (this.priv.k1) this.intent({ t: 'leave', k1: this.priv.k1, k2: this.priv.k2! });
  }
  private emit() {
    this.subs.forEach((f) => f());
  }
  private alive(id: string) {
    return id === this.me.id || this.net.peers().includes(id);
  }
  private memberOf(id: string) {
    return this.rs?.members.find((m) => m.id === id);
  }
  private privKey() {
    return `lughz:${this.rs!.code}:${this.me.id}`;
  }
  private save() {
    if (this.rs) this.store.set(this.privKey(), JSON.stringify(this.priv));
  }
  private load() {
    const raw = this.store.get(this.privKey());
    if (raw) this.priv = JSON.parse(raw);
  }
  private toHost(msg: Msg) {
    if (this.isHost) this.onMsg(this.me.id, msg);
    else if (this.rs) this.net.send(this.rs.host, msg);
  }
  /** Who acts for a seat: its member, or the host for a seat it plays. */
  private actor(seat: number) {
    return this.botSeat(seat) ? this.rs!.host : this.rs!.seats[seat];
  }
  private keysOf(seat: number): [bigint, bigint] {
    const r = this.rs!.revealed[seat];
    if (r) return [hexScalar(r.k1), hexScalar(r.k2)];
    return [hexScalar(this.priv.k1!), hexScalar(this.priv.k2!)];
  }
  private quorum() {
    return this.rs!.quorum ?? 2;
  }
  /** Seats whose players are here and hold a share of this seat's keys. */
  private holders(seat: number) {
    const rs = this.rs!;
    return rs.seats.map((_, s) => s).filter((s) => s !== seat && !rs.away?.includes(rs.seats[s]) && !this.memberOf(rs.seats[s])?.bot);
  }
  private owner(pos: number) {
    return pos % this.rs!.seats.length;
  }

  // ---------- networking ----------
  private onPeer(id: string, up: boolean) {
    if (up) {
      this.lastSeen.delete(id);
      this.gone.delete(id);
      this.net.send(id, { t: 'hello', m: this.me });
      if (this.isHost && this.rs) this.sendRs(id);
      this.resendShares(id);
    } else {
      this.lastSeen.set(id, this.now());
      if (id === this.rs?.host) {
        clearTimeout(this.hostTimer);
        this.hostTimer = setTimeout(() => this.elect(), HOST_GRACE_MS);
      }
      setTimeout(() => this.syncAway(), PAUSE_GRACE_MS + 50);
    }
    this.syncAway();
    this.emit();
  }

  /** Host: the seated members who left or whose link has been down past the grace, signed into the shared state. */
  private syncAway() {
    const rs = this.rs;
    if (!rs || !this.isHost) return;
    // In the lobby, a player who dropped gives their character back for the others to pick.
    const lost = (m: Member) => rs.phase === 'lobby' && !!m.suspect && !m.bot && !this.present(m.id, PAUSE_GRACE_MS);
    if (rs.members.some(lost)) return this.commitRs({ ...rs, members: rs.members.map((m) => (lost(m) ? { ...m, suspect: undefined } : m)) });
    const away = rs.phase !== 'lobby' && rs.phase !== 'done'
      ? rs.seats.filter((id) => !this.memberOf(id)?.bot && (this.gone.has(id) || !this.present(id, PAUSE_GRACE_MS)))
      : [];
    if (away.join() === (rs.away ?? []).join()) return;
    // Back: hand over what their bot was shown while it played for them.
    for (const id of rs.away ?? []) {
      const seat = rs.seats.indexOf(id);
      const seen = this.priv.botSeen?.[seat];
      if (away.includes(id) || !seen?.length) continue;
      this.net.send(id, { t: 'seen', seen });
      delete this.priv.botSeen![seat];
    }
    this.commitRs({ ...rs, away });
  }

  /** Become host if the host is gone and I am the first live member. */
  elect() {
    const rs = this.rs;
    if (!rs || this.alive(rs.host)) return;
    const next = rs.members.find((m) => this.alive(m.id));
    if (next?.id !== this.me.id) return;
    const old = rs.members.find((m) => m.id === rs.host)!;
    this.commitRs({ ...rs, host: this.me.id, members: [...rs.members.filter((m) => m !== old), old] });
  }

  private rsRaw?: { p: string; s: string };
  private commitRs(next: RoomState) {
    next.v = (this.rs?.v ?? 0) + 1;
    const p = JSON.stringify(next);
    this.rsRaw = { p, s: sign(p, this.keys.sk) };
    this.adopt(next);
    for (const id of this.net.peers()) this.sendRs(id);
  }
  /** Host: send the latest state again, so a device that missed an update (a dropped message) catches up. */
  resync() {
    if (this.isHost) for (const id of this.net.peers()) this.sendRs(id);
  }
  private sendRs(to: string) {
    if (this.rsRaw) this.net.send(to, { t: 'rs', ...this.rsRaw, by: this.me.id });
  }

  private onMsg(from: string, msg: Msg) {
    switch (msg.t) {
      case 'hello':
        return this.onHello(from, msg.m, msg.via);
      case 'rs':
        return this.onRs(msg);
      case 'intent':
        return this.isHost ? this.onIntent(from, msg.i) : undefined;
      case 'res':
        return this.isHost ? this.onRes(from, msg.key, msg.d) : undefined;
      case 'shown':
        return this.onShown(from, msg);
      case 'share':
        this.priv.shares[msg.owner] = [msg.x, msg.y1, msg.y2];
        return this.save();
      case 'seen': {
        if (from !== this.rs?.host || !Array.isArray(msg.seen)) return;
        for (const x of msg.seen) if (typeof x?.by === 'number' && typeof x.card === 'string' && !this.priv.seen.some((y) => y.by === x.by && y.card === x.card)) this.priv.seen.push({ by: x.by, card: x.card });
        this.save();
        return this.emit();
      }
      case 'emote': {
        if (msg.by && from !== this.rs?.host) return;
        if (this.isHost) for (const id of this.net.peers()) if (id !== from) this.net.send(id, { t: 'emote', k: msg.k, by: from });
        return this.gotEmote(msg.by ?? from, msg.k);
      }
    }
  }

  private onHello(from: string, m: Member, via?: string) {
    if (!this.rs) return;
    if (!this.isHost) {
      // Pass the newcomer on to the host and relay the shared state back to them.
      if (m.id !== from || via) return;
      this.guests.add(from);
      this.sendRs(from);
      return this.net.send(this.rs.host, { t: 'hello', m, via: this.me.id });
    }
    if (m.id !== from && !via) return;
    const rs = this.rs;
    const known = this.memberOf(m.id);
    if (known) {
      if (known.pk !== m.pk) return; // someone else claiming this id
      if (known.name !== m.name.slice(0, 24)) return this.rename(m.id, m.name); // rejoined under a new name
      return this.alive(m.id) ? this.sendRs(m.id) : undefined;
    }
    if (rs.phase !== 'lobby' && m.role !== 'display') return; // games are closed once started
    if (m.role === 'player' && rs.members.filter((x) => x.role === 'player').length >= MAX_PLAYERS) return; // full
    this.commitRs({ ...rs, members: [...rs.members, { id: m.id, name: m.name.slice(0, 24), pk: m.pk, role: m.role }] });
  }

  private onRs(msg: { p: string; s: string; by: string }) {
    let next: RoomState;
    try {
      next = JSON.parse(msg.p);
    } catch {
      return;
    }
    const cur = this.rs;
    const signer = next.members.find((m) => m.id === msg.by);
    if (!signer || next.host !== msg.by || !verify(msg.s, msg.p, signer.pk)) return;
    if (!cur && this.joinCode && next.code !== this.joinCode) return;
    if (cur) {
      if (next.code !== cur.code || next.v <= cur.v) return;
      const known = cur.members.find((m) => m.id === msg.by);
      if (!known || known.pk !== signer.pk) return;
      const rank = (id: string) => cur.members.findIndex((m) => m.id === id);
      // Accept a new host only if ours is gone or the sender outranks it.
      if (msg.by !== cur.host && this.alive(cur.host) && rank(msg.by) > rank(cur.host)) return;
    }
    const hostChanged = cur && cur.host !== next.host;
    this.rsRaw = { p: msg.p, s: msg.s };
    if (!cur) {
      this.rs = next;
      this.load();
    }
    this.adopt(next);
    if (hostChanged) this.resendAnswers();
  }

  // ---------- state changes ----------
  private adopt(next: RoomState) {
    const prev = this.rs;
    this.rs = next;
    // Link to every member; the lower id dials to avoid both sides dialling.
    for (const m of next.members) if (!m.bot && m.id > this.me.id && !this.alive(m.id)) this.net.connect(m.id);
    if (next.phase === 'deal' && prev?.phase !== 'deal') this.beginDeal();
    if (next.deck && this.seat >= 0 && !this.priv.hand.length) this.takeHand();
    this.trackShown(prev);
    this.settleShown();
    if (!this.isHost) for (const g of this.guests) this.sendRs(g);
    this.runJobs();
    if (this.isHost) queueMicrotask(() => (this.memberOf(this.me.id)?.name !== this.me.name ? this.rename(this.me.id, this.me.name) : (this.syncAway(), this.autopilot())));
    this.save();
    this.emit();
  }

  private rename(id: string, name: string) {
    const rs = this.rs!;
    this.commitRs({ ...rs, members: rs.members.map((m) => (m.id === id ? { ...m, name: name.slice(0, 24) } : m)) });
  }

  private beginDeal() {
    if (this.seat < 0) return;
    if (!this.priv.k1) {
      this.priv.k1 = scalarHex(randScalar());
      this.priv.k2 = scalarHex(randScalar());
    }
    for (const id of this.net.peers()) this.resendShares(id);
  }

  private resendShares(to: string) {
    const rs = this.rs;
    const n = rs?.seats.length ?? 0;
    if (!rs || rs.phase === 'lobby' || this.seat < 0 || n < 3 || !this.priv.k1) return;
    const target = rs.seats.indexOf(to);
    if (target < 0) return;
    // Deterministic shares: x is the recipient's seat (1-based), coefficients from the key.
    const s1 = this.shares('1', hexScalar(this.priv.k1), n);
    const s2 = this.shares('2', hexScalar(this.priv.k2!), n);
    this.net.send(to, { t: 'share', owner: this.seat, x: target + 1, y1: s1[target][1], y2: s2[target][1] });
  }
  // Kept with the keys: shares from a fresh polynomial would not combine with old ones.
  private shares(tag: '1' | '2', k: bigint, n: number) {
    const mine = (this.priv.myShares ??= {});
    if (!mine[tag]) {
      mine[tag] = split(k, n, this.quorum());
      this.save();
    }
    return mine[tag]!;
  }

  private takeHand() {
    const d = this.rs!.deck!;
    const n = this.rs!.seats.length;
    if (d.u.length < n + 1) return;
    const [k1, k2] = this.keysOf(this.seat);
    this.priv.hand = d.u[n]
      .map((h, pos) => (this.owner(pos) === this.seat ? pointCard(unlock(unlock(h, k2), k1)) : undefined))
      .filter((c): c is Card => !!c);
  }

  /** Hand of a seat whose keys are public. */
  publicHand(seat: number): Card[] {
    const rs = this.rs!;
    const d = rs.deck!;
    const r = rs.revealed[seat] ?? rs.audit[seat];
    if (!r || d.u.length < rs.seats.length + 1) return [];
    return d.u[rs.seats.length]
      .map((h, pos) => (this.owner(pos) === seat ? pointCard(unlock(unlock(h, hexScalar(r.k2)), hexScalar(r.k1))) : undefined))
      .filter((c): c is Card => !!c);
  }

  private trackShown(prev?: RoomState) {
    const rs = this.rs!;
    for (const a of rs.autoShown.slice(prev?.autoShown.length ?? 0)) {
      const sug = rs.game!.log[a.at];
      const to = sug?.t === 'suggest' && this.seenOf(sug.p);
      if (to) to.push({ by: rs.refutes.find((r) => r.at === a.at && r.commit === undefined)?.seat ?? -1, card: a.card });
    }
  }

  /** Where cards shown to a seat are kept on this device: mine, or (host) those of a seat I play. */
  private seenOf(seat: number) {
    if (seat === this.seat) return this.priv.seen;
    // shortcut: a new host starts without what the old one saw for its bots, hand it over if bots must stay sharp across host changes
    return this.isHost && this.botSeat(seat) ? ((this.priv.botSeen ??= {})[seat] ??= []) : undefined;
  }

  // ---------- intents (host) ----------
  /** UI entry point. */
  intent(i: RoomIntent) {
    if (i.t === 'refute' && i.shown) return; // use refute()
    this.toHost({ t: 'intent', i });
  }

  /** Refute privately: the card goes straight to the suggester, the host gets a commitment. */
  refute(card: Card | null) {
    const rs = this.rs!;
    const g = rs.game!;
    const at = g.log.findLastIndex((e) => e.t === 'suggest');
    if (card) {
      if (!matching(this.priv.hand, g.suggestion!).includes(card)) throw new Error('not in hand');
      const n = nonce();
      this.priv.refutes.push({ at, card, nonce: n });
      this.save();
      const to = this.actor(g.suggestion!.by);
      const m: Msg = { t: 'shown', at, card, nonce: n };
      if (to === this.me.id) this.onShown(to, m);
      else this.net.send(to, m);
      this.toHost({ t: 'intent', i: { t: 'refute', shown: true, commit: commit(card, n) } });
    } else {
      if (matching(this.priv.hand, g.suggestion!).length) throw new Error('must show');
      this.toHost({ t: 'intent', i: { t: 'refute', shown: false } });
    }
  }

  private pendingShown: { from: string; at: number; card: Card; nonce: string }[] = [];
  private onShown(from: string, m: { at: number; card: Card; nonce: string }) {
    this.pendingShown.push({ from, ...m });
    this.settleShown();
  }
  /** A shown card counts once the host has logged the matching commitment. */
  private settleShown() {
    const rs = this.rs;
    if (!rs?.game) return;
    this.pendingShown = this.pendingShown.filter((p) => {
      const r = rs.refutes.find((x) => x.at === p.at && rs.seats[x.seat] === p.from);
      if (!r) return true;
      const sug = rs.game!.log[p.at];
      const ok = r.commit === commit(p.card, p.nonce) && sug?.t === 'suggest' && [sug.s.suspect, sug.s.weapon, sug.s.room].includes(p.card as never);
      const to = ok && sug?.t === 'suggest' ? this.seenOf(sug.p) : undefined;
      if (to && !to.some((s) => s.card === p.card && s.by === r.seat)) {
        to.push({ by: r.seat, card: p.card });
        this.save();
        this.emit();
      }
      return false;
    });
  }

  /** `as`: the host acting for a seat it plays. */
  private onIntent(from: string, i: RoomIntent, as?: number) {
    const rs = this.rs!;
    const seat = as ?? rs.seats.indexOf(from);
    const next = structuredClone(rs);
    try {
      switch (i.t) {
        case 'pick': {
          if (rs.phase !== 'lobby') return;
          const m = next.members.find((x) => x.id === from);
          if (!m || m.role !== 'player') return;
          if (i.suspect && (!isSuspect(i.suspect) || next.members.some((x) => x.suspect === i.suspect && x.id !== from))) return;
          m.suspect = i.suspect ?? undefined;
          return this.commitRs(next);
        }
        case 'bot': {
          const free = SUSPECTS.find((s) => !rs.members.some((m) => m.suspect === s));
          if (rs.phase !== 'lobby' || from !== rs.host || !free || rs.members.filter((m) => m.role === 'player').length >= MAX_PLAYERS) return;
          let k = 1;
          while (this.memberOf(`bot:${k}`)) k++;
          next.members.push({ id: `bot:${k}`, name: 'Bot', pk: '', role: 'player', suspect: free, bot: true });
          return this.commitRs(next);
        }
        case 'start': {
          if (rs.phase !== 'lobby' || from !== rs.host) return;
          const players = next.members.filter((m) => m.role === 'player' && m.suspect && (m.bot || this.alive(m.id)));
          const humans = players.filter((m) => !m.bot).length;
          if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS || !humans) return;
          next.game = newGame(players.map((m) => ({ id: m.id, suspect: m.suspect! })), Room.seatRand);
          next.seats = next.game.players.map((p) => p.id);
          // Bot seats: the host makes their keys and publishes them, so whoever hosts can play them.
          for (const m of players) if (m.bot) next.revealed[next.seats.indexOf(m.id)] = { k1: scalarHex(randScalar()), k2: scalarHex(randScalar()) };
          next.quorum = threshold(humans);
          const pts = (cs: readonly Card[]) => cs.map(cardPoint);
          next.deck = { r1: [{ s: pts(SUSPECTS), w: pts(WEAPONS), r: pts(ROOMS) }], r2: [], u: [] };
          next.phase = 'deal';
          if (i.timer) next.timer = true;
          return this.commitRs(next);
        }
        case 'leave': {
          if (seat < 0 || rs.phase !== 'play' || rs.away?.includes(from)) return;
          if (!rs.revealed[seat]) {
            if (!this.keysMatch(seat, i.k1, i.k2)) return;
            next.revealed[seat] = { k1: i.k1, k2: i.k2 };
          }
          this.gone.add(from);
          next.away = [...(rs.away ?? []), from];
          return this.commitRs(next);
        }
        case 'ack': {
          if (!rs.acks || seat < 0 || rs.acks.seats.includes(seat)) return;
          next.acks!.seats.push(seat);
          return this.commitRs(this.review(next));
        }
        case 'unbot': {
          if (from !== rs.host || rs.phase !== 'lobby' || !this.memberOf(i.id)?.bot) return;
          next.members = rs.members.filter((m) => m.id !== i.id);
          return this.commitRs(next);
        }
      }
      if (rs.phase !== 'play' || !rs.game || seat < 0 || rs.dice || rs.accuse || rs.acks || this.held().length) return;
      if (as === undefined && this.botSeat(seat)) return; // away: the seat is the host's to play
      const g = rs.game;
      switch (i.t) {
        case 'roll': {
          if (g.turn !== seat || g.phase !== 'start') return;
          // With no other player to roll with (a host alone among bots), the host rolls alone.
          const partner = from !== rs.host ? rs.host : rs.seats.find((id, s) => s !== seat && this.alive(id) && !this.botSeat(s)) ?? rs.host;
          next.dice = { seat, partner };
          return this.commitRs(next);
        }
        case 'refute': {
          if (g.phase !== 'refute' || g.suggestion!.refuter !== seat) return;
          if (i.shown && typeof i.commit !== 'string') return;
          next.game = apply(g, seat, { t: 'refute', shown: i.shown });
          next.refutes.push({ at: g.log.findLastIndex((e) => e.t === 'suggest'), seat, commit: i.shown ? i.commit : undefined });
          return this.commitRs(this.review(next, true));
        }
        case 'accuse': {
          if (g.turn !== seat || !canAccuse(g)) return;
          if (!isSuspect(i.suspect) || !isWeapon(i.weapon) || !isRoom(i.room)) return;
          const order = rs.seats.map((_, s) => s).filter((s) => s !== seat);
          next.accuse = { seat, s: i.suspect, w: i.weapon, r: i.room, order, step: 0, vals: [...rs.deck!.envelope!] };
          return this.commitRs(next);
        }
        case 'move':
        case 'suggest':
        case 'end':
          next.game = apply(g, seat, i);
          return this.commitRs(next);
      }
    } catch (e) {
      console.warn('rejected intent', i, e);
    }
  }

  private keysMatch(seat: number, k1: string, k2: string) {
    // The keys must open this seat's dealt cards to real cards.
    const d = this.rs!.deck!;
    const n = this.rs!.seats.length;
    try {
      return d.u[n].every((h, pos) => this.owner(pos) !== seat || !!pointCard(unlock(unlock(h, hexScalar(k2)), hexScalar(k1))));
    } catch {
      return false;
    }
  }

  /** Time to note an answer: opened once a suggestion is settled, closed when every player here has continued.
   * The one whose turn it is paces themselves, so they count from the start. */
  private review(next: RoomState, open = false): RoomState {
    if (open && next.game!.phase === 'post') next.acks = { seats: [next.game!.turn] };
    if (next.acks && next.seats.every((_, s) => next.acks!.seats.includes(s) || this.botSeat(s, next))) delete next.acks;
    return next;
  }

  private checkOver(next: RoomState): RoomState {
    if (next.game?.phase === 'over' && next.phase === 'play') next.phase = 'audit';
    return next;
  }

  private botV = 0;
  /** Host plays the seats whose keys are public (bots): their turns and their refutes, paced so each step can be followed. */
  private autopilot() {
    const rs = this.rs;
    if (!this.isHost || !rs?.game || rs.phase !== 'play') return;
    const g = rs.game;
    // A player away with keys still private: the others here rebuild them from their shares, and a bot takes the seat.
    const lost = this.held().map((id) => rs.seats.indexOf(id));
    if (rs.removal ? !lost.includes(rs.removal.seat) : lost.some((t) => this.holders(t).length >= this.quorum())) {
      const next = structuredClone(rs);
      const seat = lost.find((t) => this.holders(t).length >= this.quorum());
      if (rs.removal || seat === undefined) delete next.removal;
      else next.removal = { seat, shares: {} };
      return this.commitRs(next);
    }
    // A player the review was waiting for went away.
    if (rs.acks && !this.review(structuredClone(rs)).acks) return this.commitRs(this.review(structuredClone(rs)));
    const dice = rs.dice;
    // A roll whose player or partner changed hands in the middle cannot finish: drop it, and it is rolled again.
    const ps = dice ? rs.seats.indexOf(dice.partner) : -1;
    if (dice && !lost.length && ((dice.c && dice.by !== this.actor(dice.seat)) || (dice.partner !== rs.host && (ps < 0 || this.botSeat(ps))))) {
      const next = structuredClone(rs);
      delete next.dice;
      return this.commitRs(next);
    }
    // With every player away there is nobody to play for.
    if (dice || rs.accuse || rs.acks || lost.length || g.phase === 'over' || rs.seats.every((_, s) => this.botSeat(s))) return;
    const refuting = g.phase === 'refute';
    const seat = refuting ? g.suggestion!.refuter : g.turn;
    if (g.players[g.turn].out && !refuting) {
      const next = structuredClone(rs);
      // forfeit() ends the turn of a seat it puts out; re-run it for a seat already out.
      next.game = forfeit({ ...g, players: g.players.map((p, i) => (i === g.turn ? { ...p, out: false } : p)) }, g.turn);
      return this.commitRs(next);
    }
    if (!this.botSeat(seat) || this.botV === rs.v) return;
    const v = (this.botV = rs.v);
    botStep(g, () => this.isHost && this.rs?.v === v, () => {
      if (!refuting) {
        const i = botIntent(g, seat, this.publicHand(seat), this.priv.botSeen?.[seat] ?? []);
        return i && i.t !== 'refute' && this.onIntent(this.me.id, i, seat);
      }
      const card = matching(this.publicHand(seat), g.suggestion!)[0];
      const next = structuredClone(rs);
      const at = g.log.findLastIndex((e) => e.t === 'suggest');
      next.game = apply(g, seat, { t: 'refute', shown: !!card });
      next.refutes.push({ at, seat });
      if (card) next.autoShown.push({ at, card });
      this.commitRs(this.review(next, true));
    });
  }

  // ---------- jobs ----------
  /** Work the shared state is waiting on. Pure function of RoomState. */
  jobs(): Job[] {
    const rs = this.rs;
    if (!rs) return [];
    const n = rs.seats.length;
    const out: Job[] = [];
    const d = rs.deck;
    if (rs.phase === 'deal' && d) {
      if (d.r1.length <= n) out.push({ key: `s1:${d.r1.length - 1}`, kind: 's1', seat: d.r1.length - 1, who: this.actor(d.r1.length - 1) });
      else if (d.r2.length <= n) out.push({ key: `s2:${d.r2.length - 1}`, kind: 's2', seat: d.r2.length - 1, who: this.actor(d.r2.length - 1) });
      else if (d.u.length <= n) out.push({ key: `u:${d.u.length - 1}`, kind: 'u', seat: d.u.length - 1, who: this.actor(d.u.length - 1) });
    }
    if (rs.dice) {
      const k = `d:${rs.game!.seq}`;
      if (!rs.dice.c) out.push({ key: `${k}:c`, kind: 'dc', seat: rs.dice.seat, who: this.actor(rs.dice.seat) });
      else if (rs.dice.r2 === undefined) out.push({ key: `${k}:p`, kind: 'dp', who: rs.dice.partner });
      else out.push({ key: `${k}:r`, kind: 'dr', seat: rs.dice.seat, who: this.actor(rs.dice.seat) });
    }
    if (rs.accuse) {
      const a = rs.accuse;
      const k = `a:${rs.game!.seq}`;
      if (a.step < a.order.length) out.push({ key: `${k}:${a.step}`, kind: 'au', seat: a.order[a.step], who: this.actor(a.order[a.step]) });
      else out.push({ key: `${k}:f`, kind: 'af', seat: a.seat, who: this.actor(a.seat) });
    }
    if (rs.removal) {
      for (const s of this.holders(rs.removal.seat))
        if (!rs.removal.shares[s])
          out.push({ key: `rm:${rs.removal.seat}:${s}`, kind: 'rm', seat: s, who: rs.seats[s] });
    }
    if (rs.phase === 'audit') {
      for (let s = 0; s < n; s++)
        if (!rs.audit[s] && !this.botSeat(s)) out.push({ key: `au:${s}`, kind: 'audit', seat: s, who: rs.seats[s] });
    }
    return out;
  }

  private runJobs() {
    for (const j of this.jobs()) {
      if (j.who !== this.me.id) continue;
      let d = this.priv.answered[j.key];
      if (d === undefined) {
        d = this.work(j);
        if (d === undefined) continue;
        this.priv.answered[j.key] = d;
      }
      const msg: Msg = { t: 'res', key: j.key, d };
      if (this.isHost) queueMicrotask(() => this.onRes(this.me.id, j.key, d));
      else this.net.send(this.rs!.host, msg);
    }
  }
  private resendAnswers() {
    this.runJobs();
  }

  /** My contribution to a job. */
  private work(j: Job): any {
    const rs = this.rs!;
    const d = rs.deck!;
    const lockAll = (a: string[], k: bigint) => shuffle(a.map((h) => lock(h, k)), Math.random);
    switch (j.kind) {
      case 's1': {
        const [k1] = this.keysOf(j.seat!);
        const prev = d.r1[j.seat!];
        return { s: lockAll(prev.s, k1), w: lockAll(prev.w, k1), r: lockAll(prev.r, k1) };
      }
      case 's2':
        return lockAll(d.r2[j.seat!], this.keysOf(j.seat!)[1]);
      case 'u': {
        const [k1, k2] = this.keysOf(j.seat!);
        return d.u[j.seat!].map((h, pos) => (this.owner(pos) === j.seat ? h : unlock(unlock(h, k2), k1)));
      }
      case 'dc': {
        const r1 = randInt(36); // both dice at once: 36 outcomes
        const n = nonce();
        this.priv.answered[`${j.key}:secret`] = { r1, n };
        return commit(String(r1), n);
      }
      case 'dp':
        return randInt(36);
      case 'dr':
        return this.priv.answered[j.key.replace(/:r$/, ':c:secret')];
      case 'au':
        return rs.accuse!.vals.map((h) => unlock(h, this.keysOf(j.seat!)[0]));
      case 'af': {
        const [k1] = this.keysOf(j.seat!);
        const cards = rs.accuse!.vals.map((h) => pointCard(unlock(h, k1)));
        const a = rs.accuse!;
        return cards[0] === a.s && cards[1] === a.w && cards[2] === a.r;
      }
      case 'rm': {
        const sh = this.priv.shares[rs.removal!.seat];
        return sh ?? undefined;
      }
      case 'audit':
        return { k1: this.priv.k1!, k2: this.priv.k2!, refutes: this.priv.refutes } satisfies Audit;
    }
  }

  /** Host: take a contribution if it answers the current job. */
  private onRes(from: string, key: string, data: any) {
    const rs = this.rs;
    if (!rs || !this.isHost) return;
    const j = this.jobs().find((x) => x.key === key);
    if (!j || j.who !== from) return;
    const next = structuredClone(rs);
    const n = rs.seats.length;
    const isPts = (a: unknown, len: number) => Array.isArray(a) && a.length === len && a.every((x) => typeof x === 'string');
    const d = next.deck!;
    try {
      switch (j.kind) {
        case 's1': {
          const prev = d.r1[j.seat!];
          if (!isPts(data.s, prev.s.length) || !isPts(data.w, prev.w.length) || !isPts(data.r, prev.r.length)) return;
          d.r1.push({ s: data.s, w: data.w, r: data.r });
          if (d.r1.length === n + 1) {
            const last = d.r1[n];
            d.envelope = [last.s[0], last.w[0], last.r[0]];
            d.r2.push([...last.s.slice(1), ...last.w.slice(1), ...last.r.slice(1)]);
          }
          break;
        }
        case 's2':
          if (!isPts(data, N_CARDS - 3)) return;
          d.r2.push(data);
          if (d.r2.length === n + 1) d.u.push(d.r2[n]);
          break;
        case 'u':
          if (!isPts(data, N_CARDS - 3)) return;
          d.u.push(data);
          if (d.u.length === n + 1) next.phase = 'play';
          break;
        case 'dc':
          if (typeof data !== 'string') return;
          next.dice!.c = data;
          next.dice!.by = from;
          break;
        case 'dp':
          if (!Number.isInteger(data) || data < 0 || data > 35) return;
          next.dice!.r2 = data;
          break;
        case 'dr': {
          const { r1, n: nn } = data ?? {};
          if (!Number.isInteger(r1) || r1 < 0 || r1 > 35 || commit(String(r1), nn) !== rs.dice!.c) return;
          const v = (r1 + rs.dice!.r2!) % 36;
          const dice: [number, number] = [(v % 6) + 1, Math.floor(v / 6) + 1];
          next.game = apply(rs.game!, rs.dice!.seat, { t: 'roll', value: dice[0] + dice[1], dice });
          delete next.dice;
          break;
        }
        case 'au':
          if (!isPts(data, 3)) return;
          next.accuse!.vals = data;
          next.accuse!.step += 1;
          break;
        case 'af': {
          const a = rs.accuse!;
          next.game = apply(rs.game!, a.seat, { t: 'accuse', suspect: a.s, weapon: a.w, room: a.r, correct: data === true });
          delete next.accuse;
          break;
        }
        case 'rm': {
          if (!Array.isArray(data) || data.length !== 3) return;
          const rm = next.removal!;
          rm.shares[j.seat!] = data as [number, string, string];
          const got = Object.values(rm.shares);
          if (got.length >= this.quorum()) {
            const k1 = scalarHex(combine(got.map(([x, y1]) => [x, y1])));
            const k2 = scalarHex(combine(got.map(([x, , y2]) => [x, y2])));
            if (!this.keysMatch(rm.seat, k1, k2)) return;
            next.revealed[rm.seat] = { k1, k2 };
            delete next.removal;
          }
          break;
        }
        case 'audit':
          if (typeof data?.k1 !== 'string' || typeof data?.k2 !== 'string' || !Array.isArray(data.refutes)) return;
          next.audit[j.seat!] = data;
          if (rs.seats.every((_, s) => next.audit[s] || this.botSeat(s))) next.phase = 'done';
          break;
      }
    } catch (e) {
      console.warn('bad contribution', key, e);
      return;
    }
    this.commitRs(this.checkOver(next));
  }
}
