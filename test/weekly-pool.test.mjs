/**
 * test/weekly-pool.test.mjs
 *
 * Weekly-pool awareness (item 1): weighted step estimate against a configurable weekly pool,
 * confirmation above a configurable threshold. Config weights are [미측정]; no network call.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { elementName, poolPlan, planCallsPerStep } from "../scripts/model-tiers.mjs";
import { classifyTask } from "../scripts/classify-task.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROUTING = JSON.parse(fs.readFileSync(path.join(ROOT, "skills", "ulw", "references", "model-routing.json"), "utf8"));
const KNOWN = { modelName: "unknown" };
const CALLS = ROUTING.quota_pool.plan_calls_per_step;
const weightSum = (models) => models.reduce((sum, model) => sum + (ROUTING.model_weights[elementName(model)] ?? ROUTING.model_weights.default), 0);

test("weekly_pool: weighted step estimate against the configured pool, no confirmation below threshold", () => {
	const r = classifyTask("이 PR 리뷰해줘", KNOWN);
	assert.ok(r.weekly_pool, "weekly_pool is part of the plan output");
	assert.equal(r.weekly_pool.unit, ROUTING.quota_pool.unit);
	assert.equal(r.weekly_pool.pool, "ultra_5x");
	assert.equal(r.weekly_pool.pool_units, 325);
	assert.equal(r.weekly_pool.units, weightSum(r.steps.map((s) => s.model)) * CALLS);
	assert.equal(r.weekly_pool.share, r.weekly_pool.units / 325);
	assert.equal(r.weekly_pool.confirm_threshold_share, ROUTING.quota_pool.confirm_threshold_share);
	assert.equal(r.weekly_pool.confirmation_required, false);
	assert.equal(r.weekly_pool.notice, null);
	assert.equal(r.weekly_pool.config_errors, null);
});

test("P2-2: the defaults fire confirmation on realistic heavy plans", () => {
	for (const prompt of ["도트 게임 키트 만들어줘", "사진을 도트로 변환해줘", "refactor every module across the repo in parallel lanes then final review"]) {
		const r = classifyTask(prompt, KNOWN);
		assert.ok(r.weekly_pool.share_percent > r.weekly_pool.confirm_threshold_share * 100, `${prompt}: ${r.weekly_pool.share_percent}%`);
		assert.equal(r.weekly_pool.confirmation_required, true, prompt);
		assert.match(r.weekly_pool.notice, /사용자 확인이 필요하다/, prompt);
		assert.equal(r.weekly_pool.config_errors, null, prompt);
	}
	// A routine single-session review stays below the threshold and is not confirmed.
	assert.equal(classifyTask("이 PR 리뷰해줘", KNOWN).weekly_pool.confirmation_required, false);
});

test("weekly_pool: confirmation is required above the configured threshold", () => {
	const routing = {
		model_weights: ROUTING.model_weights,
		quota_pool: { ...ROUTING.quota_pool, plan: "ultra_5x", confirm_threshold_share: 0.01 },
	};
	const plan = poolPlan(["gemini-4-carbon-high", "gemini-4-carbon-high", "gemini-4-neon-high"], routing);
	assert.equal(plan.units, 15);
	assert.equal(plan.steps, 3);
	assert.deepEqual(plan.by_model, { carbon: 12, neon: 3 });
	assert.equal(plan.share_percent, 4.62);
	assert.equal(plan.confirmation_required, true);
	assert.match(plan.notice, /사용자 확인이 필요하다/);
	assert.match(plan.notice, /\[미측정\]/);
});

test("weekly_pool: the 20x pool is configurable and scales the share", () => {
	const plan = poolPlan(["gemini-4-neon-high"], { ...ROUTING, quota_pool: { ...ROUTING.quota_pool, plan: "ultra_20x" } });
	assert.equal(plan.pool, "ultra_20x");
	assert.equal(plan.pool_units, 1300);
	assert.equal(plan.units, 3);
});

test("P2-3: an invalid or missing pool config fails closed, never silently disables confirmation", () => {
	const cases = [
		{ model_weights: ROUTING.model_weights, quota_pool: { ...ROUTING.quota_pool, plan: "ultra-5x" } },
		{ model_weights: ROUTING.model_weights, quota_pool: { ...ROUTING.quota_pool, confirm_threshold_share: "0.25" } },
		{ model_weights: ROUTING.model_weights, quota_pool: { ...ROUTING.quota_pool, confirm_threshold_share: 25 } },
		{ model_weights: ROUTING.model_weights, quota_pool: { ...ROUTING.quota_pool, confirm_threshold_share: 0 } },
		{ model_weights: ROUTING.model_weights, quota_pool: { ...ROUTING.quota_pool, pools: { ultra_5x: "325" } } },
		{ model_weights: ROUTING.model_weights, quota_pool: null },
		{ quota_pool: ROUTING.quota_pool, model_weights: { ...ROUTING.model_weights, carbon: -6 } },
		{ quota_pool: ROUTING.quota_pool, model_weights: null },
	];
	for (const routing of cases) {
		const plan = poolPlan(["gemini-4-carbon-high"], { ...ROUTING, ...routing });
		assert.equal(plan.confirmation_required, true, JSON.stringify(routing));
		assert.ok(Array.isArray(plan.config_errors) && plan.config_errors.length > 0, JSON.stringify(routing));
		assert.match(plan.notice, /fail-closed/, JSON.stringify(routing));
	}
});

test("P2-B: a missing or malformed plan_calls_per_step fails closed and never shrinks the estimate to 1", () => {
	const { plan_calls_per_step: _omit, ...poolNoCalls } = ROUTING.quota_pool;
	for (const value of [0, -6, "six", 0.5, null, undefined, []]) {
		const routing = { ...ROUTING, quota_pool: { ...ROUTING.quota_pool, plan_calls_per_step: value } };
		const calls = planCallsPerStep(routing);
		assert.equal(calls, 6, `fallback for ${String(value)}`); // documented default, never 1
		const plan = poolPlan([{ model: "gemini-4-carbon-high", calls }], routing);
		assert.equal(plan.confirmation_required, true, `fail-closed for ${String(value)}`);
		assert.ok(plan.config_errors.some((e) => e.includes("plan_calls_per_step")), `names the key for ${String(value)}`);
	}
	// A missing key is the same failure, and a valid fraction ≥ 1 is honoured.
	const missing = { ...ROUTING, quota_pool: poolNoCalls };
	assert.equal(planCallsPerStep(missing), 6);
	assert.equal(poolPlan([{ model: "gemini-4-carbon-high", calls: planCallsPerStep(missing) }], missing).confirmation_required, true);
	assert.equal(poolPlan([{ model: "gemini-4-neon-high", calls: 2 }], { ...ROUTING, quota_pool: { ...ROUTING.quota_pool, plan_calls_per_step: 2 } }).units, 6);
});

test("model-routing.json: one weight table, configurable pools, unverified source marked", () => {
	assert.equal(ROUTING.model_weights.hydrogen, 1);
	assert.ok(ROUTING.model_weights.carbon >= 6 * ROUTING.model_weights.hydrogen);
	assert.equal(typeof ROUTING.model_weights.default, "number");
	assert.match(ROUTING.model_weights_note, /미측정/);
	assert.match(ROUTING.quota_pool.source, /unverified/);
	for (const pool of ["ultra_5x", "ultra_20x"]) assert.equal(typeof ROUTING.quota_pool.pools[pool], "number", pool);
});