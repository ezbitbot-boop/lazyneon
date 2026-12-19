import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPTS = { codegraph: join(PLUGIN_ROOT, "scripts", "codegraph.mjs") };

function runCli(script, args = []) {
	const res = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
	let json = null;
	try {
		json = JSON.parse((res.stdout || "").trim());
	} catch {
		json = null;
	}
	return { status: res.status, stdout: res.stdout, stderr: res.stderr, json };
}

test("codegraph --changed finds affected tests for Korean filenames quoted by Git", (t) => {
	const root = mkdtempSync(join(tmpdir(), "lazyneon-cg-git-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const git = (...args) => execFileSync("git", args, { cwd: root });
	git("init", "-q");
	git("config", "core.quotePath", "true");
	writeFileSync(join(root, "요금 표.mjs"), "export const rate = 1;");
	writeFileSync(join(root, "rate.test.mjs"), 'import { rate } from "./요금 표.mjs";');
	git("add", ".");
	git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "init");
	writeFileSync(join(root, "요금 표.mjs"), "export const rate = 2;");

	const result = runCli(SCRIPTS.codegraph, ["tests", "--changed", "--root", root]);
	assert.equal(result.status, 0, result.stderr);
	assert.deepEqual(result.json.tests, ["rate.test.mjs"]);
	assert.deepEqual(result.json.changed, ["요금 표.mjs"]);
});

test("codegraph keeps side-effect imports before a named import in the test graph", (t) => {
	const root = mkdtempSync(join(tmpdir(), "lazyneon-cg-import-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "setup.mjs"), "globalThis.ready = true;");
	writeFileSync(join(root, "api.mjs"), "export const ready = globalThis.ready;");
	writeFileSync(join(root, "api.test.mjs"), 'import "./setup.mjs"\nimport {\n ready\n} from "./api.mjs";');
	writeFileSync(join(root, "lazy.test.mjs"), 'const load = () => import ("./api.mjs");\nimport "./setup.mjs";\nimport { ready } from "./api.mjs";');

	for (const changed of ["setup.mjs", "api.mjs"]) {
		const result = runCli(SCRIPTS.codegraph, ["tests", "--root", root, "--changed", changed]);
		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(result.json.tests, ["api.test.mjs", "lazy.test.mjs"], changed);
	}
});

test("codegraph.mjs Personalized PageRank handoff & reverse-import test discovery", () => {
	const tmp = mkdtempSync(join(tmpdir(), "lazyneon-cg-"));
	try {
		mkdirSync(join(tmp, "src"), { recursive: true });
		mkdirSync(join(tmp, "test"), { recursive: true });
		writeFileSync(join(tmp, "src", "db.mjs"), "export function queryDb() { return []; }\n", "utf8");
		writeFileSync(
			join(tmp, "src", "service.mjs"),
			'import { queryDb } from "./db.mjs";\nexport function runService() { return queryDb(); }\n',
			"utf8",
		);
		// [CG-3] Commented-out imports/exports must be ignored
		writeFileSync(
			join(tmp, "src", "unrelated.mjs"),
			'/* import { queryDb } from "./db.mjs"; */\n// import { runService } from "./service.mjs";\nexport const UNUSED = 1;\n',
			"utf8",
		);
		writeFileSync(
			join(tmp, "test", "service.test.mjs"),
			'import { runService } from "../src/service.mjs";\nrunService();\n',
			"utf8",
		);

		const built = runCli(SCRIPTS.codegraph, ["build", "--root", tmp]);
		assert.deepEqual(built.json.nodes["src/unrelated.mjs"].imports_internal, []);

		// [CG-2] Normalize absolute path and ./ relative path in handoff & tests
		const handoff = runCli(SCRIPTS.codegraph, ["handoff", "--root", tmp, "--seeds", join(tmp, "src", "db.mjs"), "--top", "4"]);
		assert.equal(handoff.status, 0);
		assert.equal(handoff.json.ranked[0].file, "src/db.mjs");
		const topFiles = handoff.json.ranked.map((r) => r.file);
		assert.ok(topFiles.indexOf("src/service.mjs") < topFiles.indexOf("src/unrelated.mjs"));

		const impacted = runCli(SCRIPTS.codegraph, ["tests", "--root", tmp, "--changed", "./src/db.mjs"]);
		assert.equal(impacted.status, 0);
		assert.deepEqual(impacted.json.tests, ["test/service.test.mjs"]);

		// [CG-1] tests --changed without argument auto-detects from git diff
		spawnSync("git", ["init"], { cwd: tmp });
		spawnSync("git", ["config", "user.email", "test@example.com"], { cwd: tmp });
		spawnSync("git", ["config", "user.name", "Test"], { cwd: tmp });
		spawnSync("git", ["add", "."], { cwd: tmp });
		spawnSync("git", ["commit", "-m", "init"], { cwd: tmp });
		writeFileSync(join(tmp, "src", "db.mjs"), "export function queryDb() { return [1]; }\n", "utf8");
		const autoImpacted = runCli(SCRIPTS.codegraph, ["tests", "--changed", "--root", tmp]);
		assert.equal(autoImpacted.status, 0);
		assert.deepEqual(autoImpacted.json.tests, ["test/service.test.mjs"]);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
});

