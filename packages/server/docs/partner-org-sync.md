# 거래처 MSSQL 조직도 연동 (feature/partner-mssql-org)

## 개요
- 채팅/로그인은 PostgreSQL 유지
- 조직(회사·부서)과 User의 부서 매핑을 거래처 MSSQL(또는 mock)에서 동기화
- 기본: 메신저 계정 **자동 생성 안 함** (이메일로 매칭된 User만 `departmentId` 갱신)
- `--create-users` / `createMissingUsers: true`: 이메일·이름이 있는 재직자 계정 생성 후 매핑
  - 초기 비밀번호: `PARTNER_DEFAULT_PASSWORD` (운영자가 지정해야 함)

## 조인 (거래처 스키마)
- 마스터 ↔ INFO / 발령: `hr_employee_master_id`
- 발령 ↔ 부서: `hr_department_code` = `DEPT_TREE_V.DEPT_CD`
- 재직: `retire_date IS NULL` AND `work_state_code = hr009100`
- 현재 발령: `dbo.hr_date_appointment_id(master_id, yyyymmdd)` (실패 시 최신 승인 발령 폴백)

## 환경 변수
`packages/server/.env.example` 참고.

```bash
PARTNER_ORG_SOURCE=mock   # 또는 mssql
```

## 로컬 검증 (IP 없이)
```bash
cd packages/server
# 스키마 반영
npx prisma migrate deploy   # 또는 db push
npx prisma generate

# .env 에 PARTNER_ORG_SOURCE=mock
npm run partner:org:sync:dry
npm run partner:org:sync
```

관리자 API:
- `GET /org/partner-sync/status`
- `POST /org/partner-sync` body `{ "dryRun": true }`
- `POST /org/partner-sync` body `{ "createMissingUsers": true }`

## 실제 MSSQL
1. 접속 경로
   - **이맥스 등 외부에서 검증**: 공인 IP를 거래처 방화벽에 등록 후 `121.143.3.163:9213` (내부 `192.168.123.211:1433`)
   - **거래처 망에 메신저 배포 시**: 같은 망에서 `192.168.123.211:1433` 직접 사용 (9213 불필요)
   - `9210`은 WEB RDP(GW 서버)이며 MS-SQL·메신저 API 포트가 아님
2. `.env` / Docker `environment` 에 `PARTNER_ORG_SOURCE=mssql` + `PARTNER_MSSQL_*` 설정
3. `npm run partner:org:sync` (부서만 / 기존 계정 매핑)
4. 계정까지 만들려면: `npm run partner:org:sync:users`
5. 로그인: LDAP가 꺼져 있으면 거래처 이메일 + `PARTNER_DEFAULT_PASSWORD`(운영자가 지정한 값).
   LDAP를 켜면(`LDAP_ENABLED=true`) 로컬 초기 비밀번호는 쓰지 않고 Synology `uid`로 인증한다. 자세한 내용은 [`ldap.md`](./ldap.md).

운영 이관(서버 설치·이름 변경·검증): [`docs/partner-network-migration.md`](../../../docs/partner-network-migration.md)

## Docker 배포 메모
- 이미지에 `packages/server/scripts` 포함 (`partner:org:sync` CLI)
- compose에 `PARTNER_*` 전달. 거래처 서버는 `.env.partner.example` → `.env` 후 `./scripts/deploy-partner-server.sh`


## 시간 단위 자동 동기화

CSINTECH Docker 배포는 MSSQL 원본을 사용하는 경우 아래 기본값으로 정기 동기화를 시작한다.
서버 기동 60초 뒤 첫 실행하고, 실행이 끝난 뒤 설정한 간격을 두고 다시 실행한다.
운영 적용 전 DB 백업과 드라이런 결과 확인이 필요하다.

```env
PARTNER_SYNC_ENABLED=true
PARTNER_SYNC_INTERVAL_MINUTES=60
```

- 코드 단독 실행에서는 명시적으로 `PARTNER_SYNC_ENABLED=true`를 넣어야 켜진다. `off`/`mock` 원본에서는 실행하지 않는다.
- 기존 계정만 갱신한다. 이메일이 없거나 계정이 없는 직원은 자동 생성하지 않고 누락 건수로 기록한다.
- 기본 소속은 그룹웨어 인사발령, 겸직은 ERP `HRA600`(법인별 겸직)과 `HRA120`(사원겸직내역)을 합쳐 반영한다.
- 겸직은 한국 날짜 기준 적용 기간 안의 부서만 반영한다. 같은 부서는 중복 표시하지 않는다.
- 두 겸직 원본 중 하나라도 조회가 실패하면 확인된 소속만 추가하고 기존 소속은 제거하지 않는다. 본부서 코드를 못 찾은 직원도 기존 배치를 보존한다.
- ERP의 체크박스 자체를 조회하지 않는다. 실제 겸직 행(사번·부서·적용 기간)이 저장돼 있어야 한다.
- 전체 조직 반영과 성공 이력 저장은 하나의 PostgreSQL 트랜잭션으로 처리한다. API·CLI·정기 실행은 같은 advisory lock을 사용하며 중복 실행은 건너뛴다.
- 관리자 부서 관리 화면에서 실행 상태와 최근 실행 결과를 확인하고 **지금 동기화**를 실행할 수 있다.
- 최근 실행 요약 30건은 `AppSetting.partner_sync_history`에 남는다. 계정 이메일·비밀번호·원문 SQL 오류는 요약에 포함하지 않는다.
- 관리자 API `GET /org/partner-sync/status`는 `schedule`과 `history`를 반환한다. 중복 수동 실행은 HTTP 409다.
- 동기화 후 접속 중인 앱에 조직도 새로고침 신호를 보낸다. 외부 CLI 실행 결과는 앱을 새로 고치면 확인할 수 있다.
- 메신저에서 원본과 다른 부서·계층을 수동 지정하면 다음 동기화 때 원본 기준으로 돌아갈 수 있다. 정렬 순번과 숨김 설정은 유지한다.

초기 검증은 서버 컨테이너에서 `npm run partner:org:sync:dry`로 진행한다.
계정을 새로 만드는 `--create-users`는 정기 실행에 사용하지 않는다.
