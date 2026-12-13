import { inRoom, type Event, type State } from './game/engine';
import type { Suspect } from './game/data';
import { getLang, t } from './i18n';
import { h } from './ui/dom';
import { asset } from './asset';

// Files live in public/audio: music/<track>.mp3, sfx/<name>.mp3, voice/<suspect>-<line>-<ar|en>.mp3.
type Track = 'menu' | 'game' | 'finale' | 'tension';
type Sfx = 'dice' | 'step' | 'door' | 'flip' | 'deal' | 'win' | 'lose' | 'tick' | 'turn' | 'note' | 'whoosh' | 'heartbeat' | 'reveal' | 'stamp' | 'gasp' | 'sting';
type Line = 'turn' | 'suggest' | 'show' | 'none' | 'accuse' | 'right' | 'wrong';

const url = (p: string) => asset(`audio/${p}.mp3`);
const prefs = { sound: localStorage.getItem('lugz:sound') !== 'off', music: localStorage.getItem('lugz:music') !== 'off' };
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
export function narrate(voiced: () => boolean) {
  let seen = -1;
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
          sfx('turn', 0.5);
          return v && say(s.players[s.turn].suspect, 'turn');
      }
    });
    if (v) music(s.phase === 'over' ? 'finale' : 'game');
  };
}

/** Sound, music and fullscreen toggles for a header. */
export function audioToggles() {
  const btn = (key: 'sound' | 'music', on: string, off: string) => {
    const b = h('button', { class: 'icon', 'aria-pressed': String(prefs[key]), title: key }, prefs[key] ? on : off);
    b.onclick = () => {
      prefs[key] = !prefs[key];
      localStorage.setItem(`lugz:${key}`, prefs[key] ? 'on' : 'off');
      b.textContent = prefs[key] ? on : off;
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
      onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}) }, '⛶');
  return h('span', { class: 'audio-toggles' }, btn('sound', '🔊', '🔇'), btn('music', '♫', '♪̸'), full);
}
