import { isEncryptionEnabled } from './dataCrypto.js';

/** 서버 CLI 전용. HTTP 경로나 인증 토큰을 만들지 않는다. */
export function createServerAuditService(prisma) {
  const STATUS_LABEL = { NORMAL: '정상', DELETED: '삭제됨', EXPIRED: '파일 만료', ORPHAN: '계정·대화방 삭제 등' };

  function toNumber(v) {
    return typeof v === 'bigint' ? Number(v) : v ?? null;
  }

  async function logAccess(userId, action, params, resultCount) {
    await prisma.auditAccessLog.create({ data: { userId, action, params, resultCount } });
  }

  function archiveWhere(filter, before) {
    const where = { messageCreatedAt: { gte: filter.from, lte: filter.to } };
    if (before) where.messageCreatedAt = { ...where.messageCreatedAt, lt: before };
    if (filter.roomId) where.roomId = filter.roomId;
    if (filter.userId) where.senderId = filter.userId;
    return where;
  }

  /**
   * 조건에 맞는 대화(현재 메시지 + 서버 보존 원본)를 최근순으로 limit개까지 모은다.
   * 내용이 암호화되어 있으면 DB에서 직접 찾을 수 없으므로 풀어서 비교한다(최대 5만 건까지 살핀다).
   */
  async function queryAuditRows(filter, limit, before) {
    if (!filter.q || !isEncryptionEnabled()) return queryAuditRowsDb(filter, limit, before);
    const needle = filter.q.toLowerCase();
    const found = [];
    let cursor = before;
    let scanned = 0;
    let more = false;
    while (found.length <= limit && scanned < 50000) {
      const { rows, nextBefore } = await queryAuditRowsDb({ ...filter, q: '' }, 1000, cursor);
      scanned += rows.length;
      for (const row of rows) {
        if (`${row.content}\n${row.originalContent ?? ''}`.toLowerCase().includes(needle)) found.push(row);
      }
      if (!nextBefore) { more = false; break; }
      cursor = nextBefore;
      more = true;
    }
    const page = found.slice(0, limit);
    const overflow = found.length > limit;
    // 더 찾을 게 있으면 다음 조회가 이어서 살피도록 위치를 알려 준다(넘친 경우엔 보여 준 마지막 대화 다음부터)
    const nextBefore = overflow ? page[page.length - 1].createdAt : more ? cursor : null;
    return { rows: page, nextBefore };
  }

  async function queryAuditRowsDb(filter, limit, before) {
    const liveWhere = { createdAt: { gte: filter.from, lte: filter.to } };
    if (before) liveWhere.createdAt = { ...liveWhere.createdAt, lt: before };
    if (filter.roomId) liveWhere.roomId = filter.roomId;
    if (filter.userId) liveWhere.senderId = filter.userId;
    if (filter.q) {
      // 삭제된 대화는 화면용 내용이 덮어써져 있으므로 보존 원본에서도 찾는다
      const matched = await prisma.messageArchive.findMany({
        where: { ...archiveWhere(filter, before), content: { contains: filter.q, mode: 'insensitive' } },
        select: { messageId: true },
        take: 5000,
      });
      liveWhere.OR = [
        { content: { contains: filter.q, mode: 'insensitive' } },
        { id: { in: matched.map((m) => m.messageId) } },
      ];
    }

    const live = await prisma.message.findMany({
      where: liveWhere,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: { sender: { select: { name: true, email: true } } },
    });

    const archiveByMessage = new Map(
      (await prisma.messageArchive.findMany({ where: { messageId: { in: live.map((m) => m.id) } } })).map((a) => [a.messageId, a]),
    );

    // 메시지 자체가 사라진(방 삭제 등) 보존 원본
    let orphans = [];
    {
      const archives = await prisma.messageArchive.findMany({
        where: {
          ...archiveWhere(filter, before),
          ...(filter.q ? { content: { contains: filter.q, mode: 'insensitive' } } : {}),
        },
        orderBy: [{ messageCreatedAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });
      const stillThere = new Set(
        (await prisma.message.findMany({ where: { id: { in: archives.map((a) => a.messageId) } }, select: { id: true } })).map((m) => m.id),
      );
      orphans = archives.filter((a) => !stillThere.has(a.messageId));
    }

    const senderIds = [...new Set(orphans.map((a) => a.senderId))];
    const orphanSenders = new Map(
      (await prisma.user.findMany({ where: { id: { in: senderIds } }, select: { id: true, name: true, email: true } })).map((u) => [u.id, u]),
    );
    const roomIds = [...new Set([...live.map((m) => m.roomId), ...orphans.map((a) => a.roomId)])];
    const roomNames = await roomNameMap(roomIds);

    const rows = [
      ...live.map((m) => {
        const a = archiveByMessage.get(m.id);
        const status = m.deletedAt ? 'DELETED' : a?.reason === 'EXPIRED' ? 'EXPIRED' : 'NORMAL';
        const hasOriginal = status !== 'NORMAL' && a;
        return {
          id: m.id,
          createdAt: m.createdAt,
          roomId: m.roomId,
          roomName: roomNames.get(m.roomId) || '',
          senderId: m.senderId,
          senderName: m.sender?.name || '',
          senderEmail: m.sender?.email || '',
          content: m.content,
          status,
          originalContent: hasOriginal ? a.content : null,
          fileName: m.fileName || a?.fileName || null,
          fileSize: toNumber(m.fileSize ?? a?.fileSize),
          hasFile: !!(m.fileUrl || a?.fileUrl),
        };
      }),
      ...orphans.map((a) => ({
        id: a.messageId,
        createdAt: a.messageCreatedAt,
        roomId: a.roomId,
        roomName: roomNames.get(a.roomId) || '',
        senderId: a.senderId,
        senderName: orphanSenders.get(a.senderId)?.name || a.senderName || '',
        senderEmail: orphanSenders.get(a.senderId)?.email || a.senderEmail || '',
        content: a.content,
        status: 'ORPHAN',
        originalContent: a.content,
        fileName: a.fileName,
        fileSize: toNumber(a.fileSize),
        hasFile: !!a.fileUrl,
      })),
    ].sort((x, y) => y.createdAt - x.createdAt);

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    return { rows: page, nextBefore: hasMore ? page[page.length - 1].createdAt : null };
  }

  /** 방 이름: 이름이 없는 1:1 대화는 참여자 이름을 이어서 보여 준다. */
  async function roomNameMap(roomIds) {
    if (roomIds.length === 0) return new Map();
    const rooms = await prisma.room.findMany({
      where: { id: { in: roomIds } },
      select: { id: true, name: true, members: { select: { user: { select: { name: true } } }, take: 6 } },
    });
    return new Map(rooms.map((r) => [r.id, r.name || r.members.map((m) => m.user?.name).filter(Boolean).join(', ')]));
  }

  return { queryAuditRows, STATUS_LABEL };
}
