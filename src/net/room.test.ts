import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ROOMS, type Card } from '../game/data';
import { matching } from '../game/engine';
import { auditRoom } from './audit';
import { keypair, pointCard } from './crypto';
import { Hub, MemNet } from './memnet';
import { ABSENT_MS, Room, type RoomState } from './room';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const drain = () => vi.runAllTimersAsync();

function mkStore() {
  const m = new Map<string, string>();
  return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v) };
}

let clock = 0;
function node(hub: Hub, id: string, opts: { create?: string; join?: string }, role: 'player' | 'display' = 'player') {
  const net = new MemNet(id, hub);
  return new Room(net, { id, name: id.toUpperCase(), role }, keypair(), mkStore(), opts, () => clock);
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
  bySeat(rooms, a, 0).intent({ t: 'accuse', suspect: 'lulu', weapon: 'sayf', room: 'sahn' });
  await drain();
  // Everyone else accuses wrong too so the game ends.
  for (let i = 0; i < 4 && a.rs!.phase === 'play'; i++) {
    const g = a.rs!.game!;
    if (g.phase === 'refute') {
      const r = bySeat(rooms, a, g.suggestion!.refuter);
      r.refute(matching(r.priv.hand, g.suggestion!)[0] ?? null);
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
  const g = b.rs!.game!;
  const turn = bySeat(rooms, b, g.turn);
  if (turn === a) return; // host was on turn; covered by removal test
  turn.intent({ t: 'roll' });
  await drain();
  expect(b.rs!.game!.roll).toBeGreaterThan(0);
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

it('a player gone for 5 minutes can be removed: majority rebuilds the key, hand goes public', async () => {
  const { hub, a, rooms } = await setup();
  const gone = bySeat(rooms, a, 2) === a ? bySeat(rooms, a, 1) : bySeat(rooms, a, 2);
  const seat = a.rs!.seats.indexOf(gone.me.id);
  const hand = [...gone.priv.hand].sort();
  hub.kill(gone.me.id);
  await drain();
  const host = Object.values(rooms).find((r) => r !== gone && r.isHost)!;
  const other = Object.values(rooms).find((r) => r !== gone && r !== host)!;
  other.intent({ t: 'remove', seat });
  await drain();
  expect(host.rs!.removal).toBeUndefined(); // too soon
  clock += ABSENT_MS + 1;
  other.intent({ t: 'remove', seat });
  await drain();
  expect(host.rs!.revealed[seat]).toBeDefined();
  expect(host.publicHand(seat).sort()).toEqual(hand);
  expect(host.rs!.game!.players[seat].out).toBe(true);
});

it('a display can join and host without a seat', async () => {
  const hub = new Hub();
  const tv = node(hub, 'a', { create: 'TV' }, 'display');
  const b = node(hub, 'b', { join: 'TV' });
  const c = node(hub, 'c', { join: 'TV' });
  hub.link('b', 'a');
  hub.link('c', 'a');
  await drain();
  b.intent({ t: 'pick', suspect: 'qurmuz' });
  c.intent({ t: 'pick', suspect: 'lulu' });
  tv.intent({ t: 'pick', suspect: 'fayruz' }); // ignored: displays don't play
  await drain();
  tv.intent({ t: 'start' });
  await drain();
  expect(tv.rs!.seats).toEqual(['b', 'c']);
  expect(tv.rs!.phase).toBe('play');
  expect(tv.priv.hand).toEqual([]);
  expect(b.priv.hand.length + c.priv.hand.length).toBe(18);
});

it('a member who rejoins under a new name is renamed for everyone', async () => {
  const hub = new Hub();
  const keys = keypair();
  const a = node(hub, 'a', { create: 'ROOM1' });
  const b = new Room(new MemNet('b', hub), { id: 'b', name: 'Bee', role: 'player' }, keys, mkStore(), { join: 'ROOM1' }, () => clock);
  hub.link('b', 'a');
  await drain();
  hub.kill('b');
  await drain();
  const b2 = new Room(new MemNet('b', hub), { id: 'b', name: 'Buzz', role: 'player' }, keys, mkStore(), { join: 'ROOM1' }, () => clock);
  hub.link('b', 'a');
  await drain();
  expect(a.rs!.members.find((m) => m.id === 'b')!.name).toBe('Buzz');
  expect(b2.rs!.members.find((m) => m.id === 'b')!.name).toBe('Buzz');
  expect(b.rs).toBeDefined();
});
