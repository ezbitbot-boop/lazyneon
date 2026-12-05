/**
 * test/cache-prefix.test.mjs
 *
 * Cache-stable injected prefix (item 3): stable rules/model/config/scaffold content first,
 * dynamic scope/pins/handoff next, per-run clock last; no timestamp in the stable prefix.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { runtimeContext, staticPrefix } from "../scripts/session_start.mjs";

test("runtimeContext: stable prefix first, per-run clock last", (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lazyneon-prefix-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	assert.equal(staticPrefix(), "");
	const first = runtimeContext({ cwd: dir, modelName: "gemini-4-neon-high" });
	const second = runtimeContext({ cwd: dir, modelName: "gemini-4-neon-high" });
	const lines = first.split("\n");
	assert.match(lines.at(-1), /^세션 시작 시각\(UTC\): \S+\. 시간 민감/);
	// Everything before the clock is identical across runs; the clock is the only volatile tail.
	const strip = (text) => text.replace(/세션 시작 시각\(UTC\): \S+/, "세션 시작 시각(UTC): <time>");
	assert.equal(strip(first), strip(second));
	for (const [before, after] of [
		["세션 모델:", "### 범위 잠금"],
		["### 범위 잠금", "### 고정 식별자"],
		["### 고정 식별자", "Handoff evidence"],
		["Handoff evidence", "세션 시작 시각(UTC):"],
	]) {
		assert.ok(first.indexOf(before) >= 0 && first.indexOf(before) < first.indexOf(after), `${before} must precede ${after}`);
	}
	assert.doesNotMatch(first.slice(0, first.indexOf("### 범위 잠금")), /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, "no timestamp in the stable prefix");
});