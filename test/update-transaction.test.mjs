import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {pathToFileURL} from 'node:url';
import {updatePlugin} from '../scripts/update.mjs';

function git(cwd, ...args) {
 return childProcess.execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', ...args],
  {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();
}

function fixture(t, partial = false) {
 const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'update-transaction-'));
 t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
 const origin = path.join(tmp, 'origin');
 const install = path.join(tmp, 'install');
 git(tmp, 'init', '-q', '-b', 'main', origin);
 fs.writeFileSync(path.join(origin, 'sample'), 'old\n');
 git(origin, 'add', '.');
 git(origin, 'commit', '-qm', 'base');
 git(origin, 'config', 'uploadpack.allowFilter', 'true');
 // Pin line endings in the clone's own config so a global core.autocrlf (Windows runners) cannot rewrite fixture bytes.
 git(tmp, 'clone', '-q', '--config', 'core.autocrlf=false', ...(partial ? ['--filter=blob:none'] : []), pathToFileURL(origin).href, install);
 const before = git(install, 'rev-parse', 'HEAD');
 fs.writeFileSync(path.join(origin, 'sample'), 'new\n');
 fs.writeFileSync(path.join(origin, 'addition'), 'added\n');
 git(origin, 'add', '.');
 git(origin, 'commit', '-qm', 'target');
 const target = git(origin, 'rev-parse', 'HEAD');
 function run(sha) {
  let output = '';
  updatePlugin(install, {LAZYNEON_OFFLINE: '0'}, {write: text => { output += text; }}, sha);
  return output;
 }
 function checkOld() {
  assert.equal(git(install, 'rev-parse', 'HEAD'), before);
  assert.equal(git(install, 'write-tree'), git(install, 'rev-parse', before + '^{tree}'));
  assert.equal(fs.readFileSync(path.join(install, 'sample'), 'utf8'), 'old\n');
  assert.equal(fs.existsSync(path.join(install, 'addition')), false);
  assert.equal(git(install, 'status', '--porcelain'), '');
 }
 return {tmp, origin, install, before, target, run, checkOld};
}

// Put a real competing operation precisely between the network request and its consumer.
function afterFetch(t, action) {
 const spawn = childProcess.spawnSync;
 childProcess.spawnSync = function(command, args, options) {
  const result = spawn(command, args, options);
  if (command === 'git' && args.includes('fetch') && result.status === 0) action();
  return result;
 };
 syncBuiltinESMExports();
 t.after(() => { childProcess.spawnSync = spawn; syncBuiltinESMExports(); });
}

test('branch ref lock leaves HEAD, index and checkout at the old commit', t => {
 const f = fixture(t);
 fs.writeFileSync(path.join(f.install, '.git/refs/heads/main.lock'), 'another writer');
 assert.throws(() => f.run(f.target), /lock ref/i);
 f.checkOld();
});

test('a missing partial-clone blob fails with a consistent old installation', t => {
 const f = fixture(t, true);
 afterFetch(t, () => {
  assert.match(git(f.install, 'rev-list', '--objects', '--missing=print', f.target), /^\?/m);
  fs.renameSync(f.origin, path.join(f.tmp, 'offline'));
 });
 assert.throws(() => f.run(f.target), /old commit|remains at|unchanged/i);
 f.checkOld();
});

test('the published tip belongs to this fetch even when a second fetch replaces FETCH_HEAD', t => {
 const f = fixture(t);
 const other = git(f.install, 'commit-tree', git(f.install, 'write-tree'), '-p', 'HEAD', '-m', 'other');
 git(f.install, 'update-ref', 'refs/heads/other', other);
 afterFetch(t, () => git(f.install, 'fetch', '.', 'refs/heads/other'));
 assert.throws(() => f.run(other), /not on origin\/main/);
 f.checkOld();
 assert.equal(git(f.install, 'for-each-ref', '--format=%(refname)', 'refs/lazyneon'), '');
});

test('changing branches at the original OID during fetch aborts apply', t => {
 const f = fixture(t);
 afterFetch(t, () => git(f.install, 'switch', '-c', 'other'));
 assert.throws(() => f.run(f.target), /branch|checkout changed/i);
 f.checkOld();
 assert.equal(git(f.install, 'symbolic-ref', 'HEAD'), 'refs/heads/other');
});

test('an annotated tag object cannot stand in for the reviewed commit', t => {
 const f = fixture(t);
 git(f.install, 'fetch', 'origin', 'main');
 git(f.install, 'tag', '-a', 'review', '-m', 'review', f.target);
 assert.throws(() => f.run(git(f.install, 'rev-parse', 'refs/tags/review')), /commit/i);
 f.checkOld();
 assert.match(f.run(f.target), /updated/);
 assert.equal(git(f.install, 'rev-parse', 'HEAD'), f.target);
});

test('preview and apply refuse a checkout with replacement objects', t => {
 const f = fixture(t);
 git(f.install, 'fetch', 'origin', 'main');
 git(f.install, 'replace', f.target, f.before);
 assert.throws(() => f.run(), /replace/i);
 assert.throws(() => f.run(f.target), /replace/i);
 f.checkOld();
});

test('an ahead-only preview reports the number of local commits', t => {
 const f = fixture(t);
 git(f.install, 'pull', '--ff-only', 'origin', 'main');
 git(f.install, 'commit', '--allow-empty', '-qm', 'local');
 assert.match(f.run(), /ahead.*1 commit/i);
});

test('a filesystem error after one new path is installed unwinds successful renames', t => {
 const f = fixture(t);
 const rename = fs.renameSync;
 let published = 0;
 fs.renameSync = (from, to) => {
  if (path.basename(path.dirname(from)) === 'worktree' && path.dirname(to) === f.install && ++published === 2) {
   throw Error('fixture write failure');
  }
  rename(from, to);
 };
 syncBuiltinESMExports();
 t.after(() => { fs.renameSync = rename; syncBuiltinESMExports(); });
 assert.throws(() => f.run(f.target), /remains at.*fixture write failure/);
 assert.equal(published, 2);
 f.checkOld();
});

test('directory transitions preserve an ignored sibling and refuse an ignored descendant', t => {
 const f = fixture(t);
 fs.unlinkSync(path.join(f.origin, 'sample'));
 fs.mkdirSync(path.join(f.origin, 'sample'));
 fs.writeFileSync(path.join(f.origin, 'sample/child'), 'child');
 git(f.origin, 'add', '-A');
 git(f.origin, 'commit', '-qm', 'replace file with directory');
 const directory = git(f.origin, 'rev-parse', 'HEAD');
 assert.match(f.run(directory), /updated/);
 fs.appendFileSync(path.join(f.install, '.git/info/exclude'), '\nsample/private\n');
 fs.writeFileSync(path.join(f.install, 'sample/private'), 'preserve');
 fs.rmSync(path.join(f.origin, 'sample'), {recursive: true});
 fs.writeFileSync(path.join(f.origin, 'sample'), 'file');
 git(f.origin, 'add', '-A');
 git(f.origin, 'commit', '-qm', 'replace directory with file');
 assert.throws(() => f.run(git(f.origin, 'rev-parse', 'HEAD')), /ignored local files/);
 assert.equal(git(f.install, 'rev-parse', 'HEAD'), directory);
 assert.equal(fs.readFileSync(path.join(f.install, 'sample/private'), 'utf8'), 'preserve');
 assert.equal(git(f.install, 'status', '--porcelain'), '');
});
