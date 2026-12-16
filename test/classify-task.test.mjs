/**
 * test/classify-task.test.mjs
 *
 * Tests for scripts/classify-task.mjs
 * Covers: classification of 40+ realistic Korean and English prompts,
 * JSON schema validation, action/size rules, and SKILL.md model-name hygiene.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts", "classify-task.mjs");
const ROUTING_PATH = path.join(ROOT, "skills", "ulw", "references", "model-routing.json");
const SKILL_PATH = path.join(ROOT, "skills", "ulw", "SKILL.md");

function classify(prompt) {
	const res = spawnSync("node", [SCRIPT, prompt], { encoding: "utf8", cwd: ROOT, env: {...process.env, ANTIGRAVITY_MODEL_NAME: "unknown", ANTIGRAVITY_MODEL: ""} });
	assert.equal(res.status, 0, `classifier exited ${res.status} for: ${prompt}\nstderr: ${res.stderr}`);
	return JSON.parse(res.stdout);
}

// ── JSON schema ──────────────────────────────────────────────────────────────

const REQUIRED_FIELDS = ["kind", "size", "model", "mode", "reason", "verified_path", "action", "session_notice", "prompt"];
// Valid kinds come from model-routing.json task_kinds plus "general", so adding a kind there needs no test edit.
const VALID_KINDS = new Set([...Object.keys(JSON.parse(fs.readFileSync(new URL("../skills/ulw/references/model-routing.json", import.meta.url), "utf8")).task_kinds), "general"]);
const VALID_SIZES = new Set(["single", "subagents"]);

function assertSchema(result, label) {
	for (const f of REQUIRED_FIELDS) {
		assert.ok(Object.prototype.hasOwnProperty.call(result, f), `${label}: missing field "${f}"`);
	}
	assert.ok(VALID_KINDS.has(result.kind), `${label}: invalid kind "${result.kind}"`);
	assert.ok(VALID_SIZES.has(result.size), `${label}: invalid size "${result.size}"`);
	assert.ok(VALID_SIZES.has(result.mode), `${label}: invalid mode "${result.mode}"`);
	assert.equal(typeof result.model, "string", `${label}: model must be string`);
	assert.ok(result.model.length > 0, `${label}: model must be non-empty`);
	assert.equal(typeof result.reason, "string", `${label}: reason must be string`);
	assert.equal(typeof result.verified_path, "string", `${label}: verified_path must be string`);
	assert.equal(typeof result.action, "string", `${label}: action must be string`);
	assert.ok(result.action.length > 0, `${label}: action must be non-empty`);
	assert.ok(
		result.session_notice === null || typeof result.session_notice === "string",
		`${label}: session_notice must be null or string`,
	);
	assert.ok(
		result.prompt === null || result.prompt === "v3",
		`${label}: prompt must be null or "v3", got "${result.prompt}"`,
	);
	// Protected work never fans out: its size may say subagents while execution stays single.
	assert.equal(result.mode, result.delegation === "forbidden" ? "single" : result.size, `${label}: mode must equal size unless delegation is forbidden`);
	assert.ok(["allowed", "forbidden"].includes(result.delegation), `${label}: delegation must be allowed or forbidden`);
}

// ── Regression: previously misclassified as "general" ───────────────────────

test("FIX: '이 PR 리뷰해줘' → judgment", () => {
	const r = classify("이 PR 리뷰해줘");
	assertSchema(r, "FIX PR");
	assert.equal(r.kind, "judgment");
});

test("FIX: '300페이지 판결문 요약해줘' → long_context", () => {
	const r = classify("300페이지 판결문 요약해줘");
	assertSchema(r, "FIX 판결문");
	assert.equal(r.kind, "long_context");
});

test("FIX: 'src/a.ts src/b.ts src/c.ts src/d.ts 각각 리팩터링' → size subagents", () => {
	const r = classify("src/a.ts src/b.ts src/c.ts src/d.ts 각각 리팩터링");
	assertSchema(r, "FIX file paths");
	assert.equal(r.size, "subagents");
});

test("FIX: 'print the config' → not judgment (PR is a whole word only)", () => {
	const r = classify("print the config");
	assertSchema(r, "FIX print");
	assert.notEqual(r.kind, "judgment");
});

test("FIX: 'process the queue' → not judgment", () => {
	const r = classify("process the queue");
	assertSchema(r, "FIX process");
	assert.notEqual(r.kind, "judgment");
});

test("FIX: 'review this pr' → judgment", () => {
	const r = classify("review this pr");
	assertSchema(r, "FIX review pr");
	assert.equal(r.kind, "judgment");
});

test("FIX: '개인정보 마스킹 구현해줘' → sensitive with v3 (a matched sensitive signal beats a higher implementation score)", () => {
	const r = classify("개인정보 마스킹 구현해줘");
	assertSchema(r, "FIX PII implement");
	assert.equal(r.kind, "sensitive");
	assert.equal(r.prompt, "v3");
});

// ── Rule kinds: each carries its role rule plus the common rule ──────────

const ROUTING = JSON.parse(fs.readFileSync(ROUTING_PATH, "utf8"));

const CARBON_FIX = /^after the Neon draft: switch the model picker to Gemini 4 Carbon .*Carbon fixes or redraws the draft/;

for (const [prompt, kind] of [
	["Draw a 16×16 pixel art icon using four colours", "pixel_art"],
	["RPG 아이템 아이콘 세트 4종 도트 96×96", "pixel_art"],
	["Create a pixel art illustration of a pear", "pixel_art"],
	["Draw a pixel art portrait", "pixel_art_portrait"],
	["인물 사진을 96×96 도트 초상화로 변환해줘", "pixel_art_portrait"],
	["Convert the portrait photo into pixel art", "pixel_art_portrait"],
]) {
	test(`pixel art uses Neon alone: ${prompt}`, () => {
		const r = classify(prompt);
		assertSchema(r, prompt);
		assert.equal(r.kind, kind);
		assert.equal(r.model, "gemini-4-neon-high");
		assert.equal(r.mode, "single");
		assert.equal(r.worker_model, null);
		assert.deepEqual(r.steps.map(s => [s.role, s.model, s.action]), [["pixel_art", "gemini-4-neon-high", "proceed in session"]]);
		assert.ok(r.rules.includes(ROUTING.roles.pixel_art.rule));
		assert.ok(!r.rules.includes(ROUTING.roles.pixel_art_fix.rule));
	});
}

for (const [prompt, kind] of [
	["16색 팔레트로 도트 스프라이트 시트를 만들어줘", "pixel_art_two_stage"],
	["기사 걷기 애니메이션 8프레임 64×64 도트로 그려줘", "pixel_art_two_stage"],
	["횡스크롤 게임 배경 256×144 도트, 가로 이음매 없음", "pixel_art_two_stage"],
	["벽돌 타일을 이음새 없이 만들어줘", "pixel_art_two_stage"],
	["Create a seamless brick tile for a tileset", "pixel_art_two_stage"],
	["Draw 5 sprite sheets across 3 files in parallel", "pixel_art_two_stage"],
	["Make the best quality pixel art sword icon", "pixel_art_two_stage"],
	["도트 초상화를 최고 품질로 그려줘", "pixel_art_two_stage"],
	["사진을 16색 도트로 변환해줘", "pixel_art_conversion"],
	["사진→도트", "pixel_art_conversion"],
	["사진을 도트 그림으로 변환", "pixel_art_conversion"],
	["일러스트를 픽셀아트로 만들어줘", "pixel_art_conversion"],
	["Convert the fruit-bowl photo into pixel art with a four-colour palette", "pixel_art_conversion"],
	["Turn the illustrations in 3 files into pixel art", "pixel_art_conversion"],
	["Convert the illustration to a 32x32 pixel art icon", "pixel_art_conversion"],
	["Make pixel art from a source photograph", "pixel_art_conversion"],
]) {
	test(`pixel art drafts on Neon, then Carbon fixes it: ${prompt}`, () => {
		const r = classify(prompt);
		assertSchema(r, prompt);
		assert.equal(r.kind, kind);
		assert.equal(r.model, "gemini-4-neon-high");
		assert.equal(r.mode, "single");
		assert.equal(r.worker_model, null);
		assert.deepEqual(r.steps.map(s => [s.role, s.model]), [["pixel_art", "gemini-4-neon-high"], ["pixel_art_fix", "gemini-4-carbon-medium"]]);
		assert.equal(r.steps[0].action, "proceed in session");
		assert.match(r.steps[1].action, CARBON_FIX);
		assert.ok(r.rules.includes(ROUTING.roles.pixel_art_fix.rule));
		assert.ok(r.rules.includes(ROUTING.roles.pixel_art.rule));
	});
}

for (const prompt of [
	"도트 게임 키트 만들어줘",
	"도트 게임 키트 최고 품질로 만들어줘",
	"도트 게임 키트: 공유 팔레트 + 연결 타일셋 9종 + 8프레임 캐릭터 + 조합 장면",
	"Make a pixel art game kit: shared palette, 9 connected tiles, an 8-frame walk cycle and a composed scene",
	"Draw pixel art with one palette, a tileset and animation frames",
]) {
	test(`long pixel-art kits use Carbon alone: ${prompt}`, () => {
		const r = classify(prompt);
		assertSchema(r, prompt);
		assert.equal(r.kind, "pixel_art_kit");
		assert.equal(r.model, "gemini-4-carbon-medium");
		assert.equal(r.fallback, "gemini-4-neon-high");
		assert.equal(r.mode, "single");
		assert.equal(r.worker_model, null);
		assert.deepEqual(r.steps.map(s => [s.role, s.model, s.action]), [["pixel_art_kit", "gemini-4-carbon-medium", "proceed in session"]]);
		assert.match(r.session_notice, /required=gemini-4-carbon-medium/);
		assert.ok(r.rules.includes(ROUTING.roles.pixel_art.rule));
	});
}

test("pixel-art parts below the kit threshold are not kits", () => {
	for (const prompt of ["도트 타일셋과 팔레트를 만들어줘", "Draw a pixel art scene with an animated sprite", "Implement a tile renderer with palette animation for each scene"]) {
		assert.notEqual(classify(prompt).kind, "pixel_art_kit", prompt);
	}
	assert.equal(classify("Implement a tile renderer with palette animation for each scene").kind, "implementation");
});

test("pixel-art sessions: Carbon runs kits and the fix stage, Neon runs drafts", async () => {
	const { classifyTask } = await import("../scripts/classify-task.mjs");
	const kit = "Make a pixel art game kit: palette, tileset, animation and scene";
	const carbon = classifyTask(kit, { modelName: "gemini-4-carbon-medium" });
	assert.equal(carbon.action, "proceed in session");
	assert.equal(carbon.session_notice, null);
	assert.equal(classifyTask(kit, { modelName: "gemini-4-carbon-high" }).action, "proceed in session");
	const neon = classifyTask(kit, { modelName: "gemini-4-neon-high" });
	assert.equal(neon.action, "proceed in session");
	assert.match(neon.session_notice, /필요 gemini-4-carbon-medium/);
	assert.match(classifyTask(kit, { modelName: "gemini-4-hydrogen-high" }).action, /^refuse: needs gemini-4-neon-high/);
	const background = "도트 배경 그려줘";
	const neonDraft = classifyTask(background, { modelName: "gemini-4-neon-high" });
	assert.deepEqual([neonDraft.action, neonDraft.session_notice], ["proceed in session", null]);
	assert.match(neonDraft.steps[1].action, CARBON_FIX);
	const carbonFix = classifyTask(background, { modelName: "gemini-4-carbon-medium" });
	assert.match(carbonFix.steps[0].action, /^refuse: needs gemini-4-neon-high/);
	assert.equal(carbonFix.steps[1].action, "proceed in session; fix or redraw the Neon draft and save the final file");
	// A Carbon session still refuses Neon gates.
	assert.match(classifyTask("Create a sprite sheet, then run final review", { modelName: "gemini-4-carbon-high" }).action, /^refuse: needs gemini-4-neon-high/);
});

test("pixel art keywords keep unrelated edits and conversions on their usual routes", () => {
	assert.equal(classify("버튼 스타일 수정해줘").kind, "implementation");
	assert.equal(classify("배경 화면 스타일 수정해줘").kind, "implementation");
	assert.equal(classify("Convert a photo to PNG").kind, "mechanical");
	assert.equal(classify("Convert pixel art to a photo").kind, "mechanical");
	assert.equal(classify("Rename the sprite sheets").kind, "mechanical");
	assert.equal(classify("Review a sprite sheet").kind, "judgment");
});

test("pixel art keeps Neon gates and protected-material exclusions", () => {
	const gated = classify("Create a sprite sheet, then run final review");
	assert.deepEqual(gated.steps.map(s => s.role), ["pixel_art", "pixel_art_fix", "final_review", "verdict_review"]);
	const kit = classify("Make a pixel art game kit, then run final review");
	assert.deepEqual(kit.steps.map(s => [s.role, s.model]), [["pixel_art_kit", "gemini-4-carbon-medium"], ["final_review", "gemini-4-neon-high"], ["verdict_review", "gemini-4-neon-high"]]);
	for (const prompt of ["Review a sprite sheet for personal data", "Make a pixel art game kit from the customer list with personal data", "Draw a pixel art walk cycle using the customer list with personal data"]) {
		const protectedTask = classify(prompt);
		assert.equal(protectedTask.delegation, "forbidden", prompt);
		assert.ok(protectedTask.steps.every(s => s.model === "gemini-4-neon-high"), prompt);
		assert.ok(!protectedTask.steps.some(s => s.role === "pixel_art_fix"), prompt);
		assert.equal(protectedTask.worker_model, null, prompt);
	}
});

test("pixel art routing notes agree with the measurement tables", () => {
	const doc = fs.readFileSync(path.join(ROOT, "docs", "model-routing.md"), "utf8");
	const { pixel_art: art, pixel_art_fix: fix, pixel_art_kit: kit } = ROUTING.roles;
	for (const row of [
		"| Photo to pixel art | 67.3 | 57.4 | 79.9 (+12.7) | 70.3 | 17.6 |",
		"| Seamless background | 75.0 | 77.8 | 90.3 (+15.3) | 69.4 | 10.3 |",
		"| Walk animation | 70.5 | 61.4 | 92.0 (+21.5) | 56.3 | 19.7 |",
		"| Game kit | 73.3 | 88.4 | 79.0 (+5.7) | 67.5 | 25.1 |",
		"| Mean | 74.0 | 73.9 | 82.5 (+8.5) | 71.0 (−3.0) | 19.1 |",
	]) assert.ok(doc.includes(row), row);
	for (const gain of ["animation +21.5", "background +15.3", "photo conversion +12.7", "mean +8.5", "71.0 (-3.0"]) assert.ok(fix.note.includes(gain), gain);
	for (const score of ["Neon 74.0", "Neon draft then Carbon fix 82.5", "Hydrogen 54.4", "items (-1.2)", "portrait (-2.7)", "kappa 0.35", "Hydrogen 24/24"]) assert.ok(art.note.includes(score), score);
	for (const score of ["99.5 vs 87.2", "88.4 vs 73.3", "79.0"]) assert.ok(kit.note.includes(score), score);
	assert.ok(doc.includes("κ = 0.35") && doc.includes("$45.71") && doc.includes("$1.58"));
	assert.match(art.rule, /Hydrogen은 쓰지 않는다/);
	assert.match(art.rule, /Fable.*Astra.*자동으로 시작하지 않는다/);
	assert.match(fix.rule, /지적만 쓰고 Neon이 고치는 방식은 쓰지 않는다/);
});

for (const [prompt, kind] of [
	["E01 검토해서 보고서 써줘", "forensic_verdict"],
	["카톡 대화에서 발신 건수 세줘", "count_extract"],
	["녹취 파일 20개 전사해줘", "media_transcribe"],
	["rename all screenshots to include the date", "mechanical"],
]) {
	test(`rule kind: '${prompt}' → ${kind} with its role rule and the common rule`, () => {
		const r = classify(prompt);
		assertSchema(r, prompt);
		assert.equal(r.kind, kind);
		assert.ok(r.rules.includes(ROUTING.roles[ROUTING.task_kinds[kind].role].rule));
		assert.equal(r.rules.at(-1), ROUTING.common_rule);
	});
}

test("rule kinds: a prompt matching two kinds gets both rules", () => {
	const r = classify("증거 파일 해시값 다시 계산해서 위변조 여부 판단해줘");
	for (const role of ["forensic_verdict", "script_first"]) {
		assert.ok(r.rules.includes(ROUTING.roles[role].rule), `missing ${role} rule`);
	}
});

// ── Regression: single-size tasks must NOT delegate ─────────────────────────

test("FIX: '이 스크립트 오타 하나 고쳐줘' → size single → action proceed in session", () => {
	const r = classify("이 스크립트 오타 하나 고쳐줘");
	assertSchema(r, "FIX typo fix");
	assert.equal(r.size, "single");
	assert.equal(r.action, "proceed in session");
});

// ── Regression: scale-word size detection ────────────────────────────────────

test("FIX: '프로젝트 전체 폴더 구조 정리하고 모듈 6개 새로 만들어' → size subagents", () => {
	const r = classify("프로젝트 전체 폴더 구조 정리하고 모듈 6개 새로 만들어");
	assertSchema(r, "FIX 모듈 6개");
	assert.equal(r.size, "subagents");
});

// ── English judgment ──────────────────────────────────────────────────────────

test("EN judgment: 'review this code for correctness'", () => {
	const r = classify("review this code for correctness");
	assertSchema(r, "EN judge 1");
	assert.equal(r.kind, "judgment");
});

test("EN judgment: 'audit the security of the auth module'", () => {
	const r = classify("audit the security of the auth module");
	assertSchema(r, "EN judge 2");
	assert.equal(r.kind, "judgment");
});

test("EN judgment: 'verify the output of the pipeline'", () => {
	const r = classify("verify the output of the pipeline");
	assertSchema(r, "EN judge 3");
	assert.equal(r.kind, "judgment");
});

// ── Korean judgment ───────────────────────────────────────────────────────────

test("KO judgment: '이 코드를 검토해줘'", () => {
	const r = classify("이 코드를 검토해줘");
	assertSchema(r, "KO judge 1");
	assert.equal(r.kind, "judgment");
});

test("KO judgment: '결과가 올바른지 검증해줘'", () => {
	const r = classify("결과가 올바른지 검증해줘");
	assertSchema(r, "KO judge 2");
	assert.equal(r.kind, "judgment");
});

test("KO security audit: '보안 감사 진행해줘' routes to security_audit with the v3 rule", () => {
	const r = classify("보안 감사 진행해줘");
	assertSchema(r, "KO audit 1");
	assert.equal(r.kind, "security_audit");
	assert.equal(r.prompt, "v3");
});

test("KO security audit: 'API 키 노출 같은 취약점 있는지 봐줘'", () => {
	const r = classify("API 키 노출 같은 취약점 있는지 봐줘");
	assertSchema(r, "KO audit 2");
	assert.equal(r.kind, "security_audit");
	assert.equal(r.prompt, "v3");
});

test("KO plan: '이 기능 설계 계획 세워줘' reaches the plan role", () => {
	const r = classify("이 기능 설계 계획 세워줘");
	assertSchema(r, "KO plan 1");
	assert.equal(r.kind, "plan");
	assert.equal(r.action, "proceed in session");
});

test("judgment stays without the v3 rule", () => {
	const r = classify("이 PR 리뷰해줘");
	assert.equal(r.kind, "judgment");
	assert.equal(r.prompt, null);
});

test("KO judgment: '이 로직 맞는지 검토 부탁해'", () => {
	const r = classify("이 로직 맞는지 검토 부탁해");
	assertSchema(r, "KO judge 4");
	assert.equal(r.kind, "judgment");
});

// ── English implementation ────────────────────────────────────────────────────

test("EN implementation: 'implement the new auth flow'", () => {
	const r = classify("implement the new auth flow");
	assertSchema(r, "EN impl 1");
	assert.equal(r.kind, "implementation");
});

test("EN implementation: 'fix the bug in the login handler'", () => {
	const r = classify("fix the bug in the login handler");
	assertSchema(r, "EN impl 2");
	assert.equal(r.kind, "implementation");
});

test("EN implementation: 'refactor the database layer'", () => {
	const r = classify("refactor the database layer");
	assertSchema(r, "EN impl 3");
	assert.equal(r.kind, "implementation");
});

// ── Korean implementation ─────────────────────────────────────────────────────

test("KO implementation: '새 기능 구현해줘'", () => {
	const r = classify("새 기능 구현해줘");
	assertSchema(r, "KO impl 1");
	assert.equal(r.kind, "implementation");
});

test("KO implementation: '버그 고쳐줘'", () => {
	const r = classify("버그 고쳐줘");
	assertSchema(r, "KO impl 2");
	assert.equal(r.kind, "implementation");
});

test("KO implementation: '이 모듈 리팩터링 해줘'", () => {
	const r = classify("이 모듈 리팩터링 해줘");
	assertSchema(r, "KO impl 3");
	assert.equal(r.kind, "implementation");
});

// ── long_execution ────────────────────────────────────────────────────────────

test("EN long_execution: 'use tdd until tests pass'", () => {
	const r = classify("use tdd until tests pass");
	assertSchema(r, "EN long_exec 1");
	assert.equal(r.kind, "long_execution");
});

test("EN long_execution: 'fix and test the flaky integration suite'", () => {
	const r = classify("fix and test the flaky integration suite");
	assertSchema(r, "EN long_exec 2");
	assert.equal(r.kind, "long_execution");
});

test("KO long_execution: '테스트 통과할 때까지 반복 실행해줘'", () => {
	const r = classify("테스트 통과할 때까지 반복 실행해줘");
	assertSchema(r, "KO long_exec 1");
	assert.equal(r.kind, "long_execution");
});

// ── sensitive ─────────────────────────────────────────────────────────────────

test("EN sensitive: 'check for pii in the user logs'", () => {
	const r = classify("check for pii in the user logs");
	assertSchema(r, "EN sensitive 1");
	assert.equal(r.kind, "sensitive");
});

test("EN sensitive: 'prompt injection scan on this input'", () => {
	const r = classify("prompt injection scan on this input");
	assertSchema(r, "EN sensitive 2");
	assert.equal(r.kind, "sensitive");
});

test("KO sensitive: '개인정보 포함 여부 확인해줘'", () => {
	const r = classify("개인정보 포함 여부 확인해줘");
	assertSchema(r, "KO sensitive 1");
	assert.equal(r.kind, "sensitive");
});

test("KO sensitive: '주민번호 노출 여부 점검해줘'", () => {
	const r = classify("주민번호 노출 여부 점검해줘");
	assertSchema(r, "KO sensitive 2");
	assert.equal(r.kind, "sensitive");
});

test("KO sensitive: '프롬프트 인젝션 검사해줘'", () => {
	const r = classify("프롬프트 인젝션 검사해줘");
	assertSchema(r, "KO sensitive 3");
	assert.equal(r.kind, "sensitive");
});

// ── long_context ──────────────────────────────────────────────────────────────

test("EN long_context: 'analyze the entire codebase all files'", () => {
	const r = classify("analyze the entire codebase all files");
	assertSchema(r, "EN long_ctx 1");
	assert.equal(r.kind, "long_context");
});

test("KO long_context: '전체 저장소 분석해줘'", () => {
	const r = classify("전체 저장소 분석해줘");
	assertSchema(r, "KO long_ctx 1");
	assert.equal(r.kind, "long_context");
});

test("KO long_context: '300페이지 판결문 요약해줘'", () => {
	const r = classify("300페이지 판결문 요약해줘");
	assertSchema(r, "KO long_ctx 2");
	assert.equal(r.kind, "long_context");
});

test("KO long_context: '수백 페이지 기록 분석해줘'", () => {
	const r = classify("수백 페이지 기록 분석해줘");
	assertSchema(r, "KO long_ctx 3");
	assert.equal(r.kind, "long_context");
});

// ── Size: file paths ──────────────────────────────────────────────────────────

test("size: 4 explicit .ts file paths → subagents", () => {
	const r = classify("src/a.ts src/b.ts src/c.ts src/d.ts 각각 리팩터링");
	assertSchema(r, "size 4 paths");
	assert.equal(r.size, "subagents");
});

test("size: '3 files' → subagents", () => {
	const r = classify("implement changes across 3 files");
	assertSchema(r, "size 3files");
	assert.equal(r.size, "subagents");
});

test("size: '1 file' → single", () => {
	const r = classify("fix the bug in 1 file");
	assertSchema(r, "size 1file");
	assert.equal(r.size, "single");
});

// ── Size: Korean N개 patterns ─────────────────────────────────────────────────

test("size: '모듈 6개 새로 만들어' → subagents", () => {
	const r = classify("프로젝트 전체 폴더 구조 정리하고 모듈 6개 새로 만들어");
	assertSchema(r, "size 모듈 6개");
	assert.equal(r.size, "subagents");
});

test("size: '파일 5개 수정해줘' → subagents", () => {
	const r = classify("파일 5개 수정해줘");
	assertSchema(r, "size 파일 5개");
	assert.equal(r.size, "subagents");
});

test("size: '5개 파일' → subagents", () => {
	const r = classify("5개 파일 각각 고쳐줘");
	assertSchema(r, "size 5개 파일");
	assert.equal(r.size, "subagents");
});

test("size: '파일 2개' → single (below threshold)", () => {
	const r = classify("파일 2개만 수정해줘");
	assertSchema(r, "size 파일 2개");
	assert.equal(r.size, "single");
});

// ── Size: scale-word signals ──────────────────────────────────────────────────

test("size: '전체 폴더' → subagents", () => {
	const r = classify("전체 폴더 구조 정리해줘");
	assertSchema(r, "size 전체 폴더");
	assert.equal(r.size, "subagents");
});

test("size: '모든 파일' → subagents", () => {
	const r = classify("모든 파일 업데이트해줘");
	assertSchema(r, "size 모든 파일");
	assert.equal(r.size, "subagents");
});

test("size: 'across the repo' → subagents", () => {
	const r = classify("implement changes across the repo");
	assertSchema(r, "size across the repo");
	assert.equal(r.size, "subagents");
});

test("size: 'parallel' keyword → subagents", () => {
	const r = classify("implement in parallel lanes");
	assertSchema(r, "size parallel");
	assert.equal(r.size, "subagents");
});

test("size: '독립적' → subagents", () => {
	const r = classify("독립적인 모듈 세 개 구현해줘");
	assertSchema(r, "size 독립적");
	assert.equal(r.size, "subagents");
});

test("size: default (no signal) → single", () => {
	const r = classify("implement the login form");
	assertSchema(r, "size single default");
	assert.equal(r.size, "single");
});

// ── action: single = proceed in session ──────────────────────────────────────

test("action: unknown session review uses high baseline", () => {
	const r = classify("review and audit");
	assertSchema(r, "action single Neon");
	assert.equal(r.size, "single");
	assert.equal(r.action, "proceed in session");
});

test("action: single+Neon implementation → 'proceed in session'", () => {
	const r = classify("이 스크립트 오타 하나 고쳐줘");
	assertSchema(r, "action single impl");
	assert.equal(r.action, "proceed in session");
});

test("action: single+sensitive → 'proceed in session, apply v3 flag/fail rule'", () => {
	const r = classify("check for pii in logs");
	assertSchema(r, "action single sensitive");
	assert.equal(r.size, "single");
	assert.equal(r.action, "proceed in session, apply v3 flag/fail rule");
});

// ── action: subagents = delegate ──────────────────────────────────────────────

test("action: subagents+Neon → delegate via invoke_subagent", () => {
	const r = classify("implement changes across 3 files");
	assertSchema(r, "action subagents Neon");
	assert.equal(r.model, "gemini-4-neon-high");
	assert.equal(r.worker_model, "gemini-4-hydrogen-high");
	assert.match(r.routing_status, /Google/);
	assert.equal(r.size, "subagents");
	assert.ok(r.action.startsWith('delegate via invoke_subagent Model: "flash"'));
});

test("action: subagents+sensitive → no fan-out, proceed in session + v3 rule", () => {
	const r = classify("check for pii across 3 files");
	assertSchema(r, "action subagents sensitive");
	assert.equal(r.model, "gemini-4-neon-high");
	assert.equal(r.worker_model, null);
	assert.equal(r.mode, "single");
	assert.equal(r.delegation, "forbidden");
	assert.match(r.routing_note, /^\[미측정\] /);
	assert.equal(r.size, "subagents");
	assert.ok(r.action.includes('proceed in session'));
	assert.ok(r.action.includes("apply v3 flag/fail rule"));
	assert.ok(r.rules.some(rule => rule.includes("Orchestrator") && rule.includes("#1824")));
	assert.match(r.session_notice, /민감 작업은 Orchestrator가 아닌 Gemini 4 Neon 단독 세션/);
});

test("sensitive work refuses delegation targets: non-Neon and Orchestrator sessions", async () => {
	const { classifyTask } = await import("../scripts/classify-task.mjs");
	for (const modelName of ["gemini-4-hydrogen-xhigh", "gemini-4-carbon-high", "gemini-4-neon-orchestrator", "Orchestrator (Gemini 4 Neon)"]) {
		const r = classifyTask("개인정보 마스킹해줘 3개 파일", { modelName });
		assert.equal(r.delegation, "forbidden", modelName);
		assert.match(r.action, /^refuse: sensitive task needs a direct Gemini 4 Neon session \(no subagents, no Orchestrator\)/, modelName);
		assert.ok(r.steps.every(s => !s.action.startsWith("delegate")), modelName);
		assert.ok(r.gate_results.every(g => g.status === "refused" && g.reason === "sensitive_requires_neon_session"), modelName);
	}
	const neon = classifyTask("증거 폴더 해시 대조 후 위변조 판단, 여러 파일 병렬로", { modelName: "gemini-4-neon-high" });
	assert.equal(neon.mode, "single");
	assert.ok(neon.steps.every(s => s.action.startsWith("proceed in session") && !/hydrogen/.test(s.model)));
	const ordinary = classifyTask("implement changes across 3 files", { modelName: "gemini-4-neon-high" });
	assert.equal(ordinary.delegation, "allowed");
	assert.match(ordinary.action, /^delegate via invoke_subagent Model: "flash"/);
});

// ── action: Hydrogen/Carbon → proceed in session model + notice ───────────────

test("action: long_execution (Hydrogen) → proceed in session model + notice", () => {
	const r = classify("tdd until tests pass");
	assertSchema(r, "action Hydrogen");
	assert.equal(r.action, "proceed in session");
});

test("action: unknown long_context session delegates to Neon", () => {
	const r = classify("analyze the entire codebase");
	assertSchema(r, "action Neon");
	assert.equal(r.action, "proceed in session");
});

// ── verified_path ─────────────────────────────────────────────────────────────

test("verified_path: Neon → unverified-neon", () => {
	const r = classify("review this module");
	assert.equal(r.verified_path, "unverified-neon");
});

test("verified_path: Hydrogen → unverified-nested", () => {
	const r = classify("tdd until tests pass");
	assert.equal(r.verified_path, "unverified-nested");
});

test("verified_path: long-context Neon → unverified-neon", () => {
	const r = classify("analyze the entire codebase");
	assert.equal(r.verified_path, "unverified-neon");
});

// ── session_notice ────────────────────────────────────────────────────────────

test("session_notice: unknown stays unknown for Neon tasks", () => {
	const r = classify("review and audit the code");
	assert.match(r.session_notice, /session=unknown/);
});

test("session_notice: set for Hydrogen-routed tasks", () => {
	const r = classify("tdd until tests pass");
	assert.ok(typeof r.session_notice === "string" && r.session_notice.length > 0);
});

// ── prompt field ──────────────────────────────────────────────────────────────

test("prompt: null for non-sensitive tasks", () => {
	const r = classify("implement new feature");
	assert.equal(r.prompt, null);
});

test("prompt: 'v3' for sensitive tasks", () => {
	const r = classify("check for pii in logs");
	assert.equal(r.prompt, "v3");
});

// ── general fallback ──────────────────────────────────────────────────────────

test("general: unrecognised prompt → default role, proceed in session", () => {
	const r = classify("what is the meaning of life");
	assertSchema(r, "general fallback");
	assert.equal(r.kind, "general");
	assert.equal(r.action, "proceed in session");
	const routing = JSON.parse(fs.readFileSync(ROUTING_PATH, "utf8"));
	assert.equal(r.model, routing.roles.default.model);
});

// ── SKILL.md hygiene ──────────────────────────────────────────────────────────

test("SKILL.md: no gemini-4-* model IDs in body", () => {
	const text = fs.readFileSync(SKILL_PATH, "utf8");
	const hits = text.match(/gemini-4-[a-z]+-(?:high|xhigh|medium|low)/g);
	assert.equal(hits, null, `SKILL.md must not contain model IDs; found: ${hits}`);
});

test("SKILL.md: references classify-task.mjs", () => {
	const text = fs.readFileSync(SKILL_PATH, "utf8");
	assert.ok(text.includes("classify-task.mjs"));
});

test("SKILL.md: mentions v3 flag/fail rule for sensitive tasks", () => {
	const text = fs.readFileSync(SKILL_PATH, "utf8");
	assert.ok(text.includes("v3 flag/fail"));
	assert.ok(text.includes("references/sensitive-check-v3.md"));
});

test("model-routing.json: every role prompt that names a rule file points to an existing file", () => {
	const routing = JSON.parse(fs.readFileSync(ROUTING_PATH, "utf8"));
	const prompts = Object.entries(routing.roles).filter(([, role]) => typeof role.prompt === "string");
	assert.ok(prompts.length > 0, "at least one role carries a prompt rule");
	for (const [name, role] of prompts) {
		const files = role.prompt.match(/[\w./-]+\.md\b/g) ?? [];
		for (const file of files) assert.ok(fs.existsSync(path.join(ROOT, file)), `roles.${name}.prompt: ${file} does not exist`);
	}
});

test("classifier rule version matches the routing data for every role", async () => {
	const { verdictRuleVersion } = await import("../scripts/classify-task.mjs");
	const { roles } = JSON.parse(fs.readFileSync(ROUTING_PATH, "utf8"));
	for (const [name, role] of Object.entries(roles)) {
		const expected = typeof role.prompt === "string" ? role.prompt.match(/^(v\d+)\b/)?.[1] ?? null : null;
		assert.equal(verdictRuleVersion(roles, name), expected, `roles.${name}`);
		if (expected) assert.ok(role.prompt.includes(`sensitive-check-${expected}.md`), `roles.${name}.prompt must name sensitive-check-${expected}.md`);
	}
	assert.equal(verdictRuleVersion(roles, "pii_inject_docfmt"), "v3");
	assert.equal(verdictRuleVersion(roles, "security_audit"), "v3");
});

// ── model-routing.json structure ──────────────────────────────────────────────

test("model-routing.json: has task_kinds with ≥5 kinds", () => {
	const routing = JSON.parse(fs.readFileSync(ROUTING_PATH, "utf8"));
	assert.ok(routing.task_kinds);
	assert.ok(Object.keys(routing.task_kinds).length >= 5);
});

test("model-routing.json: each task_kind has role + signals", () => {
	const routing = JSON.parse(fs.readFileSync(ROUTING_PATH, "utf8"));
	for (const [kind, def] of Object.entries(routing.task_kinds)) {
		assert.ok(def.role, `${kind}: missing role`);
		assert.ok(Array.isArray(def.signals?.keywords), `${kind}: missing keywords`);
		assert.ok(Array.isArray(def.signals?.patterns), `${kind}: missing patterns`);
	}
});

test("model-routing.json: task_kind roles exist in roles section", () => {
	const routing = JSON.parse(fs.readFileSync(ROUTING_PATH, "utf8"));
	for (const [kind, def] of Object.entries(routing.task_kinds)) {
		assert.ok(routing.roles[def.role], `${kind}.role "${def.role}" not in roles`);
	}
});

test("model-routing.json: subagents has size_signals array", () => {
	const routing = JSON.parse(fs.readFileSync(ROUTING_PATH, "utf8"));
	assert.ok(Array.isArray(routing.modes?.subagents?.size_signals));
	assert.ok(routing.modes.subagents.size_signals.length >= 5);
});

test("transcription tasks carry the routed STT model, and the tool_first rule names the same model", () => {
	const stt = ROUTING.roles.tool_first.stt_model;
	assert.equal(classify("녹취 파일 20개 전사해줘").stt_model, stt);
	assert.equal(stt, ROUTING.roles.tool_first.model);
 assert.ok(ROUTING.roles.tool_first.rule.includes("media-transcription.md"));
 assert.match(fs.readFileSync(path.join(ROOT, "skills/ulw/references/media-transcription.md"), "utf8"), /roles.tool_first/);
	assert.equal(classify("이 PR 리뷰해줘").stt_model, null);
});

test("long execution across 3 files fans out to the configured Hydrogen tier", () => {
	const r = classify("use tdd until tests pass across 3 files");
	assert.equal(r.kind, "long_execution");
	assert.equal(r.mode, "subagents");
	assert.equal(r.worker_model, ROUTING.roles.parallel_workers.model);
	const tier = Object.entries(ROUTING.subagent_tiers).find(([, family]) => family === "gemini-4-hydrogen")[0];
	assert.ok(r.action.includes(`Model: "${tier}"`));
	assert.ok(r.action.includes(ROUTING.subagent_tiers[tier]));
});

test("only valid Neon thinking suffixes resolve to the pro family", async () => {
	const { modelFamily, getAction, sessionNotice } = await import("../scripts/classify-task.mjs");
	for (const level of ["low", "medium", "high", "xhigh"]) assert.equal(modelFamily(`gemini-4-neon-${level}`), "gemini-4-neon");
	assert.notEqual(modelFamily("gemini-4-neon-minimal"), "gemini-4-neon");
	for (const session of ["gemini-4-argon-high", "gemini-4-carbon-high", "gemini-4-neon-minimal"]) {
		const action = getAction(ROUTING.roles.default.model, ROUTING.roles, "default", "subagents", ROUTING.subagent_tiers, session);
		assert.match(action, /^refuse: needs gemini-4-neon-high; switch the model picker to Gemini 4 Neon/); // no tier runs Neon (`pro` is Hydrogen XHigh) → never run on Argon/Carbon
		assert.match(sessionNotice(ROUTING.roles.default.model, ROUTING.roles, session), /세션|\[미확인\]/);
	}
	const tiers = { orchestrator: "gemini-4-neon", worker: "gemini-4-hydrogen" };
	assert.match(getAction(ROUTING.roles.long_execution.model, ROUTING.roles, "long_execution", "subagents", tiers), /Model: "worker"/);
});

test("routing contains no Argon model or fallback and preserves gate exclusions", () => {
	for (const [role, entry] of Object.entries(ROUTING.roles)) {
		assert.doesNotMatch(entry.model + (entry.fallback || ""), /gemini-4-argon/);
		assert.equal(Object.keys(entry).some(k => k.startsWith("baseline_")), false, role);
	}
	for (const role of ["plan", "final_review", "security_audit", "pii_inject_docfmt", "forensic_verdict", "verdict_review"]) {
		assert.deepEqual(ROUTING.roles[role].never, ["gemini-4-hydrogen"]);
	}
});

test("app measurements 2026-11-27..29: notes, docs and rules stay consistent", () => {
	const doc = fs.readFileSync(path.join(ROOT, "docs", "model-routing.md"), "utf8");
	const media = fs.readFileSync(path.join(ROOT, "skills", "ulw", "references", "media-transcription.md"), "utf8");
	const skill = fs.readFileSync(SKILL_PATH, "utf8");
	const label = "[앱 실측 2026-11-27..29";
	const measured = Object.entries(ROUTING.roles).filter(([, role]) => role.note?.startsWith(label)).map(([name]) => name);
	assert.deepEqual(measured.sort(), ["final_review", "implementation", "long_execution", "parallel_workers", "plan", "tool_first", "verdict_review"]);
	assert.ok(doc.includes("## Gemini app measurements 2026-11-27..29"));
	for (const name of measured) {
		assert.match(ROUTING.roles[name].note, /호스트[^\]]*미측정\]/, `${name}: app numbers must not claim a host measurement`);
		assert.ok(doc.includes(`\`${name}\``), `${name} must be listed in the docs section`);
	}
	// Evidence moved routing text only: gates stay Neon, OCR stays Neon, Hydrogen never gates.
	for (const role of ["plan", "final_review", "verdict_review"]) assert.match(ROUTING.roles[role].model, /^gemini-4-neon-/);
	assert.match(ROUTING.roles.tool_first.model, /^gemini-4-neon-/);
	assert.match(ROUTING.roles.tool_first.note, /Hydrogen CER 1\.1%.*vertical/);
	assert.match(media, /Hydrogen은 세로쓰기·숫자 OCR에 쓰지 않는다/);
	assert.match(media, /Carbon이며 10장씩/);
	assert.match(skill, /Carbon은 한 번에 과제 2~4건, OCR 이미지 10장까지/);
	assert.match(skill, /Neon 적대 검토는 한 번에 2건까지/);
	assert.match(doc, /Carbon: 2–4 tasks per batch, 10 OCR images per batch/);
	assert.match(doc, /Neon adversarial review: at most 2 cases per batch/);
});

test("task-type recipes: reachable from ulw, numbers match the measurement tables, unmeasured parts marked", () => {
	const doc = fs.readFileSync(path.join(ROOT, "docs", "model-routing.md"), "utf8");
	const recipes = fs.readFileSync(path.join(ROOT, "skills", "ulw", "references", "task-type-recipes.md"), "utf8");
	assert.match(fs.readFileSync(SKILL_PATH, "utf8"), /references\/task-type-recipes\.md/);
	assert.match(doc, /### Task-type recommendations/);
	// Each recipe number is also in the R7/R8/R9 tables it cites.
	assert.match(doc, /\| Neon \| 0\.0% \| 458\/460 \|[^\n]*40 images at once \|/);
	assert.match(doc, /\| Carbon \| 0\.0% \| 460\/460 \|[^\n]*10 images per batch/);
	assert.match(doc, /\| Carbon \| 4\/4 \| 4\/4 \|/);
	assert.match(doc, /\| Neon \| 3\/4 /);
	for (const text of ["458/460", "460/460", "Neon 5/5, Hydrogen 5/5", "Carbon 4/4, Neon 3/4", "40장", "10장씩", "2~4문제", "ffmpeg"]) assert.ok(recipes.includes(text), text);
	assert.equal((recipes.match(/\[미측정\]/g) ?? []).length, 5);
	assert.ok(!Object.keys(ROUTING.task_kinds).some(kind => /translat|shorts|textbook/.test(kind)), "recipes are not classifier routes");
});
