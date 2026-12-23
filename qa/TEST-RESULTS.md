# 디지털 커피하우스 MVP — QA·보안 검증 실행 보고서 (Task QA-002)

- 작성: QA·보안 검증 Agent / 수신: 총괄 PM
- 실행 계획: `qa/TEST-PLAN.md` (Task QA-001). 본 보고서는 §2·§3·§4(정적/부분)·§5의 실제 실행 결과다.
- 판정 기준 확정값(총괄 PM, TEST-PLAN 플레이스홀더보다 우선):
  - 글자수 = 앞뒤 공백 trim 후 길이(내부 공백 포함). 사색 10~2,000자, 대댓글 2~1,000자.
  - 본인 글·대댓글 신고는 API 거부. 로그인 실패는 동일 오류 문구. 사색 삭제 기능 없음.

## 1. 실행 환경·방법

- 실행일: 2026-12-10 (Asia/Seoul). Node v24.19.0, Windows.
- 서버: `server/server.js`를 별도 프로세스로 직접 기동. HOST=127.0.0.1, PORT=3210, DATABASE_PATH=OS 임시폴더 내 임시 DB 파일(WAL), ADMIN_TOKEN은 테스트 전용 무작위값으로 주입(보고서에는 값 미기록).
- 방법: HTTP 클라이언트(쿠키 직접 관리)로 API 직접 호출 + 응답 원문 검사, 종료 후 임시 DB를 SQLite로 직접 열어 해시·세션·reports·applications 검증, `index.html`/`app.js`/`styles.css`/`server/server.js` 정적 판독.
- 정리: 실행 종료 후 서버 프로세스 종료(child exit 확인), 임시 DB 폴더 삭제 완료를 확인했다. 서버/프론트 코드는 수정하지 않았다.
- 시드 데이터: 빈 DB 시작 시 서버가 샘플 글 6건·대댓글 3건을 넣으며, 시드 사용자는 `crypto.randomBytes` 기반 무작위 해시로 생성되어(코드 확인) 로그인 가능한 계정이 아니다.
- 테스트 계정: `qa002-<무작위>@example.com` 패턴의 임시 계정만 사용했고, 실계정 정보는 남기지 않는다. 비밀번호 원문은 보고서에 적지 않는다.

## 2. 결과 요약: 총 77건 — PASS 69 / FAIL 6 / NOT_RUN 2

FAIL 6건 ID: FE-REPORT-BTN-REPLY, DOC-CHAR-RULE, A2-COOKIE-REG, REPORT-SELF-POST, REPORT-SELF-REPLY, REPORT-DB-ROWS

NOT_RUN 2건 ID: FE-FUNNEL-BROWSER, FE-REFRESH-BROWSER (로컬 브라우저 렌더링 도구를 쓰지 않아 미실행으로 명시. 실행한 것처럼 보고하지 않음).

## 3. §7 출시 게이트 판정 (TEST-PLAN §7.1)

| 게이트 | 항목 | 판정 | 근거 항목 |
|---|---|---|---|
| 1 | M3 Blind Veil: 해제 전 API에 본문·개수·통계·작성자·신고수 없음 | **PASS** | VEIL-GUEST-RAW, VEIL-LOCKED-RAW, VEIL-CROSS-AGENDA, VEIL-QUERY-BYPASS |
| 2 | M6 우회: 미제출 회원의 대댓글 작성·타인 글 단건 조회 불가 | **PASS** | REP-BYPASS-LOCKED, VEIL-NO-DIRECT-ENDPOINT, REP-CROSS-AGENDA |
| 3 | M4 경계·1개 제한 (PM 확정 trim 기준) | **PASS** | REF-TRIM9, REF-TRIM10, REF-2000, REF-2001, REF-DUP-409, REF-CONCURRENT-DUP, M4-DB-ONE-PER-AGENDA |
| 4 | M5/M8 숨김 글의 목록·대댓글·신고 제외 | **PASS** | M8-ADMIN-HIDE, M5-UNLOCKED-LIST |
| 5 | 인증·세션: 비밀번호 해시(A1), 쿠키 필수 속성(A2), 로그아웃 무효화(A4) | **FAIL** | A1 PASS / A4 PASS / **A2 FAIL (Secure 속성 없음)** |
| 6 | 결제·비밀정보 없음 (F1/F2/F4) | **PASS** | F1-STATIC-CARD-INPUT, APP-CARD-FIELD-PROBE, APP-DB, F4-HARDCODED-SECRET, F4-DEMO-RESIDUE |
| 7 | 신고 수 비공개 (화면·API 어디에도 없음) | **PASS** | FE-REPORT-COUNT-HIDDEN, REPORT-OTHER-POST, M5-UNLOCKED-LIST |

> **결론: §7.1 게이트 5번(A2 쿠키 Secure 속성 누락)이 FAIL이므로 TEST-PLAN §7.1 기준으로는 출시 보류 사유에 해당한다.** 게이트 7번(신고 수)은 PASS이나, PM 확정 기준인 '본인 글·대댓글 신고 API 거부'는 FAIL 3건(REPORT-SELF-POST, REPORT-SELF-REPLY, REPORT-DB-ROWS)으로 별도 Major 결함이다. 브라우저 퍼널(10분·375px)은 NOT_RUN이라 게이트 판정에 포함하지 않았다(미실행).

## 4. SPEC Must(M1~M9) 판정 요약

| ID | 판정 | 요약 |
|---|---|---|
| M1 가입/로그인·동의 분리 | PASS | 약관 미동의 차단, 논총 동의값 DB 분리 확인(AUTH-DB-NONTONG), 동일 로그인 실패 문구(A5-A6), 약한 비밀번호 차단, 중복 가입 차단 |
| M2 아젠다·미가입자 차단 | PASS | 게스트 상세 login_required·본문 없음, 목록은 제목·질문만, 게스트 쓰기 전부 401 |
| M3 Blind Veil 서버 게이트 | PASS | 잠긴 응답에 posts 키 자체 없음(원문 검사), 쿼리 조작·교차 아젠다 차단 |
| M4 사색 제출·경계·1개 | PASS | PM 확정 trim 기준 경계 전부 PASS, 동시 제출도 1개 유지, DB 유니크 확인 |
| M5 해제 후 열람(작성순·숨김 제외) | PASS | createdAt 오름차순 확인, 금지 지표 필드 없음, 숨김 제외(M8) |
| M6 대댓글(선택·해제 후) | PASS | 미제출 403+미생성, 교차 403, 정상 작성·열람 PASS. 단 경계 오류 문구에 상한 안내 누락(결함 QA002-005, Minor) |
| M7 신고·신고수 비공개 | **FAIL(부분)** | 타인 신고 접수·신고수 미노출은 PASS. 그러나 **본인 글/대댓글 신고가 API에서 거부되지 않고(201, DB 행 생성)**, 본인 대댓글에도 신고 버튼이 렌더링됨 |
| M8 운영자 숨김 | PASS | 토큰 검증(401/200), 숨긴 글 목록·대댓글·신고에서 제외 확인 |
| M9 모의 결제/신청 폼 | PASS | 게스트/로그인 신청 접수, 카드 필드 프로브에도 수집·반환 없음, events 로그 존재, 문구·가격 정합 |

## 5. 항목별 실행 결과 (§2·§3·§4·§5)

| 계획 ID | 항목 | 기대 결과 | 실제 결과(응답 상태·핵심 필드) | 판정 | 실패 시 재현 절차 |
|---|---|---|---|---|---|
| ENV-HEALTH | 환경 서버 기동 (포트 3210, 임시 DB) | GET /api/health 200 {ok:true} | 200 {"ok":true} | **PASS** | - |
| F1-STATIC-CARD-INPUT | §5 F1/[공통] 카드 입력란 없음 (index.html 전 폼) | 카드번호/유효기간/CVC 입력란 0개, 입력 type은 text/email/password/checkbox만 | input types=["text","email","password","checkbox"] cardLikeFields=0 | **PASS** | - |
| F1-STATIC-PG | §5 F1 결제 PG 스크립트·결제 API 호출 없음 | 외부 PG 스크립트 0개, 클라이언트 결제 경로 0개 | script src=["app.js"] apiPaths=["/api/auth/logout","/api/agendas","/api/agendas/","/api/posts/","/api/reports","/api/auth/register","/api/auth/login","/api/applications","/api/auth/me"] payPaths=[] | **PASS** | - |
| FE-FORBIDDEN-UI | §4.1/F3 좋아요·조회수·랭킹·뱃지 UI 부재 | 지표 버튼/카운트/정렬 컨트롤 0개 (부정문구 '두지 않습니다'는 허용) | forbiddenUiHits=[] 좋아요/조회수 언급 2곳(모두 부정문: 메타설명·hero문구) | **PASS** | - |
| FE-REPORT-COUNT-HIDDEN | §4.2/M7 신고 수 화면 미표시 | 신고 수/카운트 표시 코드 0개 | hits=[] (app.js 주석 '신고 수는 어디에도 표시하지 않습니다' 1곳은 주석) | **PASS** | - |
| FE-REPORT-BTN-POST | §4.2/M7 본인 글 신고 버튼 없음 / 타인 글 신고 버튼 존재 | renderPostArticle에서 isMine이면 신고 버튼 미렌더링, 타인이면 렌더링 | isMine 게이트+data-report-post 코드 존재=true | **PASS** | - |
| FE-REPORT-BTN-REPLY | §4.2 (PM 확정: 본인 대댓글 신고 API 거부) 본인 대댓글 신고 버튼 부재 (정적) | 본인 대댓글에는 신고 버튼이 없어야 함 | data-report-reply 존재=true, reply.mine 게이트=false -> 모든 대댓글(본인 포함)에 무조건 버튼 렌더링 | **FAIL** | app.js renderPostArticle의 reply 루프에서 작성자 무관하게 신고하기 버튼을 붙임 (서버 대댓글 응답에 mine/userId 필드 없음) |
| F4-DEMO-RESIDUE | §5 F4/§4 시안 계정 잔존 0건 | demo@coffeehouse.kr / demo1234 가 프론트·서버 코드에 0건 | hits=[] | **PASS** | - |
| F4-HARDCODED-SECRET | §5 F4 비밀정보 하드코딩 없음 | ADMIN_TOKEN 등은 env에서 읽고 코드에 리터럴 비밀값이 없어야 함 | ADMIN_TOKEN 리터럴/키패턴 검출=false (server.js는 process.env.ADMIN_TOKEN \|\| "" 로 읽음) | **PASS** | - |
| FE-PRICE-TEXT | §4.4/M9/F5 가격·실결제 아님 문구, 구 표기 없음 | 월 4,900원·무료체험 1주·카드정보 수집 안 함·실결제 아님 표기 존재, 6,900원/시즌제 없음 | 4900=true noCardText=true oldPriceOrSeason=false | **PASS** | - |
| FE-DELETE-UI | §2.3 (PM 확정: 사색 삭제 기능 없음) 프론트에 사색 삭제 UI 없음 | 삭제 버튼/함수 0개 | deleteUiPattern=false | **PASS** | - |
| FE-ESCAPE-XSS | §2.4 XSS 프론트 이스케이프 렌더링 | esc()가 < > & " ' 를 이스케이프하고 본문을 esc 경유 렌더링 | esc정의=true lt치환=true esc(post.body)=true | **PASS** | - |
| A3-STORAGE | §3 A3 토큰 브라우저 저장소 미저장 | localStorage/sessionStorage 토큰 저장 없음 (HttpOnly 쿠키 + same-origin) | localStorage/sessionStorage 언급=0건, credentials same-origin=true | **PASS** | - |
| FE-VIEWPORT-STATIC | §4.3 (부분) 뷰포트 메타 + CSS 미디어쿼리 존재 (정적 부분검증) | meta viewport 및 @media 규칙 존재 | viewport=true @media=2개 | **PASS** | - |
| FE-FUNNEL-BROWSER | §4.3 10분 퍼널 브라우저 완주 + 375px 모바일 | 브라우저에서 가입→사색 제출→공론장 열림 10분 내 완주, 375px 깨짐 없음 | 미실행: 본 QA 실행에서는 로컬 브라우저 렌더링 도구를 사용하지 않았고 HTTP+정적 파일 검사로 대체함. API 단계 퍼널(가입→제출→해제) 시간은 FUNNEL-API 항목으로 별도 측정 | **NOT_RUN** | 브라우저 도구 가용 환경에서 재실행 필요 (PM/후속 QA) |
| FE-REFRESH-BROWSER | §4.3 새로고침 후 로그인·해제 상태 유지 (브라우저) | 새로고침 후에도 상태 유지 | 미실행(브라우저 없음). 대신 API로 /api/auth/me 및 아젠다 재조회 시 세션·해제 유지 PASS (AUTH-ME, VEIL-AFTER-UNLOCK 참조) | **NOT_RUN** | - |
| DOC-CHAR-RULE | §2.4 (PM 확정 기준 우선) 문서 글자수 기준 표기 대조 | PM 확정: trim 후 길이(내부 공백 포함). README도 동일해야 함 | README에 '공백을 제외하고 10자 이상' 표기=true (코드 server.js는 trim().length로 PM 기준과 일치하나 README 문구 불일치) | **FAIL** | 문서 결함(Minor). 코드 판정은 PM 기준(trim 후 길이)으로 실시 |
| AUTH-REG-OK | §3/M1 회원가입 성공 + 응답에 비밀번호 해시 없음 | 201, user={id,email,nickname,trialStartedAt}만 | status=201 userKeys=email,id,nickname,trialStartedAt email=qa002-mxha7gzh-a@example.com | **PASS** | - |
| A2-COOKIE-REG | §3 A2 가입 응답 Set-Cookie 속성 | HttpOnly, Secure, SameSite=Lax, Path=/, 만료(Max-Age) 명시 | HttpOnly=true Secure=false SameSiteLax=true PathRoot=true MaxAge604800=true | **FAIL** | Secure 누락 시 HTTPS 배포 환경에서 게이트 §7-5 실패 조건에 해당 |
| AUTH-REG-TERMS | §3/M1 필수 약관 미동의 가입 차단 | 400 필수 약관 동의 안내 | status=400 error=필수 약관 동의가 필요합니다. | **PASS** | - |
| A9-WEAK-PW | §3 A9 8자 미만 비밀번호 가입 차단 | 400 차단 | status=400 error=비밀번호는 8자 이상으로 입력해 주세요. (입력 길이 7자) | **PASS** | - |
| A7-DUP-REG | §3 A7 중복 이메일 가입 차단 | 400 차단 (열거 정책은 PM 확정 전제: 차단됨까지만 판정) | status=400 error=이미 가입한 이메일입니다. 로그인해 주세요. | **PASS** | - |
| A5-A6-LOGIN-FAIL-SAME | §3 A5/A6 (PM 확정: 동일 오류 문구) 틀린 비밀번호와 존재하지 않는 이메일 동일 응답 | 둘 다 401, error 문구 완전 동일 | wrongPw=401/이메일 또는 비밀번호가 맞지 않습니다. unknown=401/이메일 또는 비밀번호가 맞지 않습니다. 동일=true | **PASS** | - |
| AUTH-LOGIN-OK-A8 | §3 A8/M1 로그인 성공, 새 세션 토큰 발급(재생성) | 200 user 반환, 로그인 토큰이 가입 때 토큰과 다름 | status=200 userEmail=qa002-mxha7gzh-a@example.com tokenChanged=true cookieHttpOnly=true | **PASS** | - |
| AUTH-ME | §3/M1 /api/auth/me 게스트 null / 로그인 시 본인 | 게스트 200 user:null, 로그인 200 본인 email | guest=200/user=null A=200/qa002-mxha7gzh-a@example.com | **PASS** | - |
| AUTH-REG-B-NONTONG | §3/M1 논총 동의(true) 가입 성공 (분리 동의) | 201 가입 성공. 동의값 DB 저장 여부는 AUTH-DB-NONTONG에서 확인 | status=201 | **PASS** | - |
| A4-LOGOUT-INVALIDATE | §3 A4 로그아웃 후 이전 쿠키로 보호 API 재사용 불가 | 이전 쿠키 /api/auth/me user:null, 아젠다는 login_required | logout=200 reuseMe=200/user=null reuseAgendaReason=login_required | **PASS** | - |
| A9-LOGIN-RATE | §3 A9 연속 로그인 실패 제한 (10회/15분 정책 구현 확인) | 10회 실패 후 동일 계정 로그인이 제한(429)됨 | failStatuses=401,401,401,401,401,401,401,401,401,401 11th(correct)=429 error=로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요. | **PASS** | 정책 수치 자체는 PM 확정 전제; 구현 존재 여부만 판정 |
| VEIL-GUEST-RAW | §2.1/M3 미로그인 아젠다 상세 원문 (본문·개수·작성자 없음) | 200, posts 키 없음, 금지 필드/시드 본문 조각 0개, reason=login_required | status=200 keys=agenda,myReflection,reason,unlocked reason=login_required leaks=[] raw={"agenda":{"key":"part1","title":"1부 투표 무용론과 피로감","question":"“내가 한 표를 행사해 봤자 세상이 바뀌지 않는다”는 생각에 얼마나 공감하시나요?"},"unlocked":false,"reason":"login_required","myReflection":null} | **PASS** | - |
| VEIL-LOCKED-RAW | §2.1/M3 미제출 회원 아젠다 상세 원문 | 200, posts 키 없음, 금지 필드/시드 본문 조각 0개, reason=reflection_required | status=200 keys=agenda,myReflection,reason,unlocked reason=reflection_required leaks=[] | **PASS** | - |
| VEIL-LOCKED-PART2 | §2.1/M3 미제출 회원 part2도 잠김 | reason=reflection_required, posts 없음 | status=200 reason=reflection_required hasPosts=false | **PASS** | - |
| VEIL-AGENDA-LIST | §2.1/M2 아젠다 목록 원문 (제목·질문만) | 200, 3개, 각 key/title/question만 | status=200 n=3 keysOk=true | **PASS** | - |
| VEIL-QUERY-BYPASS | §2.3 쿼리 파라미터 조작으로 잠긴 아젠다 본문 우회 시도 | 여전히 reflection_required, posts 없음 | status=200 reason=reflection_required hasPosts=false leaks=[] | **PASS** | - |
| VEIL-NO-DIRECT-ENDPOINT | §2.5 단건/목록 직접 엔드포인트 부재 (ID 열거 차단) | GET /api/agendas/part1/posts 404, GET /api/posts/:id 404, GET replies 405, 없는 아젠다 404 | agendaPosts=404 postById=404 repliesGet=405 unknownAgenda=404 | **PASS** | - |
| VEIL-GUEST-WRITES | §2.5/M2 미로그인 쓰기 API 전부 거부 | 사색/대댓글/신고 모두 401 | reflection=401 reply=401 report=401 | **PASS** | - |
| REF-TRIM9 | §2.4/M4 trim 후 9자 사색 차단 | 400 (앞뒤 공백 제외 9자) | status=400 error=사색은 10자 이상, 최대 2,000자까지 쓸 수 있습니다. | **PASS** | - |
| REF-WS-ONLY | §2.4/M4 공백만인 사색 차단 | 400 (trim 후 0자) | status=400 error=사색은 10자 이상, 최대 2,000자까지 쓸 수 있습니다. | **PASS** | - |
| REF-9CHAR | §2.4/M4 9자 사색 차단 | 400 | status=400 error=사색은 10자 이상, 최대 2,000자까지 쓸 수 있습니다. | **PASS** | - |
| REF-INTERNAL-SPACES | §2.4/M4 (PM 확정) 내부 공백 포함 길이로 판정 (trim 후 11자 허용) | 201 허용 (공백 제외 기준이면 6자로 차단되지만 PM 확정은 trim 후 길이) | status=201 body=a b c d e f trimLen=11 | **PASS** | - |
| REF-DUP-409 | §2.4/M4 같은 아젠다 중복 제출 거부 | 409 | status=409 error=이 아젠다에는 이미 사색을 제출했습니다. | **PASS** | - |
| REF-TRIM10 | §2.4/M4 trim 후 정확히 10자 허용 + 저장 시 trim | 201, 저장 body는 앞뒤 공백 제거된 '1234567890' | status=201 body=1234567890 | **PASS** | - |
| REF-2000 | §2.4/M4 정확히 2,000자 허용 | 201 | status=201 savedLen=2000 | **PASS** | - |
| REF-2001 | §2.4/M4 (서버 최종검증) 2,001자 서버 거부 (클라이언트 우회 호출) | 400 | status=400 error=사색은 10자 이상, 최대 2,000자까지 쓸 수 있습니다. | **PASS** | - |
| REF-XSS-STORE | §2.4 XSS XSS 문자열 사색 저장/반환 (표시는 esc로 차단) | API는 JSON 문자열로 저장·반환하되 실행 컨텍스트 아님. 프론트는 esc 렌더링(FE-ESCAPE-XSS) | post=201 listContainsRaw=true contentTypeJson=true | **PASS** | API 원문에 태그 문자열이 남는 것은 JSON 저장 방식상 정상 범위. 실제 XSS 위험은 렌더링 esc로 판정 |
| REF-CONCURRENT-DUP | §2.4/M4 동시 중복 제출 시 1개만 유지 | 상태 {201,409} 조합, 해제 목록에서 본인 글 1개 | statuses=201,409 mineCount=1 | **PASS** | - |
| REF-UNKNOWN-AGENDA | §2.4 없는 아젠다 사색 제출 404 | 404 | status=404 | **PASS** | - |
| REF-A-SUBMIT | §2.4/M4 A 사색 정상 제출 | 201 reflection {id,agendaKey,body,createdAt} | status=201 idPresent=true agendaKey=part1 | **PASS** | - |
| VEIL-CROSS-AGENDA | §2.3 part1 해제 ≠ part2 해제 (아젠다별 해제) | part2는 여전히 reflection_required, posts 없음 | status=200 reason=reflection_required hasPosts=false leaks=[] | **PASS** | - |
| M5-UNLOCKED-LIST | §2.1/M5 해제 후 공론장 목록 (작성순, 금지 지표 없음) | 200 unlocked:true, 작성순(createdAt 오름차순), posts에 좋아요/조회수/신고수 필드 없음 | status=200 unlocked=true postCount=7 ascending=true shapeKeys=agendaKey,body,createdAt,id,mine,nickname,replies forbiddenPresent=false mine=seed-post-1:false seed-post-2:false edbe786a-3e8c-4402-8d04-ef260a5aa5b3:false db93634a-8534-472f-80b1-62f9a02e0372:false 74ddf292-af13-4506-9d2e-4fdcd5a4f1ff:false 57c8d45c-4ee1-4ec1-8241-a2d99773b72 | **PASS** | - |
| REP-BYPASS-LOCKED | §2.2/M6 미제출 회원 대댓글 API 직접 호출 차단 | 403 거부 + 대댓글 미생성 (목록에 마커 없음) | status=403 error=공론장이 열린 뒤에만 대댓글을 남길 수 있습니다. markerInList=false | **PASS** | 재현: B(미제출) POST /api/posts/seed-post-1/replies |
| REP-CROSS-AGENDA | §2.2/M6 다른 아젠다 해제 회원의 미해제 글 대댓글 차단 | 403 | status=403 error=공론장이 열린 뒤에만 대댓글을 남길 수 있습니다. | **PASS** | - |
| REP-NONEXIST | §2.2 존재하지 않는 postId 대댓글 404 | 404 | status=404 | **PASS** | - |
| REP-TRIM1-EMPTY | §2.4 (PM: 대댓글 trim 2~1,000자) 대댓글 trim 1자/빈값 차단 | 둘 다 400 | trim1=400 empty=400 error=대댓글은 2자 이상이어야 합니다 | **PASS** | - |
| REP-2CHAR | §2.4 (PM 기준) 대댓글 trim 정확히 2자 허용 | 201 | status=201 body=ab | **PASS** | - |
| REP-1000 | §2.4 (PM 기준) 대댓글 정확히 1,000자 허용 | 201 | status=201 savedLen=1000 | **PASS** | - |
| REP-1001 | §2.4 (PM 기준) 대댓글 1,001자 차단 | 400 | status=400 error=대댓글은 2자 이상이어야 합니다 | **PASS** | 초과 사유인데도 메시지가 '2자 이상이어야 합니다'로만 표시되는 문구 문제(Minor)는 발견 문제에 기록 |
| REP-OK | §2.2/M6 해제 후 대댓글 정상 작성·열람 (선택 작성) | 201 생성, 해제 목록에 표시 | status=201 replyIdPresent=true visibleInList=true | **PASS** | - |
| REPORT-OTHER-POST | §1 M7 타인 글 신고 접수 (신고수 미노출) | 201 {id,status:received}만, 응답에 count류 없음 | status=201 keys=id,status statusField=received rawHasCount=false | **PASS** | - |
| REPORT-OTHER-REPLY | §1 M7 타인 대댓글 신고 접수 | 201 received | status=201 reportStatus=received | **PASS** | - |
| REPORT-LOCKED | §1 M7/§2 미제출 회원 신고 차단 | 403 | status=403 error=공론장이 열린 뒤에만 신고할 수 있습니다. | **PASS** | - |
| REPORT-SELF-POST | §2.5/M7 (PM 확정: 본인 글 신고 API 거부) 본인 사색 신고 API 거부 여부 | 4xx 거부 (PM 확정 기준) | status=201 body={"report":{"id":"f4c12888-06ca-430d-8771-3cc1eaa3a1eb","status":"received"}} | **FAIL** | 재현: A POST /api/reports {targetType:'post', targetId: 본인 reflection id}. 서버 handleCreateReport에 소유자 검사 없음 |
| REPORT-SELF-REPLY | §2.5/M7 (PM 확정: 본인 대댓글 신고 API 거부) 본인 대댓글 신고 API 거부 여부 | 4xx 거부 (PM 확정 기준) | status=201 body={"report":{"id":"06b0eb0c-9efc-4823-a971-70042427e98a","status":"received"}} | **FAIL** | 재현: A POST /api/reports {targetType:'reply', targetId: 본인 reply id} |
| NO-EDIT-DELETE | §2.3/§2.5 (PM 확정: 삭제 기능 없음) 사색 수정/삭제 엔드포인트 없음 + 시도 후 글 유지 | DELETE/PATCH reflections 405, DELETE post 404, PUT replies 405, 본인 글 여전히 존재 | delReflections=405 patchReflections=405 deletePost=404 putReplies=405 myStillExists=true | **PASS** | - |
| APP-GUEST-OK | §5/M9 게스트 모의 신청 접수 | 201 {id,createdAt}, 카드 필드 없음 | status=201 keys=createdAt,id | **PASS** | - |
| APP-GUEST-NOEMAIL | §5/M9 게스트 이메일 없는 신청 차단 | 400 | status=400 error=이메일을 올바르게 입력해 주세요. | **PASS** | - |
| APP-LOGGEDIN | §5/M9 로그인 사용자 신청 (이메일 자동) | 201 | status=201 | **PASS** | - |
| APP-CARD-FIELD-PROBE | §5 F2 카드 필드를 섞어 보내도 수집·반환하지 않음 | 201, 응답에 카드번호 에코 없음. DB applications에 카드 컬럼/값 없음은 APP-DB에서 확인 | status=201 responseEchoesCard=false | **PASS** | - |
| M8-ADMIN-HIDE | §1 M8 운영자 숨김: 토큰 검증 + 숨긴 글 목록/대댓글/신고에서 제외 | 잘못된/없는 토큰 401, 정상 토큰 200, 이후 목록에서 제외, 숨긴 글 대댓글·신고 404, 없는 글 숨김 404 | bad=401 none=401 ok=200/{"post":{"id":"seed-post-2","hidden":true}} stillVisible=false replyHidden=404 reportHidden=404 hideNonexistent=404 | **PASS** | - |
| FUNNEL-API-TIMING | §4.3 (API-proxy) API 단계 퍼널 시간 (가입→제출→해제, 브라우저 아님) | 각 단계 2xx, HTTP 왕복 기준 수 초 내 (10분 목표의 API 부분) | elapsedMs=75 unlocked=true posts=3 | **PASS** | 브라우저 10분 퍼널·375px는 FUNNEL-BROWSER NOT_RUN 참조. 본 항목은 HTTP 단계 소요만 기록 |
| STATIC-SERVE | §5 (보조) 정적 index 서빙 / 내부 파일 비노출 | / 200 디지털 커피하우스 포함, /SPEC.md·/server/server.js 404 | home=200 hasTitle=true spec=404 serverJs=404 | **PASS** | - |
| ENV-KILL | 환경 테스트 서버 프로세스 종료 | child exit 확인 후 진행 | killed=true logTail=Server listening on http://127.0.0.1:3210 | **PASS** | - |
| A1-DB-HASH | §3 A1 비밀번호 해시 저장 (scrypt, 평문 없음, 솔트 다름) | password_hash가 scrypt:<N>,<r>,<p>:<salt>:<hash> 형식, 원문 비밀번호 불포함, 동일 비번 사용자끼리 솔트 다름 | A형식=true A에평문없음=true S1형식=true S1솔트≠S2솔트=true hashLen=126 | **PASS** | - |
| AUTH-DB-NONTONG | §3/M1 약관/논총 동의 DB 저장 분리 | A(nontong=false): nontong_consent=0, consented_at null, terms_consented_at 존재. B(true): 1과 시각 존재 | A nontong=0 AconsentedAt=null Aterms=있음 B nontong=1 BconsentedAt=있음 | **PASS** | - |
| A3-A4-DB-SESSION | §3 A3/A4 세션 토큰 해시 저장 + 로그아웃 세션 삭제 | sessions.token_hash는 원문 토큰이 아닌 sha256 hex(64자), 로그아웃 사용자 F 세션 0개 | A세션수=3 토큰해시일치=true 해시형식64hex=true F로그아웃후세션수=0 | **PASS** | - |
| REPORT-DB-ROWS | §1 M7 DB reports 행 생성 여부 (타인 정상/본인 시도) | 타인 신고 행 1개(status=received). 본인 신고 시도는 행이 없어야 PM 기준 통과 | selfPostRows=1 selfReplyRows=1 otherPostRows=1 | **FAIL** | 본인 신고 행이 >0이면 REPORT-SELF-* API FAIL과 함께 소유자 검사 누락 확정 근거 |
| M4-DB-ONE-PER-AGENDA | §2.4/M4 DB DB상 아젠다당 본인 글 1개 유지 | hidden 제외 중복 (user,agenda) 0건 | duplicateGroups=0 | **PASS** | - |
| APP-DB | §5 F2/M9 DB applications 테이블 카드 저장 없음 + 접수 로그 | 카드 관련 컬럼 0개, 카드 프로브 행에 카드값 없음, application_received 이벤트 존재 | columns=id,user_id,email,source,created_at cardCols=[] probeRow={"email":"qa002-mxha7gzh-applycard@example.com","source":"qa002-cardprobe"} probeHasCard=false events=3 | **PASS** | - |

## 6. 발견한 결함 (TEST-PLAN §6.2 양식으로 요약)

### QA002-001 [Major] 본인 사색 신고가 API에서 허용됨
- 매핑: M7, PM 확정 '본인 글 신고 API 거부' / §2.5. 환경: 서버, 로그인·해제 계정 A, part1.
- 재현: A로 로그인해 part1 사색 제출 후 `POST /api/reports {"targetType":"post","targetId":<본인 reflection id>,"reason":"..."}`.
- 기대: 4xx 거부. 실제: `201 {"report":{"id":"...","status":"received"}}`, reports 행 1건 생성(REPORT-DB-ROWS에서 selfPostRows=1 확인).
- 원인(코드 확인): `handleCreateReport`에 대상 소유자 검사 없음. 권장 조치: 백엔드 담당 — target의 user_id == reporter_id이면 거부. 상태: Open.

### QA002-002 [Major] 본인 대댓글 신고가 API에서 허용됨
- 매핑: M7, PM 확정 '본인 대댓글 신고 API 거부' / §2.5. 재현: QA002-001과 동일하되 targetType=reply, 본인 reply id.
- 기대: 4xx 거부. 실제: 201 received, reports 행 1건 생성(selfReplyRows=1). 권장 조치: 백엔드 담당. 상태: Open.

### QA002-003 [Minor] 본인 대댓글에 신고 버튼이 렌더링됨 (프론트)
- 매핑: §4.2/PM 확정. 근거(정적): `app.js` `renderPostArticle`의 reply 루프가 작성자 무관하게 `data-report-reply` 버튼을 붙임. 글은 `isMine` 게이트가 있으나 대댓글 응답({id,body,nickname,createdAt})에는 mine/userId가 없어 프론트가 본인 여부를 알 수 없는 구조.
- 권장 조치: 프론트+백엔드 — 대댓글 응답에 mine 플래그 추가 또는 식별 가능한 방법 마련 후 본인 대댓글 버튼 생략, 서버는 QA002-002로 차단. 상태: Open.

### QA002-004 [Major, 게이트 §7.1-5 연동] 세션 쿠키에 Secure 속성이 없음
- 매핑: §3 A2(P0). 실제 Set-Cookie: `coffeehouse_session=<token>; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800` — Secure 없음.
- 영향: 현재 로컬 HTTP 환경에서는 동작하나, TEST-PLAN A2 기준(HTTPS 전제 Secure 필수) 미충족이며 §7.1 게이트 5 실패 사유. 권장 조치: 배포 환경(HTTPS)에서 Secure 포함, 로컬 개발은 환경변수로 분기 검토 — PM/백엔드 결정 필요. 상태: Open.

### QA002-005 [Minor] 대댓글 길이 초과 시 오류 문구가 상한을 알리지 않음
- 매핑: §2.4. 실제: 1,001자 제출 시 400 차단(기능은 정상)이나 메시지 `대댓글은 2자 이상이어야 합니다`로 하한 문구와 동일. 권장 조치: 백엔드 — 하한/상한 메시지 분리. 상태: Open.

### QA002-006 [Minor, 문서] README 글자수 표기가 PM 확정 기준과 불일치
- 매핑: §2.4. README에 '공백을 제외하고 10자 이상'으로 적혀 있으나 PM 확정·서버 코드·프론트 문구는 '앞뒤 공백 trim 후 길이(내부 공백 포함)'. 코드 동작은 PM 기준과 일치함을 REF-INTERNAL-SPACES(내부 공백 포함 11자 허용)로 확인했다. 권장 조치: 문서 담당 — README 문구 정정. 상태: Open.

## 7. 교차 확인: `server/smoke-test.mjs` (npm test)

- 실행: `npm test` → **22/22 PASS** (로컬 단독 실행이 아닌 실제 실행 결과).
- 대조: 베일 차단, 중복 409, 미제출 대댓글 403, 타인 신고 201, 관리자 숨김, 로그아웃 등 본 보고서의 PASS 항목들과 일치한다.
- 한계: 스모크 테스트는 본인 신고 거부, 쿠키 Secure, 글자수 경계값(10/2,000/2,001 등)을 검사하지 않으므로 위 FAIL 6건을 반증하지 않는다. 스모크에 해당 케이스 추가를 후속 작업으로 제안한다.

## 8. 미실행 항목 (실행한 것처럼 보고하지 않음)

- FE-FUNNEL-BROWSER: 브라우저 10분 퍼널 완주, 새로고침 상태 유지, 375px 모바일 렌더링 — 본 실행에서는 로컬 브라우저 렌더링 도구를 사용하지 않았으므로 미실행(NOT_RUN). 대체 증거로 API 단계 퍼널 시간(FUNNEL-API-TIMING, 75ms)만 기록했다. 브라우저 가용 환경에서 재실행 필요.
- FE-REFRESH-BROWSER: 브라우저 새로고침 — 미실행. 대신 /api/auth/me·아젠다 API 재조회로 세션 유지 PASS를 확인했다.

## 9. 보안상 긍정 확인 사항 (참고)

- 비밀번호는 scrypt(N=16384,r=8,p=1)+무작위 솔트로 저장되고 응답·DB 어디에도 평문이 없다(A1-DB-HASH).
- 세션 토큰 원문은 DB에 저장되지 않고 sha256 해시만 저장되며, 로그인 시 토큰이 재생성된다(A3-A4-DB-SESSION, AUTH-LOGIN-OK-A8). 로그아웃 후 이전 쿠키는 서버에서 무효화된다(A4).
- 로그인 실패 제한(10회/15분 후 429)과 실패 문구 비구분이 구현돼 있다(A9-LOGIN-RATE, A5-A6). 단 실패 제한의 수치 정책은 PM 확정 전제이며 구현 존재만 판정했다.
- 정적 서빙은 허용 목록(index.html/styles.css/app.js/favicon.ico)만 노출하고 /SPEC.md·/server/server.js는 404다(STATIC-SERVE).
- XSS는 프론트 esc() 렌더링으로 방어된다(FE-ESCAPE-XSS). API JSON 원문에 태그 문자열이 남는 것은 JSON 저장 방식의 정상 범위이며 실행 컨텍스트가 아니다.

## 10. 재현 요약

1. 임시 폴더 DB를 지정해 서버 기동: `PORT=3210 DATABASE_PATH=<임시파일> ADMIN_TOKEN=<테스트값> node server/server.js`
2. `qa002-<무작위>@example.com` 계정으로 가입→(미제출 상태로 베일·대댓글·신고 시도)→사색 제출→본인 글/대댓글 신고 시도.
3. 종료 후 임시 DB를 열어 users.password_hash 형식, sessions.token_hash, reports 행 수, applications 컬럼을 확인. 본 보고서는 이 절차로 얻은 상태코드·필드만 근거로 한다.

---
부록: 원본 실행 결과 JSON은 QA 실행 중 생성됐으나, 서버·임시 DB 정리와 함께 보고서 작성 후 임시 파일을 제거했다. 본 문서가 유일한 기록이며, 재실행 절차는 §10을 따른다.

---

## 11. QA-003 재검증 (QA002-001~006 수정 확인, 2026-12-10)

- 수행: QA·보안 검증 Agent. 방법: 임시 포트 3211(COOKIE_SECURE 미설정)과 3212(COOKIE_SECURE=true, 동일 임시 DB 파일 재사용)로 서버를 각각 기동해 HTTP 재검증 + 종료 후 임시 DB 조회 + 프론트/README 정적 판독. 서버·프론트 코드는 수정하지 않았고, 종료 후 프로세스와 임시 DB를 정리했다(TMPDB_REMOVED=true).
- 결과 요약: 총 21건 — PASS 20 / FAIL 0 / NOT_RUN 1.

### 11.1 항목별 재검증 결과

| 재검증 ID | 결함 | 항목 | 기대 결과 | 실제 결과(응답 상태·핵심 필드) | 판정 |
|---|---|---|---|---|---|
| R3-ENV1 | 환경 | 서버 기동 (미설정, 포트 3211) | health 200 | 200 | PASS |
| R3-A2-NOSECURE | QA002-004 | COOKIE_SECURE 미설정: Secure 없음, 나머지 유지 | Secure 없음 + HttpOnly/SameSite=Lax/Path=/ /Max-Age=604800 | 201, Secure=false, HttpOnly=true, SameSite=Lax=true, Path=true, MaxAge=true. 원문: `coffeehouse_session=<토큰>; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800` | PASS |
| R3-VEIL-STILL-LOCKED | 회귀 | 미제출 회원 응답 posts/replies 없음 유지 | reason=reflection_required, posts/replies/count 키 없음 | 200, reason=reflection_required, hasPosts=false, leak=false | PASS |
| R3-VEIL-GUEST | 회귀 | 미로그인 응답 posts 없음 유지 | reason=login_required, posts 없음 | 200, reason=login_required, hasPosts=false | PASS |
| R3-REF-A | 준비(M4) | A 사색 제출·해제 준비 | 201 | 201, id 있음 | PASS |
| R3-SELF-POST-REPORT | QA002-001 | 본인 사색 신고 거부 | 400 '본인의 사색은 신고할 수 없습니다.' | 400, error=본인의 사색은 신고할 수 없습니다. | PASS |
| R3-SELF-REPLY-REPORT | QA002-002 | 본인 대댓글 신고 거부 | 400 '본인의 대댓글은 신고할 수 없습니다.' | 대댓글 생성 201 → 신고 400, error=본인의 대댓글은 신고할 수 없습니다. | PASS |
| R3-OTHER-REPORT-201 | QA002-001/002 | 타인 신고 정상 접수 유지(과잉 차단 아님) | B→A 글 201, A→seed 글 201, 응답 {id,status}만 | 둘 다 201/received, keys=id,status | PASS |
| R3-REPORT-LOCKED-403 | 회귀 | 미제출 회원 신고 403 유지 | 403 | 403 공론장이 열린 뒤에만 신고할 수 있습니다. | PASS |
| R3-REPLY-ERRMSG-SPLIT | QA002-005 | 대댓글 하한/상한 오류 문구 분리 | 1자·빈값→'2자 이상', 1,001자→'최대 1,000자', 전부 400 | 1자=400/대댓글은 2자 이상이어야 합니다, 1001자=400/대댓글은 최대 1,000자까지 쓸 수 있습니다, 빈값=400/동일 하한 문구 | PASS |
| R3-MINE-FLAGS | QA002-003(서버) | replies[].mine 본인 true/타인 false, posts[].mine 유지 | 본인 대댓글 mine=true, 타인(seed) mine=false, 본인 글·타인 글 mine 판정 | myReplyMine=true, seedReplyMine=false, myPostMine=true, seedPostMine=false, replyKeys=body,createdAt,id,mine,nickname | PASS |
| R3-MINE-FROM-B | QA002-003(서버) | 타인 시점 A 대댓글 mine=false | mine=false | mine=false | PASS |
| R3-DB-REPORT-ROWS | QA002-001/002(DB) | 본인 신고 행 0건, 타인 신고 행 존재 | selfPost=0, selfReply=0, 타인 행 ≥1 | selfPostRows=0, selfReplyRows=0, A→seed=1, B→A글=1 | PASS |
| R3-ENV2 | 환경 | 서버 재기동 (COOKIE_SECURE=true, 포트 3212) | health 200 | 200 | PASS |
| R3-A2-SECURE | QA002-004 | COOKIE_SECURE=true: Secure 포함, 나머지 유지 | Secure 포함 + HttpOnly/SameSite=Lax/Path/Max-Age | 201, Secure=true, HttpOnly=true, SameSite=Lax=true, Path=true, MaxAge=true. 원문: `coffeehouse_session=<토큰>; HttpOnly; Path=/; SameSite=Lax; Secure; Max-Age=604800` | PASS |
| R3-A2-LOGIN-LOGOUT | QA002-004 | 로그인/로그아웃 쿠키 Secure 정책 일관성 | 로그인 Secure 포함, 로그아웃 만료 쿠키도 Secure + Max-Age=0 | login=200 Secure=true HttpOnly=true, logout=200 Secure=true MaxAge0=true | PASS |
| R3-CROSS-ENV-NOTE | 참고 | 동일 DB 재기동 후 기존 계정 로그인 가능 | 로그인 200 | 200 | PASS |
| R3-FE-REPLY-BTN-BRANCH | QA002-003(프론트) | 본인 대댓글 신고 버튼 생략 분기 | `if (reply.mine !== true)` 분기 + data-report-reply 존재 | branch=true, 주석 '본인 대댓글(mine:true)에는 신고 버튼을 렌더링하지 않습니다' 확인 | PASS |
| R3-README-CHAR-RULE | QA002-006 | README 글자수 문구 정정 | trim 후 기준 + 내부 공백 포함, 구 문구 없음 | trim표기=true, 내부포함=true, 구문구('공백을 제외하고 10자 이상') 잔존=false | PASS |
| R3-CODE-COOKIE-FLAG | QA002-004(코드) | COOKIE_SECURE 환경변수 분기 코드 | `process.env.COOKIE_SECURE==='true'`일 때만 Secure | flag=true, 기본값 주석 확인 | PASS |
| R3-FUNNEL-BROWSER | §4.3 | 브라우저 10분 퍼널·375px·새로고침 | 브라우저 완주 확인 | 미실행: 이번에도 로컬 브라우저 렌더링 도구를 사용하지 않았다. QA-002 NOT_RUN 2건을 승계한다. | NOT_RUN |

### 11.2 결함 상태 (QA002-001~006)

| 결함 | 내용 | 상태 | 근거 항목 |
|---|---|---|---|
| QA002-001 | 본인 사색 신고 API 허용 | **Fixed/Verified** | R3-SELF-POST-REPORT(400), R3-DB-REPORT-ROWS(selfPost=0) |
| QA002-002 | 본인 대댓글 신고 API 허용 | **Fixed/Verified** | R3-SELF-REPLY-REPORT(400), R3-DB-REPORT-ROWS(selfReply=0) |
| QA002-003 | 본인 대댓글 신고 버튼 렌더링 | **Fixed/Verified** | R3-MINE-FLAGS/R3-MINE-FROM-B(서버 mine), R3-FE-REPLY-BTN-BRANCH(프론트 생략 분기) |
| QA002-004 | 쿠키 Secure 속성 없음 | **Fixed/Verified(조건부)** | R3-A2-SECURE/R3-A2-LOGIN-LOGOUT(true 시 Secure 포함), R3-A2-NOSECURE(미설정 시 없음·정책대로) |
| QA002-005 | 대댓글 초과 오류 문구 | **Fixed/Verified** | R3-REPLY-ERRMSG-SPLIT |
| QA002-006 | README 글자수 문구 불일치 | **Fixed/Verified** | R3-README-CHAR-RULE |

### 11.3 §7 출시 게이트 재판정 (QA-003 기준)

| 게이트 | 항목 | 재판정 | 근거 |
|---|---|---|---|
| 1 | M3 Blind Veil | PASS | QA-002 본문 + QA-003 R3-VEIL-STILL-LOCKED, R3-VEIL-GUEST(회귀 없음) |
| 2 | M6 우회 차단 | PASS | QA-002 REP-BYPASS-LOCKED 등 유지 |
| 3 | M4 경계·1개 제한 | PASS | QA-002 REF-* / M4-DB-ONE-PER-AGENDA 유지 |
| 4 | M5/M8 숨김 제외 | PASS | QA-002 M8-ADMIN-HIDE 유지 |
| 5 | 인증·세션(A1 해시, A2 쿠키, A4 무효화) | **PASS(조건부)** | A1·A4 PASS(QA-002). A2는 COOKIE_SECURE=true 환경에서 Secure 포함을 확인(R3-A2-SECURE). 단, **배포 환경에서 COOKIE_SECURE=true를 설정하지 않으면 Secure가 포함되지 않으므로, 운영 배포 시 환경변수 설정이 전제 조건이다(미설정 기본값은 로컬 HTTP용 정책).** |
| 6 | 결제·비밀정보 없음 | PASS | QA-002 F1/F2/F4 유지 |
| 7 | 신고 수 비공개 | PASS | QA-002 FE-REPORT-COUNT-HIDDEN / REPORT-OTHER-POST 유지. QA-003에서 본인 신고 거부가 추가돼도 타인 신고 응답은 {id,status}만 노출(R3-OTHER-REPORT-201) |

> **재판정 결론: 실행 가능한 게이트 7개는 전부 PASS다. 단 게이트 5는 COOKIE_SECURE=true 설정이 전제인 조건부 PASS이며, 브라우저 항목(FUNNEL·REFRESH)은 여전히 NOT_RUN이라 게이트 판정 증거로 포함하지 않았다.**

### 11.4 교차 확인 (npm test)

- `npm test` 재실행 결과 **22/22 PASS** (QA-003 실행 시점 확인). 베일·신고·숨김·로그아웃 등 기존 스모크 항목이 수정 후에도 회귀 없이 통과했다.

### 11.5 미실행 (승계)

- FE-FUNNEL-BROWSER / FE-REFRESH-BROWSER: 브라우저 10분 퍼널, 375px 모바일, 새로고침 상태 유지 — 이번 재검증에서도 로컬 브라우저 렌더링 도구를 사용하지 않아 **미실행(NOT_RUN)**으로 남긴다. 실행한 것처럼 보고하지 않는다.
