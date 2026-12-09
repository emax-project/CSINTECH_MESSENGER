import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { partnerSyncConfig, startPartnerSyncJob } from './partnerSyncJob.js';

const enabled = { PARTNER_SYNC_ENABLED: 'true', PARTNER_ORG_SOURCE: 'mssql' };
const logger = { info() {}, error() {} };
function fakeTimers() {
  const pending = [];
  return { pending, setTimeout(fn, delay) { const job = { fn, delay }; pending.push(job); return job; }, clearTimeout(job) { pending.splice(pending.indexOf(job), 1); } };
}
test('opt-in MSSQL only, default hourly, bounded interval', () => {
  assert.equal(partnerSyncConfig({}).enabled, false);
  assert.equal(partnerSyncConfig({ ...enabled, PARTNER_ORG_SOURCE: 'mock' }).enabled, false);
  assert.equal(partnerSyncConfig(enabled).intervalMinutes, 60);
  assert.equal(partnerSyncConfig({ ...enabled, PARTNER_SYNC_INTERVAL_MINUTES: 'NaN' }).intervalMinutes, 60);
  assert.equal(partnerSyncConfig({ ...enabled, PARTNER_SYNC_INTERVAL_MINUTES: '0' }).intervalMinutes, 60);
});
test('waits 60 seconds initially; does not schedule another run while running', async () => {
  const timers = fakeTimers(); let release = (_value) => {}; let opts;
  const job = startPartnerSyncJob({ env: enabled, timers, logger, run: options => { opts = options; return new Promise(resolve => { release = resolve; }); } });
  assert.equal(timers.pending[0].delay, 60000);
  const first = timers.pending.shift(); const running = first.fn();
  assert.equal(timers.pending.length, 0);
  assert.deepEqual(opts, { trigger: 'scheduled', createMissingUsers: false });
  release({ ok: true }); await running;
  assert.equal(timers.pending[0].delay, 3600000);
  job.stop(); assert.equal(timers.pending.length, 0);
});
test('retries after failure and does not reschedule after stop', async () => {
  const timers = fakeTimers();
  const job = startPartnerSyncJob({ env: enabled, timers, logger, run: async () => { throw new Error('network'); } });
  await timers.pending.shift().fn();
  assert.equal(timers.pending.length, 1);
  job.stop(); assert.equal(timers.pending.length, 0);
});
