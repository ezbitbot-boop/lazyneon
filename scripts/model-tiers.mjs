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
 */

export const TIERS = Object.freeze(["flash-lite", "flash", "pro", "other"]);
export const UNKNOWN_TIER = "unknown";

/** Model id without its thinking-level suffix: "gemini-4-neon-high" → "gemini-4-neon". */
export function modelFamily(model) {
	return String(model ?? "").replace(/-(low|medium|high|xhigh)$/, "");
}

/** Element codename inside a model family: "gemini-4-neon" → "neon"; "gemini-3.8-flash" → "flash". */
export function elementName(model) {
	return modelFamily(model).replace(/^gemini-\d+(?:\.\d+)?-/, "");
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

/** Relative quota weight of a model id; unknown names take `weights.default` (or 1). */
export function weightOf(model, weights = {}) {
	const name = elementName(model);
	return typeof weights?.[name] === "number" ? weights[name] : (typeof weights?.default === "number" ? weights.default : 1);
}

/** True when the id names the orchestrator (pro tier, minus the codenames that are distinct models). */
export function isOrchestratorModel(model, routing = {}) {
	return tierOf(model, routing.model_aliases) === "pro" && !(routing.distinct_models ?? []).includes(elementName(model));
}

/** Same configured model, ignoring thinking level and orchestrator codenames (Neon ≡ Cobalt ≡ Krypton). */
export function sameConfiguredModel(a, b, routing = {}) {
	return elementName(a) === elementName(b) || (isOrchestratorModel(a, routing) && isOrchestratorModel(b, routing));
}

/**
 * Weighted plan estimate against a configurable weekly pool. Units are relative weighted steps
 * ([미측정] config weights), not billing units; no network call is made.
 */
export function poolPlan(models, routing = {}) {
	const weights = routing.model_weights ?? {};
	const pool = routing.quota_pool ?? {};
	const pools = pool.pools ?? {};
	const planName = pool.plan ?? Object.keys(pools)[0] ?? null;
	const poolUnits = typeof pools[planName] === "number" ? pools[planName] : null;
	const threshold = typeof pool.confirm_threshold_share === "number" ? pool.confirm_threshold_share : 0;
	const byModel = {};
	let units = 0;
	for (const model of models) {
		const weight = weightOf(model, weights);
		units += weight;
		const name = elementName(model) || "unknown";
		byModel[name] = (byModel[name] ?? 0) + weight;
	}
	const share = poolUnits ? units / poolUnits : null;
	const confirmationRequired = share !== null && threshold > 0 && share > threshold;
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
		note: "[미측정] 상대 가중치 × 계획 단계 수 추정이며 실청구량·잔여 쿼터가 아니다; 네트워크 호출·텔레메트리 없음",
		weights_note: routing.model_weights_note ?? null,
		source: pool.source ?? null,
		notice: confirmationRequired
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
	return {
		rows,
		unknown: rows.filter((r) => r.tier === UNKNOWN_TIER).map((r) => r.model),
		retired: families.filter((family) => retired.includes(family)),
	};
}