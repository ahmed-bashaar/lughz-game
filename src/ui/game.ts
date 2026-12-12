import { COLORS, PASSAGES, ROOMS, SUSPECTS, WEAPONS, type Card, type Room, type Suspect, type Weapon } from '../game/data';
import { inRoom, matching, reachable, type Event, type State } from '../game/engine';
import { fmt, fullName, nameOf, t } from '../i18n';
import type { Mark, Session } from '../session';
import type { Images } from './board';
import { BoardView } from './boardview';
import { h, modal } from './dom';

const MARKS: Mark[] = ['', 'x', '?', '!'];

export function cardEl(c: Card, images: Images, onclick?: () => void, extra = '') {
  const kind = SUSPECTS.includes(c as Suspect) ? 'suspect' : WEAPONS.includes(c as Weapon) ? 'weapon' : 'room';
  const img = images[`${kind}-${c}`];
  return h(
    onclick ? 'button' : 'div',
    { class: `card ${kind} ${extra}`, onclick, style: kind === 'suspect' ? { '--c': COLORS[c as Suspect] } : undefined },
    img?.naturalWidth ? h('img', { src: img.src, alt: '' }) : h('div', { class: 'card-art' }),
    h('span', {}, nameOf(c)),
  );
}

export function describe(e: Event, s: State): string {
  const pn = (i: number) => nameOf(s.players[i].suspect);
  switch (e.t) {
    case 'roll':
      return fmt('ev_roll', { p: pn(e.p), n: e.value });
    case 'move':
      return inRoom(e.to) ? fmt('ev_enter', { p: pn(e.p), r: nameOf(e.to.room) }) : fmt('ev_move', { p: pn(e.p) });
    case 'passage':
      return fmt('ev_passage', { p: pn(e.p), r: nameOf(e.to) });
    case 'suggest':
      return fmt('ev_suggest', { p: pn(e.p), s: nameOf(e.s.suspect), w: nameOf(e.s.weapon), r: nameOf(e.s.room) });
    case 'pass':
      return fmt('ev_pass', { p: pn(e.p) });
    case 'show':
      return fmt('ev_show', { p: pn(e.p), q: pn(e.to) });
    case 'noRefute':
      return fmt('ev_noRefute', { p: pn(e.p) });
    case 'accuse':
      return fmt(e.correct ? 'ev_accuseRight' : 'ev_accuseWrong', {
        p: pn(e.p), s: nameOf(e.s.suspect), w: nameOf(e.s.weapon), r: nameOf(e.s.room),
      });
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
};

export function gameScreen(sess: Session, images: Images, onExit: () => void, opts: GameOpts = {}): HTMLElement {
  const board = new BoardView(() => sess.state, images);
  const panel = h('aside', { class: 'panel' });
  const root = h('main', { class: 'game' }, h('div', { class: 'board-wrap' }, board.el), panel);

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

  board.onPick = (to) => act(() => sess.send({ t: 'move', to }));

  async function render() {
    const s = sess.state;
    const me = sess.me;
    const mine = s.players[me];
    const myTurn = s.turn === me && s.phase !== 'refute';

    // Shared device: hide everything private until the right person holds it.
    if (sess.shared && curtainFor !== me && s.phase !== 'over') {
      board.highlights = [];
      board.draw();
      panel.replaceChildren();
      await modal<void>(
        (close) =>
          h('div', { class: 'curtain' },
            h('p', {}, t('passTo')),
            h('h2', { style: { color: COLORS[mine.suspect] } }, fullName(mine.suspect)),
            h('button', { class: 'primary', onclick: () => close() }, t('ready'))),
        false,
      );
      curtainFor = me;
      return render();
    }

    const waiting = opts.waiting?.() ?? false;
    board.highlights = myTurn && s.phase === 'move' && !waiting ? reachable(s, mine.suspect, s.roll) : [];
    root.classList.toggle('controller', !!opts.controller?.());
    root.classList.toggle('moving', board.highlights.length > 0);
    board.draw();

    const pos = s.tokens[mine.suspect];
    const btn = (label: string, on: () => void, enabled = true, cls = '') =>
      h('button', { class: cls, disabled: !enabled || undefined, onclick: () => act(async () => on()) }, label);
    const canSuggest =
      inRoom(pos) && ((s.phase === 'act' && s.canSuggest) || (s.phase === 'start' && !!s.summoned[mine.suspect]));

    const status =
      s.phase === 'over'
        ? s.winner !== undefined
          ? `${t('winner')}: ${fullName(s.players[s.winner].suspect)}`
          : t('noWinner')
        : myTurn
          ? `${t('yourTurn')} · ${fullName(mine.suspect)}${s.phase === 'move' ? ` · 🎲 ${s.roll} · ${t('pickMove')}` : ''}`
          : `${t('turnOf')} ${fullName(s.players[s.turn].suspect)}`;

    const actions = myTurn && s.phase !== 'over' && !waiting
      ? h('div', { class: 'actions' },
          s.phase === 'start' && btn(t('roll'), () => sess.send({ t: 'roll' }), true, 'primary'),
          s.phase === 'start' && inRoom(pos) && PASSAGES[pos.room] && btn(t('passage'), () => sess.send({ t: 'passage' })),
          canSuggest && btn(t('suggest'), suggest, true, 'primary'),
          btn(t('accuse'), accuse, !mine.out, 'danger'),
          s.phase !== 'start' && btn(t('end'), () => sess.send({ t: 'end' }), s.phase !== 'move'))
      : null;

    panel.replaceChildren(...([
      h('div', { class: 'status' }, status, waiting && h('small', { class: 'muted' }, ` · ${t('waiting')}`)),
      h('div', { class: 'players' },
        s.players.map((p, i) =>
          h('span', { class: `chip ${i === s.turn ? 'on' : ''} ${p.out ? 'out' : ''}`, style: { '--c': COLORS[p.suspect] } }, nameOf(p.suspect)))),
      actions,
      s.phase === 'over' && sess.solution
        ? h('div', { class: 'solution' },
            h('h3', {}, t('solution')),
            h('div', { class: 'cards' }, [sess.solution.suspect, sess.solution.weapon, sess.solution.room].map((c) => cardEl(c, images))),
            h('button', { class: 'primary', onclick: onExit }, t('newGame')))
        : null,
      h('h3', {}, t('hand')),
      h('div', { class: 'cards' }, sess.hand().map((c) => cardEl(c, images))),
      notesEl(),
      h('details', { class: 'log', open: true },
        h('summary', {}, t('log')),
        h('ol', {}, s.log.slice(-40).reverse().map((e) => h('li', {}, describe(e, s))))),
      opts.extras?.(),
    ].filter(Boolean) as Node[]));

    // Private reveal to me.
    const shown = sess.shown();
    const had = seenCount.get(me) ?? 0;
    if (shown.length > had) {
      seenCount.set(me, shown.length);
      const last = shown[shown.length - 1];
      await modal<void>((close) =>
        h('div', {},
          h('p', {}, `${fullName(s.players[last.by].suspect)} ${t('shownYou')}`),
          h('div', { class: 'cards' }, cardEl(last.card, images)),
          h('button', { class: 'primary', onclick: () => close() }, t('ok'))));
    }

    if (s.phase === 'refute' && s.suggestion!.refuter === me) await refute();
  }

  function notesEl() {
    const n = sess.notes();
    const section = (title: string, cards: readonly Card[]) =>
      h('div', { class: 'notes-col' },
        h('h4', {}, title),
        cards.map((c) =>
          h('button', {
            class: `note m-${{ '': 'none', x: 'x', '?': 'q', '!': 'bang' }[n[c] ?? '']}`,
            onclick: () => sess.setNote(c, MARKS[(MARKS.indexOf(n[c] ?? '') + 1) % MARKS.length]),
          }, h('span', {}, nameOf(c)), h('b', {}, n[c] ?? ''))));
    return h('details', { class: 'notes', open: true },
      h('summary', {}, t('notes')),
      h('div', { class: 'notes-grid' }, section(t('suspects'), SUSPECTS), section(t('weapons'), WEAPONS), section(t('rooms'), ROOMS)));
  }

  function picker<T extends Card>(title: string, options: readonly T[], selected: { v?: T }) {
    const row = h('div', { class: 'cards pick' });
    const draw = () =>
      row.replaceChildren(...options.map((c) => cardEl(c, images, () => ((selected.v = c), draw()), selected.v === c ? 'sel' : '')));
    draw();
    return h('div', {}, h('h4', {}, title), row);
  }

  async function suggest() {
    const room = (sess.state.tokens[sess.state.players[sess.me].suspect] as { room: Room }).room;
    const s: { v?: Suspect } = {};
    const w: { v?: Weapon } = {};
    const ok = await modal<boolean>((close) =>
      h('div', {},
        h('h3', {}, `${t('suggest')} · ${nameOf(room)}`),
        picker(t('suspects'), SUSPECTS, s),
        picker(t('weapons'), WEAPONS, w),
        h('div', { class: 'actions' },
          h('button', { class: 'primary', onclick: () => s.v && w.v && close(true) }, t('suggest')),
          h('button', { onclick: () => close(false) }, t('cancel')))));
    if (ok && s.v && w.v) await sess.send({ t: 'suggest', suspect: s.v, weapon: w.v });
  }

  async function accuse() {
    const s: { v?: Suspect } = {};
    const w: { v?: Weapon } = {};
    const r: { v?: Room } = {};
    const ok = await modal<boolean>((close) =>
      h('div', {},
        h('h3', {}, t('accuse')),
        h('p', { class: 'warn' }, t('accuseWarn')),
        picker(t('suspects'), SUSPECTS, s),
        picker(t('weapons'), WEAPONS, w),
        picker(t('rooms'), ROOMS, r),
        h('div', { class: 'actions' },
          h('button', { class: 'danger', onclick: () => s.v && w.v && r.v && close(true) }, t('accuse')),
          h('button', { onclick: () => close(false) }, t('cancel')))));
    if (ok && s.v && w.v && r.v) await sess.send({ t: 'accuse', suspect: s.v, weapon: w.v, room: r.v });
  }

  async function refute() {
    const sg = sess.state.suggestion!;
    const can = matching(sess.hand(), sg);
    const card = await modal<Card | null>(
      (close) =>
        h('div', {},
          h('p', {}, describe({ t: 'suggest', p: sg.by, s: sg }, sess.state)),
          h('h3', {}, t('refuteAsk')),
          h('div', { class: 'cards' }, [sg.suspect, sg.weapon, sg.room].map((c) =>
            can.includes(c) ? cardEl(c, images, () => close(c), 'can') : cardEl(c, images, undefined, 'dim'))),
          !can.length && h('button', { class: 'primary', onclick: () => close(null) }, t('noCard'))),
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
  sess.onChange(() => void update());
  void update();
  return root;
}
