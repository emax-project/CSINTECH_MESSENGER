#!/usr/bin/env node
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import os from 'node:os';
import { AUDIT_HELP, parseServerAuditArgs, runServerAudit } from '../src/lib/serverAuditCommand.js';

// Resolve .env relative to the script, not the caller's current directory.
config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
let prisma;
try {
  const options = parseServerAuditArgs(process.argv.slice(2));
  if (options.help) console.log(AUDIT_HELP);
  else {
    ({ prisma } = await import('../src/db.js'));
    const { createServerAuditService } = await import('../src/lib/serverAuditService.js');
    const result = await runServerAudit(options, {
      prisma,
      service: createServerAuditService(prisma),
      operatorContext: { osUser: os.userInfo().username, hostname: os.hostname() },
      writeOutput: (output, body) => writeFile(output, body, { encoding: 'utf8', flag: 'wx', mode: 0o600 }),
    });
    console.log(`Saved ${result.count} rows to ${options.out}${result.truncated ? ' (TRUNCATED: narrow the period)' : ''}`);
  }
} catch (error) {
  console.error(`Audit query failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (prisma) await prisma.$disconnect();
}
