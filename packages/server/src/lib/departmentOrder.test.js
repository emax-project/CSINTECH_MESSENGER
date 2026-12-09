import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { createDepartmentOrderHandler } from './departmentOrder.js';

function setup(admin = true, exists = true) {
  const updates = [];
  const prisma = { department: {
    findUnique: async () => exists ? { id: 'dept', sortOrder: 10 } : null,
    update: async (query) => { updates.push(query); },
  } };
  const res = { code: 200, body: null, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  const run = (body) => createDepartmentOrderHandler(prisma, async () => admin)({ params: { id: 'dept' }, body }, res);
  return { run, res, updates };
}

test('saves sparse department numbers exactly without updating siblings', async () => {
  for (const sortOrder of [0, 105, 1100, 1200, 2147483647]) {
    const ctx = setup(); await ctx.run({ sortOrder });
    assert.equal(ctx.res.code, 200);
    assert.deepEqual(ctx.updates, [{ where: { id: 'dept' }, data: { sortOrder } }]);
    assert.equal(ctx.res.body.sortOrder, sortOrder);
  }
});

test('rejects invalid values without writing', async () => {
  for (const sortOrder of [-1, 1.5, 2147483648, '105', '', null]) {
    const ctx = setup(); await ctx.run({ sortOrder });
    assert.equal(ctx.res.code, 400); assert.equal(ctx.updates.length, 0);
  }
});

test('requires administrator access', async () => {
  const ctx = setup(false); await ctx.run({ sortOrder: 105 });
  assert.equal(ctx.updates.length, 0);
});

test('returns not found for a missing department', async () => {
  const ctx = setup(true, false); await ctx.run({ sortOrder: 105 });
  assert.equal(ctx.res.code, 404); assert.equal(ctx.updates.length, 0);
});
