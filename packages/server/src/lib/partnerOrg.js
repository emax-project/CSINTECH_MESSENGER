/**
 * 거래처 조직/사원 조회.
 * 스키마: DEPT_TREE_V, HR_EMPLOYEE_MASTER, HR_EMPLOYEE_INFO, HR_EMPLOYEE_APPOINTMENT
 */
import { getPartnerOrgSource, getPartnerPool, sql } from './partnerMssql.js';
import { fetchHrTitleMap, pickEmployeeJobTitle } from './partnerHrTitles.js';

const WORK_STATE_ACTIVE = process.env.PARTNER_WORK_STATE_ACTIVE || 'hr009100';

/** @typedef {{ deptCode: string, deptName: string, upDept: string | null, level: number, businessCode: string | null }} PartnerDept */
/** @typedef {{ masterId: string, empNo: string | null, name: string, email: string | null, phone: string | null, deptCode: string | null, positionCode: string | null, dutyCode: string | null, jobTitle?: string | null, multiDeptCodes?: string[] }} PartnerEmployee */

/** IP 열리기 전 로컬 검증용 목 데이터 */
export function getMockPartnerOrg() {
  /** @type {PartnerDept[]} */
  const departments = [
    { deptCode: 'ROOT', deptName: '본사', upDept: null, level: 1, businessCode: 'BS01' },
    { deptCode: 'DEV', deptName: '개발본부', upDept: 'ROOT', level: 2, businessCode: 'BS01' },
    { deptCode: 'DEV1', deptName: '플랫폼팀', upDept: 'DEV', level: 3, businessCode: 'BS01' },
    { deptCode: 'SALES', deptName: '영업본부', upDept: 'ROOT', level: 2, businessCode: 'BS01' },
  ];
  /** @type {PartnerEmployee[]} */
  const employees = [
    {
      masterId: '1001',
      empNo: 'E1001',
      name: '김파트너',
      email: 'partner1@example.com',
      phone: '010-1111-1111',
      deptCode: 'DEV1',
      positionCode: 'hr001100',
      dutyCode: null,
    },
    {
      masterId: '1002',
      empNo: 'E1002',
      name: '이영업',
      email: 'partner2@example.com',
      phone: '010-2222-2222',
      deptCode: 'SALES',
      positionCode: 'hr001200',
      dutyCode: null,
    },
  ];
  return { departments, employees, source: 'mock' };
}

/**
 * 오늘(yyyyMMdd) 문자열.
 * @param {Date} [now]
 */
export function yyyymmdd(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type) => parts.find((p) => p.type === type)?.value;
  return `${part('year')}${part('month')}${part('day')}`;
}

async function fetchDepartmentsFromMssql(pool) {
  const result = await pool.request().query(`
    SELECT
      DEPT_CD   AS deptCode,
      DEPT_NM   AS deptName,
      UP_DEPT   AS upDept,
      LV        AS level,
      BS_CD     AS businessCode
    FROM DEPT_TREE_V
    ORDER BY LV ASC, DEPT_CD ASC
  `);
  return (result.recordset || []).map((r) => ({
    deptCode: String(r.deptCode || '').trim(),
    deptName: String(r.deptName || '').trim() || String(r.deptCode || '').trim(),
    upDept: r.upDept == null || String(r.upDept).trim() === '' ? null : String(r.upDept).trim(),
    level: Number(r.level) || 1,
    businessCode: r.businessCode == null ? null : String(r.businessCode).trim(),
  })).filter((d) => d.deptCode);
}

/**
 * 재직 + 현재 발령 1건 기준 사원.
 * dbo.hr_date_appointment_id 가 없으면 최신 승인 발령으로 폴백.
 */
async function fetchEmployeesFromMssql(pool, asOf = yyyymmdd()) {
  const req = pool.request();
  req.input('asOf', sql.VarChar(8), asOf);
  req.input('workState', sql.VarChar(32), WORK_STATE_ACTIVE);

  let result;
  try {
    result = await req.query(`
      SELECT
        m.hr_employee_master_id AS masterId,
        m.emp_no                AS empNo,
        m.emp_name              AS name,
        i.email                 AS email,
        i.celephone             AS phone,
        a.hr_department_code    AS deptCode,
        a.position_code         AS positionCode,
        a.duty_code             AS dutyCode,
        a.rank_code             AS rankCode
      FROM HR_EMPLOYEE_MASTER m
      INNER JOIN HR_EMPLOYEE_APPOINTMENT a
        ON a.hr_employee_appointment_id = dbo.hr_date_appointment_id(m.hr_employee_master_id, @asOf)
      LEFT JOIN HR_EMPLOYEE_INFO i
        ON i.hr_employee_master_id = m.hr_employee_master_id
      WHERE m.retire_date IS NULL
        AND a.work_state_code = @workState
        AND a.approve_yn = 1
    `);
  } catch (err) {
    // 함수 미존재 등 → 최신 승인 발령 폴백
    console.warn('[partnerOrg] hr_date_appointment_id failed, fallback to latest appointment:', err?.message || err);
    const req2 = pool.request();
    req2.input('workState', sql.VarChar(32), WORK_STATE_ACTIVE);
    result = await req2.query(`
      SELECT
        m.hr_employee_master_id AS masterId,
        m.emp_no                AS empNo,
        m.emp_name              AS name,
        i.email                 AS email,
        i.celephone             AS phone,
        a.hr_department_code    AS deptCode,
        a.position_code         AS positionCode,
        a.duty_code             AS dutyCode,
        a.rank_code             AS rankCode
      FROM HR_EMPLOYEE_MASTER m
      CROSS APPLY (
        SELECT TOP 1 *
        FROM HR_EMPLOYEE_APPOINTMENT ax
        WHERE ax.hr_employee_master_id = m.hr_employee_master_id
          AND ax.approve_yn = 1
        ORDER BY ax.appointment_date DESC, ax.hr_employee_appointment_id DESC
      ) a
      LEFT JOIN HR_EMPLOYEE_INFO i
        ON i.hr_employee_master_id = m.hr_employee_master_id
      WHERE m.retire_date IS NULL
        AND a.work_state_code = @workState
    `);
  }

  return (result.recordset || []).map((r) => {
    const positionCode = r.positionCode == null || String(r.positionCode).trim() === '' ? null : String(r.positionCode).trim();
    const dutyCode = r.dutyCode == null || String(r.dutyCode).trim() === '' ? null : String(r.dutyCode).trim();
    const rankCode = r.rankCode == null || String(r.rankCode).trim() === '' ? null : String(r.rankCode).trim();
    return {
      masterId: String(r.masterId),
      empNo: r.empNo == null ? null : String(r.empNo).trim(),
      name: String(r.name || '').trim() || String(r.empNo || r.masterId),
      email: r.email == null || String(r.email).trim() === '' ? null : String(r.email).trim().toLowerCase(),
      phone: r.phone == null || String(r.phone).trim() === '' ? null : String(r.phone).trim(),
      deptCode: r.deptCode == null || String(r.deptCode).trim() === '' ? null : String(r.deptCode).trim(),
      positionCode,
      dutyCode,
      rankCode,
      jobTitle: null,
    };
  });
}

/**
 * 겸직 정보가 있는 ERP DB 이름. 그룹웨어 인사발령(HR_EMPLOYEE_APPOINTMENT)이 아니라
 * ERP DB의 HRA600(사번·부서·기간) 테이블에서 관리한다. 같은 SQL Server 안의 다른 DB라 접속 정보는 그대로 쓴다.
 * PARTNER_MSSQL_MULTI_DB 로 바꾸거나 off 로 끌 수 있다. DB 이름은 쿼리에 직접 들어가므로 식별자 문자만 허용한다.
 * @returns {string | null} 사용할 DB 이름, 끄면 null
 */
export function multiDeptDbName(env = process.env) {
  const raw = String(env.PARTNER_MSSQL_MULTI_DB ?? 'CSIN_DB').trim();
  if (!raw || raw.toLowerCase() === 'off') return null;
  if (!/^[A-Za-z0-9_]+$/.test(raw)) {
    console.warn('[partnerOrg] PARTNER_MSSQL_MULTI_DB 값이 올바르지 않아 겸직을 건너뜁니다:', raw);
    return null;
  }
  return raw;
}

/**
 * 사원별 현재 겸직 부서코드 목록(ERP HRA600·HRA120: emp_no, dept_cd, 적용 기간 fr_dt~to_dt).
 * 시작일이 지났고 종료일이 없거나 아직 지나지 않은 행만 현재 겸직으로 본다.
 * 원본이 불완전하면 확인된 겸직만 추가하고 기존 소속 제거는 하지 않는다.
 * @returns {Promise<{ byMasterId: Map<string, string[]>, complete: boolean, sources: Record<string, any> }>}
 */
export async function fetchMultiDeptsFromMssql(pool, asOf = yyyymmdd()) {
  const byMasterId = new Map();
  const db = multiDeptDbName();
  if (!db) return { byMasterId, complete: false, sources: { disabled: true } };
  const sources = {};
  let complete = true;
  // HRA600: 법인별 겸직 / HRA120: 사원 겸직. 두 원본이 모두 정상일 때만 소속 제거를 허용한다.
  for (const table of ['HRA600', 'HRA120']) {
    try {
      const req = pool.request();
      req.input('asOf', sql.VarChar(8), asOf);
      const rs = await req.query(`
        SELECT m.hr_employee_master_id AS masterId, h.dept_cd AS deptCode
        FROM [${db}].dbo.[${table}] h
        INNER JOIN HR_EMPLOYEE_MASTER m
          ON m.emp_no COLLATE DATABASE_DEFAULT = h.emp_no COLLATE DATABASE_DEFAULT
        WHERE h.fr_dt <= CONVERT(datetime, @asOf, 112)
          AND (h.to_dt IS NULL OR h.to_dt >= CONVERT(datetime, @asOf, 112))
        ORDER BY h.sq_no
      `);
      sources[table] = { ok: true, rows: (rs.recordset || []).length };
      for (const row of rs.recordset || []) {
        const code = String(row.deptCode ?? '').trim();
        if (!code) continue;
        const key = String(row.masterId);
        const list = byMasterId.get(key) || [];
        if (!list.includes(code)) list.push(code);
        byMasterId.set(key, list);
      }
    } catch {
      complete = false;
      sources[table] = { ok: false };
      console.warn(`[partnerOrg] ${table} 조회 실패: 기존 겸직 소속은 보존합니다.`);
    }
  }
  return { byMasterId, complete, sources };
}

/**
 * @returns {Promise<{ departments: PartnerDept[], employees: PartnerEmployee[], source: string, multiDeptComplete?: boolean, multiDeptSources?: Record<string, any> }>}
 */
export async function fetchPartnerOrg() {
  const source = getPartnerOrgSource();
  if (source === 'off') {
    throw new Error('PARTNER_ORG_SOURCE=off');
  }
  if (source === 'mock') {
    return getMockPartnerOrg();
  }

  const pool = await getPartnerPool();
  const [departments, employees, titleMap, multiDepts] = await Promise.all([
    fetchDepartmentsFromMssql(pool),
    fetchEmployeesFromMssql(pool),
    fetchHrTitleMap(pool),
    fetchMultiDeptsFromMssql(pool),
  ]);
  return {
    departments,
    employees: employees.map((e) => ({
      ...e,
      jobTitle: pickEmployeeJobTitle(e, titleMap),
      multiDeptCodes: multiDepts.byMasterId.get(e.masterId) ?? [],
    })),
    source: 'mssql',
    multiDeptComplete: multiDepts.complete,
    multiDeptSources: multiDepts.sources,
  };
}
