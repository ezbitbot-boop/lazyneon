/**
 * model-tiers.mjs — model name → tier classifier.
 *
 * Google may expose one capability under several element codenames (community report, unverified:
 * "Google models may appear under many element names"). Routing therefore never keys on a single
 * hard-coded id: it reads one alias table from skills/ulw/references/model-routing.json
 * (`model_aliases`) and classifies any host-reported id into flash-lite / flash / pro / other.
 *
 * Unknown `gemini-<n>-<name>` ids fall back to the name pattern; anything else is "unknown"
 * (doctor warns, nothing crashes).
 *
 * The tier table drives display, cost weights and doctor only. Gates and protected work trust one
 * explicit list, `orchestrator_models` (today the family `gemini-4-neon`): a pattern-classified or
 * unverified pro codename (cobalt, krypton, gemini-2.5-pro, proton, …) is NOT the orchestrator, and
 * neither is a differently versioned or prefix-less Neon id (gemini-2.5-neon, bare `neon`).
 */

export const TIERS = Object.freeze(["flash-lite", "flash", "pro", "other"]);
export const UNKNOWN_TIER = "unknown";

/** Model id without its thinking-level suffix: "gemini-4-neon-high" → "gemini-4-neon". */
export function modelFamily(model) {
	return String(model ?? "").replace(/-(low|medium|high|xhigh)$/, "");
}

/** Element codename inside a model family: "gemini-4-neon" → "neon"; "gemini-3.8-flash" → "flash". */
export function elementName(model) {
	return modelFamily(model).replace(/^gemini-(?:\d+(?:\.\d+)?-)?/, "");
}

/** Tier of any model id, via the alias table first and the name pattern second; never throws. */
export function tierOf(model, aliases = {}) {
	const name = elementName(model);
	if (!name) return UNKNOWN_TIER;
	for (const [tier, names] of Object.entries(aliases ?? {})) {
		if (Array.isArray(names) && names.includes(name)) return tier;
	}
	if (/lite/.test(name)) return "flash-lite";
	if (/flash/.test(name)) return "flash";
	if (/pro/.test(name)) return "pro";
	return UNKNOWN_TIER;
}

export const UNKNOWN_COLOR = "#8A93A6";

/** Element codename of a host-reported string for display only: strips path, level, "orchestrator" and "(High)" decorations. */
function displayElement(model) {
	let s = String(model ?? "").trim().toLowerCase()
		.replace(/^models\//, "")
		.replace(/\s*\(([^)]*)\)\s*$/, "-$1")
		.replace(/[\s_]+/g, "-");
	s = s.replace(/^orchestrator-/, "").replace(/^gemini-(?:\d+(?:\.\d+)?-)?/, "").replace(/-(low|medium|high|xhigh)$/, "").replace(/-orchestrator$/, "");
	return /^[a-z][a-z0-9.-]*$/.test(s) ? s : "";
}

function elementColor(model, colors = {}) {
	return colors?.[displayElement(model)] ?? colors?.unknown ?? UNKNOWN_COLOR;
}

/**
 * Element "stone" for a model: plain text that degrades gracefully (`● Neon (#FF4E1A)`),
 * with optional ANSI truecolor (`{color: true}`) on surfaces that support it. No emoji.
 * Host display names (`Gemini 4 Neon (High)`), `models/…` paths and `…-orchestrator` resolve to the element.
 */
export function elementStone(model, colors = {}, { color = false } = {}) {
	const name = displayElement(model);
	const label = name ? name.charAt(0).toUpperCase() + name.slice(1) : "Unknown";
	const hex = elementColor(model, colors);
	const plain = `● ${label} (${hex})`;
	const match = /^#([0-9a-f]{6})$/i.exec(hex);
	if (!color || !match) return plain;
	const [r, g, b] = [0, 2, 4].map((i) => parseInt(match[1].slice(i, i + 2), 16));
	return `\x1b[38;2;${r};${g};${b}m${plain}\x1b[0m`;
}

/** Relative quota weight of a model id; unknown names take `weights.default` (or 1). */
export function weightOf(model, weights = {}) {
	const name = elementName(model);
	return typeof weights?.[name] === "number" ? weights[name] : (typeof weights?.default === "number" ? weights.default : 1);
}

/**
 * True only for the explicitly verified orchestrator model families (`orchestrator_models`, today
 * `gemini-4-neon`). Matching on the element codename alone is not enough: a differently versioned or
 * prefix-less id (`gemini-2.5-neon`, `gemini-5-neon-high`, bare `neon`) is NOT the verified
 * orchestrator, and a `pro` tier or `pro`-name pattern (cobalt, krypton, gemini-2.5-pro, proton, …)
 * never is. Gates and protected work therefore refuse them (base behaviour); they keep their tier for
 * display, weight and doctor reporting only.
 */
export function isOrchestratorModel(model, routing = {}) {
	const listed = routing.orchestrator_models;
	return Array.isArray(listed) && listed.includes(modelFamily(model));
}

/** Documented fallback for `quota_pool.plan_calls_per_step` when the key is missing or unreadable. */
export const DEFAULT_PLAN_CALLS_PER_STEP = 6;

/**
 * Expected model calls per planned step. A valid config value is a number ≥ 1 (integers and fractions
 * ≥ 1 are accepted); anything else falls back to `DEFAULT_PLAN_CALLS_PER_STEP` so an unreadable key
 * never silently shrinks the estimate to one call (`quotaConfigProblems` also flags it → fail closed).
 */
export function planCallsPerStep(routing = {}) {
	const value = Number(routing.quota_pool?.plan_calls_per_step);
	return Number.isFinite(value) && value >= 1 ? value : DEFAULT_PLAN_CALLS_PER_STEP;
}

/** Same configured model: same element codename, or two explicitly verified orchestrator codenames. */
export function sameConfiguredModel(a, b, routing = {}) {
	return elementName(a) === elementName(b) || (isOrchestratorModel(a, routing) && isOrchestratorModel(b, routing));
}

/**
 * Config problems that would make the weekly-pool estimate unreadable. Non-empty means the estimate
 * must fail closed (keep confirmation on, warn in doctor) rather than silently disable it.
 */
export function quotaConfigProblems(routing = {}) {
	const problems = [];
	const pool = routing.quota_pool;
	if (!pool || typeof pool !== "object") {
		problems.push("quota_pool 섹션 누락 또는 객체 아님");
		return problems;
	}
	const pools = pool.pools;
	if (!pools || typeof pools !== "object" || !Object.keys(pools).length) problems.push("quota_pool.pools 비어 있음");
	const planName = pool.plan ?? Object.keys(pools ?? {})[0] ?? null;
	if (planName === null || pools?.[planName] === undefined) problems.push(`quota_pool.plan "${planName ?? ""}"이 pools에 없음`);
	else if (!(typeof pools[planName] === "number" && Number.isFinite(pools[planName]) && pools[planName] > 0)) problems.push(`quota_pool.pools["${planName}"] 양수 숫자 필요`);
	const threshold = pool.confirm_threshold_share;
	if (!(typeof threshold === "number" && Number.isFinite(threshold) && threshold > 0 && threshold <= 1)) problems.push("quota_pool.confirm_threshold_share (0, 1] 범위 숫자 필요");
	const callsPerStep = pool.plan_calls_per_step;
	if (!(typeof callsPerStep === "number" && Number.isFinite(callsPerStep) && callsPerStep >= 1)) problems.push("quota_pool.plan_calls_per_step 1 이상 숫자 필요");
	const weights = routing.model_weights;
	if (!weights || typeof weights !== "object" || Array.isArray(weights)) problems.push("model_weights 섹션 누락·배열·객체 아님");
	else {
		if (typeof weights.default !== "number" || !Number.isFinite(weights.default) || weights.default < 0) problems.push("model_weights.default 0 이상 숫자 필요");
		for (const [name, value] of Object.entries(weights)) if (typeof value !== "number" || !Number.isFinite(value) || value < 0) problems.push(`model_weights.${name} 0 이상 숫자 필요`);
	}
	return problems;
}

/**
 * Weighted plan estimate against a configurable weekly pool. Entries are model ids or
 * `{ model, calls }` (calls = expected model calls for that step, default 1). Units are relative
 * weighted calls ([미측정] config weights), not billing units; no network call is made. Unreadable
 * config fails closed: `confirmation_required` stays true and `config_errors` names the problems.
 */
export function poolPlan(models, routing = {}) {
	const weights = routing.model_weights ?? {};
	const pool = routing.quota_pool ?? {};
	const pools = pool.pools ?? {};
	const planName = pool.plan ?? Object.keys(pools)[0] ?? null;
	const poolUnits = typeof pools[planName] === "number" ? pools[planName] : null;
	const threshold = typeof pool.confirm_threshold_share === "number" ? pool.confirm_threshold_share : null;
	const problems = quotaConfigProblems(routing);
	const byModel = {};
	let units = 0;
	for (const entry of models) {
		const model = typeof entry === "string" ? entry : entry?.model;
		const calls = typeof entry === "string" ? 1 : (Number.isFinite(entry?.calls) && entry.calls > 0 ? entry.calls : 1);
		const weight = weightOf(model, weights) * calls;
		units += weight;
		const name = elementName(model) || "unknown";
		byModel[name] = (byModel[name] ?? 0) + weight;
	}
	const share = poolUnits ? units / poolUnits : null;
	const confirmationRequired = problems.length > 0 ? true : (share !== null && threshold !== null && threshold > 0 && share > threshold);
	const percent = share === null ? null : Number((share * 100).toFixed(2));
	return {
		unit: pool.unit ?? null,
		steps: models.length,
		units,
		by_model: byModel,
		pool: planName,
		pool_units: poolUnits,
		share,
		share_percent: percent,
		confirm_threshold_share: threshold,
		confirmation_required: confirmationRequired,
		config_errors: problems.length ? problems : null,
		note: "[미측정] 단계당 예상 호출 수 × 상대 가중치 추정이며 실청구량·잔여 쿼터가 아니다; 네트워크 호출·텔레메트리 없음",
		weights_note: routing.model_weights_note ?? null,
		source: pool.source ?? null,
		notice: problems.length
			? `주간 풀 설정 오류: ${problems.join("; ")} — 확인이 필요하다(fail-closed) [미측정]`
			: confirmationRequired
				? `예상 주간 풀 사용량 ${percent}% (임계 ${Number((threshold * 100).toFixed(2))}% 초과) — 이 계획을 계속하려면 사용자 확인이 필요하다 [미측정]`
				: null,
	};
}

/** List configured models with their tier and flag unknown / retired names. Reads nothing. */
export function tierReport(models, routing = {}) {
	const aliases = routing.model_aliases ?? {};
	const retired = routing.retired_models ?? [];
	const families = [...new Set((models ?? []).filter((m) => typeof m === "string" && m).map(modelFamily))].sort();
	const rows = families.map((model) => ({ model, tier: tierOf(model, aliases) }));
	// Retired by exact family, its known `-preview` variant, or the same element codename at the same
	// major version (gemini-4.1-argon). Version-inclusive: a newer flash (gemini-5-flash) or a distinct
	// variant (gemini-3.8-flash-lite, gemini-4-argon-mini) is NOT retired.
	const major = (family) => /^gemini-(\d+)/.exec(family)?.[1] ?? null;
	const isRetired = (family) => retired.some((r) => {
		if (family === r || family === `${r}-preview`) return true;
		const name = elementName(family);
		return Boolean(name) && name === elementName(r) && major(family) === major(r);
	});
	return {
		rows,
		unknown: rows.filter((r) => r.tier === UNKNOWN_TIER).map((r) => r.model),
		retired: families.filter(isRetired),
	};
}
