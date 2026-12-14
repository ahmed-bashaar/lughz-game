// Pure public rules. Holds no hidden cards: card checks (can a player refute,
// is an accusation right) come in on the action from the local or crypto layer.
import {
  DOORS, PASSAGES, STARTS, SUSPECTS, WEAPONS, isCorridor,
  type Card, type Room, type Suspect, type Weapon, type XY,
} from './data';

export type Pos = { room: Room } | XY;
export const inRoom = (p: Pos): p is { room: Room } => 'room' in p;
const samePos = (a: Pos, b: Pos) =>
  inRoom(a) ? inRoom(b) && a.room === b.room : !inRoom(b) && a.x === b.x && a.y === b.y;

export type Player = { id: string; suspect: Suspect; out: boolean };
export type Suggestion = { suspect: Suspect; weapon: Weapon; room: Room };

export type Phase =
  | 'start' // may roll
  | 'move' // rolled: must move (a room's trapdoor tunnel is one of the moves)
  | 'act' // moved: may suggest (if entered a room), accuse, end
  | 'refute' // waiting on refuters
  | 'post' // suggestion resolved: may accuse or end
  | 'over';

export type State = {
  seq: number;
  players: Player[];
  turn: number; // index into players
  phase: Phase;
  roll: number;
  canSuggest: boolean;
  tokens: Record<Suspect, Pos>;
  summoned: Partial<Record<Suspect, boolean>>; // moved into a room by another's suggestion: after their roll, staying there counts as entering it
  entered?: Room; // the room the player on turn entered this turn
  barred?: Partial<Record<Suspect, Room>>; // the room each entered on their last turn: closed to them on the next, unless summoned there
  suggestion?: Suggestion & { by: number; refuter: number; shownBy?: number };
  winner?: number;
  log: Event[];
};

export type Event =
  | { t: 'roll'; p: number; value: number; dice?: [number, number] }
  | { t: 'move'; p: number; to: Pos }
  | { t: 'passage'; p: number; to: Room }
  | { t: 'suggest'; p: number; s: Suggestion }
  | { t: 'pass'; p: number }
  | { t: 'show'; p: number; to: number }
  | { t: 'noRefute'; p: number }
  | { t: 'accuse'; p: number; s: Suggestion; correct: boolean }
  | { t: 'end'; p: number }
  | { t: 'over'; winner?: number };

export type Action =
  | { t: 'roll'; value: number; dice?: [number, number] } // two dice: `value` is their sum
  | { t: 'move'; to: Pos }
  | { t: 'suggest'; suspect: Suspect; weapon: Weapon }
  | { t: 'refute'; shown: boolean }
  | { t: 'accuse'; suspect: Suspect; weapon: Weapon; room: Room; correct: boolean }
  | { t: 'end' };

/** With `rand`, the turn order is drawn at random; without it, seats follow the suspect order (tests). */
export function newGame(players: { id: string; suspect: Suspect }[], rand?: () => number): State {
  if (players.length < 3 || players.length > 6) throw new Error('3-6 players');
  if (new Set(players.map((p) => p.suspect)).size !== players.length) throw new Error('duplicate suspect');
  const seated = [...players].sort((a, b) => SUSPECTS.indexOf(a.suspect) - SUSPECTS.indexOf(b.suspect));
  if (rand) shuffle(seated, rand);
  return {
    seq: 0,
    players: seated.map((p) => ({ ...p, out: false })),
    turn: 0,
    phase: 'start',
    roll: 0,
    canSuggest: false,
    tokens: Object.fromEntries(SUSPECTS.map((s) => [s, { ...STARTS[s] }])) as Record<Suspect, Pos>,
    summoned: {},
    log: [],
  };
}

export function shuffle<T>(a: T[], rand: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Only pieces still in play stand on the board: unplayed and eliminated ones are never drawn, so their squares are free.
const blocked = (s: State, c: XY, self: Suspect) =>
  s.players.some(({ suspect: o, out }) => !out && o !== self && samePos(s.tokens[o], c));

const neighbours = ({ x, y }: XY): XY[] => [
  { x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 },
];

/** Positions reachable in up to `steps` steps. A room is one big tile: each move to the next tile costs 1, whether that is a
 * corridor square, a room's door square from inside it, or the room from its door square.
 * Entering a room ends movement; occupied cells block. */
/** A turn ends with the choice to accuse: once the move is made and any suggestion it called for is done. */
export const canAccuse = (s: State) => (s.phase === 'act' && !s.canSuggest) || s.phase === 'post';

/** The room a trapdoor tunnel leads to from where `who` stands, if they may take it (not the room they entered last turn). */
export function tunnel(s: State, who: Suspect): Room | undefined {
  const from = s.tokens[who];
  const to = inRoom(from) ? PASSAGES[from.room] : undefined;
  return to && to !== s.barred?.[who] ? to : undefined;
}

/** Where a roll of `steps` can take `who`: on foot, and through the room's tunnel (any roll). */
export function reachable(s: State, who: Suspect, steps: number, withTunnel = true): Pos[] {
  const out = walk(s, who, steps);
  const to = withTunnel && tunnel(s, who);
  if (to && !out.some((p) => inRoom(p) && p.room === to)) out.push({ room: to });
  const here = s.tokens[who];
  if (s.summoned[who] && inRoom(here)) out.push(here); // summoned there: they may enter it again where they stand
  return out;
}

function walk(s: State, who: Suspect, steps: number): Pos[] {
  const from = s.tokens[who];
  const out: Pos[] = [];
  const seen = new Set<string>();
  const key = (c: XY) => `${c.x},${c.y}`;
  let frontier: XY[] = [];
  const rooms = new Set<Room>();
  const enter = (c: XY, left: number) => {
    for (const d of DOORS) {
      if (left > 0 && d.cell.x === c.x && d.cell.y === c.y && !(inRoom(from) && from.room === d.room)) rooms.add(d.room);
    }
  };
  if (inRoom(from)) {
    for (const d of DOORS) {
      if (d.room === from.room && !seen.has(key(d.cell))) {
        seen.add(key(d.cell));
        frontier.push(d.cell);
      }
    }
    steps -= 1; // the door square is the first tile out
    if (steps < 0) return [];
  } else {
    seen.add(key(from));
    frontier.push(from);
  }
  // `frontier` cells have been reached with `steps` left.
  // Pieces never block: a walk passes through them, it just cannot end on one. Rooms hold any number.
  for (const c of frontier) if (!samePos(c, from) && !blocked(s, c, who)) out.push(c);
  for (const c of frontier) enter(c, steps);
  while (steps > 0 && frontier.length) {
    steps -= 1;
    const next: XY[] = [];
    for (const c of frontier) {
      for (const n of neighbours(c)) {
        if (!isCorridor(n) || seen.has(key(n))) continue;
        seen.add(key(n));
        next.push(n);
        if (!blocked(s, n, who)) out.push(n);
      }
    }
    for (const c of next) enter(c, steps);
    frontier = next;
  }
  for (const r of rooms) if (r !== s.barred?.[who]) out.push({ room: r });
  return out;
}

const fail = (m: string): never => {
  throw new Error(m);
};

export function nextSeat(s: State, from: number): number {
  for (let i = 1; i <= s.players.length; i++) {
    const n = (from + i) % s.players.length;
    if (!s.players[n].out) return n;
  }
  return from;
}

/** Apply an action by seat `p`. Returns a new state; throws on an illegal action. */
export function apply(prev: State, p: number, a: Action): State {
  const s: State = structuredClone(prev);
  s.seq += 1;
  if (s.phase === 'over') fail('game over');
  const me = s.players[p] ?? fail('no such player');
  const log = (e: Event) => s.log.push(e);

  if (s.phase === 'refute') {
    const sg = s.suggestion!;
    if (a.t !== 'refute' || p !== sg.refuter) fail('waiting for refute');
    if (a.t !== 'refute') return s;
    if (a.shown) {
      sg.shownBy = p;
      log({ t: 'show', p, to: sg.by });
      s.phase = 'post';
      return s;
    }
    log({ t: 'pass', p });
    const n = (p + 1) % s.players.length;
    if (n === sg.by) {
      log({ t: 'noRefute', p: sg.by });
      s.phase = 'post';
    } else sg.refuter = n;
    return s;
  }

  if (p !== s.turn) fail('not your turn');
  const pos = s.tokens[me.suspect];

  switch (a.t) {
    case 'roll': {
      if (s.phase !== 'start') fail('cannot roll now');
      if (!Number.isInteger(a.value) || a.value < 2 || a.value > 12) fail('bad roll');
      if (a.dice && (a.dice.some((d) => !Number.isInteger(d) || d < 1 || d > 6) || a.dice[0] + a.dice[1] !== a.value)) fail('bad roll');
      s.roll = a.value;
      s.phase = 'move';
      log({ t: 'roll', p, value: a.value, ...(a.dice && { dice: a.dice }) });
      if (reachable(s, me.suspect, a.value).length === 0) s.phase = 'act';
      return s;
    }
    case 'move': {
      if (s.phase !== 'move') fail('cannot move now');
      if (!reachable(s, me.suspect, s.roll).some((r) => samePos(r, a.to))) fail('unreachable');
      // Not reachable on foot: it went through the tunnel.
      const tunnelled = !samePos(a.to, pos) && !walk(s, me.suspect, s.roll).some((r) => samePos(r, a.to));
      delete s.summoned[me.suspect];
      s.tokens[me.suspect] = a.to;
      s.phase = 'act';
      s.canSuggest = inRoom(a.to);
      if (inRoom(a.to)) s.entered = a.to.room;
      log(tunnelled && inRoom(a.to) ? { t: 'passage', p, to: a.to.room } : { t: 'move', p, to: a.to });
      return s;
    }
    case 'suggest': {
      const ok =
        inRoom(pos) && s.phase === 'act' && s.canSuggest;
      if (!ok) fail('cannot suggest now');
      if (!SUSPECTS.includes(a.suspect) || !WEAPONS.includes(a.weapon)) fail('bad suggestion');
      const room = (pos as { room: Room }).room;
      delete s.summoned[me.suspect];
      if (a.suspect !== me.suspect && !samePos(s.tokens[a.suspect], pos)) {
        s.tokens[a.suspect] = { room };
        s.summoned[a.suspect] = true;
        if (s.barred?.[a.suspect] === room) delete s.barred[a.suspect]; // summoned there: it is theirs to visit
      }
      s.canSuggest = false;
      const sg = { suspect: a.suspect, weapon: a.weapon, room };
      log({ t: 'suggest', p, s: sg });
      s.suggestion = { ...sg, by: p, refuter: (p + 1) % s.players.length };
      s.phase = 'refute';
      return s;
    }
    case 'accuse': {
      if (!canAccuse(s)) fail('cannot accuse now');
      const sg = { suspect: a.suspect, weapon: a.weapon, room: a.room };
      log({ t: 'accuse', p, s: sg, correct: a.correct });
      if (a.correct) {
        s.winner = p;
        s.phase = 'over';
        log({ t: 'over', winner: p });
        return s;
      }
      me.out = true;
      if (s.players.every((x) => x.out)) {
        s.phase = 'over';
        log({ t: 'over' });
        return s;
      }
      return endTurn(s, p);
    }
    case 'end': {
      if (s.phase === 'start' || (s.phase === 'move' && reachable(s, me.suspect, s.roll).length)) fail('must move first');
      if (s.phase === 'act' && s.canSuggest) fail('must suggest'); // entering a room means suggesting
      return endTurn(s, p);
    }
  }
  return fail('unknown action');
}

/** A seat leaves the game (left on purpose or removed): out, and skipped. */
export function forfeit(prev: State, p: number): State {
  const s: State = structuredClone(prev);
  s.seq += 1;
  if (s.phase === 'over' || s.players[p].out) return s;
  s.players[p].out = true;
  if (s.players.every((x) => x.out)) {
    s.phase = 'over';
    s.log.push({ t: 'over' });
    return s;
  }
  return s.turn === p && s.phase !== 'refute' ? endTurn(s, p) : s;
}

/** The game stops early, with no winner. */
export function terminate(prev: State): State {
  const s: State = structuredClone(prev);
  if (s.phase === 'over') return s;
  s.seq += 1;
  s.phase = 'over';
  delete s.suggestion;
  s.log.push({ t: 'over' });
  return s;
}

function endTurn(s: State, p: number): State {
  s.log.push({ t: 'end', p });
  const barred = (s.barred ??= {});
  if (s.entered) barred[s.players[p].suspect] = s.entered;
  else delete barred[s.players[p].suspect];
  delete s.entered;
  s.turn = nextSeat(s, p);
  s.phase = 'start';
  s.roll = 0;
  s.canSuggest = false;
  delete s.suggestion;
  return s;
}

/** Cards in `hand` that match a suggestion. */
export const matching = (hand: readonly Card[], sg: Suggestion): Card[] =>
  hand.filter((c) => c === sg.suspect || c === sg.weapon || c === sg.room);
