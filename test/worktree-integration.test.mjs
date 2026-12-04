import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Run the documented final-checkout command with an untracked input in the owner's checkout.
test('the final integration check cannot pass on an owner-only file', t => {
 const guide = fs.readFileSync(new URL('../skills/git-master/SKILL.md', import.meta.url), 'utf8');
 const command = guide.match(/^`(git worktree add --detach <verify-path> <integrated-commit>)`/m);
 assert.ok(command, 'provide a clean checkout command for the integrated commit');
 const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-check-'));
 t.after(() => fs.rmSync(temp, {recursive: true, force: true}));
 const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', ...args],
  {cwd: temp, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();
 git('init', '-qb', 'main', 'owner');
 const owner = path.join(temp, 'owner');
 fs.writeFileSync(path.join(owner, 'check.cjs'), "require('node:fs').accessSync('input')\n");
 git('-C', owner, 'add', 'check.cjs');
 git('-C', owner, 'commit', '-qm', 'check input');
 fs.writeFileSync(path.join(owner, 'input'), 'owner only');
 const target = git('-C', owner, 'rev-parse', 'HEAD');
 const verify = path.join(temp, 'verify');
 const args = command[1].split(' ').slice(1).map(arg => ({'<verify-path>': verify, '<integrated-commit>': target}[arg] ?? arg));
 git('-C', owner, ...args);
 const run = cwd => spawnSync(process.execPath, ['check.cjs'], {cwd}).status;
 assert.equal(run(owner), 0);
 assert.equal(run(verify), 1);
 assert.equal(git('-C', verify, 'rev-parse', 'HEAD'), target);
 assert.equal(git('-C', owner, 'status', '--porcelain'), '?? input');
});
