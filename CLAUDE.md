# BioZero: Tokyo

The whole project is encrypted in `vault/`. Only the lock screen and the vault tool are readable.

## At the start of every session, before any other work

Run `node vault.mjs unlock` (use a 10-minute timeout). It opens a password window on the user's screen; tell them to look for it. Run it every session, even if `src/` already exists. If it fails or is cancelled, stop and do not work on the project.

Never ask for the password in chat. The user types it into the window.

## The password must never reach the repository

- Never write the password in any file, commit message, command, branch name or memory.
- Never commit `src/` or anything decrypted. `.gitignore` only allows the files listed there: do not loosen it and never use `git add -f`.

## Working

- Edit the app in `src/`. It is plain HTML, CSS and JavaScript with no build step. Load every image path through `asset()` (in `src/js/data.js`), or it will not work once encrypted.
- Serve the repo root: `python3 -m http.server 8765 --bind 127.0.0.1`. The locked app is at `/`, the unlocked working copy is at `/src/`.
- Before every commit run `node vault.mjs save`. It updates `vault/` and does not ask for the password again after `unlock`. Without it, changes in `src/` are not in the commit.
- Commit straight to `main`, no branches.
- When the work is finished, run `node vault.mjs lock`. It saves, checks every file, deletes `src/` and forgets the key. Commit `vault/` if it changed.
