import './style.css';
import './fonts';
import { COLORS, SUSPECTS, type Suspect } from './game/data';
import { getLang, nameOf, setLang, t } from './i18n';
import { LocalSession } from './local';
import { cardEl, gameScreen } from './ui/game';
import { h } from './ui/dom';
import { loadImages } from './assets';
import { audioToggles, music } from './audio';
import { warmBoard } from './preload';
import { joinOfflineScreen, joinOnlineScreen, openRoom, savedGame } from './ui/net';
import { asset } from './asset';

const app = document.getElementById('app')!;
const images = loadImages(() => {});
if (!/[?&]room=/.test(location.search)) warmBoard(); // a phone joining by link may only be a TV's controller: the board fetches its own files if it is shown
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
const ctx = { app, images, home };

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
      h('div', { class: 'menu' },
        saved && h('button', { class: 'primary', onclick: () => openRoom(ctx, { ...saved, create: false }) }, `${t('rejoin')} · ${saved.code}`),
        h('button', { class: saved ? '' : 'primary', onclick: localSetup }, t('localGame')),
        h('h3', {}, t('online')),
        h('button', { onclick: () => openRoom(ctx, { online: true, role: 'player', create: true }) }, t('hostOnline')),
        h('button', { onclick: () => openRoom(ctx, { online: true, role: 'display', create: true }) }, t('hostTv')),
        h('button', { onclick: () => joinOnlineScreen(ctx) }, t('join')),
        h('h3', {}, t('offline')),
        h('button', { onclick: () => openRoom(ctx, { online: false, role: 'player', create: true }) }, t('hostOffline')),
        h('button', { onclick: () => openRoom(ctx, { online: false, role: 'display', create: true }) }, t('hostTv')),
        h('button', { onclick: () => joinOfflineScreen(ctx) }, t('joinOffline')))),
  );
}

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
        h('div', { class: 'actions' },
          h('button', { class: 'primary', disabled: picked.size < 2 || undefined, onclick: () => play(new LocalSession([...picked])) }, t('start')),
          h('button', { onclick: home }, t('cancel')))),
    );
  draw();
}

function play(sess: LocalSession) {
  app.replaceChildren(gameScreen(sess, images, home));
}

const linkCode = new URLSearchParams(location.search).get('room');
if (linkCode) void openRoom(ctx, { code: linkCode.toUpperCase(), online: true, role: 'player', create: false });
else home();
