---
name: dataviz
description: "표로 답할 수 있는지 판단하고 비교·시간·분포·관계 질문에 맞는 Vega-Lite 차트를 고른다. 로컬 명세의 집계, 축, 색 대비를 검사하고 오프라인 HTML로 전달할 때 쓴다."
---

# 데이터 시각화

## 그리기 전에 대조표부터 만든다

독자가 결정할 일을 질문 한 문장으로 적는다. 예를 들어 “어느 구간에 관측이 몰렸나?”에 답하려면 원본 한 행이 관측 한 건인지, 이미 합산한 구간인지부터 확인한다. 몇 개의 정확한 숫자로 답이 끝나면 단위와 출처를 붙인 사실표를 전달한다. [시각화 설계](https://www.cs.ubc.ca/~tmm/vadbook)

| 기록할 항목 | 확인 방법 |
| --- | --- |
| 출처와 행의 의미 | 원본 식별자, 중복 처리, 포함·제외 조건을 적는다. |
| 값의 단위와 집계 | 건수, 시간, 백분율을 구분한다. 비율은 분자와 분모를 따로 합산한 뒤 나눈다. |
| 기간과 시간대 | 시작과 끝, 날짜를 나누는 시간대를 적는다. 구간은 시작을 포함하고 끝을 제외한다. |
| 수집 상태 | 수집을 마치고 관측이 없으면 0이다. 미수집과 파싱 오류는 사유를 구별해 빈 값으로 두고 부분 수집은 현재 합계에 상태를 표시한다. |
| 대조 자료 | 같은 기간·단위·조건으로 독립 집계한 표를 준비한다. 각 구간의 값, 상태와 분모를 맞춰 보고 차이를 해결한다. |

## 질문에 맞는 표현

| 독자의 질문 | 먼저 시도할 표현 | 읽는 기준 |
| --- | --- | --- |
| 어느 항목이 더 큰가? | 값순 가로 막대 또는 점 | 공통 축에서 끝점의 위치를 비교한다. 막대는 0을 포함한다. |
| 시간에 따라 어떻게 변했나? | 연속 측정값은 선, 구간별 빈도는 막대 | 시간순으로 놓고 미수집 구간에서는 선을 끊는다. |
| 관측이 어디에 몰렸나? | 히스토그램 또는 누적분포 | 구간 너비·단위와 경계 규칙을 표시한다. |
| 두 값이 함께 변하나? | 산점도 | 한 점이 나타내는 대상을 밝힌다. 점이 겹치면 구간별 빈도를 본다. |
| 두 범주가 만나는 곳에 패턴이 있나? | 히트맵 | 셀의 값이나 기호를 함께 표시하고 정확한 비교에는 표를 쓴다. |
| 전체에서 차지하는 몫은? | 공통 분모의 100% 누적 막대 | 분모와 제외 항목을 표시한다. 중간 조각을 정밀 비교할 때는 나란히 놓는다. |

공통 척도에서 읽는 위치와 길이는 정량 비교에 유리하다. 이중축은 같은 시간축을 공유하는 두 패널로 나눈다. 3D 원근과 잘린 막대축은 크기 차이를 왜곡한다. 로그 눈금에는 양수만 올린다. 격자와 장식은 읽기를 방해할 때 줄이고 기준선·단위·출처는 남긴다. [지각 실험](https://www.tandfonline.com/doi/full/10.1080/01621459.1984.10478080) · [표현 선택](https://clauswilke.com/dataviz/directory-of-visualizations.html) · [이중축 사례](https://www.datawrapper.de/blog/dualaxis) · [정량 정보의 표현](https://www.edwardtufte.com/book/the-visual-display-of-quantitative-information/)

## 색과 접근성

범주는 Okabe–Ito에서, 연속량은 밝기가 순서대로 변하는 viridis에서 시작한다. 무지개색은 값에 없는 경계를 만들 수 있다. 범주에는 모양이나 직접 라벨을 더하고 히트맵에는 셀 값을 병기한다. [Okabe–Ito](https://jfly.uni-koeln.de/color/) · [viridis 색 지도](https://matplotlib.org/stable/users/explain/colors/colormaps.html)

WCAG 2.2의 일반 글자는 배경과 4.5:1, 큰 글자는 3:1, 값을 읽는 데 필요한 그래픽은 인접색과 3:1 이상이어야 한다. 이 팩은 모든 라벨에 4.5:1을 적용한다. 밝은 테마와 어두운 테마에서 실제 색을 계산하고 확대했을 때 긴 한글 라벨, 잘린 축, 키보드로 읽을 수 있는 표를 확인한다. [글자 대비](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [그래픽 대비](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) · [색 단독 표현](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)

## 로컬 명세 검사

저장소 루트에서 `node scripts/dataviz-check.mjs chart.vl.json --reference totals.csv`를 실행한다. 대조표는 선택 사항이고 JSON 행 배열도 받는다. 출력의 `errors`가 있으면 종료 코드 1이다. `warnings`는 눈금·범주·장식을 검토할 위치, `human_check`는 화면이나 독립 자료로 확인할 항목이다.

- 명세는 `data.values`에 **표시할 행**을 담는다. 한 버킷에 한 행을 둔다. 같은 표를 쓰는 단일 차트와 레이어를 지원한다. 변환이나 집계는 미리 수행한다. 외부 URL이 있는 `$schema`도 제거한다.
- `usermeta`에 문자열 `source`, `unit`, `aggregation`, `period`, `timezone`을 적는다. `bucketFields`는 행을 식별하는 열 이름 배열, `valueField`와 `statusField`는 값과 상태의 열 이름이다. 예를 들어 구간별 건수라면 각각 `["구간"]`, `"건수"`, `"상태"`다.
- 값은 숫자로 적는다. 수집 완료는 `observed`(0 포함), 부분 수집은 `partial`이다. `missing`과 `parse-error` 행에는 명시적으로 `null`을 쓴다. 부분 수집을 포함할 때는 화면에서도 해당 구간에 표시한다.
- 대조표에는 같은 이름의 키·값·상태 열을 둔다. CSV 첫 줄은 열 이름이고 빈 셀은 결측이다. 같은 키의 대조 행은 합산한다. 한 버킷의 대조 행에는 그 버킷의 수집 상태를 기록한다. 검사기는 양쪽에만 있는 키, 상태와 합계 차이를 보고한다.
- 비율은 `ratio: {"numerator":"성공","denominator":"시도","factor":100}`처럼 열 이름과 배율(1 또는 100)을 선언한다. 두 표에 분자·분모와 반올림 전 표시값을 넣는다. 각 행의 몫을 검산하고 버킷별 분자·분모 합계를 대조한다.
- 구간은 `bin: {"start":"하한","end":"상한","closure":"[)"}`로 선언하고 키에 시작 열을 넣는다. 대조표에 원측정값이 있으면 `sampleField`로 그 열을 지정해 경계에 놓인 값의 소속도 확인한다.
- 고정 색은 불투명한 `#RGB` 또는 `#RRGGBB`로 적는다. 색 척도에는 검사할 색 배열을 `scale.range`로 지정한다. 같은 필드를 위치·모양·크기 또는 셀 라벨에도 연결한다. 포인터를 올려야 보이는 툴팁은 직접 라벨을 대신할 수 없다.

## 템플릿에서 HTML까지

질문에 맞게 [가로 막대](templates/horizontal-bar.vl.json), [일별 빈도](templates/frequency-bar.vl.json), [히스토그램](templates/histogram.vl.json), [산점도](templates/scatter.vl.json), [히트맵](templates/heatmap.vl.json) 중 하나를 복사한다. 합성 예시의 행을 바꾸면 제목·설명·단위·기간·출처도 함께 갱신한다. 빈도 예시의 경계는 UTC 시각이고 히스토그램의 경계는 mm 단위의 숫자다.

`node scripts/dataviz-render.mjs chart.vl.json chart.html`은 검사를 통과한 명세, 출처, 설명과 데이터 표를 한 파일에 담는다. 차트까지 넣으려면 `--vega-dir ./bundles`를 붙인다. 그 디렉터리에 서로 호환되는 브라우저용 UMD 파일 `vega.min.js`와 `vega-lite.min.js`를 준비한다. 내보낼 때 두 파일의 본문이 HTML에 들어간다. 재배포할 때는 사용한 버전의 라이선스와 고지를 함께 보존한다.
