// Shared by the browser (lock.js) and the command line (vault.mjs).
// Key: PBKDF2-SHA256 from the password. Files: AES-256-GCM, stored as IV + ciphertext.
// The file's name in vault/ is authenticated too, so files cannot be swapped around.
const enc = new TextEncoder(), IV = 12;
export const SALT = 16;
export const random = n => crypto.getRandomValues(new Uint8Array(n));

export async function deriveKey(password, salt, extractable = false) {
  const raw = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 2_000_000 }, raw, { name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt']);
}
export async function seal(key, name, data) {
  const iv = random(IV), body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(name) }, key, data));
  const out = new Uint8Array(IV + body.length); out.set(iv); out.set(body, IV);
  return out;
}
export async function open(key, name, data) { // throws if the password is wrong or the file was changed
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, IV), additionalData: enc.encode(name) }, key, data.subarray(IV)));
}
