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

/** True when the id names the orchestrator (pro tier, minus the codenames that are distinct models). */
export function isOrchestratorModel(model, routing = {}) {
	return tierOf(model, routing.model_aliases) === "pro" && !(routing.distinct_models ?? []).includes(elementName(model));
}

/** Same configured model, ignoring thinking level and orchestrator codenames (Neon ≡ Cobalt ≡ Krypton). */
export function sameConfiguredModel(a, b, routing = {}) {
	return elementName(a) === elementName(b) || (isOrchestratorModel(a, routing) && isOrchestratorModel(b, routing));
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