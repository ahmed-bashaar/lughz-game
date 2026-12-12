import './style.css';
import { COLORS, SUSPECTS, type Suspect } from './game/data';
import { fullName, getLang, setLang, t } from './i18n';
import { LocalSession } from './local';
import { cardEl, gameScreen } from './ui/game';
import { h } from './ui/dom';
import { loadImages } from './assets';

const app = document.getElementById('app')!;
const images = loadImages(() => {});

const langToggle = (redraw: () => void) =>
  h('button', { class: 'lang', onclick: () => (setLang(getLang() === 'ar' ? 'en' : 'ar'), redraw()) }, getLang() === 'ar' ? 'English' : 'العربية');

function home() {
  app.replaceChildren(
    h('section', { class: 'home' },
      langToggle(home),
      h('h1', {}, t('title')),
      h('p', { class: 'tagline' }, t('tagline')),
      h('div', { class: 'menu' },
        h('button', { class: 'primary', onclick: localSetup }, t('localGame')),
        h('button', { disabled: true }, t('hostOnline')),
        h('button', { disabled: true }, t('join')))),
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
        h('ul', { class: 'roster' }, [...picked].map((s) => h('li', { style: { color: COLORS[s] } }, fullName(s)))),
        h('div', { class: 'actions' },
          h('button', { class: 'primary', disabled: picked.size < 2 || undefined, onclick: () => play(new LocalSession([...picked])) }, t('start')),
          h('button', { onclick: home }, t('cancel')))),
    );
  draw();
}

function play(sess: LocalSession) {
  app.replaceChildren(gameScreen(sess, images, home));
}

home();
