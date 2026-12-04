// Run checkout (including lazy blob fetches and filters) outside the install.
// Publish with reversible renames, then compare-and-swap main as the last write.
import {
 closeSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync,
 openSync, readdirSync, renameSync, rmSync, unlinkSync,
} from 'node:fs';
import {basename, dirname, join, posix} from 'node:path';

function changedRoots(dir, paths) {
 const roots = new Set();
 for (const path of paths.split('\0').filter(Boolean)) {
  let root = '';
  for (const part of path.split('/')) {
   root = posix.join(root, part);
   if (!lstatSync(join(dir, root), {throwIfNoEntry: false})?.isDirectory()) break;
  }
  roots.add(root);
 }
 // A file replacing a directory (or the reverse) moves as a single entry.
 return [...roots].filter(root => {
  let parent = posix.dirname(root);
  while (parent !== '.' && !roots.has(parent)) parent = posix.dirname(parent);
  return parent === '.';
 });
}

function actualEntry(file) {
 // On case-insensitive volumes both spellings of a case-only rename resolve.
 return lstatSync(file, {throwIfNoEntry: false}) && readdirSync(dirname(file)).includes(basename(file));
}

export function applyCommit(dir, before, target, git, checkout, clean) {
 const index = git(dir, ['rev-parse', '--path-format=absolute', '--git-path', 'index']);
 const lock = index + '.lock';
 closeSync(openSync(lock, 'wx'));
 let scratch;
 let keepBackup = false;
 try {
  if (checkout(dir) !== before) throw Error('Checkout changed during update; retry');
  clean(dir);
  scratch = mkdtempSync(join(dirname(index), 'lazyneon-apply-'));
  const stage = join(scratch, 'worktree');
  const nextIndex = join(scratch, 'index');
  mkdirSync(stage);
  copyFileSync(index, nextIndex);
  const active = readdirSync(git(dir, ['rev-parse', '--absolute-git-dir'])).find(name =>
   ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer'].includes(name));
  if (active) throw Error(`Finish the Git operation (${active}) before updating`);
  const paths = git(dir, ['diff-tree', '-r', '--no-renames', '--name-only', '--no-commit-id', '-z', before, target]);
  const roots = changedRoots(dir, paths);
  // Git omits ignored files from status. Check for local entries under the
  // exact paths we will move, including nested repositories and symlinks.
  const insensitive = git(dir, ['config', '--bool', '--default=false', '--get', 'core.ignoreCase']) === 'true';
  const key = name => insensitive ? name.normalize('NFC').toLowerCase() : name;
  const moving = new Set(roots.map(key));
  function willMove(file) {
   for (let p = key(file.replace(/\/$/, '')); p !== '.'; p = posix.dirname(p)) {
    if (moving.has(p)) return true;
   }
   return false;
  }
  for (const file of git(dir, ['ls-files', '--others', '-z']).split('\0').filter(Boolean)) {
   if (willMove(file)) throw Error(`Update would overwrite ignored local files; move aside ${file} and retry`);
  }
  for (const entry of git(dir, ['ls-files', '--stage', '-z']).split('\0')) {
   if (!entry.startsWith('160000 ')) continue;
   const name = entry.slice(entry.indexOf('\t') + 1);
   const file = join(dir, name);
   if (willMove(name) && lstatSync(file, {throwIfNoEntry: false})?.isDirectory() && readdirSync(file).length) throw Error(`Update would replace a populated submodule: ${name}`);
  }

  const candidate = args => git(dir, args, Infinity, {GIT_INDEX_FILE: nextIndex});
  const staged = args => git(dir, args, Infinity, {GIT_INDEX_FILE: nextIndex, GIT_WORK_TREE: stage});
  try {
   candidate(['read-tree', '-n', '-m', '-u', before, target]);
   staged(['read-tree', '-m', '-i', before, target]);
   staged(['checkout-index', '--all']);
   if (staged(['write-tree']) !== git(dir, ['rev-parse', target + '^{tree}'])) throw Error('Index differs from reviewed tree');
  } catch (error) {
   throw Error(`Checkout failed; installation remains at ${before}: ${error.message}`);
  }

  if (checkout(dir) !== before) throw Error('Checkout changed during update; retry');
  clean(dir);
  const undo = [];
  let refAttempted = false;
  function move(from, to) {
   renameSync(from, to);
   undo.push([to, from]);
  }
  try {
   for (const [i, name] of roots.entries()) {
    const old = join(dir, name);
    if (actualEntry(old)) move(old, join(scratch, `old-${i}`));
   }
   for (const name of roots) {
    const next = join(stage, name);
    if (!actualEntry(next)) continue;
    const live = join(dir, name);
    if (lstatSync(live, {throwIfNoEntry: false})) throw Error(`Path already exists during checkout: ${name}`);
    move(next, live);
   }
   // Refresh the candidate's stat cache against the real checkout before
   // exposing it. Check tracked bytes, mode changes and newly unignored files.
   candidate(['update-index', '--really-refresh']);
   candidate(['diff-files', '--quiet', '--']);
   if (candidate(['ls-files', '--others', '--exclude-standard'])) throw Error('Update would leave untracked files');
   const oldIndex = join(scratch, 'old-index');
   copyFileSync(index, oldIndex);
   renameSync(nextIndex, index);
   undo.push([oldIndex, index]);
   refAttempted = true;
   git(dir, ['update-ref', '-m', 'lazyneon update', 'refs/heads/main', target, before]);
  } catch (error) {
   // An interrupted ref command may already have published the candidate.
   keepBackup = true;
   if (!refAttempted || git(dir, ['rev-parse', 'refs/heads/main']) !== target) {
    try {
     for (const [from, to] of undo.reverse()) renameSync(from, to);
     if (checkout(dir) !== before) throw Error('Original branch or HEAD changed');
     clean(dir);
     keepBackup = false;
    } catch (recovery) {
     throw Error(`${error.message}\nRecovery failed: ${recovery.message}. Backups retained in ${scratch}`);
    }
    throw Error(`Update failed; installation remains at ${before}: ${error.message}`);
   }
  }
  if (checkout(dir) !== target) throw Error('Installed HEAD differs from reviewed commit');
  clean(dir);
  keepBackup = false;
 } finally {
  try { if (scratch && !keepBackup) rmSync(scratch, {recursive: true, force: true}); }
  finally { unlinkSync(lock); }
 }
}
