import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { runLockedPartnerSync, partnerSyncSummary } from './partnerSyncRun.js';
function fakeDb(acquired = true) {
  const events = [];
  const setting = { findUnique: async () => null, upsert: async arg => events.push(['record', JSON.parse(arg.create.value)]) };
  const tx = { $queryRaw: async () => [{ acquired }], appSetting: setting };
  return { events, appSetting: setting, $transaction: async fn => fn(tx) };
}
test('API/CLI/job share an exclusive transaction lock and record counts', async () => {
  const db = fakeDb(); const result = await runLockedPartnerSync(db, async tx => { assert.ok(tx.$queryRaw); db.events.push(['run']); return { ok: true, usersUpdated: 3, unmatchedEmails: ['private@example.com'] }; }, 'scheduled');
  assert.equal(result.ok, true);
  assert.deepEqual(db.events.map(e => e[0]), ['run', 'record']);
  const entry = db.events[1][1][0]; assert.equal(entry.trigger, 'scheduled'); assert.equal(entry.usersUpdated, 3); assert.equal(entry.unmatchedEmails, undefined);
});
test('already running: no source changes or history overwrites', async () => {
  const db = fakeDb(false); const result = await runLockedPartnerSync(db, async () => { throw new Error('must not run'); });
  assert.equal(result.reason, 'PARTNER_SYNC_ALREADY_RUNNING'); assert.equal(db.events.length, 0);
});
test('failure is recorded outside rolled back transaction without raw SQL errors', async () => {
  const db = fakeDb(); await assert.rejects(runLockedPartnerSync(db, async () => { throw new Error('secret connection detail'); }));
  assert.equal(db.events[0][1][0].error, 'PARTNER_SYNC_FAILED');
  assert.ok(!JSON.stringify(db.events).includes('secret connection detail'));
});
test('summaries exclude personal data', () => assert.deepEqual(partnerSyncSummary({ ok: true, usersUpdated: 1, identityMismatchEmails: ['private'], companyId: 'internal' }), { ok: true, usersUpdated: 1 }));
