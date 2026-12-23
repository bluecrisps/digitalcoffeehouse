# 디지털 커피하우스 MVP — 통합 현황 (PM-001)

- 작성: PM 지원 Agent (Task PM-001, 총괄 PM 배정). 2026-12-11 총괄 PM 세션에서 코드 상태에 맞춰 갱신됨 (Task PM-002) / 기준일: 2026-12-11 (Asia/Seoul)
- 이 문서의 목적: 다음 담당자가 프로젝트 폴더 루트 문서만으로 현재 상태·남은 일·미결정 사항을 바로 이어받을 수 있게 하는 단일 현황판.
- 상태 표기 규칙(`roles/chief-product-manager.md` 공통 규칙): `NOT_STARTED / IN_PROGRESS / BLOCKED / REVIEW_REQUIRED / REVISION_REQUIRED / COMPLETED / APPROVED`. `COMPLETED`(작업자 자체 검증 완료)와 `APPROVED`(검토자 승인 통과)는 다르다. 이 문서에서 어떤 Task도 근거 없이 `APPROVED`로 쓰지 않는다.
- 사실/추정/미확인 구분: 아래는 확정 사실(파일 근거 있음), 추정(근거는 있으나 확정 아님), 미확인(파일에 없음)으로 구분해 적는다. 하지 않은 일을 한 것처럼 쓰지 않는다.

---

## 1. 프로젝트 정의와 현재 단계

**한 줄 정의:** 가입 회원이 아젠다 발제질문에 대한 내 사색 10자 이상을 넣으면, 영향 없이 정리한 내 글과 해제된 전체 공론장을 10분 안에 받는다. (출처: `SPEC.md` 한 문장 정의)

**현재 단계 (확정 사실):**

- 로컬 실행 가능한 서버 기반 MVP. Node.js 빌트인만으로 만든 서버(`server/server.js`)가 회원·사색·대댓글·신고·모의 신청을 처리하고 Blind Veil을 서버에서 강제한다. 외부 의존성 없음, `npm install` 불필요. (`README.md`, `package.json`)
- QA-002에서 발견된 결함 6건은 코드 수정이 완료됐고, QA-003 재검증에서 실행한 항목 전부 PASS로 확인됐다. 다만 브라우저 항목(FUNNEL·REFRESH)은 여전히 NOT_RUN이다. (§3 참조)
- **운영 배포 전 단계다.** 실PG 결제·HTTPS 실배포는 미구현이며 후속 Phase다. (`README.md` 후속 Phase, `SPEC.md` Won't/Phase)
- 총괄 PM의 최종 승인(`APPROVED`) 기록은 프로젝트 파일에서 확인되지 않았다. 현재 문서상 어떤 Task도 `APPROVED`로 확정돼 있지 않으므로, 이 현황 문서에서는 각 Task를 `COMPLETED` 또는 진행 중 상태로만 표기한다. (미확인: PM 승인 기록이 별도 채널에 있을 수 있으나 프로젝트 파일에는 없음)

**총괄 PM 결정 (2026-12-10, 컴플라이언스 후속):**
- 연령: 아젠다를 고를 때 연령 제한을 반영하고, 가입 시 생년월일을 입력받는다. (구현 방식·연령 기준·확인 수준의 세부 확정은 후속 Task에서 PM 확정)
- 탈퇴: 탈퇴하더라도 게시글은 보존한다. 단 탈퇴 전에 본인 게시글 목록을 보여주고, 본인이 파기할 글을 선택할 수 있게 한다.
- 시드 샘플 글: 실제 서비스에 남겨두되 예시/견본 글임을 표시한다.
- 폰트: Google Fonts를 사용하지 않는다. 인터넷에서 상업적으로 자유롭게 사용할 수 있는 폰트를 가져와 셀프호스팅하고, 디지털 커피하우스의 옛스러우면서도 멋스러운 느낌을 살리는 폰트로 반영한다.
- 닉네임 규칙 (2026-12-11 확정): 중복 불허용, 최대 20자, 영어/한국어 표현만 허용. 금지어(불쾌감을 주는 성적인 표현, 욕, 혐오 조장 단어)는 커피나 차를 즐기는 사람 표현으로 자동 변경하고 사용자에게 안내 메시지를 남긴다. 금지어 기준은 국내 게임 업계 닉네임 금지 규정을 참고해 만든다.
- 닉네임 변경 정책: C안 채택. 가입 후 7일 이내 1회 즉시 수정 가능, 이후에는 마지막 변경일 기준 30일 쿨다운으로 사실상 월 1회. 웹 표시는 JOIN 소급 적용, 논총은 발행 시점 스냅샷 고정, 변경 이력은 운영자 전용 보관.

## 2. Task 이력

산출물 파일이 프로젝트에 존재하는 Task만 근거로 적었다. DEV-BE-002~004와 DEV-FE-001 수정 3건의 개별 Task ID·보고서는 프로젝트 파일에서 확인되지 않았으므로, 아래에서는 파일/코드에서 확인되는 사실만 적고 Task ID별 배정 이력은 미확인으로 명시한다.

| Task ID | 내용(파일 근거) | 상태 | 산출물 | 근거 |
|---|---|---|---|---|
| DEV-BE-001 | 서버 기반 MVP 최초 구현 (Node 빌트인 API 서버, 베일 게이트, SQLite) | COMPLETED | `server/server.js`, `server/smoke-test.mjs`, `package.json`, 시드 데이터 로직 | `server.js` 상단 주석 `(DEV-BE-001)`, `README.md` 구현 범위/Must 표 |
| DEV-BE-002 | (미확인) QA 결함 수정 백엔드분 추정: 본인 신고 거부·mine 플래그·쿠키 Secure 분기·대댓글 오류 문구 분리 | COMPLETED (추정) | `server/server.js` 수정분 | QA-003 §11.2에서 QA002-001~006 Fixed/Verified. 단 Task ID별 배정 기록은 파일에 없음 |
| DEV-BE-003 | (미확인) 위와 동일 구간 추정 | COMPLETED (추정) | `server/server.js` 수정분 | 동일 |
| DEV-BE-004 | (미확인) 위와 동일 구간 추정 | COMPLETED (추정) | `server/server.js` 수정분 | 동일 |
| DEV-FE-001 | 서버 API 연동 프론트엔드 (랜딩·아젠다·가입/로그인·신청 화면) | COMPLETED | `index.html`, `app.js`, `styles.css` | `app.js` 상단 주석 `(서버 API 연동 버전, DEV-FE-001)`, `README.md` 프로젝트 구조 |
| DEV-FE-001 수정 3건 | QA-002 결함 프론트분 수정 추정: 본인 대댓글 신고 버튼 생략(`reply.mine !== true`), XSS esc 렌더링 유지 등 | COMPLETED (추정) | `app.js` 수정분 | QA-003 R3-FE-REPLY-BTN-BRANCH PASS. 개별 수정 3건의 내역은 파일에 별도 기록 없음 |
| MKT-001 | 포지셔닝·랜딩 카피·GTM 검증 계획·출시 체크리스트 | COMPLETED | `marketing/01-positioning-and-persona.md`, `02-launch-copy.md`, `03-gtm-and-validation-plan.md`, `04-launch-checklist.md` | 각 파일 제목에 `(MKT-001)` 표기. 단 `04-launch-checklist.md` 내부 상태표는 작성 시점 `NOT_STARTED`로 남아 있어 실제 진행 상태와 문서 상태가 다름(§6 참조) |
| QA-001 | QA·보안 검증 테스트 계획 수립 | COMPLETED | `qa/TEST-PLAN.md` | 파일 제목 `(Task QA-001)`, §7 게이트 정의 포함 |
| QA-002 | 서버 실행 검증 (77건: PASS 69 / FAIL 6 / NOT_RUN 2), §7 게이트 판정 | COMPLETED | `qa/TEST-RESULTS.md` §1~§10 | 파일 제목 `(Task QA-002)`, 실행일 2026-12-10, Node v24.19.0 |
| QA-003 | QA-002 결함 6건 수정 재검증 (21건: PASS 20 / FAIL 0 / NOT_RUN 1) | COMPLETED | `qa/TEST-RESULTS.md` §11 (2026-12-10) | §11.3 재판정: 실행 가능한 게이트 7개 전부 PASS(5번 조건부). 브라우저 항목 NOT_RUN 승계 |
| DOC-001 | README 등 문서 정비 (실행 방법·환경변수·구현 범위·후속 Phase) | COMPLETED | `README.md` (DOC-001 수정분 포함 추정) | README 현재본에 실행/환경변수/구현 범위 표가 존재. QA002-006 문구 정정은 §3 참조 |
| DOC-001 수정 | QA002-006 글자수 문구 정정 (README) | COMPLETED | `README.md:55-56, 84` | QA-003 R3-README-CHAR-RULE PASS, 현재 README에 trim 기준 표기 확인 |
| DEV-CMP-001 | 컴플라이언스 구현: 생년월일 수집(필수) + 만 14세 생일부터 가입 허용 + 아젠다 연령 게이트(part1 성인 전용·청소년보호법 기준 만 19세가 되는 해의 1월 1일~, part2·part3 만 14세+), 회원 탈퇴(본인 글 목록·선택 파기·익명 보존·비밀번호 확인, 탈퇴 시 신청·신고·이력·이벤트 익명화 포함), 논총 동의 철회/재동의 및 상태 노출, 대댓글 관리자 숨김 API, 모의 신청 멱등성 소유자 스코프·분당 5회 Rate Limit, 신청 이벤트 로그 이메일 제거 | COMPLETED | `server/server.js`, `index.html`, `app.js`, `server/smoke-test.mjs` (35건) | 2026-12-11 실측: `npm test` 35/35 PASS, `node --check` 통과, 임시 서버 HTTP 실측(생년월일·탈퇴·논총 UI 존재, 게스트 `/api/users/me/posts` 401). 연령 기준은 2026-12-11 PM 확정(가입 만 14세 생일~ / 성인 청소년보호법 기준). ADV-001 악마변호사 결함 01~07 수정 반영(아래 참조) |
| DOC-CMP-002 | 컴플라이언스 문서 초안 5건: 개인정보처리방침·이용약관·보관·파기 정책·법률전문가 질의서·배포 런북 | COMPLETED (초안) | `compliance/PRIVACY-POLICY-DRAFT.md`, `TERMS-DRAFT.md`, `RETENTION-POLICY.md`, `LEGAL-REVIEW-QUESTIONS.md`, `pm/DEPLOYMENT-RUNBOOK.md` | 전 문서 초안(DRAFT) 표기, 법률전문가 검토 전제. 출시 승인(APPROVED) 아님 |

상태 해석 주의:

- 위 Task들은 모두 작업자 자체 검증 완료(`COMPLETED`) 또는 추정치다. 총괄 PM·검토자의 승인(`APPROVED`) 기록은 파일로 확인되지 않았으므로 이 문서에서 `APPROVED`로 올리지 않는다.
- 2026-12-11 PM-002 갱신: `npm test`는 35/35 PASS다(기존 22건 + 연령·탈퇴·멱등성·Rate Limit·대댓글 숨김·논총 토글·성인 경계·가입 경계·ADV 회귀 13건). 연령 기준 확정: 가입은 만 14세가 되는 생일부터 허용(MIN_SIGNUP_AGE=14, 만 나이), part1 성인 전용은 청소년보호법 기준(만 19세가 되는 해의 1월 1일부터, 2026년이면 2007.12.31.생까지 성인).
- ADV-001(악마변호사) 수정 이력(2026-12-11): 01 탈퇴 닉네임 계정별 유일값으로 UNIQUE 충돌 해소, 02 본인 글 파기 시 타인 대댓글 보존(타인 댓글이 있는 글은 본문 비움+숨김 처리), 03 생년월일 필수화(누락 400), 04 탈퇴 잔존 익명화(applications/reports/nickname_history/events), 05 멱등성 키 소유자 스코프(userId/이메일), 06 `toPublicUser`에 `nontongConsent` 포함, 07 연령 제한을 베일보다 먼저 반환. 08 레이트리밋 재시작 리셋은 MVP 한계로 문서화, 실배포 전 DB 기반으로 교체 예정. 보고서: `qa/devils-advocate/ADV-001-REPORT.md`.
- DEV-BE-002~004, DEV-FE-001 수정 3건의 정확한 분담 내역은 미확인이다. 확정할 수 있는 것은 ① QA-003 시점에 해당 코드 수정이 존재하고 재검증 PASS였다는 사실, ② 2026-12-11 기준 `npm test` 35/35 PASS(연령·탈퇴·멱등성 등 확장분 포함)가 현재 코드 기준으로 유지된다는 사실뿐이다.
- MKT-001 산출물은 존재하지만 `marketing/04-launch-checklist.md`의 항목별 상태는 전부 `NOT_STARTED`로 남아 있다. 즉 문서 세트는 작성됐으나 체크리스트 기준 진행 갱신이 이뤄지지 않은 상태다. 실제 마케팅 실행(인터뷰·Fake-door 등)은 파일 근거가 없으므로 `NOT_STARTED`로 보는 것이 안전하다.

## 3. QA 게이트 상태 (§7 게이트 7개 + 결함 6건)

근거: `qa/TEST-PLAN.md` §7.1 게이트 정의, `qa/TEST-RESULTS.md` §3(QA-002)·§11.3(QA-003 재판정).

### 3.1 게이트 7개 재판정 (QA-003 기준, 현재 상태)

| 게이트 | 항목 | QA-002 판정 | 현재 판정 | 비고 |
|---|---|---|---|---|
| 1 | M3 Blind Veil: 해제 전 API에 본문·개수·통계·작성자·신고수 없음 | PASS | **PASS** | QA-003 회귀 확인(R3-VEIL-GUEST, R3-VEIL-STILL-LOCKED) |
| 2 | M6 우회: 미제출 회원의 대댓글 작성·타인 글 단건 조회 불가 | PASS | **PASS** | QA-002 근거 유지 |
| 3 | M4 경계·1개 제한 (trim 기준) | PASS | **PASS** | QA-002 근거 유지 |
| 4 | M5/M8 숨김 글의 목록·대댓글·신고 제외 | PASS | **PASS** | QA-002 근거 유지 |
| 5 | 인증·세션: 비밀번호 해시(A1) / 쿠키 필수 속성(A2) / 로그아웃 무효화(A4) | **FAIL** (A2 Secure 누락) | **PASS(조건부)** | 수정 완료·재검증 통과. 단 `COOKIE_SECURE=true` 환경에서만 Secure가 포함된다. 운영 배포 시 환경변수 설정이 전제 조건이다. 로컬 HTTP 기본값(미설정)에서는 Secure 없음이 정책이다 |
| 6 | 결제·비밀정보 없음 (F1/F2/F4) | PASS | **PASS** | QA-002 근거 유지 |
| 7 | 신고 수 비공개 (화면·API 어디에도 없음) | PASS | **PASS** | QA-003에서 본인 신고 거부 추가 후에도 타인 신고 응답은 `{id,status}`만 노출 |

> 재판정 결론(문서 기준): 실행 가능한 게이트 7개는 전부 PASS다. 게이트 5는 `COOKIE_SECURE=true` 설정 전제 조건부 PASS다. 브라우저 항목(FUNNEL·REFRESH)은 NOT_RUN이라 게이트 증거에 포함하지 않았다. (`TEST-RESULTS.md` §11.3)

### 3.2 QA-002 결함 6건 처리 상태

| 결함 ID | 내용 | 심각도 | QA-002 상태 | 현재 상태 | 수정 위치(사실) | 재검증 근거 |
|---|---|---|---|---|---|---|
| QA002-001 | 본인 사색 신고 API 허용(201, DB 행 생성) | Major | Open | **Fixed/Verified** | `server/server.js` `handleCreateReport` 소유자 검사 추가 | QA-003: 본인 신고 400 `본인의 사색은 신고할 수 없습니다.`, DB 본인 행 0건(R3-SELF-POST-REPORT, R3-DB-REPORT-ROWS) |
| QA002-002 | 본인 대댓글 신고 API 허용(201, DB 행 생성) | Major | Open | **Fixed/Verified** | `server/server.js` `handleCreateReport` | QA-003: 본인 신고 400, DB 본인 행 0건(R3-SELF-REPLY-REPORT) |
| QA002-003 | 본인 대댓글에 신고 버튼 렌더링(프론트) | Minor | Open | **Fixed/Verified** | 서버: 대댓글 응답에 `mine` 플래그 추가. 프론트: `app.js`에서 `reply.mine !== true`일 때만 버튼 렌더링 | QA-003: R3-MINE-FLAGS, R3-MINE-FROM-B, R3-FE-REPLY-BTN-BRANCH PASS |
| QA002-004 | 세션 쿠키 Secure 속성 없음 | Major (게이트 5 연동) | Open | **Fixed/Verified(조건부)** | `server/server.js`: `COOKIE_SECURE` 환경변수 분기. `true`일 때만 Secure 포함 | QA-003: true 환경에서 가입·로그인·로그아웃 쿠키 Secure 확인(R3-A2-SECURE, R3-A2-LOGIN-LOGOUT), 미설정 환경 정책 확인(R3-A2-NOSECURE) |
| QA002-005 | 대댓글 길이 초과 시 오류 문구가 상한을 알리지 않음 | Minor | Open | **Fixed/Verified** | `server/server.js`: 하한/상한 메시지 분리 | QA-003: 1자·빈값→`대댓글은 2자 이상이어야 합니다`, 1,001자→`대댓글은 최대 1,000자까지 쓸 수 있습니다` (R3-REPLY-ERRMSG-SPLIT) |
| QA002-006 | README 글자수 표기가 PM 확정 기준과 불일치 | Minor(문서) | Open | **Fixed/Verified** | `README.md`: `앞뒤 공백을 제외한(trim 후) 10자 이상 ~ 2,000자 이하, 내부 공백 포함`으로 정정 | QA-003 R3-README-CHAR-RULE PASS. 현재 README:55-56, 84에서 확인 |

### 3.3 NOT_RUN (미실행, 한 것처럼 쓰지 않음)

- **FE-FUNNEL-BROWSER**: 브라우저 10분 퍼널 완주(가입→사색 제출→공론장 열림), 새로고침 후 상태 유지, 375px 모바일 렌더링. QA-002·QA-003 모두 미실행.
- **FE-REFRESH-BROWSER**: 브라우저 새로고침 후 로그인·해제 상태 유지. 미실행. 단 API 재조회(`/api/auth/me`, 아젠다)로 세션 유지 PASS는 확인됨.
- 대체 증거: API 단계 퍼널 시간 75ms(FUNNEL-API-TIMING, QA-002). 브라우저 실측이 아니다.
- `npm test` 교차 확인: QA-002·QA-003 모두 22/22 PASS. PM-001 작성 시점에도 재실행해 22/22 PASS를 직접 확인했다(§4 참조). 단 스모크 테스트는 본인 신고 거부·쿠키 Secure·글자수 경계값을 검사하지 않으므로 위 결함 수정 자체의 증거는 QA-003 §11이다.

## 4. 실행 방법 요약

근거: `package.json`, `README.md` 실행 방법, `.env.example`, `server/server.js` 설정부.

| 항목 | 내용 |
|---|---|
| Node 요구 버전 | `>=22` (`package.json` engines). QA 실행 환경은 Node v24.19.0 (Windows) |
| 설치 | 없음. 외부 의존성 없음, `npm install` 불필요 |
| 서버 실행 | `npm start` 또는 `node server/server.js` |
| 기본 주소 | `http://127.0.0.1:3000` (`HOST=127.0.0.1`, `PORT=3000` 기본값) |
| 환경 파일 | `.env.example`을 복사해 `.env`를 만들고 값 채우기. 설정하지 않아도 기본값으로 실행됨. `.env`는 커밋 제외(`.gitignore`) |
| 테스트 | `npm test` → `server/smoke-test.mjs` 실행. 임시 DB·임시 포트 사용. PM-001 시점 재실행 결과 22/22 PASS |

환경변수:

| 변수 | 기본값 | 설명 |
|---|---|---|
| `HOST` | `127.0.0.1` | 바인딩 주소 |
| `PORT` | `3000` | 서버 포트 |
| `DATABASE_PATH` | `server/data/coffeehouse.db` | SQLite 파일 경로. 프로젝트 루트 기준 상대/절대 경로. 서버가 없으면 자동 생성, 빈 DB면 샘플 글·대댓글 시드 |
| `ADMIN_TOKEN` | 미설정 | 운영자 숨김 API(`PATCH /api/admin/posts/:postId/hide`, 헤더 `X-Admin-Token`)용 토큰. 미설정 시 숨김 API는 `503`. 강한 무작위 값 사용, 코드·문서에 노출 금지 |
| `COOKIE_SECURE` | 미설정 | `true`일 때만 세션 쿠키에 `Secure` 속성 추가. **HTTPS 배포 시 반드시 `true`**. 로컬 HTTP 개발 시 미설정(기본값) |

핵심 실행 규칙(사실):

- Blind Veil은 서버가 강제한다: 미가입자는 제목·발제질문만, 미제출 회원은 본문·개수·통계·작성자 미반환 + 글 목록 쿼리 자체 미실행. 해제 후에만 열람, 작성순 고정, 좋아요·조회수·랭킹 UI 없음.
- 글자수: 사색 trim 후 10~2,000자(내부 공백 포함), 아젠다당 1개. 대댓글 trim 후 2~1,000자, 해제 후 선택 작성.
- 데이터: SQLite WAL 파일(`coffeehouse.db` + `-wal`/`-shm`). 백업 시 서버 중단 후 3개 파일 함께 복사(§6 미결정 참조).

## 5. 남은 작업 목록

우선순위는 PM-001 제안이다(추정). 담당 후보는 역할명 기준이며 실제 배정은 총괄 PM이 확정한다.

| 우선순위 | 남은 작업 | 담당 후보 | 선행 조건 | 완료 기준(제안) |
|---|---|---|---|---|
| P0 | QA 재검증 마무리: 게이트 5 조건부 PASS를 운영 설정으로 고정하는지 PM 확인, QA-003 결과를 총괄 PM 검토·승인(`APPROVED`)으로 올릴지 결정 | QA·보안 검증 Agent / 총괄 PM | QA-003 §11 완료(사실) | 재판정 표에 대한 PM 승인 기록, 또는 조건부 사유 해소 기록 |
| P0 | 브라우저 확인: FUNNEL(10분 퍼널·375px)·REFRESH(새로고침 상태 유지) 실행 | QA Agent (브라우저 도구 가용 환경) 또는 프론트엔드 개발자 | 로컬 브라우저 렌더링 가능 환경 | NOT_RUN 2건을 PASS/FAIL로 전환, 증거(스크린샷·로그) 확보 |
| P0 | 베타 모집 채널 결정 및 모집 실행 여부 결정 | 마케팅 Agent + 총괄 PM | 미결정 사항 §6 확정 | 채널·대상·일정 확정 기록. `marketing/03`·`04` 검증 계획과 연결 |
| P1 | 운영 배포 준비: HTTPS 환경 구축, `COOKIE_SECURE=true`·`ADMIN_TOKEN` 발급·보관 절차 확정, DB 백업 방식 확정 | DevOps/백엔드 개발 + 총괄 PM | 위 미결정 확정, 호스팅 방식 결정이 필요하면 별도 승인 | 배포 환경에서 게이트 5 무조건 PASS 재확인, 백업·복구 절차 문서화. 런북 초안은 `pm/DEPLOYMENT-RUNBOOK.md`에 작성 완료, 호스팅 확정 후 §9 채우기 |
| P1 | 실 PG 결제·HTTPS 배포 (후속 Phase) | 백엔드 개발 / DevOps | Phase 4 승인, 결제 수단 우선순위 확정(§6) | 토스페이·네이버페이 등 확정 수단 연동, 빌링키·카드 사전입력·일할 환불은 별도 스펙 |
| P1 | 논총 수거·발행 후속: 동의자 글 선별, PDF/ePub 발행, 혜택 설계 | 백엔드 개발 + 마케팅 Agent | 논총 혜택 미결정 확정(§6) | 발행 절차·혜택 확정 후 별도 Task로 배정 |
| P2 | 모더레이션 고도화: 신고 검토 화면, 경고·정지 단계, 관리자 화면 | 백엔드·프론트엔드 개발 | 제재 단계 미결정 확정(§6), 숨김 절차 합의 | 현재 M8은 토큰 API + 플래그 대체(`부분 구현`). 고도화는 후속 Phase |
| P2 | 스모크 테스트 확장: 본인 신고 거부·쿠키 Secure·글자수 경계값 케이스 추가 | 백엔드 개발 / QA Agent | QA-003 제안(§7) | `npm test`에 해당 케이스 포함, 22건 이상 PASS 유지. 2026-12-11: 연령·탈퇴·멱등성·Rate Limit·대댓글 숨김 케이스 추가해 29건으로 확장 완료 |
| P0 | 법률전문가 검토: 처리방침·약관 초안 확정, 연령 기준·보관 기간 확정 | 컴플라이언스 Agent / 외부 법률전문가 | `compliance/LEGAL-REVIEW-QUESTIONS.md` 전달 | 회신 반영본 확정, 출시 게이트(CMP-R01/R02) 해소 기록. 현재는 초안 단계로 공개 출시 보류 유지 |
| UIUX-001 | 카페 일러스트 디자인 방향 문서: 레퍼런스(크림 종이·목재 들보·펜던트 램프·책장·아치창) 무드를 CSS 그라데이션/SVG/종이 질감으로 옮기는 구현 레시피. 팔레트(hex·대비 검증 12쌍)·타이포·영역별 처리·SVG 모티프 5종·접근성/375px·구현 체크리스트 14단계·DOM 계약 §8.3. 코드 파일 무수정(문서만) | COMPLETED | `qa/uiux/CAFE-ILLUSTRATION-DESIGN.md` | 문서 §9 검증 기록: index.html/styles.css/app.js 전수 확인, 대비 직접 계산. **발견 사항:** Grenze Gotisch/Playfair Display는 `@font-face` 없이 변수 선언만 있어 실제 폴백(Noto Serif KR)으로 렌더링 중 — 정리 제안 §3.2에 문서화, PM 결정 대기 |

| P1 | 박도현 재검증(CRIT-006): 연령 게이트·탈퇴·논총 철회 신규 UI 실사용 검증 | 비판적사용자 Agent | 서버 실행 + 테스트 계정 | `qa/critical-user/` 보고서, 발견 문제의 타입별 배정 기록 |

## 6. 미결정 사항

확정된 것과 미확정을 구분한다.

### 6.1 확정된 것 (파일 근거 있음)

| 항목 | 확정 내용 | 근거 |
|---|---|---|
| 제품 정의·고정 제약 | 가입 회원 전용, 아젠다당 사색 1개, 최대 2,000자, 작성순 고정, 웹 1개 채널 | `SPEC.md` |
| Must 9개 / Won't 목록 | M1~M9 구현 범위, 좋아요·조회수·랭킹·실PG·AI 리포트 등은 MVP 제외 | `SPEC.md`, `README.md` |
| 아젠다 3파트 | 투표 무용론 / 성과 사회와 프레카리아트 / 공론장의 복원과 훈련 (원안 발제질문) | `SPEC.md` |
| 가격·체험 표기 | 월 4,900원, 무료체험 1주. MVP는 모의 신청만, 카드정보 수집 없음 | `SPEC.md` M9, `README.md` |
| 글자수 기준 | trim 후 길이(내부 공백 포함). 사색 10~2,000자, 대댓글 2~1,000자 | PM 확정값(`TEST-RESULTS.md`), `README.md:55-56` |
| 본인 글·대댓글 신고 정책 | API 거부 | PM 확정값 + QA-003 검증(400 반환) |
| 로그인 실패 문구 | 동일 오류 문구(계정 열거 방지), 10회/15분 실패 제한 구현 존재 | QA-002 A5-A6, A9-LOGIN-RATE PASS |
| 사색 삭제 | MVP에 삭제 기능 없음 | PM 확정값, QA-002 NO-EDIT-UI PASS |
| 쿠키 Secure 정책 | `COOKIE_SECURE=true`일 때만 Secure. 배포 시 true 필수 | `server.js` 설정부, `.env.example`, `README.md` |
| 관리자 숨김 방식(MVP) | 관리자 화면 없이 `ADMIN_TOKEN` 헤더 API + 숨김 플래그 (`부분 구현`) | `README.md` M8, `server.js` `handleAdminHidePost` |
| 데이터 저장 | SQLite 파일, WAL 모드. 테이블: users/posts/replies/reports/applications/sessions/events | `README.md`, `server.js` |

### 6.2 미확정 (결정 필요, 파일로 확정 기록 없음)

| 항목 | 현재 근거 | 상태 |
|---|---|---|
| 모집 채널 | `SPEC.md` 미결정 유지, `marketing/04` §E NOT_STARTED, 노션 v2 Q1 미결정. 인터뷰·Fake-door 계획만 수립됨 | 미결정 |
| 논총 혜택 형태 | 노션 v2 Q8 미결정, `marketing/04` §E NOT_STARTED. 동의 분리 수집만 확정, 포함 시 추가 혜택은 미결정 | 미결정 |
| 제재 단계 (경고·정지) | `SPEC.md` Won't에 자동 제재 제외, `marketing/04` §E Q7 미결정. 현재는 숨김 플래그만 있음 | 미결정 |
| 결제 수단 우선순위 | Phase 4에서 토스페이·네이버페이 언급(`SPEC.md`), 우선순위 확정 기록 없음 | 미결정 |
| ADMIN_TOKEN 발급·보관 주체 | 환경변수 주입 방식만 확정. 발급자·보관 위치·폐기 절차 기록 없음 | 미결정 |
| DB 백업 방식 | 수동 파일 복사 방법이 `README.md`에 적혀 있으나 자동화·주기·보관 위치·복구 검증 절차는 없음 | 부분 확정(방법만), 운영 방식 미결정 |
| Supabase 키 교체 확인 | 노션 v2 선행조건으로 기록됨(`marketing/04` §E). 현재 서버는 Node 빌트인 SQLite라 해당 키 사용 여부 자체가 미확인 | 미확인 |
| VPN 탐지 | `SPEC.md` 미결정 유지, `marketing/04` D11 NOT_STARTED | 미결정 |
| 손익 가정 고정비 재계산 | `marketing/04` §E NOT_STARTED | 미결정 |
| 첫 아젠다를 원안 3파트 그대로 쓸지 | `SPEC.md`는 원안 3파트 확정 표기, `marketing/04` §E는 NOT_STARTED로 병기 — 문서 간 표기 불일치 | 표기 불일치(확인 필요) |

## 7. 파일 지도

프로젝트 루트(`projects/digital-coffeehouse-mvp/`) 기준. 각 파일 한 줄 설명.

| 경로 | 설명 |
|---|---|
| `SPEC.md` | 확정 스펙 v2 기준: 한 문장 정의, 핵심 흐름, Must 9개, Won't, 데이터 모델, 수용 기준, Phase 이관 항목 |
| `README.md` | 실행 방법·환경변수·핵심 규칙·주요 API·구현 범위(M1~M9)·데이터/백업·후속 Phase·프로젝트 구조 (DOC-001 산출물, QA002-006 수정 포함) |
| `package.json` | 프로젝트 메타: Node `>=22`, `npm start`=`node server/server.js`, `npm test`=`node server/smoke-test.mjs` |
| `.env.example` | 환경변수 예시: HOST/PORT/DATABASE_PATH/ADMIN_TOKEN/COOKIE_SECURE. 복사해 `.env`로 사용 |
| `.gitignore` | 커밋 제외: `node_modules/`, `.env`, `server/data/`, `*.db*` 등 |
| `index.html` | 랜딩·아젠다 상세·회원가입·무료체험 신청 화면 (정적 페이지는 서버가 서빙) |
| `app.js` | 서버 API 연동 클라이언트: 가입/로그인·아젠다 열람·사색/대댓글 제출·신고·신청, esc() XSS 이스케이프 렌더링 |
| `styles.css` | 화면 스타일 |
| `server/server.js` | Node 빌트인 API 서버: 베일 게이트 강제, 회원/세션(해시 저장)·사색·대댓글·신고·모의 신청·관리자 숨김, SQLite WAL DB, 정적 서빙 |
| `server/smoke-test.mjs` | `npm test` 스모크 테스트: 임시 DB·포트로 API 계약 22건 검증 |
| `server/data/coffeehouse.db` | 로컬 DB 파일(자동 생성, git 제외). 본 문서 작성 시점 존재 여부는 환경 의존 — 지도에는 경로만 명시 |
| `qa/TEST-PLAN.md` | QA-001 테스트 계획: Must 매핑, 베일 집중 점검, 인증·프론트·금지 범위, §7 출시 게이트 정의 |
| `qa/TEST-RESULTS.md` | QA-002 실행 보고서(§1~§10) + QA-003 재검증(§11): 게이트 판정, 결함 6건, 재판정, NOT_RUN 명시 |
| `marketing/01-positioning-and-persona.md` | MKT-001 포지셔닝·페르소나 가설, 핵심 가치제안, 금지 표현 목록 |
| `marketing/02-launch-copy.md` | MKT-001 랜딩 카피 초안: 헤드라인·가격 고지·Blind Veil 설명·CTA·FAQ |
| `marketing/03-gtm-and-validation-plan.md` | MKT-001 GTM·출시 전 검증 계획: 인터뷰·Fake-door·Concierge·행동 증거 기준, Go/No-go |
| `marketing/04-launch-checklist.md` | MKT-001 출시 준비 체크리스트: 개발/QA/마케팅 항목과 선행조건, 게이트 종합, 미결정 목록 (항목 상태는 작성 시점 NOT_STARTED 기준이라 현재 진행도와 다를 수 있음) |
| `docs-source/notion_extracted.md` | 노션 v1/v2 원본 추출본: Q1~Q9 결정, 미결정 항목 원출처 |
| `docs-source/mvp-launch-kit/01-validation-sprint-plan.md` | 검증 스프린트 계획 원본 자료 |
| `docs-source/mvp-launch-kit/02-role-prompts.md` | 역할 프롬프트 원본 자료 |
| `docs-source/mvp-launch-kit/03-two-week-plan-and-gates.md` | 2주 작업표·수용 기준·베타→정식 전환 게이트 원본 자료 |
| `docs-source/mvp-launch-kit/README.md` | 런치킷 자료 패키지 안내 |
| `pm/STATUS.md` | 본 문서. 통합 현황판 (PM-001) |

폴더 요약:

- 루트: 화면(`index.html`, `app.js`, `styles.css`) + 서버 설정·문서(`package.json`, `.env.example`, `SPEC.md`, `README.md`).
- `server/`: API 서버와 스모크 테스트, 로컬 DB 데이터.
- `qa/`: 테스트 계획과 실행 결과. 재검증 러너·결과 JSON은 QA 실행 중 생성됐다가 정리된 것으로 문서에 기록돼 있으며, 현재 `qa/` 폴더에는 위 2개 파일만 있다(2026-12-10 PM-001 확인 시점).
- `marketing/`: MKT-001 산출물 4종.
- `docs-source/`: 노션 원본과 런치킷 원본 자료 (구현 대상이 아닌 근거 자료).

---

## 부록. 이 문서의 근거와 한계

- 읽은 파일: `roles/chief-product-manager.md`, `SPEC.md`, `README.md`, `qa/TEST-RESULTS.md`(§1~§11), `marketing/04-launch-checklist.md`, `marketing/01-positioning-and-persona.md`(부분), `package.json`, `.env.example`, `qa/TEST-PLAN.md`(§7 게이트), `server/server.js`(설정·핸들러 구조), `server/smoke-test.mjs`(구조).
- 직접 실행 확인: `npm test` 22/22 PASS (PM-001 작성 시점, 프로젝트 폴더에서 재실행).
- 코드 정적 확인: 본인 신고 거부 문구, 대댓글 하한/상한 메시지 분리, `mine` 플래그, `COOKIE_SECURE` 분기, README trim 표기.
- 한계: DEV-BE-002~004·DEV-FE-001 수정 3건의 Task별 배정·보고 원본은 프로젝트 파일에서 찾지 못했다(미확인으로 표기). 총괄 PM 승인 기록도 파일에서는 확인되지 않았다. 브라우저 검증은 하지 않았다(NOT_RUN 승계). 이 문서는 코드·문서를 수정하지 않고 현황만 정리했다.
