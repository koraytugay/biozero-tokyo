// Asks for the password, decrypts the app in memory and starts it. Nothing decrypted is stored.
import { SALT, deriveKey, open } from './crypto.js';

const page = location.pathname.endsWith('/tutorial.html') ? 'tutorial.html' : 'index.html';
const TYPES = { js: 'text/javascript', css: 'text/css', jpg: 'image/jpeg', png: 'image/png' };
const get = async name => {
  const r = await fetch(`vault/${name}`, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`Could not load vault/${name}`);
  return new Uint8Array(await r.arrayBuffer());
};
const text = bytes => new TextDecoder().decode(bytes);

async function start(key, manifest) {
  const files = JSON.parse(text(manifest)), read = async p => open(key, files[p].id, await get(files[p].id));
  const urls = {};
  await Promise.all(Object.keys(files).filter(p => /^(assets|js)\/|^[^/]+\.css$/.test(p)).map(async p => {
    urls[p] = URL.createObjectURL(new Blob([await read(p)], { type: TYPES[p.split('.').pop()] }));
  }));
  const html = text(await read(page)).replace(/(src|href)="([^"]+)"/g, (all, attr, p) => urls[p] ? `${attr}="${urls[p]}"` : all);
  window.FILES = urls;
  window.vaultKey = key; // lets the tutorial window open without asking again
  document.open(); document.write(html); document.close();
}

const form = document.querySelector('form'), input = form.querySelector('input'), button = form.querySelector('button'), note = document.querySelector('#note');
form.onsubmit = async e => {
  e.preventDefault(); button.disabled = true; note.textContent = 'Unlocking…';
  try {
    const m = await get('manifest'), key = await deriveKey(input.value, m.subarray(0, SALT));
    let manifest;
    try { manifest = await open(key, 'manifest', m.subarray(SALT)); } catch { note.textContent = 'Wrong password.'; input.select(); return; }
    await start(key, manifest);
  } catch (err) { note.textContent = err.message; } finally { button.disabled = false; }
};
try {
  const key = window.opener && window.opener.vaultKey;
  if (key) { const m = await get('manifest'); await start(key, await open(key, 'manifest', m.subarray(SALT))); }
} catch { /* opened from somewhere else: ask */ }
