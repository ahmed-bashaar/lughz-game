// Press-and-hold: the accusation needs a deliberate hold, so a stray tap can never eliminate anyone.
import { h } from './dom';

/** Progress 0..1 from `frame(now)` while held; `onDone` fires once when it reaches 1. Releasing resets it. */
export function holdTimer(ms: number, onDone: () => void) {
  let start = -1;
  let fired = false;
  return {
    down(now: number) {
      if (start < 0) (start = now), (fired = false);
    },
    up() {
      start = -1;
    },
    frame(now: number) {
      if (start < 0) return 0;
      const p = Math.min((now - start) / ms, 1);
      if (p >= 1 && !fired) (fired = true), onDone();
      return p;
    },
  };
}

/** A button that fills while pressed (pointer, Enter or Space) and acts only once full. */
export function holdButton(label: string, ms: number, onDone: () => void, cls = '') {
  const timer = holdTimer(ms, onDone);
  const btn = h('button', { class: `hold ${cls}`, type: 'button' }, h('span', {}, label));
  let raf = 0;
  const loop = (now: number) => {
    const p = timer.frame(now);
    btn.style.setProperty('--p', String(p));
    raf = p > 0 && p < 1 ? requestAnimationFrame(loop) : 0;
  };
  const down = () => (timer.down(performance.now()), raf || (raf = requestAnimationFrame(loop)));
  const up = () => (timer.up(), cancelAnimationFrame(raf), (raf = 0), btn.style.setProperty('--p', '0'));
  btn.addEventListener('pointerdown', (e) => (btn.setPointerCapture?.(e.pointerId), down()));
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) btn.addEventListener(ev, up);
  btn.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), down()));
  btn.addEventListener('keyup', (e) => (e.key === 'Enter' || e.key === ' ') && up());
  btn.addEventListener('contextmenu', (e) => e.preventDefault()); // a long press on a phone must not open a menu
  return btn;
}
