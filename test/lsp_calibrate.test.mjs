import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { runDiagnosticsCheck, runRenamePreview, runSnapshot, runVerify } from "../scripts/lsp_diagnostics.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pluginRoot = join(__dirname, "..");
const referenceRoot = pluginRoot;
const lspScript = join(pluginRoot, "scripts", "lsp_diagnostics.mjs");
const mdGuardScript = join(pluginRoot, "scripts", "markdown_structure_guard.mjs");

test("lsp --files resolves relative paths under --root even when the caller has a namesake", (t) => {
	const cwd = mkdtempSync(join(tmpdir(), "lazyneon-lsp-root-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const root = join(cwd, "project");
	mkdirSync(root);
	writeFileSync(join(cwd, "config.json"), "{}");
	writeFileSync(join(root, "config.json"), "{ broken }");

	const check = spawnSync(process.execPath, [lspScript, "check", "--root", root, "--files", "config.json"], { cwd, encoding: "utf8" });
	assert.equal(check.status, 1, check.stderr);
	assert.equal(JSON.parse(check.stdout).diagnostics[0].file, "config.json");
});

test("lsp ignores malformed declaration examples in TypeScript comments and literals", (t) => {
	const root = mkdtempSync(join(tmpdir(), "lazyneon-lsp-ts-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "docs.ts"), "// const broken: = 1;\nexport const example = 'let x = ;';");
	writeFileSync(join(root, "pattern.ts"), "const punctuation = /[)=;]/;");
	writeFileSync(join(root, "broken.ts"), "const broken = /* missing value */ ;");
	writeFileSync(join(root, "quotes.ts"), 'const quote = /"/;\nconst broken = ;\nconst value = "ok";');
	writeFileSync(join(root, "division.ts"), "const ratio = total / (sum / count;");

	const result = runDiagnosticsCheck({ root });
	assert.deepEqual(result.diagnostics.map((d) => d.file).sort(), ["broken.ts", "division.ts", "quotes.ts"]);
});

test("lsp_diagnostics.mjs: check passes on valid .mjs, .py, .json files", () => {
	const dir = mkdtempSync(join(tmpdir(), "lazyneon-lsp-ok-"));
	try {
		const mjsFile = join(dir, "valid.mjs");
		const pyFile = join(dir, "valid.py");
		const jsonFile = join(dir, "valid.json");
		writeFileSync(mjsFile, "export const x = 42;\n", "utf8");
		writeFileSync(pyFile, "def add(a: int, b: int) -> int:\n    return a + b\n", "utf8");
		writeFileSync(jsonFile, JSON.stringify({ ok: true }), "utf8");

		const res = runDiagnosticsCheck({ files: [mjsFile, pyFile, jsonFile], root: dir });
		assert.equal(res.schema, "language_diagnostic_evidence/v1");
		assert.equal(res.no_new_diagnostics_observed, true);
		assert.equal(res.checked_count, 3);
		assert.equal(res.error_count, 0);
		assert.equal(res.worktree_isolated, false);

		const cli = spawnSync(process.execPath, [lspScript, "check", "--files", [mjsFile, pyFile, jsonFile].join(","), "--root", dir, "--json"], {
			encoding: "utf8",
		});
		assert.equal(cli.status, 0);
		const parsed = JSON.parse(cli.stdout);
		assert.equal(parsed.no_new_diagnostics_observed, true);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("lsp_diagnostics.mjs: check detects syntax errors across .mjs, .py, .ts, .json and exits with code 1", () => {
	const dir = mkdtempSync(join(tmpdir(), "lazyneon-lsp-err-"));
	try {
		const badMjs = join(dir, "broken.mjs");
		const badJson = join(dir, "broken.json");
		const badPy = join(dir, "broken.py");
		const badTs = join(dir, "broken.ts");
		writeFileSync(badMjs, "export const x = ;\n", "utf8");
		writeFileSync(badJson, "{ invalid json ", "utf8");
		writeFileSync(badPy, "def broken(:\n    pass\n", "utf8");
		writeFileSync(badTs, "const x: = ;\nfunction unclosed() {\n", "utf8");

		const walkRes = runDiagnosticsCheck({ root: dir });
		assert.equal(walkRes.checked_count, 4);
		assert.equal(walkRes.error_count, 4);

		const cli = spawnSync(process.execPath, [lspScript, "check", "--files", `${badMjs},${badJson},${badPy},${badTs}`, "--root", dir, "--json"], {
			encoding: "utf8",
		});
		assert.equal(cli.status, 1);
		const parsed = JSON.parse(cli.stdout);
		assert.equal(parsed.schema, "language_diagnostic_evidence/v1");
		assert.equal(parsed.no_new_diagnostics_observed, false);
		assert.equal(parsed.error_count, 4);
		assert.equal(parsed.diagnostics.length, 4);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("lsp_diagnostics.mjs: snapshot and verify subcommands track baseline vs new diagnostics and fail closed on unknown cmd", () => {
	const dir = mkdtempSync(join(tmpdir(), "lazyneon-lsp-snap-"));
	try {
		writeFileSync(join(dir, "legacy_broken.mjs"), "export const a = ;\n", "utf8");
		writeFileSync(join(dir, "valid.ts"), "export const ok: number = 1;\n", "utf8");

		const snapCli = spawnSync(process.execPath, [lspScript, "snapshot", "--root", dir], { encoding: "utf8" });
		assert.equal(snapCli.status, 0);
		const snapData = JSON.parse(snapCli.stdout);
		assert.equal(snapData.mode, "snapshot");
		assert.equal(snapData.baseline_errors, 1);

		const verifyOk = spawnSync(process.execPath, [lspScript, "verify", "--root", dir], { encoding: "utf8" });
		assert.equal(verifyOk.status, 0);
		const verifyOkData = JSON.parse(verifyOk.stdout);
		assert.equal(verifyOkData.no_new_diagnostics_observed, true);
		assert.equal(verifyOkData.new_diagnostics.length, 0);

		writeFileSync(join(dir, "new_broken.ts"), "const bad: = ;\n", "utf8");
		const verifyFail = spawnSync(process.execPath, [lspScript, "verify", "--root", dir], { encoding: "utf8" });
		assert.equal(verifyFail.status, 1);
		const verifyFailData = JSON.parse(verifyFail.stdout);
		assert.equal(verifyFailData.no_new_diagnostics_observed, false);
		assert.equal(verifyFailData.new_diagnostics.length, 1);

		const unknownCli = spawnSync(process.execPath, [lspScript, "nonexistent-subcmd"], { encoding: "utf8" });
		assert.equal(unknownCli.status, 2);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("lsp_diagnostics.mjs: rename-preview identifies affected imports and barrel files", () => {
	const dir = mkdtempSync(join(tmpdir(), "lazyneon-lsp-rename-"));
	try {
		const srcDir = join(dir, "src");
		mkdirSync(srcDir, { recursive: true });
		writeFileSync(join(srcDir, "old_helper.mjs"), "export const v = 1;\n", "utf8");
		writeFileSync(join(srcDir, "consumer.mjs"), 'import { v } from "./old_helper.mjs";\nexport const v2 = v + 1;\n', "utf8");
		writeFileSync(join(srcDir, "index.mjs"), 'export * from "./old_helper.mjs";\n', "utf8");

		const preview = runRenamePreview({ root: dir, from: "src/old_helper.mjs", to: "src/new_helper.mjs" });
		assert.equal(preview.schema, "workspace_will_rename_files/v1");
		assert.equal(preview.from, "src/old_helper.mjs");
		assert.equal(preview.to, "src/new_helper.mjs");
		assert.ok(preview.affected_files.includes("src/consumer.mjs"));
		assert.ok(preview.affected_files.includes("src/index.mjs"));
		assert.deepEqual(preview.barrel_files, ["src/index.mjs"]);
		assert.ok(preview.updates.some((u) => u.file === "src/consumer.mjs" && u.new_specifier === "./new_helper.mjs"));

		// Broken symlink ignored during walkFiles & missing --from/--to returns JSON error + exit 2
		try {
			symlinkSync(join(srcDir, "dangling_target.mjs"), join(srcDir, "dangling_link.mjs"));
			const checkWithSymlink = runDiagnosticsCheck({ root: dir });
			assert.equal(checkWithSymlink.error_count, 0);
		} catch (e) {
			if (process.platform !== "win32" || e.code !== "EPERM") throw e;
		}

		const badRenameCli = spawnSync(process.execPath, [lspScript, "rename-preview", "--from", "src/old_helper.mjs"], { encoding: "utf8" });
		assert.equal(badRenameCli.status, 2);
		const badRenameJson = JSON.parse(badRenameCli.stdout.trim());
		assert.equal(badRenameJson.schema, "language_diagnostic_evidence/v1");
		assert.match(badRenameJson.error, /rename-preview requires --from/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});


test("bundled reference docs exist, fit 60-90 lines, have language tags, and pass markdown guard", () => {
	const refs = [
		join(pluginRoot, "skills", "debugging", "references", "dap-session-plan.md"),
		join(pluginRoot, "skills", "programming", "references", "formal-verify.md"),
		join(pluginRoot, "skills", "ulw", "references", "gstack-gates.md"),
		join(referenceRoot, "skills", "ulw", "references", "dual-verify.md"),
	];

	for (const refPath of refs) {
		assert.ok(existsSync(refPath), `Missing reference: ${refPath}`);
		const text = readFileSync(refPath, "utf8");
		const lines = text.trimEnd().split(/\r?\n/);
		assert.ok(lines.length >= 60 && lines.length <= 90, `${refPath} line count ${lines.length} out of [60, 90]`);

		let inFence = false;
		for (const line of lines) {
			if (/^\s*```/.test(line)) {
				if (!inFence) {
					assert.match(line, /^\s*```[a-z0-9_-]+/i, `Opening code fence missing language tag in ${refPath}: ${line}`);
				}
				inFence = !inFence;
			}
		}
		assert.equal(inFence, false, `Unclosed fence in ${refPath}`);
	}

	const guardRes = spawnSync(process.execPath, [mdGuardScript, "--check", ...refs], { encoding: "utf8" });
	assert.equal(guardRes.status, 0, `Markdown guard failed: ${guardRes.stderr}`);
});
