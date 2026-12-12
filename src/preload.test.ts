import { describe, expect, it } from 'vitest';
import { ROOMS, SUSPECTS } from './game/data';
import { LINES, MODELS, POSES, SFX, SURFACES } from './preload';

// The warm-up lists name files by hand; they must match what's on disk, or files are fetched twice or not at all.
// Lazy globs: only the file names are read, nothing is loaded.
const files = { ...import.meta.glob('../public/models/*.glb'), ...import.meta.glob('../public/tex/*.webp'), ...import.meta.glob('../public/audio/**/*.mp3'), ...import.meta.glob('../public/art/*.webp') };
const names = (dir: string, ext: string) =>
  Object.keys(files).filter((f) => f.startsWith(`../public/${dir}/`) && f.endsWith(ext)).map((f) => f.slice(`../public/${dir}/`.length, -ext.length)).sort();

describe('preload lists', () => {
  it('cover every model, surface and sound effect', () => {
    expect([...MODELS].sort()).toEqual(names('models', '.glb'));
    expect(SURFACES.flatMap((t) => [t, `${t}-n`]).sort()).toEqual(names('tex', '.webp'));
    expect([...SFX].sort()).toEqual(names('audio/sfx', '.mp3'));
  });
  it('name poses and voice lines that exist', () => {
    const art = new Set(names('art', '.webp'));
    const voice = new Set(names('audio/voice', '.mp3'));
    for (const s of SUSPECTS) {
      for (const p of POSES) expect(art.has(`pose-${s}-${p}`), `pose-${s}-${p}`).toBe(true);
      for (const l of LINES) for (const lang of ['ar', 'en']) expect(voice.has(`${s}-${l}-${lang}`), `${s}-${l}-${lang}`).toBe(true);
    }
    expect(ROOMS.every((r) => SURFACES.includes(r))).toBe(true);
  });
});
