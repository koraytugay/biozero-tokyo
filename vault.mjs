#!/usr/bin/env node
// node vault.mjs unlock   ask for the password, decrypt vault/ into src/
// node vault.mjs save     encrypt changes in src/ into vault/
// node vault.mjs lock     save, check every file, then delete src/ and forget the key
// The password is typed into a macOS window. It is never printed, stored or passed as an argument.
// unlock always asks. It keeps the key (not the password) in a private temporary file outside the project,
// so save and lock do not ask again until the project is locked.
// (--stdin reads it from standard input instead, for tests.)
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SALT, deriveKey, open, random, seal } from './crypto.js';

const root = import.meta.dirname, SRC = path.join(root, 'src'), VAULT = path.join(root, 'vault'), MANIFEST = path.join(VAULT, 'manifest');
const cmd = process.argv[2], stdin = process.argv.includes('--stdin');
const die = msg => { console.error(msg); process.exit(1); };
const sha = b => createHash('sha256').update(b).digest('hex');
const SESSION = path.join(os.tmpdir(), `biozero-tokyo-${sha(root).slice(0, 12)}.json`);
const vaultFile = id => new Uint8Array(fs.readFileSync(path.join(VAULT, id)));

function askPassword(message) {
  if (stdin) return fs.readFileSync(0, 'utf8').replace(/\r?\n$/, '');
  const script = `on run argv
    tell current application to activate
    return text returned of (display dialog (item 1 of argv) with title "BioZero: Tokyo" default answer "" with hidden answer buttons {"Cancel", "OK"} default button "OK" cancel button "Cancel")
  end run`;
  try { return execFileSync('osascript', ['-e', script, message], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).replace(/\n$/, ''); } catch { die('No password entered. Nothing was changed.'); }
}

// The leak check needs to recognise the password without knowing it: its length and 4 bytes of a keyed hash are enough.
const mark = (raw, bytes) => createHmac('sha256', raw).update(bytes).digest('hex').slice(0, 8);
async function remember(password, key) {
  const raw = Buffer.from(await crypto.subtle.exportKey('raw', key)), pw = Buffer.from(password);
  fs.rmSync(SESSION, { force: true });
  fs.writeFileSync(SESSION, JSON.stringify({ key: raw.toString('base64'), size: pw.length, mark: mark(raw, pw) }), { mode: 0o600, flag: 'wx' });
}
async function resume() { // the key from this session's unlock, if it still fits the vault
  try {
    const s = JSON.parse(fs.readFileSync(SESSION, 'utf8')), raw = Buffer.from(s.key, 'base64'), m = new Uint8Array(fs.readFileSync(MANIFEST));
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    const files = JSON.parse(new TextDecoder().decode(await open(key, 'manifest', m.subarray(SALT))));
    const leaks = data => { for (let i = 0; i + s.size <= data.length; i++) if (mark(raw, data.subarray(i, i + s.size)) === s.mark) return true; return false; };
    return { salt: m.slice(0, SALT), key, files, leaks };
  } catch { return null; }
}

async function login() { // asks; returns the key, the list of files and the leak check
  if (!fs.existsSync(MANIFEST)) {
    const password = askPassword('Choose a password for the new vault:');
    if (!password || (!stdin && askPassword('Type it again:') !== password)) die('The passwords are empty or do not match.');
    const salt = random(SALT);
    const key = await deriveKey(password, salt, true); await remember(password, key);
    return { salt, key, files: {}, leaks: data => data.includes(password) };
  }
  const m = new Uint8Array(fs.readFileSync(MANIFEST)), salt = m.slice(0, SALT);
  for (let i = 0; i < (stdin ? 1 : 3); i++) {
    const password = askPassword(i ? 'Wrong password. Try again:' : 'Password to unlock the project:'), key = await deriveKey(password, salt, true);
    let list; try { list = await open(key, 'manifest', m.subarray(SALT)); } catch { continue; }
    await remember(password, key);
    return { salt, key, files: JSON.parse(new TextDecoder().decode(list)), leaks: data => data.includes(password) };
  }
  die('Wrong password.');
}

const readFile = async ({ key, files }, p) => {
  const data = await open(key, files[p].id, vaultFile(files[p].id));
  if (sha(data) !== files[p].sha) die(`Damaged file in the vault: ${p}`);
  return data;
};
const sources = () => fs.readdirSync(SRC, { recursive: true, withFileTypes: true }).filter(f => f.name !== '.DS_Store' && !f.isDirectory())
  .map(f => { const full = path.join(f.parentPath, f.name); if (!f.isFile()) die(`Not a normal file: ${full}`); return path.relative(SRC, full).split(path.sep).join('/'); }).sort();

async function unlock() {
  const v = await login();
  if (fs.existsSync(SRC)) return console.log('Password correct. src/ is already unlocked; left as it is.');
  const tmp = `${SRC}.tmp`; fs.rmSync(tmp, { recursive: true, force: true });
  for (const p of Object.keys(v.files)) {
    const to = path.join(tmp, p); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, await readFile(v, p));
  }
  fs.renameSync(tmp, SRC);
  console.log(`Unlocked ${Object.keys(v.files).length} files into src/.`);
}

async function save() {
  if (!fs.existsSync(SRC)) die('src/ is not unlocked.');
  const v = await resume() || await login(), next = {}; let changed = 0;
  for (const f of fs.readdirSync(root, { withFileTypes: true })) { // these are public, so the password must not be in them
    if (f.isFile() && v.leaks(fs.readFileSync(path.join(root, f.name)))) die(`STOP: ${f.name} contains the password. Remove it first. Nothing was saved.`);
  }
  fs.mkdirSync(VAULT, { recursive: true });
  for (const p of sources()) {
    const data = new Uint8Array(fs.readFileSync(path.join(SRC, p))), old = v.files[p], hash = sha(data);
    next[p] = { id: old ? old.id : Buffer.from(random(12)).toString('hex'), sha: hash };
    if (old && old.sha === hash) continue; // unchanged files keep their bytes, so git stays small
    fs.writeFileSync(path.join(VAULT, next[p].id), await seal(v.key, next[p].id, data)); changed++;
  }
  if (!next['index.html']) die('src/index.html is missing. Nothing was removed.');
  const gone = Object.keys(v.files).filter(p => !next[p]);
  if (changed || gone.length) fs.writeFileSync(MANIFEST, Buffer.concat([v.salt, await seal(v.key, 'manifest', new TextEncoder().encode(JSON.stringify(next)))]));
  for (const p of gone) fs.rmSync(path.join(VAULT, v.files[p].id), { force: true });
  v.files = next;
  console.log(`Saved: ${changed} changed, ${gone.length} removed, ${Object.keys(next).length} files in the vault.`);
  return v;
}

async function lock() {
  const v = await save();
  for (const p of sources()) if (!v.files[p] || sha(await readFile(v, p)) !== sha(fs.readFileSync(path.join(SRC, p)))) die(`${p} does not match the vault. src/ was kept.`);
  fs.rmSync(SRC, { recursive: true }); fs.rmSync(SESSION, { force: true });
  console.log('Every file checked. src/ deleted; the project is locked.');
}

const run = { unlock, save, lock }[cmd];
if (!run) die('Use: node vault.mjs unlock | save | lock');
await run();
