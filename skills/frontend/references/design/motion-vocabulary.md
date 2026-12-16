---
name: motion-vocabulary
description: "Named UI motion vocabulary: 36 common motion and micro-interaction patterns (skeleton shimmer, typing indicator, toast, modal scale-fade, container transform, and more), each with an English and Korean name, one-line look, when to use and avoid, default duration and easing, prefers-reduced-motion behaviour, and a minimal CSS/JS build hint without a motion library. Load it whenever a request asks for motion, animation, loading, feedback, or transitions, so the brief names the exact pattern before any code."
---

# Motion Vocabulary — 36 Named Patterns

Vague motion requests ("make it feel alive", "add some animation") produce vague motion. A named pattern produces the motion that was asked for, because the name carries the look, the trigger, the timing, and the reduced-motion path at once. This file is the name list. It stacks on `interaction-skill.md` (mechanics and the beui.dev source recipe) and adds zero visual taste; colour, type, and material still come from the style skill and `DESIGN.md`.

## 1. How to use this list

1. **Name before you build.** For every element that moves, write one line in the brief: `Motion: <number> <English name> — <element> — <trigger>`, for example `Motion: 05 Typing indicator — assistant reply bubble — while the reply is pending` or `Motion: 20 Toast — "Saved" — after autosave`. When the user describes a motion in their own words ("grey boxes that shimmer while loading", "회색 박스가 반짝이는 로딩"), map it to the pattern name and confirm the name back in the brief.
2. **Pick from this list first.** If two names fit, take the one whose "Use" line matches the user's job, not the more striking one. If none fits, name the nearest pattern, write `novel:` with the difference, and record the new mechanism in the `DESIGN.md` Motion & Interaction section before building it.
3. **Timing comes from `DESIGN.md`.** The durations and easings below are starting defaults. When `DESIGN.md` has motion tokens, they win; when it has none, add the defaults you use to `DESIGN.md` first.
4. **Every pattern ships its reduced-motion path.** Write movement inside `@media (prefers-reduced-motion: no-preference) { … }` so the reduced path is the default, and check `matchMedia('(prefers-reduced-motion: reduce)')` before starting Web Animations API (WAAPI) motion. Under `reduce`, movement (translate, scale, rotate, parallax, loops) becomes an opacity cross-fade of at most 150 ms or an instant state change; progress indicators keep showing progress. Any state a motion conveys is also given in text or announced (`role="status"`, `aria-live`). When motion starts automatically, lasts more than 5 seconds and appears alongside other content, give users a way to pause, stop or hide it unless the motion itself is essential. Keep progress values and status text available when decoration stops. Sources: S15, S41, S67, S81, S82, S92.
5. **Compositor-only by default.** Animate `transform` and `opacity` (and `filter` sparingly). Exceptions are named in the pattern (13 and 15 animate a small SVG stroke; 26 animates one panel's height). Sources: S66, S68.

## 2. Default timing tokens

Values are the Material 3 system motion tokens (S02, S03). NN/g puts most UI animation in the 100–500 ms range: about 100 ms for simple feedback, 200–300 ms for larger screen changes, and exits a little shorter than entrances (S21).

| Token | Value | Typical use |
|---|---|---|
| `short1`–`short4` | 50 / 100 / 150 / 200 ms | Press, toggle, check, tooltip, icon swap |
| `medium1`–`medium4` | 250 / 300 / 350 / 400 ms | Modal, sheet, drawer, tab indicator, page transitions |
| `long1`–`long4` | 450 / 500 / 550 / 600 ms | Container transform, large travel on big screens |
| Emphasized decelerate | `cubic-bezier(0.05, 0.7, 0.1, 1)` | Elements entering the screen |
| Emphasized accelerate | `cubic-bezier(0.3, 0, 0.8, 0.15)` | Elements leaving the screen |
| Standard | `cubic-bezier(0.2, 0, 0, 1)` | Elements moving or resizing while on screen |
| Linear | `linear` | Loops (spinner, shimmer) and progress tied to scroll or data |

## 3. The patterns

Each entry: **Looks** (one line), **Use**, **Avoid**, **Timing**, **Reduced motion**, **Build** (minimal CSS/JS, no motion library), **Sources** (IDs in section 4).

### A. Loading and waiting

### 01 Skeleton shimmer — 스켈레톤 시머
- **Looks:** grey blocks shaped like the coming content, with a light band sweeping across them left to right.
- **Use:** first load of a screen whose layout is known, for waits under about 10 seconds.
- **Avoid:** waits under 1 second (show nothing for ~300 ms first), layouts you cannot predict, long jobs (use 03), skeletons whose shape differs from the final content (layout shift).
- **Timing:** up to three 1.2–1.6 s linear sweeps; content replaces blocks with a 150–200 ms fade.
- **Reduced motion:** static grey blocks with a loading status.
- **Build:** block `position:relative; overflow:hidden; background:var(--skeleton)`; `::after { content:""; position:absolute; inset:0; transform:translateX(-100%); background:linear-gradient(90deg, transparent, var(--skeleton-hi), transparent); animation:sweep 1.4s linear 3 }`, `@keyframes sweep { to { transform:translateX(100%) } }`. Region gets `aria-busy="true"`; blocks get `aria-hidden="true"`.
- **Sources:** S22, S16, S44, S69

### 02 Spinner — 스피너
- **Looks:** a ring or arc rotating in place.
- **Use:** unknown-length waits of about 2–10 seconds for one region or control.
- **Avoid:** waits under 1 second (it flashes), waits over 10 seconds (use 03 with an estimate), full screens with a known layout (use 01).
- **Timing:** up to four turns at 0.8–1.2 s each, starting after a 300–500 ms delay.
- **Reduced motion:** show a static indicator with visible "Loading…" status text.
- **Build:** `border:2px solid currentColor; border-right-color:transparent; border-radius:50%; animation:spin 1s linear .4s 4`, `@keyframes spin { to { transform:rotate(1turn) } }`. Put rotation inside the no-preference query. Keep “Loading…” in a `role="status"` element and mark the decorative ring `aria-hidden="true"`. Where other content is available, end the rotation within 5 seconds or supply a stop control.
- **Sources:** S23, S06, S45

### 03 Progress bar — 진행률 바
- **Looks:** a bar that fills left to right in proportion to the work done.
- **Use:** measurable work, required for anything over about 10 seconds (uploads, exports, installs).
- **Avoid:** fake progress you cannot measure (it stalls at 99%); moving backwards.
- **Timing:** tween between reported values over 200–300 ms ease-out.
- **Reduced motion:** jump to each new value without the tween.
- **Build:** use `<label for="upload">Upload progress</label> <progress id="upload" max="100" value="40">40%</progress>`. For a custom fill, give its container `role="progressbar" aria-label="Upload progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="40"` and update the value with the visual fill.
- **Sources:** S23, S24, S46, S47

### 04 Indeterminate progress bar — 불확정 진행 바
- **Looks:** a short segment sliding repeatedly along a thin track, often at the top of a page or panel.
- **Use:** unknown-length work tied to a page navigation or one region.
- **Avoid:** measurable work (use 03), waits over 10 seconds.
- **Timing:** two passes of 1.5–2 s each, ease-in-out.
- **Reduced motion:** a static stripe with "Loading" text.
- **Build:** track `overflow:hidden`; `::before { width:40%; animation:slide 1.6s cubic-bezier(.65,0,.35,1) 2 }`, `@keyframes slide { from { transform:translateX(-100%) } to { transform:translateX(250%) } }`.
- **Sources:** S06, S74, S23

### 05 Typing indicator — 타이핑 인디케이터
- **Looks:** three dots in a chat bubble bouncing one after another in a wave.
- **Use:** chat, when a person or assistant is composing and a reply is expected soon.
- **Avoid:** as a general loader; once streamed text is already visible; leaving it on after activity stops.
- **Timing:** loop 1.2–1.4 s ease-in-out; each dot rises about 4 px; 0.15–0.2 s delay between dots.
- **Reduced motion:** show a static "typing…" label.
- **Build:** `.dot { animation:bounce 1.2s ease-in-out 3 }`, `.dot:nth-child(2) { animation-delay:.15s }`, `.dot:nth-child(3) { animation-delay:.3s }`, `@keyframes bounce { 0%, 60%, 100% { transform:none } 30% { transform:translateY(-4px) } }`. Announce "… is typing" once through a polite live region, never per loop.
- **Sources:** S43, S23, S41

### 06 Button loading state — 버튼 로딩 상태
- **Looks:** the button label gives way to a small spinner while the button keeps its exact size and ignores repeat presses.
- **Use:** an async submit that takes more than about 300 ms.
- **Avoid:** instant actions; any change in button width; silently disabling the whole form.
- **Timing:** label-to-spinner cross-fade 150 ms, started after a 300 ms delay.
- **Reduced motion:** the cross-fade stays; the spinner follows 02.
- **Build:** keep the label in place with `visibility:hidden` under an absolutely centred spinner so the width holds; set `aria-busy="true"` and `aria-disabled="true"` and ignore clicks instead of `disabled`, so focus is not lost.
- **Sources:** S76, S44, S24

### 07 Pull to refresh — 당겨서 새로고침
- **Looks:** pulling a list down at its top stretches it, reveals an indicator that commits past a threshold, then the list springs back.
- **Use:** touch feeds and lists sorted newest first.
- **Avoid:** pointer-only interfaces (give a refresh button), non-chronological content, fighting the browser's own pull gesture.
- **Timing:** content follows the finger with resistance (about half the drag distance); threshold about 64–80 px; release springs back over 200–300 ms ease-out.
- **Reduced motion:** no stretch; the indicator appears in place; the refresh button stays available.
- **Build:** pointer events on the scroll container while `scrollTop === 0`; `overscroll-behavior-y:contain` to stop the native gesture; drive `transform:translateY()`; on release set `transition:transform .25s`. A visible refresh control covers single-pointer users.
- **Sources:** S63, S64, S19, S84

### 08 Blur-up image — 블러업 이미지 로딩
- **Looks:** a tiny blurred preview fills the image box, and the sharp image fades in over it once loaded.
- **Use:** large hero or media images on slow connections.
- **Avoid:** icons and small thumbnails; places where a solid dominant-colour placeholder is enough.
- **Timing:** fade 200–400 ms ease-out after the `load` event.
- **Reduced motion:** swap without the fade, or fade in at most 100 ms.
- **Build:** reserve the box with `width`/`height` attributes or `aspect-ratio` (no layout shift); placeholder as a static `filter:blur(16px)` background (never animate the blur); `img { opacity:0; transition:opacity .3s } img.loaded { opacity:1 }`; `loading="lazy"` below the fold.
- **Sources:** S70, S69, S16

### B. Feedback on input

### 09 Press scale — 눌림 축소
- **Looks:** the control shrinks slightly the instant it is pressed and springs back on release.
- **Use:** buttons, tappable cards, list rows.
- **Avoid:** links inside text, disabled controls, large panels (scaling them wobbles), combining with 10 on the same control.
- **Timing:** press 50–100 ms ease-out to scale 0.96–0.98; release 150–200 ms standard.
- **Reduced motion:** a tinted state layer (opacity only) instead of scale.
- **Build:** `.btn { transition:transform .15s cubic-bezier(.2,0,0,1) }`, `.btn:active { transform:scale(.97); transition-duration:.06s }`.
- **Sources:** S07, S21, S68

### 10 Ripple — 리플
- **Looks:** a circular wash spreads from the touch point across the control and fades out.
- **Use:** Material-styled interfaces, where the press position matters.
- **Avoid:** non-Material brands (it reads as borrowed), presses that navigate away before the ripple shows, stacking with 09.
- **Timing:** spread 300–450 ms standard easing, fade 150 ms.
- **Reduced motion:** no spread; a flat state layer fades in and out.
- **Build:** on `pointerdown`, place a span at the pointer offset inside an `overflow:hidden` control and run `span.animate([{ transform:'scale(0)', opacity:.24 }, { transform:'scale(1)', opacity:0 }], { duration:400, easing:'cubic-bezier(.2,0,0,1)' })`, then remove it.
- **Sources:** S07, S48

### 11 Hover lift — 호버 리프트
- **Looks:** a card rises a couple of pixels and its shadow deepens under the pointer.
- **Use:** clickable cards on pointer devices.
- **Avoid:** non-clickable cards (a false affordance), touch-only layouts, relying on it as the only clickability cue.
- **Timing:** 150–200 ms ease-out in, the same or faster out.
- **Reduced motion:** no rise; change the border or shadow tint only.
- **Build:** `@media (hover:hover) { .card { transition:transform .2s cubic-bezier(.2,0,0,1) } .card:hover { transform:translateY(-2px) } }`; deepen the shadow by fading in a pre-drawn shadow pseudo-element's `opacity`.
- **Sources:** S35, S68, S21

### 12 Toggle switch — 토글 스위치
- **Looks:** the knob slides to the other end of the track while the track colour changes.
- **Use:** a binary setting that takes effect immediately.
- **Avoid:** choices that wait for a Save button (use a checkbox), more than two states.
- **Timing:** about 100–150 ms, standard easing.
- **Reduced motion:** the knob jumps; the colour change stays.
- **Build:** `<button role="switch" aria-checked="false">` or `<input type="checkbox" role="switch">`; knob `transform:translateX(var(--travel)); transition:transform .12s cubic-bezier(.2,0,0,1)`.
- **Sources:** S28, S21, S88, S72

### 13 Check draw — 체크 그리기
- **Looks:** the checkmark strokes itself in from left to right when ticked.
- **Use:** checkbox selection, task completion.
- **Avoid:** bulk selection where hundreds tick at once; slow draws that delay the visible state.
- **Timing:** 100–150 ms ease-out.
- **Reduced motion:** the check appears instantly or fades in.
- **Build:** SVG path with `stroke-dasharray:L; stroke-dashoffset:L`, set to `0` when checked with `transition:stroke-dashoffset .15s ease-out` (a paint-only change on a tiny area).
- **Sources:** S50, S14, S21

### 14 Error shake — 오류 흔들기
- **Looks:** the field or form jiggles side to side a few times, like a head shaking "no".
- **Use:** a rejected submit (wrong password or PIN), always together with an inline error message.
- **Avoid:** as the only error signal, on keystroke validation, repeating loops.
- **Timing:** 300–400 ms total, 3–4 swings of 4–8 px, ease-in-out, once.
- **Reduced motion:** no movement; the error colour, icon, and message appear (fade allowed).
- **Build:** `@keyframes shake { 20%, 60% { transform:translateX(-6px) } 40%, 80% { transform:translateX(6px) } }`, `.invalid { animation:shake .35s ease-in-out }`; set `aria-invalid="true"` and link the message with `aria-describedby`, or use `role="alert"`.
- **Sources:** S27, S43, S83

### 15 Success check — 성공 체크
- **Looks:** a circle draws or fills, then a checkmark draws inside it, after a completed action.
- **Use:** confirming a significant completion (payment sent, form submitted) when the screen would not otherwise change.
- **Avoid:** routine saves (the changed state is enough), holding navigation until it finishes.
- **Timing:** 400–600 ms total (circle about 250 ms, then check about 200 ms), decelerate easing, once.
- **Reduced motion:** a static check icon and text, fading in at most 150 ms.
- **Build:** two SVG strokes animated through `stroke-dashoffset`, the check with an `animation-delay` equal to the circle's duration; announce "Payment sent" with `role="status"`.
- **Sources:** S17, S83, S50

### 16 Like pop — 좋아요 팝
- **Looks:** the heart fills, overshoots to about 1.2× and settles, sometimes with a small burst of particles.
- **Use:** light positive toggles: like, favourite, star.
- **Avoid:** serious or enterprise contexts, financial or destructive actions, popping on un-like.
- **Timing:** 250–350 ms with overshoot easing such as `cubic-bezier(.34,1.56,.64,1)`; particles under 400 ms.
- **Reduced motion:** colour fill only; no scale, no burst.
- **Build:** `@keyframes pop { 40% { transform:scale(1.2) } 100% { transform:scale(1) } }` on the icon; the toggle carries `aria-pressed`.
- **Sources:** S25, S49

### 17 Icon swap — 아이콘 전환
- **Looks:** the icon cross-fades into a confirming icon (copy → check, send → sent) and reverts after a moment.
- **Use:** in-place confirmation on the control that did the action.
- **Avoid:** failed actions (show the error instead), confirmations that linger.
- **Timing:** swap 150–200 ms (scale 0.8 → 1 with fade); revert after 1.5–2 s.
- **Reduced motion:** opacity cross-fade only.
- **Build:** stack both icons in one grid cell (`grid-area:1 / 1`), switch a `data-state` attribute, and transition `opacity` and `transform`; announce "Copied" through a polite live region.
- **Sources:** S25, S43

### 18 Count-up — 숫자 카운트업
- **Looks:** a number rolls from its old value to its new value.
- **Use:** a value that just changed because of the user or live data (cart total, balance after a transfer).
- **Avoid:** static marketing figures replaying on every scroll, values that must be read exactly while moving, screen readers hearing every intermediate number.
- **Timing:** 400–800 ms ease-out.
- **Reduced motion:** show the final value at once.
- **Build:** interpolate in `requestAnimationFrame`, writing into an `aria-hidden="true"` span while the real value sits in visually hidden text; `font-variant-numeric:tabular-nums` stops width jitter. CSS-only variant: an `@property --n { syntax:'<integer>'; inherits:false; initial-value:0 }` animated and shown through `counter-reset`.
- **Sources:** S51, S42, S41

### 19 Badge pulse — 배지 펄스
- **Looks:** a dot or count badge pops in and sends out one or two fading rings.
- **Use:** a new unread count or a status that just changed.
- **Avoid:** endless pulsing, decorative "New" labels with no state behind them.
- **Timing:** pop-in 150–200 ms; each ring about 1 s, at most 2 iterations, then stop.
- **Reduced motion:** the badge appears with no rings.
- **Build:** `::after { border:2px solid currentColor; border-radius:50%; animation:ring 1s ease-out 2 }`, `@keyframes ring { from { transform:scale(1); opacity:.6 } to { transform:scale(2.2); opacity:0 } }`.
- **Sources:** S13, S82

### C. Overlays and disclosure

### 20 Toast — 토스트
- **Looks:** a short message slides up from the screen edge, stays a few seconds, then slides or fades away.
- **Use:** passive confirmation of background events ("Saved", "Added to cart"), optionally with Undo.
- **Avoid:** errors that need action, critical information, anything the user must find later, stacks of many toasts.
- **Timing:** enter 200–300 ms emphasized decelerate (translateY 100% → 0 with fade); exit 150–200 ms accelerate; visible about 4–6 s, longer with an action; pause while hovered or focused.
- **Reduced motion:** fade only, no slide.
- **Build:** `<output role="status">` inside a fixed container at `inset-block-end`; `@keyframes enter { from { transform:translateY(100%); opacity:0 } }`; remove after the exit `animationend`. Never time out a toast that holds focus or an Undo the user still needs.
- **Sources:** S71, S26, S08, S85

### 21 Modal scale-fade — 모달 스케일 페이드
- **Looks:** the page dims while the dialog fades in and grows from about 95% to full size at the centre.
- **Use:** a decision or short task that must block the page (confirm a destructive action, a short form).
- **Avoid:** non-critical information (use a non-modal surface), long flows, opening on page load.
- **Timing:** enter 200–300 ms decelerate; exit 150–200 ms accelerate.
- **Reduced motion:** opacity fade only.
- **Build:** open with `showModal()`. Use `dialog { opacity:0; transition-property:opacity, transform, overlay, display; transition-behavior:allow-discrete; transition-duration:175ms; transition-timing-function:cubic-bezier(0.3, 0, 0.8, 0.15) } dialog[open] { opacity:1; transition-duration:250ms; transition-timing-function:cubic-bezier(0.05, 0.7, 0.1, 1) } @starting-style { dialog[open] { opacity:0 } }`. Use `@media (prefers-reduced-motion: no-preference) { dialog { transform:scale(.95) } dialog[open] { transform:none } @starting-style { dialog[open] { transform:scale(.95) } } }` for the scale. Use `@media (prefers-reduced-motion: reduce) { dialog, dialog[open] { transition-duration:100ms } }`. Return focus to the trigger on close.
- **Sources:** S29, S52, S53, S54, S89, S78

### 22 Bottom sheet — 바텀 시트
- **Looks:** a panel slides up from the bottom edge over a dim scrim and can be dragged down to dismiss.
- **Use:** mobile actions or details tied to the current screen.
- **Avoid:** wide desktop layouts (use 21 or 25), deep navigation inside the sheet, sheets on top of sheets.
- **Timing:** enter 250–350 ms emphasized decelerate; exit about 200 ms accelerate; drag follows the finger 1:1 and a fast or far release dismisses.
- **Reduced motion:** fade in place; dismiss by button or Escape.
- **Build:** a bottom-anchored `<dialog>` with `transform:translateY(100%)` → `none` through `@starting-style`; pointer events update `transform` during the drag; a visible close button covers single-pointer users.
- **Sources:** S30, S09, S18, S84

### 23 Side drawer — 사이드 드로어
- **Looks:** a panel slides in from the left or right edge while the page dims behind it.
- **Use:** navigation on small screens, filter or inspector panels.
- **Avoid:** hiding primary desktop navigation in it, more than one drawer at a time.
- **Timing:** enter 250–300 ms decelerate; exit about 200 ms accelerate.
- **Reduced motion:** fade, no slide.
- **Build:** animate from `translateX(-100%)` to `none` inside the no-preference query. For a blocking drawer use `dialog.showModal()`, set initial focus inside and provide a close button and Escape dismissal. Return focus to its trigger on close. A nonmodal `popover` keeps the normal Tab order into and out of the panel.
- **Sources:** S10, S31, S75

### 24 Tooltip fade — 툴팁 페이드
- **Looks:** a small label fades in next to the element after a short hover or focus delay, nudging a few pixels away from it.
- **Use:** brief supplementary hints for controls that already have a name.
- **Avoid:** essential information, interactive content inside (use 25), touch-only layouts.
- **Timing:** show after 300–500 ms; fade 100–150 ms; hide at once or within 100 ms.
- **Reduced motion:** fade only, no nudge; the delay stays.
- **Build:** give the icon button its own name, e.g. `<button aria-label="Save" aria-describedby="save-hint">…</button>`. Link its supplemental hint with `<span id="save-hint" role="tooltip">Saves a local copy</span>`. Show it on hover and focus, keep it visible while hovered, and dismiss it on Escape.
- **Sources:** S32, S90, S91, S56

### 25 Dropdown unfold — 드롭다운 펼침
- **Looks:** a menu fades in while growing from about 95% out of the corner attached to its trigger.
- **Use:** menus, selects, and popovers anchored to a control.
- **Avoid:** centre-origin growth for anchored menus (it looks detached), long animations on menus opened many times a day.
- **Timing:** open 150–200 ms decelerate; close 100–150 ms.
- **Reduced motion:** fade only.
- **Build:** `[popover]` element; `[popover]:popover-open { opacity:1; transform:none }` with `@starting-style { [popover]:popover-open { opacity:0; transform:scale(.95) } }`, `transform-origin` set to the trigger corner, and `transition-behavior:allow-discrete` on `display` and `overlay`.
- **Sources:** S11, S55, S56, S78

### 26 Accordion expand — 아코디언 펼침
- **Looks:** the header chevron turns 180° while the panel grows to its content height and pushes the content below it down.
- **Use:** optional detail on long pages (FAQs), progressive disclosure.
- **Avoid:** content most users need, many nesting levels, opening many panels at once.
- **Timing:** 200–300 ms standard easing for both panel and chevron.
- **Reduced motion:** the panel opens instantly; the chevron swaps without turning.
- **Build:** `<details>`/`<summary>` with `:root { interpolate-size:allow-keywords }`, `details::details-content { height:0; overflow:clip; transition:height .25s, content-visibility .25s allow-discrete }`, `details[open]::details-content { height:auto }`; fallback `grid-template-rows:0fr` → `1fr`. Height is a layout property: this is the one sanctioned height morph, one light panel at a time.
- **Sources:** S33, S86, S57, S58, S80

### D. Navigation and screen transitions

### 27 Tab indicator slide — 탭 인디케이터 슬라이드
- **Looks:** the underline or pill under the active tab glides to the newly selected tab and resizes to its width.
- **Use:** tab bars and segmented controls.
- **Avoid:** tabs that are really page links reloading the document (no continuity unless view transitions carry it).
- **Timing:** 200–300 ms standard easing.
- **Reduced motion:** the indicator jumps; the panel content cross-fades.
- **Build:** one absolutely positioned indicator; on selection read the tab's `offsetLeft` and `offsetWidth` and set `transform:translateX(x) scaleX(w / baseWidth)` with `transform-origin:left` and a transition; tablist roles and arrow-key navigation per the ARIA tabs pattern.
- **Sources:** S12, S87, S73, S34

### 28 Container transform — 컨테이너 변형 (공유 요소 전환)
- **Looks:** a tapped card expands seamlessly into the full detail view, and shrinks back into the card on return.
- **Use:** list or grid item to detail view, where keeping the same surface helps orientation.
- **Avoid:** destinations unrelated to the tapped element, sources that are off screen.
- **Timing:** 300–500 ms emphasized easing; the return slightly shorter.
- **Reduced motion:** cross-fade between the two views (as 30, without scale).
- **Build:** View Transition API: give the card and the detail hero the same `view-transition-name` and wrap the DOM update in `document.startViewTransition(() => update())`; for multi-page sites use `@view-transition { navigation:auto }`.
- **Sources:** S04, S59, S77

### 29 Shared axis — 공유 축 전환
- **Looks:** the old screen slides out and fades while the new one slides in from the same direction, along X (steps), Y (lists), or Z (scale, parent to child).
- **Use:** sequential flows (onboarding, wizards, forward and back), hierarchical navigation.
- **Avoid:** unrelated destinations (use 30), full-width travel on the web (an offset of about 30 px reads better).
- **Timing:** about 300 ms emphasized easing; back navigation reverses the direction.
- **Reduced motion:** cross-fade only.
- **Build:** view transition with `::view-transition-old(root) { animation:out .3s both }` and `::view-transition-new(root) { animation:in .3s both }`, keyframes combining `translateX(±30px)` with opacity; a direction class on `<html>` flips the sign for back navigation.
- **Sources:** S04, S05, S77

### 30 Fade through — 페이드 스루
- **Looks:** the current content fades out, then the new content fades in while growing slightly (about 92% → 100%), with no spatial link between them.
- **Use:** switching between unrelated top-level destinations (bottom navigation tabs).
- **Avoid:** sequential or parent-child relationships (use 29 or 28).
- **Timing:** about 300 ms total: the outgoing view fades in the first third, the incoming view fades and scales over the rest.
- **Reduced motion:** a plain cross-fade without scale.
- **Build:** `::view-transition-old(root) { animation:fade-out 90ms ease-in both }`, `::view-transition-new(root) { animation:fade-scale-in 210ms 90ms cubic-bezier(.05,.7,.1,1) both }`.
- **Sources:** S04, S05, S59

### 31 Staggered entrance — 순차 등장
- **Looks:** list items or cards appear one after another with a short offset, each fading in and rising slightly.
- **Use:** the first render of a short list or grid, to show grouping and order.
- **Avoid:** every re-render, long lists and infinite feeds, content the user is waiting to act on.
- **Timing:** each item 200–300 ms emphasized decelerate; 30–60 ms between items; animate at most about 8 items and keep the whole sequence near 500 ms.
- **Reduced motion:** all items fade in together, or appear at once.
- **Build:** set `--i` per item; `animation:rise .25s cubic-bezier(.05,.7,.1,1) both; animation-delay:calc(min(var(--i), 8) * 40ms)`, `@keyframes rise { from { opacity:0; transform:translateY(8px) } }`.
- **Sources:** S21, S01, S66

### E. Scroll and gesture

### 32 Scroll reveal — 스크롤 등장
- **Looks:** sections fade in and rise into place as they enter the viewport.
- **Use:** long marketing or storytelling pages, once per element.
- **Avoid:** application screens, hiding content until a script runs, replaying on every pass, taking over the scroll itself.
- **Timing:** 300–500 ms decelerate; travel at most 16–24 px; trigger at about 10–20% visibility; once.
- **Reduced motion:** content is visible immediately with no travel.
- **Build:** inside `@supports (animation-timeline: view())` and the no-preference query: `animation:rise linear both; animation-timeline:view(); animation-range:entry 0% entry 40%`. Fallback: `IntersectionObserver` adds a class and then unobserves. The default state is visible, so content survives without JavaScript.
- **Sources:** S60, S62, S79, S36, S37

### 33 Scroll progress bar — 스크롤 진행 바
- **Looks:** a thin bar at the top of the viewport fills as the reader scrolls through the article.
- **Use:** long articles and documentation pages.
- **Avoid:** short pages, application screens, competing with a page-load bar.
- **Timing:** mapped 1:1 to scroll position; no duration, no easing.
- **Reduced motion:** disable continuous scaling. If position matters, show a percentage or section number in text. WCAG 2.3.3 (AAA) covers nonessential interaction-triggered motion.
- **Build:** hide the decorative bar by default. Use `@media (prefers-reduced-motion: no-preference) { .progress { display:block; transform-origin:left; animation:grow linear both; animation-timeline:scroll(root) } }` with `@keyframes grow { from { transform:scaleX(0) } to { transform:scaleX(1) } }`.
- **Sources:** S61, S79, S81

### 34 Hide-on-scroll header — 스크롤 시 헤더 숨김
- **Looks:** the sticky header slides up out of view while scrolling down and slides back on any scroll up.
- **Use:** content-heavy mobile pages where vertical space matters.
- **Avoid:** headers holding frequently used actions on desktop, short pages, jittery thresholds.
- **Timing:** 200–250 ms standard easing; ignore scroll changes under about 10 px.
- **Reduced motion:** no slide; the header simply stays sticky.
- **Build:** a passive `scroll` listener batched in `requestAnimationFrame` compares `scrollY` with the last value and toggles `transform:translateY(-100%)`; keep the header shown while focus is inside it.
- **Sources:** S38, S68

### 35 Swipe actions — 스와이프 액션
- **Looks:** dragging a list row sideways reveals actions beneath it (archive, delete); a full swipe commits and the row collapses.
- **Use:** touch lists with frequent per-item actions, such as mail.
- **Avoid:** swipe as the only route to an action (also offer a visible menu), a destructive full swipe without Undo.
- **Timing:** the row tracks the finger 1:1; snaps open or closed in 200–250 ms; a removed row collapses in about 200 ms.
- **Reduced motion:** no snap tween; the row jumps to its state; the collapse fades.
- **Build:** pointer events with `touch-action:pan-y` on the row, updating `transform:translateX()`; commit past about 40% of the row width; the same actions are reachable from a menu button.
- **Sources:** S39, S84, S63

### 36 Drag to reorder — 드래그 재정렬
- **Looks:** the grabbed item lifts (shadow, slight scale) and follows the pointer, neighbours slide aside to open a gap, and the drop settles into place.
- **Use:** user-sorted lists, kanban boards, priority lists.
- **Avoid:** drag as the only way to reorder (add move-up/move-down buttons and keyboard support), long lists without auto-scroll.
- **Timing:** lift 100–150 ms; neighbours shift 150–200 ms; drop settles in about 200 ms; the item follows the pointer 1:1.
- **Reduced motion:** no lift scale; neighbours jump; the drop is instant; keyboard reordering still announces the new position.
- **Build:** pointer events (more control on touch than HTML drag and drop); animate neighbours with FLIP (measure before and after, then animate the inverse `transform` back to none); announce "Moved to position 3 of 8" through `aria-live`.
- **Sources:** S40, S65, S84, S20

## 4. Sources

Every URL returned HTTP 200 on 2026-11-30. Entries are written in our own words; timing ranges are defaults derived from these sources, not quotes.

| ID | Source | URL |
|---|---|---|
| S01 | Material 3 — Motion overview | https://m3.material.io/styles/motion/overview |
| S02 | Material 3 — Easing and duration tokens | https://m3.material.io/styles/motion/easing-and-duration/tokens-specs |
| S03 | Material Web — M3 system motion token values | https://github.com/material-components/material-web/blob/main/tokens/versions/v0_192/_md-sys-motion.scss |
| S04 | Material 3 — Transition patterns | https://m3.material.io/styles/motion/transitions/transition-patterns |
| S05 | Material 2 — The motion system | https://m2.material.io/design/motion/the-motion-system.html |
| S06 | Material 3 — Progress indicators | https://m3.material.io/components/progress-indicators/overview |
| S07 | Material 3 — State layers | https://m3.material.io/foundations/interaction/states/state-layers |
| S08 | Material 3 — Snackbar | https://m3.material.io/components/snackbar/overview |
| S09 | Material 3 — Bottom sheets | https://m3.material.io/components/bottom-sheets/overview |
| S10 | Material 3 — Navigation drawer | https://m3.material.io/components/navigation-drawer/overview |
| S11 | Material 3 — Menus | https://m3.material.io/components/menus/overview |
| S12 | Material 3 — Tabs | https://m3.material.io/components/tabs/overview |
| S13 | Material 3 — Badges | https://m3.material.io/components/badges/overview |
| S14 | Material 3 — Checkbox | https://m3.material.io/components/checkbox/overview |
| S15 | Apple HIG — Motion | https://developer.apple.com/design/human-interface-guidelines/motion |
| S16 | Apple HIG — Loading | https://developer.apple.com/design/human-interface-guidelines/loading |
| S17 | Apple HIG — Feedback | https://developer.apple.com/design/human-interface-guidelines/feedback |
| S18 | Apple HIG — Sheets | https://developer.apple.com/design/human-interface-guidelines/sheets |
| S19 | Apple HIG — Gestures | https://developer.apple.com/design/human-interface-guidelines/gestures |
| S20 | Apple HIG — Drag and drop | https://developer.apple.com/design/human-interface-guidelines/drag-and-drop |
| S21 | NN/g — Executing UX animations: duration and motion characteristics | https://www.nngroup.com/articles/animation-duration/ |
| S22 | NN/g — Skeleton screens 101 | https://www.nngroup.com/articles/skeleton-screens/ |
| S23 | NN/g — Progress indicators make a slow system less insufferable | https://www.nngroup.com/articles/progress-indicators/ |
| S24 | NN/g — Response times: the 3 important limits | https://www.nngroup.com/articles/response-times-3-important-limits/ |
| S25 | NN/g — Microinteractions in user experience | https://www.nngroup.com/articles/microinteractions/ |
| S26 | NN/g — Indicators, validations, and notifications | https://www.nngroup.com/articles/indicators-validations-notifications/ |
| S27 | NN/g — Error-message guidelines | https://www.nngroup.com/articles/error-message-guidelines/ |
| S28 | NN/g — Toggle-switch guidelines | https://www.nngroup.com/articles/toggle-switch-guidelines/ |
| S29 | NN/g — Modal and nonmodal dialogs | https://www.nngroup.com/articles/modal-nonmodal-dialog/ |
| S30 | NN/g — Bottom sheets | https://www.nngroup.com/articles/bottom-sheet/ |
| S31 | NN/g — Hamburger menus and hidden navigation | https://www.nngroup.com/articles/hamburger-menus/ |
| S32 | NN/g — Tooltip guidelines | https://www.nngroup.com/articles/tooltip-guidelines/ |
| S33 | NN/g — Accordions on desktop | https://www.nngroup.com/articles/accordions-on-desktop/ |
| S34 | NN/g — Tabs, used right | https://www.nngroup.com/articles/tabs-used-right/ |
| S35 | NN/g — Clickable elements | https://www.nngroup.com/articles/clickable-elements/ |
| S36 | NN/g — Scrolljacking 101 | https://www.nngroup.com/articles/scrolljacking-101/ |
| S37 | NN/g — Parallax usability | https://www.nngroup.com/articles/parallax-usability/ |
| S38 | NN/g — Sticky headers | https://www.nngroup.com/articles/sticky-headers/ |
| S39 | NN/g — Contextual swipe | https://www.nngroup.com/articles/contextual-swipe/ |
| S40 | NN/g — Drag and drop | https://www.nngroup.com/articles/drag-drop/ |
| S41 | MDN — prefers-reduced-motion | https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion |
| S42 | MDN — Window.matchMedia() | https://developer.mozilla.org/en-US/docs/Web/API/Window/matchMedia |
| S43 | MDN — aria-live | https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Attributes/aria-live |
| S44 | MDN — aria-busy | https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Attributes/aria-busy |
| S45 | MDN — status role | https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Roles/status_role |
| S46 | MDN — progress element | https://developer.mozilla.org/en-US/docs/Web/HTML/Element/progress |
| S47 | MDN — progressbar role | https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Roles/progressbar_role |
| S48 | MDN — Element.animate() | https://developer.mozilla.org/en-US/docs/Web/API/Element/animate |
| S49 | MDN — easing-function | https://developer.mozilla.org/en-US/docs/Web/CSS/easing-function |
| S50 | MDN — stroke-dashoffset | https://developer.mozilla.org/en-US/docs/Web/CSS/stroke-dashoffset |
| S51 | MDN — @property | https://developer.mozilla.org/en-US/docs/Web/CSS/@property |
| S52 | MDN — dialog element | https://developer.mozilla.org/en-US/docs/Web/HTML/Element/dialog |
| S53 | MDN — @starting-style | https://developer.mozilla.org/en-US/docs/Web/CSS/@starting-style |
| S54 | MDN — transition-behavior | https://developer.mozilla.org/en-US/docs/Web/CSS/transition-behavior |
| S55 | MDN — Popover API | https://developer.mozilla.org/en-US/docs/Web/API/Popover_API |
| S56 | MDN — CSS anchor positioning | https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_anchor_positioning |
| S57 | MDN — details element | https://developer.mozilla.org/en-US/docs/Web/HTML/Element/details |
| S58 | MDN — interpolate-size | https://developer.mozilla.org/en-US/docs/Web/CSS/interpolate-size |
| S59 | MDN — View Transition API | https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API |
| S60 | MDN — CSS scroll-driven animations | https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_scroll-driven_animations |
| S61 | MDN — scroll() timeline | https://developer.mozilla.org/en-US/docs/Web/CSS/animation-timeline/scroll |
| S62 | MDN — Intersection Observer API | https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API |
| S63 | MDN — Pointer events | https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events |
| S64 | MDN — overscroll-behavior | https://developer.mozilla.org/en-US/docs/Web/CSS/overscroll-behavior |
| S65 | MDN — HTML Drag and Drop API | https://developer.mozilla.org/en-US/docs/Web/API/HTML_Drag_and_Drop_API |
| S66 | web.dev — How to create high-performance CSS animations | https://web.dev/articles/animations-guide |
| S67 | web.dev — prefers-reduced-motion | https://web.dev/articles/prefers-reduced-motion |
| S68 | web.dev — Stick to compositor-only properties | https://web.dev/articles/stick-to-compositor-only-properties-and-manage-layer-count |
| S69 | web.dev — Optimize Cumulative Layout Shift | https://web.dev/articles/optimize-cls |
| S70 | web.dev — Browser-level image lazy loading | https://web.dev/articles/browser-level-image-lazy-loading |
| S71 | web.dev — Building a toast component | https://web.dev/articles/building/a-toast-component |
| S72 | web.dev — Building a switch component | https://web.dev/articles/building/a-switch-component |
| S73 | web.dev — Building a tabs component | https://web.dev/articles/building/a-tabs-component |
| S74 | web.dev — Building a loading bar component | https://web.dev/articles/building/a-loading-bar-component |
| S75 | web.dev — Building a sidenav component | https://web.dev/articles/building/a-sidenav-component |
| S76 | web.dev — Building a button component | https://web.dev/articles/building/a-button-component |
| S77 | Chrome for Developers — View transitions | https://developer.chrome.com/docs/web-platform/view-transitions |
| S78 | Chrome for Developers — Entry and exit animations | https://developer.chrome.com/blog/entry-exit-animations |
| S79 | Chrome for Developers — Scroll-driven animations | https://developer.chrome.com/docs/css-ui/scroll-driven-animations |
| S80 | Chrome for Developers — Animate to height: auto | https://developer.chrome.com/docs/css-ui/animate-to-height-auto |
| S81 | WCAG 2.2 — 2.3.3 Animation from Interactions | https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html |
| S82 | WCAG 2.2 — 2.2.2 Pause, Stop, Hide | https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html |
| S83 | WCAG 2.2 — 4.1.3 Status Messages | https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html |
| S84 | WCAG 2.2 — 2.5.7 Dragging Movements | https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html |
| S85 | WCAG 2.2 — 2.2.1 Timing Adjustable | https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html |
| S86 | WAI-ARIA APG — Accordion pattern | https://www.w3.org/WAI/ARIA/apg/patterns/accordion/ |
| S87 | WAI-ARIA APG — Tabs pattern | https://www.w3.org/WAI/ARIA/apg/patterns/tabs/ |
| S88 | WAI-ARIA APG — Switch pattern | https://www.w3.org/WAI/ARIA/apg/patterns/switch/ |
| S89 | WAI-ARIA APG — Dialog (modal) pattern | https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/ |
| S90 | WAI-ARIA APG — Tooltip pattern | https://www.w3.org/WAI/ARIA/apg/patterns/tooltip/ |
| S91 | WCAG 2.2 — 1.4.13 Content on Hover or Focus | https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html |
| S92 | Apple HIG — Accessibility (Reduce Motion) | https://developer.apple.com/design/human-interface-guidelines/accessibility |
