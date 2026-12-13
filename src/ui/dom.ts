type Child = Node | string | null | undefined | false;

/** Tiny element builder: h('button', { class: 'x', onclick }, 'text'). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, unknown> = {},
  ...kids: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false || v === null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style' && typeof v === 'object')
      for (const [sk, sv] of Object.entries(v as Record<string, string>)) el.style.setProperty(sk.startsWith('--') ? sk : sk.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), sv);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids.flat()) if (c) el.append(c);
  return el;
}

const drawnWith = new WeakMap<Element, string>();
/** Replace el's children only when `key` differs from the one it was last drawn with; returns whether it redrew. */
export function redraw(el: Element, key: unknown, build: () => unknown[]): boolean {
  const k = JSON.stringify(key);
  if (drawnWith.get(el) === k) return false;
  drawnWith.set(el, k);
  el.replaceChildren(...build().flat().filter((c): c is Node | string => c instanceof Node || (typeof c === 'string' && c !== '')));
  return true;
}

/** Modal dialog; resolves with the value passed to `close`. */
export function modal<T>(build: (close: (v: T) => void) => Node, dismissable = true): Promise<T | undefined> {
  return new Promise((resolve) => {
    const back = h('div', { class: 'modal-back' });
    const done = (v?: T) => {
      back.remove();
      resolve(v);
    };
    if (dismissable) back.addEventListener('click', (e) => e.target === back && done());
    back.append(h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, build(done)));
    document.body.append(back);
    back.querySelector<HTMLElement>('button')?.focus();
  });
}
