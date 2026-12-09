export function createDepartmentOrderHandler(prisma, assertAdmin) {
  return async (req, res) => {
    try {
      if (!(await assertAdmin(req, res))) return;

      // 직접 지정한 순번은 그대로 보존한다. 다른 부서의 간격은 변경하지 않는다.
      if (Object.prototype.hasOwnProperty.call(req.body || {}, 'sortOrder')) {
        const sortOrder = req.body.sortOrder;
        if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 2147483647) {
          return res.status(400).json({ error: 'INVALID_DEPARTMENT_SORT_ORDER' });
        }
        const target = await prisma.department.findUnique({ where: { id: req.params.id } });
        if (!target) return res.status(404).json({ error: 'DEPARTMENT_NOT_FOUND' });
        await prisma.department.update({ where: { id: target.id }, data: { sortOrder } });
        return res.json({ moved: target.sortOrder !== sortOrder, sortOrder });
      }

      const direction = req.body?.direction;
      if (direction !== 'up' && direction !== 'down') {
        return res.status(400).json({ error: "direction must be 'up' or 'down'" });
      }

      const target = await prisma.department.findUnique({ where: { id: req.params.id } });
      if (!target) return res.status(404).json({ error: 'DEPARTMENT_NOT_FOUND' });

      const siblings = await prisma.department.findMany({
        where: { companyId: target.companyId, parentId: target.parentId ?? null },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      const index = siblings.findIndex((d) => d.id === target.id);
      const swapWith = direction === 'up' ? index - 1 : index + 1;
      if (swapWith < 0 || swapWith >= siblings.length) {
        return res.json({ moved: false, reason: 'ALREADY_AT_EDGE' });
      }

      const reordered = [...siblings];
      [reordered[index], reordered[swapWith]] = [reordered[swapWith], reordered[index]];
      await prisma.$transaction(
        reordered.map((d, i) =>
          prisma.department.update({ where: { id: d.id }, data: { sortOrder: i + 1 } }),
        ),
      );
      return res.json({ moved: true });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to reorder department' });
    }
  };
}
