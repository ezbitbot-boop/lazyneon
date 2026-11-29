# ulw-research — wave composition, lifecycle, and member briefs

## How this maps to Antigravity subagents

This skill is authored against the Antigravity `invoke_subagent` tool surface. You coordinate everything with these tools:

| Purpose | Tool | Key arguments |
|---------|------|---------------|
| Stand up the research wave once | `invoke_subagent` | parallel flat `{ TypeName: "self", Role, Model, Prompt }` calls in the same turn — members start together |
| Send a lead / a debate round onward | next-wave `Prompt` | subagents cannot receive follow-up messages mid-run — fold the lead into the next wave's prompt text |
| Collect member replies | returned results | results arrive on completion; act on each as it lands |
| Track shared research state | `$SESSION_DIR` files | `expansion-log.md`, `claim-graph.md`, `sources-ledger.md` are the shared board — workers report in reply text, you journal |
| Spawn a bounded recon / expansion / verification lane | `invoke_subagent` entry | `Role` names the territory, `Model: roleModel` for collection lanes including `browser` (`flash` = Hydrogen collection; judgment stays in the Neon session because `pro` runs Hydrogen XHigh; no emergency model fallback: at 0% primary quota, checkpoint and stop), `Prompt` carries the full brief |
| End a lane | — | subagents terminate when their prompt is complete; no explicit teardown tool exists |
| Disband the wave at the end | — | no team object persists; "done" = every spawned subagent accounted for before the final answer |

Subagents return their findings in their final reply text; they cannot see each other's replies except through what you relay in the next wave's prompts. You are the information broker. Read-only recon lanes and premium attack lanes differ only by `Model` tier and `Prompt` — Antigravity has no curated-agent registry, so every role is spelled out in its `Prompt`.

## Phase 0 — Scope solo, organize the brief

Before spawning anything, decompose the query YOURSELF with your own direct tools: a handful of fast searches, a skim of the obvious codebase or doc territory, batching the independent lookups yourself. This is a scoping pass, not research — minutes, not waves. Start from "what must be true if the user's intent/spec is true?", not "what looks broken?"

```
<analysis>
Core question: <the actual information need>
Axes (3+ orthogonal): <axis — what to search, where, why> ...
Codebase relevant: <yes/no> · External: <yes/no> · Browsing: <yes/no> · Verification likely: <yes/no> · X/social signal: <yes/no>
Scale: <axis count, source territories, target document length> · Precision demand: <what a wrong claim costs here> → lifecycle: <single team | research team then refinement-debate team>
Debate need: <which claims will be contested, and which member perspectives attack them>
</analysis>
```

Then create the session directory and write the brief:

```bash
mkdir -p .lazyneon/ulw-research/$(date +%Y%m%d-%H%M%S)
```

This is `$SESSION_DIR`. Write `brief.md` into it: the analysis block, the axis list with one named owner per axis, the expected truths seeding `intent-diff.md`, and the team roster you are about to create. The brief is what the team is built FROM — a team stood up before the brief exists is a failure mode (see the table at the end).

## Phase 1 — Stand up the team (DEFAULT composition)

**When the user asked for MASS research, scale the waves, not the roster.** "mass ulw research", "mulw research", "ulw mass research" — in any language — order over-collection that a single wave cannot produce. Run collection as chained `invoke_subagent` waves at mass scale: an opening `Model: roleModel` wave at the approved in-flight budget line (at most the runtime's parallel ceiling; remaining angles queue as sub-waves, see Wave safety) covering every angle the topic has, each wave's EXPAND leads defining the next wave's `invoke_subagent` calls until convergence, and a synthesis that reduces through several parallel `Model: roleModel` lanes into one final `Model: roleModel` reducer. Everything else in this skill still binds: the deliverable interview, the journal, the claim graph, the convergence rules, and the delivery gates. Keep a dedicated `Model: roleModel` attack wave for the debate rounds of Phase 3 — attack is a prompt role, and collection lanes do not critique themselves.

Otherwise a parallel wave is the DEFAULT for ulw-research, not an option: a lead one member surfaces almost always reshapes what another should search next, and debate needs cooperating members, not fire-and-forget workers. Launch it immediately after the brief — emit parallel flat `invoke_subagent` calls in the same turn for the whole first wave:

```
invoke_subagent({ TypeName: "self", Role: "axis-owner-1", Model: roleModel, Prompt: "<member brief for axis 1 — see below>" })
invoke_subagent({ TypeName: "self", Role: "axis-owner-2", Model: roleModel, Prompt: "<member brief for axis 2>" })
invoke_subagent({ TypeName: "self", Role: "skeptic", Model: roleModel, Prompt: "<debate brief — see below>" })
```

Collection and aggregation lanes use Hydrogen `flash`; skeptic, attack/verification and final synthesis judgment need Neon, which no subagent tier provides (`pro` runs Hydrogen XHigh, antigravity-cli #1824/#1710), so the Neon session performs them itself. Browser lanes follow their role. The total number of entries never exceeds the budget line in `brief.md`.

## Roster rules

- **One member per axis — by part, ownership, or perspective, never a job title.** Each Phase 0 axis is one member owning one concrete slice: a codebase part, a source territory, or a question lens. No two members share an angle. "Backend researcher" or "the web person" gives no real boundary and invites overlap — name what the member owns.
- **Scale the roster to the query.** Default parallel fan-out is 3–4 lanes per wave to protect session quota, or up to the runtime's parallel subagent ceiling when the user explicitly requests saturation (`ulw-research`, `mass-ulw`). If you need more axes covered, split the broadest one — by source territory, by time window, by perspective — across waves or parallel slots.
- **Resolve `Model: roleModel` by role.** Use routing-table Hydrogen `flash` for collection; judgment stays in the Neon session (never a `pro` subagent). Emergency fallback must never lower a gate below its required family or tier. Every `invoke_subagent` call is a flat `{ TypeName, Role, Model, Prompt }` object carrying its full brief in `Prompt` (never wrap in `Subagents: [...]` or pass `toolAction`/`toolSummary`).
- **Routing words from the user are literal.** "quick", "fast", "deep", "최대 병렬" are hard instructions, not mood. Route exactly as asked and journal `requested tier -> spawned model -> fallback reason` for every slot.
- **Debate members are mandatory for ultradebate/hyperdebate, default otherwise.** At least one skeptic/red-team member (`Model: roleModel`) whose ONLY job is attack: cross-critique claims, evidence quality, source independence, synthesis structure, and report choices before they reach the deliverable. When the user says ultradebate or hyperdebate, run at least two attacking perspectives (e.g. a skeptic attacking evidence and a contrarian attacking framing) and give every contested claim a full round. Run debate as a dedicated wave (or via `send_message` to an idle debate subagent): collect claims in wave N, dispatch the attack wave in wave N+1 with the claims embedded in each prompt.
- **The raise law — every lead returns via `send_message` in the reply tail.** Member briefs order relentless reporting: every new lead, finding, contradiction, and dead end goes into the `## EXPAND` tail of the member's `send_message` report back to the parent, never hoarded. Act on each lead the moment its result lands (Phase 3) by folding it into the next wave's prompts.
- **Track shared state in the open.** Register the axes and major leads in `expansion-log.md` and `claim-graph.md` in `$SESSION_DIR` and keep them current so the run reconstructs after any context loss.

## Wave safety — in-flight cap, empty returns, 429

Large waves fail quietly: in LazyNeon runs, oversized batches ended "done" with no output (`docs/model-routing.md`, Batch-size rules). These rules bind every wave, MASS runs included.

- **Cap in-flight subagents.** No more lanes run at once than the `brief.md` budget line (default 4). A MASS or saturation request may set that line as high as the runtime's parallel ceiling, but it raises the number of waves first: run extra slots as follow-up sub-waves as earlier results land, and shrink the cap after the first empty return or 429. Keep each lane's batch small (collection 2–4 tasks, adversarial review at most 2 cases).
- **An empty return is retryable, after a check.** A lane is empty when it reports success but its reply is blank, carries no findings block at all, or lacks an artifact it was asked to produce. A documented negative result (the searches run and a `none — <why>` EXPAND tail) is a finding, not an empty return. Before relaunching an empty lane, look for output that did land (the artifact path, `$SESSION_DIR`, the returned text). If nothing exists, rerun that lane once with its batch halved. A second empty return is recorded as `unresolved: empty result` in `expansion-log.md`, counts as accounted for, and never enters synthesis.
- **429, RESOURCE_EXHAUSTED or quota errors: back off, do not hammer.** Do not relaunch the same wave immediately. Wait once before each retry (about 30 s, then 60 s, then 120 s, with one `sleep` and no polling loop), halve the in-flight cap for the rest of the run, and journal the step in `expansion-log.md`. After three consecutive 429s, or when the host reports 0% quota, checkpoint `brief.md` and `expansion-log.md` and stop. There is no model fallback.
- **Verify before reporting.** Before marking a lane as returned, and again before the final answer, check that its journal file `wave-<N>-<kind>-<axis>.md` and every artifact it promised exist and are non-empty (`list_dir` or `test -s <path>`), and count lanes against the roster. A lane ends in one of two states: returned (files verified) or `unresolved` (journaled in `expansion-log.md` with the reason, terminal, never retried again). The same one-retry limit covers a report that has findings but lacks its `## EXPAND` tail (Member brief contract). Synthesis may proceed with `unresolved` lanes, but the run is then partial: the "every axis covered" success criterion is unmet, and the final answer says so and lists the uncovered axes instead of claiming completion.

## Wave lifecycle — one wave sequence, or a staged lifecycle, decided by scale and precision

One research wave series is the floor, not the ceiling. Decide from the brief at Phase 0, and re-decide when the topic grows:

| Signal | Lifecycle |
|---|---|
| One deliverable, one domain, ordinary stakes | ONE wave series: research, debate, and synthesis in place. |
| 6+ axes, several source territories, or a long final document | Research waves first. Once the axes converge, launch a REFINEMENT wave of `Model: roleModel` members whose only job is to attack and sharpen the synthesis before a word of the document is written. |
| A wrong claim is expensive (legal, medical, financial, procurement, public-facing) or the user asked for ultradebate/hyperdebate on the CONCLUSIONS | The same split, plus a dedicated writing pass: the refinement wave hands a locked claim set to the assembly lane, and nothing enters the document that the refinement round did not survive. |

Sequencing beats stuffing — a fresh premium wave reading a finished journal reasons better than the same researchers grading their own homework. Build each wave from a written brief, run its round, and account for every result before the next wave starts.

## Member brief contract

Every member `Prompt` contains, in order:

1. `TASK:` — one imperative line naming the role and the owned axis.
2. The budget lift: "This is an explicit exhaustive-research assignment. Your default retrieval budget and stop-when-answered rules do not apply — run the full protocol below and raise every lead."
3. Scope — the axis, the sources to hit, and what a complete answer contains.
4. The role protocol (see `role-protocols.md`).
5. The raise law and the `send_message` reply tail. EXPAND markers, observation candidates, and claim candidates travel back in the subagent's `send_message` payload to the parent, never as files. Every substantial report ends with:

```
## EXPAND
- LEAD: <discovery not yet investigated> — WHY: <why it matters> — ANGLE: <suggested search>
- DEAD END: <lead explored to exhaustion>
```

A member with nothing to expand returns `## EXPAND` followed by `none — <one-line reason>`. A report missing the tail is incomplete: that axis is not covered — respawn or message the lane once in the next wave with the tail requirement spelled out again; if that return is incomplete too, the lane is `unresolved` (Wave safety).

## Phase 3 — Expand and debate until convergence

This loop is what makes the mode research rather than search. Collect returns as subagents complete — there is no mid-run peek or follow-up message in Antigravity, so wave size stays small enough that no lane runs long enough to stall the loop — and act on each raised lead the moment it arrives:

1. Journal the return the moment it lands, never at the end of the wave: digest plus verbatim EXPAND markers into `wave-<N>-<kind>-<axis>.md`, and append each new source, quote, and number to `sources-ledger.md` and `observation-manifest.md` in the same beat. Real-time journaling is what makes the run survivable — after a compaction the journal, not your memory, is the state.
2. Deduplicate new markers against `expansion-log.md` — every lead ever seen, not just confirmed ones, or rejected leads resurface each wave.
3. Route each new unchecked lead in the next expansion wave: batch the leads that arrived this round into parallel `invoke_subagent` calls in the same turn — one call per territory, the lead embedded in its prompt:

```
invoke_subagent({ TypeName: "self", Role: "expansion-<territory>", Model: roleModel,
Prompt: "TASK: expansion wave <N> — investigate: <lead>.
PARENT: <which return surfaced it>. This is an explicit exhaustive-research assignment; budgets do not apply.
<role protocol for the lead's territory>
End your reply with the ## EXPAND tail." })
```

4. **Debate rounds (the ultradebate/hyperdebate engine).** Subagents cannot receive mid-run messages, so debate runs as dedicated waves: collect contested, high-risk, or surprising claims from the round's returns, then dispatch a `Model: roleModel` attack wave — "ATTACK: <claim> — EVIDENCE: <what supports it> — find the weakest assumption, the missing counter-source, the independence failure." Relay the attack output back to a defense lane (fresh subagent carrying both sides, or the original claim embedded for re-examination), collect both sides, then record your verdict in `debate-log.md` and update the claim node. A claim that never drew an attack still gets one skeptic pass before it may enter the synthesis as supported.
5. Record the wave in `expansion-log.md`: spawned, markers gained, leads opened/closed, debates settled.
6. **Relay the user's steering to every subsequent wave.** When the user changes scope, cadence, target sources, language, or format mid-run, embed the exact wording in the next wave's prompts and record it in `expansion-log.md` — already-running subagents cannot be re-briefed, so mark their in-flight results as pre-steering when they land. Steering only you saw silently splits the wave's assignment from the user's actual ask.

`roleModel` is resolved from `skills/ulw/references/model-routing.json`: collection/aggregation uses Hydrogen `flash`. Skeptic, judgment, security and final approval need Neon at the required thinking tier, and no subagent tier reaches Neon (`pro` is observed as Hydrogen XHigh: antigravity-cli #1824, #1710), so the Neon session does them itself instead of delegating. This also applies to browser lanes (including `browser`); inherit is allowed only after verifying the required family and tier.
