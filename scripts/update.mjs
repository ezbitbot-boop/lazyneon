#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { isMainModule } from './is-main.mjs';
import { samePath } from './same-path.mjs';
import { settings } from './settings.mjs';

import {acquireUpdateLock} from './update-lock.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DAY = 24 * 60 * 60 * 1000;
const FULL_SHA = /^[0-9a-f]{40}$/;
function git(dir, args, deadline = Infinity) {
 const remaining=deadline-Date.now();
 if(remaining<=0) throw Error('Session update budget exhausted');
 const r = spawnSync('git', ['-C', dir, ...args], {
  encoding: 'utf8', timeout: Math.min(5000,remaining),
  env: {...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0'},
 });
 if (r.error || r.signal || r.status !== 0) throw Error(r.error?.message || r.stderr?.trim() || 'git failed');
 return r.stdout.trim();
}
function isAncestor(dir, older, newer) {
 const r = spawnSync('git', ['-C', dir, 'merge-base', '--is-ancestor', older, newer], {encoding: 'utf8', timeout: 5000, env: {...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0'}});
 if (r.error || r.signal || (r.status !== 0 && r.status !== 1)) throw Error(r.error?.message || r.stderr?.trim() || 'git merge-base failed');
 return r.status === 0;
}
function checkout(dir, deadline) {
 const top=git(dir,['rev-parse','--show-toplevel'],deadline);
 if(!samePath(top,dir)) throw Error('Update requires plugin root to equal Git top-level');
 if (git(dir, ['symbolic-ref', '--short', 'HEAD'],deadline) !== 'main') throw Error('Update requires branch main');
 git(dir, ['remote', 'get-url', 'origin'],deadline);
 return git(dir, ['rev-parse', 'HEAD'],deadline);
}
function fetchHead(dir, deadline) {
 git(dir, ['fetch', '--no-tags', '--no-recurse-submodules', 'origin', 'refs/heads/main'],deadline);
 return git(dir, ['rev-parse', 'FETCH_HEAD'],deadline);
}
// --no-overwrite-ignore: the clean check does not see ignored files, so a
// fast-forward must never replace an ignored local file (e.g. config/issuer.json).
function fastForward(dir, after, deadline) {
 try { git(dir, ['merge', '--ff-only', '--no-overwrite-ignore', after], deadline); }
 catch (error) {
  if (/would be overwritten|untracked working tree files/i.test(error.message)) throw Error(`Update would overwrite ignored local files; move them aside and retry:\n${error.message}`);
  throw error;
 }
}
function clean(dir, deadline) {
 if (git(dir, ['status', '--porcelain', '--untracked-files=all'],deadline)) throw Error('Local changes present; commit or remove them before updating');
}
// POSIX single quoting also protects spaces, apostrophes and shell expansions.
const shellQuote = path => process.platform === 'win32' ? `"${path.replaceAll('"', '')}"` : `'${path.replaceAll("'", "'\\''")}'`;
export function updateCommand(dir = root, target) {
 return `node ${shellQuote(join(dir, 'bin', 'lazyneon'))} update${target ? ` --to ${target}` : ''}`;
}
// Two steps so that installed code only moves to a commit a person reviewed:
// without a target this previews origin/main and changes nothing; `--to <full sha>`
// fast-forwards to exactly that commit, which must still be published on origin/main.
export function updatePlugin(dir = root, env = process.env, out = process.stdout, target) {
 if (settings(env, dir).offline) throw Error('offline mode (LAZYNEON_OFFLINE=1 or "offline": true in config/local.json): update disabled');
 if (target !== undefined && !FULL_SHA.test(target)) throw Error('--to needs the full 40-character commit SHA printed by `lazyneon update`');
 const before = checkout(dir);
 clean(dir);
 const published = fetchHead(dir);
 if (target === undefined) {
  const log = git(dir, ['log', '--format=%h %s', `${before}..${published}`]);
  if (!log) { out.write(`LazyNeon is up to date (${before.slice(0,7)})\n`); return; }
  out.write(`LazyNeon changelog ${before.slice(0,7)} → ${published.slice(0,7)}\n${log}\n`);
  // A diverged HEAD cannot fast-forward, so an apply command would only fail.
  if (!isAncestor(dir, before, published)) { out.write(`Cannot apply: local commits differ from origin/main, so ${before.slice(0,7)} does not fast-forward to ${published.slice(0,7)}. Nothing changed.\n`); return; }
  // An endpoint diff also shows changes that exist only in merge commits, which `log -p` omits;
  // external diff helpers and textconv filters could hide the patch.
  out.write(`Nothing changed. Review everything that would change:\n  git -C ${shellQuote(dir)} diff --no-ext-diff --no-textconv ${before} ${published}\nThen apply exactly this commit:\n  ${updateCommand(dir, published)}\n`);
  return;
 }
 if (!isAncestor(dir, target, published)) throw Error(`${target.slice(0,7)} is not on origin/main (${published.slice(0,7)}); run \`lazyneon update\` again and review the new target`);
 if (isAncestor(dir, target, before)) { out.write(target === before ? `LazyNeon is already at ${target.slice(0,7)}; nothing changed\n` : `LazyNeon is already past ${target.slice(0,7)} (at ${before.slice(0,7)}); nothing changed\n`); return; }
 if (!isAncestor(dir, before, target)) throw Error(`${target.slice(0,7)} does not fast-forward from ${before.slice(0,7)}; local commits differ`);
 // Recheck after the network operation; never stash, reset, rebase or force.
 clean(dir);
 if (git(dir, ['rev-parse', 'HEAD']) !== before) throw Error('HEAD changed during update; retry');
 fastForward(dir, target);
 out.write(`LazyNeon updated ${before.slice(0,7)}..${target.slice(0,7)}\n`);
}

// Notify only: the return value is injected into SessionStart; installed code never changes here.
export function autoUpdate(dir = root, env = process.env) {
 const switches = settings(env, dir);
 if (switches.offline || !switches.updateCheck) return;
 let release;
 const deadline=Date.now()+12000;
 try {
  const before = checkout(dir,deadline);
  const state = join(git(dir, ['rev-parse', '--absolute-git-dir'],deadline), 'lazyneon-last-update-check');
  // Exclusive lock prevents simultaneous SessionStart processes from double checking.
  release=acquireUpdateLock(`${state}.lock`);
  if(!release) return;
  try {
   const timestamp = Number(readFileSync(state, 'utf8'));
   if (Number.isFinite(timestamp) && Date.now() - timestamp < DAY) return;
  } catch {}
  // If we cannot record the throttle, do not make an unthrottled network request.
  writeFileSync(state, String(Date.now()));
  const after = fetchHead(dir,deadline);
  const count = git(dir, ['rev-list', '--count', `${before}..${after}`],deadline);
  if (count === '0') return;
  return `LazyNeon update available: ${before.slice(0,7)} → ${after.slice(0,7)} (${count} commits). Run: ${updateCommand(dir)}`;
 } catch { /* A failed check must not prevent a session from starting. */ }
 finally { release?.(); }
}
if (isMainModule(import.meta.url)) {
 const args = process.argv.slice(2);
 const usage = 'Usage: lazyneon update            (preview, changes nothing)\n       lazyneon update --to <sha>   (apply the reviewed commit)';
 if (!(args.length === 0 || (args.length === 2 && args[0] === '--to'))) { console.error(usage); process.exit(2); }
 try { updatePlugin(root, process.env, process.stdout, args[1]); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
