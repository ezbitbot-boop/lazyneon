/**
 * test/carbon-notice.test.mjs
 *
 * Carbon weight notice (item 2): Korean+English relative-weight notice wherever classify-task
 * recommends or switches to Carbon; Carbon stays at medium.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { elementName } from "../scripts/model-tiers.mjs";
import { carbonWeightNotice, classifyTask } from "../scripts/classify-task.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROUTING = JSON.parse(fs.readFileSync(path.join(ROOT, "skills", "ulw", "references", "model-routing.json"), "utf8"));
const KNOWN = { modelName: "unknown" };

test("carbon_notice: Korean+English weight notice on two-stage pixel art, kits and the long_context fallback", () => {
	for (const prompt of ["사진을 도트로 변환해줘", "도트 게임 키트 만들어줘", "analyze the entire codebase all files"]) {
		const r = classifyTask(prompt, KNOWN);
		assert.ok(r.carbon_notice, prompt);
		assert.match(r.carbon_notice, /6x/, prompt);
		assert.ok(r.carbon_notice.includes("Carbon"), prompt);
		assert.match(r.carbon_notice, /단계/, prompt); // Korean
		assert.match(r.carbon_notice, /per step/, prompt); // English
		assert.match(r.carbon_notice, /medium/, prompt);
	}
	assert.equal(classifyTask("implement the login form", KNOWN).carbon_notice, null);
	assert.match(carbonWeightNotice(ROUTING.model_weights), /6x Hydrogen/);
});

test("P3-2: the Carbon weight in the notice is derived from model_weights, not a literal", () => {
	assert.match(carbonWeightNotice({ hydrogen: 1, carbon: 8 }), /8x Hydrogen/);
	assert.match(carbonWeightNotice({ hydrogen: 2, carbon: 6 }), /3x Hydrogen/);
	assert.match(carbonWeightNotice({}), /1x Hydrogen/);
	assert.match(carbonWeightNotice(ROUTING.model_weights), /6x Hydrogen/);
});

test("carbon_notice: Carbon stays at medium everywhere it is configured", () => {
	for (const role of ["pixel_art_fix", "pixel_art_kit"]) assert.match(ROUTING.roles[role].model, /-medium$/, role);
	assert.equal(ROUTING.roles.long_context.fallback, "gemini-4-carbon-medium");
	for (const prompt of ["사진을 도트로 변환해줘", "도트 게임 키트 만들어줘", "analyze the entire codebase all files"]) {
		const r = classifyTask(prompt, KNOWN);
		for (const model of [r.model, ...r.steps.map((s) => s.model)]) {
			if (elementName(model) === "carbon") assert.match(model, /-medium$/, `${prompt}: ${model}`);
		}
	}
});