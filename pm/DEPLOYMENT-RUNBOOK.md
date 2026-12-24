# 디지털 커피하우스 MVP — 배포 런북 (초안)

> **상태: 초안(DRAFT)** — 실제 배포 전 리허설과 PM·법률 확인을 거치기 위한 절차 문서다. 공개 출시 승인(`APPROVED`)이 아니다.
> 작성일: 2026-12-11 (Asia/Seoul) / 근거: `README.md`, `server/server.js` 설정부, `.gitignore`, `compliance/COMPLIANCE-REVIEW.md`(CMP-001)
> 표기 규칙: **[사실]** = 코드·파일 확인됨 / **[제안]** = 운영 절차 제안(확정 전)

## 0. 출시 게이트 (반드시 먼저 확인) 🔴

- **CMP-R01(개인정보처리방침·수집 고지 부재) 및 CMP-R02(정보주체 권리 경로 부재)는 Critical이다. 해소 전까지 공개 출시는 보류한다.** 본 런북의 기술 절차를 완료해도 이 게이트는 별도로 통과해야 한다.
- 함께 확인: CMP-R03(보관·파기 정책), R04(약관 본문), R05(논총 동의 철회), R06(연령 정책), R07(임시조치·대댓글 숨김) 해소 여부. 관련 초안: `compliance/PRIVACY-POLICY-DRAFT.md`, `TERMS-DRAFT.md`, `RETENTION-POLICY.md`, `LEGAL-REVIEW-QUESTIONS.md`.
- 공개 출시(`APPROVED`) 판정은 총괄 PM이 법률 검토 결과와 함께 별도 기록으로 내린다. 이 런북은 그 승인 문서가 아니다.

## 1. 배포 전제

- Node.js `>=22` (빌트인만 사용, `npm install` 불필요) **[사실]**
- **HTTPS 필수** **[제안·배포 전제]**: 서버 자체는 HTTP만 서빙하므로, 리버스 프록시 등에서 TLS를 종료하고 `COOKIE_SECURE=true`로 기동한다. `COOKIE_SECURE` 미설정 시 세션 쿠키에 `Secure` 속성이 붙지 않는다. **[사실]**
- 운영 데이터 DB는 신규 파일(`DATABASE_PATH`)로 시작한다. 빈 DB는 시드 샘플(사용자·글·대댓글)을 자동 생성한다. **[사실]** 시드 포함 여부는 배포 시 PM이 확정한다(CMP-R10). 시드 글은 「예시 글」 배지로 표시된다. **[사실·구현됨]**

## 2. 비밀값 준비 및 위생 규칙

### 2.1 `.env` 준비와 git 제외 확인 **[사실]**

- `.env.example`을 복사해 `.env`를 만들고 값을 채운다. `.gitignore`에 `.env`, `server/data/`, `*.db*`가 포함돼 있어 커밋 제외 대상이다. **[사실 확인: `.gitignore`에 `node_modules/`, `.env`, `server/data/`, `*.db`, `*.db-shm`, `*.db-wal` 명시]**
- 배포 전 확인 명령(PowerShell):

```powershell
git check-ignore -v .env server/data/coffeehouse.db   # 두 경로 모두 ignore 규칙이 나와야 한다
git status --porcelain                                  # .env·DB 파일이 변경 목록에 없어야 한다
```

- 규칙: 비밀값(`ADMIN_TOKEN` 등)을 코드·문서·채널에 평문으로 남기지 않는다. 발급·보관 담당자와 보관 위치를 기록하되 값 자체는 기록하지 않는다. **[제안]**

### 2.2 `ADMIN_TOKEN` 발급 **[사실: 환경변수 방식]**

- 강한 무작위 값 생성 (Node 빌트인 사용, 플랫폼 공통):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

- PowerShell 대안:

```powershell
[Convert]::ToBase64String((1..48 | ForEach-Object { Get-Random -Maximum 256 }))
```

- 생성한 값을 서버 `.env`의 `ADMIN_TOKEN`에 넣고 프로세스 환경변수로도 주입할 수 있게 한다. 미설정 시 관리자 숨김 API는 `503`을 반환한다. **[사실]** 토큰은 정기 교체 대상이며, 교체 절차(발급자·시점)는 운영 규칙으로 확정한다. **[제안·미확정]**

### 2.3 배포 환경변수 고정값

| 변수 | 배포 값 | 비고 |
|---|---|---|
| `COOKIE_SECURE` | `true` | HTTPS 전제. 미설정 시 Secure 없음 **[사실]** |
| `ADMIN_TOKEN` | §2.2에서 발급한 무작위값 | 코드·문서 노출 금지 |
| `HOST` / `PORT` | 배포 환경에 맞춤 | 기본 `127.0.0.1:3000` **[사실]** |
| `DATABASE_PATH` | 운영 DB 경로 | 기본 `server/data/coffeehouse.db` **[사실]** |

## 3. DB 백업 절차

1. **서버를 중단한다.** WAL 모드이므로 실행 중 본 DB 파일만 복사하면 최근 데이터가 유실될 수 있다. **[사실]**
2. 아래 3개 파일을 함께 타임스탬프 폴더로 복사한다:

```powershell
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
New-Item -ItemType Directory ".\backups\$stamp" -Force
Copy-Item server\data\coffeehouse.db      ".\backups\$stamp\" -ErrorAction SilentlyContinue
Copy-Item server\data\coffeehouse.db-wal  ".\backups\$stamp\" -ErrorAction SilentlyContinue
Copy-Item server\data\coffeehouse.db-shm  ".\backups\$stamp\" -ErrorAction SilentlyContinue
```

3. 백업본 보관 위치·암호화·접근 권한·보관 기간(제안: 30일 롤링)은 `compliance/RETENTION-POLICY.md` §5를 따른다. 암호화 도구·보관 위치는 **[미확인 — 배포 환경 확정 시 지정]**.
4. 백업 폴더는 git 제외 대상인지 확인한다(예: `server/data/` 밖이면 `.gitignore` 추가 검토). **[제안]**

## 4. 배포 및 기동

1. 배포 전 백업(§3)을 완료하고, 배포할 코드 버전(커밋 해시)을 기록한다. **[제안]**
2. `.env`에 §2.3 값을 설정한다. 특히 `COOKIE_SECURE=true`, `ADMIN_TOKEN`을 확인한다.
3. 서버를 기동한다: `npm start` 또는 `node server/server.js`. **[사실]** 기동 로그의 `Server listening on http://...`를 확인한다.
4. HTTPS 프록시가 있으면 프록시 경유 주소로 접속해 정적 파일과 폰트(`/fonts/*.woff2`)가 정상 서빙되는지 확인한다. 폰트는 자체 호스팅이며 외부 CDN에 의존하지 않는다. **[사실]**

## 5. 배포 후 검증 (smoke checks)

아래를 전부 통과해야 배포를 완료로 본다. 실패 시 §7 롤백을 검토한다.

### 5.1 `Set-Cookie` 검증 (HTTPS·`COOKIE_SECURE=true` 전제)

로그인(또는 가입) 응답의 `Set-Cookie` 헤더에 `Secure`, `HttpOnly`, `SameSite=Lax`가 포함되는지 실측한다:

```powershell
curl.exe -i -X POST https://<배포주소>/api/auth/login -H "Content-Type: application/json" -d "{\"email\":\"<테스트계정>\",\"password\":\"<비밀번호>\"}"
```

확인 항목: `coffeehouse_session=...; HttpOnly; Path=/; SameSite=Lax; Secure; Max-Age=604800` (7일). `Secure`가 없으면 `COOKIE_SECURE` 설정을 수정하고 서버를 재기동한 뒤 재검증한다. **[사실: `sessionCookieHeader` 구현 기준]**

### 5.2 관리자 API 검증

```powershell
# 토큰 미설정/오류 토큰 → 401, 정상 토큰 → 200 (테스트용 글 1건으로)
curl.exe -i -X PATCH https://<배포주소>/api/admin/posts/<글ID>/hide -H "X-Admin-Token: <ADMIN_TOKEN>"
```

- 토큰 값은 화면·로그에 남기지 않는다. 검증 기록에는 상태코드만 남긴다. **[제안]**
- 주의(2026-12-24 현행화): 관리자 API는 사색 숨김(`PATCH /api/admin/posts/:postId/hide`)과 대댓글 숨김(`PATCH /api/admin/replies/:replyId/hide`)을 모두 지원한다. 둘 다 `X-Admin-Token` 헤더로 검증하며, 토큰 미설정 시 `503`, 오류 토큰은 `401`을 반환한다. **[사실: server/server.js `handleAdminHidePost`·`handleAdminHideReply` 기준]** (구 문서의 "대댓글 숨김 없음" 표기는 코드 반영 전 기준이었음)

### 5.3 가입·이용 플로우 검증

1. `GET /api/health` → `{"ok":true}` **[사실]**
2. 테스트 계정 가입 → 자동 로그인(Set-Cookie) 확인 → `GET /api/auth/me` 본인 정보 확인
3. 아젠다 진입 → 베일 상태(미제출 시 본문 미반환) 확인 → 사색 제출 → 공론장 해제·목록 확인
4. 대댓글 작성, 신고 접수(`received`만 반환, 신고 수 미노출) 확인
5. 모의 신청 접수 확인 (카드정보 입력란이 없고 실제 결제가 이루어지지 않는지 화면·응답으로 확인) **[사실: 현행 동작]**
6. 로그아웃 후 재접속 시 로그인 필요 상태 확인

### 5.4 검증 기록 **[제안]**

- 각 항목의 통과/실패와 상태코드, Set-Cookie 속성 유무, 배포 커밋 해시를 기록으로 남긴다. 비밀값·비밀번호는 기록하지 않는다.

## 6. 복구 리허설 절차

운영 DB를 건드리지 않고 별도 경로에서 복구를 연습한다. **[제안: 분기 1회]**

1. 서버를 중단하고 §3 방식으로 백업본(3개 파일)을 복사해 스테이징 폴더에 둔다.
2. `DATABASE_PATH`를 스테이징 DB로 지정해 별도 포트(`PORT`)로 서버를 기동한다.
3. §5의 핵심 항목(health·로그인·목록 조회)이 복구본에서도 동작하는지 확인한다.
4. 리허설용 사본·테스트 계정은 종료 후 파기한다(백업본 파기 규칙은 `RETENTION-POLICY.md` §5 참조).

## 7. 롤백 절차

1. 이상이 확인되면 서버를 중단한다.
2. 코드: 배포 전 커밋으로 되돌리고 재기동한다. 데이터 스키마 변경이 동반된 배포였다면 DB도 함께 롤백해야 한다. **[제안]**
3. DB: 중단 상태에서 배포 전 백업본 3개 파일을 원래 위치로 복원한 뒤 기동한다.
4. 롤백 후에도 §5(특히 Set-Cookie·health·가입 플로우)를 재검증한다. 롤백 사유와 검증 결과를 기록한다. **[제안]**

## 8. 비밀값 위생 체크리스트 (배포 시마다 확인) **[제안]**

- [ ] `.env`가 git 추적 대상이 아님 (`git check-ignore -v .env` 확인)
- [ ] `ADMIN_TOKEN`이 코드·문서·로그에 노출되지 않음
- [ ] 백업 폴더가 git 추적 대상이 아님을 확인
- [ ] 테스트 계정 비밀번호를 운영 기록에 남기지 않음
- [ ] 토큰 교체·폐기 담당자와 시점을 운영 규칙으로 기록 (값은 기록하지 않음)

## 9. 미확정 사항 (배포 환경 확정 시 채울 것)

- 호스팅·HTTPS 종료 방식(리버스 프록시 종류): **[미확인]**
- 백업 암호화 방법·보관 위치·주기: **[미확인]** (제안: 암호화 보관, 30일 롤링)
- `ADMIN_TOKEN` 발급·교체·폐기 담당자: **[미확인]**
- 배포 DB 시드 포함 여부: **[미확인 — PM 확정 필요]** (CMP-R10)
- 만료 세션·보관 기간 만료 데이터의 정기 정리 배치: **[제안·미구현]** (`RETENTION-POLICY.md` §4)
