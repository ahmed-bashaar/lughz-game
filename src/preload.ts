import { ROOMS, SUSPECTS, type Suspect } from './game/data';
import { asset } from './asset';

// Asset loading, in three tiers:
//  1. What the menu shows (logo, UI art, fonts) loads normally, right away.
//  2. While the menu is up, idle time warms what the board needs: its code, models, surfaces, standees, cards, sound effects.
//  3. Once a game starts, what that game needs: poses and voices for the suspects in play, in the chosen language,
//     the scene art, and the rest of the music. Lines in the other language and absent suspects' stills are left to load if ever asked for.
// Warming only fetches, low priority and two at a time, so it never competes with what the screen is drawing.
// The service worker (public/sw.js) keeps every fetched file, so later visits and offline games start instantly.

export const MODELS = [
  'armchair', 'bench', 'bookcase', 'brazier', 'cabinet', 'chest', 'column', 'counter', 'desk', 'feasttray', 'floorseat', 'jar', 'kitchentable',
  'lantern', 'lectern', 'oven', 'palm', 'pomegranate', 'pottedplant', 'sack', 'sofa', 'spiceshelf', 'starfountain', 'storeshelf', 'sufra',
  'tierfountain', 'trapdoor', 'traytable', ...SUSPECTS,
];
export const SURFACES = [...ROOMS, 'hedge', 'plaster', 'rug-indigo', 'rug-majlis', 'rug-runner', 'rug-wine'];
export const SFX = ['deal', 'dice', 'fanfare', 'door', 'flip', 'gasp', 'heartbeat', 'lose', 'note', 'reveal', 'stamp', 'step', 'sting', 'tick', 'turn', 'whoosh', 'win', 'laugh', 'hmm', 'applause', 'pulse'];
export const POSES = ['sneak', 'innocent', 'secret', 'accuse', 'caught', 'defeated'];
export const LINES = ['turn', 'suggest', 'show', 'none', 'accuse', 'right', 'wrong'];

const queue: string[] = [];
const seen = new Set<string>();
let running = 0;

const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 3000 }) : setTimeout(f, 300));

function pump() {
  while (running < 2 && queue.length) {
    const url = queue.shift()!;
    running++;
    fetch(url, { priority: 'low' } as RequestInit)
      .then((r) => r.blob())
      .catch(() => {}) // a missing or offline file just loads later, on demand
      .finally(() => {
        running--;
        idle(pump);
      });
  }
}

/** Queue files (paths under the site root) to fetch in idle time, each once. */
export function warm(paths: string[]) {
  for (const p of paths) {
    const url = asset(p);
    if (seen.has(url)) continue;
    seen.add(url);
    queue.push(url);
  }
  idle(pump);
}

/** Tier 2: called once the menu is up. */
export function warmBoard() {
  idle(() => void import('./ui/board3d')); // the board's code (three.js), the biggest single file
  warm([
    ...MODELS.map((m) => `models/${m}.glb`),
    ...SURFACES.flatMap((t) => [`tex/${t}.webp`, `tex/${t}-n.webp`]),
    ...SUSPECTS.map((s) => `art/standee-${s}.webp`),
    ...SFX.map((s) => `audio/sfx/${s}.mp3`),
    'audio/music/game.mp3',
  ]);
}

/** Tier 3: called when a game starts, for its suspects and language. */
export function warmGame(suspects: Suspect[], lang: 'ar' | 'en') {
  warm([
    ...['intro', 'accuse', 'wrong'].map((e) => `art/event-${e}.webp`),
    ...suspects.flatMap((s) => POSES.map((p) => `art/pose-${s}-${p}.webp`)),
    ...SUSPECTS.flatMap((s) => ['nervous', 'cornered'].map((f) => `art/face-${s}-${f}.webp`)), // any suspect can be named
    'art/event-finale.webp',
    ...suspects.flatMap((s) => LINES.map((l) => `audio/voice/${s}-${l}-${lang}.mp3`)),
    'audio/music/tension.mp3',
    'audio/music/finale.mp3',
  ]);
}
