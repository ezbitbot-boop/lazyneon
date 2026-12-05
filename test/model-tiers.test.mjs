/**
 * test/model-tiers.test.mjs
 *
 * Element-codename-agnostic routing (item 4): one alias table → flash-lite / flash / pro / other,
 * pattern fallback for unknown ids, orchestrator equivalence, and the doctor tier listing.
 * All offline: no model call, no network, no telemetry.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { elementName, modelFamily, tierOf, tierReport, isOrchestratorModel, elementStone, UNKNOWN_COLOR } from "../scripts/model-tiers.mjs";
import { classifyTask } from "../scripts/classify-task.mjs";
import { runtimeContext } from "../scripts/session_start.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROUTING = JSON.parse(fs.readFileSync(path.join(ROOT, "skills", "ulw", "references", "model-routing.json"), "utf8"));

test("tier classifier: one alias table drives every known element codename", () => {
	const cases = {
		"gemini-4-lite-low": "flash-lite",
		"gemini-4-gluon-medium": "flash-lite",
		"gemini-4-hydrogen-high": "flash",
		"gemini-4-argon-high": "pro",
		"gemini-4-carbon-medium": "pro",
		"gemini-4-neon-low": "pro",
		"gemini-4-cobalt-xhigh": "pro",
		"gemini-4-krypton-high": "pro",
		"gemini-4-ultra-high": "other",
	};
	for (const [id, tier] of Object.entries(cases)) assert.equal(tierOf(id, ROUTING.model_aliases), tier, id);
});

test("tier classifier: unknown gemini ids fall back to the name pattern, never crash", () => {
	const aliases = ROUTING.model_aliases;
	assert.equal(tierOf("gemini-7-flash-lite", aliases), "flash-lite");
	assert.equal(tierOf("gemini-5-ultra-flash", aliases), "flash");
	assert.equal(tierOf("gemini-6-super-pro", aliases), "pro");
	assert.equal(tierOf("gemini-4-mystery", aliases), "unknown");
	assert.equal(tierOf("gemini-4-neon-minimal", aliases), "unknown");
	for (const value of [null, undefined, "", "Orchestrator (Gemini 4 Neon)"]) assert.equal(tierOf(value, aliases), "unknown");
	assert.equal(modelFamily("gemini-4-neon-high"), "gemini-4-neon");
	assert.equal(elementName("gemini-3.8-flash-high"), "flash");
});

test("orchestrator codenames are equivalent; Carbon and Argon stay distinct", () => {
	for (const id of ["gemini-4-neon-high", "gemini-4-cobalt-high", "gemini-4-krypton-medium"]) assert.equal(isOrchestratorModel(id, ROUTING), true, id);
	for (const id of ["gemini-4-carbon-high", "gemini-4-argon-high", "gemini-4-hydrogen-high", "gemini-4-gluon-low", "gemini-4-ultra-high", "gemini-4-mystery"]) assert.equal(isOrchestratorModel(id, ROUTING), false, id);
});

test("a pro codename under a new element name runs Neon gates without a routing edit", () => {
	for (const session of ["gemini-4-cobalt-high", "gemini-4-krypton-medium"]) {
		const r = classifyTask("최종 리뷰해줘", { modelName: session });
		assert.match(r.action, /^proceed in session/, session);
		assert.equal(classifyTask("개인정보 마스킹해줘", { modelName: session }).action.startsWith("proceed in session"), true, session);
	}
	for (const session of ["gemini-4-carbon-high", "gemini-4-argon-high", "gemini-4-gluon-low", "gemini-4-hydrogen-high", "gemini-4-mystery"]) {
		assert.match(classifyTask("최종 리뷰해줘", { modelName: session }).action, /^refuse: needs gemini-4-neon-high/, session);
	}
});

test("doctor: lists configured models with tiers and warns on retired or unknown host names", (t) => {
	const cleanHome = fs.mkdtempSync(path.join(os.tmpdir(), "lazyneon-tiers-clean-"));
	const dirtyHome = fs.mkdtempSync(path.join(os.tmpdir(), "lazyneon-tiers-dirty-"));
	t.after(() => {
		fs.rmSync(cleanHome, { recursive: true, force: true });
		fs.rmSync(dirtyHome, { recursive: true, force: true });
	});
	const run = (home) => {
		const res = spawnSync("node", [path.join(ROOT, "scripts", "doctor.mjs"), "--json"], {
			cwd: ROOT,
			encoding: "utf8",
			env: { ...process.env, HOME: home, USERPROFILE: home, LAZYNEON_OFFLINE: "1" },
		});
		assert.equal(res.status, 0, res.stderr);
		return JSON.parse(res.stdout).checks.find((c) => c.id === "antigravity.model_tiers");
	};

	const clean = run(cleanHome);
	assert.equal(clean.status, "ok", clean.detail);
	for (const row of ["● Neon (#FF4E1A) gemini-4-neon (pro)", "● Hydrogen (#FF5FA2) gemini-4-hydrogen (flash)", "● Carbon (#4A5160) gemini-4-carbon (pro)"]) assert.ok(clean.detail.includes(row), row);

	fs.mkdirSync(path.join(dirtyHome, ".gemini"), { recursive: true });
	fs.writeFileSync(
		path.join(dirtyHome, ".gemini", "settings.json"),
		JSON.stringify({ modelProvider: "gemini", customModelsConfig: [{ id: "gemini-api://gemini-4-argon-high" }, { id: "gemini-4-mystery-high" }] }),
		"utf8",
	);
	const dirty = run(dirtyHome);
	assert.equal(dirty.status, "warn", dirty.detail);
	assert.match(dirty.detail, /gemini-4-argon/);
	assert.match(dirty.detail, /gemini-4-mystery/);
});

test("tierReport flags unknown and retired model families", () => {
	const report = tierReport(["gemini-4-neon-high", "gemini-4-argon-medium", "gemini-4-mystery"], ROUTING);
	assert.deepEqual(report.unknown, ["gemini-4-mystery"]);
	assert.deepEqual(report.retired, ["gemini-4-argon"]);
});

test("element stones: every known element has a color; unknown names get the fallback", () => {
	const colors = ROUTING.model_colors;
	const names = Object.values(ROUTING.model_aliases).flat();
	assert.ok(names.length >= 9, "alias table covers the known element names");
	for (const name of names) {
		assert.match(colors[name] ?? "", /^#[0-9A-F]{6}$/i, `${name} needs a hex color`);
		const label = name.charAt(0).toUpperCase() + name.slice(1);
		assert.equal(elementStone(`gemini-4-${name}-high`, colors), `● ${label} (${colors[name]})`, name);
	}
	assert.equal(elementStone("gemini-4-neon-high", colors), "● Neon (#FF4E1A)");
	assert.equal(elementStone("gemini-4-mystery", colors), `● Mystery (${UNKNOWN_COLOR})`);
	assert.equal(elementStone("", colors), `● Unknown (${UNKNOWN_COLOR})`);
	assert.equal(elementStone(null, colors), `● Unknown (${UNKNOWN_COLOR})`);
	// Plain text by default; ANSI truecolor only when the surface opts in.
	assert.doesNotMatch(elementStone("gemini-4-neon-high", colors), /\x1b/);
	assert.equal(elementStone("gemini-4-neon-high", colors, { color: true }), "\x1b[38;2;255;78;26m● Neon (#FF4E1A)\x1b[0m");
	assert.equal(UNKNOWN_COLOR, colors.unknown);
});

test("element stones appear where the model is already reported", (t) => {
	const r = classifyTask("이 PR 리뷰해줘", { modelName: "gemini-4-neon-low" });
	assert.equal(r.model_stone, "● Neon (#FF4E1A)");
	for (const step of r.steps) assert.match(step.model_stone, /^● .+ \(#[0-9A-F]{6}\)$/i, step.role);
	assert.match(r.session_notice, /● Neon \(#FF4E1A\)$/);
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lazyneon-stone-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	assert.match(runtimeContext({ cwd: dir, modelName: "gemini-4-hydrogen-high" }), /세션 모델: gemini-4-hydrogen-high ● Hydrogen \(#FF5FA2\)/);
	assert.match(runtimeContext({ cwd: dir }), /세션 모델: unknown ● Unknown \(#8A93A6\)/);
});

test("model-routing.json: one alias table plus distinct/retired/tier/color tables", () => {
	assert.deepEqual(Object.keys(ROUTING.model_aliases).sort(), ["flash", "flash-lite", "other", "pro"]);
	assert.equal(ROUTING.tier_models.pro, ROUTING.roles.default.model.replace(/-(low|medium|high|xhigh)$/, ""));
	assert.deepEqual(ROUTING.distinct_models, ["carbon", "argon"]);
	assert.deepEqual(ROUTING.retired_models, ["gemini-4-argon", "gemini-3.8-flash"]);
	assert.equal(ROUTING.model_colors.unknown, "#8A93A6");
	assert.match(ROUTING.model_colors_note, /No emoji/);
});