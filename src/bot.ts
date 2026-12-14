// A computer player. It knows only what a person in its seat would: its hand, cards shown to it, and the public log.
import { DOORS, ROOMS, SUSPECTS, WEAPONS, type Card, type Room, type Suspect, type Weapon } from './game/data';
import { canAccuse, inRoom, matching, reachable, type Pos, type State } from './game/engine';
import type { Intent } from './session';

const CATS = [SUSPECTS, WEAPONS, ROOMS] as const;

/** The cards that can still be in the envelope, per category, from this seat's point of view. */
export function suspicions(s: State, me: number, hand: readonly Card[], shown: readonly { by: number; card: Card }[]) {
  const n = s.players.length;
  const owner = new Map<Card, number>();
  const lacks = s.players.map(() => new Set<Card>());
  for (const c of hand) owner.set(c, me);
  for (const cat of CATS) for (const c of cat) if (!hand.includes(c)) lacks[me].add(c);
  for (const { by, card } of shown) if (by >= 0) owner.set(card, by);
  // Someone showed one of these three to another player: once two are ruled out, it was the third.
  const clauses: { p: number; cards: Card[] }[] = [];
  let last: Card[] = [];
  for (const e of s.log) {
    if (e.t === 'suggest') last = [e.s.suspect, e.s.weapon, e.s.room];
    else if (e.t === 'pass') for (const c of last) lacks[e.p].add(c);
    else if (e.t === 'show' && e.to !== me) clauses.push({ p: e.p, cards: last });
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (const [c, p] of owner) for (let i = 0; i < n; i++) if (i !== p && !lacks[i].has(c)) (lacks[i].add(c), (changed = true));
    for (const cl of clauses) {
      const open = cl.cards.filter((c) => !lacks[cl.p].has(c));
      if (open.length === 1 && !owner.has(open[0])) (owner.set(open[0], cl.p), (changed = true));
    }
  }
  return CATS.map((cat) => {
    const sure = cat.filter((c) => lacks.every((l) => l.has(c))); // nobody holds it
    return (sure.length ? sure : cat.filter((c) => !owner.has(c))) as Card[];
  }) as [Suspect[], Weapon[], Room[]];
}

/** What the seat does now, or null when it is not its move. Always legal, so a bot never stalls the table. */
export function botIntent(s: State, me: number, hand: readonly Card[], shown: readonly { by: number; card: Card }[], rand: () => number = Math.random): Intent | null {
  if (s.phase === 'over') return null;
  if (s.phase === 'refute') {
    if (s.suggestion!.refuter !== me) return null;
    // The same card every time it can: a repeat tells the table nothing new.
    return { t: 'refute', card: [...matching(hand, s.suggestion!)].sort()[0] ?? null };
  }
  if (s.turn !== me) return null;
  const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
  const [sus, wea, roo] = suspicions(s, me, hand, shown);
  const solved = sus.length === 1 && wea.length === 1 && roo.length === 1;
  const who = s.players[me].suspect;
  switch (s.phase) {
    case 'start':
      return { t: 'roll' };
    case 'move': {
      const opts = reachable(s, who, s.roll);
      // A room still under suspicion is worth most; once the room is known, one of my own rooms, so answers speak of who and what.
      const worth = (r: Room) => (roo.length > 1 ? (roo.includes(r) ? 3 : 1) : hand.includes(r) ? 3 : 2);
      const rooms = opts.filter(inRoom);
      if (rooms.length) {
        const best = Math.max(...rooms.map((p) => worth(p.room)));
        return { t: 'move', to: pick(rooms.filter((p) => worth(p.room) === best)) };
      }
      const want = ROOMS.filter((r) => r !== s.barred?.[who]);
      const top = Math.max(...want.map(worth));
      const doors = DOORS.filter((d) => want.includes(d.room) && worth(d.room) === top);
      const far = (p: Pos) => (inRoom(p) ? 0 : Math.min(...doors.map((d) => Math.abs(d.cell.x - p.x) + Math.abs(d.cell.y - p.y))));
      const near = Math.min(...opts.map(far));
      return { t: 'move', to: pick(opts.filter((p) => far(p) === near)) };
    }
    case 'act':
      if (s.canSuggest) {
        // A category already solved is asked with a card of my own, so the answer must come from the others.
        const ask = <T extends Card>(open: T[], all: readonly T[]) => (open.length > 1 ? pick(open) : pick(all.filter((c) => hand.includes(c))) ?? open[0]);
        return { t: 'suggest', suspect: ask(sus, SUSPECTS), weapon: ask(wea, WEAPONS) };
      }
    // falls through
    case 'post':
      return solved && canAccuse(s) ? { t: 'accuse', suspect: sus[0], weapon: wea[0], room: roo[0] } : { t: 'end' };
  }
  return null;
}

/** Pause before a bot's step, so each one can be followed on screen: time for the dice to land and the piece to walk. */
export const botDelay = (s: State) => (['suggest', 'show', 'pass', 'noRefute', 'accuse'].includes(s.log.at(-1)?.t ?? '') ? 3600 : 2600);

/** A scene is playing or a dialog is open on this device (the menu aside): the table is still following the last step. */
const tableBusy = () => typeof document !== 'undefined' && !!document.querySelector('.scene, .curtain, .reveal, .finale, .modal-back:not(:has(.more-menu))');

/** Run a bot's step after its pause, and never over a scene or a dialog: it waits for those to clear, then a moment more. */
export function botStep(s: State, still: () => boolean, act: () => void) {
  const tick = (ms: number): unknown => setTimeout(() => still() && (tableBusy() ? tick(1500) : act()), ms);
  tick(botDelay(s));
}
