import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ROOMS, type Card } from '../game/data';
import { matching } from '../game/engine';
import { auditRoom } from './audit';
import { keypair, pointCard } from './crypto';
import { Hub, MemNet } from './memnet';
import { Room, type RoomState } from './room';

beforeEach(() => (vi.useFakeTimers(), (Room.seatRand = undefined)));
afterEach(() => vi.useRealTimers());
const drain = () => vi.runAllTimersAsync();

function mkStore() {
  const m = new Map<string, string>();
  return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v) };
}

const made = new Map<string, { keys: ReturnType<typeof keypair>; store: ReturnType<typeof mkStore> }>();
function node(hub: Hub, id: string, opts: { create?: string; join?: string }, role: 'player' | 'display' = 'player') {
  const net = new MemNet(id, hub);
  const dev = { keys: keypair(), store: mkStore() };
  made.set(id, dev);
  return new Room(net, { id, name: id.toUpperCase(), role }, dev.keys, dev.store, opts, Date.now);
}
/** The same device (keys and saved state) opening the room again. */
function reopen(hub: Hub, id: string, code: string) {
  const dev = made.get(id)!;
  return new Room(new MemNet(id, hub), { id, name: id.toUpperCase(), role: 'player' }, dev.keys, dev.store, { join: code }, Date.now);
}

/** Three players a (host), b, c; c reaches the host only through b at first. */
async function setup() {
  const hub = new Hub();
  const a = node(hub, 'a', { create: 'ROOM1' });
  const b = node(hub, 'b', { join: 'ROOM1' });
  const c = node(hub, 'c', { join: 'ROOM1' });
  hub.link('b', 'a');
  await drain();
  hub.link('c', 'b');
  await drain();
  expect(a.rs!.members.map((m) => m.id)).toEqual(['a', 'b', 'c']);
  expect(hub.linked('a', 'c')).toBe(true); // mesh completed
  b.intent({ t: 'pick', suspect: 'qurmuz' });
  c.intent({ t: 'pick', suspect: 'fayruz' });
  a.intent({ t: 'pick', suspect: 'banafsaj' });
  await drain();
  a.intent({ t: 'start' });
  await drain();
  return { hub, a, b, c, rooms: { a, b, c } };
}

/** Test-only: the host rewrites shared state (e.g. to place tokens). */
function hostEdit(host: Room, f: (rs: RoomState) => void) {
  const next = structuredClone(host.rs!);
  f(next);
  (host as any).commitRs(next);
}

/** Everyone continues after an answered suggestion. */
const ackAll = async (rooms: Record<string, Room>) => (Object.values(rooms).forEach((r) => r.intent({ t: 'ack' })), await drain());

const bySeat = (rooms: Record<string, Room>, r: Room, seat: number) => rooms[r.rs!.seats[seat]];

it('deals privately: each hand is 6 cards, all distinct, none in the envelope', async () => {
  const { a, b, c } = await setup();
  for (const r of [a, b, c]) expect(r.rs!.phase).toBe('play');
  const hands = [a, b, c].map((r) => r.priv.hand);
  hands.forEach((h) => expect(h).toHaveLength(6));
  expect(new Set(hands.flat()).size).toBe(18);
  // The shared state holds no dealt card or envelope card in the clear.
  const d = a.rs!.deck!;
  for (const h of [...d.u[3], ...d.envelope!]) expect(pointCard(h)).toBeUndefined();
});

it('plays dice, private refute, accusation and a clean audit', async () => {
  const { a, rooms } = await setup();
  const seat0 = bySeat(rooms, a, 0);
  seat0.intent({ t: 'roll' });
  await drain();
  const g = a.rs!.game!;
  expect(g.phase === 'move' || g.phase === 'act').toBe(true);
  const roll = g.log.findLast((e) => e.t === 'roll') as { value: number; dice: [number, number] };
  expect(roll.dice.every((d) => d >= 1 && d <= 6)).toBe(true);
  expect(g.roll).toBe(roll.dice[0] + roll.dice[1]);

  hostEdit(a, (rs) => {
    rs.game!.tokens.qurmuz = { room: 'diwan' };
    rs.game!.phase = 'act';
    rs.game!.canSuggest = true;
  });
  await drain();
  // Suggest the cards seat 1 or seat 2 hold so someone must show.
  const target = bySeat(rooms, a, 1).priv.hand;
  const s = (target.find((c) => ['lulu', 'kahraman', 'zumurrud', 'banafsaj', 'fayruz', 'qurmuz'].includes(c)) ?? 'lulu') as any;
  const w = (target.find((c) => ['khanjar', 'dallah', 'shamadan', 'habl', 'sayf', 'samm'].includes(c)) ?? 'sayf') as any;
  seat0.intent({ t: 'suggest', suspect: s, weapon: w });
  await drain();
  while (a.rs!.game!.phase === 'refute') {
    const r = bySeat(rooms, a, a.rs!.game!.suggestion!.refuter);
    const can = matching(r.priv.hand, a.rs!.game!.suggestion!);
    r.refute(can[0] ?? null);
    await drain();
  }
  expect(seat0.priv.seen).toHaveLength(1);
  // The table gets time to note the answer: nothing moves until the two others have continued.
  expect(a.rs!.acks!.seats).toEqual([]);
  seat0.intent({ t: 'end' });
  await drain();
  expect(a.rs!.game!.turn).toBe(0);
  await ackAll(rooms);
  expect(a.rs!.acks).toBeUndefined();
  expect([s, w, 'diwan']).toContain(seat0.priv.seen[0].card);

  // Seat 0 accuses with the true answer (worked out here from everyone's hands).
  const held = new Set([...Object.values(rooms).flatMap((r) => r.priv.hand)]);
  const missing = (list: readonly string[]) => list.find((c) => !held.has(c as Card)) as any;
  seat0.intent({
    t: 'accuse',
    suspect: missing(['qurmuz', 'kahraman', 'lulu', 'zumurrud', 'fayruz', 'banafsaj']),
    weapon: missing(['khanjar', 'dallah', 'shamadan', 'habl', 'sayf', 'samm']),
    room: missing(ROOMS),
  });
  await drain();
  expect(a.rs!.game!.winner).toBe(0);
  expect(a.rs!.phase).toBe('done');
  const res = auditRoom(a.rs!);
  expect(res.issues).toEqual([]);
  expect(res.hands.map((h) => h.sort())).toEqual([0, 1, 2].map((i) => bySeat(rooms, a, i).priv.hand.sort()));
});

it('flags a player who passes while holding a match', async () => {
  const { a, rooms } = await setup();
  hostEdit(a, (rs) => {
    rs.game!.tokens.qurmuz = { room: 'diwan' };
    rs.game!.phase = 'act';
    rs.game!.canSuggest = true;
  });
  await drain();
  const liar = bySeat(rooms, a, 1);
  const s = liar.priv.hand.find((c) => ['lulu', 'kahraman', 'zumurrud', 'banafsaj', 'fayruz', 'qurmuz'].includes(c));
  const w = liar.priv.hand.find((c) => ['khanjar', 'dallah', 'shamadan', 'habl', 'sayf', 'samm'].includes(c));
  bySeat(rooms, a, 0).intent({ t: 'suggest', suspect: (s ?? 'lulu') as any, weapon: (w ?? 'sayf') as any });
  await drain();
  if (!s && !w) return; // liar holds neither (rare): nothing to lie about
  (liar as any).toHost({ t: 'intent', i: { t: 'refute', shown: false } });
  await drain();
  await ackAll(rooms);
  bySeat(rooms, a, 0).intent({ t: 'accuse', suspect: 'lulu', weapon: 'sayf', room: 'sahn' });
  await drain();
  // Everyone else accuses wrong too so the game ends.
  for (let i = 0; i < 4 && a.rs!.phase === 'play'; i++) {
    const g = a.rs!.game!;
    if (g.phase === 'refute') {
      const r = bySeat(rooms, a, g.suggestion!.refuter);
      r.refute(matching(r.priv.hand, g.suggestion!)[0] ?? null);
      await ackAll(rooms);
    } else {
      hostEdit(a, (rs) => void (rs.game!.phase = 'post')); // accusing ends a turn
      await drain();
      bySeat(rooms, a, a.rs!.game!.turn).intent({ t: 'accuse', suspect: 'lulu', weapon: 'sayf', room: 'sahn' });
    }
    await drain();
  }
  expect(a.rs!.phase).toBe('done');
  expect(auditRoom(a.rs!).issues).toContainEqual({ seat: 1, what: 'pass' });
});

it('the next member takes over when the host drops, and play continues', async () => {
  const { hub, a, b, c, rooms } = await setup();
  hub.kill('a');
  await drain();
  expect(b.isHost).toBe(true);
  expect(c.rs!.host).toBe('b');
  expect(c.rs!.members.map((m) => m.id)).toEqual(['b', 'c', 'a']);
  // a dropped: the two left rebuild its keys from their shares, and a bot plays its seat.
  const seat = c.rs!.seats.indexOf('a');
  expect(c.rs!.away).toEqual(['a']);
  expect(c.rs!.revealed[seat]).toBeDefined();
  expect(b.botSeat(seat)).toBe(true);
  expect(b.held()).toEqual([]);
  expect(b.publicHand(seat).sort()).toEqual([...a.priv.hand].sort());
  void rooms;
});

it('takeover mid-deal finishes the deal', async () => {
  const hub = new Hub();
  const a = node(hub, 'a', { create: 'R2' });
  const b = node(hub, 'b', { join: 'R2' });
  const c = node(hub, 'c', { join: 'R2' });
  const d = node(hub, 'd', { join: 'R2' });
  for (const x of ['b', 'c', 'd']) hub.link(x, 'a');
  await drain();
  b.intent({ t: 'pick', suspect: 'qurmuz' });
  c.intent({ t: 'pick', suspect: 'fayruz' });
  d.intent({ t: 'pick', suspect: 'lulu' });
  await drain();
  // a is a display-only host? No: a never picks, so it is not seated.
  a.intent({ t: 'start' });
  await vi.advanceTimersByTimeAsync(0);
  hub.kill('a');
  await drain();
  expect(b.isHost).toBe(true);
  for (const r of [b, c, d]) expect(r.rs!.phase).toBe('play');
  expect(new Set([b, c, d].flatMap((r) => r.priv.hand)).size).toBe(18);
});

/** Four players, all linked to the host a, game started. */
async function setup4() {
  const hub = new Hub();
  const rooms = { a: node(hub, 'a', { create: 'R4' }), b: node(hub, 'b', { join: 'R4' }), c: node(hub, 'c', { join: 'R4' }), d: node(hub, 'd', { join: 'R4' }) };
  for (const x of ['b', 'c', 'd']) hub.link(x, 'a');
  await drain();
  (['qurmuz', 'fayruz', 'banafsaj', 'lulu'] as const).forEach((s, i) => Object.values(rooms)[i].intent({ t: 'pick', suspect: s }));
  await drain();
  rooms.a.intent({ t: 'start' });
  await drain();
  return { hub, ...rooms, rooms };
}

it('needs 3 players to start', async () => {
  const hub = new Hub();
  const a = node(hub, 'a', { create: 'R3' });
  const b = node(hub, 'b', { join: 'R3' });
  hub.link('b', 'a');
  await drain();
  a.intent({ t: 'pick', suspect: 'qurmuz' });
  b.intent({ t: 'pick', suspect: 'lulu' });
  await drain();
  a.intent({ t: 'start' });
  await drain();
  expect(a.rs!.phase).toBe('lobby');
});

it('takes at most 6 players', async () => {
  const hub = new Hub();
  const a = node(hub, 'a', { create: 'R6' });
  const ids = ['b', 'c', 'd', 'e', 'f', 'g'];
  for (const id of ids) node(hub, id, { join: 'R6' });
  for (const id of ids) {
    hub.link(id, 'a');
    await drain();
  }
  expect(a.rs!.members.map((m) => m.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
});

const rolled = (r: Room, seat: number) => r.rs!.game!.log.filter((e) => e.t === 'roll' && e.p === seat).length;

it('a bot plays for a player who drops, and the player takes the seat back on return', async () => {
  const { hub, a } = await setup4();
  const seat = a.rs!.seats.indexOf('d');
  hub.kill('d');
  await drain();
  expect(a.rs!.away).toEqual(['d']);
  expect(a.botSeat(seat)).toBe(true);
  hostEdit(a, (rs) => void (rs.game!.turn = seat));
  await drain();
  expect(rolled(a, seat)).toBe(1);
  const back = reopen(hub, 'd', 'R4');
  hub.link('d', 'a');
  await drain();
  expect(a.rs!.away).toEqual([]);
  expect(a.botSeat(seat)).toBe(false);
  expect(back.priv.hand).toHaveLength(Math.floor(18 / 4) + (seat < 18 % 4 ? 1 : 0));
  // Theirs again: the bot stays out of it, and their own roll counts.
  hostEdit(a, (rs) => void ((rs.game!.turn = seat), (rs.game!.phase = 'start'), delete rs.dice));
  await drain();
  expect(rolled(a, seat)).toBe(1);
  back.intent({ t: 'roll' });
  await drain();
  expect(rolled(a, seat)).toBe(2);
});

it('with two players, the one left rebuilds the keys of the other alone', async () => {
  const hub = new Hub();
  const a = node(hub, 'a', { create: 'R2' });
  const b = node(hub, 'b', { join: 'R2' });
  hub.link('b', 'a');
  await drain();
  a.intent({ t: 'pick', suspect: 'lulu' });
  b.intent({ t: 'pick', suspect: 'fayruz' });
  a.intent({ t: 'bot' });
  await drain();
  a.intent({ t: 'start' });
  await drain();
  hub.kill('b');
  await drain();
  expect(a.botSeat(a.rs!.seats.indexOf('b'))).toBe(true);
  expect(a.held()).toEqual([]);
});

it('a bot plays the seat of a player who leaves, until they come back', async () => {
  const { hub, a, b, d } = await setup4();
  const seat = a.rs!.seats.indexOf('d');
  d.leave();
  await drain();
  expect(b.rs!.away).toEqual(['d']);
  expect(b.botSeat(seat)).toBe(true);
  hostEdit(a, (rs) => void (rs.game!.turn = seat));
  await drain();
  expect(rolled(b, seat)).toBe(1);
  hub.kill('d');
  await drain();
  reopen(hub, 'd', 'R4');
  hub.link('d', 'a');
  await drain();
  expect(b.rs!.away).toEqual([]);
  expect(b.botSeat(seat)).toBe(false);
});

it('the host adds bots in the lobby, and they are dealt in and play', async () => {
  const hub = new Hub();
  const a = node(hub, 'a', { create: 'RB' });
  const b = node(hub, 'b', { join: 'RB' });
  hub.link('b', 'a');
  await drain();
  a.intent({ t: 'pick', suspect: 'lulu' });
  b.intent({ t: 'bot' }); // only the host adds one
  a.intent({ t: 'bot' });
  a.intent({ t: 'bot' });
  await drain();
  expect(a.rs!.members.filter((m) => m.bot).map((m) => m.suspect)).toEqual(['qurmuz', 'kahraman']);
  a.intent({ t: 'unbot', id: 'bot:1' });
  a.intent({ t: 'bot' });
  b.intent({ t: 'pick', suspect: 'fayruz' });
  await drain();
  expect(b.rs!.members.filter((m) => m.bot)).toHaveLength(2);
  a.intent({ t: 'start' });
  await drain();
  expect(a.rs!.phase).toBe('play');
  expect(a.rs!.seats).toHaveLength(4);
  const bot = a.rs!.seats.indexOf('bot:1');
  expect(a.publicHand(bot)).toHaveLength(Math.floor(18 / 4) + (bot < 18 % 4 ? 1 : 0));
  expect(new Set([...a.priv.hand, ...b.priv.hand, ...a.publicHand(bot)]).size).toBe(a.priv.hand.length + b.priv.hand.length + a.publicHand(bot).length);
  hostEdit(a, (rs) => void (rs.game!.turn = bot));
  await drain();
  expect(rolled(b, bot)).toBeGreaterThan(0);
});

it('a display can join and host without a seat', async () => {
  const hub = new Hub();
  const tv = node(hub, 'a', { create: 'TV' }, 'display');
  const b = node(hub, 'b', { join: 'TV' });
  const c = node(hub, 'c', { join: 'TV' });
  const d = node(hub, 'd', { join: 'TV' });
  hub.link('b', 'a');
  hub.link('c', 'a');
  hub.link('d', 'a');
  await drain();
  b.intent({ t: 'pick', suspect: 'qurmuz' });
  c.intent({ t: 'pick', suspect: 'lulu' });
  d.intent({ t: 'pick', suspect: 'banafsaj' });
  tv.intent({ t: 'pick', suspect: 'fayruz' }); // ignored: displays don't play
  await drain();
  tv.intent({ t: 'start' });
  await drain();
  expect(tv.rs!.seats).toEqual(['b', 'c', 'd']);
  expect(tv.rs!.phase).toBe('play');
  expect(tv.priv.hand).toEqual([]);
  expect(b.priv.hand.length + c.priv.hand.length + d.priv.hand.length).toBe(18);
});

it('a member who rejoins under a new name is renamed for everyone', async () => {
  const hub = new Hub();
  const keys = keypair();
  const a = node(hub, 'a', { create: 'ROOM1' });
  const b = new Room(new MemNet('b', hub), { id: 'b', name: 'Bee', role: 'player' }, keys, mkStore(), { join: 'ROOM1' }, Date.now);
  hub.link('b', 'a');
  await drain();
  hub.kill('b');
  await drain();
  const b2 = new Room(new MemNet('b', hub), { id: 'b', name: 'Buzz', role: 'player' }, keys, mkStore(), { join: 'ROOM1' }, Date.now);
  hub.link('b', 'a');
  await drain();
  expect(a.rs!.members.find((m) => m.id === 'b')!.name).toBe('Buzz');
  expect(b2.rs!.members.find((m) => m.id === 'b')!.name).toBe('Buzz');
  expect(b.rs).toBeDefined();
});

it('a player who drops in the lobby gives their character back', async () => {
  const hub = new Hub();
  const a = node(hub, 'a', { create: 'RL' });
  const b = node(hub, 'b', { join: 'RL' });
  hub.link('b', 'a');
  await drain();
  b.intent({ t: 'pick', suspect: 'lulu' });
  await drain();
  hub.kill('b');
  await drain();
  expect(a.rs!.members.find((m) => m.id === 'b')!.suspect).toBeUndefined();
  a.intent({ t: 'pick', suspect: 'lulu' });
  await drain();
  expect(a.rs!.members[0].suspect).toBe('lulu');
});

it('a player renames themselves in the lobby', async () => {
  const hub = new Hub();
  const a = node(hub, 'a', { create: 'RN' });
  const b = node(hub, 'b', { join: 'RN' });
  hub.link('b', 'a');
  await drain();
  b.setName('Mona');
  a.setName('Sam');
  await drain();
  expect(b.rs!.members.map((m) => m.name)).toEqual(['Sam', 'Mona']);
});

it('carries a reaction to every device once, and the host passes it on', async () => {
  const { a, b, c, hub } = await setup();
  const got: string[] = [];
  for (const [id, r] of Object.entries({ a, b, c })) r.onEmote((seat, k) => got.push(`${id}:${r.rs!.seats[seat]}:${k}`));
  hub.cut('b', 'c'); // b and c reach each other only through the host
  b.emote('gasp');
  b.emote('laugh'); // within the same second: dropped everywhere
  await drain();
  expect(got.sort()).toEqual(['a:b:gasp', 'b:b:gasp', 'c:b:gasp']);
});

it('starts with the candle clock when the host asks for it', async () => {
  const hub = new Hub();
  const a = node(hub, 'a', { create: 'ROOM2' });
  const b = node(hub, 'b', { join: 'ROOM2' });
  const c = node(hub, 'c', { join: 'ROOM2' });
  hub.link('b', 'a'), hub.link('c', 'a');
  await drain();
  a.intent({ t: 'pick', suspect: 'qurmuz' }), b.intent({ t: 'pick', suspect: 'fayruz' }), c.intent({ t: 'pick', suspect: 'lulu' });
  await drain();
  a.intent({ t: 'start', timer: true });
  await drain();
  expect(c.rs!.timer).toBe(true);
});

it('a card a bot shows counts as shown by that bot, not by a player who passed before it', async () => {
  const { a } = await setup();
  const me = a.rs!.seats.indexOf('a');
  const [passer, shower] = [1, 2].map((k) => (me + k) % 3);
  hostEdit(a, (rs) => {
    const g = rs.game!;
    g.log.push({ t: 'suggest', p: me, s: { suspect: 'lulu', weapon: 'sayf', room: 'diwan' } } as never);
    const at = g.log.length - 1;
    rs.refutes.push({ at, seat: passer }, { at, seat: shower });
    rs.autoShown.push({ at, card: 'sayf' });
  });
  await drain();
  expect(a.priv.seen).toContainEqual({ by: shower, card: 'sayf' });
});
