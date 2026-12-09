import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { orgApi } from '../../../api';
import { cn } from '../../../utils/cn';

export default function PartnerSyncSection({ isDark }: { isDark: boolean }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { data } = useQuery({ queryKey: ['org', 'partner-sync-status'], queryFn: orgApi.partnerSyncStatus, refetchInterval: 60000 });
  if (!data?.enabled || data.source !== 'mssql') return null;
  const last = data.history?.[0];
  const sync = async () => {
    setBusy(true); setError('');
    try {
      await orgApi.syncPartnerOrg();
      await Promise.all([client.invalidateQueries({ queryKey: ['org'] }), client.invalidateQueries({ queryKey: ['users'] })]);
    } catch (e) {
      const message = e instanceof Error ? e.message : '동기화에 실패했습니다.';
      setError(message === 'PARTNER_SYNC_ALREADY_RUNNING' ? '이미 동기화 중입니다. 잠시 후 다시 확인해 주세요.' : '동기화에 실패했습니다. 서버의 실행 이력을 확인해 주세요.');
      await client.invalidateQueries({ queryKey: ['org', 'partner-sync-status'] });
    } finally { setBusy(false); }
  };
  return (
    <div className={cn('rounded-xl border p-3', isDark ? 'border-slate-600 bg-slate-900/40' : 'border-blue-100 bg-blue-50/50')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className={cn('text-xs font-semibold', isDark ? 'text-slate-200' : 'text-slate-700')}>
            조직 연동 · {data.schedule.enabled ? `약 ${data.schedule.intervalMinutes}분마다 자동 동기화` : '수동 동기화'}
          </div>
          <p className={cn('mt-1 mb-0 text-[11px]', isDark ? 'text-slate-400' : 'text-slate-500')}>
            기존 직원의 부서·겸직을 반영합니다. 신규 계정은 생성하지 않습니다.
          </p>
          {last && <p className={cn('mt-1 mb-0 text-[11px]', last.ok ? 'text-slate-500' : 'text-red-500')}>
            최근 실행: {new Date(last.finishedAt).toLocaleString('ko-KR')} · {last.ok ? '완료' : '실패'}
            {last.ok && ` · 직원 갱신 ${last.usersUpdated ?? 0}명 · 계정 미연결 ${last.usersUnmatched ?? 0}명 · 이메일 없음 ${last.employeesWithoutEmail ?? 0}명`}
          </p>}
          {last?.multiDeptComplete === false && <p className="mt-1 mb-0 text-[11px] text-amber-600">겸직 원본 일부를 조회하지 못해 기존 소속을 보존했습니다.</p>}
        </div>
        <button type="button" disabled={busy} onClick={() => void sync()} className={cn('shrink-0 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50', isDark ? 'border-slate-600 text-slate-200' : 'border-blue-200 bg-white text-blue-700 hover:bg-blue-50')}>
          {busy ? '동기화 중…' : '지금 동기화'}
        </button>
      </div>
      {error && <p role="alert" className="mt-2 mb-0 text-xs text-red-500">{error}</p>}
    </div>
  );
}
