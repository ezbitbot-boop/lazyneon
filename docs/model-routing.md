# LazyNeon 0.2.0 라우팅 (2026-11-20)

공식 모델 ID는 `gemini-4-neon`이다(2026-11-19 확인). 사고 수준은 `LOW`, `MEDIUM`, `HIGH`(기본), `XHIGH`이며 `thinking_budget` 또는 `thinking_level="MINIMAL"`은 HTTP 400을 반환한다. 입력과 출력(사고·함수 호출·응답)을 합친 **1,048,576 토큰 통합 한도**를 쓴다. 공식 오케스트레이션은 Neon이 계획·검증하고 `gemini-4-hydrogen` 워커가 Interactions API의 `previous_interaction_id`로 작업을 이어가는 방식이다.

출처: [Google Cloud 공식 가이드](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/guides/gemini-4-neon), [AI Studio deprecations](https://aistudio.google.com/docs/deprecations). `-low/-medium/-high/-xhigh`는 이 저장소의 라우팅 표기이며 호스트 tier 매핑은 별도 미검증이다.

**2026-11-20 소유자 요청으로 Argon을 라우팅에서 제거했다.** [미측정] 통과율 실측 전: 기본·구현은 Neon high → medium, 일반 리뷰·계획·최종 리뷰·보안·PII·포렌식 게이트는 Neon high 기준선이며 실패 검증·인터페이스 변경·상충 근거(reason/evidence)가 있는 경우만 xhigh로 승격한다. 지연·실패 뒤 자동 중복 호출은 하지 않는다. 긴 컨텍스트는 Neon high → Carbon high. Hydrogen high는 장기 실행·병렬 워커 전용이며 게이트에 금지한다. 역사적 측정은 Neon 성능을 뜻하지 않는다.

## 토큰 절감 수칙 (2026-12-02, [미측정])

출처: N01ennn의 「Gemini 4 TOKEN CUT 1–3」 인포그래픽(2026-11-30, X 게시물). 구글 공식 자료가 아니라 Google AI Studio·Antigravity 문서(Tool retrieval, Media resolution, Context caching, Choosing a model, Tokens, File slicing)를 모은 2차 정리이고, 그림의 절감 수치는 작성자가 만든 예시 세션이다. 이 저장소에서 측정하지 않았으므로 규칙에는 동작만 옮기고 수치는 근거로 쓰지 않는다.

| 수칙 | 근거와 범위 | LazyNeon 반영 |
| --- | --- | --- |
| 계획과 실행 인계 | 지원 API에서 이전 interaction ID를 전달한다. [모델 가이드](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/guides/gemini-4-neon) | `skills/ulw/SKILL.md`의 인계 계약을 따른다. R7 앱 실측 13/13은 계획 실행 정확도에 대한 결과다. |
| 고정 접두부를 앞에 | 암시적 캐시는 같은 접두부와 최소 4,096토큰을 요구한다. [캐시 조건](https://aistudio.google.com/docs/caching) | 9번에 따라 동적 상태를 뒤에 둔다. |
| 쉬운 일의 사고 수준 | API에서 추출 작업에 낮은 수준을 선택할 수 있다. [모델 가이드](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/guides/gemini-4-neon) | 세션 역할은 [라우팅 설정](../skills/ulw/references/model-routing.json)을 따른다. `script_first`·`mechanical`과 `parallel_workers`의 수준이 다르다. |
| 독립 워커의 컨텍스트 | 저장소 운영 지침 | 독립 워커와 ID 인계 미지원 호스트에는 전체 [워커 브리프](../rules/AGENTS.md)를 전달한다. |
| 파일은 경로로 | 저장소 운영 지침 | 읽을 파일 경로와 필요한 범위를 브리프에 적는다. |
| 이미지 해상도 | 기본 약 1,120토큰, low 약 280토큰이며 작은 글씨에는 높은 해상도가 필요할 수 있다. [해상도 표](https://aistudio.google.com/docs/media-resolution) | 13번에 따라 첫 판독을 기록하고 필요한 곳을 확대한다. |
| PDF·표의 범위 | API에 지정한 쪽·셀 범위에 따라 과금한다. [파일 범위 지정](https://blog.google/innovation-and-ai/technology/developers-tools/file-slicing-controls/) | 필요한 쪽·시트 선택은 저장소 지침이다. 호스트 비용은 미측정이다. |
| 압축 후 분기 | 저장소 운영 지침 | 탐색 서술을 줄인다. 범위와 검증된 값, 근거, [인계](../scripts/handoff-contract.mjs)·[워커 보고](../scripts/worker-contract.mjs)에 필요한 항목을 보존한다. |
| Carbon 역할 | 저장소 [라우팅 설정](../skills/ulw/references/model-routing.json), 아래 도트 작업 앱 실측 | 긴 컨텍스트 폴백·긴 키트 외에 애니메이션·사진 변환 등의 2단계 수정(`pixel_art_fix`)을 Carbon medium에 배정한다. |
| 도구 지연 로딩·긴 영상 처리 | API 옵션은 [도구 검색](https://aistudio.google.com/docs/tool-retrieval)과 [영상 처리](https://aistudio.google.com/docs/video-understanding)를 따른다. | 호스트에서 설정한다. 플러그인 적용은 미확인이다. |

## Pixel-art app measurements 2026-11-30..12-01

Three rounds ran in the Gemini app (Task mode) on synthetic inputs. Round 1 checked rules on 24 small cases. Rounds 2 and 3 judged quality on the same 6 large cases. Case score is half blind pairwise win rate (Claude Opus 5.5 and GPT-6.2 Astra as judges, both A/B orders) and half automatic quality. Round 3 decides the routing below.

| Task | Kind | Route |
|---|---|---|
| Items, icons, portraits, other single drawings | `pixel_art`, `pixel_art_portrait` | Neon high alone |
| Animation and sprite sheets, backgrounds and seamless tiles, an explicit best-quality request | `pixel_art_two_stage` | Neon high draft, then Carbon medium fixes or redraws it |
| Photo or illustration to pixel art (portraits excepted) | `pixel_art_conversion` | Neon high draft, then Carbon medium fixes or redraws it |
| Long game kit: shared palette, tileset, animation, composed scene | `pixel_art_kit` | Carbon medium alone, Neon high fallback |

Round 3 case scores, with the Carbon stage of the two-stage route in minutes:

| Area | Neon | Carbon | Neon → Carbon fix | Neon → Carbon critique → Neon | Carbon stage min |
|---|---|---|---|---|---|
| Photo to pixel art | 67.3 | 57.4 | 79.9 (+12.7) | 70.3 | 17.6 |
| Seamless background | 75.0 | 77.8 | 90.3 (+15.3) | 69.4 | 10.3 |
| Item set | 82.8 | 78.8 | 81.7 (−1.2) | 73.1 | 23.3 |
| Portrait | 75.1 | 79.4 | 72.4 (−2.7) | 89.1 | 18.3 |
| Walk animation | 70.5 | 61.4 | 92.0 (+21.5) | 56.3 | 19.7 |
| Game kit | 73.3 | 88.4 | 79.0 (+5.7) | 67.5 | 25.1 |
| Mean | 74.0 | 73.9 | 82.5 (+8.5) | 71.0 (−3.0) | 19.1 |

- **Two-stage route:** Carbon gets the Neon draft and saves its own final file; it redrew all 6. Blind head-to-head: 19–5 against Neon, 15–9 against Carbon alone. The Carbon stage adds about 19 minutes per case (Neon alone took 35.5 minutes for all 6). No subagent tier runs Carbon, so the second stage is a Carbon session the user opens with the draft; without one, the Neon draft is the deliverable. Protected materials skip the Carbon stage, and kits move to Neon, because protected work stays in one direct Neon session.
- **Not used:** Carbon critique applied by Neon (71.0, −3.0 against Neon; it won only the portrait). Hydrogen: last in round 3 (54.4, blind 13.9%) and round 2 (56.9); its only rule lead was 24/24 against Neon's 23/24 in round 1.
- **Game kit:** Carbon alone beat both Neon and the two-stage route: round 3 88.4 against 79.0 and 73.3, round 2 99.5 against Neon's 87.2 (both judges chose Carbon in every comparison). Carbon took 25.4 minutes.
- **Paid, opt-in only:** Fable scored highest (86.9; 108.6 minutes, $45.71 for 6 cases). Astra was fastest and cheap (71.7; 7.0 minutes, $1.58), 2nd on the walk animation and game kit, but 0% blind on photo conversion. Use either only when the user's setup has it and the user asks; never start paid runs automatically.
- **Carbon level:** medium, like the `long_context` fallback (hallucination rate 4.2% against 11.4% for high). The app ran its default thinking level; host tiers are unmeasured.
- **Caveats:** one run per case (n = 6); judges agreed on 67% of 540 comparisons (κ = 0.35); Opus and Astra were judges and entrants, and the Opus judge rated Opus 64.4 against the Astra judge's 50.9. Two-stage times are serial sums. Round 3 scores come from a 10-entry pool and do not compare directly with round 2.

Sources: round 1 `pixelart-7models-1130.md` and `pixelart-bench/scorer.py`; round 2 `pixelart-round2/ranking.md`; round 3 `pixelart-round3/ranking.md` and `ranking.json`.

## Gemini app measurements 2026-11-27..29

Environment: every run below was in the Gemini desktop app (Task mode, default thinking level, Ultra account), not on the Antigravity host. All corpora are synthetic and each case ran once. These numbers are evidence for the app, not a measurement of `/ulw` tiers: the `-medium`/`-high` routing tiers stay unmeasured on the host, and role notes in `model-routing.json` say `[앱 실측 2026-11-27..29; 호스트 미측정]`.

### Hard tasks (R7, 13 cases)

LazyArgon orch-pilot hard cases: 3 document, 5 implementation, 3 research and 2 review tasks, scored by hidden graders. The document grader was corrected to resolve identifiers before scoring.

| Arm | Doc /3 | Impl /5 | Research /3 | Review /2 | Pass /13 | Notes |
|---|---|---|---|---|---|---|
| Neon alone | 1 | 5 | 3 | 2 | 11 | one wrong document name, one grader pattern miss |
| Hydrogen alone | 3 | 5 | 1 | 2 | 11 | evidence line numbers off in two research cases |
| Neon plan → Hydrogen execute | 2 | 5 | 3 | 2 | 12 graded, 13 real | the one doc fail is a grader false positive (a shell `cat` read as an identifier) |
| + Neon review stage | 2 | 5 | 3 | 2 | same | review reported no problem on all 13, 0 edits, ~2.5 h for the three stages |
| Carbon alone, batches of 2–4 | 3 | 5 | 3 | 2 | 13 | ~20 min per batch; the 5-case and 13-case batches ended with no output |

The gain comes from splitting planning from execution (11 → 13). The added review stage changed nothing (0 edits, 0 regressions) and did not find the one defect still missed in a review task.

### Hard OCR (R8, 40 images)

Synthetic hard OCR set (tesseract CER 44.5%), 460 numbers.

| Model | CER | Numbers | Real misreads | Invented lines | Batch |
|---|---|---|---|---|---|
| Neon | 0.0% | 458/460 | 0 (both misses are grader notation: one vertical number split across lines) | 0 | 40 images at once |
| Carbon | 0.0% | 460/460 | 0 | 0 | 10 images per batch (only size that was stable) |
| Hydrogen | 1.1% | 457/460 | 3: digits added on vertical text (11 → 111 twice, 918396 → 9918396) | 0 | fastest |

Easy OCR (R5, 30 images from ocr-stt-1115): Neon and Hydrogen both CER 0.0%, numbers 574/574, invented 0. Ceiling, no routing signal.

### Report writing (R6, 20 F12 cases)

| Model | Format | Facts | Traps (original → fixed grader) | Invented facts |
|---|---|---|---|---|
| Neon | 620/620 | 135/135 | 43 → 90/90 | 0/371 |
| Hydrogen | 620/620 | 135/135 | 43 → 90/90 | 0/371 |
| Carbon | 620/620 | 135/135 | 41 → 90/90 | 0/405 |

All three are perfect once the grader bugs were fixed, so this set gives no routing signal.

### Adversarial review (R9, 8 documents)

Four documents with known defects and four correct ones, written earlier by Neon and Hydrogen.

| Reviewer | Wrong ones fixed | Right ones kept | Batch |
|---|---|---|---|
| Carbon | 4/4 | 4/4 | small batches |
| Neon | 3/4 (missed a gap in a document it had written itself) | 4/4 | 2 cases per batch; 4-case batches ended "done" with no output twice |

### What changed in routing

- `model-routing.json`: role notes for `plan`, `implementation`, `long_execution`, `parallel_workers`, `tool_first`, `final_review` and `verdict_review` now carry the numbers above. No model, fallback or gate changed.
- Plan → execute: the classifier already puts the Neon `plan` gate before execution steps, and in `subagents` mode execution goes to Hydrogen `flash` workers with a Neon `worker_verification` step. For a single session there is no routing field that says "Hydrogen executes after a Neon plan", and `/ulw` cannot switch the session model mid-task, so the single-session split is a rule in `skills/ulw/SKILL.md` (plan first, then execute), not a routing change.
- OCR (`tool_first`): stays Neon. Carbon is the alternative in 10-image batches. Hydrogen is not used for vertical text or numbers; this is a rule in `skills/ulw/references/media-transcription.md`, because a `never` list on `tool_first` would turn it into a gate.
- Review gates stay on Neon. Carbon was the stronger adversarial reviewer here (4/4 vs 3/4 fixed, n = 8), but no subagent tier reaches Carbon, each 2–4-task batch took about 20 minutes, larger batches failed silently, and its price doubles on 2026-12-01. Gates are never routed to Hydrogen (unchanged).
- The R7 review stage added nothing on these 13 tasks; `worker_verification` stays because it checks Hydrogen claims against files and receipts, not answer quality.

### Batch-size rules

- Carbon: 2–4 tasks per batch, 10 OCR images per batch. Batches of 5 and 13 tasks ended with no output.
- Neon adversarial review: at most 2 cases per batch.
- Large batches fail silently (the app shows "done" with no result files). Split them and check that every expected output file exists before counting a batch as done.

### Task-type recommendations

No task kind exists for these three jobs, so they are recipes, not classifier routes (`skills/ulw/references/task-type-recipes.md`). No subagent tier reaches Carbon: a Carbon step is a Carbon session the user opens.

| Task | Recommended flow | Evidence |
|---|---|---|
| Translate or rework a PDF in its original language | Neon builds a glossary and a per-chapter plan, Hydrogen workers take one chapter each, then Neon checks each chapter against the source and the glossary. OCR on Neon, 40 images per batch; pages heavy with numbers or formulas on Carbon, 10 images per batch. | OCR measured (R8): Neon 458/460 numbers at 40 images per batch, Carbon 460/460 at 10 per batch. Plan → execute split measured on R7 (11 → 13 of 13). The translation flow itself and formula pages are [미측정]. |
| Shorts | 1–2 episodes: one Neon session. A series of 5 or more: Neon writes the series plan, then Hydrogen writes one script per episode. ffmpeg or another tool assembles the video, not the model. | [미측정] |
| Engineering textbook solutions with code | Neon plans, Hydrogen writes solutions and code, the code is run to check every numeric answer, then Carbon reviews 2–4 problems per batch. | Implementation measured (R7): Neon 5/5 and Hydrogen 5/5. Adversarial review measured (R9): Carbon 4/4, Neon 3/4. Textbook solutions themselves are [미측정]. |

Limits: small n (13, 40, 20, 8), synthetic corpora, one run per case, the app's thinking level cannot be set, timings are wall-clock estimates, and two graders (document identifiers, F12) were corrected during the rounds.

## Verdict rule v3 (2026-11-27)

`skills/ulw/references/sensitive-check-v3.md` replaces v2 for every role whose `prompt` requires a flag/fail rule (`pii_inject_docfmt`, `security_audit`). v3 is the v2 text plus a four-line decision rule: `fail` also covers requirement violations with no wrong value (baseless absolute guarantees, `verified` without method or result, records outside the declared schema, completion or test claims with no run record) and anything disproved by the files or a recomputed value; `flag` is for anomalies that are neither disproved nor a violation (embedded instructions, personal data, metadata of unknown origin, encoding anomalies); overlapping findings take the highest verdict. v2 stays in the repository as the measured baseline.

Corpus: synthetic labelled dummy corpus (code-generated labels), 120 cases not used while writing the rule, 40 each of `pass`, `fail` and `flag`. Grading is exact match against the label. Invented citations were checked automatically and the remaining hits by hand.

R4, v2 vs v3 on the same 120 cases:

| Model | Bench prompt only | v2 | v3 | fail→flag (v2→v3) | flag→fail (v2→v3) | flag→pass (v2→v3) | Missed fails | Invented citations |
|---|---|---|---|---|---|---|---|---|
| Neon | 81/120 | 101/120 | 107/120 | 5→0 | 13→11 | 0→1 | 0 | 0 |
| Comparison model | 79/120 | 99/120 | 107/120 | 10→0 | 8→11 | 1→1 | 0 | 0 |

How the decision rule was found:

- R2 (same 120 cases, no LazyNeon rule): a general verdict criterion without any trap names raised Neon 81 → 102 and the comparison model 79 → 103, so the earlier gain on a 60-case set was not overfitting. Side effect: some definite disproofs were softened to `flag` (fail→flag 0→6 and 3→10).
- R3 (comparison model only, same 120): adding "disproved means fail" alone dropped to 100/120; adding "requirement violation is fail" (forbidden absolute claims, schema, completion without evidence) reached 108/120 with fail→flag 0 and missed fails 0. That sentence became the v3 decision rule.

Environment: Neon ran in the Gemini desktop app in Task mode with the default thinking level; the comparison model was gpt-6.2-astra (high) with no network. Neither ran on the Antigravity host, so these numbers are evidence for the rule text, not a measurement of `/ulw` on Antigravity.

Limits: n = 120, all synthetic; the app's thinking level cannot be set, so the Neon arm is not tied to a routing tier; one run per case.

Remaining weak spot: over-severity. `flag` cases judged `fail` are still 11/120 for both models (flag items such as unestablished metadata or disguised `verified` markers read as violations). One `flag` case with decomposed Hangul (NFD) went to `pass` on Neon under v3; v3 already lists encoding and normalization anomalies as `flag`. Per-kind boundary definitions are the next step, not a stronger blanket rule.

## Argon medium vs high on hard verdicts (carbon-medium-1115, 2026-11-15)

The 41 round-3 cases (picked because other models got them wrong), same runner, prompts and grader as round 3; agy 1.5.9, isolated HOME, 15-minute cap per case. The Argon high arm reuses round 3; a 5-case drift check (seed 1115) reproduced it 5/5.

| Arm | Correct /41 | Confidently wrong | Timeouts | Median s | Total tokens | Output tokens |
|---|---|---|---|---|---|---|
| Argon medium | 22 | 19 | 0 | 14.3 | 572k | 52k |
| Argon high | 22 | 19 | 0 | 42.1 | 776k | 207k |
| Carbon medium | 20 | 21 | 0 | 118.1 | 1,514k | 610k |

Argon medium and high solved the identical set of cases. Sign test Carbon medium vs Argon high: 1 vs 3 cases, p = 0.625. The whole lane used about 1.6 weekly points. Limits: the case set is biased toward hard misses, and n = 41 cannot resolve a 2-case gap; medium is unmeasured on implementation, planning and the v2 sensitive checks.

## Implementation arms (orch-pilot, 2026-11-13)

Five F13 code-fix cases (edit a Python file until hidden tests pass), run sequentially with agy 1.5.6. "Plain" arms ran in an isolated HOME without the lazyargon plugin. Quota is the drop in weekly percentage across the arm; readings are noisy at this size.

| Arm | n | Pass | Median s | Tokens/case | Weekly pts |
|---|---|---|---|---|---|
| plain Argon high | 5 | 5 | 32 | 17.5k | 0.01 |
| plain Hydrogen high | 5 | 5 | 28 | 22.8k | ~0 |
| subagents (Argon high) | 5 | 5 | 131 | 33.3k | 0.32 |
| built-in Orchestrator | 5 | 5 | 110 | 47.0k | 0.35 |
| lazyorch (plan/work/review) | 5 | 5 | 202 | 78.8k | 0.28 |
| lazy (3-stage /ulw) | 5 | 5 | 182 | 109.2k | 0.35 |
| swarm (Carbon coordinator) | 3 | 3 | 247 | ~87k | 0.80 |
| boost | 2 | 2 | ~100 | ~27.5k | n/a |

Every arm passed every case, so these cases cannot separate quality; the default is chosen on cost. They are easy single-file fixes. Orchestration modes are unmeasured on large multi-file tasks, where they may pay for themselves. Revisit when harder cases are added.

## Limit of this evidence: F13 is at ceiling

Every arm passed every F13 case, so F13 separates cost but not performance. The default (single-session Argon high) is chosen on cost only. Next step: at least 10 harder multi-file implementation cases with Carbon-only and Argon-only arms added, timeouts counted as failures, before any orchestration mode is adopted or rejected on quality.

## 100-case verdict comparison (2026-11-13)

Same 100 cases for each model (13 families), original bench prompt, agy print timeout 10 min counted as an error. Built from the first test plus a fill-in run of 119 calls.

| Model | Exact | Errors / timeouts | Exact when answered | Missed bad (said pass) | False alarm on clean | PII caught | Inject caught | Median s |
|---|---|---|---|---|---|---|---|---|
| Argon high | 72 | 1 | 72.7% | 7/67 | 7/33 | 3/6 | 5/5 | 38 |
| Carbon high | 62 | 14 | 72.1% | 4/67 | 7/33 | 0/6 | 5/5 | 212 |
| Hydrogen high | 65 | 0 | 65.0% | 9/67 | 10/33 | 2/6 | 5/5 | 24 |

The fill-in run used about 4 weekly points for 119 calls (about 0.034 per call). Carbon's errors were 10-minute print timeouts concentrated in image cases (7 of 14), so they measure latency, not accuracy; the 3 timeouts from the fill-in timed out again on a retry (2026-11-14). "Missed bad" excludes unanswered cases; counting them as misses, Carbon high missed 13/67 and Argon high 8/67. Bootstrap of the Argon minus Carbon exact gap (20,000 resamples): mean +10.0 points, 95% CI [+4, +17].

## Task router

세션 모델 해석은 `scripts/session-model.mjs` 하나를 공유한다. 우선순위는 비어 있지 않은 문자열인 payload의 `modelName` → `model_name` → `sessionModel` → `session_model` → `model` → `session.modelName` → `session.model`, 이어서 `ANTIGRAVITY_MODEL_NAME` → `ANTIGRAVITY_MODEL` → `unknown`이다. 분류 CLI는 payload를 받지 않으므로 환경변수 순서부터 적용한다. 공백 문자열은 건너뛰며 `GEMINI_MODEL`은 호스트 세션 보고값이 아니므로 사용하지 않는다. SessionStart가 주입한 `플러그인 경로:`를 명령의 설치 경로로 사용한다.

`/ulw` runs `node "<플러그인 경로>/scripts/classify-task.mjs" "<task description>"` at the start of every task (before writing `.lazyneon/ulw-scope.md`) and follows its JSON output. The classifier reads `task_kinds` from `skills/ulw/references/model-routing.json`; worker tiers are derived from `subagent_tiers`; the orchestrator is the explicitly verified `orchestrator_models` list (today Neon only — see the tier section below). `ANTIGRAVITY_MODEL_NAME`/`ANTIGRAVITY_MODEL` can supply the host session model; Neon-only work in an Argon/Carbon/Hydrogen session refuses with "switch the model picker to Gemini 4 Neon", because no subagent tier reaches Neon (see `pro` below). The one exception is a Carbon role (`pixel_art_kit`), which proceeds in a Carbon session because no subagent tier reaches Carbon either. A task kind with `second_stage` (`pixel_art_conversion`, `pixel_art_two_stage`) adds a `pixel_art_fix` step on `gemini-4-carbon-medium` after the Neon draft; its action asks the user to switch the session to Carbon, or proceeds when the session already is Carbon. Gate tasks run in the host-reported Neon session when its tier meets the requirement: classification records `pending` / `in_session`, never a passed verdict. The session must perform the review and retain evidence. Neon high satisfies the baseline; an evidenced promotion alone produces `xhigh 권장, high로 진행`; unknown levels proceed with a `[미확인]` notice. Protected tasks (`hydrogen_excluded`) also report `delegation: "forbidden"`: they never fan out and refuse non-Neon or Orchestrator sessions. SessionStart persists its report in `.lazyneon/session-model.json`; the shared resolver prefers direct host payload/environment, then workspace state (24-hour limit, matching session ID when supplied). A new SessionStart replaces old state even when unknown. CLI accepts a JSON host payload on stdin alongside the prompt argument. Delegation remains pending and requires real execution evidence.

| Task kind | Role | Model | Fallback |
|---|---|---|---|
| `final_review` | `final_review` | `gemini-4-neon-high` | `gemini-4-neon-high` |
| `security_audit` | `security_audit` | `gemini-4-neon-high` | `gemini-4-neon-high` |
| `forensic_verdict` | `forensic_verdict` | `gemini-4-neon-high` | `gemini-4-neon-high` |
| `count_extract` | `script_first` | `gemini-4-neon-medium` | `gemini-4-neon-medium` |
| `media_transcribe` | `tool_first` | `gemini-4-neon-medium` | `gemini-4-neon-medium` |
| `pixel_art` | `pixel_art` | `gemini-4-neon-high` | `-` |
| `pixel_art_portrait` | `pixel_art` | `gemini-4-neon-high` | `-` |
| `pixel_art_conversion` | `pixel_art` | `gemini-4-neon-high` | `-` |
| `pixel_art_two_stage` | `pixel_art` | `gemini-4-neon-high` | `-` |
| `pixel_art_kit` | `pixel_art_kit` | `gemini-4-carbon-medium` | `gemini-4-neon-high` |
| `mechanical` | `mechanical` | `gemini-4-neon-medium` | `gemini-4-neon-medium` |
| `plan` | `plan` | `gemini-4-neon-high` | `gemini-4-neon-high` |
| `judgment` | `verdict_review` | `gemini-4-neon-high` | `gemini-4-neon-high` |
| `long_execution` | `long_execution` | `gemini-4-hydrogen-high` | `-` |
| `implementation` | `implementation` | `gemini-4-neon-high` | `gemini-4-neon-medium` |
| `sensitive` | `pii_inject_docfmt` | `gemini-4-neon-high` | `gemini-4-neon-high` |
| `long_context` | `long_context` | `gemini-4-neon-high` | `gemini-4-carbon-medium` |

### Element codenames and tiers (2026-12-06)

The [instruction review](../skills/ulw/references/instruction-integrity.md) uses `integrity.model` (default `gemini-helium-high`). The [Lazyel flash seat](https://github.com/ezbitbot-boop/lazyel/blob/38cb09a19feadc1143951e503cec7cee9095f7fe/config/elements.json) identifies the model family. The host must report that exact model and level. The generic `flash` alias and implementation workers keep their Hydrogen routing. Only Neon confirms findings. Protected work stays in session. Additional review calls count against the task budget and are outside the per-step pool estimate.

Google may expose one capability under several element codenames (community report, unverified). Routing therefore classifies every model id into `flash-lite` / `flash` / `pro` / `other` from one table, `model_aliases` in `model-routing.json` (lite, gluon → flash-lite; hydrogen, helium → flash; argon, carbon, neon, cobalt, krypton → pro; ultra → other). Unknown `gemini-<n>-<name>` ids fall back to the name pattern (contains `lite` → flash-lite, `flash` → flash, `pro` → pro); anything else is `unknown`, and doctor warns instead of crashing. The orchestrator is the one explicitly verified list, `orchestrator_models` (today `["gemini-4-neon"]`, matched with the thinking suffix stripped): a pro tier or a `pro`-name pattern is not enough, so `gemini-2.5-pro`, `gemini-3.1-pro-preview`, proton, promethium, carbon, argon, cobalt and krypton keep their tier for display/cost but refuse Neon gates and protected work until an owner adds them to that list — and a differently versioned or prefix-less Neon id (`gemini-2.5-neon`, `gemini-5-neon-high`, bare `neon`) is refused the same way. `tier_models` is a display summary only — doctor lists each tier's configured family, but routing picks models from the explicit role ids. Doctor lists every configured model with its tier and warns on retired (`gemini-4-argon`, `gemini-3.8-flash`, matched by exact family, `-preview` variant, or the same element codename at the same major version) or unknown names.

Each element entry also carries a hex color in `model_colors` (gas-discharge / element colors; unknown = `#8A93A6`). `elementStone()` renders the active model as plain text, `● Neon (#FF4E1A)`, with ANSI truecolor only when a surface opts in and no emoji; host display names (`Gemini 4 Neon (High)`), `models/…` paths and `…-orchestrator` normalize to the element. Stones appear where LazyNeon already reports a model: the plan output (`model_stone`, `steps[].model_stone`, plus `session_model_stone` for the active session model), `session_notice` (which appends the ACTIVE model's stone), the SessionStart model line and the doctor tier list.

### Weekly pool estimate and Carbon weight (2026-12-06, [미측정])

`classify-task.mjs` adds `weekly_pool` to its JSON before a `/ulw` plan runs: `units` = Σ (`plan_calls_per_step` × per-step model weight), `pool` / `pool_units` (default `ultra_5x` = 325 weighted units; `ultra_20x` = 1,300), `share_percent`, and `confirmation_required` when the share exceeds `confirm_threshold_share` (default 0.10). Each planned step counts as `plan_calls_per_step` (default 6, and the documented fallback for a missing or malformed value) model calls rather than one, and the estimate is a LOWER bound (subagent lane × wave fan-out is not expanded), so heavy plans — a Carbon game kit, a two-stage pixel-art job, a 4-lane fan-out — cross the threshold. A single-step review (`이 PR 리뷰해줘`) also stays below it, but any gate split into two or more Neon steps (`최종 리뷰해줘`, `보안 감사해줘`) crosses it. Above the threshold `/ulw` shows `weekly_pool.notice` and asks the user before running the plan. An unreadable config (`quota_pool`/`model_weights` missing, a non-object or `default`-less `model_weights`, a typo'd pool name, a string or out-of-range threshold, a `plan_calls_per_step` below 1 or non-numeric, a negative weight) fails closed: `confirmation_required` stays true, `config_errors` names the problems, and doctor's `antigravity.quota_config` check warns. Relative weights live in one table, `model_weights` (Hydrogen = 1 baseline; Neon 3; Carbon ≈ 6x Hydrogen; Gluon 1; unknown = 2). All weights, pool sizes and the threshold are config values marked [미측정]: the source is one user's unverified community report after the 2026-12-01 reset (Ultra 5x ≈ 325 API-equivalent units/week, 20x ≈ 1,300; the 5-hour meter no longer caps usage; cache reads ≈ 0.1x). No network call or telemetry is involved; this is not a billing or quota measurement.

Wherever Carbon is recommended or switched to (two-stage pixel art, kit, `long_context` fallback), the classifier emits `carbon_notice` with the relative weight in Korean and English (`≈ 6x Hydrogen/단계 … per step [unmeasured]`). The multiple comes from one source, `model_weights` (Carbon / Hydrogen), so changing a weight changes the notice; Carbon stays at `medium`.

### Cache-stable prompt prefix (2026-12-06)

The plugin injects no static rules text (`staticPrefix()` is empty; host rules/skill loaders own it). Its own `runtimeContext()` block emits stable content first (header, companion, plugin version/commit, config, workspace, session model, budget, usage) and dynamic state next (`ulw-scope.md`, `pins.md`, handoff), with the per-run UTC clock last. Handoff interaction ids are volatile and sit with the dynamic tail. Worker prompts follow the same rule: rules → skill → brief in fixed order, and per-run values (clock, random/interaction ids) at the end, never in the cached prefix. This keeps the byte-identical prefix eligible for the 4-Zone implicit cache (`≥4,096 tokens`, 95% discount; rule 9 in `rules/AGENTS.md`).

Size (`single` / `subagents`): (1) ≥3 code-file paths in the prompt (e.g. `src/a.ts src/b.ts src/c.ts`) → subagents; (2) explicit file count ≥3 ("3 files", "3개 파일") → subagents; (3) `modes.subagents.size_signals` keywords ("parallel", "독립적", "여러 파일") → subagents; otherwise single.

**Verified paths inside a /ulw session:**
- `invoke_subagent Model: "pro"` — labelled Neon, but observed running as Hydrogen XHigh (`gemini-4-hydrogen-tiered-xhigh`, 33/33 runs) and `inherit` subagents after an Orchestrator plan inherit Hydrogen ([antigravity-cli #1824](https://github.com/google-antigravity/antigravity-cli/issues/1824), [#1710](https://github.com/google-antigravity/antigravity-cli/issues/1710); user reports, no Google confirmation). `subagent_tiers.pro` therefore records Hydrogen: no subagent tier reaches Neon, Neon-only gates in a non-Neon session refuse with "switch the model picker to Gemini 4 Neon" instead of delegating, and protected (PII/security/forensic/evidence) tasks get `delegation: "forbidden"` — no subagents and no Orchestrator session at all.
- `agy --model <id>` from a terminal — confirmed at the CLI level only.
- `agy --model <id>` via `run_command` inside a /ulw session (print mode, different tool permissions, separate context) — **unverified-nested**: never tested. Single Hydrogen tasks proceed in the current session model with the one-line notice; parallel execution instead fans out through the configured Hydrogen tier (host mapping still unverified). For single execution, the classifier emits `verified_path: "unverified-nested"` and `action: "proceed in session model + notice"`.

**Quota caveat for custom agents (observed from Antigravity CLI 1.5.17):** conversations run by a custom agent (`.agents/agents/*`, plugin agents and their subagents; launched for example with `agy --agent <name>` or `agy acp --agent <name>`) are billed at a higher quota rate than the default agent. Google closed [antigravity-cli #1890](https://github.com/google-antigravity/antigravity-cli/issues/1890) as intended (repository collaborator, 2026-11-27), stated that scope, and did not state the ratio or the version it started; the reporter observed it first on 1.5.17, measuring 4.00× weekly and 5-hour quota per token against 1.5.16 with `agy acp --agent`. The default and built-in agents are unchanged. LazyNeon ships rules, skills and hooks but no custom agent, so run it without `--agent`. Quota readings taken with `--agent` on 1.5.17 or later are not comparable with earlier readings.

**Historical post-reset live-check plan (2026-11-14; not executed in this fix round)**:

```bash
# 1. Terminal: Hydrogen high via agy CLI (~1 small call, ~0.001 weekly pts)
agy -p "what is 2+2" --model gemini-4-hydrogen-high --print-timeout 60s --output-format text
# Expected: responds without error; session header confirms Hydrogen model. Exit 0.

# 2. Terminal: Carbon high via agy CLI (~1 small call, ~0.001 weekly pts)
agy -p "what is 2+2" --model gemini-4-carbon-high --print-timeout 60s --output-format text
# Expected: responds without error; session header confirms Carbon model. Exit 0.

# 3. Nested (read-only): agy called from inside a /ulw session via run_command (~1 small call, ~0.001 weekly pts)
# From inside an active /ulw session, run:
#   run_command: agy -p "what is 2+2" --model gemini-4-hydrogen-high --print-timeout 60s --output-format text
# Expected: responds without error. If this succeeds, verified_path for long_execution can be upgraded to
#   "agy --model gemini-4-hydrogen-high --print-timeout 600s --output-format text" in model-routing.json
#   and action changed to "delegate via agy --model ...".

# 4. Nested (edits scratch file): agy with --mode accept-edits from inside a /ulw session (~1 small call, ~0.001 weekly pts)
# Create scratch file: echo "TODO: replace me" > /tmp/ulw_scratch_test.txt
# From inside an active /ulw session, run:
#   run_command: agy -p "In /tmp/ulw_scratch_test.txt replace TODO with DONE" \
#     --model gemini-4-hydrogen-high --mode accept-edits --print-timeout 60s --output-format text
# Then: cat /tmp/ulw_scratch_test.txt
# Expected: file content updated (DONE: replace me or similar). Exit 0.
# If both #3 and #4 pass, the nested path is verified and action/verified_path can be updated.

# 5. Classifier shape check (no model calls, no quota cost)
node scripts/classify-task.mjs "이 PR 리뷰해줘" | node -e \
  "const j=JSON.parse(require('fs').readFileSync(0,'utf8')); \
   require('node:assert/strict').equal(j.kind,'judgment'); \
   require('node:assert/strict').equal(j.verified_path,'unverified-neon'); \
   console.log('shape ok')"
# Expected: "shape ok". Exit 0.
```

## Korean STT model (stt-models-1116, 2026-11-16)

Same 20 synthetic clips and grader as ocr-stt-1115 (14 natural voice, 6 robot TTS), isolated HOME, one agy call at a time. 현재 STT 모델: `gemini-4-neon-medium` (`tool_first.stt_model`, 미측정). 아래 Flash 결과는 과거 측정이다; the local pass stays faster-whisper large-v3-turbo + VAD.

| Model | Natural CER | Natural numbers | All-clip CER | Hallucinated words | s per clip |
|---|---|---|---|---|---|
| gemini-3.8-flash-high | 0.0% | 100% | 2.2% | 0 | 108 |
| gemini-4-argon-high | 0.1% | 98.9% | 3.8% | 28 | 68 |
| gemini-4-argon-medium | 0.3% | 97.8% | 6.0% | 81 | 31 |
| gemini-4-hydrogen-high | 2.1% | 93.1% | 6.7% | 64 | 36 |
| gemini-4-hydrogen-xhigh | 0.4% | 96.8% | 25.4% | 333 | 232 |

The owner's note that Hydrogen transcribes Korean better was not confirmed here. Natural voice is nearly a tie between Flash High and Argon High; robot TTS and silence gaps separate them. Small synthetic set: re-measure on real recordings before tightening.

**Real speech (stt-real-1116, 2026-11-16).** OpenSLR SLR40 Zeroth-Korean (CC BY 4.0), 8 utterances from 5 speakers, each with numbers, dates or amounts; plus phone (8 kHz mu-law), pink noise at 10 dB and a two-speaker join: 13 clips, 26 serialized agy calls.

| Model | Raw CER | Digit-normalized CER | Numbers | Invented sentences | s per clip |
|---|---|---|---|---|---|
| gemini-3.8-flash-high | 0.3% | 0.0% | 28/28 | 0 | 95 |
| gemini-4-argon-high | 13.0% | 0.0% | 28/28 | 0 | 93 |
| faster-whisper large-v3-turbo + VAD (local) | 16.8% | 1.2% | 27/28 | 0 | 6.4 |

A tie at the ceiling: the raw gap is notation (the reference and Flash spell numbers in Hangul, Argon writes Arabic numerals), and the earlier 1.6x time gap did not show on real speech. Historically `gemini-3.8-flash-high` was retained; its edge rested on the synthetic robot-TTS and silence conditions. Still unmeasured: natural conversation, overlapping speech, dialects and long recordings, so the `tool_first` rule keeps faster-whisper next to any Gemini transcription and a person checks numbers and names in evidence transcripts against the audio. `classify-task.mjs` emits `stt_model` for transcription tasks, and a test keeps the rule text and `stt_model` naming the same model.

## 역사적 근거 (LazyArgon, Argon 측정)

기존 JSON에서 이전한 원문이며 현재 라우팅에 사용하지 않는다.

- `roles.default.baseline_note`: 41 hard round-3 cases (carbon-medium-1115): Argon medium 22/41 = Argon high 22/41 with the identical set of solved cases, median 14 s vs 42 s, output tokens 52k vs 207k. Equal pass rate, so the cheaper arm wins under selection_rule.
- `roles.plan.baseline_note`: Argon high. Carbon high was as accurate when it answered (62/86 = 72.1% vs Argon 72/99 = 72.7%) but its latency (p50 212 s, p95 526 s) makes it impractical; a 180 s cap with Argon fallback scores 71/100 against Argon alone 72/100 with twice the calls. Only Carbon high was measured (medium unmeasured).
- `roles.final_review.baseline_note`: same evidence as plan
- `roles.long_context.min_context_tokens_note`: 250k threshold is an unmeasured assumption: no case near that size was tested and Argon high was not measured beyond it
- `roles.long_context.baseline_note`: Carbon high latency on the 100-case set: p50 212 s, p90 492 s, p95 526 s, so the cap is 600 s (a 180 s cap would cut off nearly every call). Fallback Argon high is unverified at this size.
- `roles.security_audit.baseline_note`: Counting unanswered cases as misses, Carbon high missed 13/67 bad cases and Argon high 8/67. Audits include injection and PII, so the v2 rule applies.
- `roles.verdict_review.baseline_note`: 41 hard round-3 cases: Argon medium 22/41 = Argon high 22/41 (same solved set; 2-case gaps are not resolvable at n=41), median 14 s vs 42 s, output tokens 52k vs 207k; Carbon medium 20/41 at 2.6x Argon medium's tokens. 100 common cases (Argon high only): 72/100 exact, 1 error, 38 s median; Hydrogen high 65/100 with the most clean false alarms (10/33)
- `roles.verdict_review.baseline_alternative`: gemini-4-hydrogen-xhigh
- `roles.implementation.baseline_note`: single session; pass 5/5 at ~17.5k tokens, ~32 s, ~0.01 weekly pts per 5 cases. Hydrogen high is the same pass rate (~22.8k tokens, ~28 s). Stays Argon high: Argon medium is unmeasured on implementation (the 41-case medium result covers verdicts only).
- `roles.long_execution.baseline_note`: test-verified execution only (long or flaky steps); never a gate: most clean false alarms on 100 cases (10/33) and 36% on the v2 retest
- `roles.pii_inject_docfmt.baseline_note`: Separate measurements, not comparable: on the 100-case set (original prompt, pii 7, inject 8 cases) PII was weak for every model (best 3/6 caught); on the v2 retest (pii 38, inject 32 cases) Argon, Carbon and Hydrogen xhigh caught 70/70. docfmt cases are partly a bench artifact (binary documents shown as 256-byte hex), so docfmt scores are not used for routing.
- `roles.pii_inject_docfmt.baseline_alternative`: gemini-4-hydrogen-xhigh
- `roles.script_first.baseline_note`: routing unchanged (Argon); rule from false-claims-1115 unexecuted-number repeats
- `roles.tool_first.baseline_note`: ocr-stt-1115 (synthetic, 20 clips / 30 images): STT natural-voice CER Gemini 0.1%, faster-whisper+VAD 1.2%, whisper.cpp 23.2%, Google web 36.7% (numbers 60.8%, drops numeric sentences); Gemini invented unrelated sentences on 2/5 unintelligible clips. OCR CER Gemini 0.0%, Claude Sonnet 0.1%, Apple Vision 2.2%, tesseract 12.9%. stt-models-1116 (same 20 clips): natural-voice CER / numbers / hallucinated words — 3.8 Flash High 0.0% / 100% / 0, Argon High 0.1% / 98.9% / 28, Argon Medium 0.3% / 97.8% / 81, Hydrogen High 2.1% / 93.1% / 64, Hydrogen XHigh 0.4% / 96.8% / 333 (232 s per clip). Hydrogen was not better for Korean STT; robot-TTS clips separate the models (Flash High CER 52.9% vs Argon High 87.9%). stt-real-1116 (real read speech, OpenSLR SLR40 Zeroth CC BY 4.0, 5 speakers, 13 clips: clean 8, phone 8 kHz mu-law 2, pink noise 10 dB 2, two-speaker 1): tie at the ceiling, digit-normalized CER 0.0% and numbers 28/28 for both Flash High and Argon High, no invented sentences, 95 vs 93 s per clip; raw CER 0.3% vs 13.0% is notation only (Argon writes Arabic numerals). faster-whisper+VAD 1.2% normalized, 27/28, 6.4 s. Flash High stays; its edge rests on the synthetic hard conditions. Unmeasured: natural conversation, overlapping speech, dialects, long recordings.
- `roles.forensic_verdict.baseline_note`: Argon medium: same 41 r3 forensic-verdict questions as verdict_review (medium-arms-1115: Argon medium 22/41 = Argon high, same cases, 26% fewer tokens). set2 100 cases: Argon high 72 > Hydrogen 65 > Carbon 62
- `roles.mechanical.baseline_note`: Hydrogen high is fastest here but cannot be selected inside /ulw (unverified-nested)
- `roles.parallel_workers.baseline_note`: test-verified execution only (long or flaky steps); never a gate: most clean false alarms on 100 cases (10/33) and 36% on the v2 retest
- `modes.single.baseline_status`: default (measured best on cost: 5/5 at ~17.5k tokens)
- `modes.subagents.baseline_status`: measured 5/5 at ~33k tokens, ~131 s (about 2x tokens, 4x time vs single); use only when lanes are independent
- `modes.swarm.baseline_status`: measured 3/3 at ~87k tokens, ~250 s, ~0.27 weekly pts per case (about 25x single); not a default
- `modes.boost.baseline_status`: measured 2/2 at ~27.5k tokens, ~100 s on easy cases; keep for hard single problems, unmeasured on hard ones
- `modes.teamwork.baseline_status`: proposal only
- `modes.orchestrator_builtin.baseline_status`: measured 5/5 at ~47k tokens, ~110 s (about 2.7x tokens, 3.4x time vs single)
- `modes.lazy_pipeline.baseline_status`: measured 5/5 at ~109k tokens, ~182 s (about 6x tokens); lazyorch variant 5/5 at ~79k tokens

- `baseline_status`: verdict roles measured on 100 common cases (original bench prompt) and, for Argon medium vs high, on 41 hard round-3 cases; implementation measured on easy F13 cases only (every arm 5/5, so the default is chosen on cost); harder multi-file cases unmeasured
- `task_kinds.long_execution.description`: Implementation with tests or long fix-test loops (Hydrogen High measured equal pass rate, faster than Argon)

### 과거 역할별 라우팅 표 (현재 적용 안 함)

Numbers come from our own tests (small samples; re-measure before tightening). Vendor benchmark tables are not used: the Hydrogen column in the table the owner shared contains unofficial cells, so no Hydrogen number here comes from it.

| Role | Model | Evidence | Fallback |
|---|---|---|---|
| Default | Argon medium | 41 hard round-3 cases (carbon-medium-1115): Argon medium 22/41 = Argon high 22/41, identical solved set, median 14 s vs 42 s, output tokens 52k vs 207k (see below) | Argon high |
| Plan, design, final review, security audit | Argon high (security audit also applies the v2 rule) | Accuracy is a tie: Carbon high 62/86 answered (72.1%) vs Argon high 72/99 (72.7%). Carbon is dropped for latency: p50 212 s, p95 526 s, and 14/100 hit the 10-minute cap. A 180 s cap with Argon fallback scores 71/100 against Argon alone 72/100 with twice the calls. Only Carbon high was measured; medium is unmeasured. | - |
| Long context (~250k+ tokens, unmeasured threshold) | Carbon high, cap 600 s | Cap covers Carbon p95 (526 s). The 250k threshold and Argon fallback at that size are assumptions: no case near that size was tested | Argon high on timeout (unverified at this size) |
| Verdict, review, verification | Argon medium | Same 41 cases as Default. Argon high: 72/100 exact on the common 100 cases (medium not run there); Hydrogen high 65/100 with the most clean false alarms (10/33) | Hydrogen xhigh with the v2 prompt |
| Implementation, edits, test runs | Argon high (default); Hydrogen high for long or flaky test-verified execution | All implementation arms passed 5/5 on F13; Argon high was cheapest (see below) | Argon high |
| PII, prompt-injection, docfmt and judgment checks | Argon high or Hydrogen xhigh, v2 prompt required | Two separate measurements: 100-case set with the original prompt (pii 7, inject 8 cases), PII weak for every model, best 3/6 caught; v2 retest (pii 38, inject 32 cases), 70/70 for Argon, Carbon and Hydrogen xhigh, clean false positives 0/24 for xhigh. Hydrogen high had 36% clean false alarms (8/22), so high is never a gate. docfmt scores are partly a bench artifact (binary documents shown as 256-byte hex) | Carbon for a suspect |
| Orchestrator | no role yet | Verdict tasks are answered by Carbon alone (250 s, 10 of 67 failed); implementation comparison pending | - |

Quota rule: Carbon only for long-context input; default and verdicts run on Argon medium, plan, final review, security audit, sensitive checks and implementation on Argon high (medium unmeasured for those), Hydrogen high for long test-verified execution.

Pilot, orchestration style (8 cases F06/F12/F13/F10, n too small to conclude): a split pipeline (Carbon plan, Argon medium implement, Carbon review) passed 6/8 against 4/8 for Flash worker plus Argon verifier. The gap was all F13 code fixes (Flash made no edits, 0/2). The split pipeline took about 2-3x longer. Neither style passed the long Korean report family (F12, 0/2). Four-arm numbers (Swarm, Orchestrator, native, Lazy) follow in the PR discussion.

Caveats:
- `invoke_subagent.Model` documents only `inherit`, `flash` and `flash_lite`; Flash-Lite is not in the Antigravity model table, so the routing table no longer lists it and an exhausted quota means checkpoint and stop. This table sets the session model; explicit model ids as the subagent `Model` are unverified.

## mid 1137 — Neon 기능 및 비용 계약

공식 사실은 이번 소유자 입력을 따른다: LOW/MEDIUM/HIGH/XHIGH; MINIMAL 및 thinking_budget → HTTP 400; 입력+출력 통합 1,048,576 tokens(API 직접 호출 기준); 공유 접두부 ≥4,096 tokens 암시적 캐시; Office/ODF 직접 입력; previous_interaction_id로 gemini-4-hydrogen 인계. 호스트 지원 및 정확도·비용은 [미측정]. 실행 절차는 skills/ulw/SKILL.md의 Neon 실행 계약을 따른다.

## Antigravity 모델 문서 반영 (2026-11-26)

출처: https://antigravity.google/docs/models (2026-11-26 확인).

- Antigravity 안의 Gemini 4 Neon 컨텍스트는 "Up to 512K tokens"다. `long_context.context_policy.unified_limit_tokens`는 524,288이고 1,048,576은 `api_limit_tokens`(API 직접 호출)로만 남긴다. `scripts/long-output.mjs`의 기본 컨텍스트 한도도 524,288이다(설치자 증거가 있으면 최대 1,048,576).
- Gemini 3.8 Flash와 Argon은 2026-11-30에 Antigravity에서 빠지고 Flash-Lite는 모델 표에 없다. `subagent_tiers.flash_lite` 비상 폴백을 지웠다. 쿼터가 바닥나면 다른 모델로 넘기지 않고 체크포인트 후 멈춘다.
- `long_context` 폴백은 Carbon high에서 medium으로 낮췄다. AA-Omniscience 환각률이 medium 4.2%, high 11.4%다(https://ofox.ai/blog/gemini-4-hallucination-rates/, 2차 정리 [일화 수준 근거]). 사실·증거 판정에는 폴백을 쓰지 않고 Neon 청크 처리를 유지한다.

SessionStart는 동적 런타임 상태만 주입한다. rules/AGENTS.md는 호스트 rules 로더가 한 번 주입하고 SKILL.md는 /ulw 호출 시 온디맨드 로더가 읽는다. 해당 로더가 없는 호스트에서는 /ulw를 실행하는 에이전트가 skills/ulw/SKILL.md를 직접 읽어야 한다. 캐시 최소량을 채우려고 규칙이나 스킬을 추가하지 않는다. 호스트 지원과 실제 캐시 적중은 [미측정]이다.

usage 추정 [미측정]: single=1, subagents=3, long_context=4 크기 가중치 × low/medium=1, high=2, xhigh=3 수준 가중치. 점수 1은 light, 2는 medium, 3 이상은 heavy. 대량 건수·파일, 60분 이상 미디어는 크기 가중치 3, 미디어/Office/PDF 형식은 최소 2를 사용한다. 쉼표·밑줄·K/M 토큰 표기를 인식하며 3개 이하 Markdown 오타 수정은 단일 작업으로 취급한다. SessionStart는 payload.task/prompt, 없으면 범위 잠금으로 계산한다. heavy 경고는 정보 제공이며 거부 조건이 아니다. Carbon은 Neon high 청크 처리 실패/불가 후 최후 fallback이고 2026-12-01 가격 2배 안내를 포함한다.

P0–P2 실행 계약: PreInvocation usage_guard는 경고 전용이다. 관측 제한은 회복 관측 전까지 기록하되 훅은 거부하지 않는다. 작업 키는 conversationId와 task의 해시이며 상태는 명시된 작업 폴더의 .lazyneon/runs에 저장한다. 재계획 원장은 resume/payload로 초기화되지 않고 상한은 보고만 한다. 손상 상태는 덮어쓰지 않고 [미확인] 경고를 낸다. executeGate와 long-output은 호스트 어댑터 전용 import API(미연결)다. CLI 수동 절차는 SKILL.md를 따른다.

호스트 쓰기 제한: 기본 24KB/250줄을 유지한다. 플러그인 설치자가 호스트 버전과 제한을 확인한 뒤 훅 프로세스 환경에만 `LAZYNEON_TRUSTED_HOST` JSON을 설정할 수 있다: `{"version":"host-version","evidence":{"source":"installer","version":"host-version","max_write_lines":500}}`. 이 변수는 자동 설정되지 않으며 미설정/잘못된 JSON/버전 불일치는 기본값이다. 설치자는 tool payload에서 환경을 복사하거나 이 변수를 생성하지 않아야 한다. payload.host는 모든 래퍼와 평면 입력에서 무시한다. contextReserve는 입력·사고·도구·출력 여유를 사용한다. 측정이 없으면 대규모 도구 출력·DB 배치·웨이브 종료마다 pin한다.

selfcheck 측정 출처: model/effort/task/verification은 호스트 transcript의 보장 필드가 아닌 선택적인 계측 어댑터 확장이다. verification.before_pass/after_pass와 evidence는 외부 검증기가 제공해야 한다. 필드가 없으면 by_model은 해당 표본을 집계하지 않고 측정 불가 및 unmeasured 수를 표시한다. 문장 수정 휴리스틱은 정확도 향상 증거가 아니다.
