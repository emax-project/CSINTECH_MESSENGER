import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { syncPartnerOrgUnlocked } from './syncPartnerOrg.js';

function setup(complete = true, primary = 'P') {
  const events = [];
  const user = { id: 'u', email: 'u@example.com', externalEmpId: 'hr1', departmentId: 'p', name: 'User', phone: null, jobTitle: null };
  const source = { source: 'mock', multiDeptComplete: complete, departments: [
    { deptCode: 'P', deptName: 'Primary' }, { deptCode: 'N', deptName: 'New' },
  ], employees: [{ masterId: 'hr1', email: user.email, name: user.name, deptCode: primary, multiDeptCodes: ['N'] }] };
  const db = {
    company: { upsert: async () => ({ id: 'company' }) },
    department: { findFirst: async ({ where }) => ({ id: where.externalCode === 'P' ? 'p' : 'n' }), update: async ({ where, data }) => { assert.equal(data.sortOrder, undefined); return { id: where.id }; } },
    user: { findMany: async () => [user], update: async () => events.push('profile') },
    userAffiliation: { findMany: async () => [{ departmentId: 'p' }, { departmentId: 'old' }], upsert: async () => events.push('add'), deleteMany: async () => events.push('remove') },
  };
  return { events, db, source };
}
async function run(ctx, opts = {}) {
  const old = process.env.PARTNER_ORG_SOURCE;
  process.env.PARTNER_ORG_SOURCE = 'mock';
  try { return await syncPartnerOrgUnlocked(opts, ctx.db, async () => ctx.source); }
  finally { if (old === undefined) delete process.env.PARTNER_ORG_SOURCE; else process.env.PARTNER_ORG_SOURCE = old; }
}
test('successful full snapshot adds current concurrent department and removes expired one', async () => {
  const ctx = setup(); const result = await run(ctx);
  assert.deepEqual(ctx.events, ['add', 'remove']);
  assert.ok('affiliationsAdded' in result); assert.equal(result.affiliationsAdded, 1); assert.ok('affiliationsRemoved' in result); assert.equal(result.affiliationsRemoved, 1);
});
test('partial snapshot never removes existing concurrent memberships', async () => {
  const ctx = setup(false); const result = await run(ctx);
  assert.deepEqual(ctx.events, ['add']); assert.ok('multiDeptComplete' in result); assert.equal(result.multiDeptComplete, false);
});
test('unresolved primary department preserves all existing assignments', async () => {
  const ctx = setup(true, 'MISSING'); const result = await run(ctx);
  assert.ok('primaryDeptUnresolved' in result); assert.equal(result.primaryDeptUnresolved, 1); assert.deepEqual(ctx.events, []);
});
test('dry run performs no department/profile/affiliation writes', async () => {
  const ctx = setup(); ctx.db.company.upsert = async () => { throw new Error('must not write'); };
  const result = await run(ctx, { dryRun: true });
  assert.ok('usersMatched' in result); assert.equal(result.usersMatched, 1); assert.deepEqual(ctx.events, []);
});
test('empty source is rejected instead of replacing organization data', async () => {
  const ctx = setup(); ctx.source.departments = [];
  await assert.rejects(run(ctx), /PARTNER_SOURCE_EMPTY/); assert.deepEqual(ctx.events, []);
});
