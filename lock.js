// Asks for the password, decrypts the app in memory and starts it. Nothing decrypted is stored.
// The key is remembered in this browser (IndexedDB), so the password is only needed once. The password itself
// is never stored, and the browser does not let scripts read the key's bytes. Clearing the site's data forgets it.
import { SALT, deriveKey, open } from './crypto.js';

const page = location.pathname.endsWith('/tutorial.html') ? 'tutorial.html' : 'index.html';
const TYPES = { js: 'text/javascript', css: 'text/css', jpg: 'image/jpeg', png: 'image/png' };
const get = async name => {
  const r = await fetch(`vault/${name}`, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`Could not load vault/${name}`);
  return new Uint8Array(await r.arrayBuffer());
};
const store = (mode, fn) => new Promise((ok, no) => {
  const r = indexedDB.open('biozero-lock', 1); r.onerror = () => no(r.error);
  r.onupgradeneeded = () => r.result.createObjectStore('keys');
  r.onsuccess = () => { const tx = r.result.transaction('keys', mode), q = fn(tx.objectStore('keys')); tx.oncomplete = () => { r.result.close(); ok(q.result); }; tx.onerror = tx.onabort = () => { r.result.close(); no(tx.error); }; };
});
const text = bytes => new TextDecoder().decode(bytes);

async function start(key, manifest) {
  const files = JSON.parse(text(manifest)), read = async p => open(key, files[p].id, await get(files[p].id));
  const urls = {};
  await Promise.all(Object.keys(files).filter(p => /^(assets|js)\/|^[^/]+\.css$/.test(p)).map(async p => {
    urls[p] = URL.createObjectURL(new Blob([await read(p)], { type: TYPES[p.split('.').pop()] }));
  }));
  const html = text(await read(page)).replace(/(src|href)="([^"]+)"/g, (all, attr, p) => urls[p] ? `${attr}="${urls[p]}"` : all);
  window.FILES = urls;
  document.open(); document.write(html); document.close();
}

const form = document.querySelector('form'), input = form.querySelector('input'), button = form.querySelector('button'), note = document.querySelector('#note');
form.onsubmit = async e => {
  e.preventDefault(); button.disabled = true; note.textContent = 'Unlocking…';
  try {
    const m = await get('manifest'), key = await deriveKey(input.value, m.subarray(0, SALT));
    let manifest;
    try { manifest = await open(key, 'manifest', m.subarray(SALT)); } catch { note.textContent = 'Wrong password.'; input.select(); return; }
    await store('readwrite', s => s.put(key, 'key')).catch(() => {}); // not remembered if the browser blocks storage
    await start(key, manifest);
  } catch (err) { note.textContent = err.message; } finally { button.disabled = false; }
};
const saved = await store('readonly', s => s.get('key')).catch(() => null);
if (saved) {
  form.style.visibility = 'hidden'; // no flash of the password box
  try { const m = await get('manifest'); await start(saved, await open(saved, 'manifest', m.subarray(SALT))); } catch { form.style.visibility = ''; input.focus(); } // the password was changed: ask again
}
