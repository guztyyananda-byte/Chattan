import crypto from 'node:crypto';
import type { Express, RequestHandler } from 'express';
import { and, desc, eq, gt, gte, ilike, isNull, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  liveBattles,
  liveCategories,
  liveChatMessages,
  liveFollowers,
  liveGifts,
  liveModerationActions,
  liveModerators,
  liveReports,
  liveStreams,
  liveWalletTransactions,
  liveWallets,
  users,
} from '../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { requireAdmin } from './adminRoutes.ts';
import { getStreamingAdapterStatus } from './liveAdapters.ts';
import {
  computeCreatorDiamonds,
  determineBattleWinnerId,
  sanitizeLiveChatBody,
  validateLiveStreamInput,
} from '../utils/liveLogic.ts';

interface LiveRouteDeps {
  ensurePrincipalUser: (req: AuthRequest) => Promise<typeof users.$inferSelect>;
  broadcastGlobal: (payload: unknown) => void;
  getLiveViewerCount: (streamId: number) => number;
  getLiveViewerUserIds: (streamId: number) => number[];
  jsonUpload: RequestHandler;
}

const DEFAULT_CATEGORIES = [
  { slug: 'ngobrol', name: 'Ngobrol', icon: 'message', sortOrder: 1 },
  { slug: 'musik', name: 'Musik', icon: 'music', sortOrder: 2 },
  { slug: 'gaming', name: 'Gaming', icon: 'gamepad', sortOrder: 3 },
  { slug: 'edukasi', name: 'Edukasi', icon: 'book', sortOrder: 4 },
  { slug: 'lifestyle', name: 'Lifestyle', icon: 'sparkles', sortOrder: 5 },
  { slug: 'belanja', name: 'Live Shopping', icon: 'bag', sortOrder: 6 },
];

const DEFAULT_GIFTS = [
  { code: 'rose', name: 'Mawar', emoji: '🌹', coinPrice: 1, animationTier: 'basic', sortOrder: 1 },
  { code: 'heart', name: 'Hati', emoji: '💖', coinPrice: 5, animationTier: 'basic', sortOrder: 2 },
  { code: 'coffee', name: 'Kopi', emoji: '☕', coinPrice: 15, animationTier: 'basic', sortOrder: 3 },
  { code: 'spark', name: 'Bintang', emoji: '✨', coinPrice: 50, animationTier: 'epic', sortOrder: 4 },
  { code: 'rocket', name: 'Roket', emoji: '🚀', coinPrice: 199, animationTier: 'epic', sortOrder: 5 },
  { code: 'crown', name: 'Mahkota', emoji: '👑', coinPrice: 500, animationTier: 'legendary', sortOrder: 6 },
];

let seeded = false;
async function ensureLiveCatalogSeeded(): Promise<void> {
  if (seeded) return;
  try {
    for (const cat of DEFAULT_CATEGORIES) {
      await db
        .insert(liveCategories)
        .values(cat)
        .onConflictDoNothing({ target: liveCategories.slug });
    }
    for (const gift of DEFAULT_GIFTS) {
      await db
        .insert(liveGifts)
        .values(gift)
        .onConflictDoNothing({ target: liveGifts.code });
    }
    seeded = true;
  } catch (err) {
    console.error('Failed to seed live catalog:', err);
  }
}

function generateStreamKey(): { plain: string; hash: string; prefix: string } {
  const secret = crypto.randomBytes(18).toString('hex');
  const plain = `obrl_${secret}`;
  const hash = crypto.createHash('sha256').update(plain).digest('hex');
  const prefix = `${plain.slice(0, 10)}••••`;
  return { plain, hash, prefix };
}

function toSafeId(raw: string | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const lastChatAtByUserStream = new Map<string, number>();

export function registerLiveRoutes(app: Express, deps: LiveRouteDeps): void {
  const { ensurePrincipalUser, broadcastGlobal, getLiveViewerCount, getLiveViewerUserIds, jsonUpload } = deps;

  void ensureLiveCatalogSeeded();

  // Honest config + categories + active gift catalog
  app.get('/api/live/config', async (_req, res) => {
    try {
      await ensureLiveCatalogSeeded();
      const [categories, gifts] = await Promise.all([
        db
          .select()
          .from(liveCategories)
          .where(eq(liveCategories.isActive, true))
          .orderBy(liveCategories.sortOrder, liveCategories.id),
        db
          .select()
          .from(liveGifts)
          .where(eq(liveGifts.isActive, true))
          .orderBy(liveGifts.sortOrder, liveGifts.coinPrice),
      ]);
      res.json({
        adapter: getStreamingAdapterStatus(),
        categories,
        gifts,
      });
    } catch (err) {
      console.error('GET /api/live/config failed:', err);
      res.status(500).json({ error: 'Gagal memuat konfigurasi live.' });
    }
  });

  // Discovery feed (real DB rows)
  app.get('/api/live/streams', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const statusFilter = typeof req.query['status'] === 'string' ? req.query['status'] : 'all';
      const categoryId = toSafeId(typeof req.query['categoryId'] === 'string' ? req.query['categoryId'] : undefined);
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().slice(0, 80) : '';
      const followingOnly = req.query['following'] === '1';

      const conditions = [];
      if (statusFilter === 'live' || statusFilter === 'scheduled' || statusFilter === 'ended') {
        conditions.push(eq(liveStreams.status, statusFilter));
      }
      if (categoryId) {
        conditions.push(eq(liveStreams.categoryId, categoryId));
      }
      if (q) {
        conditions.push(or(ilike(liveStreams.title, `%${q}%`), ilike(liveStreams.description, `%${q}%`))!);
      }

      const rows = await db
        .select({
          stream: liveStreams,
          host: {
            id: users.id,
            uid: users.uid,
            displayName: users.displayName,
            username: users.username,
            avatarUrl: users.avatarUrl,
            isVerified: users.isVerified,
          },
          categoryName: liveCategories.name,
          categorySlug: liveCategories.slug,
        })
        .from(liveStreams)
        .innerJoin(users, eq(liveStreams.hostId, users.id))
        .leftJoin(liveCategories, eq(liveStreams.categoryId, liveCategories.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(
          sql`CASE WHEN ${liveStreams.status} = 'live' THEN 0 WHEN ${liveStreams.status} = 'scheduled' THEN 1 ELSE 2 END`,
          desc(liveStreams.startedAt),
          desc(liveStreams.createdAt),
        )
        .limit(60);

      const followRows = await db
        .select({ creatorId: liveFollowers.creatorId })
        .from(liveFollowers)
        .where(eq(liveFollowers.followerId, user.id));
      const followedSet = new Set(followRows.map((r) => r.creatorId));

      const items = rows
        .filter((r) => {
          if (r.stream.visibility === 'private' && r.stream.hostId !== user.id && user.role !== 'admin') {
            return false;
          }
          if (r.stream.visibility === 'followers' && r.stream.hostId !== user.id && user.role !== 'admin') {
            return followedSet.has(r.stream.hostId);
          }
          if (followingOnly) return followedSet.has(r.stream.hostId);
          return true;
        })
        .map((r) => ({
          id: r.stream.id,
          hostId: r.stream.hostId,
          host: r.host,
          categoryId: r.stream.categoryId,
          categoryName: r.categoryName,
          categorySlug: r.categorySlug,
          title: r.stream.title,
          description: r.stream.description,
          visibility: r.stream.visibility,
          status: r.stream.status,
          ingestProvider: r.stream.ingestProvider,
          playbackUrl: r.stream.playbackUrl,
          isRecording: r.stream.isRecording,
          slowModeSec: r.stream.slowModeSec,
          followersOnlyChat: r.stream.followersOnlyChat,
          peakViewers: r.stream.peakViewers,
          totalLikes: r.stream.totalLikes,
          totalGiftCoins: r.stream.totalGiftCoins,
          viewerCount: r.stream.status === 'live' ? getLiveViewerCount(r.stream.id) : 0,
          isFollowingHost: followedSet.has(r.stream.hostId),
          scheduledAt: r.stream.scheduledAt?.toISOString() ?? null,
          startedAt: r.stream.startedAt?.toISOString() ?? null,
          endedAt: r.stream.endedAt?.toISOString() ?? null,
          createdAt: r.stream.createdAt.toISOString(),
        }));

      res.json({ streams: items });
    } catch (err) {
      console.error('GET /api/live/streams failed:', err);
      res.status(500).json({ error: 'Gagal memuat daftar live.' });
    }
  });

  // Stream detail + chat history + active battle + permissions
  app.get('/api/live/streams/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const streamId = toSafeId(req.params['id']);
      if (!streamId) {
        res.status(400).json({ error: 'ID stream tidak valid.' });
        return;
      }

      const [row] = await db
        .select({
          stream: liveStreams,
          host: {
            id: users.id,
            uid: users.uid,
            displayName: users.displayName,
            username: users.username,
            avatarUrl: users.avatarUrl,
            isVerified: users.isVerified,
          },
          categoryName: liveCategories.name,
        })
        .from(liveStreams)
        .innerJoin(users, eq(liveStreams.hostId, users.id))
        .leftJoin(liveCategories, eq(liveStreams.categoryId, liveCategories.id))
        .where(eq(liveStreams.id, streamId))
        .limit(1);

      if (!row) {
        res.status(404).json({ error: 'Siaran tidak ditemukan.' });
        return;
      }

      const [followRow] = await db
        .select({ id: liveFollowers.id })
        .from(liveFollowers)
        .where(and(eq(liveFollowers.followerId, user.id), eq(liveFollowers.creatorId, row.stream.hostId)))
        .limit(1);

      const isFollowing = Boolean(followRow);
      if (row.stream.visibility === 'private' && row.stream.hostId !== user.id && user.role !== 'admin') {
        res.status(403).json({ error: 'Siaran ini bersifat privat.' });
        return;
      }
      if (row.stream.visibility === 'followers' && !isFollowing && row.stream.hostId !== user.id && user.role !== 'admin') {
        res.status(403).json({ error: 'Siaran ini khusus pengikut (followers-only).' });
        return;
      }

      const [modRows, msgRows, [activeBattle], [followerCountRow]] = await Promise.all([
        db
          .select({
            userId: liveModerators.userId,
            displayName: users.displayName,
            avatarUrl: users.avatarUrl,
          })
          .from(liveModerators)
          .innerJoin(users, eq(liveModerators.userId, users.id))
          .where(eq(liveModerators.streamId, streamId)),
        db
          .select({
            id: liveChatMessages.id,
            streamId: liveChatMessages.streamId,
            userId: liveChatMessages.userId,
            body: liveChatMessages.body,
            msgType: liveChatMessages.msgType,
            giftCode: liveChatMessages.giftCode,
            giftCoins: liveChatMessages.giftCoins,
            isPinned: liveChatMessages.isPinned,
            createdAt: liveChatMessages.createdAt,
            senderName: users.displayName,
            senderAvatar: users.avatarUrl,
            senderVerified: users.isVerified,
          })
          .from(liveChatMessages)
          .innerJoin(users, eq(liveChatMessages.userId, users.id))
          .where(and(eq(liveChatMessages.streamId, streamId), eq(liveChatMessages.isDeleted, false)))
          .orderBy(desc(liveChatMessages.id))
          .limit(80),
        db
          .select()
          .from(liveBattles)
          .where(and(eq(liveBattles.streamId, streamId), eq(liveBattles.status, 'active')))
          .orderBy(desc(liveBattles.id))
          .limit(1),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(liveFollowers)
          .where(eq(liveFollowers.creatorId, row.stream.hostId)),
      ]);

      const viewerIds = getLiveViewerUserIds(streamId);
      const isHost = row.stream.hostId === user.id;
      const isMod = modRows.some((m) => m.userId === user.id) || user.role === 'admin' || isHost;

      let battleDto = null;
      if (activeBattle) {
        let challengerName = 'Tantangan Terbuka';
        if (activeBattle.challengerId) {
          const [ch] = await db
            .select({ displayName: users.displayName })
            .from(users)
            .where(eq(users.id, activeBattle.challengerId))
            .limit(1);
          if (ch) challengerName = ch.displayName;
        }
        battleDto = {
          id: activeBattle.id,
          streamId: activeBattle.streamId,
          hostId: activeBattle.hostId,
          challengerId: activeBattle.challengerId,
          challengerName,
          status: activeBattle.status,
          hostScore: activeBattle.hostScore,
          challengerScore: activeBattle.challengerScore,
          durationSec: activeBattle.durationSec,
          winnerId: activeBattle.winnerId,
          startedAt: activeBattle.startedAt.toISOString(),
        };
      }

      res.json({
        stream: {
          id: row.stream.id,
          hostId: row.stream.hostId,
          host: row.host,
          followerCount: followerCountRow?.count ?? 0,
          categoryId: row.stream.categoryId,
          categoryName: row.categoryName,
          title: row.stream.title,
          description: row.stream.description,
          visibility: row.stream.visibility,
          status: row.stream.status,
          ingestProvider: row.stream.ingestProvider,
          playbackUrl: row.stream.playbackUrl,
          streamKeyPrefix: isHost || user.role === 'admin' ? row.stream.streamKeyPrefix : null,
          isRecording: row.stream.isRecording,
          slowModeSec: row.stream.slowModeSec,
          followersOnlyChat: row.stream.followersOnlyChat,
          peakViewers: row.stream.peakViewers,
          totalLikes: row.stream.totalLikes,
          totalGiftCoins: row.stream.totalGiftCoins,
          viewerCount: viewerIds.length,
          isFollowingHost: isFollowing,
          canModerate: isMod,
          isHost,
          scheduledAt: row.stream.scheduledAt?.toISOString() ?? null,
          startedAt: row.stream.startedAt?.toISOString() ?? null,
          endedAt: row.stream.endedAt?.toISOString() ?? null,
        },
        moderators: modRows,
        messages: msgRows.reverse().map((m) => ({
          ...m,
          createdAt: m.createdAt.toISOString(),
        })),
        activeBattle: battleDto,
      });
    } catch (err) {
      console.error('GET /api/live/streams/:id failed:', err);
      res.status(500).json({ error: 'Gagal memuat detail siaran.' });
    }
  });

  // Create stream (go live immediately or schedule)
  app.post('/api/live/streams', requireAuth, jsonUpload, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      if (user.isSuspended) {
        res.status(403).json({ error: 'Akun Anda sedang ditangguhkan.' });
        return;
      }
      const body = req.body as Record<string, unknown>;
      const validated = validateLiveStreamInput(body);
      if (!validated.ok) {
        res.status(400).json({ error: validated.error });
        return;
      }

      const categoryId = toSafeId(typeof body['categoryId'] === 'number' || typeof body['categoryId'] === 'string' ? String(body['categoryId']) : undefined);
      const startNow = Boolean(body['startNow']);
      const isRecording = Boolean(body['isRecording']);
      let scheduledAt: Date | null = null;
      if (!startNow && typeof body['scheduledAt'] === 'string' && body['scheduledAt'].trim()) {
        const dt = new Date(body['scheduledAt']);
        if (!Number.isNaN(dt.getTime())) scheduledAt = dt;
      }

      const adapter = getStreamingAdapterStatus();
      const key = generateStreamKey();

      const [created] = await db
        .insert(liveStreams)
        .values({
          hostId: user.id,
          categoryId,
          title: validated.data.title,
          description: validated.data.description,
          visibility: validated.data.visibility,
          status: startNow ? 'live' : 'scheduled',
          ingestProvider: adapter.provider,
          playbackUrl: validated.data.playbackUrl,
          streamKeyHash: key.hash,
          streamKeyPrefix: key.prefix,
          isRecording,
          slowModeSec: validated.data.slowModeSec,
          followersOnlyChat: validated.data.followersOnlyChat,
          scheduledAt,
          startedAt: startNow ? new Date() : null,
        })
        .returning();

      if (created) {
        broadcastGlobal({
          type: 'live:stream_updated',
          streamId: created.id,
          status: created.status,
        });
      }

      res.status(201).json({
        stream: created,
        // Plaintext stream key is returned ONCE upon creation
        streamKey: key.plain,
        rtmpIngestUrl: adapter.rtmpIngestUrl,
      });
    } catch (err) {
      console.error('POST /api/live/streams failed:', err);
      res.status(500).json({ error: 'Gagal membuat siaran live.' });
    }
  });

  // Update stream settings or status (host or admin)
  app.patch('/api/live/streams/:id', requireAuth, jsonUpload, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const streamId = toSafeId(req.params['id']);
      if (!streamId) {
        res.status(400).json({ error: 'ID stream tidak valid.' });
        return;
      }
      const [existing] = await db.select().from(liveStreams).where(eq(liveStreams.id, streamId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Siaran tidak ditemukan.' });
        return;
      }
      if (existing.hostId !== user.id && user.role !== 'admin') {
        res.status(403).json({ error: 'Hanya pemilik siaran atau admin yang dapat mengubah pengaturan ini.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const patch: Partial<typeof liveStreams.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (typeof body['title'] === 'string' && body['title'].trim().length >= 3) {
        patch.title = body['title'].trim().slice(0, 100);
      }
      if (typeof body['description'] === 'string') {
        patch.description = body['description'].trim().slice(0, 500);
      }
      if (body['slowModeSec'] !== undefined) {
        const s = Number(body['slowModeSec']);
        if (Number.isFinite(s)) patch.slowModeSec = Math.min(120, Math.max(0, Math.floor(s)));
      }
      if (typeof body['followersOnlyChat'] === 'boolean') {
        patch.followersOnlyChat = body['followersOnlyChat'];
      }
      if (body['status'] === 'live' && existing.status !== 'live') {
        patch.status = 'live';
        patch.startedAt = new Date();
        patch.endedAt = null;
      } else if (body['status'] === 'ended' && existing.status !== 'ended') {
        patch.status = 'ended';
        patch.endedAt = new Date();
      }

      const [updated] = await db
        .update(liveStreams)
        .set(patch)
        .where(eq(liveStreams.id, streamId))
        .returning();

      broadcastGlobal({
        type: 'live:stream_updated',
        streamId,
        status: updated?.status,
        slowModeSec: updated?.slowModeSec,
        followersOnlyChat: updated?.followersOnlyChat,
      });

      res.json({ stream: updated });
    } catch (err) {
      console.error('PATCH /api/live/streams/:id failed:', err);
      res.status(500).json({ error: 'Gagal memperbarui siaran.' });
    }
  });

  // Rotate stream key (host only)
  app.post('/api/live/streams/:id/rotate-key', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const streamId = toSafeId(req.params['id']);
      if (!streamId) {
        res.status(400).json({ error: 'ID stream tidak valid.' });
        return;
      }
      const [existing] = await db.select().from(liveStreams).where(eq(liveStreams.id, streamId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Siaran tidak ditemukan.' });
        return;
      }
      if (existing.hostId !== user.id) {
        res.status(403).json({ error: 'Hanya host yang dapat mereset stream key.' });
        return;
      }
      const key = generateStreamKey();
      await db
        .update(liveStreams)
        .set({ streamKeyHash: key.hash, streamKeyPrefix: key.prefix, updatedAt: new Date() })
        .where(eq(liveStreams.id, streamId));

      res.json({ streamKey: key.plain, streamKeyPrefix: key.prefix });
    } catch (err) {
      console.error('POST /api/live/streams/:id/rotate-key failed:', err);
      res.status(500).json({ error: 'Gagal mereset stream key.' });
    }
  });

  // Real-time like increment
  app.post('/api/live/streams/:id/like', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const streamId = toSafeId(req.params['id']);
      if (!streamId) {
        res.status(400).json({ error: 'ID stream tidak valid.' });
        return;
      }
      const [updated] = await db
        .update(liveStreams)
        .set({ totalLikes: sql`${liveStreams.totalLikes} + 1` })
        .where(eq(liveStreams.id, streamId))
        .returning({ totalLikes: liveStreams.totalLikes });
      if (!updated) {
        res.status(404).json({ error: 'Siaran tidak ditemukan.' });
        return;
      }
      broadcastGlobal({
        type: 'live:like',
        streamId,
        userId: user.id,
        totalLikes: updated.totalLikes,
      });
      res.json({ totalLikes: updated.totalLikes });
    } catch (err) {
      console.error('POST /api/live/streams/:id/like failed:', err);
      res.status(500).json({ error: 'Gagal mengirim suka.' });
    }
  });

  // Live chat message (rate-limited, slow-mode, followers-only, ban/timeout checked, spam-filtered)
  app.post('/api/live/streams/:id/chat', requireAuth, jsonUpload, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const streamId = toSafeId(req.params['id']);
      if (!streamId) {
        res.status(400).json({ error: 'ID stream tidak valid.' });
        return;
      }

      const [stream] = await db.select().from(liveStreams).where(eq(liveStreams.id, streamId)).limit(1);
      if (!stream) {
        res.status(404).json({ error: 'Siaran tidak ditemukan.' });
        return;
      }

      const isHostOrAdmin = stream.hostId === user.id || user.role === 'admin';

      // Check active ban or timeout
      if (!isHostOrAdmin) {
        const now = new Date();
        const [restriction] = await db
          .select()
          .from(liveModerationActions)
          .where(
            and(
              eq(liveModerationActions.streamId, streamId),
              eq(liveModerationActions.targetUserId, user.id),
              or(
                eq(liveModerationActions.action, 'ban'),
                and(eq(liveModerationActions.action, 'timeout'), gte(liveModerationActions.expiresAt, now)),
              )!,
            ),
          )
          .orderBy(desc(liveModerationActions.id))
          .limit(1);
        if (restriction) {
          res.status(403).json({
            error:
              restriction.action === 'ban'
                ? 'Anda telah diblokir dari live chat siaran ini.'
                : 'Anda sedang dalam masa timeout di live chat siaran ini.',
          });
          return;
        }

        if (stream.followersOnlyChat) {
          const [follow] = await db
            .select({ id: liveFollowers.id })
            .from(liveFollowers)
            .where(and(eq(liveFollowers.followerId, user.id), eq(liveFollowers.creatorId, stream.hostId)))
            .limit(1);
          if (!follow) {
            res.status(403).json({ error: 'Chat hanya untuk pengikut streamer.' });
            return;
          }
        }

        const rateKey = `${user.id}:${streamId}`;
        const minGapMs = Math.max(1200, stream.slowModeSec * 1000);
        const lastAt = lastChatAtByUserStream.get(rateKey) ?? 0;
        const elapsed = Date.now() - lastAt;
        if (elapsed < minGapMs) {
          const waitSec = Math.ceil((minGapMs - elapsed) / 1000);
          res.status(429).json({ error: `Slow mode aktif. Tunggu ${waitSec} detik sebelum mengirim lagi.` });
          return;
        }
        lastChatAtByUserStream.set(rateKey, Date.now());
      }

      const rawBody = typeof req.body?.body === 'string' ? req.body.body : '';
      const clean = sanitizeLiveChatBody(rawBody);
      if (!clean.ok) {
        res.status(400).json({ error: clean.error });
        return;
      }

      const [saved] = await db
        .insert(liveChatMessages)
        .values({
          streamId,
          userId: user.id,
          body: clean.text,
          msgType: 'chat',
        })
        .returning();

      if (!saved) {
        res.status(500).json({ error: 'Gagal menyimpan komentar.' });
        return;
      }

      const payload = {
        id: saved.id,
        streamId: saved.streamId,
        userId: saved.userId,
        body: saved.body,
        msgType: saved.msgType,
        giftCode: null,
        giftCoins: null,
        isPinned: saved.isPinned,
        createdAt: saved.createdAt.toISOString(),
        senderName: user.displayName,
        senderAvatar: user.avatarUrl,
        senderVerified: user.isVerified,
      };
      broadcastGlobal({ type: 'live:chat', streamId, message: payload });
      res.status(201).json({ message: payload });
    } catch (err) {
      console.error('POST /api/live/streams/:id/chat failed:', err);
      res.status(500).json({ error: 'Gagal mengirim komentar live.' });
    }
  });

  // Delete or pin live chat message (host, mod, admin)
  app.delete('/api/live/streams/:id/chat/:msgId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const streamId = toSafeId(req.params['id']);
      const msgId = toSafeId(req.params['msgId']);
      if (!streamId || !msgId) {
        res.status(400).json({ error: 'Parameter tidak valid.' });
        return;
      }
      const [stream] = await db.select().from(liveStreams).where(eq(liveStreams.id, streamId)).limit(1);
      if (!stream) {
        res.status(404).json({ error: 'Siaran tidak ditemukan.' });
        return;
      }
      const [mod] = await db
        .select({ id: liveModerators.id })
        .from(liveModerators)
        .where(and(eq(liveModerators.streamId, streamId), eq(liveModerators.userId, user.id)))
        .limit(1);
      if (stream.hostId !== user.id && !mod && user.role !== 'admin') {
        res.status(403).json({ error: 'Tidak memiliki izin moderasi.' });
        return;
      }
      const [deleted] = await db
        .update(liveChatMessages)
        .set({ isDeleted: true, deletedById: user.id })
        .where(and(eq(liveChatMessages.id, msgId), eq(liveChatMessages.streamId, streamId)))
        .returning({ id: liveChatMessages.id, userId: liveChatMessages.userId });
      if (deleted) {
        await db.insert(liveModerationActions).values({
          streamId,
          moderatorId: user.id,
          targetUserId: deleted.userId,
          action: 'delete_msg',
          reason: 'Dihapus moderator',
        });
        broadcastGlobal({ type: 'live:chat_deleted', streamId, messageId: msgId });
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE live chat failed:', err);
      res.status(500).json({ error: 'Gagal menghapus komentar.' });
    }
  });

  app.post('/api/live/streams/:id/chat/:msgId/pin', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const streamId = toSafeId(req.params['id']);
      const msgId = toSafeId(req.params['msgId']);
      if (!streamId || !msgId) {
        res.status(400).json({ error: 'Parameter tidak valid.' });
        return;
      }
      const [stream] = await db.select().from(liveStreams).where(eq(liveStreams.id, streamId)).limit(1);
      if (!stream) {
        res.status(404).json({ error: 'Siaran tidak ditemukan.' });
        return;
      }
      if (stream.hostId !== user.id && user.role !== 'admin') {
        res.status(403).json({ error: 'Hanya host atau admin yang dapat menyematkan pesan.' });
        return;
      }
      await db
        .update(liveChatMessages)
        .set({ isPinned: false })
        .where(eq(liveChatMessages.streamId, streamId));
      const [pinned] = await db
        .update(liveChatMessages)
        .set({ isPinned: true })
        .where(and(eq(liveChatMessages.id, msgId), eq(liveChatMessages.streamId, streamId)))
        .returning({ id: liveChatMessages.id, body: liveChatMessages.body });
      if (pinned) {
        broadcastGlobal({ type: 'live:chat_pinned', streamId, messageId: pinned.id, body: pinned.body });
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('POST pin live chat failed:', err);
      res.status(500).json({ error: 'Gagal menyematkan komentar.' });
    }
  });

  // Moderation actions (timeout / ban / unban)
  app.post('/api/live/streams/:id/moderate', requireAuth, jsonUpload, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const streamId = toSafeId(req.params['id']);
      const targetUserId = toSafeId(String(req.body?.targetUserId ?? ''));
      const action = typeof req.body?.action === 'string' ? req.body.action : '';
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : '';
      if (!streamId || !targetUserId || !['timeout', 'ban', 'unban'].includes(action)) {
        res.status(400).json({ error: 'Aksi moderasi tidak valid.' });
        return;
      }
      const [stream] = await db.select().from(liveStreams).where(eq(liveStreams.id, streamId)).limit(1);
      if (!stream) {
        res.status(404).json({ error: 'Siaran tidak ditemukan.' });
        return;
      }
      const [mod] = await db
        .select({ id: liveModerators.id })
        .from(liveModerators)
        .where(and(eq(liveModerators.streamId, streamId), eq(liveModerators.userId, user.id)))
        .limit(1);
      if (stream.hostId !== user.id && !mod && user.role !== 'admin') {
        res.status(403).json({ error: 'Tidak memiliki izin moderasi.' });
        return;
      }
      if (targetUserId === stream.hostId) {
        res.status(400).json({ error: 'Tidak dapat memoderasi pemilik siaran.' });
        return;
      }

      if (action === 'unban') {
        await db
          .delete(liveModerationActions)
          .where(
            and(
              eq(liveModerationActions.streamId, streamId),
              eq(liveModerationActions.targetUserId, targetUserId),
              or(eq(liveModerationActions.action, 'ban'), eq(liveModerationActions.action, 'timeout'))!,
            ),
          );
      } else {
        const expiresAt = action === 'timeout' ? new Date(Date.now() + 5 * 60_000) : null;
        await db.insert(liveModerationActions).values({
          streamId,
          moderatorId: user.id,
          targetUserId,
          action,
          reason,
          expiresAt,
        });
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('POST moderate failed:', err);
      res.status(500).json({ error: 'Gagal menjalankan moderasi.' });
    }
  });

  // Safety report
  app.post('/api/live/streams/:id/report', requireAuth, jsonUpload, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const streamId = toSafeId(req.params['id']);
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 80) : '';
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';
      if (!streamId || reason.length < 3) {
        res.status(400).json({ error: 'Pilih alasan laporan terlebih dahulu.' });
        return;
      }
      const [created] = await db
        .insert(liveReports)
        .values({ streamId, reporterId: user.id, reason, note })
        .returning({ id: liveReports.id });
      res.status(201).json({ id: created?.id, ok: true });
    } catch (err) {
      console.error('POST live report failed:', err);
      res.status(500).json({ error: 'Gagal mengirim laporan siaran.' });
    }
  });

  // Follow / unfollow creator
  app.post('/api/live/follow/:creatorId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const creatorId = toSafeId(req.params['creatorId']);
      if (!creatorId || creatorId === user.id) {
        res.status(400).json({ error: 'Creator tidak valid.' });
        return;
      }
      const [existing] = await db
        .select({ id: liveFollowers.id })
        .from(liveFollowers)
        .where(and(eq(liveFollowers.followerId, user.id), eq(liveFollowers.creatorId, creatorId)))
        .limit(1);
      if (existing) {
        await db.delete(liveFollowers).where(eq(liveFollowers.id, existing.id));
        res.json({ isFollowing: false });
      } else {
        await db.insert(liveFollowers).values({ followerId: user.id, creatorId }).onConflictDoNothing();
        res.json({ isFollowing: true });
      }
    } catch (err) {
      console.error('POST follow failed:', err);
      res.status(500).json({ error: 'Gagal memperbarui status ikuti.' });
    }
  });

  // Wallet & immutable ledger (server-authoritative, zero fake top-ups)
  app.get('/api/live/wallet', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      await db
        .insert(liveWallets)
        .values({ userId: user.id, coinBalance: 0, creatorDiamonds: 0 })
        .onConflictDoNothing({ target: liveWallets.userId });

      const [[wallet], transactions] = await Promise.all([
        db.select().from(liveWallets).where(eq(liveWallets.userId, user.id)).limit(1),
        db
          .select()
          .from(liveWalletTransactions)
          .where(eq(liveWalletTransactions.userId, user.id))
          .orderBy(desc(liveWalletTransactions.id))
          .limit(30),
      ]);

      res.json({
        wallet: wallet ?? { userId: user.id, coinBalance: 0, creatorDiamonds: 0 },
        transactions: transactions.map((t) => ({
          ...t,
          createdAt: t.createdAt.toISOString(),
        })),
        paymentAdapter: getStreamingAdapterStatus().paymentAdapter,
      });
    } catch (err) {
      console.error('GET /api/live/wallet failed:', err);
      res.status(500).json({ error: 'Gagal memuat dompet.' });
    }
  });

  // Atomic server-side virtual gift transfer with unique idempotency key (txId)
  app.post('/api/live/streams/:id/gift', requireAuth, jsonUpload, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const streamId = toSafeId(req.params['id']);
      const giftCode = typeof req.body?.giftCode === 'string' ? req.body.giftCode.trim() : '';
      const idempotencyKey =
        typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim().length >= 8
          ? req.body.idempotencyKey.trim().slice(0, 64)
          : crypto.randomUUID();
      if (!streamId || !giftCode) {
        res.status(400).json({ error: 'Data gift tidak valid.' });
        return;
      }

      const adapter = getStreamingAdapterStatus();
      const txResult = await db.transaction(async (tx) => {
        const [dup] = await tx
          .select()
          .from(liveWalletTransactions)
          .where(eq(liveWalletTransactions.txId, `sent_${idempotencyKey}`))
          .limit(1);
        if (dup) {
          return { ok: false as const, status: 409, error: 'Transaksi gift sudah pernah diproses.' };
        }

        const [stream] = await tx.select().from(liveStreams).where(eq(liveStreams.id, streamId)).limit(1);
        if (!stream) return { ok: false as const, status: 404, error: 'Siaran tidak ditemukan.' };
        if (stream.hostId === user.id) {
          return { ok: false as const, status: 400, error: 'Tidak dapat mengirim gift ke diri sendiri.' };
        }

        const [gift] = await tx
          .select()
          .from(liveGifts)
          .where(and(eq(liveGifts.code, giftCode), eq(liveGifts.isActive, true)))
          .limit(1);
        if (!gift) return { ok: false as const, status: 404, error: 'Gift tidak ditemukan.' };

        await tx
          .insert(liveWallets)
          .values({ userId: user.id, coinBalance: 0, creatorDiamonds: 0 })
          .onConflictDoNothing({ target: liveWallets.userId });
        await tx
          .insert(liveWallets)
          .values({ userId: stream.hostId, coinBalance: 0, creatorDiamonds: 0 })
          .onConflictDoNothing({ target: liveWallets.userId });

        const [debited] = await tx
          .update(liveWallets)
          .set({
            coinBalance: sql`${liveWallets.coinBalance} - ${gift.coinPrice}`,
            updatedAt: new Date(),
          })
          .where(and(eq(liveWallets.userId, user.id), gte(liveWallets.coinBalance, gift.coinPrice)))
          .returning();

        if (!debited) {
          return {
            ok: false as const,
            status: 402,
            error: `Saldo koin tidak cukup (butuh ${gift.coinPrice} koin). Konfigurasi payment gateway diperlukan untuk top-up nyata.`,
          };
        }

        const diamonds = computeCreatorDiamonds(gift.coinPrice, adapter.commissionPct);
        await tx
          .update(liveWallets)
          .set({
            creatorDiamonds: sql`${liveWallets.creatorDiamonds} + ${diamonds}`,
            updatedAt: new Date(),
          })
          .where(eq(liveWallets.userId, stream.hostId));

        await tx
          .update(liveStreams)
          .set({ totalGiftCoins: sql`${liveStreams.totalGiftCoins} + ${gift.coinPrice}` })
          .where(eq(liveStreams.id, streamId));

        await tx.insert(liveWalletTransactions).values([
          {
            txId: `sent_${idempotencyKey}`,
            userId: user.id,
            counterpartyId: stream.hostId,
            streamId,
            txType: 'gift_sent',
            coinDelta: -gift.coinPrice,
            diamondDelta: 0,
            status: 'completed',
            note: `Mengirim ${gift.emoji} ${gift.name}`,
          },
          {
            txId: `recv_${idempotencyKey}`,
            userId: stream.hostId,
            counterpartyId: user.id,
            streamId,
            txType: 'gift_received',
            coinDelta: 0,
            diamondDelta: diamonds,
            status: 'completed',
            note: `Menerima ${gift.emoji} ${gift.name} (komisi ${adapter.commissionPct}%)`,
          },
        ]);

        const [chatMsg] = await tx
          .insert(liveChatMessages)
          .values({
            streamId,
            userId: user.id,
            body: `mengirim ${gift.emoji} ${gift.name} (${gift.coinPrice} koin)`,
            msgType: 'gift',
            giftCode: gift.code,
            giftCoins: gift.coinPrice,
          })
          .returning();

        const [activeBattle] = await tx
          .select()
          .from(liveBattles)
          .where(and(eq(liveBattles.streamId, streamId), eq(liveBattles.status, 'active')))
          .orderBy(desc(liveBattles.id))
          .limit(1);

        let updatedBattle = null;
        if (activeBattle) {
          const [b] = await tx
            .update(liveBattles)
            .set({ hostScore: sql`${liveBattles.hostScore} + ${gift.coinPrice}` })
            .where(eq(liveBattles.id, activeBattle.id))
            .returning();
          updatedBattle = b ?? null;
        }

        return {
          ok: true as const,
          gift,
          balanceAfter: debited.coinBalance,
          diamondsAwarded: diamonds,
          chatMsg,
          updatedBattle,
        };
      });

      if (!txResult.ok) {
        res.status(txResult.status).json({ error: txResult.error });
        return;
      }

      broadcastGlobal({
        type: 'live:gift',
        streamId,
        senderName: user.displayName,
        gift: txResult.gift,
        message: txResult.chatMsg
          ? {
              ...txResult.chatMsg,
              createdAt: txResult.chatMsg.createdAt.toISOString(),
              senderName: user.displayName,
              senderAvatar: user.avatarUrl,
              senderVerified: user.isVerified,
            }
          : null,
        battle: txResult.updatedBattle,
      });

      res.json({
        ok: true,
        coinBalance: txResult.balanceAfter,
        diamondsAwarded: txResult.diamondsAwarded,
      });
    } catch (err) {
      console.error('POST gift failed:', err);
      res.status(500).json({ error: 'Gagal memproses transaksi gift.' });
    }
  });

  // PK Battle start / end
  app.post('/api/live/battles', requireAuth, jsonUpload, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const streamId = toSafeId(String(req.body?.streamId ?? ''));
      const durationSec = Math.min(600, Math.max(60, Number(req.body?.durationSec ?? 180) || 180));
      if (!streamId) {
        res.status(400).json({ error: 'ID stream tidak valid.' });
        return;
      }
      const [stream] = await db.select().from(liveStreams).where(eq(liveStreams.id, streamId)).limit(1);
      if (!stream || stream.hostId !== user.id) {
        res.status(403).json({ error: 'Hanya host yang dapat memulai PK Battle.' });
        return;
      }
      const [existingActive] = await db
        .select({ id: liveBattles.id })
        .from(liveBattles)
        .where(and(eq(liveBattles.streamId, streamId), eq(liveBattles.status, 'active')))
        .limit(1);
      if (existingActive) {
        res.status(409).json({ error: 'Masih ada PK Battle aktif pada siaran ini.' });
        return;
      }
      const [created] = await db
        .insert(liveBattles)
        .values({
          streamId,
          hostId: user.id,
          status: 'active',
          hostScore: 0,
          challengerScore: 0,
          durationSec,
        })
        .returning();
      broadcastGlobal({ type: 'live:battle', streamId, battle: created });
      res.status(201).json({ battle: created });
    } catch (err) {
      console.error('POST battle failed:', err);
      res.status(500).json({ error: 'Gagal memulai PK Battle.' });
    }
  });

  app.post('/api/live/battles/:battleId/end', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const battleId = toSafeId(req.params['battleId']);
      if (!battleId) {
        res.status(400).json({ error: 'ID battle tidak valid.' });
        return;
      }
      const [battle] = await db.select().from(liveBattles).where(eq(liveBattles.id, battleId)).limit(1);
      if (!battle) {
        res.status(404).json({ error: 'Battle tidak ditemukan.' });
        return;
      }
      if (battle.hostId !== user.id && user.role !== 'admin') {
        res.status(403).json({ error: 'Hanya host atau admin yang dapat mengakhiri battle.' });
        return;
      }
      const winnerId = determineBattleWinnerId(
        battle.hostId,
        battle.hostScore,
        battle.challengerId,
        battle.challengerScore,
      );
      const [updated] = await db
        .update(liveBattles)
        .set({ status: 'ended', winnerId, endedAt: new Date() })
        .where(eq(liveBattles.id, battleId))
        .returning();
      broadcastGlobal({ type: 'live:battle', streamId: battle.streamId, battle: updated });
      res.json({ battle: updated });
    } catch (err) {
      console.error('POST end battle failed:', err);
      res.status(500).json({ error: 'Gagal mengakhiri PK Battle.' });
    }
  });

  // Real DB-backed leaderboard
  app.get('/api/live/rankings', requireAuth, async (_req, res) => {
    try {
      const topCreators = await db
        .select({
          userId: users.id,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
          isVerified: users.isVerified,
          totalGiftCoins: sql<number>`COALESCE(SUM(${liveStreams.totalGiftCoins}), 0)::int`,
          totalLikes: sql<number>`COALESCE(SUM(${liveStreams.totalLikes}), 0)::int`,
          sessions: sql<number>`COUNT(${liveStreams.id})::int`,
        })
        .from(liveStreams)
        .innerJoin(users, eq(liveStreams.hostId, users.id))
        .groupBy(users.id, users.displayName, users.avatarUrl, users.isVerified)
        .orderBy(sql`COALESCE(SUM(${liveStreams.totalGiftCoins}), 0) DESC`, sql`COALESCE(SUM(${liveStreams.totalLikes}), 0) DESC`)
        .limit(15);

      const topSupporters = await db
        .select({
          userId: users.id,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
          isVerified: users.isVerified,
          totalCoinsSent: sql<number>`COALESCE(SUM(ABS(${liveWalletTransactions.coinDelta})), 0)::int`,
        })
        .from(liveWalletTransactions)
        .innerJoin(users, eq(liveWalletTransactions.userId, users.id))
        .where(eq(liveWalletTransactions.txType, 'gift_sent'))
        .groupBy(users.id, users.displayName, users.avatarUrl, users.isVerified)
        .orderBy(sql`COALESCE(SUM(ABS(${liveWalletTransactions.coinDelta})), 0) DESC`)
        .limit(15);

      res.json({ topCreators, topSupporters });
    } catch (err) {
      console.error('GET /api/live/rankings failed:', err);
      res.status(500).json({ error: 'Gagal memuat ranking.' });
    }
  });

  // Creator Dashboard analytics
  app.get('/api/live/creator/stats', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const [[agg], [followers], [wallet], recentStreams] = await Promise.all([
        db
          .select({
            totalSessions: sql<number>`COUNT(*)::int`,
            liveNow: sql<number>`COUNT(*) FILTER (WHERE ${liveStreams.status} = 'live')::int`,
            totalLikes: sql<number>`COALESCE(SUM(${liveStreams.totalLikes}), 0)::int`,
            totalGiftCoins: sql<number>`COALESCE(SUM(${liveStreams.totalGiftCoins}), 0)::int`,
            peakViewers: sql<number>`COALESCE(MAX(${liveStreams.peakViewers}), 0)::int`,
          })
          .from(liveStreams)
          .where(eq(liveStreams.hostId, user.id)),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(liveFollowers)
          .where(eq(liveFollowers.creatorId, user.id)),
        db
          .select({ creatorDiamonds: liveWallets.creatorDiamonds, coinBalance: liveWallets.coinBalance })
          .from(liveWallets)
          .where(eq(liveWallets.userId, user.id))
          .limit(1),
        db
          .select()
          .from(liveStreams)
          .where(eq(liveStreams.hostId, user.id))
          .orderBy(desc(liveStreams.id))
          .limit(10),
      ]);

      res.json({
        stats: {
          totalSessions: agg?.totalSessions ?? 0,
          liveNow: agg?.liveNow ?? 0,
          totalLikes: agg?.totalLikes ?? 0,
          totalGiftCoins: agg?.totalGiftCoins ?? 0,
          peakViewers: agg?.peakViewers ?? 0,
          followers: followers?.count ?? 0,
          creatorDiamonds: wallet?.creatorDiamonds ?? 0,
          coinBalance: wallet?.coinBalance ?? 0,
        },
        recentStreams: recentStreams.map((s) => ({
          id: s.id,
          title: s.title,
          status: s.status,
          totalLikes: s.totalLikes,
          totalGiftCoins: s.totalGiftCoins,
          peakViewers: s.peakViewers,
          createdAt: s.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('GET creator stats failed:', err);
      res.status(500).json({ error: 'Gagal memuat statistik kreator.' });
    }
  });

  // Admin Live Overview (protected by requireAdmin)
  app.get('/api/live/admin/overview', requireAdmin, async (_req, res) => {
    try {
      await ensureLiveCatalogSeeded();
      const [[summary], activeStreams, pendingReports] = await Promise.all([
        db
          .select({
            totalStreams: sql<number>`COUNT(*)::int`,
            liveNow: sql<number>`COUNT(*) FILTER (WHERE ${liveStreams.status} = 'live')::int`,
            scheduledCount: sql<number>`COUNT(*) FILTER (WHERE ${liveStreams.status} = 'scheduled')::int`,
            totalGiftCoins: sql<number>`COALESCE(SUM(${liveStreams.totalGiftCoins}), 0)::int`,
          })
          .from(liveStreams),
        db
          .select({
            id: liveStreams.id,
            title: liveStreams.title,
            status: liveStreams.status,
            hostId: liveStreams.hostId,
            hostName: users.displayName,
            totalLikes: liveStreams.totalLikes,
            totalGiftCoins: liveStreams.totalGiftCoins,
            startedAt: liveStreams.startedAt,
          })
          .from(liveStreams)
          .innerJoin(users, eq(liveStreams.hostId, users.id))
          .where(or(eq(liveStreams.status, 'live'), eq(liveStreams.status, 'scheduled'))!)
          .orderBy(desc(liveStreams.id))
          .limit(30),
        db
          .select({
            id: liveReports.id,
            streamId: liveReports.streamId,
            streamTitle: liveStreams.title,
            reporterName: users.displayName,
            reason: liveReports.reason,
            note: liveReports.note,
            status: liveReports.status,
            createdAt: liveReports.createdAt,
          })
          .from(liveReports)
          .innerJoin(liveStreams, eq(liveReports.streamId, liveStreams.id))
          .innerJoin(users, eq(liveReports.reporterId, users.id))
          .where(eq(liveReports.status, 'pending'))
          .orderBy(desc(liveReports.id))
          .limit(30),
      ]);

      res.json({
        summary: summary ?? { totalStreams: 0, liveNow: 0, scheduledCount: 0, totalGiftCoins: 0 },
        activeStreams: activeStreams.map((s) => ({
          ...s,
          viewerCount: s.status === 'live' ? getLiveViewerCount(s.id) : 0,
          startedAt: s.startedAt?.toISOString() ?? null,
        })),
        pendingReports: pendingReports.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
        })),
        adapter: getStreamingAdapterStatus(),
      });
    } catch (err) {
      console.error('GET /api/live/admin/overview failed:', err);
      res.status(500).json({ error: 'Gagal memuat monitoring live admin.' });
    }
  });

  app.post('/api/live/admin/streams/:id/terminate', requireAdmin, jsonUpload, async (req, res) => {
    try {
      const streamId = toSafeId(req.params['id']);
      if (!streamId) {
        res.status(400).json({ error: 'ID stream tidak valid.' });
        return;
      }
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : 'Terminasi darurat admin';
      await db
        .update(liveStreams)
        .set({ status: 'ended', endedAt: new Date(), updatedAt: new Date() })
        .where(eq(liveStreams.id, streamId));
      await db.insert(liveModerationActions).values({
        streamId,
        action: 'end_stream',
        reason,
      });
      broadcastGlobal({ type: 'live:stream_updated', streamId, status: 'ended', terminatedByAdmin: true });
      res.json({ ok: true });
    } catch (err) {
      console.error('POST admin terminate stream failed:', err);
      res.status(500).json({ error: 'Gagal menghentikan siaran.' });
    }
  });

  app.post('/api/live/admin/reports/:reportId/resolve', requireAdmin, jsonUpload, async (req, res) => {
    try {
      const reportId = toSafeId(req.params['reportId']);
      const status = req.body?.status === 'dismissed' ? 'dismissed' : 'resolved';
      if (!reportId) {
        res.status(400).json({ error: 'ID laporan tidak valid.' });
        return;
      }
      await db
        .update(liveReports)
        .set({ status, resolvedAt: new Date() })
        .where(eq(liveReports.id, reportId));
      res.json({ ok: true });
    } catch (err) {
      console.error('POST admin resolve live report failed:', err);
      res.status(500).json({ error: 'Gagal memperbarui laporan live.' });
    }
  });

  // Unused imports guard for strict TS
  void gt;
  void isNull;
}
