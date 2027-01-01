# 디지털 커피하우스 MVP — 배포 런북 (초안)

> **상태: 초안(DRAFT)** — 실제 배포 전 리허설과 PM·법률 확인을 거치기 위한 절차 문서다. 공개 출시 승인(`APPROVED`)이 아니다.
> 작성일: 2026-12-11 (Asia/Seoul) / 현행화: 2026-12-31 (Asia/Seoul, `server/server.js`·`.env.example` 코드 확인 기준) / 근거: `README.md`, `server/server.js` 설정부, `.env.example`, `.gitignore`, `compliance/COMPLIANCE-REVIEW.md`(CMP-001)
> 표기 규칙: **[사실]** = 코드·파일 확인됨 / **[제안]** = 운영 절차 제안(확정 전)

## 0. 출시 게이트 (반드시 먼저 확인) 🔴

- **CMP-R01(개인정보처리방침·수집 고지) 및 CMP-R02(정보주체 권리 경로)는 Critical이다. 해소 전까지 공개 출시는 보류한다.** 본 런북의 기술 절차를 완료해도 이 게이트는 별도로 통과해야 한다.
  - 현행화(2026-12-31, `server/server.js` 코드 확인): 처리방침·약관·보관 정책 초안(`compliance/*-DRAFT.md`)이 있고, 회원 탈퇴(`POST /api/users/me/withdraw`)·닉네임 변경(`PATCH /api/users/me/nickname`)·논총 동의 철회(`PATCH /api/users/me/nontong-consent`)·생년월일 보정(`PATCH /api/users/me/birth-date`)·비밀번호 재설정이 코드에 구현돼 있다. 다만 **초안의 확정본 게시·가입 화면 링크 연결·외부 법률전문가 검토는 아직 진행 전**이므로 게이트는 유지한다.
- 함께 확인: CMP-R03(보관·파기 정책), R04(약관 본문), R05(논총 동의 철회), R06(연령 정책), R07(임시조치·대댓글 숨김) 해소 여부. 관련 초안: `compliance/PRIVACY-POLICY-DRAFT.md`, `TERMS-DRAFT.md`, `RETENTION-POLICY.md`, `LEGAL-REVIEW-QUESTIONS.md`. 항목별 코드 반영 현황은 `compliance/COMPLIANCE-REVIEW.md` §7 위험표의 "현재 상태" 열을 본다(법률 검토 대기).
- 공개 출시(`APPROVED`) 판정은 총괄 PM이 법률 검토 결과와 함께 별도 기록으로 내린다. 이 런북은 그 승인 문서가 아니다.

## 1. 배포 전제

- Node.js `>=22` (빌트인만 사용, `npm install` 불필요) **[사실]**
- **HTTPS 필수** **[제안·배포 전제]**: 서버 자체는 HTTP만 서빙하므로, 리버스 프록시 등에서 TLS를 종료하고 `COOKIE_SECURE=true`로 기동한다. `COOKIE_SECURE` 미설정 시 세션 쿠키에 `Secure` 속성이 붙지 않는다. **[사실]**
- 운영 데이터 DB는 신규 파일(`DATABASE_PATH`)로 시작한다. 빈 DB는 시드 샘플(사용자·글·대댓글)을 자동 생성한다. **[사실]** 시드 포함 여부는 배포 시 PM이 확정한다(CMP-R10). 시드 글은 「예시 글」 배지로 표시된다. **[사실·구현됨]**

## 2. 비밀값 준비 및 위생 규칙

### 2.1 `.env` 준비와 git 제외 확인 **[사실]**

- `.env.example`을 복사해 `.env`를 만들고 값을 채운다. `.gitignore`에 `.env`, `server/data/`, `*.db`, `*.db-shm`, `*.db-wal`가 포함돼 있어 커밋 제외 대상이다. **[사실 확인: `.gitignore`에 `node_modules/`, `.env`, `server/data/`, `*.db`, `*.db-shm`, `*.db-wal` 명시]**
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

### 2.3 배포 환경변수

| 변수 | 배포 값 | 비고 |
|---|---|---|
| `COOKIE_SECURE` | `true` | HTTPS 전제. 미설정 시 Secure 없음 **[사실]** |
| `ADMIN_TOKEN` | §2.2에서 발급한 무작위값 | 관리자 숨김 API(`X-Admin-Token`)용. 코드·문서 노출 금지. 미설정 시 해당 API는 `503` **[사실]** |
| `HOST` / `PORT` | 배포 환경에 맞춤 | 기본 `127.0.0.1:3000` **[사실]** |
| `DATABASE_PATH` | 운영 DB 경로 | 기본 `server/data/coffeehouse.db`. 우선순위: `DATABASE_PATH`(1순위) → `DB_PATH`(2순위) → 기본값(server.js:112-113). `:memory:` 지원 **[사실]** |
| `DATA_ENCRYPTION_KEY` | 32바이트 키(hex 64자 또는 base64 32바이트) | 이메일·닉네임 AES-256-GCM 암호화 + HMAC-SHA256 해시용. **운영에서는 고정된 값을 환경변수로 주입하도록 강력 권장**(백업본과 분리 보관). 미설정 시 서버가 DB 옆 `coffeehouse.db.encryption-key` 파일을 자동 생성한다(server.js:229-238, 로컬 개발용). **키를 잃으면 암호화된 이메일·닉네임을 복호화할 수 없고, `.db`만 백업하면 복원 불가** **[사실]** |
| `MASTER_EMAIL` | 마스터 계정 이메일 | 소문자 정규화. 미설정 시 마스터 기능이 꺼짐. 마스터는 `role='master'` + 현재 `MASTER_EMAIL` 일치 + `email_verified_at`(이메일 인증 완료)을 모두 만족해야 하며 로그인 세션으로 인증(`GET /api/master/members` 등) **[사실]** |
| `ALLOW_MASTER_SIGNUP` | 최초 부트스트랩 때만 `true`, 이후 미설정 | `true`이고 `MASTER_EMAIL`과 같은 이메일로 가입하면 **마스터 승격용 이메일 인증 토큰을 발급**해 인증 메일을 보냄. 가입 시 `role`은 항상 `user`이고 이메일 인증을 완료해야 `role='master'` **[사실: `handleRegister`·`isMasterUser`]** |
| `SMTP_HOST` / `SMTP_FROM` | 비밀번호 재설정·마스터 이메일 인증 메일을 보낼 때 설정 | **둘 다 있을 때만** 실제 발송. 없으면 발송하지 않고 인증은 대기 상태로 남음(비밀번호 재설정은 계정 존재 여부와 무관한 공통 안내만 반환) **[사실: `SMTP_CONFIGURED`]** |
| `SMTP_PORT` | `587`(기본) | `SMTP_SECURE=true` 또는 포트 `465`이면 TLS로 바로 연결, 아니고 서버가 STARTTLS를 지원하면 STARTTLS 업그레이드 **[사실]** |
| `SMTP_SECURE` | `false`(기본) | 위 참조 **[사실]** |
| `SMTP_USER` / `SMTP_PASS` | SMTP 계정 | 값은 코드·문서·기록에 남기지 않음 **[제안]** |
| `MAIL_FROM_NAME` | `디지털 커피하우스`(기본) | 발신자 표시 이름 **[사실]** |
| `PUBLIC_BASE_URL` | 공개 주소(예: `https://<배포주소>`) | 비밀번호 재설정 링크(`/reset-password?token=...`)와 마스터 이메일 인증 링크(`/#verify-email=...`) 앞에 붙임. 미설정 시 상대 경로 **[사실: `handlePasswordResetRequest`·`buildEmailVerificationUrl`]** |
| `TRIAL_HASH_PEPPER` | DB 밖 비밀관리 수단에 보관한 별도 pepper | 무료체험 반복 지급 방지용 이메일 HMAC 전용. 미설정 시 `DATA_ENCRYPTION_KEY`를 재사용하므로 **운영에서는 별도 설정 권장** **[사실: `trialEmailHashOf`]** |
| `TRIAL_HASH_RETENTION_DAYS` | `180`(기본) | `trial_redemption_hashes` 보관 기간(일). 1~730 범위로 보정 **[사실]** |
| `CLEANUP_INTERVAL_MS` | `3600000`(기본, 설정 불필요) | 만료 데이터 정리 배치 주기(ms). 1000 미만·잘못된 값은 기본 1시간으로 동작. 기동 시 1회는 주기와 무관하게 항상 실행 **[사실]** |
| `NODE_ENV` | `production` | `production`이면 `DEV_ECHO_RESET_LINK`를 항상 끔 **[사실: `IS_PRODUCTION`]** |
| `DEV_ECHO_RESET_LINK` | **미설정(운영 금지)** | 비운영에서만 `true`일 때 재설정 링크와 이메일 인증 링크(`/#verify-email=...`)를 응답·로그로 에코. 운영(`NODE_ENV=production`)에서는 `true`여도 동작하지 않음 **[사실]** |

### 2.4 마스터 승격(이메일 인증)과 안전한 배포 순서 **[사실: 2026-12-31 PR #4·#5]**

- 마스터 판정은 `role='master'` + 현재 `MASTER_EMAIL` 일치 + `users.email_verified_at` 존재의 세 조건입니다. 가입 시 `role`은 항상 `user`이며, `ALLOW_MASTER_SIGNUP=true`이고 `MASTER_EMAIL`과 같은 이메일로 가입하면 `email_verifications`(`purpose='master_promotion'`) 토큰이 발급되고 인증 메일이 발송됩니다(30분 유효·1회용·실패 5회 시 무효화, 시간당 재요청 계정·IP 각 3회).
- **no grandfathering(기존 마스터 예외 없음)**: 기존 DB에는 `users.email_verified_at` 컬럼만 추가되고 값을 채우지 않습니다. 업그레이드 전 `role='master'` 계정도 `email_verified_at IS NULL`이면 마스터 권한이 없습니다. 기존 마스터는 로그인 후 MY의 "마스터 이메일 인증"에서 인증 메일을 다시 요청해 링크(`/#verify-email=...`)를 열거나, SMTP 미설정 시 아래 수동 승격을 실행해야 합니다.
- **안전한 배포 순서 (반드시 이 순서로)**: **SMTP 설정 확인 → 외부 가입을 열기 전에 `MASTER_EMAIL` 계정 생성·이메일 인증(또는 SMTP 미설정 시 `promote-master.mjs` 수동 승격) → `ALLOW_MASTER_SIGNUP` 끄기 → 서비스(외부 가입) 공개**
  1. **SMTP 설정 확인 (실서버 미검증 항목)** — `SMTP_HOST`·`SMTP_FROM`·`PUBLIC_BASE_URL`로 **비밀번호 재설정 메일 1회 + 마스터 이메일 인증 메일 1회**가 실제 주소로 도착하고 링크가 동작하는지 확인한다. **이 실제 SMTP 발송은 아직 실서버(운영 환경)에서 검증된 적이 없다(로컬 가짜 SMTP로만 흐름을 검증함) — 배포 전 필수 체크 항목이다.** 메일의 인증 토큰은 `/#verify-email=...` 조각(해시)에 있고, 프론트가 읽어 POST 본문(`POST /api/auth/verify-email/confirm`, `{ token }`)으로만 보낸다(Referer·서버 접근 로그에 남지 않음). **[사실]**
  2. **`MASTER_EMAIL` 계정 선생성 + 이메일 인증 (외부 가입 공개 전)** — **`MASTER_EMAIL` 주소를 아는 제3자가 먼저 가입해 그 이메일 행을 선점하면 실제 소유자는 같은 이메일로 다시 가입할 수 없으므로, 외부 가입(가입 폼·가입 링크)을 열기 전에 `MASTER_EMAIL` 계정을 먼저 생성하고 이메일 인증까지 마친다.** `ALLOW_MASTER_SIGNUP=true`와 `MASTER_EMAIL`을 설정한 상태에서 가입 폼으로 `MASTER_EMAIL` 계정을 생성하면(가입 시 `role='user'`) 승격용 인증 메일이 발송되고, 링크(`/#verify-email=...`)를 열어 인증을 완료하면 `role='master'`·`email_verified_at`이 기록된다. 기존 DB에 이미 `MASTER_EMAIL` 계정이 있으면 배포 후 로그인해 MY의 "인증 메일 다시 보내기"(`POST /api/auth/verify-email/request`)로 재인증한다. 성공 후 `GET /api/master/members`가 200인지, DB `users.role='master'`·`email_verified_at`이 기록됐는지 확인한다. **[사실]**
     - **SMTP를 설정할 수 없으면(수동 승격)**: 같은 `MASTER_EMAIL` 계정을 먼저 만든 뒤(계정이 없으면 수동 승격은 실패한다), 서버가 쓰는 DB와 같은 경로·같은 키로 `node server/promote-master.mjs --email <MASTER_EMAIL>`를 실행한다. 대상 `user id`·현재 `role`·`email_verified_at`을 보여 주고 `yes` 입력을 요구한다(테스트·자동화는 `--yes`). `MASTER_EMAIL`과 이메일이 다르거나, 계정이 없거나, 탈퇴 계정이면 종료 코드 1로 중단한다. 승격은 `role='master'`·`email_verified_at=now`를 한 트랜잭션에서 기록하고 미사용 인증 토큰을 정리한다. DB 경로는 `DATABASE_PATH` → `DB_PATH` → `server/data/coffeehouse.db`(프로젝트 루트 기준), 키는 `DATA_ENCRYPTION_KEY` 또는 `<dbPath>.encryption-key`를 쓰며, 키가 없으면 새로 만들지 않고 실패한다. 운영 DB 전에는 백업 사본에서 먼저 리허설한다. **[사실: `server/promote-master.mjs`]**
     - 비상시 직접 SQL(백업 후, 서버 중단 상태 권장): `UPDATE users SET role='master', email_verified_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id='<user id>';`
  3. **`ALLOW_MASTER_SIGNUP` 끄기** — 마스터 인증이 끝나면 `ALLOW_MASTER_SIGNUP`을 미설정(꺼짐)으로 되돌린다. **[제안]**
  4. **서비스 공개** — 1~3이 끝나고 `GET /api/master/members`가 200으로 마스터 기능이 동작하는 것을 확인한 뒤 외부 가입을 열어 공개한다. 기존 `role='master'` 행이 `email_verified_at IS NULL`인 상태로 공개되지 않았는지 확인한다. **[사실/제안]**

## 3. DB 백업 절차

> **WAL 모드 주의 [사실: server.js:246 `PRAGMA journal_mode = WAL`]** — 서버는 SQLite를 WAL(Write-Ahead Logging) 모드로 엽니다. **서버가 실행 중일 때 `coffeehouse.db` 파일만 복사하면 아직 본 파일에 합쳐지지 않은 최근 커밋이 빠지거나, 복사한 `-wal` 파일과 내용이 어긋날 수 있습니다.** 아래 두 방법 중 하나를 씁니다.

**방법 A — 서버를 중단하고 복사 (권장·기본)**

1. **서버를 중단한다.** (WAL 파일이 본 DB에 체크포인트된 뒤 복사해야 안전하다.) **[사실]**
2. `coffeehouse.db`와 있으면 `-wal`/`-shm` 파일을 함께, **그리고 암호화 키 파일(`coffeehouse.db.encryption-key`)이 있으면 함께** 타임스탬프 폴더로 복사한다:

```powershell
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
New-Item -ItemType Directory ".\backups\$stamp" -Force
Copy-Item server\data\coffeehouse.db                ".\backups\$stamp\" -ErrorAction SilentlyContinue
Copy-Item server\data\coffeehouse.db-wal            ".\backups\$stamp\" -ErrorAction SilentlyContinue
Copy-Item server\data\coffeehouse.db-shm            ".\backups\$stamp\" -ErrorAction SilentlyContinue
Copy-Item server\data\coffeehouse.db.encryption-key ".\backups\$stamp\" -ErrorAction SilentlyContinue
```

**방법 B — 서버를 멈추지 않고 일관된 사본 만들기 (`VACUUM INTO`)**

SQLite의 `VACUUM INTO`는 현재 DB의 일관된 스냅샷을 새 파일 하나로 씁니다(WAL에 있는 커밋 포함, `-wal`/`-shm`을 따로 복사할 필요 없음). sqlite3 CLI가 있으면:

```powershell
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
New-Item -ItemType Directory ".\backups\$stamp" -Force
sqlite3 server\data\coffeehouse.db "VACUUM INTO '.\backups\$stamp\coffeehouse.db'"
Copy-Item server\data\coffeehouse.db.encryption-key ".\backups\$stamp\" -ErrorAction SilentlyContinue
```

(백업 중 짧은 잠금이 걸릴 수 있으므로 트래픽이 적은 시간에 실행한다. **[제안]**)

3. **암호화 키 백업 [사실: server.js:93-110, 229-238]** — `DATA_ENCRYPTION_KEY`를 환경변수로 두지 않으면 서버가 DB 옆에 `coffeehouse.db.encryption-key` 파일을 자동 생성한다. **`.db`만 백업해 복원하면 암호화된 이메일·닉네임(`email_enc`/`nickname_enc`)을 복호화할 수 없다.** 그래서 위 명령처럼 키 파일을 DB와 함께 복사해 보관한다. 운영에서는 고정된 `DATA_ENCRYPTION_KEY` 환경변수 설정을 **강력히 권장**하며, 그 경우 키는 백업본과 분리된 비밀관리 수단에 보관한다(값을 저장소·문서에 남기지 않음). **[사실/제안]**
4. 백업본 보관 위치·암호화·접근 권한·보관 기간(제안: 30일 롤링)은 `compliance/RETENTION-POLICY.md` §5를 따른다. 암호화 도구·보관 위치는 **[미확인 — 배포 환경 확정 시 지정]**.
5. 백업 폴더는 git 제외 대상인지 확인한다(예: `server/data/` 밖이면 `.gitignore` 추가 검토). **[제안]**

## 4. 배포 및 기동

1. 배포 전 백업(§3)을 완료하고, 배포할 코드 버전(커밋 해시)을 기록한다. **[제안]**
   - 코드 검증은 `npm test`(스모크 테스트)로 한다. **[사실]** GitHub Actions CI 워크플로(`.github/workflows/ci.yml`, `main` 푸시·모든 PR에서 Node 22로 `npm test` 실행) 템플릿은 PR #2 본문에 준비돼 있으나, GitHub App 토큰에 `workflows` 권한이 없어 **아직 저장소 브랜치에 커밋되지 않았습니다.** 저장소 관리자가 GitHub 웹에서 `.github/workflows/ci.yml`을 수동으로 추가하기 전까지 CI는 자동 실행되지 않으므로, 그때까지는 로컬에서 `npm test`를 직접 실행해 통과를 확인한다. **[사실]**
2. `.env`에 §2.3 값을 설정한다. 특히 `COOKIE_SECURE=true`, `ADMIN_TOKEN`을 확인한다.
3. 서버를 기동한다: `npm start` 또는 `node server/server.js`. **[사실]** 기동 로그의 `Server listening on http://...`를 확인한다.
   - 만료 데이터 정리: 기동 시 1회, 이후 `CLEANUP_INTERVAL_MS`(기본 1시간, 최소 1000ms)마다 `cleanupExpiredRecords()`가 `expires_at`이 지난 `sessions`·`password_resets`·`email_verifications`·`trial_redemption_hashes` 행만 삭제한다(사용자·글·댓글·신고·신청·이벤트 등은 대상이 아님). 인터벌은 `.unref()`로 프로세스 종료를 막지 않고 서버 종료(`close`) 시 `clearInterval`로 해제한다. **[사실: 2026-12-31 PR #5]**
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
- 신고 접수 → 임시조치(숨김) → 통지·소명 → 복원/삭제 결정 → 기록 보관의 운영 절차는 `pm/MODERATION-RUNBOOK.md`(초안, 외부 법률 검토 대기)를 따른다. **[현행화 2027-01-01, PR #6]**
- 논총 수록 후보 조회(`GET /api/master/anthology/candidates`)는 `ADMIN_TOKEN`이 아니라 **마스터 로그인 세션**으로 인증한다(비로그인 401, 일반 회원 403). 배포 후 마스터로 호출해 `{"candidates":[...]}`가 오는지 확인한다. **[현행화 2027-01-01, PR #6]**

### 5.3 가입·이용 플로우 검증

1. `GET /api/health` → `{"ok":true}` **[사실]**
2. 테스트 계정 가입 → 자동 로그인(Set-Cookie) 확인 → `GET /api/auth/me` 본인 정보 확인
3. 아젠다 진입 → 베일 상태(미제출 시 본문 미반환) 확인 → 사색 제출 → 공론장 해제·목록 확인
4. 대댓글 작성, 신고 접수(`received`만 반환, 신고 수 미노출) 확인
5. 모의 신청 접수 확인 (카드정보 입력란이 없고 실제 결제가 이루어지지 않는지 화면·응답으로 확인) **[사실: 현행 동작]**
6. 로그아웃 후 재접속 시 로그인 필요 상태 확인
7. 비밀번호 재설정: `POST /api/auth/password-reset/request`가 계정 존재 여부와 무관한 공통 안내를 반환하는지 확인하고(이메일 시간당 3회·IP 시간당 10회 초과 시 429), SMTP 설정 시 실제 메일이 도착해 30분 내 링크로 새 비밀번호를 설정할 수 있는지 확인한다. 설정 후 해당 계정의 기존 세션이 해제되는지도 본다. **[사실: `handlePasswordResetRequest`·`handlePasswordResetConfirm`]**
8. 마스터 이메일 인증: `MASTER_EMAIL` 계정으로 `POST /api/auth/verify-email/request` → 메일 링크(`/#verify-email=...`) 열기 → `POST /api/auth/verify-email/confirm`(본문 `{ token }`) 후 `GET /api/auth/me`의 `isMaster: true`·`GET /api/master/members` 200을 확인한다. `MASTER_EMAIL`이 아닌 계정의 재요청은 403, 만료·재사용 토큰은 400인지도 본다. **[사실: `handleEmailVerificationRequest`·`handleEmailVerificationConfirm`]**

### 5.4 검증 기록 **[제안]**

- 각 항목의 통과/실패와 상태코드, Set-Cookie 속성 유무, 배포 커밋 해시를 기록으로 남긴다. 비밀값·비밀번호는 기록하지 않는다.

## 6. 복구 리허설 절차

운영 DB를 건드리지 않고 별도 경로에서 복구를 연습한다. **[제안: 분기 1회]**

1. 서버를 중단하고 §3 방식으로 백업본(3개 파일)을 복사해 스테이징 폴더에 둔다.
2. `DATABASE_PATH`를 스테이징 DB로 지정해 별도 포트(`PORT`)로 서버를 기동한다.
3. §5의 핵심 항목(health·로그인·목록 조회)이 복구본에서도 동작하는지 확인한다.
4. 리허설용 사본·테스트 계정은 종료 후 파기한다(백업본 파기 규칙은 `RETENTION-POLICY.md` §5 참조).

### 6.1 스키마 마이그레이션 리허설 (백업 사본에서만) **[제안]**

스키마 마이그레이션의 원본(source of truth)은 `server/server.js`의 **서버 기동 시 마이그레이션 블록**이다. 새 버전 서버를 기동하면 기존 DB에 필요한 `CREATE TABLE IF NOT EXISTS`·`ALTER TABLE`·인덱스 생성·평문 이메일/닉네임 암호화 변환이 자동으로 적용된다. **[사실]** 운영 DB에 바로 적용하지 말고 아래 순서로 백업 사본에서 먼저 확인한다.

1. 서버를 중단하고 §3 방법 A로 DB 파일(`coffeehouse.db`, 있으면 `-wal`/`-shm`, 있으면 `coffeehouse.db.encryption-key`)을 백업한다.
2. 백업본을 작업용 폴더(예: `.\staging\`)에 복사한다. `server/data/`의 원본 파일은 건드리지 않는다. (암호화 키 파일 `coffeehouse.db.encryption-key`를 쓰는 환경이면 사본 옆에 함께 둔다.)
3. 리허설용 포트와 `DATABASE_PATH`를 사본으로 지정하고 **운영과 같은 키**를 넘겨 새 버전 서버를 기동한다. 같은 `DATA_ENCRYPTION_KEY` 환경변수를 쓰거나, 같은 `coffeehouse.db.encryption-key` 파일을 사본과 함께 둔다. **키가 다르면 암호화된 이메일·닉네임을 복호화하지 못한다.**

```powershell
$env:DATABASE_PATH = "C:\path\to\staging\coffeehouse.db"
$env:PORT = "3100"
node server/server.js
```

4. 기동 로그에 마이그레이션 실패 경고(`... 마이그레이션에 실패했습니다`)가 없는지 확인하고, 사본에서 `GET /api/health` → `{"ok":true}`, 기존 계정 로그인, 아젠다 목록 조회가 동작하는지 확인한다.
   - PR #4 마이그레이션 확인: 기존 DB에 `users.email_verified_at` 컬럼이 NULL로 추가되고(no grandfathering — 기존 `role='master'`도 값이 비어 마스터 권한이 해제됨), `agenda_proposals.proposer_id`의 NOT NULL 제약이 nullable로 바뀌어 기존 행이 보존됩니다. 사본 기동 후 `PRAGMA table_info(users)`·`PRAGMA table_info(agenda_proposals)`와 `SELECT id, role, email_verified_at FROM users WHERE role='master'`로 확인한다. **[사실: `server/server.js` 기동 마이그레이션]**
   - 리허설 사본에서도 `MASTER_EMAIL` 계정 재인증(또는 `node server/promote-master.mjs --email <MASTER_EMAIL> --yes`)을 실행해 마스터 기능(`GET /api/master/members` 200)이 복구되는지 확인한다. **[제안]**
5. (선택) 서버 기동 없이 레거시 `users.trial_started_at` 컬럼만 단독으로 확인·추가해야 할 때는 통합 보조 스크립트를 **사본 경로에만** 실행한다. 실패하면 트랜잭션을 롤백하고 종료 코드 1로 끝난다. **[사실: `migrate-database.mjs`]**

```powershell
node migrate-database.mjs "C:\path\to\staging\coffeehouse.db"
# 또는 $env:DATABASE_PATH 를 사본으로 지정한 뒤: node migrate-database.mjs
```

6. 리허설이 끝나면 리허설용 사본과 `staging` 폴더를 파기한다(보관 규칙은 `RETENTION-POLICY.md` §5). 운영 반영은 §4 배포 절차로 진행한다.

## 7. 롤백 절차

1. 이상이 확인되면 서버를 중단한다.
2. 코드: 배포 전 커밋으로 되돌리고 재기동한다. 데이터 스키마 변경이 동반된 배포였다면 DB도 함께 롤백해야 한다. **[제안]**
3. DB: 중단 상태에서 배포 전 백업본 3개 파일을 원래 위치로 복원한 뒤 기동한다.
4. 롤백 후에도 §5(특히 Set-Cookie·health·가입 플로우)를 재검증한다. 롤백 사유와 검증 결과를 기록한다. **[제안]**

## 8. 비밀값 위생 체크리스트 (배포 시마다 확인) **[제안]**

- [ ] `.env`가 git 추적 대상이 아님 (`git check-ignore -v .env` 확인)
- [ ] `ADMIN_TOKEN`이 코드·문서·로그에 노출되지 않음
- [ ] 백업 폴더가 git 추적 대상이 아님을 확인
- [ ] `DATA_ENCRYPTION_KEY`를 고정된 환경변수로 주입하고 백업본과 분리 보관함(미설정 시 `coffeehouse.db.encryption-key` 파일을 DB와 함께 백업; 키 분실 시 이메일·닉네임 복호화 불가)
- [ ] DB 백업은 서버 중단 후 복사(또는 `VACUUM INTO`)로 수행했고 `-wal`/`-shm`·키 파일 누락이 없음
- [ ] `MASTER_EMAIL` 설정 및 `ALLOW_MASTER_SIGNUP`이 마스터 계정 인증 후 꺼져 있음
- [ ] `SMTP_*`·`PUBLIC_BASE_URL` 설정 시 비밀번호 재설정 메일 1건과 마스터 이메일 인증 메일 1건이 실제 도착하고 링크가 동작함 — **실제 SMTP 발송은 아직 실서버 미검증이므로 배포 전 반드시 1회씩 실발송 확인**
- [ ] 외부 가입 공개 전 `MASTER_EMAIL` 계정 생성·이메일 인증 완료(제3자 선점 방지)
- [ ] 배포 순서(§2.4) 준수: SMTP 설정 확인 → 외부 가입 공개 전 `MASTER_EMAIL` 계정 생성·이메일 인증(또는 SMTP 미설정 시 `node server/promote-master.mjs --email <MASTER_EMAIL>` 수동 승격) → `ALLOW_MASTER_SIGNUP` 끄기 → 서비스 공개, 공개 후 `GET /api/master/members` 200 확인
- [ ] no grandfathering: 기존 `role='master'` 계정이 `email_verified_at IS NULL`인 채 남지 않음(재인증 또는 수동 승격 완료)
- [ ] `NODE_ENV=production`·`DEV_ECHO_RESET_LINK` 미설정 확인
- [ ] 테스트 계정 비밀번호를 운영 기록에 남기지 않음
- [ ] 토큰 교체·폐기 담당자와 시점을 운영 규칙으로 기록 (값은 기록하지 않음)

## 9. 미확정 사항 (배포 환경 확정 시 채울 것)

- 호스팅·HTTPS 종료 방식(리버스 프록시 종류): **[미확인]**
- 백업 암호화 방법·보관 위치·주기: **[미확인]** (제안: 암호화 보관, 30일 롤링)
- `ADMIN_TOKEN` 발급·교체·폐기 담당자: **[미확인]**
- `MASTER_EMAIL`(마스터 계정 이메일)과 최초 부트스트랩 시점: **[미확인]**
- SMTP 제공자·발신 주소(`SMTP_FROM`)·`PUBLIC_BASE_URL`: **[미확인]**
- `DATA_ENCRYPTION_KEY`·`TRIAL_HASH_PEPPER` 보관 수단: **[미확인]**
- 배포 DB 시드 포함 여부: **[미확인 — PM 확정 필요]** (CMP-R10)
- 만료 데이터 정기 정리 배치: **구현됨(2026-12-31 PR #5)** — 기동 시 1회 + 1시간(`CLEANUP_INTERVAL_MS`)마다 `sessions`·`password_resets`·`email_verifications`·`trial_redemption_hashes`의 만료 행 삭제(`RETENTION-POLICY.md` §4). 보관 기간이 법무 미확정인 데이터(회원·글·댓글·신고·신청·이벤트·닉네임 이력)는 정리 대상에서 제외
