import './style.css';
import './fonts';
import { COLORS, SUSPECTS, type Suspect } from './game/data';
import { getLang, nameOf, setLang, t, type Key } from './i18n';
import { LocalSession } from './local';
import { cardEl, gameScreen } from './ui/game';
import { h } from './ui/dom';
import { loadImages } from './assets';
import { audioToggles, music, sfx } from './audio';
import { warmBoard } from './preload';
import { joinOfflineScreen, joinOnlineScreen, openRoom, savedGame } from './ui/net';
import { asset } from './asset';

const app = document.getElementById('app')!;
const images = loadImages(() => {});
if (!/[?&]room=/.test(location.search)) warmBoard(); // a phone joining by link may only be a TV's controller: the board fetches its own files if it is shown
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
const ctx = { app, images, home };
// A new screen fades in; the same screen redrawn (a pick, a language switch) does not.
let screen = '';
new MutationObserver(() => {
  const el = app.firstElementChild;
  if (!el || el.className === screen) return;
  screen = el.className;
  el.classList.add('screen-in');
}).observe(app, { childList: true });
// Every button answers with a soft tick; the notebook has its own pen sound.
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest?.('button');
  if (b && !b.closest('.notebook, .note-pick')) sfx('tick', 0.25);
});

const langToggle = (redraw: () => void) =>
  h('button', { class: 'lang', onclick: () => (setLang(getLang() === 'ar' ? 'en' : 'ar'), redraw()) }, getLang() === 'ar' ? 'English' : 'العربية');

function home() {
  history.replaceState(null, '', location.pathname + location.search.replace(/[?&]room=\w+/, ''));
  const saved = savedGame();
  music('menu');
  app.replaceChildren(
    h('section', { class: 'home' },
      langToggle(home),
      audioToggles(),
      h('h1', {}, h('img', { class: 'logo', src: asset(`art/ui-logo${getLang() === 'en' ? '-en' : ''}.webp`), alt: t('title') })),
      h('p', { class: 'tagline' }, t('tagline')),
      // One question per screen: start or join, then how.
      doorway(
        saved && h('button', { class: 'primary', onclick: () => openRoom(ctx, { ...saved, create: false }) }, `${t('rejoin')} · ${saved.code}`),
        h('button', { class: saved ? '' : 'primary', onclick: startMenu }, t('startGame')),
        h('button', { onclick: joinMenu }, t('joinGame')))),
  );
}

/** The menu beyond the carved doorway. */
const doorway = (...items: (Node | false | null | undefined)[]) =>
  h('div', { class: 'doorway' }, h('div', { class: 'door' }, h('div', { class: 'menu turn-in' }, items), h('div', { class: 'door-frame', 'aria-hidden': 'true' })));

/** A menu step: a question, one plain button per answer, and Back. */
function menuStep(redraw: () => void, question: Key, answers: [Key, () => void][], back: () => void, extra?: Node) {
  app.replaceChildren(
    h('section', { class: 'home step-menu' },
      langToggle(redraw),
      h('h2', {}, t(question)),
      doorway(...answers.map(([k, go]) => h('button', { onclick: go }, t(k))), h('button', { class: 'back', onclick: back }, t('back')), extra)),
  );
}

function startMenu() {
  menuStep(startMenu, 'howPlay', [
    ['localGame', localSetup],
    ['phonesGame', () => openRoom(ctx, { online: true, role: 'player', create: true })],
    ['tvGame', () => openRoom(ctx, { online: true, role: 'display', create: true })],
  ], home, h('button', { class: 'link-btn', onclick: offlineMenu }, t('noInternet')));
}

function offlineMenu() {
  menuStep(offlineMenu, 'offline', [
    ['phonesGame', () => openRoom(ctx, { online: false, role: 'player', create: true })],
    ['tvGame', () => openRoom(ctx, { online: false, role: 'display', create: true })],
  ], startMenu);
}

function joinMenu() {
  menuStep(joinMenu, 'howJoin', [
    ['joinCode', () => joinOnlineScreen(ctx)],
    ['joinOffline', () => joinOfflineScreen(ctx)],
  ], home);
}

let candleOn = false; // the candle clock, for the next local game
function localSetup() {
  const picked = new Set<Suspect>();
  const draw = () =>
    app.replaceChildren(
      h('section', { class: 'setup' },
        langToggle(draw),
        h('h2', {}, `${t('players')} (${picked.size})`),
        h('div', { class: 'cards pick' },
          SUSPECTS.map((s) =>
            cardEl(s, images, () => (picked.has(s) ? picked.delete(s) : picked.add(s), draw()), picked.has(s) ? 'sel' : ''))),
        h('ul', { class: 'roster' }, [...picked].map((s) => h('li', { style: { color: COLORS[s] } }, nameOf(s)))),
        h('label', { class: 'opt', title: t('candleHint') }, h('input', { type: 'checkbox', checked: candleOn, onchange: (e: Event) => (candleOn = (e.target as HTMLInputElement).checked) }), t('candleClock'), h('small', {}, t('candleHint'))),
        h('div', { class: 'actions' },
          h('button', { class: 'primary', disabled: picked.size < 3 || undefined, onclick: () => play(new LocalSession([...picked])) }, t('start')),
          h('button', { onclick: home }, t('cancel')))),
    );
  draw();
}

function play(sess: LocalSession) {
  const timed = candleOn;
  app.replaceChildren(gameScreen(sess, images, home, { timer: () => timed }));
}

const linkCode = new URLSearchParams(location.search).get('room');
if (linkCode) void openRoom(ctx, { code: linkCode.toUpperCase(), online: true, role: 'player', create: false });
else home();
