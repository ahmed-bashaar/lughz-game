import { keypair, randHex } from './net/crypto';

export type Identity = { id: string; name: string; sk: string; pk: string };

// ?as=<tag> gives a separate identity per tab, for testing on one machine.
const tag = new URLSearchParams(location.search).get('as') ?? '';
export const storageKey = (k: string) => `lughz:${tag}:${k}`;

export function identity(): Identity {
  const raw = localStorage.getItem(storageKey('me'));
  if (raw) return JSON.parse(raw);
  const me = { id: randHex().slice(0, 12), name: '', ...keypair() };
  localStorage.setItem(storageKey('me'), JSON.stringify(me));
  return me;
}
export function saveIdentity(me: Identity) {
  localStorage.setItem(storageKey('me'), JSON.stringify(me));
}

export const store = {
  get: (k: string) => localStorage.getItem(storageKey(k)),
  set: (k: string, v: string) => localStorage.setItem(storageKey(k), v),
};
