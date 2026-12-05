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

import { elementName, modelFamily, tierOf, tierReport, isOrchestratorModel, elementStone, quotaConfigProblems, planCallsPerStep, DEFAULT_PLAN_CALLS_PER_STEP, UNKNOWN_COLOR } from "../scripts/model-tiers.mjs";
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

test("only the verified orchestrator family is an orchestrator (P2-A)", () => {
	assert.deepEqual(ROUTING.orchestrator_models, ["gemini-4-neon"]);
	for (const id of ["gemini-4-neon-high", "gemini-4-neon-low", "gemini-4-neon-xhigh", "gemini-4-neon"]) assert.equal(isOrchestratorModel(id, ROUTING), true, id);
	// Pro tier or a `pro`-name pattern is not enough: unverified codenames are not orchestrators.
	for (const id of ["gemini-2.5-pro", "gemini-3-pro", "gemini-3.1-pro-preview", "gemini-4-proton-high", "gemini-4-promethium-high", "gemini-4-cobalt-high", "gemini-4-krypton-medium", "gemini-4-carbon-high", "gemini-4-argon-high", "gemini-4-hydrogen-high", "gemini-4-gluon-low", "gemini-4-ultra-high", "gemini-4-mystery"]) assert.equal(isOrchestratorModel(id, ROUTING), false, id);
	// P2-A: matching the element codename alone wrongly accepted a different version or a missing prefix.
	for (const id of ["gemini-2.5-neon", "gemini-3-neon-high", "gemini-4.1-neon", "gemini-4.5-neon-high", "gemini-5-neon-high", "neon", "neon-high", "gemini-4-neon-orchestrator", "Orchestrator (Gemini 4 Neon)"]) assert.equal(isOrchestratorModel(id, ROUTING), false, id);
});

test("P2-A: versioned or prefix-less Neon sessions never run protected work or Neon gates", () => {
	for (const session of ["gemini-2.5-neon", "gemini-3-neon-high", "gemini-4.1-neon", "gemini-4.5-neon-high", "gemini-5-neon-high", "neon", "neon-high"]) {
		const sensitive = classifyTask("개인정보 마스킹해줘", { modelName: session });
		assert.match(sensitive.action, /^refuse: sensitive task needs a direct Gemini 4 Neon session/, session);
		assert.equal(sensitive.gate_execution, "neon_session_required", session);
		assert.match(classifyTask("최종 리뷰해줘", { modelName: session }).action, /^refuse: needs gemini-4-neon-high/, session);
	}
	// The exact verified family still passes.
	const neon = classifyTask("최종 리뷰해줘", { modelName: "gemini-4-neon-high" });
	assert.match(neon.action, /^proceed in session/);
	assert.equal(neon.gate_execution, "in_session");
});

test("P1-1: pattern-classified pro sessions never run orchestrator gates or protected work", () => {
	for (const session of ["gemini-2.5-pro", "gemini-3-pro", "gemini-3.1-pro-preview", "gemini-4-proton-high", "gemini-4-promethium-high"]) {
		assert.match(classifyTask("최종 리뷰해줘", { modelName: session }).action, /^refuse: needs gemini-4-neon-high/, session);
		const sensitive = classifyTask("개인정보 마스킹해줘", { modelName: session });
		assert.match(sensitive.action, /^refuse: sensitive task needs a direct Gemini 4 Neon session/, session);
		assert.equal(sensitive.gate_execution, "neon_session_required", session);
	}
});

test("P2-1: unverified pro codenames keep a tier but are not Neon-equivalent for protected work", () => {
	for (const session of ["gemini-4-cobalt-high", "gemini-4-krypton-medium"]) {
		assert.equal(tierOf(session, ROUTING.model_aliases), "pro", session);
		assert.match(classifyTask("최종 리뷰해줘", { modelName: session }).action, /^refuse: needs gemini-4-neon-high/, session);
		const sensitive = classifyTask("개인정보 마스킹해줘", { modelName: session });
		assert.match(sensitive.action, /^refuse: sensitive task needs a direct Gemini 4 Neon session/, session);
		assert.equal(sensitive.gate_execution, "neon_session_required", session);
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

test("element stones normalize odd host model strings", () => {
	const colors = ROUTING.model_colors;
	assert.equal(elementStone("Gemini 4 Neon (High)", colors), "● Neon (#FF4E1A)");
	assert.equal(elementStone("models/gemini-4-neon-high", colors), "● Neon (#FF4E1A)");
	assert.equal(elementStone("gemini-4-neon-orchestrator", colors), "● Neon (#FF4E1A)");
	assert.equal(elementStone("Orchestrator (Gemini 4 Neon)", colors), "● Neon (#FF4E1A)");
	assert.equal(elementStone("123", colors), `● Unknown (${UNKNOWN_COLOR})`);
});

test("P3-3: stones next to a session show the active model, not the required one", () => {
	const hydrogen = classifyTask("최종 리뷰해줘", { modelName: "gemini-4-hydrogen-high" });
	assert.match(hydrogen.session_notice, /● Hydrogen \(#FF5FA2\)$/);
	assert.equal(hydrogen.session_model_stone, "● Hydrogen (#FF5FA2)");
	assert.equal(classifyTask("최종 리뷰해줘", { modelName: "gemini-4-neon-low" }).session_model_stone, "● Neon (#FF4E1A)");
	assert.equal(classifyTask("최종 리뷰해줘", {}).session_model_stone, `● Unknown (${UNKNOWN_COLOR})`);
});

test("P3-5: retirement is detected by family/element pattern, not exact string only", () => {
	const report = tierReport(["gemini-3.8-flash-preview", "gemini-4.1-argon", "gemini-4-neon-high"], ROUTING);
	assert.deepEqual(report.retired, ["gemini-3.8-flash-preview", "gemini-4.1-argon"]);
	assert.deepEqual(report.unknown, []);
});

test("model-routing.json: one alias table plus orchestrator/retired/tier/color tables", () => {
	assert.deepEqual(Object.keys(ROUTING.model_aliases).sort(), ["flash", "flash-lite", "other", "pro"]);
	assert.equal(ROUTING.tier_models.pro, ROUTING.roles.default.model.replace(/-(low|medium|high|xhigh)$/, ""));
	assert.deepEqual(ROUTING.orchestrator_models, ["gemini-4-neon"]);
	assert.ok(ROUTING.model_aliases.pro.includes("cobalt") && ROUTING.model_aliases.pro.includes("krypton"));
	assert.ok(!ROUTING.orchestrator_models.includes("cobalt"));
	assert.deepEqual(ROUTING.retired_models, ["gemini-4-argon", "gemini-3.8-flash"]);
	assert.equal(ROUTING.model_colors.unknown, "#8A93A6");
	assert.match(ROUTING.model_colors_note, /No emoji/);
});

test("P2-3: quotaConfigProblems reports every unreadable or missing shape", () => {
	assert.deepEqual(quotaConfigProblems(ROUTING), []);
	const { plan_calls_per_step: _omit, ...poolNoCalls } = ROUTING.quota_pool;
	const { default: _noDefault, ...weightsNoDefault } = ROUTING.model_weights;
	for (const routing of [
		{},
		{ model_weights: ROUTING.model_weights },
		{ quota_pool: ROUTING.quota_pool },
		{ ...ROUTING, quota_pool: { ...ROUTING.quota_pool, plan: "ultra-5x" } },
		{ ...ROUTING, quota_pool: { ...ROUTING.quota_pool, confirm_threshold_share: "0.25" } },
		{ ...ROUTING, quota_pool: { ...ROUTING.quota_pool, confirm_threshold_share: 25 } },
		{ ...ROUTING, quota_pool: { ...ROUTING.quota_pool, confirm_threshold_share: 0 } },
		{ ...ROUTING, quota_pool: { ...ROUTING.quota_pool, pools: { ultra_5x: "325" } } },
		{ ...ROUTING, model_weights: { ...ROUTING.model_weights, carbon: -6 } },
		// P2-B: a new quota key must never be silently ignored.
		{ ...ROUTING, quota_pool: { ...ROUTING.quota_pool, plan_calls_per_step: 0 } },
		{ ...ROUTING, quota_pool: { ...ROUTING.quota_pool, plan_calls_per_step: -6 } },
		{ ...ROUTING, quota_pool: { ...ROUTING.quota_pool, plan_calls_per_step: "six" } },
		{ ...ROUTING, quota_pool: { ...ROUTING.quota_pool, plan_calls_per_step: 0.5 } },
		{ ...ROUTING, quota_pool: { ...ROUTING.quota_pool, plan_calls_per_step: null } },
		{ ...ROUTING, quota_pool: poolNoCalls },
		// P3-D: a malformed weight table must be visible.
		{ ...ROUTING, model_weights: [] },
		{ ...ROUTING, model_weights: weightsNoDefault },
	]) assert.ok(quotaConfigProblems(routing).length > 0, JSON.stringify(routing));
	assert.ok(quotaConfigProblems({ ...ROUTING, quota_pool: poolNoCalls }).some((p) => p.includes("plan_calls_per_step")));
	assert.ok(quotaConfigProblems({ ...ROUTING, model_weights: [] }).some((p) => p.includes("model_weights")));
	assert.ok(quotaConfigProblems({ ...ROUTING, model_weights: weightsNoDefault }).some((p) => p.includes("model_weights.default")));
});

test("P2-B: planCallsPerStep falls back to the documented default, never to 1", () => {
	const { plan_calls_per_step: _omit, ...poolNoCalls } = ROUTING.quota_pool;
	assert.equal(planCallsPerStep(ROUTING), 6);
	assert.equal(planCallsPerStep({ quota_pool: poolNoCalls }), 6);
	assert.equal(planCallsPerStep({ quota_pool: { plan_calls_per_step: 0 } }), 6);
	assert.equal(planCallsPerStep({ quota_pool: { plan_calls_per_step: -6 } }), 6);
	assert.equal(planCallsPerStep({ quota_pool: { plan_calls_per_step: "six" } }), 6);
	assert.equal(planCallsPerStep({ quota_pool: { plan_calls_per_step: 0.5 } }), 6);
	assert.equal(planCallsPerStep({ quota_pool: { plan_calls_per_step: null } }), 6);
	assert.equal(planCallsPerStep({ quota_pool: { plan_calls_per_step: 2 } }), 2);
	assert.equal(DEFAULT_PLAN_CALLS_PER_STEP, 6);
});

test("P3-A: retirement is version-inclusive, not element-wide", () => {
	assert.deepEqual(tierReport(["gemini-2.5-flash", "gemini-5-flash", "gemini-3.8-flash-lite", "gemini-4-argon-mini", "gemini-4-hydrogen"], ROUTING).retired, []);
	assert.deepEqual(
		tierReport(["gemini-3.8-flash", "gemini-3.8-flash-preview", "gemini-4-argon", "gemini-4.1-argon", "gemini-4-neon-high"], ROUTING).retired,
		["gemini-3.8-flash", "gemini-3.8-flash-preview", "gemini-4-argon", "gemini-4.1-argon"],
	);
});

test("doctor: quota config check reports the shipped config as ok", (t) => {
	const cleanHome = fs.mkdtempSync(path.join(os.tmpdir(), "lazyneon-quota-doctor-"));
	t.after(() => fs.rmSync(cleanHome, { recursive: true, force: true }));
	const res = spawnSync("node", [path.join(ROOT, "scripts", "doctor.mjs"), "--json"], {
		cwd: ROOT,
		encoding: "utf8",
		env: { ...process.env, HOME: cleanHome, USERPROFILE: cleanHome, LAZYNEON_OFFLINE: "1" },
	});
	assert.equal(res.status, 0, res.stderr);
	const check = JSON.parse(res.stdout).checks.find((c) => c.id === "antigravity.quota_config");
	assert.ok(check, "doctor must expose antigravity.quota_config");
	assert.equal(check.status, "ok", check.detail);
});