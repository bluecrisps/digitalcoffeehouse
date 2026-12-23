# UIUX-001 · 카페 일러스트 디자인 방향 (Cafe Illustration Design Direction)

- **Task ID:** UIUX-001
- **작성일:** 2026-12-11
- **대상 프로젝트:** `projects/digital-coffeehouse-mvp`
- **레퍼런스:** 색연필/수채화 스타일 카페 인테리어 일러스트 — 따뜻한 크림 종이 배경, 목재 천장 들보, 따뜻한 빛을 내는 펜던트 램프, 사다리가 있는 책장 벽, 커피컵이 있는 둥근 카페 테이블, 식물, 큰 아치형 창에서 들어오는 부드러운 주광. 전체 무드는 손으로 그린 듯한, 향수를 자극하는 옛 커피하우스. 크림/세피아 팔레트에 부드러운 녹색과 테라코타 포인트, 거친 종이 질감.
- **구현 제약 (확정):** 외부 이미지 생성 금지. CSS 그라데이션, 인라인 SVG 일러스트, CSS 종이 질감, 기존 셀프호스트 폰트만 사용. 외부 URL·Google Fonts 금지.
- **이 문서의 역할:** 프론트엔드 개발자(PM)가 `styles.css`/`index.html`에 거리낌 없이 복사·적용할 수 있는 구체적 디자인 방향. **이 문서 자체는 코드 파일을 수정하지 않는다.**
- **표기 규칙:** 「확인됨」= 현재 `styles.css`에 실제로 존재함을 확인한 토큰/클래스. 「제안」= 이 문서가 새로 제안하는 값(구현 시 교체/추가 필요). 모든 토큰 매핑은 제안 토큰명으로 표기하며, 기존 변수 이름은 유지한다.

---

## 1. 디자인 컨셉 요약

### 1.1 한 줄 컨셉

> **"종이 위의 겨울 오후, 나무로 된 커피하우스."** — 화면 전체를 크림 종이 한 장으로 보고, UI 요소는 그 위에 손으로 찍은 듯한 잉크·목재·테라코타 흔적으로 읽히게 한다.

### 1.2 레퍼런스 무드 → 디지털 커피하우스 번역

| 레퍼런스 요소 | 디지털 커피하우스에서의 의미 | 화면 번역 |
|---|---|---|
| 크림 종이 배경 (warm cream paper) | 사색을 적는 노트 종이. "먼저 쓰고, 그 뒤에 봅니다"의 물리적 토대 | 페이지 배경 전체를 `#F7EFE0` 크림으로. 종이 질감(그라데이션+노이즈)을 최하단 레이어로 깔고 그 위에 잉크로 쓰인 듯한 UI |
| 노출 목재 천장 들보 (exposed wooden beams) | 오래된 건물의 구조적 안정감, 커피하우스의 "간판/들보" | 헤더 하단 이중 룰(double rule)과 섹션 상단 이중 룰로 들보를 상징. 선 굵기를 키워 목재 띠처럼 보이게 (4px 이중선 유지) |
| 펜던트 램프의 따뜻한 글로우 (hanging pendant lamps) | 테이블 위에 떨어지는 집중의 빛. 읽고 쓰는 행위 위의 온기 | 히어로에 등불 글로우(방사형 그라데이션) 2~3개. 글로우는 텍스트 뒤에만, 대비를 해치지 않는 범위에서 |
| 사다리가 있는 책장 벽 (bookshelf wall + ladder) | 18세기 커피하우스의 정보·토론 공간, 논총의 서고 | 푸터 상단에 책등 스트립(repeating-linear-gradient) 모티프. 페이지 하단을 "서고"로 마감 |
| 둥근 테이블 + 커피컵 (round cafe tables, coffee cups) | 대등한 자리에서 나누는 느린 토론 (Blind Veil). 순위·좋아요 없음 | 아젠다 행을 메뉴판/테이블 카드처럼. 커피컵 SVG 모티프를 빈 상태·베일 패널·히어로 보조 요소로 배치 |
| 큰 아치형 창 + 부드러운 주광 (arched window, daylight) | 공론장이 열리는 순간 — 베일이 걷히고 빛이 들어오는 은유 | 히어로 배경에 아치형 창 모티프(인라인 SVG 또는 CSS 보더/그라데이션). 아젠다 상세의 "열림" 상태는 창이 열린 밝은 톤, 베일은 닫힌 창 톤 |
| 식물 (plants) | 느리게 자라는 사색, 오래 머무는 공간 | 녹색(spice sage/olive)은 강조색이 아니라 포인트 색으로만: 모티프 선, 배지, 스텝 번호 보조 등에 제한 적용 |
| 색연필/수채화의 거친 질감 (grainy paper texture) | 손으로 그린 인상, 기계적이지 않음 | `feTurbulence` 종이 노이즈(기존 `.fibre` 패턴 재사용·확장), 살짝 불규칙한 border-radius, 워시테이프 장식 |

### 1.3 브랜드 연결 (18세기 커피하우스 부활 · Blind Veil · 느린 토론)

- **18세기 커피하우스 부활:** 헤더 워드마크를 "나무 간판(wooden sign)"처럼 취급한다. 세리프 디스플레이 타입 + 이중 룰 프레임 + 매달린 간판 효과(아래 §4.1). 시대감은 과장된 장식이 아니라 **이중선 룰·세리프·크림 종이**라는 최소한의 신호로 낸다.
- **Blind Veil(베일):** 베일 패널(`.veil-panel`)은 "닫힌 창 + 가벼운 커튼" 톤으로 그린다 — 아치형 창 윤곽에 반투명 크림 오버레이. 열리면(해제 상태) 같은 창이 밝아진 것처럼 `.forum-section`은 종이 기본톤 + 따뜻한 글로우로 구분. 베일 규칙 자체(서버가 posts를 주지 않음)는 건드리지 않는다.
- **느린 토론(slow discussion):** 애니메이션은 최소, 색상은 채도를 낮춘 자연색, 여백은 넉넉하게. "빠름"을 암시하는 요소(점멸, 강한 그림자, 네온 강조)를 넣지 않는다. 김이 오르는 커피컵 같은 미세한 움직임도 `prefers-reduced-motion`에서 반드시 멈춘다 (§7).

### 1.4 절대 원칙 (이 디자인에서 지킬 것)

1. **이미지 파일 금지.** 종이 질감·아치창·책등·램프는 전부 CSS 그라데이션 또는 인라인 SVG로 만든다.
2. **외부 폰트·URL 금지.** 폰트는 기존 셀프호스트만 (§3.3의 정정 참조).
3. **색상만으로 상태를 전달하지 않는다.** 오류·성공·잠금은 텍스트로도 구분 (§6, §7).
4. **DOM 계약 불변.** `id`, `data-*` 속성, 뷰 전환 구조는 그대로 (§8.3).

---

## 2. 컬러 팔레트

### 2.1 원칙

레퍼런스의 크림/세피아/테라코타/세이지/램프 골드를 **hex 제안값**으로 고정한다. 기존 `styles.css`는 종이색을 oklch로, accent를 보라 계열 hue 268로 정의하고 있는데(§2.3 참조), 이 제안은 ① 종이 계열은 "현재와 같은 밝기·따뜻함"을 hex로 명시하고, ② 보라 accent를 **테라코타(rust)**로 교체해 레퍼런스 무드와 맞추는 것을 핵심 제안으로 삼는다. 단, 교체는 변수 값 변경만으로 끝나야 하며 클래스 구조는 그대로 둔다 (§8 체크리스트 1순위).

### 2.2 제안 팔레트 (hex 확정값)

| 역할 | 토큰(제안 매핑) | hex | 용도 | 비고 |
|---|---|---|---|---|
| 종이 배경 (기본) | `--color-paper` | **`#F7EFE0`** | body 배경, 입력 필드 배경 | 따뜻한 크림. 종이 질감 레이어의 바탕 |
| 종이 2단계 (카드·웰 배경) | `--color-paper-2` | **`#F3E7CE`** | `.well`, `.veil-panel`, `.consent-well`, `.statement-band` | 기본색보다 한 톤 깊은 크림 |
| 종이 3단계 (깊은 음영) | `--color-paper-3` | **`#E8D9BC`** | 책등 스트립 그림자, 카드 하단 그림자층, 테이블(목재) 톤 보조 | 장식용. 텍스트 배경으로는 쓰지 않음 |
| 카드 종이 (가장 밝음) | (신규) `--color-card` | **`#FFFDF6`** | `.well`/폼 카드의 표면 | 종이 위에 얹힌 종이 카드. 그림자와 함께 사용 |
| 잉크 (본문 최강) | `--color-ink` | **`#2E211C`** | 제목, 본문 강한 텍스트, 입력 테두리 | 거의 검정에 가까운 따뜻한 갈색-검정 |
| 잉크 2단계 (본문 기본) | `--color-ink-2` | **`#43302A`** | body 기본 텍스트 | 현재 `--color-ink-2` 역할 유지 |
| 뮤트 (보조 텍스트) | `--color-muted` | **`#6B5844`** | 힌트, 메타, 상태 보조 문구 | 세피아 갈색. 아래 대비 검증 참조 |
| 뮤트 (더 연한 보조) | (신규) `--color-muted-2` | **`#7A6753`** | 푸터 본문, 캡션 | 대비 4.72:1 (AA 통과 하한) — 캡션/푸터 전용 |
| 룰/헤어라인 | `--color-rule` | **`#C9B18C`** | 1px 구분선, 테이블 경계 | 연한 세피아 선. 텍스트로 쓰지 않음 |
| 룰 (진한 이중선) | `--color-ink` 재사용 | `#2E211C` | 이중 룰(`--rule-double`) | 기존처럼 ink 이중선 |
| 강조 (테라코타 러스트) | `--color-accent` | **`#A84E32`** | 기본 버튼 배경, 링크 호버 밑줄, 스텝 번호, 도장(스탬프) | 레퍼런스의 테라코타 벽/램프 톤. 흰 텍스트 대비 5.15:1 |
| 강조 심화 (hover/active) | `--color-accent-deep` | **`#8C3A22`** | 버튼 hover, 상태 텍스트, 오류 텍스트 | 종이 위 대비 6.70:1. 오류색으로도 겸용 가능(§2.4) |
| 강조 연톤 (배경) | `--color-accent-soft` | **`#F3DCCB`** | 선택 영역(`::selection`), 활성 버튼 배경 틴트, 도장 배경 | 연한 테라코타 크림 |
| 강조 위 텍스트 | `--color-accent-ink` | **`#FFF6E6`** | 기본 버튼 위 글자색 | 크림 화이트 |
| 포커스 링 | `--color-focus` | **`#9A3F26`** | `:focus-visible` 아웃라인 | 테라코타 심화보다 진하게. 흰색 대비 6.29:1 |
| 녹색 포인트 (세이지/올리브) | (신규) `--color-sage` | **`#55663E`** | 식물 모티프 선, "예시 글" 배지 보조, 성공 상태 아이콘 틴트 | 종이 카드(`#FFFDF6`) 위 대비 6.15:1 |
| 녹색 연톤 | (신규) `--color-sage-soft` | **`#E3E8D2`** | 성공 상태 배경 틴트, 책등 중 한 색, 베일 해제 글로우 보조 | 장식/배경 전용 |
| 램프 골드 (글로우) | (신규) `--color-lamp` | **`#E9B872`** | 펜던트 글로우 중심색, 워시테이프, 히어로 광원 | **텍스트·라인 색으로 쓰지 않음** (종이 위 대비 1.59:1 — 장식 전용) |
| 램프 글로우 확산 | (신규) `--color-lamp-soft` | `rgba(233,184,114,0.35)` | 히어로 방사형 광원 | 투명도는 그라데이션 내부에서 조절 |
| 오류 (텍스트) | `--color-accent-deep` 재사용 또는 `--color-error` | **`#9B2C1E`** | `.form-error`, `.is-taken` | 벽돌.red. 종이 위 6.63:1. 현재 `.is-taken`의 `#b91c1c`를 이 값으로 통일 제안 |
| 오류 배경 틴트 | (신규) `--color-error-soft` | **`#FDECE4`** | 오류 패널 배경(베일 오류 등) | 배경 전용 |
| 목재 (들보·책장 틴트) | (신규) `--color-wood` | **`#7A4A2B`** | 책등 스트립 일부 색, 들보 띠 보조색 | 종이 위 6.47:1이라 작은 라벨 텍스트에도 가능하나 장식 우선 |
| 목재 연톤 | (신규) `--color-wood-soft` | **`#C89B6C`** | 책등·들보 그라데이션 중간 단계 | 그라데이션 단계용 |

**토큰 명명 제안:** 기존 변수(`--color-paper`, `--color-paper-2`, `--color-ink`, `--color-ink-2`, `--color-muted`, `--color-rule`, `--color-accent`, `--color-accent-deep`, `--color-accent-soft`, `--color-accent-ink`, `--color-focus`)는 **이름을 유지**하고 값만 교체한다. 신규는 `--color-card`, `--color-muted-2`, `--color-sage`, `--color-sage-soft`, `--color-lamp`, `--color-lamp-soft`, `--color-wood`, `--color-wood-soft`, `--color-error-soft`만 `:root`에 추가한다. (이렇게 하면 기존 참조처를 하나도 안 건드리고 팔레트 교체가 끝난다.)

### 2.3 기존 토큰과의 매핑 — 확인됨 vs 제안

현재 `styles.css` `:root` (2026-12-11 확인):

| 기존 변수 | 현재 값 | 판정 | 제안 hex | 비고 |
|---|---|---|---|---|
| `--color-paper` | `oklch(94% 0.024 82)` | 확인됨 (값은 유지 취지) | `#F7EFE0` | 밝기·따뜻함 유사. hex 명시로 레시피 공유 용이 |
| `--color-paper-2` | `oklch(90% 0.032 80)` | 확인됨 | `#F3E7CE` | 카드/웰 배경. 약간 더 따뜻하게 |
| `--color-paper-3` | `oklch(86% 0.036 78)` | 확인됨 | `#E8D9BC` | 음영 전용 |
| `--color-ink` | `oklch(23% 0.025 55)` | 확인됨 | `#2E211C` | 잉크 검정 유지 |
| `--color-ink-2` | `oklch(31% 0.024 58)` | 확인됨 | `#43302A` | 본문 기본 유지 |
| `--color-muted` | `oklch(46% 0.024 64)` | 확인됨 | `#6B5844` | 대비 5.92:1로 AA 통과. 현행보다 약간 강화 |
| `--color-rule` | `oklch(75% 0.035 72)` | 확인됨 | `#C9B18C` | 헤어라인 연세피아 |
| `--color-accent` | `oklch(43% 0.17 268)` ← **보라** | 확인됨 (그러나 무드 불일치) | **`#A84E32`** 테라코타로 교체 제안 | 가장 큰 변화. 참조처는 변수라 자동 반영 |
| `--color-accent-deep` | `oklch(35% 0.15 268)` ← 보라 심화 | 확인됨 | **`#8C3A22`** | hover·상태·오류 텍스트 |
| `--color-accent-soft` | `oklch(89% 0.035 268)` | 확인됨 | `#F3DCCB` | 선택/활성 틴트 |
| `--color-accent-ink` | `oklch(95% 0.02 82)` | 확인됨 | `#FFF6E6` | 버튼 위 텍스트 |
| `--color-focus` | `oklch(50% 0.18 268)` 보라 | 확인됨 | `#9A3F26` | 포커스 링도 테라코타 계열로 통일 |
| `--color-field` | `var(--color-accent)` | 확인됨 | 그대로 (자동으로 테라코타) | 변수 참조 유지 |

> **주의:** accent를 보라→테라코타로 바꾸면 버튼·링크 호버·스텝 번호·체크박스 `accent-color`·상태 텍스트(`.status-message`, `.form-error`, `.is-available`)가 한 번에 바뀐다. 값이 변수 기반이라 클래스 수정 없이 전역 반영된다. 단, `.nickname-check-result.is-taken`에 하드코딩된 **`#b91c1c`**와 `.nickname-check-result.is-available`이 `var(--color-accent-deep)`를 쓰는 부분은 값 통일 시 함께 정리한다 (§4.5).

### 2.4 대비 검증 (WCAG 상대휘도 기준, 직접 계산)

| 쌍 | 대비 | 판정 |
|---|---|---|
| `#2E211C` (ink) on `#F7EFE0` (paper) | 13.61:1 | AAA |
| `#43302A` (ink-2) on `#F7EFE0` | 10.84:1 | AAA |
| `#6B5844` (muted) on `#F7EFE0` | 5.92:1 | AA (본문 가능) |
| `#6B5844` on `#F3E7CE` (paper-2) | 5.52:1 | AA |
| `#7A6753` (muted-2) on `#F7EFE0` | 4.72:1 | AA (캡션·푸터 전용) |
| `#FFF6E6` (accent-ink) on `#A84E32` (accent 버튼) | 5.15:1 | AA |
| `#8C3A22` (accent-deep) on `#F7EFE0` | 6.70:1 | AA |
| `#9A3F26` (focus) on `#FFF6E6` | 6.29:1 | AA (3:1 이상 링 요건 초과 만족) |
| `#55663E` (sage) on `#FFFDF6` (card) | 6.15:1 | AA |
| `#9B2C1E` (error) on `#F7EFE0` | 6.63:1 | AA |
| `#E9B872` (lamp) on `#F7EFE0` | 1.59:1 | ✗ **텍스트/라인 금지 — 글로우·테이프 장식 전용** |
| `#C9B18C` (rule) on `#F7EFE0` | 1.81:1 | ✗ 텍스트 금지 — 1px 헤어라인 장식 전용 (1.4:1 비텍스트 최소도 못 넘으므로 정보 전달용 경계로는 보조 선을 ink 계열로) |

**규칙:** lamp/wood-soft/rule은 "분위기 레이어" 전용. 의미 있는 경계·텍스트·아이콘은 ink/muted/accent-deep/sage(error 포함)만 쓴다.

---

## 3. 타이포그래피

### 3.1 사용 가능한 폰트 (셀프호스트 확인됨)

현재 프로젝트에 실제로 로드되는 폰트 패밀리는 두 가지뿐이다 (2026-12-11 확인; `@font-face` 블록 전수 확인):

| 패밀리 | 굵기 | 로드 방식 | 용도 (제안) |
|---|---|---|---|
| **Pretendard Variable** | 45–930 가변 | `fonts/pretendard-variable-*.woff2` 8개 서브셋, `font-display: swap`. 범위 `U+AC00-B01E`~`U+D31F-D7A3` 등 한글 전 범위 커버 | 본문·UI 전체 기본. 가변 굵기로 위계 표현 |
| **Noto Serif KR** | 400 / 600 / 900 | `fonts/noto-serif-kr-{400,600,900}-*.woff2` 각 8개 + 라틴 400, `font-display: swap`. 한글 전 범위 커버 | 디스플레이(제목·워드마크·히어로), 인용구, 메뉴판 느낌의 라벨 |

### 3.2 ⚠️ 정정: Grenze Gotisch / Playfair Display는 로드되지 않는다

현재 `:root`에는 다음이 선언돼 있으나 **해당 `@font-face` 블록이 없고, `fonts/` 폴더에 파일도 있다/없다 상태가 섞여 있어 실제로는 폴백으로 렌더링된다** (확인됨):

```css
/* 현재 styles.css:305,307 — 선언만 있고 @font-face 없음 */
--font-display: "Grenze Gotisch", "Noto Serif KR", ui-serif, Georgia, serif;
--font-outlier: "Playfair Display", "Noto Serif KR", ui-serif, Georgia, serif;
```

- `fonts/` 폴더에는 `grenze-gotisch-600.woff2`, `playfair-display-400.woff2`, `playfair-display-600.woff2` 파일이 존재하지만, `styles.css`에 이들을 로드하는 `@font-face`가 없다. 즉 현재 화면의 제목은实际上 **Noto Serif KR 폴백**으로 보인다.
- **제안 (택1, PM 결정):**
  - **(권장) Noto Serif KR 단일 디스플레이로 정리:** `--font-display: "Noto Serif KR", ui-serif, Georgia, serif;` 로 교체하고 `--font-outlier`도 동일 스택으로. 추가 로드 없이 즉시 확정되며, 한글 제목에서 세리프의 "옛 간판" 느낌은 Noto Serif KR 900으로 충분히 난다.
  - (선택) Grenze/Playfair를 살리려면 `@font-face`를 추가해야 한다. 단 이 경우에도 **한글은 어차피 Noto Serif KR로 폴백**되므로 효과는 라틴 문자/숫자에만 한정된다. 무드 통일 목적이라면 권장안은 쓰지 않는 쪽이다.
- 이 문서는 발견된 사실을 명시하되 **코드 수정은 하지 않는다.** §8 체크리스트에 정리 항목으로 넣었다.

### 3.3 타입 스케일·용법 제안

기존 크기 토큰(`--text-caption: 0.8125rem`, `--text-body: 1rem`, `--text-lead: 1.25rem`, `--text-title: 1.375rem`, `--text-section: 2.5rem`, `--text-display-s: 3.5rem`, `--text-display: 5rem`)은 **확인됨 — 그대로 유지**한다. 제안은 패밀리·굵기·자간의 재배치뿐이다.

| 요소 | 패밀리(제안) | 굵기 | 크기 토큰 | 자간 | 비고 |
|---|---|---|---|---|---|
| 워드마크 (`.wordmark`) | Noto Serif KR | 900 | `--text-title` (1.375rem) | -0.01em | "나무 간판" 주인공. Grenze 폴백 제거 후 진짜 세리프가 된다 |
| H1 히어로 (`.hero__title`) | Noto Serif KR | 600 (900은 너비가 커져 모바일에서 위험) | `clamp(2.75rem, 7vw, var(--text-display))` 유지 | -0.01em, 행간 0.98 유지 | 손글씨 간판 느낌은 "세리프 600 + 넉넉한 행간 여백"으로. 밑줄 플러러시(§4.2)를 얹어 손그림 인상 보완 |
| H2 섹션 (`.section__title`) | Noto Serif KR | 600 | `clamp(2rem, 4vw, var(--text-section))` 유지 | -0.01em | 이중 룰과 함께 "메뉴판 헤더"처럼 |
| H3 (`.agenda-row__title` 등) | Pretendard Variable | 600 (현행 유지) | `--text-title` | 기본 | 본문 위계는 산세리프가 가독성 확보 |
| 발제질문 (`.agenda-row__question`, `.agenda-detail__question`) | Pretendard Variable | 500 | `--text-lead` | 기본 | 질문은 읽는 글 → 산세리프 본문이 편하다. 세리프를 쓰면 장문 가독성 저하 |
| 인용/선언 (`.statement-band__text`) | Noto Serif KR | 600 | `clamp(1.75rem, 4vw, var(--text-display-s))` 유지 | -0.01em | 현재 `--font-outlier`(Playfair 폴백) → Noto Serif KR로 정리. "벽에 붙은 선언문" 느낌 |
| 스텝 번호 (`.step-row__num`) | Noto Serif KR | 900 | `--text-display-s` | 기본 | 숫자는 세리프가 메뉴판 번호처럼 보인다. 색은 accent |
| 본문·폼·힌트 | Pretendard Variable | 400/500/600 | `--text-body` / `--text-caption` | 기본 | 현행 유지 |
| 메뉴판 라벨 (신규 제안 요소) | Noto Serif KR | 600, 소형 대문자 느낌은 한글이라 불가 → 크기+자간으로 대체 | `--text-caption`, `letter-spacing: 0.08em` | 0.08em | 섹션 위 작은 라벨, 도장 텍스트 등에 |

**금지:** 새 폰트 추가 로드(woff2 추가 서브셋 생성 포함)는 이 작업 범위가 아니다. Grenze/Playfair `@font-face` 추가는 별도 결정 사항(§3.2)으로 남긴다.

---

## 4. 영역별 CSS/SVG 처리 계획 (복사 가능한 레시피)

아래 레시피는 전부 **기존 클래스에 대한 값 교체 또는 기존 클래스에 속성 추가**로 완결되며, 신규 마크업이 필요하면 그 위치를 명시한다. 그라데이션·종이 질감은 §4.0의 공통 레시피를 참조한다.

### 4.0 공통: 종이 질감과 광원 (paper grain + lamp glow)

두 가지 질감 효과를 전역에서 재사용한다.

**(A) 종이 그라데이션 바탕** — body 배경을 단색에서 "살짝 따뜻한 종이"로. 중심이 밝고 가장자리가 살짝 어두운 비네트형 종이.

```css
/* 제안: body 배경 교체 (기존 background: var(--color-paper) → 아래로) */
body {
  background:
    radial-gradient(120% 90% at 50% 0%, rgba(255,255,255,0.35), rgba(255,255,255,0) 55%),
    linear-gradient(180deg, var(--color-paper) 0%, var(--color-paper) 60%, var(--color-paper-2) 100%);
  background-color: var(--color-paper);
}
```

**(B) 종이 노이즈 (기존 `.fibre` 패턴 재사용·전역 확장)** — 현재 `.fibre::before`가 `feTurbulence` 데이터 URI로 섬유 질감을 만들고 있으며(`--fibre: 0.5`), 이 패턴을 그대로 쓴다. "확인됨: 이미 존재하는 검증된 레시피". body에 한 겹 얇게(opacity 0.35) 전역 적용하는 것이 제안이다. 단, **텍스트 가독성을 해치므로 opacity 상한 0.4, multiply 블렌드 고정**.

```css
/* 제안: body에 종이결 한 겹 추가 (기존 .fibre::before의 배경이미지와 동일 값 재사용) */
body::before {
  content: "";
  position: fixed;
  inset: 0;
  z-index: 0;            /* 콘텐츠는 z-index 없이 뒤에 깔린 질감 위에 렌더링됨 — 실제 구현 시 content 래퍼의 쌓임 확인 필요 */
  pointer-events: none;
  opacity: 0.35;          /* --fibre(0.5)보다 낮게: 전역용 */
  mix-blend-mode: multiply;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='400'%3E%3Cfilter id='p' x='0' y='0' width='100%25' height='100%25'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.004 0.02' numOctaves='4' seed='4' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.62 0 0 0 0 0.52 0 0 0 0 0.36 0 0 0 0.3 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23p)'/%3E%3C/svg%3E");
}
```

> ⚠️ `position: fixed` + `z-index: 0` 오버레이는 스태킹 컨텍스트와 얽히면 클릭을 막거나 레이어가 위에 뜰 수 있다. `pointer-events: none`은 필수이며, 구현 시 실제 클릭 테스트(특히 폼 입력)를 해야 한다. 안전을 우선하면 `.fibre`처럼 필요한 섹션(히어로·statement-band·푸터)에만 부분 적용하는 쪽이 안전하다. 전역 적용은 "제안"이며, 섹션별 적용이 기본값이다.

**(C) 램프 글로우 (펜던트 광원)** — 방사형 그라데이션. 색은 `--color-lamp`(#E9B872)를 쓰고, 투명도로 확산을 만든다.

```css
/* 제안: 글로우 레시피 (히어로·베일 해제 상태 등에서 재사용) */
.lamp-glow {
  background:
    radial-gradient(closest-side, rgba(233,184,114,0.55), rgba(233,184,114,0.18) 45%, rgba(233,184,114,0) 72%);
}
```

다중 광원(램프 3개)이 필요하면 히어로 배경에 여러 `radial-gradient`를 콤마로 겹친다 (§4.2 레시피 참조).

**(D) 손그림 느낌 border-radius 트릭** — 완벽한 직각/정원을 깨는 미세한 불규칙성.

```css
/* 제안: 카드류의 살짝 비틀린 모서리 */
border-radius: 255px 15px 225px 15px/15px 225px 15px 255px; /* 손그림 직사각형 클래식 레시피 */
/* 또는 온화한 버전 (UI 카드용 권장): */
border-radius: 14px 6px 16px 5px / 5px 16px 6px 14px;
```

과용하면 "정신이 없는" 느낌이 되므로 **카드·웰에만** 적용하고, 버튼·입력에는 기존 `--radius-card`(확인됨: 2px)를 유지하거나 위 온화 버전으로만 살짝 푼다.

### 4.1 마스트헤드/헤더 (`.masthead`, `.wordmark`, `.nav-links`)

**현재 (확인됨):** 하단에 1px `--color-rule` 한 줄, 워드마크는 세리프 1.375rem, 배경은 단색 paper.

**제안 — "들보 + 매달린 간판":**

1. **하단 이중 룰 + 목재 띠:** 헤더 하단을 기존 `.hero`/`.opens`와 같은 이중 룰(`4px double`)로 올리고, 그 위에 목재 띠(가로 결 그라데이션)를 한 줄 얹는다. 들보가_header를 받치는 구조.
2. **워드마크를 간판으로:** 워드마크 아래에 짧은 이중선 밑줄 플러러시를 달고, 양옆에 작은 못(점) 장식을 `::before/::after`로. "매달린 간판"은 체인 대신 **상단 중앙의 짧은 세로선 2개**로 암시한다.
3. **네비 링크:** 현행 밑줄(규칙색)은 유지하되 hover 시 테라코타로 (이미 accent 변수 교체로 자동 반영).

```css
/* 제안: masthead 하단 — 들보 띠 */
.masthead {
  border-bottom: var(--rule-double) double var(--color-ink); /* 기존 1px solid rule → 이중 룰 */
  background:
    linear-gradient(180deg, rgba(122,74,43,0.16), rgba(122,74,43,0) 26%), /* 목재 띠 틴트 */
    var(--color-paper);
}

/* 제안: 워드마크 간판 플러러시 */
.wordmark {
  position: relative;
  padding-bottom: var(--space-xs);
}
.wordmark::after {
  content: "";
  position: absolute;
  left: 0; right: 0; bottom: 0;
  border-bottom: 3px double var(--color-accent); /* 테라코타 이중 밑줄 */
}
/* 간판 고리(못) — 장식 전용 */
.wordmark::before {
  content: "";
  position: absolute;
  top: -6px; left: 12px;
  width: 5px; height: 5px;
  border-radius: 50%;
  background: var(--color-wood);
  box-shadow: calc(100%) 0 0 var(--color-wood); /* ⚠️ 위치는 버튼 너비 의존 — 구현 시 left/right 고정값으로 조정 */
}
```

> `box-shadow`의 두 번째 못 위치는 버튼 너비에 따라 달라지므로, 실제 구현에서는 `::before`를 못 하나만 그리고 두 번째는 별도 요소가 아니라 `right: 12px`인 가상요소로 분리하거나, 못 장식을 생략하는 것이 안전하다. 이 레시피의 핵심은 **이중 밑줄 플러러시**이며 못은 선택 장식이다. 못을 넣는다면 `aria-hidden` 가상요소라 스크린리더 영향은 없다(가상요소는 읽히지 않음).

### 4.2 히어로 (`.hero`, `.hero__inner`, `.hero__title`)

**현재 (확인됨):** 하단 이중 룰만 있고 배경은 paper 단색. 제목은 세리프 600, 최대 5rem.

**제안 — "아치창 + 펜던트 램프 3개 + 종이 위 잉크":**

1. **배경 광원 3개:** 상단 1/3에 램프 글로우 3개를 겹쳐 "천장에 램프가 줄지어 있는" 인상을 만든다. 글로우는 텍스트 대비를 떨어뜨리지 않게 상단에 머물고, 타이틀 영역(하단)에서는 옅어진다.
2. **아치창 모티프:** 히어로 오른쪽(데스크톱)에 아치형 창 SVG(§5.3)를 배치하는 것이 가장 확실하다. CSS만으로 만들려면 `border-radius: 999px 999px 0 0` + 이중 보더로 아치 윤곽을 그릴 수 있으나, 창살(멀리언)까지 그리려면 SVG가 압도적으로 쉽다. **마크업 추가가 필요하면 `index.html`의 `.hero__inner` 안에 `<div class="hero__window" aria-hidden="true">SVG</div>` 한 블록 추가**로 완결된다 (DOM 계약: 기존 id/데이터 속성 무변경, 신규 장식 블록만 추가 — §8.3 참조).
3. **타이틀 플러러시:** H1 또는 리드 문단 아래에 손으로 그은 듯한 짧은 이중선/물결선을 `::after`로.

```css
/* 제안: 히어로 배경 — 램프 글로우 3개 + 종이 */
.hero {
  border-bottom: var(--rule-double) double var(--color-ink); /* 현행 유지 */
  background:
    radial-gradient(420px 300px at 18% 0%,  rgba(233,184,114,0.50), rgba(233,184,114,0) 70%),
    radial-gradient(520px 340px at 50% -6%, rgba(233,184,114,0.42), rgba(233,184,114,0) 70%),
    radial-gradient(420px 300px at 82% 0%,  rgba(233,184,114,0.50), rgba(233,184,114,0) 70%),
    linear-gradient(180deg, rgba(255,253,246,0.6), rgba(247,239,224,0) 45%),
    var(--color-paper);
}

/* 제안: 아치창 배치 (데스크톱에서 타이틀 오른쪽 배경) */
.hero__window {
  position: absolute;
  right: 4%;
  top: 8%;
  width: min(300px, 34vw);
  color: rgba(67,48,42,0.20); /* 윤곽 잉크 20% — 배경 장식이라 옅게 */
  pointer-events: none;
}
@media (max-width: 760px) {
  .hero__window { display: none; } /* 375px에서는 타이틀 공간 확보 우선 */
}

/* 제안: 타이틀 아래 손그림 플러러시 */
.hero__title { position: relative; }
.hero__title::after {
  content: "";
  display: block;
  width: min(340px, 70%);
  margin-top: var(--space-md);
  border-bottom: 3px double var(--color-accent);
}
```

> `.hero`에 `position: relative`가 필요하고, `.hero__inner`가 아치창보다 위에 오도록 쌓임을 확인한다. 아치창 SVG는 §5.3의 path를 그대로 쓴다. 글로우가 리드 문단 텍스트 위로 번지면 `linear-gradient` 오버레이의 중단점을 위로 올려 텍스트 영역을 비운다.

### 4.3 아젠다 목록 행 (`.agenda-row`, `.agenda-list`)

**현재 (확인됨):** 좌 7fr / 우 3fr 그리드, 상하 1px rule 구분. 제목은 산세리프 600.

**제안 — "카페 메뉴판 / 테이블 카드":**

1. **행 전체를 카드로:** 각 행을 종이 카드(`--color-card` 배경 + ink 1px 테두리 + 부드러운 그림자)로 바꾸고, 행 간격(`gap`)을 넣어 테이블처럼 띄운다. `ol.agenda-list`에 `display: flex; flex-direction: column; gap: var(--space-md)`를 준다.
2. **점선 리더(dotted leaders):** 메뉴판처럼 제목과 상태 문구 사이에 점선을 넣어 가격 대신 상태가 "메뉴 항목"처럼 읽히게 한다. 구현은 제목 하단 또는 제목↔상태 사이의 flex 리더 요소로. 마크업 변경이 부담스러우면 제목 행 하단 보더를 `border-bottom: 2px dotted var(--color-rule-strong)`로 바꾸는 단순 버전으로 시작한다.
3. **도장/스탬프 강조:** 해제된 행(`unlocked`)에는 테라코타 도장 배지(회전한 작은 원형 라벨 "공론장 열림" 등)를 카드 우상단 모서리에 얹는다. **단, 상태 텍스트 자체는 기존 data-status 문구를 그대로 쓰며**, 도장은 장식 보조일 뿐 텍스트를 대체하지 않는다 (색+모양만으로 전달 금지 원칙 §1.4-3).

```css
/* 제안: 아젠다 행 = 메뉴판 카드 */
.agenda-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}
.agenda-row {
  grid-template-columns: minmax(0, 7fr) minmax(0, 3fr); /* 현행 유지 */
  padding: var(--space-md) var(--space-lg);
  border: 1px solid var(--color-rule);
  border-radius: 14px 6px 16px 5px / 5px 16px 6px 14px; /* §4.0-D 손그림 모서리 */
  background: var(--color-card);
  box-shadow: 0 1px 0 rgba(62,42,30,0.06), 0 10px 24px -18px rgba(62,42,30,0.35);
  position: relative;
}
/* 행 하단·상단 구분선은 카드 보더가 대체하므로 기존 border-top/bottom 제거 */

/* 제안: 점선 리더 (제목 아래 상태 안내 줄) */
.agenda-row__context {
  border-top: 2px dotted var(--color-rule);
  padding-top: var(--space-xs);
}

/* 제안: 도장 배지 (해제 상태 보조 장식) — data-status 문구와 병행 */
.agenda-row__stamp {
  position: absolute;
  top: var(--space-sm);
  right: var(--space-sm);
  transform: rotate(6deg);
  border: 2px solid var(--color-accent-deep);
  color: var(--color-accent-deep);
  background: rgba(255,246,230,0.85);
  border-radius: 50%;
  width: 64px; height: 64px;
  display: grid; place-items: center;
  font-family: var(--font-display);
  font-size: 0.7rem; font-weight: 700; line-height: 1.15;
  text-align: center;
}
```

> **중요한 제약:** 도장 배지 텍스트는 서버/기존 상태 문구를 바꾸지 않는다. `app.js`의 `renderLandingStatuses()`가 `[data-status-for]`/`[data-open-agenda]` 요소를 갱신하므로, 도장 요소를 동적으로 넣으려면 app.js 수정이 필요하다. **1단계 구현에서는 도장을 넣지 않고 카드+점선까지만** 하고, 도장은 app.js를 건드려도 되는 후속 작업으로 미룬다 (§8). CSS만으로 가능한 단계와 JS가 필요한 단계를 분리해 둔다.

### 4.4 카드/웰/폼 (`.well`, `.consent-well`, signup·login·MY·master 폼, `.veil-panel`)

**현재 (확인됨):** `.well`은 상단 1px 룰 + `--color-paper-2` 배경, 그림자 없음(`--shadow-card: none`). 폼은 너비 62ch, 입력은 paper 배경 ink 테두리 1px radius 2px.

**제안 — "종이 카드 + 워시테이프":**

1. **웰을 종이 카드로 승격:** 배경 `--color-card`, ink 1px 전체 테두리(또는 rule), §4.0-D 모서리, 부드러운 그림자. `--shadow-card` 토큰(확인됨: 현재 `none`)에 그림자값을 넣어 전역 카드 그림자로 쓴다.
2. **워시테이프 장식:** 카드 상단 중앙에 반투명 테라코타/골드 띠를 `::before`로 얹어 "붙여놓은 메모" 느낌. 회전 각도 1~2도, 양끝을 지그재그로(가위 자국) 만들려면 `clip-path` polygon을 쓴다. 장식 요소는 포인터 이벤트를 받지 않고 텍스트를 가리지 않는 위치(상단 모서리)에만.
3. **폼 카드화:** signup/login 화면의 폼 전체를 하나의 카드로 묶는 마크업은 §4.2의 아치창과 마찬가지로 신규 래퍼가 필요할 수 있다. **마크업 없이 CSS만으로** 가려면 `.form` 자체에 카드 배경·테두리·패딩을 부여한다 (폼은 이미 블록 요소라 가능). 기본 버튼(`.form-submit`)은 카드 안에서도 테라코타 채움 유지.

```css
/* 제안: 카드 그림자 토큰 */
--shadow-card: 0 1px 0 rgba(62,42,30,0.05), 0 14px 30px -20px rgba(62,42,30,0.38);

/* 제안: well = 종이 카드 + 워시테이프 */
.well {
  position: relative;
  border: 1px solid var(--color-rule);
  border-radius: 16px 6px 18px 5px / 5px 18px 6px 16px;
  background: var(--color-card);
  box-shadow: var(--shadow-card);
  padding: var(--space-lg);
  margin-top: var(--space-md);
}
.well::before { /* 워시테이프 */
  content: "";
  position: absolute;
  top: -12px;
  left: 50%;
  transform: translateX(-50%) rotate(-1.5deg);
  width: 120px;
  height: 26px;
  background: rgba(233,184,114,0.55); /* 램프 골드 반투명 — 장식 전용 */
  clip-path: polygon(2% 8%, 98% 0%, 100% 78%, 96% 100%, 3% 92%, 0% 22%); /* 가위로 자른 듯한 끝 */
  pointer-events: none;
}
```

> **주의:** `.well`에 `margin-top`을 새로 주면 기존 간격 리듬이 바뀐다. 기존 `.well`은 `border-top`만 있고 margin이 없으므로(확인됨), 카드화를 하면 섹션 여백(`.section`의 padding-block `--space-xl`)과 겹쳐 이중 여백이 될 수 있다. 구현 시 `margin-top`은 넣지 말고 기존 흐름 그대로 두는 것을 권장한다. 워시테이프 `top: -12px`가 위 요소와 겹치므로 부모 섹션에 `padding-top` 여유가 있는지 확인한다.

**폼 카드 (마크업 무변경 버전):**

```css
/* 제안: 폼을 카드 표면으로 (signup/login/post-form 공통) */
.form {
  background: var(--color-card);
  border: 1px solid var(--color-rule);
  border-radius: 16px 6px 18px 5px / 5px 18px 6px 16px;
  box-shadow: var(--shadow-card);
  padding: var(--space-lg);
}
```

> ⚠️ `.form`은 아젠다 상세의 사색 폼, 대댓글 폼(`.reply-form`은 별도 클래스이므로 영향 없음), 닉네임 변경 폼 등 여러 곳에서 쓰인다. 카드 배경을 `.form` 전역에 주면 모든 폼이 카드가 된다 — 의도한 효과일 수도 있지만, 베일 패널 안의 사색 폼처럼 이미 패널 안에 있는 폼은 "카드 위의 카드"가 된다. **이 경우 `.veil-panel`을 카드로 만들지 않거나, 폼 카드화는 signup/login 뷰에만 뷰 셀렉터로 한정**하는 것이 안전하다:

```css
/* 뷰 한정 권장안 */
#view-signup .form, #view-login .form { /* 카드 스타일 복사 */ }
```

어느 쪽이든 `.form`의 기존 레이아웃(`display:flex; flex-direction:column; gap`)은 유지한다 (확인됨: 현재 선언).

### 4.5 버튼/입력 (`.btn`, `input`, `textarea`, `.check-field`)

**현재 (확인됨):** 버튼 최소 높이 48px, 테두리 ink 1px, 기본 버튼은 accent 채움 + 크림 텍스트. 입력은 min-height 48px, paper 배경. 포커스는 3px 아웃라인(`:focus-visible` 전역 + 입력 on-focus에 border 색 변경+아웃라인 중복 선언됨).

**제안 — 값만 교체, 구조 유지:**

| 요소 | 제안 | 비고 |
|---|---|---|
| 기본 버튼 (`.btn--primary`) | 배경 `--color-accent`(#A84E32), 텍스트 `#FFF6E6`, 테두리 **accent-deep**로 변경해 hover 없이도 무게감 | 현재는 테두리=배경색. 테두리를 deep로 하면 1px 테라코타 심선이 생겨 "잉크 테두리 버튼"과 결이 맞는다 |
| hover | 배경 `--color-accent-deep`(#8C3A22) (현행 구조 유지, 변수 교체로 자동) | |
| 보조 버튼 (`.btn--secondary`) | 배경 투명 유지, 테두리 `--color-ink` 유지, hover 시 테두리·글자색 accent-deep (현행 유지) | 종이 카드 위에서는 배경 `--color-card`가 비치므로 가독성 유지 |
| 고스트 (`.btn--ghost`) | 현행 유지 | |
| 비활성 (`:disabled`) | `opacity: 0.55` 현행 유지. 단, 텍스트 대비가 0.55에서 AA 미달이 될 수 있는 점은 기존 동작이므로 본 범위에서 변경하지 않음 (별도 검토 사항으로 §6에 기록) | |
| 입력 필드 | 배경 `--color-paper` 유지(카드 위에서 종이가 들어가 "쓰는 면" 느낌), 테두리 ink 1px 유지 | 카드 배경이 `--color-card`(#FFFDF6)라 입력과 구분됨 |
| 입력 포커스 | border-color accent + 3px `var(--color-focus)` 아웃라인 (현행 유지). `outline-offset: 2px` 유지 | 변수 교체로 테라코타 링이 됨 |
| 체크박스 | `accent-color: var(--color-accent)` 현행 유지 → 테라코타로 자동 변경 | |
| 클릭 영역 | 버튼 min-height 48px / small 40px 현행 유지 (터치 가이드 44px는 small에서 약간 미달 — 현행 동작 유지하되 신규로 더 줄이지 않음) | §6 참조 |

**정리 항목 (값 통일):**

```css
/* 현재: .nickname-check-result.is-taken { color: #b91c1c; } ← 하드코딩 */
/* 제안: */
.nickname-check-result.is-taken { color: var(--color-error); }        /* #9B2C1E 신설 또는 accent-deep 재사용 */
.nickname-check-result.is-available { color: var(--color-sage); }      /* 현재 accent-deep → 성공은 녹색으로 */
```

> 성공/실패를 색으로만 구분하지 않도록 주의: 두 상태 모두 텍스트 문구("사용 가능한 닉네임입니다" / "현재 사용중인 닉네임입니다")가 이미 다르다 (확인됨: app.js `bindNicknameCheck`). 색 교체는 보조 수단일 뿐이다.

**버튼에 손그림 모서리를 적용할 경우 (선택):** `--radius-card`를 2px에서 `10px 3px 12px 3px / 3px 12px 3px 10px`로 올리면 인쇄된 종이 위 도장 같은 버튼이 된다. 단 입력 필드 radius와 공유 변수이므로 함께 바뀐다 — 의도한 연동이면 좋고, 분리하려면 별도 토큰 `--radius-control` 신설. 기본값은 **현행 2px 유지**를 권장한다.

### 4.6 푸터/콜로폰 (`.colophon`)

**현재 (확인됨):** 상단 이중 룰(`4px double ink`), muted 캡션 텍스트.

**제안 — "책등 스트립(bookshelf strip)":** 푸터 최상단에 책등 행을 그린다. `repeating-linear-gradient`로 책등을 나열하고, 각 책등의 색을 테라코타/세이지/목재/골드 계열로 번갈아 준다. 책등은 장식이므로 텍스트를 얹지 않는다. 그 아래 기존 콜로폰 텍스트는 그대로.

```css
/* 제안: 책등 스트립 (colophon 상단 띠) */
.colophon {
  /* 기존 이중 룰 유지하되, 그 위에 책등 띠를 ::before로 얹음 */
  position: relative;
}
.colophon::before {
  content: "";
  display: block;
  height: 44px;
  margin: calc(-1 * var(--space-lg)) calc(-1 * var(--space-md)) var(--space-lg); /* colophon 패딩을 벗어남 — 실제 구현 시 수치 조정 */
  background:
    linear-gradient(180deg, rgba(255,255,255,0.18), rgba(62,42,30,0.18)),
    repeating-linear-gradient(90deg,
      #A84E32 0 26px, #2E211C 26px 28px,          /* 테라코타 책등 + 어두운 틈 */
      #55663E 28px 50px, #2E211C 50px 52px,        /* 세이지 책등 */
      #7A4A2B 52px 78px, #2E211C 78px 80px,        /* 목재 책등 */
      #E9B872 80px 100px, #2E211C 100px 102px);    /* 골드 책등 */
  border-bottom: 3px solid var(--color-ink);        /* 선반 */
  box-shadow: 0 6px 10px -6px rgba(62,42,30,0.35); /* 선반 그림자 */
  pointer-events: none;
}
```

> ⚠️ 위 마진 계산은 `.colophon`의 기존 `padding-block: var(--space-lg)`와 `.container`의 `padding-inline: var(--space-md)`를 전제로 한 근사치다. 스트립이 컨테이너 너비에 맞게 잘리지 않도록 구현 시 확인이 필요하고, 더 안전한 방법은 스트립을 `.colophon__inner` 밖 상단 블록 요소로 두는 마크업 추가(§8.3의 장식 블록 추가 허용 범위)나, `::before`를 `position: absolute; left:0; right:0; top:0`으로 두는 방식이다. 어느 쪽이든 **기존 콜로폰 텍스트·클래스는 건드리지 않는다**.

책등 개수·너비는 화면 너비에 따라 반복되므로(gradient 반복), 375px에서도 잘리지 않고 선반이 이어진다. 책등 안에 제목 텍스트를 넣지 않는다(가독성 불가 + 장식 목적).

### 4.7 빈 상태/베일 패널/오류 상태

**현재 (확인됨):**
- `.veil-panel`: 상단 1px 룰 + paper-2 배경 + padding `--space-lg`. 제목·본문·버튼 구조.
- 아젠다 로딩 중/오류 시 `app.js`가 `.veil-panel` 안에 `<p class="form-error">`를 넣는다. 빈 공론장은 텍스트만("아직 읽을 글이 없습니다…").

**제안:**

1. **베일 패널 = "닫힌 아치창 + 커튼":** 패널 상단에 아치형 창 윤곽(SVG §5.3의 축소판 또는 CSS `border-radius: 120px 120px 0 0` 프레임)을 배치하고, 패널 배경에 반투명 크림 커튼 그라데이션(세로 줄무늬)을 얹는다. 제목은 세리프. 버튼은 기본(primary) 유지.
2. **오류 상태 패널:** `.veil-panel` 안의 `.form-error` 배경에 `--color-error-soft` 틴트와 왼쪽 테라코타 심선(`border-left: 4px solid var(--color-error)`)을 주어 "종이 위에 찍힌 통지"처럼 보이게 한다. 텍스트는 기존대로 role=alert.
3. **빈 상태(공론장 글 없음):** 현재는 맨 텍스트다. 빈 상태에 커피컵 SVG 한 개(§5.1)와 안내문을 배치하는 개선을 제안하되, 이것은 `app.js`의 `renderAgendaDetail`이 생성하는 문자열이므로 **CSS만으로는 불가**하다. 후속 작업으로 분리한다 (§8). CSS 선행 작업으로는 `.forum-section` 빈 상태 텍스트를 `.empty-note` 클래스로 감싸는 마크업 변경이 선행되어야 함을 명시한다.

```css
/* 제안: 베일 패널 커튼 질감 */
.veil-panel {
  position: relative;
  border: 1px solid var(--color-rule);
  border-radius: 16px 6px 18px 5px / 5px 18px 6px 16px;
  background:
    repeating-linear-gradient(90deg, rgba(255,253,246,0.55) 0 18px, rgba(243,231,206,0.55) 18px 36px), /* 커튼 주름 */
    var(--color-paper-2);
  box-shadow: var(--shadow-card);
}

/* 제안: 오류 통지 (베일 오류 패널 공통) */
.veil-panel .form-error {
  background: var(--color-error-soft);
  border-left: 4px solid var(--color-error);
  padding: var(--space-xs) var(--space-sm);
  border-radius: 0 var(--radius-card) var(--radius-card) 0;
}

/* 제안: 닫힌 창 프레임 (베일 패널 장식 — 마크업 추가 시에만 사용) */
.veil-window {
  width: 120px; height: 150px;
  margin: 0 auto var(--space-md);
  border: 3px solid var(--color-ink-2);
  border-radius: 120px 120px 6px 6px / 150px 150px 6px 6px;
  background:
    linear-gradient(180deg, rgba(255,255,255,0.35), rgba(247,239,224,0.75)),
    var(--color-paper-3);
  box-shadow: inset 0 0 0 6px var(--color-card);
}
```

---

## 5. 인라인 SVG 에셋 계획 (3~5개 모티프)

**공통 규칙:**
- 전부 `stroke="currentColor"`, `fill="none"`, `stroke-width="1.6"`, `stroke-linecap="round"`, `stroke-linejoin="round"`의 단색 라인 스타일. `color`를 바꾸면 틴팅이 된다.
- `viewBox`는 24×24 기본(아이콘) 또는 명시한 크기. `aria-hidden="true"` + `focusable="false"`를 붙여 장식임을 명시한다.
- 파일로 분리하지 않는다. `<svg>`를 인라인으로 쓰거나, 재사용이 잦으면 `<defs>`에 `<symbol>`로 한 번 정의하고 `<use>`로 참조한다(§5.6).
- 선을 손으로 그린 듯 살짝 흔들리게 하려면 path 중간에 미세한 곡선(`Q` 제어점)을 넣는다. 직선만 쓰면 기계적인 아이콘이 된다.

### 5.1 커피컵 + 김 (coffee cup with steam) — 빈 상태·베일·히어로 보조

```svg
<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
  <!-- 김 (steam) -->
  <path d="M18 14c-2-3 2-4 0-7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M25 15c-2-3 2-4 0-8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M32 14c-2-3 2-4 0-7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  <!-- 컵 본체 -->
  <path d="M10 20h26l-2.4 16.2a5 5 0 0 1-5 4.3H19.4a5 5 0 0 1-5-4.3L10 20Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
  <!-- 손잡이 -->
  <path d="M36 23h3.2a4.6 4.6 0 0 1 0 9.2H35" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  <!-- 받침 -->
  <path d="M8 44h30" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
</svg>
```

- 배치: 베일 패널 상단 중앙(크기 40~48px), 공론장 빈 상태, 히어로 보조(작게, 램프 아래).
- 크기: 베일 48px / 빈 상태 40px / 인라인 아이콘 20px. `width`/`height` 속성 또는 CSS `.icon-svg { width: 1.25em; height: 1.25em; }` 중 하나로 제어.
- 김 애니메이션은 넣지 않는다(느린 토론 정서 + 모션 부담). 넣더라도 §7의 reduced-motion에서 정지시켜야 하므로 후속 과제로만 남긴다.

### 5.2 펜던트 램프 (hanging lamp) — 히어로 광원 암시·섹션 구분

```svg
<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
  <!-- 줄 -->
  <path d="M24 2v12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  <!-- 갓 (종 모양) -->
  <path d="M12 30 20 14h8l8 16H12Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
  <!-- 전구 -->
  <circle cx="24" cy="33" r="3.2" fill="none" stroke="currentColor" stroke-width="1.6"/>
  <!-- 빛 확산 (점선 아치) -->
  <path d="M8 37a17 12 0 0 0 32 0" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-dasharray="0.1 4"/>
</svg>
```

- 배치: 히어로 글로우 중심에 맞춰 작게(상단 모서리 장식), 또는 "공론장 열림" 상태의 도장 옆 보조 아이콘.
- 색: 잉크 40~60% (`color: rgba(...)`)로 옅게. 글로우 자체는 CSS가 담당하고 SVG는 윤곽만 그린다.

### 5.3 아치형 창 (arched window) — 히어로 배경·베일 닫힌 창

```svg
<svg viewBox="0 0 120 160" aria-hidden="true" focusable="false">
  <!-- 바깥 프레임 (아치) -->
  <path d="M14 154V74a46 46 0 0 1 92 0v80" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
  <!-- 안쪽 프레임 -->
  <path d="M24 154V76a36 36 0 0 1 72 0v78" fill="none" stroke="currentColor" stroke-width="1.5"/>
  <!-- 창살 세로 -->
  <path d="M60 10v144" stroke="currentColor" stroke-width="1.5"/>
  <!-- 창살 가로 -->
  <path d="M24 92h72" stroke="currentColor" stroke-width="1.5"/>
  <!-- 하단 턱 -->
  <path d="M8 154h104" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
</svg>
```

- 배치: 히어로 오른쪽 배경(§4.2, `color: rgba(67,48,42,0.20)`), 베일 패널 상단 중앙(크기 축소).
- "열림" 톤: 같은 윤곽에 `color`를 sage 계열로 바꾸고 내부에 `--color-lamp` 옅은 채움을 넣는 변형이 가능하다(열린 창 = 빛 + 연녹). 단색 라인 규칙은 유지하고 채움은 `fill`에 옅은 골드(`rgba(233,184,114,0.18)`)만 허용.

### 5.4 열린 책 (open book) — 섹션 장식·논총/스텝 보조

```svg
<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
  <path d="M24 12C19 7.5 12 6.5 5 8v28c7-1.5 14-.5 19 4 5-4.5 12-5.5 19-4V8c-7-1.5-14-.5-19 4Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
  <!-- 가운데 접힘 -->
  <path d="M24 12v28" stroke="currentColor" stroke-width="1.6"/>
  <!-- 본문 줄 (좌/우) -->
  <path d="M9 15c3.6-.6 7.4-.2 11 1.6M9 21.5c3.6-.6 7.4-.2 11 1.6M9 28c3.6-.6 7.4-.2 11 1.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
  <path d="M28 16.6c3.6-1.8 7.4-2.2 11-1.6M28 23.1c3.6-1.8 7.4-2.2 11-1.6M28 29.6c3.6-1.8 7.4-2.2 11-1.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
</svg>
```

- 배치: 스텝(01/02/03) 행 옆 보조, 논총 동의 웰(`#nontong-well`) 제목 옆, 푸터 책등과 함께.
- 텍스트 줄은 장식이므로 가짜 줄(3줄씩)로 충분하다. 실제 텍스트를 넣지 않는다.

### 5.5 식물 가지 (plant sprig) — 도장 보조·베일 해제 틴트

```svg
<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
  <!-- 줄기 -->
  <path d="M24 42C24 30 24 20 24 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  <!-- 잎 (좌) -->
  <path d="M24 20c-6-1-10-4.5-11-10 5.5.5 9.5 3.5 11 10Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
  <!-- 잎 (우) -->
  <path d="M24 15c6-1 10-4.5 11-10-5.5.5-9.5 3.5-11 10Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
  <!-- 잎 (상단) -->
  <path d="M24 11c-3-4-2.6-7.5 0-11 2.6 3.5 3 7 0 11Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
</svg>
```

- 배치: 해제 상태 배지 옆, 성공 메시지(`.status-message`) 앞 아이콘, "예시 글" 배지 보조.
- 색: `--color-sage`. 녹색은 포인트로만, 본문 텍스트 색으로 쓰지 않는다.

### 5.6 `<symbol>`로 한 번에 정의하기 (권장 구조)

`index.html`의 `<body>` 시작 직후에 숨긴 `<svg>` 정의 블록을 두고, 본문에서는 `<use>`로 참조한다. **주의:** `app.js`가 `innerHTML`로 동적 생성하는 영역(아젠다 상세, 마스터 목록 등)에서도 `<use href="#icon-cup">`을 쓰려면 정의 블록이 DOM에 남아 있어야 한다 — body 최상단 정의는 유지되므로 가능하지만, app.js 문자열에 SVG를 넣는 작업 자체는 후속 범위로 분리한다 (§8).

```html
<!-- 제안: body 최상단, 화면에 보이지 않는 아이콘 정의 (DOM 계약 무변경: 신규 블록 추가만) -->
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <defs>
    <symbol id="icon-cup" viewBox="0 0 48 48">…§5.1 내용…</symbol>
    <symbol id="icon-lamp" viewBox="0 0 48 48">…§5.2 내용…</symbol>
    <symbol id="icon-window" viewBox="0 0 120 160">…§5.3 내용…</symbol>
    <symbol id="icon-book" viewBox="0 0 48 48">…§5.4 내용…</symbol>
    <symbol id="icon-sprig" viewBox="0 0 48 48">…§5.5 내용…</symbol>
  </defs>
</svg>
```

사용 예:

```html
<svg class="icon-svg" aria-hidden="true" focusable="false"><use href="#icon-cup"></use></svg>
```

```css
.icon-svg { width: 1.25em; height: 1.25em; vertical-align: -0.2em; }
```

---

## 6. 접근성·모바일 노트

### 6.1 대비 (확인된 값은 §2.4 참조)

- 본문 텍스트 쌍(ink/ink-2/muted on paper, accent-ink on accent 버튼, error on paper)은 모두 AA(4.5:1) 이상으로 검증됨 (§2.4 표).
- **장식 전용 색 금지 목록:** `#E9B872`(lamp, 1.59:1), `#C9B18C`(rule, 1.81:1), `#E8D9BC`(paper-3), `--color-sage-soft` 배경 위 텍스트. 이 색들은 배경 틴트·글로우·헤어라인·워시테이프에만 쓰고, 그 위에 텍스트를 얹지 않는다.
- **비활성 버튼 주의:** `.btn:disabled { opacity: 0.55 }`(확인됨)는 현재 동작이다. 테라코타 배경에 흰 글자가 0.55로 옅어지면 대비가 크게 떨어진다. WCAG는 비활성 컨트롤을 명시적으로 면제하지만, 상태가 "왜 비활성인지"를 텍스트로 안내하는 기존 관행(예: 체험 버튼 설명문)은 유지한다. 본 디자인 범위에서는 opacity 값을 변경하지 않는다.
- **색만으로 구분 금지:** 성공(`.is-available`)·실패(`.is-taken`)·잠금/해제 상태는 이미 텍스트 문구로 구분된다. 도장 배지(§4.3)·Sage 성공 틴트는 보조일 뿐 텍스트를 대체하지 않는다.

### 6.2 375px 모바일 동작

- **히어로 아치창:** 760px 이하에서 숨긴다(§4.2 레시피의 미디어쿼리). 글로우 3개는 유지하되 크기를 줄인다(반경 축소). 타이틀 `clamp(2.5rem, 12vw, ...)`(확인됨: 기존 760px 미디어쿼리)은 유지.
- **아젠다 행 카드:** 기존 760px 단일 컬럼 전환(확인됨)을 유지한다. 카드 패딩은 `--space-lg`(2.5rem)가 375px에서 넓으므로 모바일에서 `--space-md`(1.5rem)로 줄인다. 도장 배지(후속)를 넣을 경우 375px에서는 크기를 56px로 줄이거나 숨긴다.
- **웰 카드 패딩:** `--space-lg` → 모바일에서 `--space-md`.
- **버튼:** 최소 높이 48px 유지(확인됨). `.btn--small` 40px는 현행이며, 터치 권장 44px보다 작다. 이번 범위에서는 변경하지 않되, 신규 버튼을 추가할 때는 48px 기본값을 쓴다. `white-space: nowrap`(확인됨)은 좁은 화면에서 버튼 텍스트 넘침을 일으킬 수 있어, 긴 라벨 버튼은 모바일 미디어쿼리에서 줄바꿈 허용으로 푸는 것을 고려한다(예: `.btn { white-space: normal; }` @375px). 단 기존 동작 변경이므로 PM 판단 사항으로 남긴다.
- **책등 스트립:** gradient 반복이라 너비 무관하게 이어진다. 높이 44px는 유지해도 375px에서 부담 없음.
- **폼 카드 패딩:** 모바일 `--space-md`. 입력 min-height 48px 유지.

```css
/* 제안: 760px 이하 카드 패딩 조정 (기존 미디어쿼리에 병합) */
@media (max-width: 760px) {
  .agenda-row { padding: var(--space-md); }
  .well, .veil-panel { padding: var(--space-md); }
  .colophon::before { height: 36px; }
}
```

### 6.3 `prefers-reduced-motion`

- 기존 전역 규칙(확인됨: `transition/animation-duration: 0.01ms` 강제, `scroll-behavior: auto`)은 그대로 유지한다.
- 이 디자인이 추가할 수 있는 유일한 움직임 후보는 커피컵 김의 미세한 떠오름인데, **1단계에서는 넣지 않는다.** 후속으로 넣더라도 `@media (prefers-reduced-motion: no-preference)` 안에만 키프레임을 넣고, reduced-motion에서는 정적 상태가 기본이 되도록 한다.
- 뷰 전환은 `hidden` 토글 + `window.scrollTo({behavior:"auto"})`(확인됨: app.js)로 즉시 전환되므로 모션 관련 변경 불필요.

### 6.4 기타 접근성

- 장식 SVG는 전부 `aria-hidden="true"` + `focusable="false"`. 가상요소 장식(`::before/::after`)은 스크린리더에 읽히지 않으므로 별도 조치 불필요.
- 포커스 링은 `outline: 3px solid var(--color-focus); outline-offset: 2px`(확인됨) 유지. 테라코타 포커스색 `#9A3F26`은 종이 위 6.29:1이라 가시성 우수.
- 종이 노이즈(`body::before`)를 전역 적용할 경우(§4.0-B) 텍스트 위에 얹히지 않도록 `z-index`와 포인터 이벤트를 검증한다. 기본 권장안은 섹션별 적용이며, 전역 적용 시에도 `mix-blend-mode: multiply` + 낮은 opacity(0.35)로 대비를 떨어뜨리지 않는다.

---

## 7. 구현 체크리스트 개요

구체적인 구현 순서(영향도 순 14단계), 추가/변경할 토큰·클래스 목록, 건드리면 안 되는 DOM 계약은 아래 §8에 정리되어 있다. 핵심만 먼저 요약한다: ① CSS 변수 값 교체만으로 테라코타 팔레트 전역 적용 → ② 폰트 스택 정리 → ③ 종이 바탕·히어로 글로우 → ④ 카드화(아젠다 행·웰·베일) → ⑤ 아치창·아이콘 SVG 장식 블록 추가 → ⑥ 푸터 책등 스트립 → ⑦ (후속) app.js 동적 배지/아이콘.

---

## 8. 구현 체크리스트 (영향도 순)

범례: **[CSS]** = `styles.css`만 수정 / **[HTML]** = `index.html` 장식 블록 추가(기존 요소 무변경) / **[JS후속]** = `app.js` 수정 필요(본 작업 범위 외, 후속 승인 후 진행).

### 8.1 순서 목록

| # | 작업 | 종류 | 대상 | 세부 |
|---|---|---|---|---|
| 1 | **팔레트 교체** — `:root` 변수 값을 §2.2 hex로 교체 + 신규 토큰(`--color-card`, `--color-muted-2`, `--color-sage`, `--color-sage-soft`, `--color-lamp`, `--color-wood`, `--color-wood-soft`, `--color-error`, `--color-error-soft`) 추가 | [CSS] | `:root` | 기존 변수명 그대로, 값만 교체. accent 보라→테라코타가 전역 반영됨(§2.3 주의). `--color-field: var(--color-accent)`는 그대로 둔다 |
| 2 | **타이포 정리** — `--font-display`/`--font-outlier`를 Noto Serif KR 스택으로 교체(§3.2 권장안). Grenze/Playfair `@font-face`는 추가하지 않음 | [CSS] | `:root` | 폴백이 실제 폰트가 되므로 제목 인상 크게 변함. PM이 화면 보고 확정 |
| 3 | **종이 바탕** — body 배경 그라데이션(§4.0-A) + `.fibre` 섹션 유지. 전역 노이즈는 섹션 적용 우선, 전역은 §4.0-B 주의사항 검증 후 결정 | [CSS] | `body`, `.fibre` | `.statement-band` 등 기존 fibre 사용처 유지 |
| 4 | **마스트헤드** — 이중 룰 + 목재 틴트(§4.1), 워드마크 이중 밑줄 플러러시 | [CSS] | `.masthead`, `.wordmark` | 못 장식은 선택 |
| 5 | **히어로** — 램프 글로우 배경(§4.2 C 레시피) + 타이틀 플러러시. 아치창은 #6과 함께 | [CSS] | `.hero`, `.hero__title` | |
| 6 | **아치창 SVG 배치** — §5.3 path를 인라인 `<svg>`로 `.hero__inner`에 장식 블록 추가 + `.hero__window` 스타일 + 760px 숨김 | [HTML] + [CSS] | `index.html` `.hero`, `styles.css` | 기존 요소·id 무변경 |
| 7 | **아이콘 정의 블록** — body 최상단에 §5.6 `<symbol>` 5종 추가, `.icon-svg` 클래스. 사용처는 #8~#11에서 점진 적용 | [HTML] + [CSS] | `index.html` body 상단, `styles.css` | |
| 8 | **아젠다 행 카드화** — 카드 배경·테두리·그림자·손그림 모서리 + 점선 리더(§4.3). 760px 패딩 조정(§6.2) | [CSS] | `.agenda-list`, `.agenda-row`, `.agenda-row__context` | 기존 border-top/bottom 구분선 제거(카드 보더로 대체). 도장 배지는 #12로 분리 |
| 9 | **웰/베일 카드화** — `.well`, `.veil-panel`, `.consent-well`에 카드 표면+워시테이프+커튼 질감(§4.4, §4.7). `--shadow-card`에 값 대입 | [CSS] | `.well`, `.veil-panel`, `.consent-well` | 워시테이프 겹침·`margin-top` 신규 부여 주의(§4.4) |
| 10 | **폼 카드(뷰 한정)** — `#view-signup .form`, `#view-login .form`에만 카드 표면(§4.4 권장안). 전역 `.form` 카드화는 베일 내 사색 폼과 겹치므로 적용하지 않음 | [CSS] | signup/login 뷰 폼 | 기존 `.form` 레이아웃 속성 유지 |
| 11 | **오류/성공 색 통일** — `.is-taken` 하드코딩 `#b91c1c` → `var(--color-error)`, `.is-available` → `var(--color-sage)`. 베일 오류 통지 틴트(§4.7) | [CSS] | `.nickname-check-result`, `.veil-panel .form-error` | |
| 12 | **푸터 책등 스트립** — §4.6 레시피. `::before` 수치(마진/절대배치)는 실제 레이아웃 보고 확정 | [CSS] (또는 [HTML] 장식 블록) | `.colophon` | 기존 콜로폰 텍스트 무변경 |
| 13 | **도장 배지·빈 상태 아이콘·베일 아이콘 동적 삽입** | **[JS후속]** | `app.js` `renderLandingStatuses()`, `renderAgendaDetail()` | §4.3 도장, §4.7 빈 상태, §5.1 베일 컵. 본 문서 범위 외 — 후속 작업으로 승인 필요 |
| 14 | **김 애니메이션 등 모션** | **[JS후속]** | — | 1단계에서 넣지 않음(§5.1, §6.3). 넣을 경우 reduced-motion 처리 필수 |

### 8.2 추가/변경할 클래스·토큰 요약

**신규 토큰 (`:root` 추가):** `--color-card`, `--color-muted-2`, `--color-sage`, `--color-sage-soft`, `--color-lamp`, `--color-lamp-soft`, `--color-wood`, `--color-wood-soft`, `--color-error`, `--color-error-soft`. (기존 `--shadow-card`는 값만 `none`→그림자로 변경.)

**값 교체 (기존 토큰):** `--color-paper` `#F7EFE0`, `--color-paper-2` `#F3E7CE`, `--color-paper-3` `#E8D9BC`, `--color-ink` `#2E211C`, `--color-ink-2` `#43302A`, `--color-muted` `#6B5844`, `--color-rule` `#C9B18C`, `--color-accent` `#A84E32`, `--color-accent-deep` `#8C3A22`, `--color-accent-soft` `#F3DCCB`, `--color-accent-ink` `#FFF6E6`, `--color-focus` `#9A3F26`, `--font-display`/`--font-outlier` → `"Noto Serif KR", ui-serif, Georgia, serif`.

**수정할 기존 클래스:** `.masthead`, `.wordmark`, `.hero`, `.hero__title`, `.agenda-list`, `.agenda-row`, `.agenda-row__context`, `.well`, `.consent-well`, `.veil-panel`, `.colophon`, `.nickname-check-result.is-taken` / `.is-available`, `#view-signup .form` / `#view-login .form` (뷰 셀렉터 신규).

**신규 클래스 (제안):** `.hero__window` (아치창 래퍼), `.icon-svg` (아이콘 크기), `.lamp-glow` (재사용 글로우, 선택), `.veil-window` (베일 닫힌 창 프레임, 마크업 추가 시), `.agenda-row__stamp` (후속 JS 작업용, CSS만 먼저 정의 가능).

### 8.3 건드리면 안 되는 것 (DOM 계약)

다음은 `app.js`가 의존하는 계약이므로 **디자인 적용 시에도 변경하지 않는다.**

| 계약 | 위치 | 이유 |
|---|---|---|
| 모든 `id` (`view-landing`, `view-agenda`, `view-signup`, `view-login`, `view-profile`, `landing-title`, `hero-cta`, `hero-note`, `pricing-trial-btn`, `agenda-detail`, `agenda-detail-title`, `signup-*`, `login-*`, `nav-user`, `login-nav-btn`, `master-well`, `master-members`, `my-*`, `trial-*`, `nontong-*`, `withdraw-*` 등) | `index.html` + app.js `$(...)` 참조 | 뷰 전환·폼 바인딩·상태 렌더링이 id로 동작 |
| `data-show-view`, `data-scroll-to`, `data-open-agenda`, `data-status-for`, `data-label-for`, `data-report-post`, `data-report-reply`, `data-reply-form`, `data-reply-area`, `data-post-id`, `data-member-id`, `data-master-*`, `data-membership-hours`, `data-master-newpw` | `index.html` + app.js 동적 생성 문자열 | 이벤트 위임·행 상태 갱신·응답 연결의 핵심 |
| 뷰 구조: `.view` 섹션 5개(`hidden` 토글), `#view-*` id 규칙, `showView()`의 `["landing","agenda","signup","login","profile"]` | `index.html`, `app.js` | 화면 전환 로직 |
| `.opened`/`.opens` 섹션 타이틀 구조 (`aria-labelledby`, `tabindex="-1"` 포커스 대상 제목) | `index.html` | 접근성: 뷰 전환 시 제목 포커스 이동(app.js `showView`) |
| 폼 구조: `novalidate`, `aria-describedby` 연결, 오류 `<p role="alert">`, 상태 `<p role="status" aria-live="polite">` | `index.html` | 검증·스크린리더 안내 계약 |
| 동적 생성 클래스명: `.veil-panel`, `.veil-panel__title/__text`, `.forum-post`, `.my-post`, `.post-meta`, `.post-body`, `.example-badge`, `.reply-list/.reply-item/.reply-form`, `.report-confirm`, `.report-reason-select`, `.master-member*`, `.nav-user__label/__membership` | `app.js` 문자열 | CSS가 이 클래스들을 스타일링하므로 **클래스명은 그대로 두고 스타일만 바꾼다.** 신규 클래스 추가가 필요하면 app.js 문자열도 함께 바꿔야 하므로 후속 작업(#13)으로 분리함 |
| `styles.css`의 `@font-face` 블록 (Pretendard/Noto Serif KR 서브셋), 폰트 파일 | `styles.css`, `fonts/` | 셀프호스트 계약. Grenze/Playfair `@font-face` 추가는 별도 결정(§3.2) |

**허용 범위 확인:** 이 문서의 [HTML] 항목(#6, #7)은 **기존 요소를 수정하지 않고 장식 블록(`aria-hidden` SVG 래퍼)을 추가**하는 것이며, id/`data-*`/구조를 건드리지 않는다. [CSS] 항목은 전부 기존 클래스 스타일 변경 또는 신규 장식 클래스 추가다. [JS후속] 항목은 app.js를 건드리므로 본 문서의 구현 범위에 포함하지 않는다.

---

## 9. 확인·검증 기록

- `index.html` 전수 읽음: 뷰 5개(landing/agenda/signup/login/profile), 마스트헤드, 히어로, 아젠다 행 3개(part1~3), statement-band, steps, pricing ledger, 각 폼·웰·마스터 웰 구조 확인.
- `styles.css` 전수 읽음: `@font-face`(Pretendard Variable 8서브셋 + Noto Serif KR 400/600/900 각 8서브셋+라틴), `:root` 토큰, 전 클래스 규칙, 760px 미디어쿼리, reduced-motion 블록 확인.
- **폰트 발견 사항 확정:** `Grenze Gotisch`/`Playfair Display`는 `:root` 변수에만 있고 `@font-face` 없음 (grep 확인: `styles.css` 305, 307행의 변수 선언만 존재, `@font-face` 내 `font-family`는 Pretendard Variable과 Noto Serif KR뿐). 파일은 `fonts/`에 있으나 로드되지 않음 → §3.2로 문서화.
- `app.js` 주요부 읽음: `showView()` 뷰 전환, `renderLandingStatuses()` 행 상태 갱신, `renderAgendaDetail()` 베일/공론장 렌더링, `renderPostArticle()` 동적 마크업, `bindNicknameCheck()` 성공/실패 문구, `loadMasterMembers()` 마스터 목록 생성 문자열 — DOM 계약(§8.3)의 근거.
- 대비율 직접 계산(WCAG 상대휘도): §2.4 표의 12개 쌍 전부 계산해 AA/AAA/장식전용 판정.
- **수정하지 않은 파일:** `index.html`, `styles.css`, `app.js` (이 문서 작성 외 코드 변경 없음).

---

## 10. 미결정 사항 (PM 결정 필요)

1. **Grenze/Playfair 살리기 vs Noto Serif KR 정리** — 권장안은 정리(§3.2). 살리려면 `@font-face` 추가 + 한글 폴백 인지 필요.
2. **종이 노이즈 전역 적용 여부** — 섹션별(기본 권장) vs body 전역(§4.0-B 검증 후).
3. **아젠다 행 카드화의 기본/hover 상태** — hover 강조(테두리 진하게) 추가 여부. 현재 레시피는 정적 카드만 정의.
4. **도장 배지·빈 상태 아이콘 등 [JS후속] 항목 승인 여부** (§8 #13). 승인 시 app.js 문자열 수정이 동반됨.
5. **버튼 nowrap 모바일 풀기** (§6.2) — 기존 동작 변경이라 별도 판단.
