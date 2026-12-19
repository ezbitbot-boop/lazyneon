#!/usr/bin/env node
import {pluginProvenance} from './provenance.mjs';
/**
 * codegraph.mjs — Lightweight AST/Import Graph & Personalized PageRank Handoff (v2.0 Wave 2-1)
 */
import { isMainModule } from './is-main.mjs';
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CODE_EXTS = new Set([".mjs", ".js", ".ts", ".tsx", ".py"]);

export function normalizeRel(root, fullPath) {
	const s = String(fullPath || "").trim();
	if (!s) return "";
	if (!root) return s.replace(/\\/g, "/").replace(/^\.\//, "");
	return relative(resolve(root), resolve(root, s)).replace(/\\/g, "/");
}

function collectSourceFiles(rootDir) {
	const files = [];
	const absRoot = resolve(rootDir);
	const rootInExperimental = absRoot.split(/[\\/]/).includes("experimental");
	const visit = (dir) => {
		for (const ent of readdirSync(dir, { withFileTypes: true })) {
			if (ent.name === "node_modules" || ent.name === ".git" || ent.name === ".lazyneon" || ent.name === "__pycache__") continue;
			if (!rootInExperimental && ent.name === "experimental") continue;
			const full = join(dir, ent.name);
			try {
				const st = statSync(full);
				if (st.isDirectory()) visit(full);
				else if (st.isFile() && CODE_EXTS.has(extname(ent.name).toLowerCase())) files.push(full);
			} catch {}
		}
	};
	if (existsSync(absRoot)) visit(absRoot);
	return files;
}

function resolveInternalImport(rootDir, fromFile, spec, knownFiles) {
	const ext = extname(fromFile).toLowerCase();
	if (ext === ".py") {
		if (!spec) return null;
		const dotMatch = spec.match(/^(\.+)(.*)$/);
		if (dotMatch) {
			const baseDir = resolve(dirname(fromFile), ...Array(dotMatch[1].length - 1).fill(".."));
			const rest = dotMatch[2].replace(/\./g, "/");
			const cands = rest ? [join(baseDir, `${rest}.py`), join(baseDir, rest, "__init__.py")] : [join(baseDir, "__init__.py")];
			for (const c of cands) {
				const norm = normalizeRel(rootDir, c);
				if (!norm.startsWith("..") && knownFiles.has(norm)) return norm;
			}
			return null;
		}
		const rel = spec.replace(/\./g, "/");
		for (const c of [join(dirname(fromFile), `${rel}.py`), join(rootDir, `${rel}.py`), join(rootDir, rel, "__init__.py")]) {
			const norm = normalizeRel(rootDir, c);
			if (knownFiles.has(norm)) return norm;
		}
		return null;
	}
	if (!spec.startsWith(".")) return null;
	const base = resolve(dirname(fromFile), spec);
	for (const c of [base, ...[".mjs", ".js", ".ts", ".tsx"].map((e) => `${base}${e}`), ...["index.mjs", "index.js", "index.ts", "index.tsx"].map((idx) => join(base, idx))]) {
		const norm = normalizeRel(rootDir, c);
		if (knownFiles.has(norm)) return norm;
	}
	return null;
}

export function extractSymbolsAndImports(text, isPy = false) {
	const raw = String(text || "");
	const cleaned = isPy
		? raw.replace(/'''[\s\S]*?'''|"""[\s\S]*?"""|'(?:\\.|[^'\\\r\n])*'|"(?:\\.|[^"\\\r\n])*"|#.*$/gm, (m) => (m.startsWith("#") ? "" : m))
		: raw.replace(/\/\*[\s\S]*?\*\/|\/\/.*$|'(?:\\.|[^'\\\r\n])*'|"(?:\\.|[^"\\\r\n])*"|`(?:\\.|[^`\\])*`/gm, (m) => (m.startsWith("/*") || m.startsWith("//") ? (m.includes("\n") ? "\n" : " ") : m));
	const symbols = new Set();
	const rawImports = new Set();
	if (isPy) {
		for (const m of cleaned.matchAll(/^\s*(?:async\s+)?(?:def|class)\s+([A-Za-z_][A-Za-z0-9_]*)/gm)) symbols.add(m[1]);
		for (const m of cleaned.matchAll(/^\s*from\s+(\.+[A-Za-z0-9_.]*|[A-Za-z0-9_.]+)\s+import\s+\(?([^#\n)]+)/gm)) {
			const mod = m[1];
			rawImports.add(mod);
			for (const part of m[2].split(",")) {
				const sub = part.trim().split(/\s+/)[0];
				if (sub && sub !== "*" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(sub)) {
					rawImports.add(mod.endsWith(".") ? `${mod}${sub}` : `${mod}.${sub}`);
				}
			}
		}
		for (const m of cleaned.matchAll(/^\s*import\s+([A-Za-z0-9_.,\s]+)/gm)) {
			for (const part of m[1].split(",")) {
				const mod = part.trim().split(/\s+/)[0];
				if (mod) rawImports.add(mod);
			}
		}
	} else {
		for (const m of cleaned.matchAll(/\bexport\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)) {
			symbols.add(m[1]);
		}
		// A binding clause may include quoted names inside braces, but cannot span other imports.
		for (const m of cleaned.matchAll(/\bimport\s+(?:[^"'();{}]*(?:\{[^}]*\}\s*)?\bfrom\s+)?["']([^"']+)["']/g)) rawImports.add(m[1]);
		for (const m of cleaned.matchAll(/\bexport\s+[\s\S]*?\s+from\s+["']([^"']+)["']/g)) rawImports.add(m[1]);
		for (const m of cleaned.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)) rawImports.add(m[1]);
	}
	return { symbols: [...symbols], rawImports: [...rawImports] };
}

export function buildCodeGraph(rootDir = process.cwd()) {
	const root = resolve(rootDir);
	const absFiles = collectSourceFiles(root);
	const knownFiles = new Set(absFiles.map((f) => normalizeRel(root, f)));
	const nodes = {};
	for (const abs of absFiles) {
		const rel = normalizeRel(root, abs);
		const isPy = abs.endsWith(".py");
		const text = readFileSync(abs, "utf8");
		const { symbols, rawImports } = extractSymbolsAndImports(text, isPy);
		const imports_internal = [];
		for (const spec of rawImports) {
			const target = resolveInternalImport(root, abs, spec, knownFiles);
			if (target && target !== rel && !imports_internal.includes(target)) imports_internal.push(target);
		}
		nodes[rel] = { file: rel, exports: symbols, imports_internal };
	}
	return { plugin: pluginProvenance(), schema: "lazyneon_codegraph/v1", root, nodes };
}

export function computePersonalizedPageRank(graph, seedFiles, topK = 10, damping = 0.85, iterations = 20) {
	const allFiles = Object.keys(graph.nodes || {});
	if (allFiles.length === 0) return [];
	const validSeeds = (seedFiles || []).map((s) => normalizeRel(graph.root, s)).filter((s) => graph.nodes[s]);
	const seeds = validSeeds.length > 0 ? validSeeds : [allFiles[0]];
	const seedWeight = 1 / seeds.length;
	const p0 = new Map(allFiles.map((f) => [f, seeds.includes(f) ? seedWeight : 0]));
	const neighbors = new Map(allFiles.map((f) => [f, new Set()]));
	for (const [src, info] of Object.entries(graph.nodes)) {
		for (const dst of info.imports_internal || []) {
			if (neighbors.has(src) && neighbors.has(dst)) {
				neighbors.get(src).add(dst);
				neighbors.get(dst).add(src);
			}
		}
	}
	let scores = new Map(p0);
	for (let iter = 0; iter < iterations; iter++) {
		const next = new Map(allFiles.map((f) => [f, (1 - damping) * (p0.get(f) || 0)]));
		for (const u of allFiles) {
			const nbrs = [...(neighbors.get(u) || [])];
			const scoreU = scores.get(u) || 0;
			if (nbrs.length === 0) {
				for (const s of seeds) next.set(s, next.get(s) + damping * scoreU * seedWeight);
			} else {
				for (const v of nbrs) {
					const degV = Math.max(1, (neighbors.get(v) || new Set()).size);
					next.set(v, next.get(v) + (damping * scoreU) / Math.sqrt(nbrs.length * degV));
				}
			}
		}
		const sum = [...next.values()].reduce((a, b) => a + b, 0) || 1;
		for (const [k, val] of next.entries()) next.set(k, val / sum);
		scores = next;
	}
	return allFiles
		.map((f) => ({ file: f, score: Number((scores.get(f) || 0).toFixed(6)), seed: seeds.includes(f), exports: graph.nodes[f].exports, imports_internal: graph.nodes[f].imports_internal }))
		.sort((a, b) => Number(b.seed) - Number(a.seed) || b.score - a.score || a.file.localeCompare(b.file))
		.slice(0, topK);
}

export const computeHandoff = computePersonalizedPageRank;

export function findImpactedTests(graph, changedFiles) {
	const reverseAdj = new Map(Object.keys(graph.nodes || {}).map((f) => [f, []]));
	for (const [src, info] of Object.entries(graph.nodes || {})) {
		for (const dst of info.imports_internal || []) {
			if (!reverseAdj.has(dst)) reverseAdj.set(dst, []);
			reverseAdj.get(dst).push(src);
		}
	}
	const isTestFile = (f) => /(?:^|\/)(?:test_[^/]+\.py|[^/]+\.(?:test|spec)\.[A-Za-z0-9]+)$/i.test(f);
	const visited = new Set();
	const queue = [];
	const enqueue = (n) => {
		if (!visited.has(n)) {
			visited.add(n);
			queue.push(n);
		}
	};
	for (const raw of changedFiles || []) {
		const norm = normalizeRel(graph.root, raw);
		if (graph.nodes[norm]) enqueue(norm);
	}
	const tests = new Set();
	while (queue.length > 0) {
		const cur = queue.shift();
		if (isTestFile(cur)) tests.add(cur);
		for (const dep of reverseAdj.get(cur) || []) enqueue(dep);
	}
	return [...tests].sort();
}

function collectGitChanged(root) {
	const parse = (out) => (out || "").split("\0").filter(Boolean);
	const head = spawnSync("git", ["diff", "--name-only", "-z", "HEAD"], { cwd: root, encoding: "utf8" });
	const list = !head.error && head.status === 0 ? parse(head.stdout) : [];
	if (list.length > 0) return list;
	const wt = spawnSync("git", ["diff", "--name-only", "-z"], { cwd: root, encoding: "utf8" });
	return !wt.error && wt.status === 0 ? parse(wt.stdout) : [];
}

function main() {
	const args = process.argv.slice(2);
	const cmd = args[0] || "build";
	const getOpt = (f, d = "") => {
		const i = args.indexOf(f);
		return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : d;
	};
	const root = resolve(getOpt("--root", process.cwd()));
	const graph = buildCodeGraph(root);
	if (cmd === "build") {
		const out = getOpt("--out", "");
		if (out) {
			const absOut = resolve(out);
			mkdirSync(dirname(absOut), { recursive: true });
			const tmp = `${absOut}.${process.pid}.${Date.now()}.tmp`;
			writeFileSync(tmp, `${JSON.stringify(graph, null, 2)}\n`, "utf8");
			renameSync(tmp, absOut);
		}
		console.log(JSON.stringify(graph, null, 2));
	} else if (cmd === "handoff") {
		const seeds = getOpt("--seeds", "").split(",").map((s) => s.trim()).filter(Boolean);
		const top = Number.parseInt(getOpt("--top", "10"), 10) || 10;
		const ranked = computePersonalizedPageRank(graph, seeds, top);
		console.log(JSON.stringify({ plugin: pluginProvenance(), schema: "lazyneon_codegraph_handoff/v1", seeds, top, ranked }, null, 2));
	} else if (cmd === "tests") {
		const rawChanged = getOpt("--changed", "");
		const changed = rawChanged
			? rawChanged.split(",").map((s) => s.trim()).filter(Boolean)
			: collectGitChanged(root);
		const tests = findImpactedTests(graph, changed);
		console.log(JSON.stringify({ plugin: pluginProvenance(), schema: "lazyneon_codegraph_tests/v1", changed, tests }, null, 2));
	}
}

if (isMainModule(import.meta.url)) {
	main();
}
