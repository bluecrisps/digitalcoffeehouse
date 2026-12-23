# 셀프호스팅 폰트 (woff2 전용)

이 폴더의 모든 폰트는 원본 배포처에서 직접 받아 온 **woff2** 파일이며,
SIL Open Font License 1.1(OFL) 하에 상업적 사용·재배포가 허용됩니다.
`styles.css`의 `@font-face`가 `font-display: swap`으로 로컬 참조합니다.
런타임에 Google Fonts(`fonts.googleapis.com` / `fonts.gstatic.com`) 접속은 없습니다.

| 파일 | 폰트 / 가중치 | 원본 URL (직접 다운로드) | 라이선스 근거 |
|---|---|---|---|
| `pretendard-variable.woff2` | Pretendard Variable (가변 45–930) | https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/woff2/PretendardVariable.woff2 | OFL 1.1 — https://github.com/orioncactus/pretendard (LICENSE: "licensed under the SIL Open Font License, Version 1.1", Reserved Font Name: Pretendard) |
| `noto-serif-kr-400.woff2` | Noto Serif KR Regular (한글 포함 전체 서브셋) | https://cdn.jsdelivr.net/fontsource/fonts/noto-serif-kr@5.3.2/korean-400-normal.woff2 | OFL 1.1 — https://github.com/google/fonts/tree/main/ofl/notoserifkr (`license: "OFL"`) |
| `noto-serif-kr-600.woff2` | Noto Serif KR SemiBold (한글 포함 전체 서브셋) | https://cdn.jsdelivr.net/fontsource/fonts/noto-serif-kr@5.3.2/korean-600-normal.woff2 | OFL 1.1 — 위와 동일 |
| `noto-serif-kr-900.woff2` | Noto Serif KR Black (한글 포함 전체 서브셋) | https://cdn.jsdelivr.net/fontsource/fonts/noto-serif-kr@5.3.2/korean-900-normal.woff2 | OFL 1.1 — 위와 동일 |
| `noto-serif-kr-latin-400.woff2` | Noto Serif KR Regular (latin 서브셋, `unicode-range` 제한) | https://cdn.jsdelivr.net/fontsource/fonts/noto-serif-kr@5.3.2/latin-400-normal.woff2 | OFL 1.1 — 위와 동일 |
| `grenze-gotisch-600.woff2` | Grenze Gotisch SemiBold (latin) | https://cdn.jsdelivr.net/fontsource/fonts/grenze-gotisch@5.3.1/latin-600-normal.woff2 | OFL 1.1 — https://github.com/google/fonts/tree/main/ofl/grenzegotisch (`license: "OFL"`) |
| `playfair-display-400.woff2` | Playfair Display Regular (latin) | https://cdn.jsdelivr.net/fontsource/fonts/playfair-display@5.3.1/latin-400-normal.woff2 | OFL 1.1 — https://github.com/google/fonts/tree/main/ofl/playfairdisplay (`license: "OFL"`) |
| `playfair-display-600.woff2` | Playfair Display SemiBold (latin) | https://cdn.jsdelivr.net/fontsource/fonts/playfair-display@5.3.1/latin-600-normal.woff2 | OFL 1.1 — 위와 동일 |

## 선택 이유

- 본문(`--font-body`): Hanken Grotesk(라틴 전용)를 한글 가변 Pretendard로 교체.
  한글 문장·숫자·라틴을 한 파일로 커버하고, 400/500/600 무게를 가변 축으로 제공합니다.
- 국문 세리프 폴백(디스플레이·아웃라이어): Noto Serif KR 400/600/900 +
  라틴 400(`unicode-range`)를 유지해 Vellum/Editorial 톤을 살립니다.
- 영문 디스플레이(`--font-display`): Grenze Gotisch 600 유지.
  영문 워드마크·제목의 옛스러움을 그대로 두고, 한글 글자는 Noto Serif KR로 떨어집니다.
- 아웃라이어(`--font-outlier`): 기존 스택의 첫 폰트 "Grenze"는 실제로 로드된 적 없어
  Playfair Display(400/600)로 교체했습니다. 스테이트먼트 문구의 에디토리얼 톤 유지용입니다.

## 용량

Noto Serif KR 한글 파일은 폰트당 약 0.6–1.0MB라 전체 약 4.66MB입니다. 글리프를
줄이지 않았으므로(한글 11,172자 + 라틴/기호 포함) 임의 사용자 입력 글자도 깨지지 않습니다.
subset 축소는 하지 않았습니다. 용량 최적화가 필요하면 글리프 서브셋 대신
`unicode-range` 분할을 검토하세요 (레이아웃 깨짐 위험은 별도 검증 필요).

## 서빙 참고 (백엔드 담당)

서버 정적 허용 목록에 `/fonts/*.woff2`를 추가하고 `Content-Type: font/woff2`를 내려야
실제로 로드됩니다. 현재(DEV-FE-002 시점) 백엔드는 아직 미반영이므로,
폰트 실제 로딩은 백엔드 반영 후 통합 검증에서 확인합니다.
