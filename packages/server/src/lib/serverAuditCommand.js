import { parseArgs } from 'node:util';
import { AUDIT_CSV_HEADER, AUDIT_EXPORT_MAX, auditParamsForLog, auditRowToCsv, parseAuditFilter } from './auditQuery.js';

export const AUDIT_HELP = `Server-only audit query (run inside packages/server).
  npm run audit:query -- messages --operator-id ID --reason "case number" --user-id ID --from ISO --to ISO --out result.json
  npm run audit:query -- export --operator-id ID --reason "case number" --room-id ID --from ISO --to ISO --out result.csv
  npm run audit:query -- users --operator-id ID --reason "case number" --q "name or email" --out users.json
  npm run audit:query -- rooms --operator-id ID --reason "case number" --q "room or member name" --out rooms.json
  npm run audit:query -- logs --operator-id ID --reason "case number" --out access.json

Use explicit ISO timestamps with timezone (for example 2026-12-09T00:00:00+09:00).
Messages/export require a user or room and a period (maximum 366 days).
--limit: messages 1..500 (default 100); logs 1..200 (default 50).
--q: optional content filter for messages/export.
Export is limited to 50,000 matches; split the period when truncated.
Encrypted content search scans at most 50,000 candidate messages per request.
The operator must be an active account with existing audit permission.
Output files are created exclusively (existing files are never overwritten).
Every successful lookup/export is recorded before its output is written.
This command does not open an HTTP listener or grant permissions.`;

export function parseServerAuditArgs(args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: {
    help: { type: 'boolean', short: 'h' },
    'operator-id': { type: 'string' }, reason: { type: 'string' },
    'user-id': { type: 'string' }, 'room-id': { type: 'string' },
    from: { type: 'string' }, to: { type: 'string' }, q: { type: 'string' },
    out: { type: 'string' }, limit: { type: 'string' },
  } });
  if (values.help) return { help: true };
  const [command] = positionals;
  if (positionals.length !== 1 || !['messages', 'export', 'users', 'rooms', 'logs'].includes(command)) throw new Error('COMMAND_REQUIRED: messages | export | users | rooms | logs');
  const operatorId = values['operator-id']?.trim();
  const reason = values.reason?.trim();
  if (!operatorId) throw new Error('OPERATOR_REQUIRED');
  if (!reason || reason.length > 500) throw new Error('REASON_REQUIRED: 1..500 characters');
  if (!values.out?.trim()) throw new Error('OUTPUT_REQUIRED');
  const limit = values.limit === undefined ? (command === 'logs' ? 50 : 100) : Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > (command === 'logs' ? 200 : 500)) throw new Error('INVALID_LIMIT');
  let filter;
  if (command === 'messages' || command === 'export') {
    const parsed = parseAuditFilter({ userId: values['user-id'], roomId: values['room-id'], from: values.from, to: values.to, q: values.q });
    if (parsed.error) throw new Error(parsed.error);
    filter = parsed.filter;
  }
  if (['users', 'rooms'].includes(command) && !values.q?.trim()) throw new Error('SEARCH_TERM_REQUIRED');
  return { command, operatorId, reason, out: values.out.trim(), limit, q: values.q?.trim() || '', filter };
}

/** Dependencies are explicit so authorization and log-before-output can be tested without production DB access. */
export async function runServerAudit(options, { prisma, service, writeOutput, operatorContext }) {
  const operator = await prisma.user.findUnique({ where: { id: options.operatorId }, select: { id: true, disabled: true, auditGranted: true } });
  if (!operator || operator.disabled || operator.auditGranted !== true) throw new Error('AUDITOR_ONLY');
  let body;
  let count;
  let truncated = false;
  let action = 'SEARCH';
  if (options.command === 'messages' || options.command === 'export') {
    const result = await service.queryAuditRows(options.filter, options.command === 'export' ? AUDIT_EXPORT_MAX : options.limit, null);
    count = result.rows.length;
    truncated = !!result.nextBefore;
    if (options.command === 'export') {
      action = 'EXPORT';
      body = '\uFEFF' + [AUDIT_CSV_HEADER.join(','), ...result.rows.map(row => auditRowToCsv({ ...row, status: service.STATUS_LABEL[row.status] }))].join('\r\n') + '\r\n';
    } else body = JSON.stringify({ rows: result.rows, truncated, nextBefore: result.nextBefore, statusLabels: service.STATUS_LABEL }, null, 2);
  } else if (options.command === 'users') {
    const rows = await prisma.user.findMany({ where: { OR: [{ name: { contains: options.q, mode: 'insensitive' } }, { email: { contains: options.q, mode: 'insensitive' } }] }, select: { id: true, name: true, email: true }, orderBy: { name: 'asc' }, take: 20 });
    body = JSON.stringify({ users: rows }, null, 2); count = rows.length;
  } else if (options.command === 'rooms') {
    const rows = await prisma.room.findMany({ where: { OR: [{ name: { contains: options.q, mode: 'insensitive' } }, { members: { some: { user: { name: { contains: options.q, mode: 'insensitive' } } } } }] }, select: { id: true, name: true, isGroup: true, members: { select: { user: { select: { name: true } } }, take: 6 } }, orderBy: { updatedAt: 'desc' }, take: 20 });
    body = JSON.stringify({ rooms: rows }, null, 2); count = rows.length;
  } else {
    const rows = await prisma.auditAccessLog.findMany({ orderBy: { createdAt: 'desc' }, take: options.limit });
    body = JSON.stringify({ logs: rows }, null, 2); count = rows.length;
  }
  const context = { source: 'server-cli', command: options.command, reason: options.reason, operatorContext, output: options.out, truncated };
  const params = options.filter ? auditParamsForLog(options.filter, context) : JSON.stringify({ ...context, q: options.q, limit: options.limit });
  await prisma.auditAccessLog.create({ data: { userId: operator.id, action, params, resultCount: count } });
  await writeOutput(options.out, body);
  return { count, truncated };
}
