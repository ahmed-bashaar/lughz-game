import { inRoom, type Event, type State } from './game/engine';
import type { Suspect } from './game/data';
import { getLang, t } from './i18n';
import { h } from './ui/dom';
import { asset } from './asset';
import { heat } from './ui/heat';

// Files live in public/audio: music/<track>.mp3, sfx/<name>.mp3, voice/<suspect>-<line>-<ar|en>.mp3.
type Track = 'menu' | 'game' | 'finale' | 'tension';
type Sfx = 'dice' | 'step' | 'door' | 'flip' | 'deal' | 'win' | 'lose' | 'tick' | 'turn' | 'note' | 'whoosh' | 'heartbeat' | 'reveal' | 'stamp' | 'gasp' | 'sting' | 'fanfare' | 'laugh' | 'hmm' | 'applause';
type Line = 'turn' | 'suggest' | 'show' | 'none' | 'accuse' | 'right' | 'wrong';

const url = (p: string) => asset(`audio/${p}.mp3`);
const prefs = { sound: localStorage.getItem('lughz:sound') !== 'off', music: localStorage.getItem('lughz:music') !== 'off' };
const MUSIC_VOL = 0.35;

let unlocked = false;
let want: Track | null = null;
let mood = false; // staged scenes hold the tension track over whatever the game wants
let playing: { track: Track; el: HTMLAudioElement } | null = null;
const voices: string[] = [];
let speaking: HTMLAudioElement | null = null;

// Browsers block audio until the first tap or key press.
const unlock = () => {
  unlocked = true;
  music(want);
};
addEventListener('pointerdown', unlock, { once: true });
addEventListener('keydown', unlock, { once: true });

function fade(el: HTMLAudioElement, to: number, then?: () => void) {
  const step = (to - el.volume) / 20;
  let n = 0;
  const id = setInterval(() => {
    el.volume = Math.min(1, Math.max(0, el.volume + step));
    if (++n >= 20) clearInterval(id), then?.();
  }, 40);
}

export function music(track: Track | null) {
  want = track;
  syncLayer();
  if (!unlocked) return;
  const next = prefs.music ? (mood && track ? 'tension' : track) : null;
  if (playing?.track === next) return;
  if (playing) {
    const old = playing.el;
    fade(old, 0, () => old.pause());
    playing = null;
  }
  if (!next) return;
  const el = new Audio(url(`music/${next}`));
  el.loop = next !== 'finale';
  el.volume = 0;
  void el.play().catch(() => {});
  fade(el, speaking ? MUSIC_VOL / 3 : MUSIC_VOL);
  playing = { track: next, el };
}

// A ticking layer under the game track, louder as the case heats up (ui/heat.ts). Unpitched, so it sits under any music.
let hot = 0;
let layer: { el: HTMLAudioElement; vol: number } | undefined;
function syncLayer() {
  const vol = unlocked && prefs.music && want === 'game' ? [0, 0.14, 0.26][hot] : 0;
  if (vol === (layer?.vol ?? 0)) return;
  if (!vol) {
    const old = layer!.el;
    layer = undefined;
    return fade(old, 0, () => old.pause());
  }
  if (!layer) {
    const el = new Audio(url('sfx/pulse'));
    el.loop = true;
    el.volume = 0;
    void el.play().catch(() => {});
    layer = { el, vol };
  }
  layer.vol = vol;
  fade(layer.el, vol);
}

/** The room holds its breath: the music drops out for `ms` (at least a second), then returns. */
export function hush(ms: number) {
  const el = playing?.el;
  if (!el) return;
  fade(el, 0);
  setTimeout(() => playing?.el === el && fade(el, speaking ? MUSIC_VOL / 3 : MUSIC_VOL), ms);
}

/** Suspense music under suggestions and accusations, back to the game track after. */
export function tension(on: boolean) {
  mood = on;
  music(want);
}

export function sfx(name: Sfx, vol = 0.8, loop = false) {
  if (!prefs.sound || !unlocked) return;
  const el = new Audio(url(`sfx/${name}`));
  el.volume = vol;
  el.loop = loop;
  void el.play().catch(() => {});
  return el;
}

/** Character lines play one after another, with the music ducked under them. */
export function say(who: Suspect, line: Line) {
  if (!prefs.sound || !unlocked) return;
  voices.push(url(`voice/${who}-${line}-${getLang() === 'ar' ? 'ar' : 'en'}`));
  if (!speaking) nextVoice();
}
function nextVoice() {
  const src = voices.shift();
  if (!src) {
    speaking = null;
    if (playing) fade(playing.el, MUSIC_VOL);
    return;
  }
  if (playing && !speaking) fade(playing.el, MUSIC_VOL / 3);
  speaking = new Audio(src);
  speaking.onended = speaking.onerror = () => nextVoice();
  void speaking.play().catch(() => nextVoice());
}

/** Plays sounds for new log events. `voiced` is false on phones that share a TV, so lines aren't heard twice. */
/** `settle` resolves once the scenes staged for a state have played: the next player's call waits for it. */
export function narrate(voiced: () => boolean, settle: (s: State) => Promise<void> = () => Promise.resolve()) {
  let seen = -1;
  let turns = 0; // only the latest turn's call is made
  return (s: State) => {
    if (seen < 0 || seen > s.log.length) seen = s.log.length; // don't replay history on join
    const fresh = s.log.slice(seen);
    seen = s.log.length;
    const v = voiced();
    const who = (e: Event) => s.players[(e as { p: number }).p].suspect;
    fresh.forEach((e, i) => {
      switch (e.t) {
        case 'roll': return sfx('dice');
        case 'move': return sfx(inRoom(e.to) ? 'door' : 'step', 0.6);
        case 'passage': return sfx('whoosh');
        case 'suggest': return v && say(who(e), 'suggest'); // the staged scene plays the sting
        case 'pass': return v && say(who(e), 'none');
        case 'show': sfx('flip'); return v && say(who(e), 'show');
        case 'accuse': return v && say(who(e), 'accuse'); // the verdict scene plays its own reveal
        case 'end':
          if (i !== fresh.length - 1 || s.phase === 'over') return;
          {
            // After a wrong accusation the turn passes at once: hold the call until its verdict has played.
            const n = ++turns;
            void settle(s).then(() => n === turns && (sfx('turn', 0.5), v && say(s.players[s.turn].suspect, 'turn')));
          }
          return;
      }
    });
    if (v) (hot = s.phase === 'over' ? 0 : heat(s)), music(s.phase === 'over' ? 'finale' : 'game');
  };
}

/** Sound, music and fullscreen toggles for a header. */
/** Line icons drawn in the button's own colour, so every toggle matches whatever font or platform shows it. */
const svg = (d: string) => `<svg viewBox="0 0 24 24" width="1.15em" height="1.15em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const SPEAKER = '<path d="M3 9h4l5-4v14l-5-4H3z"/>', NOTE = '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>';
const ICON = {
  sound: [svg(SPEAKER + '<path d="M16 8.5a5 5 0 0 1 0 7M19 5.5a9 9 0 0 1 0 13"/>'), svg(SPEAKER + '<path d="M16 9l6 6M22 9l-6 6"/>')],
  music: [svg(NOTE), svg(NOTE + '<path d="M3 3l18 18"/>')],
};

export function audioToggles() {
  const btn = (key: 'sound' | 'music') => {
    const b = h('button', { class: 'icon', 'aria-pressed': String(prefs[key]), title: t(key), 'aria-label': t(key) });
    b.innerHTML = ICON[key][prefs[key] ? 0 : 1];
    b.onclick = () => {
      prefs[key] = !prefs[key];
      localStorage.setItem(`lughz:${key}`, prefs[key] ? 'on' : 'off');
      b.innerHTML = ICON[key][prefs[key] ? 0 : 1];
      b.setAttribute('aria-pressed', String(prefs[key]));
      if (key === 'music') {
        const w = want;
        music(null), music(w);
      } else if (!prefs.sound) voices.length = 0, speaking?.pause(), nextVoice();
    };
    return b;
  };
  // Fullscreen sits with them; hidden where the browser can't (iPhone Safari, or already an installed app)
  const full = document.fullscreenEnabled && !matchMedia('(display-mode: standalone)').matches &&
    h('button', { class: 'icon', title: t('fullscreen'), 'aria-label': t('fullscreen'),
      onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}) });
  if (full) full.innerHTML = svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>');
  return h('span', { class: 'audio-toggles' }, btn('sound'), btn('music'), full);
}
