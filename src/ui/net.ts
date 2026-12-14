import { COLORS, SUSPECTS, type Suspect } from '../game/data';
import { identity, saveIdentity, store, type Identity } from '../identity';
import { fmt, getLang, nameOf, t } from '../i18n';
import { auditRoom } from '../net/audit';
import { Mesh } from '../net/mesh';
import { MAX_PLAYERS, MIN_PLAYERS, Room, type Role } from '../net/room';
import { compress, expand } from '../net/sdp';
import { NetSession } from '../net/session';
import { wsSignaler } from '../net/ws';
import type { Images } from './board';
import { BoardView } from './boardview';
import { h, modal, redraw } from './dom';
import { cardEl, describe, diceEl, gameScreen, popEmote, portraitEl, sceneStage } from './game';
import { face, heat } from './heat';
import { EMOTES, type Emote } from '../session';
import { qrEl, scanner } from './qr';
import { audioToggles, narrate } from '../audio';
import { asset } from '../asset';

// Built game: the socket is on the same address as the page (server/web.mjs). `npm run dev`: server/signal.mjs on :8787.
const SIGNAL_URL: string =
  import.meta.env.VITE_SIGNAL_URL ||
  (import.meta.env.DEV ? `ws://${location.hostname}:8787` : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/signal`);
const STUN: RTCIceServer[] = import.meta.env.VITE_ICE ? JSON.parse(import.meta.env.VITE_ICE) : [{ urls: 'stun:stun.l.google.com:19302' }];
/** STUN plus the server's TURN relay (server/web.mjs /ice), asked for at each room so a changed login reaches open apps. */
async function iceServers(): Promise<RTCIceServer[]> {
  if (import.meta.env.DEV || import.meta.env.VITE_ICE) return STUN;
  const turn: RTCIceServer[] = await fetch('/ice').then((r) => r.json()).catch(() => []);
  // A malformed entry makes the browser refuse every connection, so leave out any it won't accept.
  return [...STUN, ...turn.filter((s) => {
    try {
      return new RTCPeerConnection({ iceServers: [s] }).close(), true;
    } catch (e) {
      return console.warn('TURN entry refused', e), false;
    }
  })];
}
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');

export type Saved = { code: string; online: boolean; role: Role };
export const savedGame = (): Saved | null => JSON.parse(store.get('current') ?? 'null');
const remember = (g: Saved | null) => store.set('current', JSON.stringify(g));

type Ctx = { app: HTMLElement; images: Images; home: () => void };

/** Asked every time a room opens, rejoins included, filled with the last name used. */
async function askName(me: Identity): Promise<Identity> {
  const input = h('input', { maxlength: 24, autocomplete: 'nickname', 'aria-label': t('yourName'), value: me.name }) as HTMLInputElement;
  requestAnimationFrame(() => (input.focus(), input.select()));
  const name = await modal<string>(
    (close) =>
      h('form', { onsubmit: (e: Event) => (e.preventDefault(), input.value.trim() && close(input.value.trim())) },
        h('h3', {}, t('yourName')), input, h('div', { class: 'actions' }, h('button', { class: 'primary' }, t('ok')))),
    false,
  );
  me.name = name!;
  saveIdentity(me);
  return me;
}

let live: Mesh | undefined; // the room this device is in; opening another one leaves it

/** Open (or rejoin) a room and show it. */
export async function openRoom(ctx: Ctx, g: { code?: string; online: boolean; role: Role; create: boolean }) {
  const me = await askName(identity());
  const code = g.code ?? newCode();
  live?.close(); // two links under one id would keep knocking each other off the signalling server
  const mesh = (live = new Mesh(me.id, g.online ? await iceServers() : []));
  const room = new Room(mesh, { id: me.id, name: me.name, role: g.role }, me, store, g.create ? { create: code } : { join: code });
  if (g.online) {
    mesh.signaler = wsSignaler(SIGNAL_URL, code, mesh, (ids) => ids.forEach((id) => void mesh.connect(id)));
  }
  remember({ code, online: g.online, role: g.role });
  const resync = setInterval(() => (live === mesh ? room.resync() : clearInterval(resync)), 5000);
  roomView(ctx, room, mesh, g.online);
}

export function joinOnlineScreen(ctx: Ctx) {
  const input = h('input', { maxlength: 5, autocapitalize: 'characters', class: 'code-input', 'aria-label': t('enterCode') });
  ctx.app.replaceChildren(
    h('section', { class: 'setup' },
      h('h2', {}, t('enterCode')),
      h('form', { onsubmit: (e: Event) => (e.preventDefault(), input.value.length === 5 && openRoom(ctx, { code: input.value.toUpperCase(), online: true, role: 'player', create: false })) },
        input,
        h('div', { class: 'actions' }, h('button', { class: 'primary' }, t('join')), h('button', { type: 'button', onclick: ctx.home }, t('cancel'))))),
  );
  input.focus();
}

/** Offline join: scan an offer, show the answer, wait for the link. */
export async function joinOfflineScreen(ctx: Ctx) {
  const me = await askName(identity());
  const mesh = new Mesh(me.id, []);
  const body = h('div', {});
  ctx.app.replaceChildren(h('section', { class: 'setup' }, h('h2', {}, t('joinOffline')), body, h('button', { onclick: () => (sc.stop(), ctx.home()) }, t('cancel'))));
  const parse = (txt: string) => {
    try {
      const o = JSON.parse(txt.replace(/^LUGZ1:/, ''));
      return txt.startsWith('LUGZ1:') && o.c && o.i && o.s ? o : null;
    } catch {
      return null;
    }
  };
  const sc = scanner((txt) => !!parse(txt), async (txt) => {
    const o = parse(txt)!;
    body.replaceChildren(h('p', {}, t('connecting')));
    const sdp = await mesh.manualAnswer(o.i, expand(o.s));
    body.replaceChildren(h('p', {}, t('showReply')), qrEl(`LUGZ1R:${JSON.stringify({ i: me.id, s: compress(sdp) })}`));
    const room = new Room(mesh, { id: me.id, name: me.name, role: 'player' }, me, store, { join: o.c });
    remember({ code: o.c, online: false, role: 'player' });
    room.onChange(() => room.rs && roomView(ctx, room, mesh, false));
  });
  body.replaceChildren(h('p', {}, t('scanOffer')), sc.el);
}

/** In-room panel that pairs a new device by QR, offline. One per room: screens re-render around it. */
const pairPanels = new WeakMap<Room, HTMLElement>();
function addDevicePanel(room: Room, mesh: Mesh) {
  const had = pairPanels.get(room);
  if (had) return had;
  const box = h('div', { class: 'pair' });
  pairPanels.set(room, box);
  const begin = async () => {
    const sdp = await mesh.manualOffer();
    const offer = `LUGZ1:${JSON.stringify({ c: room.rs!.code, i: mesh.id, s: compress(sdp) })}`;
    const sc = scanner(
      (txt) => txt.startsWith('LUGZ1R:'),
      async (txt) => {
        const o = JSON.parse(txt.slice(7));
        await mesh.manualAccept(o.i, expand(o.s));
        box.replaceChildren(btn);
      },
    );
    box.replaceChildren(
      h('p', {}, t('addHint')),
      h('div', { class: 'pair-row' }, qrEl(offer), sc.el),
      h('button', { onclick: () => (sc.stop(), box.replaceChildren(btn)) }, t('cancel')),
    );
  };
  const btn = h('button', { onclick: begin }, t('addDevice'));
  box.append(btn);
  return box;
}

function shareBlock(room: Room, online: boolean, mesh: Mesh) {
  const code = room.rs!.code;
  if (!online) return addDevicePanel(room, mesh);
  const link = `${location.origin}${location.pathname}?room=${code}`;
  return h('div', { class: 'share' },
    h('div', { class: 'code' }, h('small', {}, t('roomCode')), h('b', {}, code)),
    qrEl(link, link),
    h('p', { class: 'muted' }, t('shareHint')),
    h('a', { href: link }, link));
}

let current: { room: Room } | undefined;

/** Why the game is held or over, if it is: someone dropped, or too few are left. */
function roomStatus(room: Room): string {
  const rs = room.rs;
  if (rs?.ended === 'few') return t('tooFew');
  if (!rs?.away?.length) return '';
  const names = rs.away.map((id) => rs.members.find((m) => m.id === id)?.name ?? '?');
  return fmt('paused', { n: names.join(getLang() === 'ar' ? '، ' : ', ') });
}

async function confirmKick(room: Room, id: string) {
  const rs = room.rs!;
  const m = rs.members.find((x) => x.id === id);
  if (!m) return;
  if (m.bot) return room.intent({ t: 'kick', id });
  const ok = await modal<boolean>((close) => h('div', {},
    h('p', {}, fmt('kickAsk', { n: m.name })),
    rs.phase !== 'lobby' && rs.seats.includes(id) && h('p', { class: 'warn' }, t('kickCards')),
    h('div', { class: 'actions' }, h('button', { class: 'danger', onclick: () => close(true) }, t('remove')), h('button', { onclick: () => close(false) }, t('cancel')))));
  if (ok) room.intent({ t: 'kick', id });
}

function roomView(ctx: Ctx, room: Room, mesh: Mesh, online: boolean) {
  if (current?.room === room) return;
  current = { room };
  let screen: 'wait' | 'lobby' | 'game' | 'display' | '' = '';
  const draw = () => {
    if (current?.room !== room) return;
    const rs = room.rs;
    if (rs?.kicked?.includes(room.me.id)) {
      current = undefined;
      remember(null);
      mesh.close();
      ctx.home();
      void modal<void>((close) => h('div', {}, h('p', {}, t('kickedOut')), h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: () => close() }, t('ok')))));
      return;
    }
    const want = !rs ? 'wait' : rs.phase === 'lobby' ? 'lobby' : room.seat >= 0 ? 'game' : 'display';
    if (want === 'lobby') return lobby(ctx, room, mesh, online);
    if (want === screen) return;
    screen = want;
    if (want === 'wait')
      ctx.app.replaceChildren(h('section', { class: 'setup' }, h('p', {}, t('connecting')), h('button', { onclick: () => (mesh.close(), ctx.home()) }, t('cancel'))));
    else if (want === 'game') {
      const sess = new NetSession(room);
      ctx.app.replaceChildren(gameScreen(sess, ctx.images, () => (remember(null), mesh.close(), ctx.home()), {
        extras: () => netExtras(room, mesh, online, ctx),
        waiting: () => sess.waiting || !!room.rs?.away?.length,
        status: () => roomStatus(room),
        controller: () => !!room.rs?.members.some((m) => m.role === 'display' && room.present(m.id)),
        timer: () => !!room.rs?.timer,
      }));
    } else ctx.app.replaceChildren(displayScreen(room, ctx, mesh, online));
  };
  room.onChange(draw);
  draw();
}

function lobby(ctx: Ctx, room: Room, mesh: Mesh, online: boolean) {
  const rs = room.rs!;
  const mine = rs.members.find((m) => m.id === room.me.id);
  const players = rs.members.filter((m) => m.role === 'player');
  const ready = players.filter((m) => m.suspect && room.online(m.id)).length;
  const taken = new Map(rs.members.filter((m) => m.suspect).map((m) => [m.suspect!, m]));
  let v = lobbies.get(room);
  if (!v?.root.isConnected) {
    const main = h('div', { class: 'lobby-main' }), side = h('aside', { class: 'lobby-side' });
    v = { root: h('section', { class: 'lobby' }, main, side), main, side };
    lobbies.set(room, v);
    ctx.app.replaceChildren(v.root);
  }
  // Each half redraws only when what it shows changed: presence pings and other members' traffic leave it alone.
  redraw(v.side, [online, rs.code, getLang()], () => [shareBlock(room, online, mesh)]);
  const kickable = room.kickable();
  const full = !mine && players.length >= MAX_PLAYERS;
  redraw(v.main, [getLang(), room.isHost, ready, rs.host, full, kickable, rs.members.map((m) => [m.id, m.name, m.suspect, m.role, room.online(m.id)])], () => [
        h('h2', {}, t('players')),
        h('ul', { class: 'members' },
          rs.members.map((m) =>
            h('li', { class: room.online(m.id) ? 'on' : 'off' },
              h('span', { class: 'dot' }),
              m.suspect && portraitEl(ctx.images, m.suspect, 'sm'),
              h('b', {}, m.bot ? t('bot') : m.name),
              m.suspect && h('span', {}, ` · ${nameOf(m.suspect)}`),
              m.role === 'display' && h('small', {}, ` · ${t('display')}`),
              m.id === rs.host && h('small', {}, ` · ${t('host')}`),
              kickable.includes(m.id) && h('button', { class: 'kick', 'aria-label': `${t('remove')} ${m.name}`, title: t('remove'), onclick: () => confirmKick(room, m.id) }, '✕')))),
        room.isHost && h('button', { disabled: players.length >= MAX_PLAYERS || undefined, onclick: () => room.intent({ t: 'bot' }) }, t('addBot')),
        full && h('p', { class: 'warn' }, t('roomFull')),
        mine?.role === 'player' &&
          h('div', {},
            h('h3', {}, t('pickCharacter')),
            h('div', { class: 'cards pick' },
              SUSPECTS.map((s: Suspect) => {
                const who = taken.get(s);
                const isMine = who?.id === room.me.id;
                return cardEl(s, ctx.images, who && !isMine ? undefined : () => room.intent({ t: 'pick', suspect: isMine ? null : s }), isMine ? 'sel' : who ? 'dim' : '');
              }))),
        room.isHost
          ? [h('label', { class: 'opt', title: t('candleHint') }, h('input', { type: 'checkbox', checked: candleOn, onchange: (e: Event) => (candleOn = (e.target as HTMLInputElement).checked) }), t('candleClock'), h('small', {}, t('candleHint'))),
              h('button', { class: 'primary big', disabled: ready < MIN_PLAYERS || undefined, onclick: () => room.intent({ t: 'start', timer: candleOn }) }, `${t('start')} (${ready})`),
              ready < MIN_PLAYERS && h('p', { class: 'muted' }, t('needPlayers'))]
          : h('p', { class: 'muted' }, t('waitingHost')),
        h('button', { onclick: () => (remember(null), mesh.close(), ctx.home()) }, t('cancel')),
  ]);
}
let candleOn = false; // the host's choice for the game about to start
const lobbies = new WeakMap<Room, { root: HTMLElement; main: HTMLElement; side: HTMLElement }>();

function auditBlock(room: Room) {
  const rs = room.rs!;
  if (rs.phase === 'audit') return h('p', { class: 'muted' }, t('auditWaiting'));
  if (rs.phase !== 'done') return null;
  const { issues } = auditRoom(rs);
  const who = (s: number) => (s < 0 ? '?' : nameOf(rs.game!.players[s].suspect));
  return h('div', { class: 'audit' },
    h('h3', {}, t('auditTitle')),
    issues.length
      ? h('ul', {}, issues.map((i) => h('li', { class: 'warn' }, `${who(i.seat)}: ${t(`cheat_${i.what}` as 'cheat_pass')}`)))
      : h('p', {}, t('auditClean')));
}

function netExtras(room: Room, mesh: Mesh, online: boolean, ctx: Ctx): Node {
  const rs = room.rs!;
  const kickable = room.kickable();
  return h('div', { class: 'net-extras' },
    rs.phase === 'deal' && h('p', { class: 'muted' }, t('dealing')),
    auditBlock(room),
    h('ul', { class: 'members small' },
      rs.members.filter((m) => !rs.kicked?.includes(m.id) || rs.seats.includes(m.id)).map((m) =>
        h('li', { class: room.online(m.id) ? 'on' : 'off' },
          h('span', { class: 'dot' }), m.bot ? t('bot') : m.name, m.suspect && ` · ${nameOf(m.suspect)}`, m.id === rs.host && ` · ${t('host')}`,
          !m.bot && rs.revealed[rs.seats.indexOf(m.id)] && ` · ${t('bot')}`,
          kickable.includes(m.id) && h('button', { class: 'kick', 'aria-label': `${t('remove')} ${m.name}`, title: t('remove'), onclick: () => confirmKick(room, m.id) }, '✕')))),
    !online && addDevicePanel(room, mesh),
    rs.phase === 'play' && !rs.revealed[room.seat] &&
      h('button', {
        class: 'danger', onclick: async () => {
          const ok = await modal<boolean>((close) => h('div', {}, h('p', { class: 'warn' }, t('leaveWarn')),
            h('div', { class: 'actions' }, h('button', { class: 'danger', onclick: () => close(true) }, t('leave')), h('button', { onclick: () => close(false) }, t('cancel')))));
          if (!ok) return;
          // Go home once the host has opened my hand, so closing the link can't lose the leave; give up waiting after 4s.
          const seat = room.seat;
          let gone = false;
          const exit = () => gone || ((gone = true), document.querySelector('.more-menu')?.closest('.modal-back')?.remove(), remember(null), mesh.close(), ctx.home());
          room.onChange(() => room.rs?.revealed[seat] && exit());
          setTimeout(exit, 4000);
          room.leave();
        },
      }, t('leave')));
}

/** Layout B: the shared screen. Public state only: the board, staged scenes, whose turn, the log. */
function displayScreen(room: Room, ctx: Ctx, mesh: Mesh, online: boolean): HTMLElement {
  const board = new BoardView(() => room.rs!.game!, ctx.images);
  const stage = h('div', { class: 'board-wrap' }, board.el);
  const scenes = sceneStage(stage, ctx.images, () => true, () => !board.is3D());
  const toggles = audioToggles();
  toggles.prepend(board.toggle);
  const logo = h('img', { class: 'logo', src: asset(`art/ui-logo${getLang() === 'en' ? '-en' : ''}.webp`), alt: t('title') });
  // Parts of the side panel, each redrawn only when what it shows changed.
  const turn = h('div', { class: 'turn' }), seats = h('div', { class: 'seats' }), now = h('div', { class: 'now' }), foot = h('footer');
  const side = h('aside', { class: 'display-side' }, h('header', {}, logo, toggles), turn, seats, now, foot);
  const root = h('main', { class: 'game display' }, stage, side);
  let seen = -1; // log length last drawn: only something new animates in
  const render = () => {
    const rs = room.rs;
    if (!rs?.game || !root.isConnected) return;
    const g = rs.game;
    const fresh = g.log.length !== seen ? 'fresh' : '';
    seen = g.log.length;
    board.draw();
    root.dataset.heat = String(heat(g));
    scenes.push(g);
    const lead = g.players[g.winner ?? g.turn];
    turn.style.setProperty('--c', COLORS[lead.suspect]);
    redraw(turn, [getLang(), lead.suspect, g.phase, g.winner, g.phase === 'move' && g.roll, g.turn], () => [
        portraitEl(ctx.images, lead.suspect, 'big'),
        h('strong', {}, g.phase === 'over'
          ? g.winner !== undefined ? `${t('winner')}: ${nameOf(lead.suspect)}` : t('noWinner')
          : `${t('turnOf')} ${nameOf(lead.suspect)}`),
        g.phase === 'move' && g.roll ? diceEl(g) : null]);
    redraw(seats, [getLang(), g.turn, g.players.map((p) => [p.suspect, p.out, face(g, p.suspect)])], () =>
        g.players.map((p, i) => h('div', { class: `seat ${i === g.turn ? 'on' : ''} ${p.out ? 'out' : ''}`, style: { '--c': COLORS[p.suspect] }, title: nameOf(p.suspect) },
          portraitEl(ctx.images, p.suspect, '', face(g, p.suspect)), h('span', {}, nameOf(p.suspect)))));
    // One region for what is happening now: the suggestion on the table, the last two events, or the verdict. It never grows.
    const status = roomStatus(room);
    const kickAway = (rs.away ?? []).filter((id) => room.kickable().includes(id));
    redraw(now, [getLang(), rs.phase, g.log.length, g.phase === 'over', Object.keys(rs.revealed).length, status, kickAway], () => [
        status && h('p', { class: 'warn' }, status),
        kickAway.map((id) => h('button', { class: 'danger', onclick: () => confirmKick(room, id) }, `${t('remove')} ${rs.members.find((m) => m.id === id)?.name ?? ''}`)),
        rs.phase === 'done' || rs.phase === 'audit'
          ? [auditBlock(room), (() => {
              const env = auditRoom(rs).envelope;
              return env[0] ? h('div', { class: 'solution' }, h('h3', {}, t('solution')), h('div', { class: 'cards' }, env.map((c) => cardEl(c!, ctx.images)))) : null;
            })()]
          : g.suggestion && g.phase !== 'over'
            ? h('div', { class: `cards now-cards ${fresh}` }, [g.suggestion.suspect, g.suggestion.weapon, g.suggestion.room].map((c) => cardEl(c, ctx.images)))
            : h('ol', { class: `big-log ${fresh}` }, g.log.filter((e) => e.t !== 'end').slice(-2).map((e) => h('li', {}, describe(e, g))))]);
    redraw(foot, [getLang(), online, rs.code], () => [
        !online ? addDevicePanel(room, mesh) : h('div', { class: 'code small-code' }, h('small', {}, t('roomCode')), h('b', {}, rs.code)),
        h('button', { onclick: () => (remember(null), mesh.close(), ctx.home()) }, t('newGame'))]);
  };
  const hear = narrate(() => true, (g) => (scenes.push(g), scenes.done()));
  room.onChange(() => root.isConnected && room.rs?.game && hear(room.rs.game));
  room.onChange(render);
  room.onEmote((seat, k) => root.isConnected && EMOTES.includes(k as Emote) && popEmote(seats, seat, k as Emote, true));
  queueMicrotask(render);
  return root;
}
