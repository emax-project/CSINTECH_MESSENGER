// Preserve the old direct-first order until a department is explicitly reordered.
export function orderDepartmentMembers(directUsers, affiliations) {
  const directIds = new Set(directUsers.map((user) => user.id));
  return [
    ...directUsers.map((user) => ({ user, sortOrder: user.sortOrder, primary: true })),
    ...affiliations
      .filter(({ user }) => !directIds.has(user.id))
      .map(({ user, sortOrder }) => ({ user, sortOrder, primary: false })),
  ].sort((a, b) =>
    (a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity) ||
    a.user.name.localeCompare(b.user.name, 'ko') ||
    a.user.id.localeCompare(b.user.id)
  );
}
