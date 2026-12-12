import { ROOMS, SUSPECTS, WEAPONS } from './game/data';
import type { Images } from './ui/board';
import { asset } from './asset';

// Art lives in public/art/<kind>-<id>.webp. Missing files fall back to drawn shapes.
export function loadImages(onLoad: () => void): Images {
  const out: Images = {};
  const add = (key: string) => {
    const img = new Image();
    img.onload = onLoad;
    img.src = asset(`art/${key}.webp`);
    out[key] = img;
  };
  SUSPECTS.forEach((s) => add(`suspect-${s}`));
  SUSPECTS.forEach((s) => add(`standee-${s}`));
  WEAPONS.forEach((w) => add(`weapon-${w}`));
  ROOMS.forEach((r) => add(`room-${r}`));
  return out;
}
