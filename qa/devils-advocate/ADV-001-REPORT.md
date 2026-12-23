# ADV-001 — 악마변호사 적대적 검토 보고서 (Digital Coffeehouse MVP)

> 본 문서는 컴플라이언스 구현(DEV-CMP-001)에 대한 적대적 검토 결과다. **출시 승인(APPROVED)이 아니다.**
> 검증 기준일: 2026-12-11 (Asia/Seoul). 검토자는 구현 주장을 사실로 받아들이지 않고, 임시 DB·임시 포트로 서버를 직접 띄워 공격했다.

---

## 1. Task ID

ADV-001

## 2. 담당 Agent

악마변호사 (Devil's Advocate)

## 3. 작업 목적

DEV-CMP-001 컴플라이언스 구현의 주장(연령 게이트·탈퇴 익명화·논총 토글·관리자 숨김·신청 멱등성/레이트리밋·`npm test` 31/31 PASS)이 실제로 성립하는지를 적대적으로 검증한다. 연령 게이트 우회, 타인 데이터 파괴, 탈퇴 후 개인정보 잔존을 최우선으로 공격하고, 재현 가능한 결함과 추측을 분리한다.

## 4. 수행한 작업

### 4.1 정적 검토

- `server/server.js` 전수 정독: 연령 유틸리티(`parseBirthDate`/`ageOn`/`isAdult`/`meetsAgendaRestriction`), `handleRegister`, `handleAgendaDetail`, `handleCreateReflection/Reply/Report`, `handleWithdraw`, `handleCreateApplication`, `handleAdminHideReply`, 라우팅, `toPublicUser`, 스키마·인덱스.
- `app.js` 하이라이트: 가입 폼 검증, `ageRestrictionText`/`ageRestrictedStatusText`, `renderAgendaDetail`의 `age_restricted`, 탈퇴·논총 UI 바인딩, 신청 멱등성 키 발급.
- `index.html` 가입/프로필 섹션, `compliance/PRIVACY-POLICY-DRAFT.md`, `compliance/TERMS-DRAFT.md`, `compliance/RETENTION-POLICY.md`, `pm/STATUS.md` DEV-CMP-001 행, `server/smoke-test.mjs`의 신규 케이스(라인 546~780).

### 4.2 실행한 공격 (실서버, 임시 DB/포트, `server/data/coffeehouse.db` 미접근)

하네스 3종을 작성해 실행했다. 세 하네스 모두 종료 시 임시 DB·프로세스를 정리했다(`TEMP DB CLEANED` 확인).

| 하네스 | 포트 | 내용 |
|---|---|---|
| `qa/devils-advocate/adv-harness.mjs` | 3167 | A 생년월일 생략 가입, B 형태 공격 11종, C 만14 경계, D 성인 경계(2007-12-31/2008-01-01) 읽기·쓰기·대댓글·신고, E 윤일 순수함수+가입, F 탈퇴 파기·타인파괴·동반삭제, G 탈퇴 잔존(구쿠키·2기기·재가입·구자격 로그인), H 멱등성 충돌·열거·레이트리밋·XFF, I 관리자 숨김(설정실패 포함), J 무인증·논총·탈퇴 페이로드, K `/api/agendas` 노출 |
| `qa/devils-advocate/adv-harness2.mjs` | 3168 | R1/R2 탈퇴 재현(1차/2차), R4~R5 관리자 숨김 정상 재현, R6 윤일존재안함 재실행, R8 탈퇴 후 DB 직접 대조(읽기전용) |
| `qa/devils-advocate/adv-harness3.mjs` | 3169 | S1~S4 정상 탈퇴 1건으로 스키마 잔존 전수 대조, S5 레이트리밋 재시작 리셋, S6 `ADMIN_TOKEN` 미설정 서버 503 확인 |

### 4.3 `npm test` 재실행

```
PASS application guest without valid email rejected (400)
PASS static index served, internal files hidden (404)
PASS admin hide requires token and removes post from unlocked list
PASS register under 14 rejected (403) and invalid birthdate rejected (400)
PASS age gate: teen blocked from adult part1 (403), allowed in part2 (201)
PASS adult boundary: Dec 31 of cutoff year is adult, Jan 1 next year is minor
PASS signup boundary: allowed on 14th birthday, blocked until the day before
PASS logout then me returns user:null
PASS application idempotency: same key returns same application
PASS application rate limit: 6th+ request in a minute returns 429
PASS admin reply hide requires token and removes reply from list
PASS withdrawal: wrong password blocked, posts anonymized, chosen post destroyed, session invalidated
PASS nontong consent toggle updates public user
Smoke test: 31/31 passed
```

**주장 검증:** `npm test` 31/31 PASS는 **사실이다.** 그러나 아래 ADV-001-01처럼 스모크가 닿지 않는 결함이 실서버에서는 재현된다. "테스트 통과"와 "구현이 옳다"는 다르다.

## 5. 작업 결과 (공격 영역별 판정)

### 5.1 연령 게이트 우회 — 부분 DEFECT CONFIRMED (가입 단계), 판정 집행은 HELD

| 공격 | 결과 | 근거 |
|---|---|---|
| (a) 2008-01-01 출생자의 part1 제출/대댓글/신고 | **HELD** — 제출 403, 대댓글 403(베일사유), 신고 403(베일사유), part2는 201·열림 | D3~D7. 단 대댓글·신고 403은 연령검사가 아니라 베일검사(`findOwnReflection`)에서 먼저 걸린다. 연령검사는 그 다음이다 |
| (b) 생년월일 **미입력 가입** (필드 생략 / `null` / 빈 문자열) | **DEFECT CONFIRMED** — 셋 다 가입 **201**. 단, 그 계정은 part1/part2 어디에도 사색 제출 불가(403), 상세는 `reflection_required`로 영원히 잠김 | A1~A3, A1b~A1d. 가입은 풀리지만 연령 아젠다는 전부 막힌다 |
| (c) 미래/불량 생년월일 (2099, 2026-13-40, 2020-02-30, `2000-2-9`, 비숫자, 숫자형 20000101, boolean) | **HELD** — 전부 400. 앞뒤 공백은 허용(201, 의도된 trim으로 보임). `1900-01-01`(만 126세)은 201 — 상한 없음 | B1~B11 |
| (d) 윤일 2000-02-29 | **HELD(실측)** — 가입 201, part1 제출 201. 존재하지 않는 2019-02-29는 400 | E2, R6, R7. 순수함수상으로는 비윤년 2/28에 만 나이가 +1되지 않는다(아래 ADV-001-07) |
| (e) 만 14세 생일 당일/전날 가입 | **HELD** — 당일 2012-12-11 가입 201, 전날(내일 생일) 403 | C1, C2 |
| 타임존 오프바이원 (UTC 파싱 vs 로컬 `ageOn`) | **추정** — `parseBirthDate`는 UTC로 날짜 유효성만 확인하고 `{year,month,day}`를 반환하며, `ageOn`은 서버 로컬시간으로 비교한다. 날짜 자체가 틀어지지는 않으므로 현 구조로는 생일 경계가 UTC 때문에 밀리지 않는다. 다만 서버 TZ가 UTC가 아닌 환경에서 자정 전후 판정은 서버 로컬 자정에 맞물린다(법적 "생일" 해석과 서버 TZ 일치가 전제). 재현 안 됨 | 코드 검토(476~501행) |

핵심: **미입력으로 가입한 계정은 연령 게이트를 "통과"하지 않는다.** 집행부는 오히려 보수적으로 막는다. 결함은 통과가 아니라 **가입 계약 자체가 깨진 것**이다(아래 ADV-001-03).

### 5.2 성인 규칙(청소년보호법식 Jan-1) 로직·법적 비판

- **생년 비교는 구현된 규칙대로 정확하다.** `isAdult = birth.year <= currentYear-19`이며 2026년 2007-12-31생은 성인/2008-01-01생은 미성년으로 실측됐다(D1, D3). Jan-1 전환 자체는 상태가 없으므로 "성인이 되는 처리"가 누락될 수 없다.
- **미성년 시절 등록한 회원의 stale state 없음(추정→구조상 확인):** 제한 정보는 요청마다 생년월일과 현재 연도로 재계산되며 캐시/플래그가 없다. `birth_date`만 있으면 Jan-1에 자동 해제된다. 단, `birth_date=NULL`인 **기존 계정·미입력 계정은 영원히 해제되지 않는다**(§5.1 b). 시드 사용자 4명도 `birth_date=NULL`이라 part1/part2 제출 불가 상태다(R8) — 시드 글이 part1에 있어도 시드 계정으로는 새 글을 쓸 수 없다.
- **`/api/agendas` 노출:** `minAge:19 + restriction:'adult' + adultEligibleBirthYear:2007`을 **미로그인**에게도 내려준다(K1). `minAge:19`는 "만 19세 이상"으로 읽히고 `adult` 규칙은 "19세가 되는 해의 1월 1일"이라, 프론트의 `ageRestrictionText`가 `restriction`을 먼저 봐서 문구는 안 깨지지만(K1, app.js 248~255), API만 보는 소비자는 모순을 본다. 개인정보 누출은 아니고 계약 혼란이다.
- **법적 타당성 자체는 본 검토 범위 밖(추정):** "청소년보호법식" 규칙이 실제 법률의 요구(연령확인 수준·표시 의무 등)와 일치하는지는 법률 자문이 필요하다. 코드가 규칙을 정확히 집행한다는 것과 규칙이 합법이라는 것은 별개다.

### 5.3 탈퇴 — DEFECT CONFIRMED (Critical 2건 + High 1건)

| 공격 | 결과 |
|---|---|
| 타인이 피해자 글 ID를 `destroyPostIds`에 넣어 탈퇴 | **HELD** — `destroyedPosts:0, destroyedReplies:0`, 피해자 글 생존(F2, F2b). 삭제 쿼리가 `id AND user_id`로 한정됨 |
| 피해자 본인이 자기 글 파기 시 **타인 대댓글 동반 삭제** | **DEFECT CONFIRMED** — 삭제 루프가 소유자 확인 **이전에** `DELETE FROM replies WHERE post_id=?`를 무조건 실행한다(1567~1569행). F3에서 공격자의 대댓글이 사라졌다(`attackerReplyPresent:false`). 코드상 주인 확인 후에만 지워야 하는데 순서가 반대다 |
| **두 번째 탈퇴자의 탈퇴** | **DEFECT CONFIRMED (Critical)** — 첫 탈퇴자는 200, 두 번째는 **500**. 원인: 전원 닉네임이 `탈퇴한 회원`으로 덮이는데 `idx_users_nickname_unique` UNIQUE 인덱스와 충돌(R3 스택: `UNIQUE constraint failed: users.nickname at handleWithdraw server.js:1578`). 트랜잭션 롤백으로 계정·글·세션이 전부 원상복귀된다(R8의 두번째탈퇴자 행이 그대로 남음) |
| 500 이후 잔존(구쿠키·재가입·구자격 로그인) | **DEFECT CONFIRMED** — 탈퇴가 실패했으므로 전부 원복: 구쿠키 유효(G3), 2기기 세션 유효(G4), 구자격 로그인 **200**(G6), 동일 이메일+닉네임 재가입 400 거부(G7), 보존글 표시명이 실명 닉네임(G8b). **탈퇴 실패 = 개인정보 삭제 실패**다 |
| 정상 탈퇴 1건(첫 탈퇴) 후 잔존 DB 대조 | email/nickname/password/birthDate 세션은 정리됨(S3e 401, S3f 재가입 201, 세션 0건 S4c). **단 아래 잔존이 남는다:** `applications.email`+`user_id`+`applied_at`(S4e, S4b), `reports.reporter_id`+`reason`(S4f), `nickname_history` 구닉네임 2건(S4d), `events.user_id`+닉네임변경 detail의 구닉네임(S4g), 탈퇴행의 `trial_started_at/terms_consented_at/created_at`(S4b) |

### 5.4 모의 신청 남용 — DEFECT CONFIRMED (키 소유권 없음)

| 공격 | 결과 |
|---|---|
| 사용자 B가 사용자 A의 멱등성 키 재사용 | **DEFECT CONFIRMED** — B의 다른 이메일로도 A의 application id 반환 + `idempotentReplay:true`(H2, H4 헤더/본문 교차, H7 128자 절단 충돌, 재시작 후에도 S5c). 키 ↔ 이메일/IP/주인 연결이 전혀 없다 |
| 레이트리밋 대소문자 우회 | **HELD** — 이메일을 소문자 정규화해 429(H9) |
| `X-Forwarded-For` 스푸핑 | **HELD** — 서버가 `req.socket.remoteAddress`만 보고 XFF를 무시한다(H10). 단, **프록시 뒤 배포 시 전원이 프록시 IP로 뭉쳐 IP 상한 5/min이 전역 잠금이 된다**(추정) |
| 재시작 시 리밋 리셋 | **DEFECT CONFIRMED(추정 아님, 실측)** — 5회 후 재시작하면 동일 이메일이 다시 201(S5b). 메모리 Map이라 재시작·다중 인스턴스에서 무력화 |
| 빈/공백/초대형 키 | 공백·빈 키는 키 없음으로 처리(H5, H6). 5000자 키는 128자로 절단돼 앞부분만 같은 다른 키와 충돌(H7) |

추가 관찰: 멱등성 재전송은 **레이트 카운터에 포함되지 않고**(`checkApplicationRateLimit` 이전에 반환), **존재 확인만으로 타인 신청 id를 열거**할 수 있다. application id 자체는 민감정보가 아니므로 열거의 직접 피해는 낮으나, "내 신청이 접수됐다"는 거짓 성공을 만들 수 있다.

### 5.5 관리자 대댓글 숨김 — HELD (단, 설정 실패 1건은 하네스 문제였음을 확인)

| 공격 | 결과 |
|---|---|
| 토큰 없음/오토큰/빈 토큰 | 전부 **401**(I1~I3, R5a, R5b, R5f). 빈 토큰이 설정값과 우연히 일치하는 경로는 없음(`safeEqualString` 길이검사 후 `timingSafeEqual`) |
| 정상 토큰 숨김 → 목록에서 제거 | **HELD** — 숨김 후 목록에 없음(R5g), 숨긴 댓글 신고 시 404(R5h), 본인 댓글도 404(R5i) |
| 이미 숨긴 댓글 재숨김 | 404가 아닌 **200 `{hidden:true}`** 반환(R5d). `COALESCE(hidden_at, now)`라 멱폭적이라 무해하나, "이미 숨김"과 "방금 숨김"을 구분 못 한다 |
| 없는 댓글 숨김 | 404(R5e) |
| `ADMIN_TOKEN` 미설정 시 | **503**(S6). 의도된 동작. 단 `.env.example`은 `ADMIN_TOKEN=` 빈 값 예시를 주며, 로더가 빈 값을 환경값으로 넣으면 서버는 503으로 동작한다(안전한 실패) |
| 타이밍 공격 | **추정** — `safeEqualString`은 길이가 다르면 즉시 false라 길이 정보는 노출되나, 토큰 길이는 비밀값이 아니다. 실측 불가 사유로 추정 표기 |

1라운드 I0의 404는 하네스 작성 오류(작성자 본인 글에 답글)였으며, 2라운드(R4b)에서 정상 경로를 재현해 **201·숨김·404 신고**를 확인했다. 본 항목은 결함이 아니다.

### 5.6 프론트 정직성 — UI가 서버보다 앞서 나감 (DEFECT CONFIRMED, 문구 불일치)

- **연령 제한 안내가 서버 실제 동작과 다르다.** 미성년(part1) 상세는 `reason:"reflection_required"`가 오고 `age_restricted`는 **오지 않는다**(D7). 프론트는 `reason==="age_restricted"`일 때만 제한 패널을 그리고, 그 외에는 "사색을 적으면 열린다"는 베일 폼을 그린다(app.js 515~557). 서버는 제출 시점에 403을 주므로, 미성년 사용자가 **"열린다"는 안내를 보고 글을 쓴 뒤에야 거부**당한다. UI의 "차단됨" 문구와 서버의 "제출 시 차단"이 어긋난다.
- **논총 동의 표시가 항상 비어 있다(계약 불일치).** `toPublicUser`(429~437행)는 `nontongConsent`를 내려주지 않는데, 프론트 `loadNontongConsentState`는 `currentUser.nontongConsent`를 읽는다(app.js 1212, 1220). 서버는 값을 저장하지만 **읽는 경로가 없다.** 결과: 동의한 사용자도 새로고침하면 "동의하지 않은 상태"로 표시되고, 저장 버튼을 누르면 그 값으로 덮어쓴다. **철회 UI가 존재하는 것처럼 보이지만 실제로는 동의 상태를 보여주지 못한다.**
- **가입 폼은 생년월일을 필수로 강제한다**(index.html `required`, app.js 1052). 그래서 정상 UI 경로로는 §5.1(b)의 미입력 가입이 안 된다. 결함은 UI가 아니라 **API 계약**이다(직접 API 호출자만 도달).
- **탈퇴 안내 문구와 실제:** "체크한 글은 삭제되고 나머지는 익명으로 보존" — 첫 탈퇴자까지는 참이나, 두 번째 탈퇴자부터는 500 에러 페이지가 뜬다. 사용자에게 백엔드 에러 문구(`서버 오류가 발생했습니다.`)만 노출된다.
- **문서와 구현의 어긋남(컴플라이언스 문서):**
  - `PRIVACY-POLICY-DRAFT.md:61` "회원 탈퇴 | 탈퇴 API/UI 없음 | [결정·미구현]", `:62` "논총 동의 철회 … 미구현", `:25` "철회 경로 없음"
  - `TERMS-DRAFT.md:38` "**대댓글 숨김 API는 없고**", `:43~45` 탈퇴 전부 **[결정·미구현]**, `:19` 생년월일 수집 **[결정·미구현]**
  - `RETENTION-POLICY.md` §3도 "[결정·미구현 — 구현 시 본 절로 확정]"
  - 즉 **문서는 구현이 존재하지 않는다고 말하고, 코드는 존재한다고 말한다.** 문서가 [사실] 표기 규칙을 자처하므로, 이 괴리는 문서 결함이다(구현이 아니라 문서가 뒤처짐). 단, 아래 ADV-001-01 때문에 "구현 완료"로 갱신하면 그것도 거짓이 된다. **문서 갱신은 결함 수정 이후에.**

### 5.7 신규 엔드포인트 일반 적대 — 대체로 HELD

- 무인증: `/api/users/me/posts`·`withdraw`·`nontong-consent`·사색제출 전부 **401**(J1).
- 타인 행위: 논총 토글은 본인 행만 갱신, 탈퇴 파기는 본인 글만(§5.3), 탈퇴 비밀번호 검증은 정상(J4: 누락 401/오답 401), 말formed 파기 목록은 400(J5)이고 계정은 살아남는다(J5b).
- 논총 PATCH 페이로드 검증: 문자열 `"yes"` 400, 누락 400, 필드명 오타(`nontongConsent`)는 404(라우트 없음 — 정상).

## 6. 생성 및 수정한 파일

- 생성: `qa/devils-advocate/ADV-001-REPORT.md` (본 문서)
- 생성(QA 하네스, 프로덕션 코드 아님): `qa/devils-advocate/adv-harness.mjs`, `adv-harness2.mjs`, `adv-harness3.mjs`
- 수정: 없음. `server/server.js`, `app.js`, `index.html`, `styles.css`, 기존 문서는 일절 수정하지 않았다.

## 7. 검증 방법

- `npm test` 재실행(31/31 PASS 확인).
- 임시 서버 3대(포트 3167/3168/3169, 임시 `DATABASE_PATH`, `ADMIN_TOKEN` 설정/미설정 혼합)를 띄워 총 ~90개 HTTP 요청으로 공격했다. 각 하네스 종료 시 임시 DB 삭제·프로세스 종료 확인.
- 탈퇴 성공 1건에 대해서는 SQLite를 읽기전용으로 열어 전 테이블 잔존을 대조했다.
- 정적 대조: `toPublicUser` 응답 필드 vs 프론트 기대 필드, 문서 [사실] 표기 vs 코드.

## 8. 검증 결과 (핵심 증거)

- **탈퇴 2번째 500:** `Error: UNIQUE constraint failed: users.nickname at handleWithdraw (server.js:1578)` — 두 번째 탈퇴자는 계정·글·세션이 전부 그대로 남았고(R8), 구자격 로그인이 200(G6).
- **타인 대댓글 동반 삭제:** 피해자가 본인 글을 파기하자 공격자 대댓글이 함께 사라짐(`attackerReplyPresent:false`, F3b). 코드: 소유 확인 없이 `DELETE FROM replies WHERE post_id=?` 선행(1567~1569행).
- **생년월일 미입력 가입 201:** 필드 생략/null/빈문자열 모두 201(A1~A3). 단 그 계정의 파1/파2 제출은 403(A1b, A1c) — 통과가 아니라 계약 붕괴.
- **멱등성 키 무소유:** B가 A의 키로 A의 id 반환(H2/H4/H7/S5c). 키↔이메일/IP 연결 없음.
- **논총 상태 미노출:** `GET /api/auth/me` user 키 = `[id, email, nickname, trialStartedAt, nicknameChangedAt]` — `nontongConsent` 없음(J2). 프론트는 이 필드를 읽는다(app.js 1212).
- **재시작 레이트리밋 리셋:** 5회 초과 후 재시작 → 동일 이메일 201(S5b).
- **탈퇴 후 잔존(정상 탈퇴 시에도):** `applications.email` 원문 유지(S4e), `reports.reporter_id` 유지(S4f), `nickname_history` 구닉네임 보존(S4d), `events`의 `nickname_changed.detail`에 구닉네임(S4g), 탈퇴행 `applied_at/trial_started_at` 잔존(S4b). `events`의 신청 detail에 이메일은 **없었다**(S4h — 개선 확인).
- **HELD 확인:** 2008-01-01 part1 제출 403(D3), 만14 생일 당일 가입 201/전날 403(C1/C2), 관리자 토큰 없음·오토큰 401·미설정 503(R5a/S6), 무인증 신규 엔드포인트 401(J1), XFF 스푸핑 무효(H10).

## 9. 미완료 항목

- 브라우저 실사용 검증(프론트 렌더링·탈퇴 폼 클릭 흐름)은 본 검토 범위에서 실행하지 않았다. §5.6의 UI 결함은 코드 대조와 API 실측으로 확정했으나, 실제 브라우저 표시 여부는 별도 확인이 필요하다(QA).
- 다중 인스턴스/프록시 배포 환경에서의 레이트리밋·IP 키는 추정으로만 판정했다(배포 환경 미정).
- "청소년보호법식" 규칙의 법률 타당성은 코드 검토가 아니라 법률 자문 영역이라 판정하지 않았다.
- 1라운드 I-섹션의 설정 오류로 일부 관리자 케이스(I1~I9)는 2라운드(R5)에서 재실행해 확정했다. 하네스 1의 I 결과는 증거로 사용하지 않는다.

## 10. 발견한 문제

| ID | 심각도 | 재현 | 문제 | 수정 담당 |
|---|---|---|---|---|
| ADV-001-01 | **Critical** | 재현됨 | **두 번째 탈퇴부터 탈퇴가 500으로 실패한다.** 전원 닉네임 `탈퇴한 회원` + `idx_users_nickname_unique` UNIQUE 충돌. 롤백으로 계정·글·세션·비밀번호가 전부 원복되어 탈퇴권이 실효를 잃는다. 스모크는 탈퇴 1건만 검증해 놓쳤다 | 백엔드 |
| ADV-001-02 | **High** | 재현됨 | **본인 글 파기 시 타인 대댓글 동반 삭제.** 소유 확인 없이 `DELETE FROM replies WHERE post_id=?`를 먼저 실행(1567행). 사용자가 동의하지 않은 제3자의 콘텐츠가 소실된다. UI 문구 "체크한 글은 삭제"와도 어긋난다 | 백엔드 |
| ADV-001-03 | **High** | 재현됨 | **가입 시 생년월일 미입력을 허용한다.** 필드 생략/null/빈 문자열 모두 201(937행 조건이 세 값을 전부 통과시킨다). 그 계정은 도달 불가능한 상태(전 아젠다 403 + 영원한 베일)에 빠지고, "만 14세 생일부터 가입"이라는 PM 확정 계약이 API에서 강제되지 않는다. UI는 required로 막지만 API는 우회 가능 | 백엔드 (+컴플라이언스 계약 확정) |
| ADV-001-04 | **High** | 재현됨 | **탈퇴 후에도 신청·신고·이력 기록이 그대로 남는다.** `applications.email` 원문 + `user_id` + `applied_at`, `reports.reporter_id`+`reason`, `nickname_history` 구닉네임, `events.detail`의 구닉네임, 탈퇴행의 `trial_started_at` 등. "탈퇴 시 즉시 삭제/익명화"라는 문서·주장과 어긋난다. 공개 API로는 안 보이나 운영자·DB 유출 시 재식별 가능 | 백엔드 + 컴플라이언스 |
| ADV-001-05 | Medium | 재현됨 | **멱등성 키에 소유권이 없다.** 타인이 키만 알면 그 키가 가리키는 기존 신청 id를 반환받고(열거), 본인 신청이 접수된 것처럼 위장할 수 있다. 키 128자 절단으로 접두사 충돌도 생긴다 | 백엔드 |
| ADV-001-06 | Medium | 재현됨 | **논총 동의 읽기 경로가 없다.** `toPublicUser`가 `nontongConsent`를 내려주지 않아 프로필 토글이 항상 미동의로 표시되고, 저장 시 그 값으로 덮어쓴다. 철회/재동의 UI는 존재하지만 상태 표시는 거짓이다 | 백엔드 + 프론트 |
| ADV-001-07 | Medium | 재현됨(순수함수) | **연령 제한 안내가 실제 차단 시점과 어긋난다.** 미성년은 `age_restricted`가 아닌 `reflection_required`를 받아 베일 폼을 보고 글을 쓴 뒤 제출 시 403을 받는다(D7, app.js 515~557). "차단됨" 문구와 "제출 후 거부"가 불일치 | 백엔드 + 프론트 |
| ADV-001-08 | Medium | 재현됨 | **레이트리밋이 재시작·다중 인스턴스에서 무력화된다.** 메모리 Map이라 재시작 즉시 리셋(S5b). 프록시 뒤에서는 IP 키가 전역 잠금이 될 수 있음(추정) | 백엔드 |
| ADV-001-09 | Low | 재현됨 | **컴플라이언스 문서가 구현 상태를 거짓으로 기술한다.** 처리방침·약관·보관정책이 "탈퇴 없음/대댓글 숨김 없음/생년월일 미수집"으로 남아 있다(§5.6 인용). 문서의 [사실] 표기 규칙과 자기모순. 단, ADV-001-01 수정 전에는 "구현됨"으로 바꿀 수도 없다 | 컴플라이언스 |
| ADV-001-10 | Low | 추정 | **윤일생의 만 나이 판정:** 비윤년 2/28에 +1이 안 돼 3/1에 성립한다(E1). 한국 관행(생일 당일)과 대체로 맞으나, 가입일·성인 전환일의 하루 차이 가능성을 법률 확정 시 확인할 것 | 컴플라이언스 |
| ADV-001-11 | Low | 추정 | **서버 TZ 전제:** `ageOn`이 서버 로컬시간 기준이라 TZ=UTC 배포 시 자정 경계가 한국 생일과 어긋날 수 있다. 현 구조에서 날짜 자체는 틀어지지 않으므로 심각도는 낮다 | 백엔드 |
| ADV-001-12 | Low | 재현됨 | `/api/agendas`가 미로그인에게 `minAge:19`와 `restriction:'adult'`를 함께 내려줘 API 소비자에게 모순 신호를 준다(K1). 프론트는 `restriction` 우선이라 화면은 안 깨지나 계약이 혼란스럽다 | 백엔드 |

심각도 상향 사유: ADV-001-01(탈퇴 불가=개인정보 삭제 실패)은 개인정보자기결정권 침해에 직결되므로 Critical. ADV-001-02(타인 콘텐츠 무단 삭제)와 ADV-001-04(탈퇴 후 식별정보 잔존)는 High. 연령 게이트 자체는 집행이 보수적이라 우회는 없었으나, 가입 계약 붕괴(03)는 High로 둔다 — 통과가 아니라 영구 잠금 계정을 만든다는 점에서 오히려 나쁘다.

제안하는 수정 방향(판단·구현 아님, PM 트리아지용):

- 01: 탈퇴 닉네임을 `탈퇴한 회원-{userId}` 등으로 유일하게 만들거나 인덱스를 탈퇴행을 제외하도록 조정. 스모크에 탈퇴 2연속 케이스 추가.
- 02: 파기 시 소유자 확인된 글에 대해서만 해당 글의 대댓글을 정리하고, 소유가 아니면 건드리지 않는다. 동반 삭제가 의도라면 UI·문구에 명시.
- 03: 가입 시 `birthDate` 필수화(누락/null/빈문자열 400). 기존 NULL 계정의 처리(재확인 유도 등)는 PM 결정 필요.
- 04: 탈퇴 트랜잭션에서 `applications.email` 익명화·`reports.reporter_id` 익명화·`nickname_history` 익명화/삭제·`events`의 구닉네임 제거·탈퇴행 잔여 시각 null 처리를 포함할지 컴플라이언스와 확정.
- 05: 멱등성 조회를 `(key, email)` 또는 `(key, userId)` 단위로 한정. 절단 길이는 충돌을 만들지 않도록.
- 06: `toPublicUser`에 `nontongConsent` 포함.
- 07: 상세 응답에서 연령 미달 시 `reflection_required`보다 `age_restricted`를 우선하거나, 프론트가 `minAge/restriction`로 폼을 막도록. 단, "본인 사색이 있어도 목록을 주지 않는다"는 현 집행은 유지.
- 08: 실제 PG/배포 전 DB 기반 또는 공유 저장소 레이트리밋으로 교체. MVP 단계에서는 "재시작 시 리셋됨"을 문서에 명시.
- 09: 결함 01~08 수정 후 문서를 실제 상태로 갱신. 그 전에는 갱신 금지.
- 12: `minAge:19`를 `adult` 규칙과 함께 줄 경우 어긋남을 해소하거나 `minAge` 의미를 문서화.

## 11. 다른 Agent에게 필요한 후속 작업

- **백엔드:** ADV-001-01, 02, 03, 05, 06(서버측), 08, 12 수정 + 스모크에 (탈퇴 2연속 / 탈퇴 후 잔존 DB 검사 / 생년월일 누락 400 / 타인 글 파기 시 타인댓글 보존) 케이스 추가.
- **프론트:** ADV-001-07(age_restricted 표시 시점), 06(토글 상태 표시)의 UI 정합성. 브라우저 실검증(FUNNEL·REFRESH 포함)은 QA로.
- **컴플라이언스:** ADV-001-09(문서 갱신 시점·범위), 10(윤일 판정), 04의 익명화 범위 확정. 법률전문가 검토 전제 유지.
- **QA:** 본 보고서의 재현 절차로 수정 후 재검증. 특히 탈퇴 2연속과 DB 잔존은 스모크 확장 없이 통과로 치지 말 것.

## 12. 추가 의사결정 및 승인 필요사항

1. **생년월일 미입력 기존 계정 처리:** 필수화 이후 NULL 계정을 (a) 강제 재확인, (b) 영구 잠금 유지, (c) 탈퇴 유도 중 무엇으로 할지 PM 결정 필요.
2. **본인 글 파기 시 타인 대댓글:** 동반 삭제가 정책인지, 보존인지 PM 결정 필요. 현 UI 문구는 "체크한 글"만 삭제된다고 말하므로 동반 삭제가 정책이라면 문구 변경이 선행되어야 한다.
3. **탈퇴 후 잔존 기록의 보관 범위:** `applications/reports/events/nickname_history`를 탈퇴 시 지울지, 익명화해 보관할지(보관 기간 포함) 컴플라이언스 확정 필요.
4. **성인 규칙의 법률 타당성:** "청소년보호법식 Jan-1"이 실제 법령·가이드라인과 부합하는지, 연령 확인 수준(자기확인으로 충분한지)은 법률전문가 확인 사항. 본 검토는 집행 정확성까지만 판정했다.
5. **레이트리밋 강도:** MVP 단계에서 메모리 방식 유지 + 문서 명시로 갈지, 배포 전 DB 기반으로 갈지 PM 결정.

---

## 부록. 판정 요약

| 영역 | 판정 |
|---|---|
| 연령 집행(part1/part2) | HELD (우회 없음). 가입 계약은 DEFECT(미입력 허용) |
| 성인 Jan-1 로직 | HELD (2026 경계 실측 정확). 법률 타당성은 미판정 |
| 탈퇴 | **DEFECT CONFIRMED** — 2번째부터 500 전면 실패 + 타인댓글 동반삭제 + 잔존정보 |
| 신청 멱등성 | **DEFECT CONFIRMED** — 키 무소유 열거/위장 |
| 신청 레이트리밋 | 부분 DEFECT — 재시작 리셋 실측. XFF/대소문자는 HELD |
| 관리자 숨김 | HELD |
| 신규 엔드포인트 무인증/타인행위 | HELD |
| 프론트·문서 정직성 | DEFECT CONFIRMED — 논총 상태 미표시, 연령 안내 시점 어긋남, 문서 stale |

**결론:** 연령 게이트의 집행 자체는 견고하다. 그러나 탈퇴 기능은 두 번째 사용자부터 깨지고, 가입 계약과 논총 표시, 멱등성 소유권은 주장이 성립하지 않는다. DEV-CMP-001을 "COMPLETED"로 두는 것은 이 결함들이 닫히기 전까지 정당화되지 않는다. 본 검토는 출시 승인이 아니다.
