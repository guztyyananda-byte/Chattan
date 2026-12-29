import crypto from 'node:crypto';
import type { Express, RequestHandler } from 'express';
import { and, asc, desc, eq, inArray, isNull, notInArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  messageHiddenFor,
  messages,
  roomMembers,
  rooms,
  users,
  type UserRow,
} from '../db/schema.ts';
import { listRoomsForUser } from '../db/queries.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  buildReadableTranscript,
  MAX_BACKUP_MESSAGES_PER_ROOM,
  processChatAnalytics,
  validateBackupPayload,
  type BackupRoomItem,
  type ProcessingMessageInput,
} from '../utils/chatDataTools.ts';

export interface ChatDataRouteDeps {
  jsonUpload: RequestHandler;
  ensurePrincipalUser: (req: AuthRequest) => Promise<UserRow>;
}

async function getHiddenMessageIdSet(userId: number): Promise<Set<number>> {
  const rows = await db
    .select({ messageId: messageHiddenFor.messageId })
    .from(messageHiddenFor)
    .where(eq(messageHiddenFor.userId, userId));
  return new Set(rows.map((r) => r.messageId));
}

async function getUserRoomMeta(userId: number) {
  const roomsList = await listRoomsForUser(userId);
  return roomsList.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    isDirect: r.isDirect,
    isSelfChat: r.isSelfChat,
    isPrivate: r.isPrivate,
    memberCount: r.memberCount,
  }));
}

async function getVisibleMessagesForRooms(
  userId: number,
  roomIds: number[],
  perRoomLimit = MAX_BACKUP_MESSAGES_PER_ROOM,
) {
  if (roomIds.length === 0) return [];
  const hiddenIds = await getHiddenMessageIdSet(userId);
  const hiddenArr = [...hiddenIds];

  const conditions = [inArray(messages.roomId, roomIds), isNull(messages.deletedAt)];
  if (hiddenArr.length > 0 && hiddenArr.length <= 2000) {
    conditions.push(notInArray(messages.id, hiddenArr));
  }

  const rows = await db
    .select({
      id: messages.id,
      roomId: messages.roomId,
      userId: messages.userId,
      senderName: users.displayName,
      body: messages.body,
      messageType: messages.messageType,
      attachmentName: messages.attachmentName,
      attachmentMime: messages.attachmentMime,
      attachmentSize: messages.attachmentSize,
      isViewOnce: messages.isViewOnce,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .innerJoin(users, eq(messages.userId, users.id))
    .where(and(...conditions))
    .orderBy(desc(messages.createdAt))
    .limit(Math.min(roomIds.length * perRoomLimit, 2500));

  const filtered = hiddenArr.length > 2000 ? rows.filter((r) => !hiddenIds.has(r.id)) : rows;

  // Enforce per-room cap while keeping chronological order inside each room
  const perRoomCounts = new Map<number, number>();
  const kept: typeof filtered = [];
  for (const row of filtered) {
    const count = perRoomCounts.get(row.roomId) ?? 0;
    if (count >= perRoomLimit) continue;
    perRoomCounts.set(row.roomId, count + 1);
    kept.push(row);
  }
  return kept.reverse();
}

export async function buildFullBackupRooms(userId: number): Promise<{
  rooms: BackupRoomItem[];
  totalMessages: number;
  totalMedia: number;
}> {
  const userRooms = await getUserRoomMeta(userId);
  const roomIds = userRooms.map((r) => r.id);
  const visibleMsgs = await getVisibleMessagesForRooms(userId, roomIds, MAX_BACKUP_MESSAGES_PER_ROOM);

  const msgsByRoom = new Map<number, typeof visibleMsgs>();
  let totalMedia = 0;
  for (const m of visibleMsgs) {
    if (m.attachmentName) totalMedia += 1;
    const bucket = msgsByRoom.get(m.roomId) ?? [];
    bucket.push(m);
    msgsByRoom.set(m.roomId, bucket);
  }

  const backupRooms: BackupRoomItem[] = userRooms.map((r) => ({
    id: r.id,
    name: r.name,
    isDirect: r.isDirect,
    isSelfChat: r.isSelfChat,
    messages: (msgsByRoom.get(r.id) ?? []).map((m) => ({
      id: m.id,
      senderName: m.senderName,
      body: m.isViewOnce ? '[Pesan sekali lihat]' : m.body,
      messageType: m.messageType,
      attachmentName: m.attachmentName,
      createdAt: m.createdAt.toISOString(),
    })),
  }));

  return {
    rooms: backupRooms,
    totalMessages: visibleMsgs.length,
    totalMedia,
  };
}

export function registerChatDataRoutes(app: Express, deps: ChatDataRouteDeps): void {
  const { jsonUpload, ensurePrincipalUser } = deps;

  // ---------- Full History Overview per Room ----------
  app.get('/api/chats/history', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const userRooms = await getUserRoomMeta(user.id);
      const roomIds = userRooms.map((r) => r.id);
      const visibleMsgs = await getVisibleMessagesForRooms(user.id, roomIds, 300);

      const byRoom = new Map<number, typeof visibleMsgs>();
      for (const m of visibleMsgs) {
        const list = byRoom.get(m.roomId) ?? [];
        list.push(m);
        byRoom.set(m.roomId, list);
      }

      const history = userRooms
        .map((r) => {
          const msgs = byRoom.get(r.id) ?? [];
          const oldest = msgs[0];
          const latest = msgs[msgs.length - 1];
          const mediaCount = msgs.filter((m) => Boolean(m.attachmentName)).length;
          const totalBytes = msgs.reduce(
            (acc, m) => acc + (m.attachmentSize ?? 0) + (m.body ? m.body.length : 0),
            0,
          );
          const snippet = latest
            ? latest.isViewOnce
              ? '[Pesan sekali lihat]'
              : latest.body.trim() || (latest.attachmentName ? `[Lampiran: ${latest.attachmentName}]` : '')
            : '';

          return {
            roomId: r.id,
            name: r.name,
            slug: r.slug,
            isDirect: r.isDirect,
            isSelfChat: r.isSelfChat,
            isPrivate: r.isPrivate,
            memberCount: r.memberCount,
            messageCount: msgs.length,
            mediaCount,
            estimatedBytes: totalBytes,
            oldestMessageAt: oldest ? oldest.createdAt.toISOString() : null,
            latestMessageAt: latest ? latest.createdAt.toISOString() : null,
            latestSender: latest ? latest.senderName : null,
            latestSnippet: snippet.slice(0, 120),
          };
        })
        .sort((a, b) => {
          const ta = a.latestMessageAt ? new Date(a.latestMessageAt).getTime() : 0;
          const tb = b.latestMessageAt ? new Date(b.latestMessageAt).getTime() : 0;
          return tb - ta || a.name.localeCompare(b.name);
        });

      const totalMessages = history.reduce((acc, h) => acc + h.messageCount, 0);
      const totalMedia = history.reduce((acc, h) => acc + h.mediaCount, 0);

      res.json({
        rooms: history,
        summary: {
          roomCount: history.length,
          totalMessages,
          totalMedia,
        },
      });
    } catch (error) {
      console.error('GET /api/chats/history error:', error);
      res.status(500).json({ error: 'Gagal memuat riwayat obrolan.' });
    }
  });

  // ---------- Download Full Transcript (.txt) for a Room or All Rooms ----------
  app.get('/api/chats/transcript', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const rawRoomId = req.query['roomId'];
      const userRooms = await getUserRoomMeta(user.id);

      let targetRooms = userRooms;
      let fileLabel = 'semua-obrolan';
      if (rawRoomId !== undefined && rawRoomId !== '') {
        const parsedId = Number(rawRoomId);
        const match = userRooms.find((r) => r.id === parsedId);
        if (!match) {
          res.status(404).json({ error: 'Ruang obrolan tidak ditemukan.' });
          return;
        }
        targetRooms = [match];
        fileLabel = match.slug.replace(/[^a-zA-Z0-9_-]/g, '') || `ruang-${match.id}`;
      }

      const visibleMsgs = await getVisibleMessagesForRooms(
        user.id,
        targetRooms.map((r) => r.id),
        MAX_BACKUP_MESSAGES_PER_ROOM,
      );
      const roomNameMap = new Map(targetRooms.map((r) => [r.id, r.name]));

      const sections = targetRooms.map((r) => {
        const roomMsgs = visibleMsgs
          .filter((m) => m.roomId === r.id)
          .map((m) => ({
            senderName: m.senderName,
            body: m.isViewOnce ? '[Pesan sekali lihat]' : m.body,
            attachmentName: m.attachmentName,
            createdAt: m.createdAt.toISOString(),
          }));
        return buildReadableTranscript(roomNameMap.get(r.id) ?? r.name, roomMsgs);
      });

      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="obrol-transkrip-${fileLabel}.txt"`);
      res.send(sections.join('\n\n'));
    } catch (error) {
      console.error('GET /api/chats/transcript error:', error);
      res.status(500).json({ error: 'Gagal membuat transkrip obrolan.' });
    }
  });

  // ---------- Non-Destructive Clear History (For Current User Only) ----------
  app.post('/api/chats/history/clear', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const scope = String(req.body?.scope ?? 'room');
      const userRooms = await getUserRoomMeta(user.id);
      const allowedRoomIds = new Set(userRooms.map((r) => r.id));

      let targetRoomIds: number[] = [];
      if (scope === 'all') {
        targetRoomIds = [...allowedRoomIds];
      } else {
        const roomId = Number(req.body?.roomId);
        if (!Number.isInteger(roomId) || !allowedRoomIds.has(roomId)) {
          res.status(403).json({ error: 'Anda tidak memiliki akses ke ruang obrolan ini.' });
          return;
        }
        targetRoomIds = [roomId];
      }

      if (targetRoomIds.length === 0) {
        res.json({ ok: true, hiddenCount: 0 });
        return;
      }

      const toHide = await db
        .select({ id: messages.id })
        .from(messages)
        .where(and(inArray(messages.roomId, targetRoomIds), isNull(messages.deletedAt)));

      if (toHide.length > 0) {
        const values = toHide.map((m) => ({ messageId: m.id, userId: user.id }));
        // Insert in chunks to avoid huge parameter lists
        const chunkSize = 250;
        for (let i = 0; i < values.length; i += chunkSize) {
          await db
            .insert(messageHiddenFor)
            .values(values.slice(i, i + chunkSize))
            .onConflictDoNothing();
        }
      }

      res.json({
        ok: true,
        scope,
        clearedRooms: targetRoomIds.length,
        hiddenCount: toHide.length,
      });
    } catch (error) {
      console.error('POST /api/chats/history/clear error:', error);
      res.status(500).json({ error: 'Gagal membersihkan riwayat obrolan.' });
    }
  });

  // ---------- Transfer / Import Backup JSON Safely into Restored Private Archive Rooms ----------
  app.post('/api/chats/transfer/import', requireAuth, jsonUpload, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const rawPayload = req.body?.backup ?? req.body;
      const validation = validateBackupPayload(rawPayload);
      if (!validation.ok) {
        res.status(400).json({ error: validation.error });
        return;
      }

      const backup = validation.data;
      let importedRooms = 0;
      let importedMessages = 0;
      let skippedDuplicates = 0;
      const restoredRoomIds: number[] = [];

      for (const roomItem of backup.rooms) {
        if (roomItem.messages.length === 0) continue;

        const cleanName = roomItem.name.slice(0, 72);
        const restoredName = `Arsip · ${cleanName}`;
        const slugBase = `arsip-${user.id}-${crypto
          .createHash('sha1')
          .update(`${user.id}:${cleanName}`)
          .digest('hex')
          .slice(0, 10)}`;

        // Reuse existing private archive room for this user+backup room name to prevent duplicate rooms
        let [targetRoom] = await db
          .select()
          .from(rooms)
          .where(eq(rooms.slug, slugBase))
          .limit(1);

        if (!targetRoom) {
          const [created] = await db
            .insert(rooms)
            .values({
              slug: slugBase,
              name: restoredName,
              description: `Hasil transfer cadangan (${new Date(backup.exportedAt).toLocaleDateString('id-ID')})`,
              isPrivate: true,
              isDirect: false,
              isSelfChat: false,
              createdById: user.id,
              updatedAt: new Date(),
            })
            .returning();
          targetRoom = created;

          await db
            .insert(roomMembers)
            .values({
              roomId: targetRoom.id,
              userId: user.id,
              role: 'owner',
            })
            .onConflictDoNothing();
        } else {
          // Ensure ownership membership is preserved strictly
          const [membership] = await db
            .select()
            .from(roomMembers)
            .where(and(eq(roomMembers.roomId, targetRoom.id), eq(roomMembers.userId, user.id)))
            .limit(1);
          if (!membership) {
            await db.insert(roomMembers).values({
              roomId: targetRoom.id,
              userId: user.id,
              role: 'owner',
            });
          }
        }

        // Load existing message bodies for deduplication
        const existingMsgs = await db
          .select({ body: messages.body, createdAt: messages.createdAt })
          .from(messages)
          .where(eq(messages.roomId, targetRoom.id))
          .orderBy(asc(messages.createdAt));

        const existingSet = new Set(
          existingMsgs.map((m) => `${m.body.trim().toLowerCase()}`),
        );

        const toInsert: Array<typeof messages.$inferInsert> = [];
        for (const msg of roomItem.messages) {
          const content = msg.body.trim()
            ? `[${msg.senderName}] ${msg.body.trim()}`
            : `[${msg.senderName}] [Lampiran: ${msg.attachmentName ?? 'berkas'}]`;
          const key = content.trim().toLowerCase();
          if (existingSet.has(key)) {
            skippedDuplicates += 1;
            continue;
          }
          existingSet.add(key);
          const createdDate = new Date(msg.createdAt);
          toInsert.push({
            roomId: targetRoom.id,
            userId: user.id,
            body: content.slice(0, 4000),
            messageType: 'text',
            forwardedFromName: msg.senderName.slice(0, 80),
            createdAt: Number.isNaN(createdDate.getTime()) ? new Date() : createdDate,
          });
        }

        if (toInsert.length > 0) {
          const chunkSize = 150;
          for (let i = 0; i < toInsert.length; i += chunkSize) {
            await db.insert(messages).values(toInsert.slice(i, i + chunkSize));
          }
          await db
            .update(rooms)
            .set({ updatedAt: new Date() })
            .where(eq(rooms.id, targetRoom.id));
          importedMessages += toInsert.length;
        }

        importedRooms += 1;
        restoredRoomIds.push(targetRoom.id);
      }

      res.json({
        ok: true,
        importedRooms,
        importedMessages,
        skippedDuplicates,
        primaryRoomId: restoredRoomIds[0] ?? null,
      });
    } catch (error) {
      console.error('POST /api/chats/transfer/import error:', error);
      res.status(500).json({ error: 'Gagal memproses transfer cadangan obrolan.' });
    }
  });

  // ---------- Chat Processing & Analytics Engine ----------
  app.get('/api/chats/processing', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const userRooms = await getUserRoomMeta(user.id);
      const roomNameMap = new Map(userRooms.map((r) => [r.id, r.name]));
      const visibleMsgs = await getVisibleMessagesForRooms(
        user.id,
        userRooms.map((r) => r.id),
        MAX_BACKUP_MESSAGES_PER_ROOM,
      );

      const inputs: ProcessingMessageInput[] = visibleMsgs.map((m) => ({
        id: m.id,
        roomId: m.roomId,
        roomName: roomNameMap.get(m.roomId) ?? 'Obrolan',
        senderName: m.senderName,
        body: m.isViewOnce ? '' : m.body,
        hasAttachment: Boolean(m.attachmentName),
        attachmentName: m.attachmentName,
        attachmentMime: m.attachmentMime,
        createdAt: m.createdAt.toISOString(),
      }));

      const analytics = processChatAnalytics(inputs);
      res.json({
        roomCount: userRooms.length,
        processedAt: new Date().toISOString(),
        ...analytics,
      });
    } catch (error) {
      console.error('GET /api/chats/processing error:', error);
      res.status(500).json({ error: 'Gagal memproses statistik obrolan.' });
    }
  });
}
