# 디지털 커피하우스 — 보관·파기 정책 (초안)

> **상태: 초안(DRAFT)** — 법률전문가 검토 전 문서이며, 법적 확정본이 아니다. 공개 출시 승인(`APPROVED`)이 아니다.
> 작성일: 2026-12-11 (Asia/Seoul) / 현행화: 2026-12-31 (Asia/Seoul, PR #5 만료 데이터 정리 배치 반영), 2027-01-01 (PR #6 신고·임시조치 운영 런북 `pm/MODERATION-RUNBOOK.md` 링크) / 근거: `server/server.js` 스키마·핸들러, `compliance/COMPLIANCE-REVIEW.md` §2·CMP-R03
> 표기 규칙: **[사실]** = 코드 확인됨 / **[결정·미구현]** = PM 결정됐으나 코드에 아직 없음 / **[제안·미확정]** = PM·법률 확정 필요

## 1. 원칙

1. 개인정보는 수집 목적 달성에 필요한 기간만 보관하고, 기간 경과·목적 달성·탈퇴 시 지체 없이 파기한다. (현 코드는 만료 시각(`expires_at`)이 정해진 임시·인증 테이블 — `sessions`·`password_resets`·`email_verifications`·`trial_redemption_hashes` — 에 대해 기동 시 1회 + 주기(기본 1시간, `CLEANUP_INTERVAL_MS`)로 만료 행을 삭제하는 `cleanupExpiredRecords()` 배치를 실행한다 — **[사실: 2026-12-31 PR #5]**. 그 밖의 보관 기간은 아래 표 참조.)
2. 파기는 원칙적으로 **hard delete**(행 삭제)를 기본으로 하고, 공론장 맥락 보존이 필요한 글·대댓글에 한해 익명화(anonymize)를 적용한다.
3. 이메일은 `users.email`, `applications.email`, `events.detail` 세 곳에 중복 보관될 수 있으므로 **[사실]**, 파기·마스킹 시 세 곳을 함께 처리한다.

## 2. 항목별 보관 기간표

| 항목 | 보관 위치 | 현행 기간 [사실] | 제안 기간 [제안·미확정] | 파기 방법 | 발동 조건 |
|---|---|---|---|---|---|
| 회원정보 (이메일·닉네임·비밀번호 해시·체험시각·동의기록) | `users` | 회원 유지 중 보관. 탈퇴 시 이메일·닉네임·비밀번호·생년월일을 익명값으로 덮음 (**구현됨**) | 회원 유지 중 보관. 탈퇴 시 즉시 삭제 | hard delete / 익명화 덮어쓰기 | 탈퇴 확정 시 |
| 생년월일 | `users.birth_date` | 가입 시 수집·필수 검증 (**구현됨**) | 연령 검증 기간만. 탈퇴 시 삭제 | hard delete (NULL 처리) | 탈퇴 시 |
| 세션 | `sessions.token_hash` | **7일 TTL 확정·구현됨.** 만료 조회 시 해당 행 lazy 삭제, 로그아웃 시 삭제. 만료 행은 기동 시 + 주기 배치(`cleanupExpiredRecords`, PR #5)가 일괄 삭제 (**구현됨**) | 7일 유지 + 만료 행 정기 정리 (**구현됨**, 아래 §4) | hard delete (`DELETE FROM sessions`) | 만료·로그아웃·탈퇴 시 전 세션 삭제 |
| 비밀번호 재설정 토큰 | `password_resets.token_hash, user_id, expires_at, used_at` | 요청 시 같은 계정의 기존 행 삭제, 재설정 완료 시 다른 토큰 삭제. 토큰 유효 **30분**(`PASSWORD_RESET_TTL_MS`)이며 만료 행은 정기 배치가 삭제 (**구현됨**, PR #5) | 동일: 30분 후 파기 (임시 토큰 — 코드 TTL **[사실]**) | hard delete (`DELETE FROM password_resets WHERE expires_at <= ?`) | 만료 시 |
| 이메일 인증(마스터 승격) 토큰 | `email_verifications.token_hash, user_id, purpose, expires_at, used_at, attempts` | 토큰 유효 **30분**(`EMAIL_VERIFY_TTL_MS`)·1회용. 같은 계정·용도의 새 발급 시 이전 미사용 토큰 삭제, 탈퇴 시 삭제. 만료 행은 정기 배치가 삭제 (**구현됨**, PR #5) | 동일: 30분 후 파기 (임시 토큰 — 코드 TTL **[사실]**) | hard delete (`DELETE FROM email_verifications WHERE expires_at <= ?`) | 만료 시 |
| 사색·대댓글 본문 | `posts.body`, `replies.body` | 회원 유지 중 보존. 탈퇴 시 기본 익명 보존, 본인 선택 시 파기 (**구현됨**) | 회원 유지 중 보존. 탈퇴 시 기본 익명 보존, 본인 선택 시 파기 | 익명화(기본) / 파기(선택 시) | 탈퇴 시 |
| 신고 기록 | `reports.reason, reporter_id, target_type/id, status` | 정의 없음. 상태 전이 코드 없음. 탈퇴 시 `reporter_id` NULL + `reason` 비움 (**구현됨**) | [제안] 처리 완료 후 3년 | hard delete. 탈퇴 시 `reporter_id` 익명화 선행 | 기간 만료 또는 분쟁 종결 확정 시 |
| 모의 신청 | `applications.email, source, user_id` (+ `users.applied_at`) | 정의 없음. 탈퇴 시 이메일 익명화 + `user_id` NULL (**구현됨**). 멱등성은 소유자 스코프 적용됨 | [제안] 접수 후 1년 | hard delete (회원 탈퇴 시 신청 이메일 익명화) | 기간 만료 시 |
| 무료체험 반복 이용 방지 해시 (2026-12-24 추가) | `trial_redemption_hashes.email_hmac, created_at, expires_at` (계정 미연결, `user_id` 없음) | 이메일 일방향 HMAC-SHA256 해시만 저장. 탈퇴·신청 시점 기준 **기본 180일(6개월)** 후 자동 파기 — `purgeExpiredTrialHashes`가 서버 기동 시·체험 신청 전에 `expires_at <= now` 행 삭제, PR #5부터는 주기 배치 `cleanupExpiredRecords()`에도 포함 (**구현됨**). 보관 기간 `TRIAL_HASH_RETENTION_DAYS`(1~730, 기본 180) | 동일: 기본 180일 후 자동 영구 파기. **외부 법률 검토 대기** | hard delete (`DELETE FROM trial_redemption_hashes WHERE expires_at <= ?`) | 기간 만료 시. 재가입 자체는 제한하지 않고 무료체험 재지급만 차단 |
| 이벤트 로그 | `events.type, user_id, detail, created_at` | 정의 없음 (무기한). `application_received` detail에 이메일 없음 (**구현됨**). 탈퇴 시 `user_id` NULL + `detail` NULL (**구현됨**) | [제안] 1년. 이메일 포함 detail은 작성 시 마스킹하거나 동일 기간 내 파기 | hard delete. 탈퇴 시 `user_id` 익명화 또는 삭제 | 기간 만료 시 |
| 닉네임 변경 이력 | `nickname_history` | 정의 없음 (운영자 전용 보관으로 결정됨). 탈퇴 시 행 삭제 (**구현됨**) | [제안] 회원 유지 중 + 탈퇴 후 1년 | hard delete | 탈퇴 시 삭제 / 기간 만료 시 |
| 로그인 실패 기록 | 메모리 Map (`ip\|email` 키) | 최대 15분, DB 미저장, 재시작 시 소멸 [사실] | 현행 유지 (변경 제안 없음) | 자동 소멸 (파기 행위 없음) | 15분 경과·재시작 시 |
| DB 백업본 | 파일 복사본 (`coffeehouse.db`+`-wal`+`-shm`) | 방식만 문서화됨 (서버 중단 후 복사). 주기·보관 위치·암호화 미정 | [제안] 암호화 보관, 최근 30일 롤링 + 배포 전 스냅샷 별도 보관 | 암호화 백업본의 기간 만료 시 안전한 삭제 | 롤링 기준 도달 시 |

## 3. 탈퇴 시 처리 흐름 [구현됨 — ADV-001 수정 반영]

1. 탈퇴 전 화면에서 본인 사색·대댓글 목록을 보여 준다.
2. 회원이 파기를 선택한 글·대댓글은 hard delete한다. 선택하지 않은 글·대댓글은 보존하되 작성자 표시는 「탈퇴한 회원」으로 익명화하고, 계정 연결(`user_id`→회원 식별 정보)을 끊는다.
3. 계정 행(`users`)의 식별정보는 익명값으로 덮고, 전 세션(`sessions`)을 삭제하며, 신청 기록의 이메일·`user_id`, 신고 기록의 `reporter_id`·`reason`, 닉네임 이력, 이벤트 로그의 `user_id`·`detail`은 탈퇴 트랜잭션에서 익명화/삭제한다. (ADV-001-04 수정)
4. 처리 결과는 이벤트 로그에 남기되, 개인정보 원문(이메일 등)을 포함하지 않는다. **[구현됨: `user_withdrawn` 이벤트는 파기 개수만 기록]**
5. 무료체험 이력(`trial_started_at`)이 있는 계정이면 이메일을 익명화하기 전에 이메일 일방향 HMAC-SHA256 해시를 `trial_redemption_hashes`에 기록한다(계정 미연결, 기본 180일 후 자동 파기). 이미 있던 미만료 해시 행은 삭제하지 않는다. **재가입 자체는 허용하고 무료체험 재지급만 차단한다(2026-12-24 B안, 구현됨 — 외부 법률 검토 대기).**

## 4. 만료 데이터 정기 정리 (구현됨, 2026-12-31 PR #5)

- 기동 시 1회 + 이후 주기(기본 1시간, `CLEANUP_INTERVAL_MS`, 최소 1000ms)로 `cleanupExpiredRecords()`가 `expires_at`이 지난 행을 일괄 삭제한다. **[사실: `server/server.js`]**
- 대상(만료 기준이 명확한 임시·인증 테이블만): `sessions`(7일 TTL), `password_resets`(30분 TTL), `email_verifications`(30분 TTL), `trial_redemption_hashes`(기본 180일, `TRIAL_HASH_RETENTION_DAYS`).
- 기존의 만료 조회 시 lazy 삭제(세션)·요청 시 삭제(재설정·인증 토큰)·`purgeExpiredTrialHashes()`(체험 해시)는 유지되며, 배치는 이를 대체하지 않고 보완한다.
- 삭제 건수가 0보다 크면 테이블별 건수만 로그(`[cleanup] ...`)로 남긴다(개인정보·토큰 값은 로그에 남기지 않음). 인터벌은 `.unref()`로 프로세스 종료를 막지 않고 서버 종료(`close`) 시 `clearInterval`로 해제한다. **[사실]**
- 사용자 계정·글·댓글·신고·모의 신청·이벤트·닉네임 이력 등 보관 기간이 법무 확정 전인 데이터는 이 배치의 삭제 대상에서 제외한다(각 기간은 §2의 [제안·미확정] 확정 후 별도 구현).

## 5. 백업본 규칙

1. 백업 방법: 서버를 중단한 뒤 `server/data/coffeehouse.db`와 WAL 파일(`-wal`, `-shm`)을 함께 복사한다. **[사실: README]** WAL이 있는 상태에서 본 DB만 복사하면 최근 데이터가 누락될 수 있다.
2. 보관: 암호화 여부·보관 위치·접근 권한은 **[미확인]**. 제안은 암호화 보관 + 접근자 최소화. **[제안]**
3. 파기: 제안 기간(30일 롤링) 경과 시 안전하게 삭제하고, 복구 리허설에 사용한 사본도 사용 후 파기한다. **[제안]** 분기별 복구 리허설 절차는 `pm/DEPLOYMENT-RUNBOOK.md` 참조.
4. 백업본은 본 정책의 보관 기간을 우회하는 보관 수단이 돼서는 안 된다(탈퇴·파기 요청 시 백업본 내 해당 데이터는 롤링 만료로 제거됨을 원칙으로 하되, 예외 적용 여부는 법률 확정 필요). **[미확정]**

## 6. 점검

- 본 표의 제안 기간은 PM·법률 확정 후 확정본으로 전환하고, 확정 시 실제 파기 실행 증거(배치 로그·실행 기록)를 남긴다(CMP §8.2).
- 신고 접수·임시조치·통지·복원/삭제·기록 보관의 운영 절차와 보관 기간 적용은 `pm/MODERATION-RUNBOOK.md`(초안, 외부 법률 검토 대기) §5를 따른다. 보관 기간을 확정할 때는 이 문서와 운영 런북을 같은 값으로 함께 갱신한다. **[현행화 2027-01-01, PR #6]**
- 스키마 변경(예: 생년월일 컬럼 추가, 탈퇴 익명화 컬럼) 시 본 표를 함께 갱신한다.
