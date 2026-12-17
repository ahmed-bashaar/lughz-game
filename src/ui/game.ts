import { COLORS, ROOMS, SUSPECTS, WEAPONS, type Card, type Room, type Suspect, type Weapon } from '../game/data';
import { inRoom, matching, nextSeat, reachable, type Event, type Pos, type State, type Suggestion } from '../game/engine';
import { fmt, getLang, nameOf, t, type Key } from '../i18n';
import { warmGame } from '../preload';
import { EMOTES, type Emote, type Mark, type Session } from '../session';
import type { Images } from './board';
import { BoardView } from './boardview';
import { audioToggles, hush, narrate, say, sfx, tension } from '../audio';
import { caseFile, face, heat, type Face } from './heat';
import { crossRest, deduce, handSize } from './deduce';
import { autoAnswer, autoRefute, turnStep, type StepAction } from './steps';
import { pickAccusation, pickSuggestion } from './pickers';
import { h, modal, redraw } from './dom';
import { asset } from '../asset';


export function cardEl(c: Card, images: Images, onclick?: () => void, extra = '', f: Face = '') {
  const kind = SUSPECTS.includes(c as Suspect) ? 'suspect' : WEAPONS.includes(c as Weapon) ? 'weapon' : 'room';
  const img = images[`${kind}-${c}`];
  return h(
    onclick ? 'button' : 'div',
    { class: `card ${kind} ${extra}`, onclick, style: kind === 'suspect' ? { '--c': COLORS[c as Suspect] } : undefined },
    h('div', { class: 'art' }, h('img', { src: f ? asset(`art/face-${c}-${f}.webp`) : img?.src ?? asset(`art/${kind}-${c}.webp`), alt: '', decoding: 'async' })),
    h('span', {}, nameOf(c)),
  );
}

export function describe(e: Event, s: State): string {
  const pn = (i: number) => nameOf(s.players[i].suspect);
  const by = 'p' in e ? s.players[e.p].suspect : undefined;
  switch (e.t) {
    case 'roll':
      return fmt('ev_roll', { p: pn(e.p), n: e.value }, by);
    case 'move':
      return inRoom(e.to) ? fmt('ev_enter', { p: pn(e.p), r: nameOf(e.to.room) }, by) : fmt('ev_move', { p: pn(e.p) }, by);
    case 'passage':
      return fmt('ev_passage', { p: pn(e.p), r: nameOf(e.to) }, by);
    case 'suggest':
      return fmt('ev_suggest', { p: pn(e.p), s: nameOf(e.s.suspect), w: nameOf(e.s.weapon), r: nameOf(e.s.room) }, by);
    case 'pass':
      return fmt('ev_pass', { p: pn(e.p) }, by);
    case 'show':
      return fmt('ev_show', { p: pn(e.p), q: pn(e.to) }, by);
    case 'noRefute':
      return fmt('ev_noRefute', { p: pn(e.p) });
    case 'accuse':
      return fmt(e.correct ? 'ev_accuseRight' : 'ev_accuseWrong', {
        p: pn(e.p), s: nameOf(e.s.suspect), w: nameOf(e.s.weapon), r: nameOf(e.s.room),
      }, by);
    case 'end':
      return fmt('ev_end', { p: pn(e.p) });
    case 'over':
      return t('ev_over');
  }
}

/** The full player screen (layout A). `onExit` returns to the menu. */
export type GameOpts = {
  extras?: () => Node | null;
  /** A multi-device step is running: hold the buttons. */
  waiting?: () => boolean;
  /** A shared screen shows the board: hide it here unless picking a move. */
  controller?: () => boolean;
  /** Why the game is held or over (a player dropped, too few left), shown in the step card. */
  status?: () => string;
  /** The candle clock is on: every step has CLOCK_MS, then the game plays it. */
  timer?: () => boolean;
};

const CLOCK_MS = 45_000;
const EMOTE_SFX = { gasp: 'gasp', laugh: 'laugh', hmm: 'hmm', bravo: 'applause' } as const;
const BUBBLE = "<svg viewBox='0 0 24 24' width='1.15em' height='1.15em' fill='none' stroke='currentColor' stroke-width='2' stroke-linejoin='round' aria-hidden='true'><path d='M4 5h16v11H10l-5 4v-4H4z'/></svg>";

/** A reaction pops over its player's seat as a stamped word, with its sound. */
export function popEmote(seats: HTMLElement, seat: number, k: Emote, sound: boolean) {
  const el = seats.children[seat];
  if (!el) return;
  el.querySelector('.emote')?.remove();
  const b = h('b', { class: 'emote' }, t(`emote_${k}`));
  el.append(b);
  setTimeout(() => b.remove(), 2400);
  if (sound) sfx(EMOTE_SFX[k], 0.6);
}

const TAB_ICON = {
  turn: "<svg viewBox='0 0 24 24' width='1.2em' height='1.2em' fill='none' stroke='currentColor' stroke-width='2' stroke-linejoin='round' aria-hidden='true'><rect x='4' y='4' width='16' height='16' rx='3'/><circle cx='9' cy='9' r='1' fill='currentColor'/><circle cx='15' cy='15' r='1' fill='currentColor'/><circle cx='15' cy='9' r='1' fill='currentColor'/><circle cx='9' cy='15' r='1' fill='currentColor'/></svg>",
  cards: "<svg viewBox='0 0 24 24' width='1.2em' height='1.2em' fill='none' stroke='currentColor' stroke-width='2' stroke-linejoin='round' aria-hidden='true'><rect x='3' y='6' width='11' height='15' rx='2' transform='rotate(-8 8 13)'/><rect x='10' y='4' width='11' height='15' rx='2' transform='rotate(8 16 11)'/></svg>",
};

export function gameScreen(sess: Session, images: Images, onExit: () => void, opts: GameOpts = {}): HTMLElement {
  const board = new BoardView(() => sess.state, images, () => !!opts.controller?.());
  warmGame(sess.state.players.map((p) => p.suspect), getLang());
  const seats = h('div', { class: 'seats' });
  // The step card: whose turn, what to do next, the buttons for it, and the latest events.
  const step = h('section', { class: 'step' });
  const handPane = h('section', { class: 'hand-pane', 'aria-label': t('hand') });
  const drawer = h('aside', { class: 'drawer notes-pane' });
  // Wide screens have room beside the board: the latest events stand there.
  const chronicle = h('aside', { class: 'chronicle', 'aria-hidden': 'true' });
  // The candle clock: wax that melts over CLOCK_MS, in the colour of whoever is on it.
  const candle = h('div', { class: 'candle', hidden: true, 'aria-hidden': 'true', style: { '--t': `${CLOCK_MS}ms` } }, h('i', { class: 'flame' }), h('i', { class: 'wax' }));
  const stage = h('div', { class: 'stage' }, board.el, chronicle, candle);
  const toggles = audioToggles();
  toggles.prepend(board.toggle);
  const more = opts.extras &&
    h('button', { class: 'icon more', 'aria-label': t('more'), title: t('more'), onclick: () =>
      modal<void>((close) => h('div', { class: 'more-menu' }, opts.extras!(), h('div', { class: 'actions' }, h('button', { onclick: () => close() }, t('close'))))) }, '⋯');
  // Reactions, in network games: four stamped words anyone can throw to the table.
  const react = sess.emote && h('details', { class: 'react' }, Object.assign(h('summary', { class: 'icon', 'aria-label': t('react'), title: t('react') }), { innerHTML: BUBBLE }),
    h('div', { class: 'react-pick' }, EMOTES.map((k) => h('button', { onclick: () => (sess.emote!(k), react && (react.open = false)) }, t(`emote_${k}`)))));
  if (react) stage.append(react); // in the board's corner, over scenes too: that is when a gasp is wanted
  // Phones show one tab at a time; wider screens show both areas. The notebook is a drawer on its own handle.
  type Tab = 'turn' | 'cards';
  const TABS: [Tab, Key][] = [['turn', 'tabTurn'], ['cards', 'tabCards']];
  const tabs = h('nav', { class: 'tabbar', role: 'tablist' }, TABS.map(([k, label]) =>
    h('button', { role: 'tab', 'data-tab': k, 'aria-selected': String(k === 'turn'), onclick: () => setTab(k) }, Object.assign(h('i', {}), { innerHTML: TAB_ICON[k] }), t(label))));
  // Always in reach, over pickers too: on phones it slides the notebook in from the side; wider screens show the notebook already.
  const handle = h('button', { class: 'notes-handle', 'aria-label': t('tabNotes'), title: t('tabNotes'), 'aria-expanded': 'false', onclick: () => setNotes(!root.classList.contains('notes-open')) },
    h('img', { src: asset('art/ui-notes-tab.webp'), alt: '' }));
  const root = h('main', { class: 'game play', 'data-tab': 'turn' },
    h('header', { class: 'hud' }, seats, more, toggles), stage, h('div', { class: 'dock' }, step, handPane), drawer, tabs, handle);
  const notesWatch = new Set<() => void>(); // open pickers, redrawn when the notebook changes
  function setNotes(open: boolean) {
    root.classList.toggle('notes-open', open);
    handle.setAttribute('aria-expanded', String(open));
  }
  // A tap anywhere outside the notebook (and its tab) closes it; on phones the drawer's own empty edge counts as outside.
  document.addEventListener('pointerdown', (e) => {
    if (root.isConnected && root.classList.contains('notes-open') && (!drawer.contains(e.target as Node) || e.target === drawer) && !handle.contains(e.target as Node)) setNotes(false);
  });
  function setTab(next: Tab) {
    if (root.dataset.tab !== next) restart(root, 'tab-in');
    root.dataset.tab = next;
    for (const b of tabs.querySelectorAll<HTMLElement>('[role=tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === next));
  }
  let lastTurn = -1;
  let stepKey = '';
  let seenLog = -1;
  let dealt = false;
  let handOpen = false; // cards lie face down until their holder asks to see them
  let handFor = -1;
  let notesDrawn = ''; // the data the notebook was last drawn from
  const logList = h('ol');
  /** Replay a one-off entrance animation. */
  const restart = (el: HTMLElement, cls: string) => (el.classList.remove(cls), void el.offsetWidth, el.classList.add(cls));

  const scenes = sceneStage(stage, images, () => !opts.controller?.(), () => !board.is3D() || !!opts.controller?.());
  const stageScenes = () => scenes.push(sess.state);
  const scenesDone = scenes.done;
  let curtainFor = -1; // seat the curtain was last lifted for (shared devices)
  let seenCount = new Map<number, number>();
  let busy = false;

  const act = async (fn: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    try {
      await fn();
    } catch (e) {
      console.warn(e);
    } finally {
      busy = false;
    }
  };

  // A tap on the board only chooses the square; the step card's button makes the move.
  let chosen: Pos | undefined;
  let liveStep: (() => void) | undefined; // redraws the step card as it stands
  board.onPick = (to) => ((chosen = to), (board.selected = to), board.draw(), liveStep?.());
  // The room under the pointer lights its notebook row too.
  board.onHover = (p) => drawer.querySelectorAll('tr.reach').forEach((tr) => tr.classList.toggle('hot', !!p && inRoom(p) && tr.getAttribute('data-card') === p.room));

  /** A short note that needs no answer. */
  function toast(text: string) {
    const el = h('div', { class: 'note-toast', role: 'status' }, text);
    root.append(el);
    setTimeout(() => el.remove(), 2400);
  }

  async function render() {
    const s = sess.state;
    const me = sess.me;
    const mine = s.players[me];
    const myTurn = s.turn === me && s.phase !== 'refute';
    if (clockKeyOf(s) !== clockKey) stopClock(); // the step it timed is over
    root.dataset.heat = String(heat(s));

    // No matching card: pass, after the suggestion's scene, with no hand-off on a shared device (a pass is public).
    if (s.phase === 'refute' && s.suggestion!.refuter === me && autoAnswer(sess.hand(), s.suggestion!).kind === 'pass') {
      stageScenes();
      await scenesDone();
      if (sess.state !== s) return; // moved on while the scene played
      if (await autoRefute(sess).catch((e) => (console.warn(e), false)))
        if (!sess.shared) toast(fmt('youHaveNone', {}, mine.suspect));
      return;
    }

    // Shared device: hide everything private until the right person holds it, after public scenes have played.
    if (sess.shared && curtainFor !== me && s.phase !== 'over') {
      board.highlights = [];
      board.draw();
      setNotes(false);
      handle.hidden = true;
      redraw(step, null, () => []); // the last player's buttons go now, not after the hand-off scene
      redraw(handPane, null, () => []), redraw(drawer, null, () => []);
      handOpen = false;
      stageScenes();
      await scenesDone();
      // Why the device goes to them: to answer a suggestion in private, or to see the card just picked for them.
      const shownNow = sess.shown().slice(seenCount.get(me) ?? 0).at(-1);
      const why = s.phase === 'refute' ? fmt('toAnswer', { n: nameOf(s.players[s.suggestion!.by].suspect) }, mine.suspect)
        : sess.review() && !shownNow ? t('reviewHint') : shownNow ? fmt('hasCard', { n: nameOf(s.players[shownNow.by].suspect) }, s.players[shownNow.by].suspect) : '';
      await modal<void>(
        (close) =>
          h('div', { class: 'curtain', style: { '--c': COLORS[mine.suspect] } },
            portraitEl(images, mine.suspect, 'big'),
            h('p', {}, t('passTo')),
            h('h2', {}, sess.playerName(me) || nameOf(mine.suspect)),
            sess.playerName(me) && h('p', { class: 'muted' }, nameOf(mine.suspect)),
            why && h('p', { class: 'muted' }, why),
            h('button', { class: 'primary', onclick: () => close() }, t('ready'))),
        false,
      );
      curtainFor = me;
      handle.hidden = false;
      return render();
    }

    const waiting = opts.waiting?.() ?? false;
    board.highlights = myTurn && s.phase === 'move' && !waiting ? reachable(s, mine.suspect, s.roll) : [];
    if (!board.highlights.some((p) => JSON.stringify(p) === JSON.stringify(chosen))) chosen = undefined;
    board.selected = chosen;
    root.classList.toggle('controller', !!opts.controller?.());
    root.classList.toggle('moving', board.highlights.length > 0);
    root.style.setProperty('--me', COLORS[mine.suspect]);
    board.draw();

    const turnMoved = s.turn !== lastTurn;
    redraw(seats, [getLang(), s.turn, me, s.players.map((p, i) => [p.suspect, p.out, face(s, p.suspect), sess.isBot(i)]), s.log.length], () => s.players.map((p, i) =>
      h('div', { class: `seat ${i === s.turn ? 'on' : ''} ${i === s.turn && turnMoved ? 'fresh' : ''} ${p.out ? 'out' : ''} ${i === me ? 'me' : ''}`, style: { '--c': COLORS[p.suspect] }, title: sess.isBot(i) ? `${nameOf(p.suspect)} · ${t('bot')}` : nameOf(p.suspect), ...(sess.isBot(i) && { 'data-tag': t('bot') }) },
        portraitEl(images, p.suspect, '', face(s, p.suspect)),
        h('i', { class: 'count', title: t('hand') }, String(handSize(i, s.players.length))),
        replyEl(s, i),
        h('span', {}, nameOf(p.suspect)),
        sess.playerName(i) && h('small', { class: 'who' }, sess.playerName(i)))));

    const btn = (label: string, on: () => void, cls = '') =>
      h('button', { class: cls, onclick: () => act(async () => on()) }, label);
    if (s.turn === me && lastTurn !== s.turn) setTab('turn');
    lastTurn = s.turn;

    const review = sess.review();
    const next = waiting || review ? null : turnStep(s, me);
    const label: Record<StepAction, string> = { roll: t('roll'), end: t('end') };
    const run: Record<StepAction, () => unknown> = { roll: () => sess.send({ t: 'roll' }), end: () => sess.send({ t: 'end' }) };
    const title = s.phase === 'over'
      ? s.winner !== undefined ? `${t('winner')}: ${nameOf(s.players[s.winner].suspect)}` : t('noWinner')
      : myTurn ? t('yourTurn') : `${t('turnOf')} ${nameOf(s.players[s.turn].suspect)}`;
    const status = opts.status?.() || '';
    const hintNow = status || waiting ? status || t('waiting')
      : review ? t(review === 'mine' ? 'reviewHint' : 'reviewWait')
      : !next ? ''
      : next.pickSquare ? t('pickMove')
      : next.primary === 'roll' ? t('rollHint') : s.phase === 'act' && s.canSuggest ? t('actHint') : t('postHint');
    // The step card. While a scene plays it shows only whose turn it is; its buttons arrive once the scene is over.
    const drawStep = (live: boolean) => {
      const hint = status || waiting || !next?.pickSquare ? hintNow : chosen ? t('confirmMove') : t('pickMove');
      // Picking a square changes the card in place; only a new step slides it in again.
      const key = `${title}|${(live || status) && hintNow}|${live && review}|${live && next ? [next.primary, ...next.secondary, next.solve, next.pickSquare].join() : ''}`;
      step.style.setProperty('--c', COLORS[s.players[s.winner ?? s.turn]?.suspect ?? mine.suspect]);
      step.classList.toggle('mine', live && (!!next || review === 'mine'));
      if (!redraw(step, [key, hint, JSON.stringify(chosen), s.log.length, live && next?.pickSquare && s.roll], () => [
        h('div', { class: 'banner' }, h('strong', { 'aria-live': 'polite' }, title), (live || status) && hint && h('small', {}, hint)),
        live && next?.pickSquare && diceEl(s),
        // Always there, so choosing a square never resizes the board (a resize cuts the 3D camera).
        live && next?.pickSquare && h('div', { class: 'actions' }, Object.assign(btn(t('moveHere'), () => chosen && sess.send({ t: 'move', to: chosen }), 'primary'), { disabled: !chosen })),
        live && next && (next.primary || next.secondary.length) && h('div', { class: 'actions' },
          next.primary && btn(label[next.primary], run[next.primary], 'primary'),
          next.secondary.map((a) => btn(label[a], run[a]))),
        live && review === 'mine' && !status && !waiting && h('div', { class: 'actions' }, btn(t('continue'), () => sess.ack(), 'primary')),
        live && next?.solve && h('div', { class: 'actions solve-row' }, btn(t('solveCase'), accuse, 'quiet')),
        h('ol', { class: `feed ${s.log.length !== seenLog ? 'fresh' : ''}`, 'aria-hidden': 'true' }, s.log.slice(-2).map((e) => h('li', {}, describe(e, s)))),
      ])) return;
      if (key !== stepKey) restart(step, 'step-in');
      stepKey = key;
      seenLog = s.log.length;
    };

    const hand = sess.hand();
    if (handFor !== me) (handFor = me), (handOpen = false);
    const flipHand = () => ((handOpen = !handOpen), sfx('flip', 0.4), render());
    if (redraw(handPane, [getLang(), hand, handOpen], () => [
        h('div', { class: `hand ${handOpen ? '' : 'face-down'} ${dealt ? '' : 'deal-in'}`, style: { '--n': String(hand.length) }, onclick: flipHand, 'aria-hidden': String(!handOpen) },
          hand.map((c, i) => {
            const el = cardEl(c, images);
            el.style.setProperty('--i', String(i - (hand.length - 1) / 2));
            return el;
          })),
        hand.length > 0 && h('button', { class: 'hand-toggle', 'aria-pressed': String(handOpen), onclick: flipHand }, t(handOpen ? 'hideCards' : 'showCards'))])) dealt ||= hand.length > 0;

    const notesKey = JSON.stringify([s.log.length, s.players.map((p) => p.out), sess.notes(), sess.shown().length, hand, board.highlights]);
    if (redraw(drawer, [getLang(), me], () => [
      h('button', { class: 'notes-close', onclick: () => setNotes(false) }, t('close')),
      notesEl(),
      h('details', { class: 'log' }, h('summary', {}, t('log')), logList),
    ])) notesDrawn = notesKey;
    else if (notesKey !== notesDrawn) (notesDrawn = notesKey), notesNode?.replaceWith(notesEl()), notesWatch.forEach((fn) => fn());
    redraw(chronicle, [s.log.length, getLang()], () => [h('h4', {}, t('log')), h('ol', {}, s.log.slice(-7).map((e) => h('li', {}, describe(e, s))))]);
    redraw(logList, [s.log.length, getLang()], () => s.log.slice(-60).reverse().map((e) => h('li', {}, describe(e, s))));

    stageScenes();
    if (stage.querySelector('.scene')) {
      drawStep(false);
      await scenesDone();
      if (sess.state !== s) return; // moved on while it played: the next render picks up from here
    }
    drawStep(true);
    liveStep = () => drawStep(true);
    armClock(s);

    if (s.phase === 'over' && sess.solution && !root.querySelector('.finale')) {
      root.append(h('div', { class: 'finale', style: { '--art': `url(${asset('art/event-finale.webp')})` } },
        h('div', { class: 'finale-card' },
          h('img', { class: 'envelope', src: asset('art/ui-envelope.webp'), alt: '' }),
          h('h2', {}, t('solution')),
          h('div', { class: 'cards' }, [sess.solution.suspect, sess.solution.weapon, sess.solution.room].map((c) => cardEl(c, images, undefined, '', c === sess.solution!.suspect ? 'cornered' : ''))),
          h('p', {}, title),
          // The night again in a few painted beats, in order.
          h('ol', { class: 'casefile', 'aria-label': t('caseFile') }, caseFile(s).map((b, i) =>
            h('li', { style: { '--i': String(i), '--art': `url(${asset(`art/room-${b.s.room}.webp`)})` } },
              h('img', { src: asset(`art/pose-${b.who}-${b.pose}.webp`), alt: '' }), h('small', {}, describe(b.e, s))))),
          h('button', { class: 'primary', onclick: onExit }, t('newGame')))));
    }

    // Private reveal to me.
    const shown = sess.shown();
    const had = seenCount.get(me) ?? 0;
    if (shown.length > had) {
      seenCount.set(me, shown.length);
      const last = shown[shown.length - 1];
      await modal<void>((close) =>
        h('div', { class: 'reveal', style: { '--c': COLORS[s.players[last.by].suspect] } },
          h('p', {}, `${nameOf(s.players[last.by].suspect)} ${t('shownYou')}`),
          h('div', { class: 'cards' }, cardEl(last.card, images, undefined, 'flip')),
          h('button', { class: 'primary', onclick: () => close() }, t('ok'))));
    }

    // Entering a room means suggesting: the picker opens by itself; the step's button reopens it if it is closed.
    if (myTurn && s.phase === 'act' && s.canSuggest && autoPicked !== s.seq) {
      autoPicked = s.seq;
      stageScenes();
      await scenesDone();
      await board.idle(); // let the walk in, and the tap's flash, finish before the picker covers the board
      if (sess.state === s) await act(suggest);
      return;
    }

    if (s.phase === 'refute' && s.suggestion!.refuter === me) await refute();
  }
  let autoPicked = -1; // the state the suggestion picker last opened by itself for

  // The candle clock. Every device shows it; only the device of the player on it acts when it burns out.
  let clockKey = '';
  let clockTimers: number[] = [];
  let clockBeat: HTMLAudioElement | undefined;
  const expiry = new Set<() => void>(); // an open picker or answer dialog settles itself when the candle goes out
  const onExpire = (fn: () => void) => (expiry.add(fn), () => void expiry.delete(fn));
  const clockSeat = (s: State) => (s.phase === 'refute' ? s.suggestion!.refuter : s.turn);
  const clockKeyOf = (s: State) => (opts.timer?.() && !opts.waiting?.() && !sess.review() && s.phase !== 'over' ? `${s.seq}|${clockSeat(s)}` : '');
  function stopClock() {
    clockKey = '';
    clockTimers.forEach(clearTimeout);
    clockTimers = [];
    clockBeat?.pause();
    candle.hidden = true;
  }
  function armClock(s: State) {
    const key = clockKeyOf(s);
    if (key === clockKey) return;
    stopClock();
    if (!key) return;
    clockKey = key;
    candle.hidden = false;
    candle.style.setProperty('--c', COLORS[s.players[clockSeat(s)].suspect]);
    restart(candle, 'burn');
    if (clockSeat(s) !== sess.me) return;
    clockTimers = [
      window.setTimeout(() => (clockBeat = sfx('heartbeat', 0.5, true)), CLOCK_MS - 8000),
      window.setTimeout(() => void burnOut(key).catch((e) => console.warn(e)), CLOCK_MS),
    ];
  }
  /** Time is up for me: an open picker fills its missing choices at random, an answer shows a card, any other step is played plainly. */
  async function burnOut(key: string) {
    const s = sess.state; // a network game hands out a fresh object on every update: go by the step, not the object
    if (clockKeyOf(s) !== key) return;
    stopClock();
    sfx('whoosh', 0.5);
    toast(t('timeUp'));
    const open = [...expiry];
    open.forEach((fn) => fn());
    if (s.phase === 'refute' || (s.phase === 'act' && s.canSuggest)) return; // the picker or dialog just closed sends the answer
    if (s.phase === 'start') return sess.send({ t: 'roll' });
    if (s.phase === 'move') {
      const to = chosen ?? board.highlights[Math.floor(Math.random() * board.highlights.length)];
      return to && sess.send({ t: 'move', to });
    }
    return sess.send({ t: 'end' });
  }

  let freshNote = '';
  let openNote = ''; // the box whose palette is open
  let notesNode: HTMLElement | undefined;
  let closePick: AbortController | undefined;
  const GLYPH: Record<Mark, string> = { '': '', v: '✓', x: '✕', '?': '?', '!': '!' };
  const MARK_CLASS: Record<Mark, string> = { '': 'none', v: 'v', x: 'x', '?': 'q', '!': 'bang' };
  function notesEl(): HTMLElement {
    const s = sess.state;
    const n = sess.notes();
    const grid = deduce(s, sess.shown());
    const refresh = () => notesNode?.replaceWith(notesEl());
    const thumb = (c: Card) => {
      const kind = SUSPECTS.includes(c as Suspect) ? 'suspect' : WEAPONS.includes(c as Weapon) ? 'weapon' : 'room';
      return h('i', { class: `thumb ${kind}`, style: { '--c': COLORS[c as Suspect] ?? 'var(--gold)', '--img': `url("${asset(`art/${kind}-${c}.webp`)}")` } });
    };
    const hand = sess.hand();
    const reach = board.highlights.flatMap((p) => (inRoom(p) ? [p.room] : [])); // rooms the move on offer can reach
    // Under each player: a coloured dot per card I know they hold, grey for the rest.
    // The suggestion on the table: its three rows stand out, and once it is answered the column of whoever answered, showing where a mark may go.
    // They stay through the review and the end of the turn, until the next dice are thrown. Read from the public log, as the suggestion itself is cleared when the turn ends.
    const sgAt = s.log.findLastIndex((e) => e.t === 'suggest');
    const since = sgAt < 0 || s.phase === 'over' ? [] : s.log.slice(sgAt);
    const sgEv = since.some((e) => e.t === 'roll') ? undefined : (since[0] as Extract<Event, { t: 'suggest' }> | undefined);
    const sg = sgEv && { ...sgEv.s, shownBy: since.find((e) => e.t === 'show')?.p };
    const asked: Card[] = sg ? [sg.suspect, sg.weapon, sg.room] : [];
    const col = (i: number) => (i === sg?.shownBy ? 'answered' : '');
    const others = s.players.map((_, i) => i).filter((i) => i !== sess.me); // my own column is my hand: struck rows say it
    const ansAt = sg?.shownBy == null ? -1 : others.indexOf(sg.shownBy); // the answerer's column, for one unbroken band down the table
    const known = (i: number) => [...grid].filter(([c, row]) => row[i] === 'has' || (!row[i] && n[`${c}@${i}`] === 'v')).length;
    const head = h('tr', {}, h('th', {}), others.map((i) => {
      const p = s.players[i], size = handSize(i, s.players.length), k = Math.min(known(i), size);
      return h('th', { class: col(i), style: { '--c': COLORS[p.suspect] }, title: `${nameOf(p.suspect)} · ${k}/${size}` },
        thumb(p.suspect),
        h('span', { class: 'dots', 'aria-label': `${k}/${size}` }, Array.from({ length: size }, (_, d) => h('i', { class: d < k ? 'on' : '' }))));
    }));
    // Marks and a number 1-5 for one box. The game's own marks are fixed; a number can still go on them.
    const palette = (c: Card, i: number, auto: string, mark: Mark, num: string) => {
      const k = `${c}@${i}`;
      const pick = (fn: () => void) => () => (sfx('note', 0.5), (freshNote = k), (openNote = ''), fn());
      const setMark = (m: Mark) => {
        sess.setNote(k, mark === m ? '' : m);
        if (m === 'v' && mark !== 'v') for (const j of crossRest(grid.get(c)!, i)) if (j !== sess.me) sess.setNote(`${c}@${j}`, 'x');
      };
      return h('div', { class: 'note-pick', role: 'group', 'aria-label': `${nameOf(c)}, ${nameOf(s.players[i].suspect)}`,
        onkeydown: (e: KeyboardEvent) => e.key === 'Escape' && ((openNote = ''), refresh()) },
        h('span', { class: 'marks' },
          !auto && (['x', 'v', '?', '!'] as Mark[]).map((m) =>
            h('button', { class: `cell m-${MARK_CLASS[m]} ${mark === m ? 'on' : ''}`, 'aria-pressed': String(mark === m), onclick: pick(() => setMark(m)) }, GLYPH[m])),
          h('button', { class: 'cell erase', 'aria-label': t('noteErase'), title: t('noteErase'),
            onclick: pick(() => (auto || sess.setNote(k, ''), sess.setNote(`${k}#`, ''))) }, '⌫')),
        h('span', { class: 'nums' }, ['1', '2', '3', '4', '5'].map((d) =>
          // Numbers toggle one by one, so a box can hold several.
          h('button', { class: `num ${num.includes(d) ? 'on' : ''}`, 'aria-pressed': String(num.includes(d)),
            onclick: pick(() => sess.setNote(`${k}#`, num.includes(d) ? num.replace(d, '') : [...num, d].sort().join(''))) }, d))));
    };
    const rows = (title: string, cards: readonly Card[], kind: string) => [
      h('tr', { class: `cat cat-${kind}` }, h('th', { colspan: String(others.length + 1) }, h('span', {}, title))),
      ...cards.map((c) => {
        const row = grid.get(c)!;
        // Hard info locks the row: my card is a full line, a card shown to me a half-line (through the name).
        // My own check half-lines it too, and my own line or circle can still replace that.
        const mine = hand.includes(c);
        const shownMe = others.some((i) => row[i] === 'has');
        const myCheck = others.some((i) => !row[i] && n[`${c}@${i}`] === 'v');
        const locked = mine || shownMe;
        const look = mine ? 's' : shownMe ? '' : n[c] === 's' || n[c] === 'o' ? n[c] : '';
        const half = !mine && !look && (shownMe || myCheck); // my own line or circle takes its place, never both
        // Tap a card's name: line, then circle, then nothing.
        const next = () => (sfx('note', 0.5), sess.setNote(c, look === '' ? 's' : look === 's' ? 'o' : ''));
        return h('tr', { class: `${look === 's' ? 'struck' : look === 'o' ? 'circled' : ''} ${mine ? 'mine' : ''} ${half ? 'half' : ''} ${reach.includes(c as Room) ? 'reach' : ''} ${asked.includes(c) ? 'asked' : ''}`, 'data-card': c },
          h('th', {}, h('button', { class: 'name', disabled: locked, 'aria-pressed': look ? 'true' : 'false', title: mine ? t('noteMine') : shownMe ? t('noteAuto') : t('noteName'), onclick: next },
            thumb(c), h('span', {}, nameOf(c)))),
          others.map((i) => {
            // My own card: nothing to note, no mark or number of the game's or mine. The box shows but cannot be tapped.
            if (mine) return h('td', { class: col(i) }, h('span', { class: 'cell', 'aria-hidden': 'true' }));
            const auto = row[i], k = `${c}@${i}`;
            const mark: Mark = auto === 'has' ? 'v' : auto === 'not' ? 'x' : ((n[k] ?? '') as Mark);
            const num = n[`${k}#`] ?? '';
            return h('td', { class: col(i), style: { '--c': COLORS[s.players[i].suspect] } },
              h('button', {
                class: `cell m-${MARK_CLASS[mark]} ${auto ? 'auto' : ''} ${num ? 'has-num' : ''} ${k === freshNote ? 'fresh' : ''}`,
                'aria-label': `${nameOf(c)}, ${nameOf(s.players[i].suspect)}${auto ? ` (${t('noteAuto')})` : ''}`,
                'aria-expanded': String(openNote === k),
                onclick: () => ((openNote = openNote === k ? '' : k), refresh()),
              }, h('b', { class: 'glyph' }, GLYPH[mark]), h('span', { class: 'slots' }, ['1', '2', '3', '4', '5'].map((d) => h('i', {}, num.includes(d) ? d : '')))),
              openNote === k && palette(c, i, auto, mark, num));
          }));
      }),
    ];
    freshNote = '';
    const key = (cls: string, m: string, label: string) => h('li', {}, h('b', { class: `cell ${cls}` }, m), label);
    notesNode = h('section', { class: 'notebook' },
      h('h3', {}, t('notebook')),
      h('table', ansAt < 0 ? {} : { class: 'has-answer', style: { '--ans': String(others.length - 1 - ansAt), '--c': COLORS[s.players[sg!.shownBy!].suspect] } }, h('thead', {}, head), h('tbody', {}, rows(t('suspects'), SUSPECTS, 'suspect'), rows(t('weapons'), WEAPONS, 'weapon'), rows(t('rooms'), ROOMS, 'room'))),
      h('footer', {},
        h('p', {}, t('noteHint')),
        h('ul', {}, key('m-v', '✓', t('noteHas')), key('m-x', '✕', t('noteNo')), key('m-q', '?', t('noteMaybe')), key('m-bang', '!', t('noteSure')),
          key('m-v auto', '✓', t('noteAuto'))))) as HTMLElement;
    closePick?.abort();
    queueMicrotask(() => {
      const pick = notesNode?.querySelector<HTMLElement>('.note-pick');
      if (!pick?.isConnected) return;
      // Fixed to the viewport, so the drawer's scroll box never clips it; scrolling is held while it is open, and a tap elsewhere closes it.
      // A transformed ancestor moves the fixed origin: measure where 0,0 lands and offset from there.
      const place = () => {
        pick.style.left = pick.style.top = '0px';
        const o = pick.getBoundingClientRect(), r = pick.parentElement!.getBoundingClientRect(), w = o.width, ht = o.height;
        pick.style.left = `${Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)) - o.left}px`;
        pick.style.top = `${(r.bottom + ht + 6 > innerHeight ? r.top - ht - 4 : r.bottom + 4) - o.top}px`;
      };
      place();
      pick.querySelector('button')?.focus({ preventScroll: true });
      closePick = new AbortController();
      const shut = (e: globalThis.Event) => !pick.parentElement!.contains(e.target as Node) && ((openNote = ''), refresh());
      document.addEventListener('pointerdown', shut, { signal: closePick.signal });
      const hold = (e: globalThis.Event) => e.cancelable && e.preventDefault();
      for (const type of ['wheel', 'touchmove']) document.addEventListener(type, hold, { signal: closePick.signal, passive: false });
      document.addEventListener('keydown', (e) => ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key) && e.preventDefault(), { signal: closePick.signal });
      document.addEventListener('scroll', place, { signal: closePick.signal, capture: true, passive: true }); // a scroll already under way when it opened
      addEventListener('resize', place, { signal: closePick.signal });
    });
    return notesNode;
  }

  // The pickers take the board's place, so the notebook stays in view on wide screens and its drawer opens on phones; they mark circled cards as they change.
  const help = {
    host: stage,
    // A card the game has since lined (it is in my hand, or was shown to me) is no longer circled.
    circled: (c: Card) => sess.notes()[c] === 'o' && !sess.hand().includes(c) && !deduce(sess.state, sess.shown()).get(c)!.includes('has'),
    watch: (fn: () => void) => (notesWatch.add(fn), () => notesWatch.delete(fn)),
    expire: onExpire,
  };
  async function picking<T>(pick: Promise<T>) {
    setTab('turn');
    root.classList.add('picking');
    try {
      return await pick;
    } finally {
      root.classList.remove('picking');
    }
  }
  async function suggest() {
    const room = (sess.state.tokens[sess.state.players[sess.me].suspect] as { room: Room }).room;
    const v = await picking(pickSuggestion(images, room, help));
    if (v) await sess.send({ t: 'suggest', ...v });
  }

  async function accuse() {
    const v = await picking(pickAccusation(images, help));
    if (v) await sess.send({ t: 'accuse', ...v });
  }

  async function refute() {
    const sg = sess.state.suggestion!;
    const can = matching(sess.hand(), sg);
    setTab('turn');
    const card = await modal<Card | null>(
      (close) => {
        const off = onExpire(() => (off(), close(can[Math.floor(Math.random() * can.length)] ?? null)));
        return h('div', {},
          h('p', {}, describe({ t: 'suggest', p: sg.by, s: sg }, sess.state)),
          h('h3', {}, fmt('showWhich', { n: nameOf(sess.state.players[sg.by].suspect) }, sess.state.players[sess.me].suspect)),
          h('div', { class: 'cards' }, [sg.suspect, sg.weapon, sg.room].map((c) =>
            can.includes(c) ? cardEl(c, images, () => (off(), close(c)), 'can') : cardEl(c, images, undefined, 'dim'))),
        );
      },
      false,
    );
    await act(() => sess.send({ t: 'refute', card: card ?? null }));
  }

  // Renders run one at a time: render() can wait on a modal.
  let running = false;
  let again = false;
  async function update() {
    if (running) return void (again = true);
    running = true;
    do {
      again = false;
      await render();
    } while (again);
    running = false;
  }
  const hear = narrate(() => !opts.controller?.(), () => (stageScenes(), scenesDone()));
  sess.onChange(() => (hear(sess.state), void update()));
  sess.onEmote?.((seat, k) => root.isConnected && popEmote(seats, seat, k, !opts.controller?.()));
  hear(sess.state);
  void update();
  return root;
}

/** The two dice of the turn's roll (an older roll without faces splits its sum). */
export function diceEl(s: State) {
  const r = s.log.findLast((e) => e.t === 'roll') as { value: number; dice?: [number, number] } | undefined;
  const v = r?.value ?? s.roll;
  return h('div', { class: 'dice', 'aria-label': String(v) }, (r?.dice ?? [Math.ceil(v / 2), Math.floor(v / 2)]).map((n) => h('div', { class: 'die' }, pips(n))));
}

/** A die face drawn with pips. */
export function pips(n: number) {
  const spots: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  return Array.from({ length: 9 }, (_, i) => h('i', { class: spots[n]?.includes(i) ? 'pip' : '' }));
}

/** A suspect's medallion; `f` swaps in their nervous or cornered face (see heat.ts). */
export function portraitEl(images: Images, who: Suspect, cls = '', f: Face = '') {
  const img = images[`suspect-${who}`];
  return h('span', { class: `portrait ${cls} ${f}`, style: { '--c': COLORS[who] } }, h('img', { src: f ? asset(`art/face-${who}-${f}.webp`) : img?.src ?? asset(`art/suspect-${who}.webp`), alt: '', decoding: 'async' }));
}

type Pose = 'innocent' | 'sneak' | 'caught' | 'accuse' | 'defeated' | 'secret';
const artSrc = (k: string) => asset(`art/${k}.webp`);
const pose = (who: Suspect, p: Pose, cls = '') => h('img', { class: `pose ${cls}`, src: artSrc(`pose-${who}-${p}`), alt: '' });

/**
 * Public moments staged over the board, one at a time, with their sound: suggestions and the round of answers,
 * accusations and the envelope opening card by card. `voiced` is false on phones that share a TV, so sound plays once.
 */
/** A seat's part in the suggestion on the table, as a small sign on its portrait: asking, being asked, could not answer, showed a card. */
export function replyEl(s: State, seat: number): HTMLElement | null {
  const sg = s.suggestion;
  if (!sg || s.phase === 'over') return null;
  const since = s.log.slice(s.log.findLastIndex((e) => e.t === 'suggest'));
  const kind = seat === sg.by ? 'ask'
    : since.some((e) => e.t === 'show' && e.p === seat) ? 'show'
    : since.some((e) => e.t === 'pass' && e.p === seat) ? 'pass'
    : s.phase === 'refute' && seat === sg.refuter ? 'asked' : '';
  if (!kind) return null;
  const label = { ask: t('replyAsk'), asked: t('replyAsked'), pass: t('replyPass'), show: t('replyShow') }[kind];
  return h('b', { class: `reply ${kind}`, title: label, 'aria-label': label }, { ask: '?', asked: '…', pass: '✕', show: '✓' }[kind]);
}

export function sceneStage(stage: HTMLElement, images: Images, voiced: () => boolean = () => true, flatRoll: () => boolean = () => false) {
  type Beat = { el: HTMLElement; ms: number; cues: [number, () => void][] };
  const queue: Beat[] = [];
  let from = -1; // log index already staged; -1 until the first push, so a joined game doesn't replay history
  let idle: (() => void)[] = [];
  let timers: number[] = [];
  let heart: HTMLAudioElement | undefined;
  const stopHeart = () => (heart?.pause(), (heart = undefined));
  const play = () => {
    timers.forEach(clearTimeout);
    timers = [];
    const b = queue.shift();
    if (!b?.el.classList.contains('verdict')) stopHeart();
    if (!b) {
      if (voiced()) tension(false);
      return void (idle.forEach((r) => r()), (idle = []));
    }
    if (!b.el.matches('.toast, .beat')) b.el.append(h('small', { class: 'skip' }, t('tapToSkip')));
    const done = () => (b.el.remove(), play());
    b.el.addEventListener('click', done, { once: true });
    stage.append(b.el);
    const sound = voiced();
    for (const [ms, fn] of b.cues) timers.push(window.setTimeout(() => (ms < 0 || sound) && fn(), Math.abs(ms)));
    timers.push(window.setTimeout(() => b.el.isConnected && done(), b.ms));
  };
  // A cue at a negative time is visual and runs on every device; a positive one is sound, on voiced devices only.
  const scene = (cls: string, bg: string | null, by: Suspect, ms: number, kids: Parameters<typeof h>[2][], cues: Beat['cues'] = []) => {
    const el = h('div', { class: `scene ${cls}`, style: { '--c': COLORS[by], '--art': bg ? `url(${artSrc(bg)})` : 'none' } }, ...kids);
    // Decode its paintings while it waits its turn, so showing it doesn't stall a frame.
    for (const src of [...(bg ? [artSrc(bg)] : []), ...[...el.querySelectorAll('img')].map((i) => i.src)]) Object.assign(new Image(), { src }).decode().catch(() => {});
    queue.push({ el, ms, cues });
  };
  const cards = (c: Suggestion, cls = '', f: Face = '') => h('div', { class: `cards ${cls}` }, [c.suspect, c.weapon, c.room].map((k) => cardEl(k, images, undefined, '', k === c.suspect ? f : '')));
  const line = (text: string, cls = '') => h('p', { class: cls }, text);
  return {
    push(s: State) {
      if (from < 0) {
        from = s.log.length;
        if (!from) {
          scene('intro', 'event-intro', s.players[s.turn].suspect, 4200,
            [h('div', { class: 'lineup' }, s.players.map((p) => pose(p.suspect, 'sneak'))), line(t('intro'))],
            [[200, () => sfx('sting', 0.7)]]);
        }
      }
      const room = s.suggestion?.room;
      for (const e of s.log.slice(from)) {
        const by = s.players[(e as { p?: number }).p ?? 0]?.suspect;
        const said = () => describe(e, s);
        // A roll the board can't show (flat, or hidden on a phone beside a TV): the die tumbles over the board.
        if (e.t === 'roll' && flatRoll())
          scene('beat roll', null, by, 1200, [diceEl({ ...s, log: s.log.slice(0, s.log.indexOf(e) + 1) }), line(said())]);
        // The turn passes: who plays next, before anything else happens.
        if (e.t === 'end' && s.phase !== 'over') {
          const next = s.players[nextSeat(s, e.p)].suspect;
          scene('beat handoff', null, next, 1400, [portraitEl(images, next, 'big'), line(`${t('turnOf')} ${nameOf(next)}`)]);
        }
        // Not every move gets a painting: room entries and passages are a nameplate over the board.
        if ((e.t === 'move' && inRoom(e.to)) || e.t === 'passage') {
          const to = e.t === 'move' ? (e.to as { room: string }).room : s.tokens[by] && inRoom(s.tokens[by]) ? s.tokens[by].room : '';
          scene('toast', null, by, 2000, [to && h('img', { class: 'vignette', src: artSrc(`room-${to}`), alt: '' }), line(said())]);
        }
        if (e.t === 'suggest') {
          const who = e.s.suspect;
          scene('suggest', `room-${e.s.room}`, who, 4600,
            [pose(who, 'sneak', 'ghost'), pose(who, 'innocent', 'lead'), cards(e.s, 'slam', 'nervous'), h('div', { class: 'plaque' }, h('b', {}, t('whoWhatWhere')), line(said()))],
            [[150, () => (tension(true), sfx('sting'))], [350, () => sfx('stamp', 0.45)], [800, () => sfx('stamp', 0.45)], [1250, () => sfx('stamp', 0.6)]]);
        }
        if (e.t === 'pass') scene('pass', room ? `room-${room}` : null, by, 1500, [pose(by, 'innocent', 'lead small'), h('b', { class: 'stamp no' }, '✗'), line(said())], [[200, () => sfx('tick', 0.6)]]);
        // The whisper: everyone sees a card change hands, face down.
        if (e.t === 'show')
          scene('show', room ? `room-${room}` : null, by, 3000,
            [pose(by, 'secret', 'lead'), h('div', { class: 'whisper' }, portraitEl(images, by), h('i', { class: 'card back' }), portraitEl(images, s.players[e.to].suspect)), line(said())],
            [[300, () => sfx('flip')], [1000, () => sfx('whoosh', 0.3)]]);
        if (e.t === 'noRefute' && s.suggestion) {
          const who = s.suggestion.suspect;
          // Nobody could answer: the lights dip and the music drops out, then the sting.
          scene('norefute', room ? `room-${room}` : null, who, 3800, [pose(who, 'sneak', 'lead'), portraitEl(images, who, 'big', 'nervous'), line(said(), 'alarm')],
            [[50, () => hush(1300)], [1200, () => (sfx('sting', 0.8), sfx('gasp'))]]);
        }
        if (e.t === 'accuse') {
          const v = { p: nameOf(by), s: nameOf(e.s.suspect), w: nameOf(e.s.weapon), r: nameOf(e.s.room) };
          scene('beat spot', null, by, 1500, [portraitEl(images, by, 'big'), h('b', { class: 'stamp' }, t('stampAccuse'))], [[100, () => (tension(true), sfx('gasp', 0.5))]]);
          scene('accuse', 'event-accuse', by, 3600,
            [pose(by, 'accuse', 'lead'), cards(e.s), h('b', { class: 'stamp' }, t('stampAccuse')), line(fmt('ev_accusing', v, by))],
            [[100, () => tension(true)], [450, () => sfx('stamp')], [900, () => (heart = sfx('heartbeat', 0.9, true))]]);
          // The envelope opens card by card; the verdict lands after the third.
          const others = s.players.map((p) => p.suspect).filter((x) => x !== e.s.suspect);
          const figures = e.correct
            ? [...others.map((x) => pose(x, 'innocent', 'crowd')), pose(e.s.suspect, 'caught', 'lead')]
            : [pose(by, 'defeated', 'lead')];
          const el = h('div', { class: 'result', style: { '--art2': `url(${artSrc(e.correct ? `room-${e.s.room}` : 'event-wrong')})` } }, ...figures, h('div', { class: 'plaque' }, line(fmt(e.correct ? 'ev_solved' : 'ev_wrongOut', v, by))));
          scene(`verdict ${e.correct ? 'right' : 'wrong'}`, 'event-accuse', by, 7600,
            [cards(e.s, 'reveal', e.correct ? 'cornered' : ''), el],
            [
              [700, () => sfx('reveal')], [1500, () => sfx('reveal')], [2300, () => sfx('reveal')],
              [-3100, () => el.parentElement?.classList.add('landed')],
              [3100, () => (stopHeart(), sfx(e.correct ? 'win' : 'lose'), e.correct || sfx('gasp', 0.6), say(by, e.correct ? 'right' : 'wrong'))],
            ]);
        }
      }
      from = s.log.length;
      if (queue.length && !stage.querySelector('.scene')) play();
    },
    done: () => (stage.querySelector('.scene') ? new Promise<void>((r) => idle.push(r)) : Promise.resolve()),
  };
}
