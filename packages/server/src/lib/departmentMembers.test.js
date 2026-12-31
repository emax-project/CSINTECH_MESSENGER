import assert from 'node:assert/strict';
import test from 'node:test';
import { orderDepartmentMembers } from './departmentMembers.js';

const president = { id: 'president', name: '대표이사', sortOrder: 0 };
const director = { id: 'director', name: '사장', sortOrder: 1 };

test('keeps unranked affiliations after direct members and skips duplicate memberships', () => {
  const members = orderDepartmentMembers([director], [
    { user: director, sortOrder: 0 },
    { user: president, sortOrder: null },
  ]);
  assert.deepEqual(members.map(({ user, primary }) => [user.id, primary]), [
    ['director', true],
    ['president', false],
  ]);
});

test('uses the rank on the affiliation and not the rank from the primary department', () => {
  const direct = [{ ...director, sortOrder: 2 }];
  assert.deepEqual(
    orderDepartmentMembers(direct, [{ user: president, sortOrder: 1 }]).map(({ user }) => user.id),
    ['president', 'director'],
  );
  assert.deepEqual(
    orderDepartmentMembers(direct, [{ user: president, sortOrder: 3 }]).map(({ user }) => user.id),
    ['director', 'president'],
  );
});
