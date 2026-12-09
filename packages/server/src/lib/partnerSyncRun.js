export const PARTNER_SYNC_HISTORY_KEY = 'partner_sync_history';
let notify = () => {};
export function registerPartnerSyncNotifier(fn) { notify = fn; }

/** Store only operational counters: no names, emails, credentials or raw SQL errors. */
export function partnerSyncSummary(result) {
  return Object.fromEntries(Object.entries(result).filter(([key, value]) =>
    typeof value === 'number' || ['ok', 'source', 'multiDeptComplete', 'multiDeptSources'].includes(key),
  ));
}

export async function readPartnerSyncHistory(db) {
  const row = await db.appSetting.findUnique({ where: { key: PARTNER_SYNC_HISTORY_KEY } });
  try { const value = JSON.parse(row?.value || '[]'); return Array.isArray(value) ? value : []; }
  catch { return []; }
}

async function recordRun(db, entry) {
  const history = [entry, ...await readPartnerSyncHistory(db)].slice(0, 30);
  const data = { value: JSON.stringify(history) };
  await db.appSetting.upsert({ where: { key: PARTNER_SYNC_HISTORY_KEY }, create: { key: PARTNER_SYNC_HISTORY_KEY, ...data }, update: data });
}

export async function runLockedPartnerSync(db, run, trigger = 'manual') {
  const startedAt = new Date().toISOString();
  try {
    const result = await db.$transaction(async tx => {
      const [lock] = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(742913, 1) AS acquired`;
      if (!lock.acquired) return { ok: false, skipped: true, reason: 'PARTNER_SYNC_ALREADY_RUNNING' };
      const outcome = await run(tx);
      await recordRun(tx, { startedAt, finishedAt: new Date().toISOString(), trigger, ...partnerSyncSummary(outcome) });
      return outcome;
    }, { timeout: 180000, maxWait: 5000 });
    if (result.ok) {
      try { notify(); } catch { console.warn('[partner-sync] notification failed'); }
    }
    return result;
  } catch (error) {
    try {
      await recordRun(db, { startedAt, finishedAt: new Date().toISOString(), trigger, ok: false, error: 'PARTNER_SYNC_FAILED' });
    } catch { console.error('[partner-sync] failed to record run'); }
    throw error;
  }
}
