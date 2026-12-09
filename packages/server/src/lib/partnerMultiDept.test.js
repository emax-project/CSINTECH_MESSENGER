import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { fetchMultiDeptsFromMssql, yyyymmdd } from './partnerOrg.js';
import { diffAffiliations } from './affiliationSync.js';

function pool({ failure = false } = {}) {
  return { request() { return { input(name, type, value) { assert.equal(name, 'asOf'); assert.match(value, /^\d{8}$/); return this; }, async query(sql) {
    assert.ok(sql.includes('h.fr_dt <=') && sql.includes('h.to_dt IS NULL'));
    if (sql.includes('[HRA600]')) return { recordset: [{ masterId: '1', deptCode: 'A' }] };
    if (failure) throw new Error('connection detail');
    return { recordset: [{ masterId: '1', deptCode: 'A' }, { masterId: '1', deptCode: 'B' }] };
  } }; } };
}
test('merges cross-company and employee concurrent departments without duplicates', async () => {
  const result = await fetchMultiDeptsFromMssql(pool(), '20261209');
  assert.equal(result.complete, true); assert.deepEqual(result.byMasterId.get('1'), ['A', 'B']);
  assert.equal(result.sources.HRA120.ok, true);
});
test('a failed source preserves old affiliations while allowing known additions', async () => {
  const result = await fetchMultiDeptsFromMssql(pool({ failure: true }), '20261209');
  assert.equal(result.complete, false);
  const diff = diffAffiliations(['primary', 'old'], ['primary', ...result.byMasterId.get('1')], 'primary', result.complete);
  assert.deepEqual(diff.toRemove, []); assert.deepEqual(diff.toAdd, ['A']);
});
test('dates use Korea time even when server is UTC', () => {
  assert.equal(yyyymmdd(new Date('2026-12-08T15:00:00Z')), '20261209');
  assert.equal(yyyymmdd(new Date('2026-12-08T14:59:59Z')), '20261208');
});
