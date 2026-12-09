export function partnerSyncConfig(env = process.env) {
  const raw = Number(env.PARTNER_SYNC_INTERVAL_MINUTES || 60);
  const intervalMinutes = Number.isInteger(raw) && raw >= 1 && raw <= 1440 ? raw : 60;
  return {
    enabled: String(env.PARTNER_SYNC_ENABLED || '').trim().toLowerCase() === 'true'
      && String(env.PARTNER_ORG_SOURCE || '').trim().toLowerCase() === 'mssql',
    intervalMinutes,
    startupDelaySeconds: 60,
    createMissingUsers: false,
  };
}

/**
 * One timeout after each completed run; never overlap interval callbacks.
 * @param {{run: Function, env?: Record<string, string>, timers?: {setTimeout: Function, clearTimeout: Function}, logger?: {info: Function, error: Function}}} options
 */
export function startPartnerSyncJob({ run, env = process.env, timers = globalThis, logger = console }) {
  const config = partnerSyncConfig(env);
  let timer;
  let stopped = false;
  const schedule = delay => {
    if (stopped) return;
    timer = timers.setTimeout(tick, delay);
    timer?.unref?.();
  };
  async function tick() {
    if (stopped) return;
    try {
      const result = await run({ trigger: 'scheduled', createMissingUsers: false });
      logger.info('[partner-sync]', JSON.stringify({ ok: result.ok, skipped: result.skipped || false, usersUpdated: result.usersUpdated || 0, usersUnmatched: result.usersUnmatched || 0, employeesWithoutEmail: result.employeesWithoutEmail || 0, affiliationsAdded: result.affiliationsAdded || 0, affiliationsRemoved: result.affiliationsRemoved || 0, multiDeptComplete: result.multiDeptComplete }));
    } catch { logger.error('[partner-sync] scheduled run failed; retry on next interval'); }
    finally { schedule(config.intervalMinutes * 60000); }
  }
  if (config.enabled) {
    logger.info(`[partner-sync] enabled: ${config.intervalMinutes} minutes, initial delay 60 seconds`);
    schedule(60000);
  }
  return { config, stop() { stopped = true; if (timer) timers.clearTimeout(timer); } };
}
