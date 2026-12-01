# LazyNeon 키워드 라우팅 표

`rules/AGENTS.md`에서 분리한 전체 표다. 규칙 파일이 호스트 토큰 예산을 넘으면 잘리지 않고 **통째로 빠지므로**(google-antigravity/antigravity-cli #1254) 규칙 파일에는 요약만 두고 이 표는 필요할 때 읽는다. 각 스킬의 `SKILL.md` 프런트매터 `description`이 1차 라우팅 근거다.


| Keyword(s) | Skill / Action | Role & Purpose |
|---|---|---|
| "/ulw", "ulw", "ultrawork", "ulw-loop", "ulw-plan", "mass-ulw", "plan this", "작업 계획", "계획 실행" | `$ulw` | Autonomous workflow (3-line scope lock, budgeted fan-out, runtime verification) |
| "review work", "QA work", "작업 검증", "행동 검증" | `$gf-qa-behavioral-verification` | Runtime behavioral verification, negative-path & error-masking check |
| "artifact consistency", "산출물 무결성", "미러 검증" | `$gf-qa-artifact-consistency` | Dual-copy tree, manifest & generated artifact parity check |
| "computed outputs", "수식 검증", "참조 무결성" | `$gf-qa-computed-outputs` | Formula, derived metric, link & ID cross-reference check |
| "ulw-research", "ulw research", "deep research", "ultra-research" | `$ulw-research` | Saturation research with budgeted subagent waves & debate |
| "flaky-guard", "flaky test" | `$ulw` | Stress-run test hardening via `skills/ulw/references/flaky-guard.md` |
| "arch-guard", "architecture drift" | `$ulw` | Clean Architecture audit via `skills/ulw/references/arch-guard.md` |
| "hypothesis-tree", "falsification" | `$ulw` | 3-hypothesis root-cause isolation via `skills/ulw/references/hypothesis-tree.md` |
| "swarm-sync", "file ownership" | `$ulw` | Partitioned conflict-free swarm via `skills/ulw/references/swarm-sync.md` |
| "ui-loopback", "visual loopback" | `$visual-qa` | Real-time UI multimodal remediation via `skills/visual-qa/references/ui-loopback.md` |
| "dual-verify", "co-verify" | `$ulw` | 2-Pass co-verification via `skills/ulw/references/dual-verify.md` |
| "repo-survey", "deepsearch" | `$ulw` | Whole-codebase topology via `skills/ulw/references/repo-survey.md` |
| "self-audit", "잘못했어요", "반성문" | `$ulw` | Agent confession & rollback via `skills/ulw/references/self-audit.md` |
| "vector diagram", "구조도 생성" | `$image-prompt` | Code-based vector diagram via `skills/image-prompt/references/vector-diagram.md` |
| "diagram design", "다이어그램", "diagram-design", "도식화" | `$diagram-design` | Branded editorial diagram design (39 visual types) |
| "programming", "strict types", "코드 작성" | `$programming` | Strict types, modern stacks, TDD & 250 LOC ceiling |
| "debugging", "debug this", "버그 추적" | `$debugging` | Hypothesis-driven runtime debugging across any binary |
| "refactor", "리팩토링", "구조 개선" | `$refactor` | Intelligent code refactor & restructuring |
| "ast-refactor", "ast grep", "ast-grep", "codemod", "sg" | `$ast-grep` | AST-shape search/rewrite across 25 languages via sg CLI |
| "git commit", "git master", "커밋" | `$git-master` | Atomic commits, history analysis, rebase/bisect |
| "remove slop", "clean ai code", "코드 슬롭 제거" | `$remove-ai-slops` | Parallel AI code smell elimination across 10 categories |
| "no comments", "주석 정리", "주석 지워" | `$no-comments` | Comment-hating reviewer subagent; root-cause fixes for flagged workarounds |
| "same mistake again", "같은 실수", "교훈 남기기", "근본 원인" | `$encode-lessons` | Turn repeated corrections into lint/test/hook; fix root causes |
| "verification skill", "검증 스킬 만들기", "앱 돌려서 확인" | `$create-verification-skill` | Generate a project-local verify skill that drives the real app and keeps evidence |
| "hate", "hate this plan", "이 계획 공격", "반대 의견 하나" | `$hate` | User-invoked: single strongest objection + cheapest falsifying test |
| "shower", "cold read", "fresh eyes", "처음 보는 눈", "콜드 리드" | `$shower` | Zero-context subagent cold read of an artifact (diagnose only; pairs with `gf-qa-behavioral-verification`) |
| "factchk", "통념 반증", "양방향 근거", "진짜 맞아" | `$factchk` | Two-direction source check of reality claims, local evidence first, ≤8 web searches, report-only by default (forensic/legal report verification stays with workspace `report-guard`) |
| "mandela", "leakage audit", "self-grading test", "자기 채점", "검증 누수" | `$mandela` | Eval/metric leakage audit, 8 patterns, read-only (complements `gf-qa-computed-outputs`) |
| "dedot", "가운뎃점", "middle dot", "점 정리" | `$dedot` | Korean middle-dot (·) review, suggestion-only |
| "coding sessions", "past session", "세션 복구" | `$coding-agent-sessions` | Cross-platform coding-agent session finder |
| "data analysis", "csv", "parquet", "duckdb", "polars" | `$data-scientist` | DuckDB/Polars resident-kernel data processing |
| "데이터 시각화", "빈도 막대", "Vega-Lite", "chart selection" | `$dataviz` | 표와 차트 선택, 로컬 명세 검사 |
| "frontend", "ui-ux", "design system" | `$frontend` | Senior designer-grade UI/UX design systems & motion rules |
| "visual-qa", "pixel diff", "ui check", "시각적 검증" | `$visual-qa` | Multimodal UI verification & CJK precision review |
| "image-prompt", "공냥 프롬프트", "이미지 프롬프트" | `$image-prompt` | Image generation prompt compiler & playbook |
| "도트", "픽셀아트", "스프라이트", "pixel art", "sprite" | `pixel_art` → Neon | Items, icons and other single drawings: Neon alone. |
| A pixel-art keyword plus "초상화", "아바타", "portrait", "avatar" | `pixel_art_portrait` → Neon | Portraits, also from a photo: Neon alone. |
| A pixel-art keyword plus "애니메이션", "프레임", "스프라이트 시트", "배경", "타일", "이음매", "최고 품질", "animation", "sprite sheet", "background", "seamless", "best quality" | `pixel_art_two_stage` → Neon draft, then Carbon | Neon drafts; the user opens a Carbon session that fixes or redraws the draft. |
| "사진을 도트로", "일러스트를 픽셀아트로", "photo to pixel art", "illustration into pixel art" | `pixel_art_conversion` → Neon draft, then Carbon | Same two stages for a source image. |
| A pixel-art keyword plus "게임 키트"/"game kit", or plus three of 팔레트/palette, 타일/tiles, 애니메이션·프레임/animation, 장면/scene | `pixel_art_kit` → Carbon (Neon fallback) | Long multi-step set: Carbon alone. Fable or Astra only when the user's setup has them and the user asks. See the [benchmark](model-routing.md#pixel-art-app-measurements-2026-11-3012-01). |
| "logo design", "로고 디자인", "로고 제작", "logo-design" | `$logo-design` | Professional SVG logo & brand identity design |
| "material-first", "AI 티 안나게", "DDD 워크플로우", "재료 선제작", "3문서 분리" | `docs/material-first-design.md` | Universal Material-First Design Orchestration across Web, HTML/PDF Reports, Diagrams, Images & Logos |
| "doctor", "플러그인 진단", "plugin doctor" | `node scripts/doctor.mjs` | Plugin environment & consistency diagnostics (read-only) |
