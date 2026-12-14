import './style.css';
import './fonts';
import { COLORS, SUSPECTS, type Suspect } from './game/data';
import { getLang, nameOf, setLang, t, type Key } from './i18n';
import { LocalSession } from './local';
import { cardEl, gameScreen, portraitEl } from './ui/game';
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
  const picked = new Map<Suspect, 'human' | 'bot'>(); // tap: a player; again: a bot; again: nobody
  const tap = (s: Suspect) => {
    const was = picked.get(s);
    if (was === 'bot') picked.delete(s);
    else picked.set(s, was ? 'bot' : 'human');
    draw();
  };
  const names = new Map<Suspect, string>(); // what each player typed, kept while they change their mind about a character
  const cards = new Map<Suspect, HTMLElement>();
  const humans = () => [...picked.values()].filter((v) => v === 'human').length;
  const draw = () =>
    app.replaceChildren(
      h('section', { class: 'setup' },
        langToggle(draw),
        h('h2', {}, `${t('players')} (${picked.size})`),
        h('small', { class: 'hint' }, t('botHint')),
        h('div', { class: 'cards pick' },
          SUSPECTS.map((s) => {
            const el = cardEl(s, images, () => tap(s), picked.has(s) ? `sel ${picked.get(s)}` : '');
            // Every picked card says who plays it: the computer, or the name typed below.
            if (picked.get(s) === 'bot') el.dataset.tag = t('bot');
            else if (names.get(s)) el.dataset.tag = names.get(s)!;
            cards.set(s, el);
            return el;
          })),
        h('ul', { class: 'roster' }, [...picked].map(([s, v]) => h('li', { style: { color: COLORS[s], '--c': COLORS[s] } }, v === 'bot' ? h('label', { class: 'bot' }, portraitEl(images, s), h('b', {}, nameOf(s)), h('input', { value: `⚙ ${t('bot')}`, disabled: true }))
          : h('label', {}, portraitEl(images, s), h('b', {}, nameOf(s)), h('input', { maxlength: 16, autocomplete: 'off', placeholder: t('playerName'), value: names.get(s) ?? '',
              oninput: (e: Event) => {
                const v = (e.target as HTMLInputElement).value.trim();
                names.set(s, v);
                if (v) cards.get(s)!.dataset.tag = v;
                else delete cards.get(s)!.dataset.tag;
              } }))))),
        humans() > 0 && h('small', { class: 'hint' }, t('nameHint')),
        h('label', { class: 'opt', title: t('candleHint') }, h('input', { type: 'checkbox', checked: candleOn, onchange: (e: Event) => (candleOn = (e.target as HTMLInputElement).checked) }), t('candleClock'), h('small', {}, t('candleHint'))),
        h('div', { class: 'actions' },
          h('button', { class: 'primary', disabled: picked.size < 3 || !humans() || undefined, onclick: () => {
            const sess = new LocalSession([...picked.keys()]);
            for (const [s, v] of picked) if (v === 'human' && names.get(s)) sess.names[s] = names.get(s);
            sess.bots = new Set([...picked].filter(([, v]) => v === 'bot').map(([s]) => s));
            play(sess);
            sess.runBots();
          } }, t('start')),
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
