#!/usr/bin/env node
/** Read-only pre-deployment check. Do not log employee emails or source credentials. */
import 'dotenv/config';
import { syncPartnerOrg } from '../src/lib/syncPartnerOrg.js';
import { closePartnerPool } from '../src/lib/partnerMssql.js';
import { prisma } from '../src/db.js';
try {
  const result = await syncPartnerOrg({ dryRun: true, createMissingUsers: false });
  const summary = Object.fromEntries(Object.entries(result).filter(([key, value]) =>
    typeof value === 'number' || ['ok', 'dryRun', 'source', 'multiDeptComplete', 'multiDeptSources'].includes(key),
  ));
  console.log(JSON.stringify(summary, null, 2));
  if (!result.ok || ('multiDeptComplete' in result && result.multiDeptComplete === false)) {
    console.error('PARTNER_SYNC_PREFLIGHT_FAILED');
    process.exitCode = 1;
  }
} catch {
  console.error('PARTNER_SYNC_PREFLIGHT_FAILED');
  process.exitCode = 1;
} finally {
  await closePartnerPool();
  await prisma.$disconnect();
}
