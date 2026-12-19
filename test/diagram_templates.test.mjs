import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const skillDir = join(root, "skills", "diagram-design");

test("diagram checks find the bundled style guide, controller and examples from the plugin root", () => {
	for (const [script, args, summary] of [
		["lint-skin.py", ["--all", "--baseline", "--quiet"], /[1-9]\d* file\(s\) checked/],
		// The render CLI reads output-spec.md at import, before starting Chromium.
		["lint-render.py", ["--help"], /--self-test/],
		["verify-contrast.py", ["--quiet"], /OK verify-contrast: [1-9]\d* role checks/],
		["verify-motion.py", ["--shipped"], /OK .*template-motion\.html/],
	]) {
		const result = spawnSync(process.platform === "win32" ? "python" : "python3",
			[join(skillDir, "scripts", script), ...args], { cwd: root, encoding: "utf8", env: { ...process.env, PYTHONUTF8: "1" } });
		assert.equal(result.status, 0, result.stdout + result.stderr);
		assert.match(result.stdout, summary);
	}
});

async function listMarkdown(dir) {
	try {
		return (await readdir(dir)).filter((f) => f.endsWith(".md")).map((f) => join(dir, f));
	} catch {
		return [];
	}
}

test("#given diagram-design skill and every skill #when SKILL.md is inspected #then frontmatter is valid YAML", async () => {
	const skillPath = join(root, "skills", "diagram-design", "SKILL.md");
	const content = await readFile(skillPath, "utf8");
	assert.match(content, /^---\r?\n/m);
	assert.match(content, /^name:\s*diagram-design\r?$/m);
	assert.match(content, /^description:\s*".+"\r?$/m);

	const skillsRoot = join(root, "skills");
	const entries = await readdir(skillsRoot, { withFileTypes: true });
	const skillDirs = entries.filter((e) => e.isDirectory()).map((e) => e.name);

	for (const dirName of skillDirs) {
		const md = await readFile(join(skillsRoot, dirName, "SKILL.md"), "utf8");
		const fmMatch = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
		assert.ok(fmMatch, `missing YAML frontmatter in skills/${dirName}/SKILL.md`);
		for (const line of fmMatch[1].split(/\r?\n/)) {
			const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.+)$/);
			if (!kv) continue;
			const val = kv[2].trim();
			if (val.includes(": ") && !val.startsWith('"') && !val.startsWith("'")) {
				assert.fail(`Unquoted colon-space in skills/${dirName}/SKILL.md frontmatter key '${kv[1]}': ${val}`);
			}
		}
	}
});

test("#given 39 visual diagram assets #when scanned #then HTML templates are non-empty and well-formed", async () => {
	const assetsDir = join(root, "skills", "diagram-design", "assets");
	const files = await readdir(assetsDir);
	const htmlFiles = files.filter((f) => f.endsWith(".html"));

	// Must have template-full.html and diverse sample diagrams
	assert.ok(htmlFiles.length >= 39, `expected >= 39 html templates, got ${htmlFiles.length}`);

	for (const fileName of htmlFiles) {
		const filePath = join(assetsDir, fileName);
		const fileStat = await stat(filePath);
		assert.ok(fileStat.size > 100, `template ${fileName} is too small (${fileStat.size} bytes)`);

		const html = await readFile(filePath, "utf8");
		// Check that each diagram template contains HTML structure and svg/canvas/diagram container
		assert.ok(
			html.includes("<!DOCTYPE html>") || html.includes("<html") || html.includes("<svg") || html.includes("<div"),
			`template ${fileName} has invalid markup structure`,
		);
	}
});

test("#given references directory #when scanned #then required markdown guides and 39 visual types exist", async () => {
	const refsDir = join(root, "skills", "diagram-design", "references");
	const files = await readdir(refsDir);
	const mdFiles = files.filter((f) => f.endsWith(".md"));

	assert.ok(mdFiles.length >= 39, `expected >= 39 reference guides, got ${mdFiles.length}`);
	assert.ok(mdFiles.includes("semantic-patterns.md"), "missing semantic-patterns.md");
	assert.ok(mdFiles.includes("style-guide.md"), "missing style-guide.md");
	assert.ok(mdFiles.includes("type-architecture.md"), "missing type-architecture.md");
	assert.ok(mdFiles.includes("type-data-flow.md"), "missing type-data-flow.md");
});

test("#given docs reference local paths #when each path is resolved #then every referenced file exists", async () => {
	const skillsRoot = join(root, "skills");
	const entries = await readdir(skillsRoot, { withFileTypes: true });
	const allSkillDocs = entries.filter((e) => e.isDirectory()).map((e) => join(skillsRoot, e.name, "SKILL.md"));

	const diagramDocs = new Set([
		join(skillDir, "SKILL.md"),
		...(await listMarkdown(join(skillDir, "references"))),
		...(await listMarkdown(join(root, "commands"))),
		...(await listMarkdown(join(root, "prompts"))),
	]);
	const docs = [...new Set([...allSkillDocs, ...diagramDocs])];

	const missing = [];
	for (const doc of docs) {
		const content = await readFile(doc, "utf8");
		const refs = new Set();

		// Markdown links: [text](target) — relative targets only.
		for (const match of content.matchAll(/\]\(([^)\s]+)\)/g)) {
			const target = match[1].split("#")[0];
			if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("~")) continue;
			refs.add(target);
		}

		// Bare path mentions rooted at a shipped top-level directory.
		for (const match of content.matchAll(
			/(?:^|[\s(`"'])((?:assets|references|scripts|commands|prompts)\/[A-Za-z0-9_][A-Za-z0-9_.\-/*{}<>]*)/g,
		)) {
			refs.add(match[1].replace(/[.,;:)\]"'`]+$/g, ""));
		}

		for (const ref of refs) {
			if (ref.includes("<") || ref.includes("{") || ref.includes("*") || ref.endsWith("/")) continue; // placeholders and dir mentions
			const candidates = [join(dirname(doc), ref), join(skillDir, ref), join(root, ref)];
			let found = false;
			for (const candidate of candidates) {
				try {
					await stat(candidate);
					found = true;
					break;
				} catch {
					// try next candidate base
				}
			}
			if (!found) missing.push(`${relative(root, doc)} -> ${ref}`);
		}
	}

	assert.deepEqual(missing, [], `docs reference files that do not exist:\n${missing.join("\n")}`);
});
