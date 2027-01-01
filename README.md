# 디지털 커피하우스 MVP (서버 실행본)

18세기 커피하우스 정신을 디지털 공론장으로 복원한 플랫폼의 서버 기반 MVP입니다. Node.js 빌트인만으로 만든 서버가 회원, 사색, 대댓글, 신고, 신청을 처리하며, Blind Veil(베일) 규칙을 서버에서 강제합니다. 실제 결제와 카드정보 수집은 없습니다.

## 실행 방법

- 요구 사항: Node.js 22 이상(`engines.node >=22`)
- 외부 의존성이 없으므로 설치 단계는 없습니다. `npm install`이 필요하지 않습니다.
- 환경 파일 준비: `.env.example`을 복사해 `.env`를 만들고 값을 채웁니다. 설정하지 않아도 기본값으로 실행되며, `.env` 파일은 커밋 대상이 아닙니다.

```powershell
Copy-Item .env.example .env
```

- 서버 실행(둘 중 하나):

```powershell
npm start
# 또는
node server/server.js
```

- 기본 주소: <http://127.0.0.1:3000>
- 테스트:

```powershell
npm test
```

`npm test`는 `server/smoke-test.mjs`를 실행합니다.

### 환경변수

| 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 서버가 바인딩할 주소 |
| `PORT` | `3000` | 서버 포트 |
| `DATABASE_PATH` | `server/data/coffeehouse.db` | 데이터베이스 파일 경로(프로젝트 루트 기준 상대경로 또는 절대경로, `:memory:` 지원). 우선순위 `DATABASE_PATH`(1순위) → `DB_PATH`(2순위) → 기본값. |
| `DATA_ENCRYPTION_KEY` | 미설정 | 이메일·닉네임 암호화(AES-256-GCM)와 해시(HMAC-SHA256)에 쓰는 32바이트 키(hex 64자 또는 base64 32바이트). **운영에서는 고정된 값을 환경변수로 주입하는 것을 강력히 권장**합니다. 미설정 시 로컬 개발용으로 DB 옆 `coffeehouse.db.encryption-key` 파일의 키를 읽거나 새로 만듭니다. 이 키를 잃으면 암호화된 이메일·닉네임을 복호화할 수 없습니다. |
| `ADMIN_TOKEN` | 미설정 | 운영자 숨김 API용 토큰. 미설정 시 숨김 API는 `503`을 반환합니다. 강한 무작위 값을 사용하고 클라이언트 코드나 문서에 노출하지 마세요. |
| `COOKIE_SECURE` | 미설정 | `true`일 때만 세션 쿠키에 Secure 속성을 붙입니다. HTTPS 배포 시 반드시 `true`로 설정하세요. 로컬 HTTP 개발 시 미설정(기본값)으로 둡니다. |
| `MASTER_EMAIL` | 미설정 | 마스터 계정 이메일(소문자 정규화). 미설정 시 마스터 기능이 꺼집니다. 마스터는 로그인 세션으로 인증하며, `role='master'`·현재 `MASTER_EMAIL` 일치·`email_verified_at` 존재를 모두 만족해야 합니다. |
| `ALLOW_MASTER_SIGNUP` | 미설정(`false`) | `true`이고 `MASTER_EMAIL`과 같은 이메일로 가입할 때 **마스터 승격용 이메일 인증 토큰을 발급**합니다. 가입 시 `role`은 항상 `user`이며, 이메일 인증(`POST /api/auth/verify-email/confirm`)을 완료해야 `role='master'`가 됩니다. 마스터 계정을 인증한 뒤에는 끄세요. |
| `SMTP_HOST` / `SMTP_FROM` | 미설정 | 둘 다 있을 때만 비밀번호 재설정 메일과 마스터 이메일 인증 메일을 실제로 발송합니다. 없으면 발송하지 않고 인증은 대기 상태로 남습니다(비밀번호 재설정은 계정 존재 여부와 무관한 공통 안내만 반환). |
| `SMTP_PORT` | `587` | SMTP 포트 |
| `SMTP_SECURE` | 미설정(`false`) | `true`이거나 포트가 `465`이면 TLS로 바로 연결합니다. 아니고 서버가 STARTTLS를 지원하면 STARTTLS로 업그레이드합니다. |
| `SMTP_USER` / `SMTP_PASS` | 미설정 | SMTP 인증 정보 |
| `MAIL_FROM_NAME` | `디지털 커피하우스` | 발신자 표시 이름 |
| `PUBLIC_BASE_URL` | 미설정 | 비밀번호 재설정 링크(`/reset-password?token=...`)와 마스터 이메일 인증 링크(`/#verify-email=...`) 앞에 붙일 공개 주소. 미설정 시 상대 경로를 사용합니다. |
| `TRIAL_HASH_PEPPER` | 미설정 | 무료체험 반복 지급 방지용 이메일 HMAC 전용 pepper. 미설정 시 `DATA_ENCRYPTION_KEY`를 재사용합니다. 운영에서는 DB와 별도 보관을 권장합니다. |
| `TRIAL_HASH_RETENTION_DAYS` | `180` | 무료체험 해시(`trial_redemption_hashes`) 보관 기간(일). 1~730 범위로 보정합니다. |
| `CLEANUP_INTERVAL_MS` | `3600000`(1시간) | 만료 데이터 정리 배치 주기(ms). 1000 미만·잘못된 값은 기본값으로 동작합니다. 기동 시 1회는 주기와 무관하게 항상 실행합니다. |
| `NODE_ENV` | 미설정 | `production`이면 개발용 재설정·인증 링크 에코(`DEV_ECHO_RESET_LINK`)를 항상 끕니다. |
| `DEV_ECHO_RESET_LINK` | 미설정(`false`) | 개발/테스트 전용. `true`이고 `NODE_ENV`가 `production`이 아니면 비밀번호 재설정 링크와 이메일 인증 링크(`/#verify-email=...`)를 응답과 서버 로그에서 확인할 수 있습니다. 운영에서는 켜지 마세요. |

## 핵심 규칙

### Blind Veil은 서버가 지킨다

- 미가입자는 아젠다 제목과 발제질문까지만 볼 수 있습니다.
- 로그인했더라도 해당 아젠다에 내 사색을 제출하지 않은 회원은 베일이 닫혀 있습니다. 이 경우 서버는 본문·개수·통계·작성자를 반환하지 않으며, 글 목록 쿼리 자체를 실행하지 않습니다. 응답에는 발제질문과 해제 상태, 사유(`login_required` 또는 `reflection_required`)만 포함됩니다.
- 내 사색을 제출해 베일이 해제된 뒤에만 공론장 글을 열람할 수 있습니다.
- 노출 순서는 작성순 고정입니다. 좋아요·조회수·랭킹·통계 UI는 없습니다.

### 글자수 규칙

| 대상 | 규칙 |
| --- | --- |
| 사색 | 앞뒤 공백을 제외한(trim 후) 10자 이상 ~ 2,000자 이하입니다. 내부 공백은 포함해 셉니다. 아젠다당 1개만 제출할 수 있습니다. |
| 대댓글 | trim 후 2자 이상 ~ 1,000자 이하입니다. 베일이 해제된 뒤에만 선택적으로 작성할 수 있습니다. |

최종 검증은 서버가 담당합니다.

## 주요 API

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/api/health` | 서버 상태 확인 |
| POST | `/api/auth/register` | 회원가입. 이용약관 동의(`termsConsent===true`)와 개인정보 수집·이용 동의(`privacyConsent===true`)를 각각 필수로 받으며, 하나라도 빠지거나 `false`면 400입니다. 논총 2차활용 동의(`nontongConsent`)는 별도 선택 동의로 분리합니다. 동의 시각은 `terms_consented_at`·`privacy_consented_at`·`nontong_consented_at`에 기록합니다. 생년월일(`birthDate`, YYYY-MM-DD)은 필수이며, 만 14세가 되는 생일부터 가입을 허용합니다(누락 400, 그 전날까지 403). `role`은 항상 `user`이고, `MASTER_EMAIL`·`ALLOW_MASTER_SIGNUP` 조건을 만족하면 마스터 승격용 이메일 인증 토큰을 발급해 인증 메일을 보냅니다(응답의 `emailVerification.requested`·`sent`, SMTP 미설정이어도 가입은 성공하고 인증은 대기). |
| POST | `/api/auth/login` | 로그인. HttpOnly 세션 쿠키를 발급합니다. 같은 IP·이메일로 5회 실패하면 3시간 동안 잠깁니다(429). |
| POST | `/api/auth/logout` | 로그아웃 |
| GET | `/api/auth/me` | 현재 로그인 사용자 확인 |
| POST | `/api/auth/nickname/check` | 닉네임 중복 조회 |
| POST | `/api/auth/password-reset/request` | 비밀번호 재설정 링크 요청. 계정 존재 여부와 무관한 공통 안내를 반환합니다. 이메일 기준 시간당 3회·IP 기준 시간당 10회 제한(초과 시 429, 메모리 기반이라 재시작 시 초기화). |
| POST | `/api/auth/password-reset/confirm` | 재설정 토큰으로 새 비밀번호 설정. 해당 계정의 기존 세션을 모두 해제합니다. |
| POST | `/api/auth/verify-email/request` | 마스터 승격 인증 메일 재요청(로그인 필요, `MASTER_EMAIL` 계정만; 그 외 403, 이미 인증됨 409). 시간당 계정·IP 각 3회(초과 시 429, 메모리 기반). 새 토큰을 발급하며 이전 미사용 토큰은 무효화합니다. |
| POST | `/api/auth/verify-email/confirm` | 본문 `{ token }`(GET 쿼리 아님)으로 이메일 인증 토큰 확인. 30분 만료·1회용·실패 5회 시 무효화. 성공 시 한 트랜잭션에서 `used_at`·`users.email_verified_at` 기록 + `role='master'` 승격. |
| GET | `/api/master/members` | 마스터 전용 회원 목록(이메일·닉네임 포함) |
| PATCH | `/api/master/members/:userId/membership` | 마스터 전용 멤버십 상태·기간 조정 |
| POST | `/api/master/members/:userId/reset-password` | 마스터 전용 회원 비밀번호 리셋(마스터·탈퇴 계정 제외, 기존 세션 해제) |
| GET | `/api/master/agenda-proposals` | 마스터 전용 어젠다 제안 목록 |
| POST | `/api/master/agenda-proposals/:proposalId/review` | 마스터 전용 어젠다 제안 승인/거절 |
| GET | `/api/master/anthology/candidates` | 마스터 전용 논총 수록 후보 목록. 논총 2차활용에 동의(`nontong_consent=1`)한 작성자의 공개 글만 서버 쿼리에서 선별합니다(숨김 글·탈퇴 계정·시드 샘플 제외, 작성자 이메일 미포함). 동의를 철회하면 다음 조회부터 빠집니다. `limit`(기본 50·최대 200)·`offset` 페이지네이션을 지원하고 응답에 `total`·`limit`·`offset`·`hasMore`를 포함합니다(2027-01-02 PR #7). 논총 발행(PDF/ePub) 자체는 아직 없습니다. |
| GET | `/api/master/reports` | 마스터 전용 신고 목록(2027-01-02 PR #7). 쿼리 `status`(`received`/`hidden`/`dismissed`)·`reason`(정확히 일치) 필터, `limit`(기본 50·최대 200)·`offset`(기본 0). 대상 글·대댓글의 본문·작성자 닉네임·숨김 상태를 포함하고 **신고자 정보와 이메일은 반환하지 않습니다**. 조회할 때마다 `events`에 `master_reports_viewed` 감사 로그를 남깁니다. |
| POST | `/api/master/reports/:reportId/action` | 마스터 전용 신고 상태 전이·복원(2027-01-02 PR #7). 본문 `{action: "hide"|"dismiss"|"restore"}`. `hide`: `received`→`hidden` + 대상 숨김, `dismiss`: `received`→`dismissed`(대상 변경 없음), `restore`: `hidden`→`dismissed` + 숨김 해제. 같은 대상의 같은 상태 신고는 일괄 전이합니다. 전이 결과는 `events`에 `master_report_action`으로 남깁니다. 이미 처리된 상태와 맞지 않으면 409. |
| GET | `/api/master/metrics` | 마스터 전용 Phase T 핵심 지표 집계(2027-01-02 PR #7). `days`(기본 28·1~365) 창의 가입·아젠다 글·재참여·유료 전환 관심(무료체험 신청)·탈퇴·활동 회원 건수만 반환하며 이메일·IP·본문은 포함하지 않습니다. 조회 시 `master_metrics_viewed` 기록. |
| PATCH | `/api/users/me/nickname` | 닉네임 변경. 가입 후 7일 이내 1회 즉시 변경, 이후 마지막 변경 기준 30일 쿨다운. |
| PATCH | `/api/users/me/birth-date` | 생년월일이 없는 기존 계정의 1회 생년월일 입력(만 14세 이상). 이미 있으면 변경할 수 없습니다. |
| PATCH | `/api/users/me/nontong-consent` | 논총 2차활용 동의 철회/재동의(`{nontongConsent: boolean}`). |
| GET | `/api/users/me/posts` | 탈퇴 전 본인 사색·대댓글 목록. |
| GET | `/api/users/me/commented-agendas` | 본인이 대댓글을 단 아젠다 목록. |
| GET/POST | `/api/users/me/agenda-proposals` | 내 어젠다 제안 목록 조회 / 어젠다 제안(로그인 회원, 마스터 승인 시 게시). |
| POST | `/api/users/me/withdraw` | 회원 탈퇴. 비밀번호 확인 후 선택한 본인 글은 파기하고(타인 대댓글은 보존), 나머지는 익명(`탈퇴한 회원`)으로 보존합니다. 신청·신고·어젠다 제안(`agenda_proposals.proposer_id = NULL`)·닉네임 이력·이벤트·이메일 인증 토큰의 식별정보도 함께 익명화·정리합니다. |
| GET | `/api/agendas` | 아젠다 목록(제목·발제질문·`minAge`·`restriction`·`adultEligibleBirthYear`·`category`). |
| GET | `/api/agendas/:agendaKey` | 아젠다 상세. 베일 상태와 연령 제한에 따라 본문 반환 여부를 서버가 결정합니다(`age_restricted` 사유 포함). |
| POST | `/api/agendas/:agendaKey/reflections` | 내 사색 제출(아젠다당 1개). 성인 제한 아젠다(part1)는 한국 청소년보호법 기준으로 만 19세가 되는 해의 1월 1일부터 접근할 수 있습니다. |
| POST | `/api/posts/:postId/replies` | 대댓글 작성. 해제 후에만 허용합니다. |
| POST | `/api/reports` | 글·대댓글 신고 접수. 신고 수는 응답에 노출하지 않습니다. |
| POST | `/api/applications` | 무료체험 신청(로그인 필요). 신청 시점부터 168시간(1주) 체험을 부여하며 계정당 1회만 가능합니다. 카드정보를 받지 않습니다. `Idempotency-Key`는 로그인 사용자(userId) 단위로 스코프되며, IP·이메일 기준 분당 5회 제한을 적용합니다. (레이트리밋은 메모리 기준이라 서버 재시작 시 초기화됩니다 — 실배포 전 DB 기반으로 교체 예정) |
| PATCH | `/api/admin/posts/:postId/hide` | 운영자 사색 숨김. `X-Admin-Token` 헤더로 `ADMIN_TOKEN`을 검증합니다. |
| PATCH | `/api/admin/replies/:replyId/hide` | 운영자 대댓글 숨김. `X-Admin-Token` 헤더로 검증합니다. |

### 초안 법률 문서 페이지

- `GET /terms`, `GET /terms.html` → `compliance/public/terms-draft.md`(공개용 이용약관 초안)를 읽기용 HTML로 렌더링합니다.
- `GET /privacy`, `GET /privacy.html` → `compliance/public/privacy-draft.md`(공개용 개인정보처리방침 초안)를 읽기용 HTML로 렌더링합니다.
- 공개용 초안은 내부 경로·감사 ID·작업 표기를 뺀 문서이며, 원본 내부 초안(`compliance/TERMS-DRAFT.md`·`compliance/PRIVACY-POLICY-DRAFT.md`)은 그대로 보존합니다.
- 두 페이지 모두 상단에 **"초안 · 정식 공개 전 법률 검토 대기"** 배지를 표시하고, 검색엔진 노출을 막기 위해 `<meta name="robots" content="noindex, nofollow">`와 `X-Robots-Tag: noindex, nofollow` 응답 헤더를 붙입니다. 확정본이 아니며, 가입 화면의 `(초안 보기)` 링크가 이 경로를 엽니다.

### 마스터 역할과 관리자 숨김의 구분

- **마스터**: 세 조건을 모두 만족하는 계정입니다 — ① `role='master'` ② 현재 `MASTER_EMAIL`과 이메일 일치 ③ `email_verified_at` 존재(이메일 인증 완료). 가입 시 `role`은 항상 `user`이며, 가입만으로는 마스터가 되지 않습니다. 마스터는 로그인 세션으로 인증하고 회원 목록 조회, 멤버십 기간 조정, 회원 비밀번호 리셋(마스터 계정·탈퇴 계정 제외), 어젠다 제안 검토, 논총 수록 후보 조회, 신고 목록 조회·조치(숨김·기각·복원), Phase T 지표 조회를 할 수 있습니다. `MASTER_EMAIL`을 설정하지 않으면 마스터 기능은 꺼집니다. MY 화면의 `master-well`(마스터 계정에만 표시)에 **신고·임시조치 관리** 섹션과 **Phase T 지표** 요약이 들어 있습니다. **[사실]**
- **관리자 숨김 API**: 마스터와 별개로 `ADMIN_TOKEN`을 `X-Admin-Token` 헤더로 검증합니다. 미설정 시 `503`, 잘못된 토큰은 `401`입니다. 신고 접수 → 임시조치(숨김) → 통지·소명 → 복원/삭제 결정 → 기록 보관의 운영 절차는 `pm/MODERATION-RUNBOOK.md`(초안, 외부 법률 검토 대기)에 정리했습니다.

### 신고·모더레이션 관리 (마스터 전용, 2027-01-02 PR #7)

- **상태값**: `reports.status`는 SPEC 값을 그대로 씁니다 — `received`(접수) → `hidden`(임시조치=숨김) → `dismissed`(종결=기각·복원). `reports` 스키마는 바꾸지 않았고, 처리 시각·처리자·전이 결과는 `events`의 `master_report_action`에 남깁니다.
- **일괄 전이**: 같은 대상(`target_type`+`target_id`)의 신고는 하나의 사건으로 묶어, `hide`는 `received`→`hidden`, `dismiss`는 `received`→`dismissed`, `restore`는 `hidden`→`dismissed`로 같은 상태의 신고를 함께 전이합니다. 응답의 `affectedReports`가 전이된 신고 수입니다.
- **가드**: `hide`·`dismiss`는 그 신고가 `received`일 때만, `restore`는 `hidden`일 때만 허용(아니면 `409`). 대상이 없거나 `hidden_by='withdraw_destroy'`(탈퇴 파기 글)이면 `409`, 이미 숨김이 해제된 대상의 `restore`도 `409`입니다. 영구 삭제 확정(행 삭제·본문 비움)은 되돌릴 수 없어 API로 제공하지 않고 `pm/MODERATION-RUNBOOK.md` §4.3 수동 절차로 남깁니다.
- **개인정보·감사 로그**: 목록 응답은 신고자 id·닉네임·이메일과 작성자 이메일을 넣지 않습니다. 조회 시 `master_reports_viewed`(마스터 id, `count`·`total`·`limit`·`offset`·`status_filter`·`reason_filtered`), 조치 시 `master_report_action`(마스터 id, `{report_id, action, target_type, target_id, from_status, to_status, affected_reports}`)을 `events`에 남기며 본문·이메일은 넣지 않습니다.
- **화면**: MY 화면의 마스터 전용 영역(`#master-well`)에 신고·임시조치 관리 섹션(`#admin-reports`)을 추가했습니다. 상태/사유 필터, 이전·다음 페이지, 행별 숨김·기각·복원 버튼을 제공하고, 마스터가 아니면 서버가 401/403으로 막습니다.
- **남은 것**: 작성자·신고자 통지(자동 메일 없음), 이의신청 접수, 자동 분류·병합, 영구 삭제 확정은 아직 수동 절차입니다.

### Phase T 핵심 지표 로깅 (2027-01-02 PR #7)

- Phase T(4주 시험) 지표를 `events` 테이블에 최소 개인정보로 기록·집계합니다(이메일·IP·본문 미저장). **이미 있던 이벤트는 중복으로 새로 남기지 않고 그대로 재집계합니다.**
  - `agenda_post`(아젠다 글·대댓글) ← 기존 `reflection_created`·`reply_created` 이벤트 재집계
  - `preorder_interest`(유료 전환 관심) ← 기존 `application_received`(무료체험 신청 — 현재 MVP에서 유료 전환 관심을 보이는 실제 기능) 재집계. 별도 유료 사전신청 버튼은 아직 없습니다.
  - `revisit`(재참여) ← **새로 기록**: 가입 후 7일(168시간) 안, 가입일과 다른 날(KST)에 처음 돌아온 인증 요청을 사용자당 1회 기록합니다(세션 인증 시점 판정, `detail = {days_since_signup}`). 기존 `login` 이벤트는 재로그인만 남아 7일 세션 쿠키 재방문을 놓치기 때문입니다.
  - `signup`·`user_withdrawn` ← 기존 이벤트 재집계.
- `GET /api/master/metrics?days=28`가 위 이벤트를 `window`·`signup`·`agenda_post`·`revisit`·`preorder_interest`·`withdrawal`·`active_users`로 집계해 돌려줍니다(마스터 전용, `days` 기본 28·1~365 보정). 탈퇴 시 `events.user_id`가 NULL로 익명화되므로 distinct 사용자 수는 탈퇴자를 제외합니다.
- 주의: 지표 수치는 Phase T 운영 판단용이고, 좋아요·조회수·순위 같은 사회적 지표 UI에는 쓰지 않습니다.

### 논총 2차활용 동의자 서버 필터 (마스터 전용 후보 조회, 2027-01-01 PR #6)

- 논총 발행(PDF/ePub 제작·편집)은 아직 구현 전입니다. 발행 전 단계로, **논총에 실을 수 있는 글의 후보 목록**을 서버 쿼리(`q.anthologyCandidates`)에서 강제로 선별해 마스터에게만 내려줍니다(`GET /api/master/anthology/candidates`, 마스터 로그인 세션 필요 — 비로그인 401, 일반 회원 403).
- **포함 조건(서버 쿼리, [사실])**: ① 글 숨김 아님(`posts.hidden_at IS NULL`) ② 작성자가 논총 2차활용에 동의(`users.nontong_consent = 1`) ③ 작성자가 탈퇴하지 않음(`users.withdrawn_at IS NULL`) ④ 시드 샘플 글이 아님(`seed-user-*`·`seed-post-*` — 화면에 「예시 글」로 표시되는 예시 데이터). 작성순 고정.
- **동적 반영**: 필터는 별도 스냅샷 없이 요청 시점의 DB 상태를 읽습니다. 회원이 `PATCH /api/users/me/nontong-consent`로 동의를 철회(`false`)하면 다음 조회부터 바로 빠지고, 재동의하면 다시 포함됩니다. 운영자가 글을 숨기거나(`PATCH /api/admin/posts/:id/hide`) 작성자가 탈퇴하면 그 글은 후보에서 빠집니다(탈퇴 계정은 동의도 함께 해제됩니다).
- **응답 필드**: `postId`·`agendaKey`·`agendaTitle`·`body`·`authorNickname`(현재 닉네임)·`createdAt`·`nontongConsentedAt`. **작성자 이메일은 넣지 않습니다.** 조회할 때마다 `events`에 `anthology_candidates_viewed`(마스터 id, 건수만)가 기록됩니다.
- **페이지네이션**(2027-01-02 PR #7): `limit`(기본 50·최대 200)·`offset`(기본 0)을 지원하고 응답에 `total`·`limit`·`offset`·`hasMore`를 포함합니다(기존 호출은 `candidates`만 읽으면 하위 호환). 잘못된 숫자는 기본값으로, 범위 밖은 경계값으로 보정합니다. 열람 이벤트 `anthology_candidates_viewed`에는 `count`·`total`·`limit`·`offset`을 남깁니다. 동의 철회 이력(`nontong_consented_at`을 NULL로 지우는 현행) 보관 여부는 법무/PM 결정 전이라 스키마를 바꾸지 않았습니다.
- **현재 없는 것**: 논총 편집·발행·혜택, 발행 시점 닉네임 스냅샷 고정, 동의 이력 보관(철회 시 `nontong_consented_at`이 NULL로 지워지는 것은 현행 그대로), 후보 목록 화면(마스터 화면 없음 — API만).
- **주의**: 시드 샘플 글은 위 필터에서 제외되지만, 실배포 DB에 시드 사용자(`seed-user-1`~`3`, `nontong_consent=1`)가 남아 있는 문제(CMP-R10)는 별도다. 배포 전 시드 포함 여부는 `pm/DEPLOYMENT-RUNBOOK.md` §9 · `compliance/COMPLIANCE-REVIEW.md` CMP-R10 참조.

### 마스터 승격(이메일 인증)

- **배포 순서**: SMTP 설정 확인 → 외부 가입을 열기 전에 `MASTER_EMAIL` 계정 생성·이메일 인증(또는 SMTP 미설정 시 `server/promote-master.mjs` 수동 승격) → `ALLOW_MASTER_SIGNUP` 끄기 → 서비스 공개. 실제 SMTP 발송은 아직 실서버 미검증입니다. 자세한 절차와 체크리스트는 `pm/DEPLOYMENT-RUNBOOK.md` §2.4·§8에 있다.
- **가입 시**: `ALLOW_MASTER_SIGNUP=true`이고 정규화한 이메일이 `MASTER_EMAIL`과 같으면, 가입 직후 `email_verifications`에 `purpose='master_promotion'` 토큰을 발급하고(평문 토큰은 저장하지 않고 SHA-256 해시만) 인증 메일을 보냅니다. `role`은 여전히 `user`입니다. SMTP가 설정되지 않으면 가입은 성공하고 인증은 대기 상태로 남습니다(운영 응답·로그에 토큰을 남기지 않음).
- **메일 링크**: `PUBLIC_BASE_URL` + `/#verify-email=<토큰>`. 토큰은 URL 조각(해시)에만 있어 서버 요청·Referer·접근 로그에 남지 않습니다. 프론트(`app.js`)가 조각을 읽어 주소창에서 지운 뒤 `POST /api/auth/verify-email/confirm` 본문 `{ token }`으로 보냅니다.
- **확인**: 토큰 해시 조회 → 미사용·미만료(30분)·`attempts < 5`·`purpose='master_promotion'`·현재 `MASTER_EMAIL` 일치를 검증한 뒤, 한 트랜잭션에서 `email_verifications.used_at`, `users.email_verified_at`, `users.role='master'`를 기록합니다. 실패는 `attempts`를 1 늘리고 5회에 도달하면 토큰을 무효화합니다.
- **재요청**: `POST /api/auth/verify-email/request`(로그인한 `MASTER_EMAIL` 계정만). 시간당 계정·IP 각 3회 제한, 새 토큰을 발급하면 같은 계정·용도의 이전 미사용 토큰은 삭제되어 무효화됩니다. 인증이 끝난 계정은 409입니다.
- **no grandfathering(기존 마스터 예외 없음)**: `users.email_verified_at`은 기존 DB에 컬럼만 추가되고 값을 채우지 않습니다. 따라서 업그레이드 전에 `role='master'`였던 계정도 `email_verified_at IS NULL`이면 마스터 권한이 없으며, 이메일 인증을 다시 완료해야 합니다. MY 화면의 "마스터 이메일 인증" 영역에서 인증 메일을 다시 요청할 수 있습니다.
- **SMTP 미설정 시 운영자 수동 승격**: 인증 메일을 보낼 수 없으면 운영자가 다음 중 하나로 승격합니다(둘 다 `role='master'` + `email_verified_at=now`를 한 번에 기록).
  1. `node server/promote-master.mjs --email <MASTER_EMAIL>` — `MASTER_EMAIL`과 일치하는 계정만 대상(불일치·미존재·탈퇴 계정은 종료 코드 1), 대상 `user id`·현재 `role`·`email_verified_at`을 표시하고 `yes` 입력을 요구합니다(테스트·자동화는 `--yes`). DB 경로는 `DATABASE_PATH` → `DB_PATH` → `server/data/coffeehouse.db`, 키는 `DATA_ENCRYPTION_KEY` 또는 `<db>.encryption-key` 파일을 쓰며, 키가 없으면 새로 만들지 않고 실패합니다. 성공 시 미사용 인증 토큰을 정리하고 종료 코드 0.
  2. 직접 SQL(서버 중단 후 백업본에서 먼저 리허설): `UPDATE users SET role='master', email_verified_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id='<user id>';`
- **관련 스키마**: `email_verifications(token_hash PK, user_id FK, purpose, created_at, expires_at, used_at, attempts DEFAULT 0)`, `users.email_verified_at`.

### 비밀번호 재설정(SMTP)

- `POST /api/auth/password-reset/request`는 계정 존재 여부와 무관하게 같은 안내 문구를 반환합니다. 토큰은 30분 동안 유효하고 1회만 사용할 수 있습니다. 요청은 이메일 기준 시간당 3회·IP 기준 시간당 10회로 제한하고 초과 시 429를 반환합니다(이메일 폭탄 차단, 메모리 기반이라 재시작 시 초기화).
- `SMTP_HOST`와 `SMTP_FROM`이 모두 설정됐을 때만 메일을 발송합니다. 설정이 없으면 발송하지 않으며, 개발·테스트에서 `DEV_ECHO_RESET_LINK=true`(비운영 한정)일 때만 링크를 응답·로그로 확인할 수 있습니다.
- `POST /api/auth/password-reset/confirm`으로 비밀번호를 바꾸면 해당 계정의 기존 세션이 모두 해제됩니다.

## 구현 범위 (Must 9개, 서버 버전 기준)

| 항목 | 현재 상태 | 설명 |
| --- | --- | --- |
| M1 회원가입/로그인 1방식 + 논총 2차활용 별도 동의 | 구현 | 이메일 가입·로그인, 세션 쿠키 로그인 유지, 필수 약관 동의·필수 개인정보 수집·이용 동의·선택 논총 동의를 각각 분리해 받고, 가입 화면에서 약관·처리방침 초안(`/terms`·`/privacy`)을 연결합니다. 생년월일 수집 + 만 14세 이상 가입 제한, 프로필에서 논총 동의 철회/재동의를 제공합니다. |
| M2 아젠다 3파트 목록·진입, 미가입자 본문 차단+후킹 안내 | 구현 | 발제질문 전문 공개, 미가입자에게는 본문을 차단하고 가입을 안내합니다. 가입은 만 14세 생일부터 허용하고, 아젠다별 제한(part1 성인 전용·청소년보호법 기준, part2·part3 만 14세+)을 서버가 강제합니다. |
| M3 Blind Veil 서버 게이트 | 구현 | 해제 전에는 본문·개수·통계·작성자를 반환하지 않으며 서버가 이 규칙을 강제합니다. |
| M4 내 사색 제출(아젠다당 1개), 해제 상태 판정 | 구현 | trim 후 10자 이상 ~ 2,000자 이하(내부 공백 포함) 검증, 중복 제출 차단, 본인 사색 존재 여부로 해제 판정합니다. |
| M5 해제 후 공론장 열람(작성순, 숨김 글 제외) | 구현 | 작성순 고정 정렬, `hidden` 처리된 글은 목록에서 제외합니다. |
| M6 대댓글 선택 작성/열람 | 구현 | 해제 후에만 작성과 열람을 허용하며, 강제가 아닙니다. |
| M7 신고 버튼(해제된 글마다 실제 버튼), 신고 수 비공개 | 구현 | 해제된 글과 대댓글에 신고 버튼을 두고, 신고 수는 어떤 응답에도 노출하지 않습니다. |
| M8 운영자 숨김 | 구현 | 마스터 전용 신고·모더레이션 화면(MY의 신고·임시조치 관리 섹션)과 API(`GET /api/master/reports`, `POST /api/master/reports/:reportId/action`: 숨김·기각·복원)가 신고 처리·감사 로그를 담당합니다(2027-01-02 PR #7). `ADMIN_TOKEN` 헤더(`X-Admin-Token`) 기반 숨김 API(`PATCH /api/admin/posts/:postId/hide`, `PATCH /api/admin/replies/:replyId/hide`)도 유지합니다. 작성자 통지·자동 제재는 없습니다. |
| M9 모의 결제/신청 폼 | 부분 구현 | 모의 신청만 구현합니다. 로그인한 회원의 무료체험 신청(`POST /api/applications`)에 신청 시점부터 168시간(1주) 체험을 부여하며 계정당 1회만 허용합니다(탈퇴 후 같은 이메일 재가입의 재지급은 단기 해시 저장소로 차단). 다만 이메일 해시(`trial_redemption_hashes`)는 기본 180일(`TRIAL_HASH_RETENTION_DAYS`) 뒤 만료·삭제되므로 **180일이 지나면 같은 이메일로도 다시 무료체험을 받을 수 있습니다**. 실PG 결제와 카드정보 수집은 없습니다. 멱등성 키와 분당 5회 제한으로 중복·스팸을 차단합니다. |
| 정보주체 권리(탈퇴·동의 철회·정정) | 구현(초안 단계) | 탈퇴 API/UI: 본인 글 목록 표시 후 선택 파기, 나머지는 익명 보존. 닉네임 변경, 논총 동의 철회/재동의, 생년월일 1회 보정, 비밀번호 재설정을 제공합니다(이메일 변경은 없음). 개인정보처리방침·이용약관·보관·파기 정책은 `compliance/*-DRAFT.md` 초안 상태이며 법률전문가 검토가 필요합니다. 가입 화면은 초안 링크(`/terms`·`/privacy`, "초안 · 정식 공개 전 법률 검토 대기" 배지)만 연결하며, 확정본 게시·보관 기간 확정 등 공개 출시 전 필수 조치는 `compliance/COMPLIANCE-REVIEW.md` 참조. |

## 데이터와 백업

- 데이터 위치: 기본값 `server/data/coffeehouse.db`(SQLite, WAL 모드). DB 파일이 없으면 시작 시 자동으로 생성합니다. 데이터가 비어 있으면 샘플 사색 글과 대댓글이 함께 들어갑니다.
- 주요 테이블: `users`, `posts`(사색), `replies`(대댓글), `reports`, `applications`, `sessions`, `events`, `nickname_history`, `password_resets`, `email_verifications`(마스터 승격 이메일 인증 토큰, SHA-256 해시만), `agenda_proposals`(탈퇴 시 `proposer_id` NULL 익명화), `trial_redemption_hashes`(무료체험 반복 지급 방지용 이메일 일방향 HMAC, 계정 미연결). `events`에는 기존 도메인 이벤트 외에 PR #7의 감사·지표 이벤트(`master_reports_viewed`, `master_report_action`, `master_metrics_viewed`, `revisit`)가 남으며 본문·이메일·IP는 저장하지 않습니다.
- 개인정보 암호화: 이메일·닉네임은 `DATA_ENCRYPTION_KEY`로 AES-256-GCM 암호화해 저장하고, 조회는 HMAC 해시(`email_hash`, `nickname_hash`)로 합니다. 운영에서 키를 환경변수로 주지 않으면 서버가 DB 옆에 `coffeehouse.db.encryption-key` 파일을 만들어 사용합니다.
- 만료 데이터 정리: 서버 기동 시 1회 + 이후 `CLEANUP_INTERVAL_MS`(기본 1시간)마다 `cleanupExpiredRecords()`가 `expires_at`이 지난 `sessions`·`password_resets`·`email_verifications`·`trial_redemption_hashes` 행만 삭제합니다(사용자·글·댓글·신고·신청·이벤트·닉네임 이력은 대상 아님). 인터벌은 `.unref()`로 프로세스 종료를 막지 않으며 서버 종료(`close`) 시 `clearInterval`로 해제합니다.
- `.gitignore` 대상: `node_modules/`, `.env`, `server/data/`, `*.db`, `*.db-shm`, `*.db-wal`, `.DS_Store`
- 백업: DB는 WAL 모드(`PRAGMA journal_mode = WAL`)입니다. **서버가 실행 중일 때 `coffeehouse.db` 파일만 복사하면 최근 커밋이 빠지거나 `-wal`과 어긋날 수 있습니다.** 안전한 백업은 ① 서버를 중단한 뒤 `coffeehouse.db`(+ 있으면 `coffeehouse.db-wal`·`coffeehouse.db-shm`)를 복사하거나, ② `VACUUM INTO`로 일관된 사본 하나를 만드는 것입니다. 또한 `DATA_ENCRYPTION_KEY`(미설정 시 DB 옆 `coffeehouse.db.encryption-key` 파일)가 없으면 백업본의 이메일·닉네임을 복호화할 수 없으므로 키 파일을 DB와 함께 보관하고, 운영에서는 고정된 `DATA_ENCRYPTION_KEY` 환경변수 사용을 강력히 권장합니다.

### 스키마 마이그레이션

- **스키마 마이그레이션의 원본(source of truth)은 `server/server.js`의 서버 기동 시 마이그레이션 블록입니다.** 서버가 시작될 때 `CREATE TABLE IF NOT EXISTS`와 기존 DB용 `ALTER TABLE`·인덱스 생성·평문 이메일/닉네임 암호화 변환이 자동으로 적용됩니다.
- `migrate-database.mjs`는 서버를 띄우지 않고 기존 DB 파일에 `users.trial_started_at` 컬럼만 단독으로 확인·추가해야 할 때 쓰는 보조 스크립트입니다. 실패하면 트랜잭션을 롤백하고 종료 코드 1로 끝납니다. 운영 DB에 바로 실행하지 말고 백업 사본에서 먼저 리허설하세요(`pm/DEPLOYMENT-RUNBOOK.md` §6.1).
- `npm test`(스모크 테스트)는 임시 DB와 임시 포트로 서버를 띄워 검증합니다. GitHub Actions CI 워크플로(`.github/workflows/ci.yml`, `main` 푸시와 모든 PR에서 Node 22로 `npm test` 실행)는 **현재 저장소에 파일이 없습니다.** GitHub App 토큰에 `workflows` 권한이 없어 브랜치에 커밋하지 못했고, 워크플로 템플릿은 PR #2 본문에 수록돼 있습니다. 저장소 관리자가 GitHub 웹에서 `.github/workflows/ci.yml`을 수동으로 추가하기 전까지 CI는 실행되지 않으므로, 그때까지는 `npm test`를 로컬에서 직접 실행해야 합니다.

## 금지 범위 준수 확인

- [x] 카드 입력란 없음 — 결제 단계에서 카드번호 등 카드정보를 입력받지 않습니다.
- [x] 비밀정보 하드코딩 없음 — 비밀값은 코드에 넣지 않고 `.env`의 환경변수로 주입합니다(`ADMIN_TOKEN` 포함).
- [x] 사회적 지표 UI 없음 — 좋아요·조회수·랭킹·베스트 댓글·뱃지 등 사회적 지표 UI를 두지 않습니다. 신고 수도 공개하지 않습니다.

## 후속 Phase (미구현·후속)

아래 항목은 현재 구현이 아니며, 후속 Phase에서 별도 검토·승인 후 진행합니다.

- 실PG 결제 연동(정기결제, 빌링키, 카드 사전입력, 일할 환불 계산)
- HTTPS 배포 등 상용 배포 환경 구축
- 모더레이션 고도화(경고·정지 단계, 작성자 통지 자동 발송, 이의신청 접수, 신고 자동 분류) — 2027-01-02 PR #7에서 **마스터 전용 신고·모더레이션 관리 화면/API**(숨김·기각·복원 + 감사 로그)까지 구현했고, 경고·정지·통지 자동화는 미구현입니다
- 논총 발행(PDF/ePub 제작, 혜택 설계) — 2027-01-01 PR #6에서 **논총 수록 후보 조회 API**(`GET /api/master/anthology/candidates`, 동의자 서버 필터)만 먼저 구현했고, 발행 자체는 미구현입니다
- 다중 페르소나 슬롯, AI 사고분석 리포트
- B2B 스폰서십, 오프라인 살롱, 카페·원두·굿즈 연계

## 프로젝트 구조

```text
digital-coffeehouse-mvp/
  index.html            랜딩, 아젠다 상세, 회원가입, 비밀번호 재설정, 이메일 인증, 무료체험 신청 화면
  styles.css            스타일
  app.js                서버 API 연동 클라이언트
  migrate-database.mjs  레거시 DB용 trial_started_at 컬럼 보조 스크립트(원본은 server/server.js)
  server/
    server.js           Node.js 빌트인 API 서버(베일 게이트·연령 제한·스키마 마이그레이션 포함)
    nickname-policy.js  닉네임 정책 모듈
    promote-master.mjs  마스터 수동 승격 보조 스크립트(SMTP 미설정·비상 시, `--email <MASTER_EMAIL> [--yes]`)
    smoke-test.mjs      npm test 스모크 테스트
  .github/workflows/
    ci.yml              (미커밋) CI 템플릿 — PR #2 본문에 수록, GitHub 웹에서 수동 추가 전까지 자동 실행 안 됨
  pm/
    DEPLOYMENT-RUNBOOK.md  배포 런북(초안)
    MODERATION-RUNBOOK.md  신고·임시조치 운영 런북(초안, 외부 법률 검토 대기)
  SPEC.md               확정 스펙
  .env.example          환경변수 예시
  README.md             이 문서
```
