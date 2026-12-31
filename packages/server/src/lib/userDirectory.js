const hiddenTestAccounts = ['admin', 'test', '000001', '000002', '000003'];
const additionalTestLogins = ['test_lock', 'test_ok'];
const seedAccountEmails = [
  'hr1@test.com',
  'ga1@test.com',
  'test1@test.com',
  'test2@test.com',
  'test3@test.com',
  'dev.platform2@test.com',
  'dev.app2@test.com',
  'sales1@test.com',
  'sales2@test.com',
];

// Match listed accounts exactly. A test-like substring is not enough to hide a user.
/** @type {import('@prisma/client').Prisma.UserWhereInput} */
export const hiddenDirectoryUser = {
  OR: [
    { name: { in: hiddenTestAccounts, mode: 'insensitive' } },
    { email: { in: seedAccountEmails, mode: 'insensitive' } },
    ...[...hiddenTestAccounts, ...additionalTestLogins].map((login) => ({
      email: { startsWith: `${login}@`, mode: /** @type {const} */ ('insensitive') },
    })),
  ],
};

export const visibleDirectoryUser = { NOT: hiddenDirectoryUser };
