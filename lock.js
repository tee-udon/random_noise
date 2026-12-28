/* The lock of an album. The Mac scrambles the photos with this file, and your friend's page opens them with the same one. AES, SHA-256, PBKDF2 and HKDF
   are the browser's own (Web Crypto). Only the order of the steps is made here:

     photos, places, dates, map  ->  one long row of bytes  ->  boxes of the same size  ->  AES-256-GCM with K, a random key for this album alone
     K  ->  AES-256-GCM with a second key, made of the secret in the link and the four words, which are stirred a million times

   Online are only the scrambled boxes and lock.json, with the locked K and the day the password ends. The secret comes after the # of the link, and
   browsers never send that part to anyone. */
import { WORDS } from './words.js';

export const BOX = 2 ** 21;                    // bytes in a box
const FORM = 1, ROUNDS = 1_000_000, TAG = 16;
export const SEALED = BOX + TAG;               // bytes of a scrambled box
const { subtle } = crypto, bytes = text => new TextEncoder().encode(text);

export const random = n => crypto.getRandomValues(new Uint8Array(n));
export const write64 = b => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
export const read64 = t => Uint8Array.from(atob(t.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));

/* ---- the password ---- */
/** Four words by chance: 2,048 to the power of 4 is 2 to the power of 44, about 18 trillion. */
export const fourWords = () => Array.from(crypto.getRandomValues(new Uint16Array(4)), n => WORDS[n % WORDS.length]);

/** Is one typo enough to turn a into b? One letter more, less or different, or two neighbors swapped. */
export function oneTypo(a, b) {
  if (a.length > b.length) [a, b] = [b, a];
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (b.length === a.length + 1) return a.slice(i) === b.slice(i + 1);
  return a.length === b.length && i < a.length && (a.slice(i + 1) === b.slice(i + 1) || a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

/** The words the way somebody types them: in capitals, with any signs in between, or with a typo. A word that can't be on the list becomes null. */
export function readWords(text) {
  return (text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z]+/g) || []).map(typed => {
    if (WORDS.includes(typed)) return typed;
    const meant = WORDS.filter(w => oneTypo(w, typed));
    return meant.length === 1 ? meant[0] : null;
  });
}

/* ---- the lock ---- */
/** The key that locks K. The words alone could be tried out one after the other, so each try is made slow. The secret of the link can't be guessed at all. */
async function outer(id, secret, words, salt, rounds) {
  const slow = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, await subtle.importKey('raw', bytes(words.join(' ')), 'PBKDF2', false, ['deriveBits']), 256);
  const both = new Uint8Array([...secret, ...new Uint8Array(slow)]);
  return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: bytes(`photo album ${id}`) }, await subtle.importKey('raw', both, 'HKDF', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/** What the lock says in the clear. It is sealed along with K: change one of these, such as the day it ends, and the lock doesn't open any more. */
const clear = (id, { form, rounds, boxes, ends }) => bytes(JSON.stringify([id, form, rounds, boxes, ends]));

/** Lock K. ends: when the password ends, in seconds since 1970. */
export async function lockUp(K, { id, secret, words, boxes, ends, rounds = ROUNDS }) {
  const lock = { form: FORM, rounds, boxes, ends }, salt = random(16), iv = random(12);
  const locked = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: clear(id, lock) }, await outer(id, secret, words, salt, rounds), K);
  return { ...lock, salt: write64(salt), iv: write64(iv), key: write64(new Uint8Array(locked)) };
}
/** Is this a lock that this page knows? */
export const fits = lock => lock?.form === FORM && lock.rounds >= 1e5 && lock.rounds <= 1e7 && lock.boxes >= 1 && lock.boxes <= 5000 && Number.isInteger(lock.boxes) && Number.isInteger(lock.ends) && [lock.salt, lock.iv, lock.key].every(t => typeof t === 'string');
/** Give back K, or null if the link or a word is wrong, or somebody changed the lock. */
export async function unlock(lock, { id, secret, words }) {
  try {
    return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: read64(lock.iv), additionalData: clear(id, lock) }, await outer(id, secret, words, read64(lock.salt), lock.rounds), read64(lock.key)));
  } catch { return null; }
}

/* ---- the boxes ---- */
export const boxKey = K => subtle.importKey('raw', K, 'AES-GCM', false, ['encrypt', 'decrypt']);
/** Every box has its own number for once (the nonce), and says which one of how many it is, and of which album. So none can be swapped, left out or taken from another album. */
const kind = (id, n, all) => { const iv = new Uint8Array(12); new DataView(iv.buffer).setUint32(8, n); return { name: 'AES-GCM', iv, additionalData: bytes(`${id} ${n} ${all}`) }; };
export const seal = async (key, id, n, all, data) => new Uint8Array(await subtle.encrypt(kind(id, n, all), key, data));
export const unseal = async (key, id, n, all, data) => new Uint8Array(await subtle.decrypt(kind(id, n, all), key, data));
