import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { parseServerAuditArgs, runServerAudit } from './serverAuditCommand.js';

const base = ['messages', '--operator-id', 'auditor', '--reason', 'case-42', '--user-id', 'target', '--from', '2026-12-09T00:00:00+09:00', '--to', '2026-12-09T23:59:59+09:00', '--out', 'result.json'];
function dependencies({ authorized = true, logFails = false } = {}) {
  const events = [];
  const prisma = {
    user: { findUnique: async () => ({ id: 'auditor', auditGranted: authorized, disabled: false }) },
    auditAccessLog: { create: async query => { events.push(['log', query]); if (logFails) throw new Error('log failed'); } },
  };
  const service = { STATUS_LABEL: { NORMAL: '정상' }, queryAuditRows: async () => { events.push(['query']); return { rows: [{ id: 'm1', createdAt: new Date('2026-12-09T01:00:00Z'), content: '=1+1', status: 'NORMAL' }], nextBefore: null }; } };
  const writeOutput = async (out, body) => { events.push(['write', out, body]); };
  return { prisma, service, writeOutput, operatorContext: { osUser: 'tester' }, events };
}

test('help works without database or operator', () => assert.deepEqual(parseServerAuditArgs(['--help']), { help: true }));
test('requires operator, reason, output, target and bounded period', () => {
  for (const key of ['--operator-id', '--reason', '--out', '--user-id', '--from', '--to']) {
    const args = [...base]; args.splice(args.indexOf(key), 2);
    assert.throws(() => parseServerAuditArgs(args));
  }
  assert.throws(() => parseServerAuditArgs([...base, '--limit', '501']), /INVALID_LIMIT/);
  assert.throws(() => parseServerAuditArgs([...base, '--unexpected', 'value']));
});
test('records operator and reason before releasing results', async () => {
  const deps = dependencies(); await runServerAudit(parseServerAuditArgs(base), deps);
  assert.deepEqual(deps.events.map(e => e[0]), ['query', 'log', 'write']);
  const log = deps.events[1][1].data;
  assert.equal(log.userId, 'auditor');
  assert.equal(JSON.parse(log.params).reason, 'case-42');
  assert.equal(JSON.parse(log.params).source, 'server-cli');
});
test('refuses unauthorized users without querying messages', async () => {
  const deps = dependencies({ authorized: false });
  await assert.rejects(runServerAudit(parseServerAuditArgs(base), deps), /AUDITOR_ONLY/);
  assert.equal(deps.events.length, 0);
});
test('does not output content if access log cannot be recorded', async () => {
  const deps = dependencies({ logFails: true });
  await assert.rejects(runServerAudit(parseServerAuditArgs(base), deps), /log failed/);
  assert.deepEqual(deps.events.map(e => e[0]), ['query', 'log']);
});
test('CSV export retains formula escaping and reports truncation', async () => {
  const deps = dependencies();
  deps.service.queryAuditRows = async () => ({ rows: [{ id: 'm1', createdAt: new Date(), content: '=1+1', status: 'NORMAL' }], nextBefore: new Date() });
  const result = await runServerAudit(parseServerAuditArgs(['export', ...base.slice(1)]), deps);
  assert.equal(result.truncated, true);
  assert.ok(deps.events.find(e => e[0] === 'write')[2].includes("'=1+1"));
  assert.equal(deps.events[0][1].data.action, 'EXPORT');
});
