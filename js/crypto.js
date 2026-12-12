// Sign-in: each login has its own encrypted file in data/u/, named from a hash of the username
// and unlocked with a key derived from username + password. The password is never stored.
import { kvGet, kvSet, db } from './db.js';

const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const norm = (u) => u.trim().toLowerCase();

async function fileId(user) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`rigcheck:${norm(user)}`));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
}

async function fetchBundle(user) {
  const r = await fetch(`data/u/${await fileId(user)}.enc`, { cache: 'no-cache' });
  if (r.status === 404) throw new Error('bad-login');      // unknown user: same message as a wrong password
  if (!r.ok) throw new Error('offline');
  try { return await r.json(); } catch (e) { throw new Error('bad-login'); }
}

async function deriveKey(user, pass, b) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${norm(user)}:${pass}`), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(b.salt), iterations: b.iter },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}

async function open(key, b) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(b.iv) }, key, b64(b.data));
  const stream = new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text());
}

/** Reopen with the key saved on this device ("keep me signed in"). */
export async function unlockSaved() {
  const key = await kvGet('dataKey', null); const user = await kvGet('dataUser', null);
  if (!key || !user) return null;
  try { return await open(key, await fetchBundle(user)); } catch (e) {
    // forget the key only if the login was removed or the password changed — not when offline
    if (e.message === 'bad-login' || e.name === 'OperationError') await signOut();
    return null;
  }
}

/** Unlock with typed credentials. Throws 'bad-login' or 'offline'. */
export async function unlock(user, pass, remember) {
  let b;
  try { b = await fetchBundle(user); } catch (e) { throw new Error(e.message === 'bad-login' ? 'bad-login' : 'offline'); }
  const key = await deriveKey(user, pass, b);
  let data;
  try { data = await open(key, b); } catch (e) { throw new Error('bad-login'); }
  await kvSet('user', user.trim());
  if (remember) { await kvSet('dataKey', key); await kvSet('dataUser', norm(user)); }
  return data;
}

export async function signOut() { await db.del('kv', 'dataKey'); await db.del('kv', 'dataUser'); }
