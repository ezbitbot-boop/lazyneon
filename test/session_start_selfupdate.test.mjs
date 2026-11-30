/**
 * test/session_start_selfupdate.test.mjs
 *
 * Tests for autoUpdate() in scripts/session_start.mjs and the two-step `lazyneon update` CLI.
 * Uses throwaway local bare-origin + clone repos — no network required.
 * Cases: behind (notice, never moves HEAD), dirty/diverged (notice only), up-to-date (silent),
 *        opt-out env, throttle (24 h), non-main branch, fetch failure, preview then pinned apply.
 */
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// import() needs a file:// URL: a bare Windows path (D:\...) is read as the URL scheme "d:".
const { autoUpdate } = await import(pathToFileURL(path.join(ROOT, "scripts", "session_start.mjs")).href);
const { updateCommand } = await import(pathToFileURL(path.join(ROOT, "scripts", "update.mjs")).href);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const GIT_ENV = {
	GIT_AUTHOR_NAME: "Test",
	GIT_AUTHOR_EMAIL: "test@example.com",
	GIT_COMMITTER_NAME: "Test",
	GIT_COMMITTER_EMAIL: "test@example.com",
};

function exec(cmd, cwd) {
	return execSync(cmd, { cwd, stdio: "pipe", env: { ...process.env, ...GIT_ENV } });
}

/**
 * Create a bare origin + a clone in tmp.
 * Returns { origin, clone } absolute paths.
 * The clone:
 *   - is on branch main with origin remote pointing to the bare origin
 */
function setupRepo(tmp) {
	const origin = path.join(tmp, "origin.git");
	const work = path.join(tmp, "work");
	const clone = path.join(tmp, "clone");

	// Bare origin.
	exec(`git init --bare -b main "${origin}"`, tmp);

	// Working copy to seed the origin.
	fs.mkdirSync(work);
	exec(`git init -b main "${work}"`, tmp);
	exec(`git -C "${work}" config user.email "test@example.com"`, tmp);
	exec(`git -C "${work}" config user.name "Test"`, tmp);
	fs.writeFileSync(path.join(work, "README.md"), "init\n", "utf8");
	// Pin LF like the real repo's .gitattributes (*.md text eol=lf). Without it, core.autocrlf=true
	// (set on GitHub Windows runners) checks README.md out as CRLF, and a test that rewrites it as
	// "init\n" leaves a line-ending-only modification that git status reports as a local change.
	fs.writeFileSync(path.join(work, ".gitattributes"), "* text=auto eol=lf\n", "utf8");
	exec(`git -C "${work}" add .`, tmp);
	exec(`git -C "${work}" commit -m "init"`, tmp);
	exec(`git -C "${work}" remote add origin "${origin}"`, tmp);
	exec(`git -C "${work}" push origin main`, tmp);

	// Clone from bare origin.
	exec(`git clone "${origin}" "${clone}"`, tmp);
	exec(`git -C "${clone}" config user.email "test@example.com"`, tmp);
	exec(`git -C "${clone}" config user.name "Test"`, tmp);

	return { origin, clone, work };
}

/** Push a new commit to the bare origin via the work checkout. */
function pushNewCommit(work, message = "upstream") {
	const fname = `file-${Date.now()}.txt`;
	fs.writeFileSync(path.join(work, fname), `${message}\n`, "utf8");
	exec(`git -C "${work}" add .`, work);
	exec(`git -C "${work}" commit -m "${message}"`, work);
	exec(`git -C "${work}" push origin main`, work);
}

// ---------------------------------------------------------------------------
// Test cases
// ---------------------------------------------------------------------------

const head = (dir) => exec(`git -C "${dir}" rev-parse HEAD`, dir).toString().trim();

test("behind: returns one notice and never moves HEAD, even with legacy LAZYNEON_AUTO_UPDATE=1", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "la-upd-clean-"));
	try {
		const { work, clone } = setupRepo(tmp);
		pushNewCommit(work, "upstream-commit-1");
		const before = head(clone);

		const notice = autoUpdate(clone, { LAZYNEON_AUTO_UPDATE: "1" });

		assert.match(notice, /^LazyNeon update available: [0-9a-f]{7} → [0-9a-f]{7} \(1 commits\)\. Run: /);
		assert.equal(head(clone), before, "installed code was not changed");
		assert.equal(exec(`git -C "${clone}" status --porcelain`, clone).toString(), "");
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test("dirty+behind: leaves files untouched and returns the notice", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "la-upd-dirty-"));
	try {
		const { work, clone } = setupRepo(tmp);
		pushNewCommit(work, "upstream-commit-2");
		fs.appendFileSync(path.join(clone, "README.md"), "local change\n", "utf8");
		const before = head(clone);
		const readmeBefore = fs.readFileSync(path.join(clone, "README.md"), "utf8");

		const notice = autoUpdate(clone, {});

		assert.equal(head(clone), before, "HEAD was not moved");
		assert.equal(fs.readFileSync(path.join(clone, "README.md"), "utf8"), readmeBefore, "README.md was not modified");
		// Separator-agnostic: Windows prints C:\...\bin\lazyneon.
		assert.match(notice, /bin[\\/]lazyneon.* update$/, "notice includes the preview command");
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test("up to date: completely silent", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "la-upd-utd-"));
	try {
		const { clone } = setupRepo(tmp);
		assert.equal(autoUpdate(clone, {}), undefined, "no notice when up to date");
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test("LAZYNEON_NO_AUTO_UPDATE=1: skips entirely with no fetch", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "la-upd-optout-"));
	try {
		const { work, clone } = setupRepo(tmp);
		pushNewCommit(work, "upstream-commit-optout");
		assert.equal(autoUpdate(clone, { LAZYNEON_NO_AUTO_UPDATE: "1" }), undefined, "no notice when opted out");
		assert.equal(fs.existsSync(path.join(clone, ".git", "lazyneon-last-update-check")), false, "no check was recorded");
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test("throttle: second call within 24 h does not fetch", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "la-upd-throttle-"));
	try {
		const { work, clone } = setupRepo(tmp);
		pushNewCommit(work, "upstream-commit-throttle");
		assert.match(autoUpdate(clone, {}), /\(1 commits\)/, "first call notices");

		pushNewCommit(work, "upstream-commit-throttle-2");
		const fetchedBefore = exec(`git -C "${clone}" rev-parse FETCH_HEAD`, clone).toString().trim();
		assert.equal(autoUpdate(clone, {}), undefined, "second call within 24 h is silent");
		assert.equal(exec(`git -C "${clone}" rev-parse FETCH_HEAD`, clone).toString().trim(), fetchedBefore, "no new fetch");
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test("non-main branch: skips entirely", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "la-upd-branch-"));
	try {
		const { work, clone } = setupRepo(tmp);
		pushNewCommit(work, "upstream-commit-branch");
		exec(`git -C "${clone}" checkout -b feat/something`, clone);
		assert.equal(autoUpdate(clone, {}), undefined, "no notice when not on main");
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test("fetch failure: silent, no exception, exit-safe", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "la-upd-fetchfail-"));
	try {
		const { clone } = setupRepo(tmp);
		// Point origin at a non-existent path to simulate network/fetch failure.
		exec(`git -C "${clone}" remote set-url origin "/nonexistent-path-${Date.now()}"`, clone);
		let notice;
		assert.doesNotThrow(() => { notice = autoUpdate(clone, {}); });
		assert.equal(notice, undefined, "no notice on fetch failure");
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

/** Expire the throttle stamp so the next call checks again. */
function expireThrottle(clone) {
	const stamp = path.join(clone, ".git", "lazyneon-last-update-check");
	fs.writeFileSync(stamp, String(Date.now() - 25 * 60 * 60 * 1000), "utf8");
}

test("throttle stamp never dirties the tree: a later check notices again", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "la-upd-stamp-"));
	try {
		const { work, clone } = setupRepo(tmp);
		pushNewCommit(work, "first");
		autoUpdate(clone, {});
		assert.equal(exec(`git -C "${clone}" status --porcelain`, clone).toString(), "", "tree clean after a check");

		pushNewCommit(work, "second");
		expireThrottle(clone);
		assert.match(autoUpdate(clone, {}), /\(2 commits\)/);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test("only local commits ahead, nothing new upstream: silent", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "la-upd-ahead-"));
	try {
		const { clone } = setupRepo(tmp);
		fs.writeFileSync(path.join(clone, "local.txt"), "mine\n", "utf8");
		exec(`git -C "${clone}" add . && git -C "${clone}" commit -m local`, clone);
		assert.equal(autoUpdate(clone, {}), undefined);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test("diverged (local commit + upstream commit): notice only, HEAD unchanged", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "la-upd-diverged-"));
	try {
		const { work, clone } = setupRepo(tmp);
		fs.writeFileSync(path.join(clone, "local.txt"), "mine\n", "utf8");
		exec(`git -C "${clone}" add . && git -C "${clone}" commit -m local`, clone);
		const before = head(clone);
		pushNewCommit(work, "upstream");
		assert.match(autoUpdate(clone, { LAZYNEON_AUTO_UPDATE: "1" }), /\(1 commits\)/);
		assert.equal(head(clone), before, "HEAD unchanged");
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test('notify default: bare upstream produces one line without moving HEAD or tree', () => {
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'la-notify-'));
 try {
  const {work,clone}=setupRepo(tmp); pushNewCommit(work,'notification');
  const before=exec('git rev-parse HEAD',clone).toString().trim();
  const newer=exec('git rev-parse HEAD',work).toString().trim();
  const line=autoUpdate(clone,{});
  // The command is quoted for the platform shell: POSIX single quotes, cmd.exe double quotes on Windows.
  assert.equal(line,`LazyNeon update available: ${before.slice(0,7)} → ${newer.slice(0,7)} (1 commits). Run: ${updateCommand(clone)}`);
  assert.match(line,process.platform==='win32'?/Run: node "[^"]+lazyneon" update$/:/Run: node '[^']+lazyneon' update$/);
  assert.equal(exec('git rev-parse HEAD',clone).toString().trim(),before);
  assert.equal(exec('git status --porcelain',clone).toString(),'');
  fs.writeFileSync(path.join(clone,'.git/lazyneon-last-update-check'),String(Date.now()-23*3600000));
  assert.equal(autoUpdate(clone,{}),undefined,'24 hour throttle');
 } finally {fs.rmSync(tmp,{recursive:true,force:true});}
});

test('update CLI previews without changes, then applies only the reviewed origin/main commit', async () => {
 const {spawnSync}=await import('node:child_process');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'la-cli-'));
 try {
  const {work,clone}=setupRepo(tmp); pushNewCommit(work,'changelog-entry');
  // Run the real CLI from a copied installation, updating only the fixture checkout.
  for(const dir of ['bin','scripts'])fs.cpSync(path.join(ROOT,dir),path.join(clone,dir),{recursive:true});
  fs.copyFileSync(path.join(ROOT,'package.json'),path.join(clone,'package.json'));
  fs.appendFileSync(path.join(clone,'.git/info/exclude'),'\nbin/\nscripts/\npackage.json\n');
  const run=(...args)=>spawnSync(process.execPath,[path.join(clone,'bin/lazyneon'),'update',...args],{encoding:'utf8',env:{...process.env,LAZYNEON_OFFLINE:'0'}});
  const before=head(clone); const reviewed=head(work);
  fs.appendFileSync(path.join(clone,'README.md'),'dirty\n');
  const dirty=run(); assert.notEqual(dirty.status,0); assert.match(dirty.stderr,/local changes/i);
  fs.writeFileSync(path.join(clone,'README.md'),'init\n');

  const preview=run(); assert.equal(preview.status,0,preview.stderr);
  assert.match(preview.stdout,/changelog-entry/);
  assert.ok(preview.stdout.includes(`update --to ${reviewed}`),'preview prints the pinned apply command');
  assert.ok(preview.stdout.includes(` diff --no-ext-diff --no-textconv ${before} ${reviewed}`),'preview prints an endpoint diff, which also shows merge-only changes');
  assert.equal(head(clone),before,'preview changes nothing');

  for(const bad of [['--to',reviewed.slice(0,7)],['--to'],['--yes']]) {const r=run(...bad);assert.notEqual(r.status,0,bad.join(' '));assert.equal(head(clone),before);}

  // origin/main moves after the review: --to still applies exactly the reviewed commit.
  pushNewCommit(work,'after-review');
  const applied=run('--to',reviewed); assert.equal(applied.status,0,applied.stderr);
  assert.equal(head(clone),reviewed);

  // The same commit again, or an older one already in HEAD, reports that nothing changed.
  const same=run('--to',reviewed); assert.equal(same.status,0,same.stderr);
  assert.match(same.stdout,/already at .*nothing changed/); assert.doesNotMatch(same.stdout,/updated/);
  const older=run('--to',before); assert.equal(older.status,0,older.stderr);
  assert.match(older.stdout,/already past .*nothing changed/); assert.doesNotMatch(older.stdout+older.stderr,/local commits differ|updated/);
  assert.equal(head(clone),reviewed);

  // A commit that is not on origin/main is refused.
  // write-tree avoids `HEAD^{tree}`: cmd.exe (execSync on Windows) eats the caret.
  const tree=exec('git write-tree',clone).toString().trim();
  const stray=exec(`git commit-tree ${tree} -p HEAD -m stray`,clone).toString().trim();
  const strayRun=run('--to',stray); assert.notEqual(strayRun.status,0); assert.match(strayRun.stderr,/not on origin\/main/);
  assert.equal(head(clone),reviewed);

  // Diverged local history is refused.
  fs.writeFileSync(path.join(clone,'local.txt'),'local');exec('git add local.txt',clone);exec('git commit -m local',clone);
  const local=head(clone);
  const diverged=run('--to',head(work)); assert.notEqual(diverged.status,0); assert.match(diverged.stderr,/local commits differ/);
  assert.equal(head(clone),local);

  // The preview of a diverged checkout explains why instead of printing an apply command that must fail.
  const divergedPreview=run(); assert.equal(divergedPreview.status,0,divergedPreview.stderr);
  assert.match(divergedPreview.stdout,/Cannot apply: local commits differ/); assert.doesNotMatch(divergedPreview.stdout,/--to /);
  assert.equal(head(clone),local);
 } finally {fs.rmSync(tmp,{recursive:true,force:true});}
});

test('update policy documentation describes notify-only and the two-step pinned update',()=>{
 const readme=fs.readFileSync(path.join(ROOT,'README.md'),'utf8');
 assert.match(readme,/## Updates/);assert.match(readme,/LAZYNEON_NO_UPDATE_CHECK/);assert.match(readme,/node bin\/lazyneon update/);
 assert.match(readme,/node bin\/lazyneon update --to <SHA>/);
});

test('offline and no-update-check skip every git call; default only fetches refs', async () => {
 const {spawnSync}=await import('node:child_process');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'la-policy-'));
 try {
  const {work,clone}=setupRepo(tmp);pushNewCommit(work,'refs-only');
  const trace=path.join(tmp,'trace');
  const run=env=>spawnSync(process.execPath,['--input-type=module','-e',`import {autoUpdate} from ${JSON.stringify(new URL('../scripts/session_start.mjs',import.meta.url).href)}; console.log(autoUpdate(${JSON.stringify(clone)},process.env) ?? '');`],{encoding:'utf8',env:{...process.env,LAZYNEON_OFFLINE:'0',LAZYNEON_NO_AUTO_UPDATE:'0',LAZYNEON_NO_UPDATE_CHECK:'0',LAZYNEON_AUTO_UPDATE:'0',GIT_TRACE:trace,...env}});
  for(const env of [{LAZYNEON_OFFLINE:'1',LAZYNEON_AUTO_UPDATE:'1'},{LAZYNEON_NO_UPDATE_CHECK:'1',LAZYNEON_AUTO_UPDATE:'1'}]){
   assert.equal(run(env).status,0);assert.equal(fs.existsSync(trace),false);
  }
  const res=run({});assert.match(res.stdout,/LazyNeon update available:/);
  const calls=fs.readFileSync(trace,'utf8');assert.match(calls,/fetch --no-tags --no-recurse-submodules origin refs\/heads\/main/);
  assert.doesNotMatch(calls,/built-in: git (?:merge|pull|checkout|reset|rebase|push)/);
  const saved=calls;run({});assert.equal(fs.readFileSync(trace,'utf8').slice(saved.length).includes('fetch'),false);
 } finally {fs.rmSync(tmp,{recursive:true,force:true});}
});

test('SessionStart injects the notify line exactly once into systemMessage', async () => {
 const {spawnSync}=await import('node:child_process');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'la-inject-'));
 try {
  const {work,clone}=setupRepo(tmp);pushNewCommit(work,'session-notice');
  fs.cpSync(path.join(ROOT,'scripts'),path.join(clone,'scripts'),{recursive:true});
  fs.copyFileSync(path.join(ROOT,'plugin.json'),path.join(clone,'plugin.json'));
  fs.cpSync(path.join(ROOT,'skills/ulw/references'),path.join(clone,'skills/ulw/references'),{recursive:true});
  const before=exec('git rev-parse HEAD',clone).toString();
  const r=spawnSync(process.execPath,[path.join(clone,'scripts/session_start.mjs')],{cwd:clone,input:'{}',encoding:'utf8',env:{...process.env,LAZYNEON_OFFLINE:'0',LAZYNEON_NO_AUTO_UPDATE:'0',LAZYNEON_NO_UPDATE_CHECK:'0',LAZYNEON_AUTO_UPDATE:'0'}});
  assert.equal(r.status,0,r.stderr);
  const ctx=JSON.parse(r.stdout).injectSteps[0].systemMessage.systemMessage;
  assert.equal(ctx.split('\n').filter(l=>l.startsWith('LazyNeon update available:')).length,1);
  assert.match(ctx,/\(1 commits\)\. Run: node .* update/);
  assert.equal(exec('git rev-parse HEAD',clone).toString(),before);
 } finally {fs.rmSync(tmp,{recursive:true,force:true});}
});
