import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, RequestHandler } from 'express';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  getMessageByIdHydrated,
  getRoomById,
  getRoomMemberIds,
  getRoomMembers,
  getRoomMessages,
  getUserById,
  insertMessage,
  isUserInRoom,
  listRoomsForUser,
  searchRoomMessages,
} from '../db/queries.ts';
import {
  appendAiMessage,
  blockUser,
  clearAiMessages,
  createCallRecord,
  createChannel,
  createChannelPost,
  createCommunity,
  createEventMessage,
  createPollMessage,
  createStatusUpdate,
  deleteChannelPost,
  deleteStatusUpdate,
  deleteUserAccountData,
  getChannelPostMedia,
  getCommunityDetail,
  getMemberRole,
  getOrCreatePrivacySettings,
  getOrCreateSelfChat,
  getStarredMessagesForUser,
  getStatusMedia,
  getStorageStats,
  hideMessageForUser,
  joinCommunity,
  joinCommunityByCode,
  listActiveStatuses,
  listAiMessages,
  listBlockedUsers,
  listChannelPosts,
  listChannels,
  listCommunities,
  listUserCalls,
  listUserSessions,
  markViewOnceOpened,
  postCommunityAnnouncement,
  reactToStatus,
  recordStatusView,
  removeRoomMember,
  revokeUserSession,
  rsvpGroupEvent,
  runGlobalSearch,
  setUserPin,
  toggleChannelPostReaction,
  toggleFollowChannel,
  toggleMessageStar,
  unblockUser,
  updateCallRecord,
  updateMemberRole,
  updatePrivacySettings,
  updateRoomAdvancedSettings,
  updateRoomMemberPrefs,
  updateUserProfileFields,
  verifyPin,
  voteInPoll,
} from '../db/queriesSocial.ts';
import { asc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { adminSupportMessages, userReports, users } from '../db/schema.ts';
import { askInlineRoomAi, askObrolAssistant, summarizeChatTranscript } from './ai.ts';
import {
  OBROL_AI_BOT_UID,
  OBROL_AI_DISPLAY_NAME,
  parseAiMention,
} from '../utils/aiMention.ts';
import { validateUserReportInput } from '../utils/privacySecurity.ts';
import {
  isValidSupportThreadToken,
  validateSupportMessageInput,
} from '../utils/supportChat.ts';
import {
  MAX_ATTACHMENT_BYTES,
  isImageMime,
  type ChatMessage,
} from '../utils/chatLogic.ts';
import {
  MAX_STATUS_AUDIO_BYTES,
  MAX_STATUS_PHOTO_BYTES,
  MAX_STATUS_VIDEO_BYTES,
  MIME_TO_EXT,
  STATUS_FILE_PREFIX,
  getStatusMaxBytes,
  isAllowedStatusAudioMime,
  isAllowedStatusImageMime,
  isAllowedStatusVideoMime,
  normalizeMimeBase,
  parseByteRange,
  sanitizeStoredMediaFilename,
} from '../utils/statusMedia.ts';
import type { UserRow } from '../db/schema.ts';
import { buildFullBackupRooms, registerChatDataRoutes } from './chatDataRoutes.ts';

const STATUS_MEDIA_DIR = path.resolve(process.cwd(), '.obrol-media');

function ensureStatusMediaDir() {
  if (!fs.existsSync(STATUS_MEDIA_DIR)) {
    fs.mkdirSync(STATUS_MEDIA_DIR, { recursive: true });
  }
}

function resolveSafeStatusFilePath(mediaData: string | null | undefined): string | null {
  const safeName = sanitizeStoredMediaFilename(mediaData);
  if (!safeName) return null;
  const resolved = path.resolve(STATUS_MEDIA_DIR, safeName);
  if (!resolved.startsWith(STATUS_MEDIA_DIR + path.sep)) return null;
  return resolved;
}

function safeDecodeHeader(value: unknown, maxLen: number): string {
  if (typeof value !== 'string' || !value) return '';
  try {
    return decodeURIComponent(value).trim().slice(0, maxLen);
  } catch {
    return value.trim().slice(0, maxLen);
  }
}

export interface SocialRouteDeps {
  jsonUpload: RequestHandler;
  ensurePrincipalUser: (req: AuthRequest) => Promise<UserRow>;
  assertRoomAccess: (
    roomId: number,
    userId: number,
  ) => Promise<
    | { ok: true; room: NonNullable<Awaited<ReturnType<typeof getRoomById>>> }
    | { ok: false; status: number; error: string }
  >;
  broadcastGlobal: (payload: unknown) => void;
  broadcastToUser: (userId: number, payload: unknown) => void;
  broadcastToRoom: (roomId: number, payload: unknown) => void;
  emitRoomPreview: (
    room: { id: number; isPrivate: boolean; isDirect: boolean },
    saved: ChatMessage,
  ) => Promise<void>;
}

function getSessionFingerprint(req: AuthRequest): string {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return 'unknown';
  return crypto.createHash('sha256').update(token).digest('hex').slice(0, 32);
}

export function registerSocialRoutes(app: Express, deps: SocialRouteDeps): void {
  const {
    jsonUpload,
    ensurePrincipalUser,
    assertRoomAccess,
    broadcastGlobal,
    broadcastToUser,
    broadcastToRoom,
    emitRoomPreview,
  } = deps;

  // ---------- Self-Chat (Catatan Saya) ----------
  app.post('/api/rooms/self', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const room = await getOrCreateSelfChat(user.id, user.displayName);
      const all = await listRoomsForUser(user.id);
      const summary = all.find((r) => r.id === room.id);
      res.json({ room: summary ?? room });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Gagal membuka Catatan Saya.' });
    }
  });

  // ---------- Room Member Preferences (pin, archive, mute, favorite, lock) ----------
  app.patch('/api/rooms/:roomId/prefs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const roomId = Number(req.params['roomId']);
      const access = await assertRoomAccess(roomId, user.id);
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      const prefs: Record<string, boolean> = {};
      for (const key of ['isArchived', 'isMuted', 'isPinned', 'isFavorite', 'isLocked'] as const) {
        if (typeof req.body?.[key] === 'boolean') prefs[key] = req.body[key];
      }
      if (prefs['isLocked'] === true && (!user.chatLockPinHash || !user.chatLockPinSalt)) {
        res.status(400).json({
          error: 'Atur PIN Kunci Chat terlebih dahulu di tab Pengaturan → Keamanan.',
        });
        return;
      }

      const updated = await updateRoomMemberPrefs(roomId, user.id, prefs);
      res.json({ prefs: updated });
    } catch (error) {
      res.status(500).json({ error: 'Gagal menyimpan preferensi obrolan.' });
    }
  });

  // ---------- Room Advanced Settings & Admin Controls ----------
  app.patch('/api/rooms/:roomId/settings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const roomId = Number(req.params['roomId']);
      const room = await getRoomById(roomId);
      if (!room) {
        res.status(404).json({ error: 'Ruang tidak ditemukan.' });
        return;
      }
      const role = await getMemberRole(roomId, user.id);
      const isPrivileged = room.createdById === user.id || role === 'owner' || role === 'admin';
      if (!isPrivileged && !room.isDirect && !room.isSelfChat) {
        res.status(403).json({ error: 'Hanya pemilik atau admin ruang yang dapat mengubah pengaturan.' });
        return;
      }

      const updates: {
        adminOnly?: boolean;
        disappearingSeconds?: number | null;
        communityId?: number | null;
      } = {};
      if (typeof req.body?.adminOnly === 'boolean' && !room.isDirect) {
        updates.adminOnly = req.body.adminOnly;
      }
      if ('disappearingSeconds' in (req.body ?? {})) {
        const val = req.body.disappearingSeconds;
        updates.disappearingSeconds =
          val === null || val === 0 ? null : [86400, 604800, 7776000].includes(Number(val)) ? Number(val) : null;
      }
      if ('communityId' in (req.body ?? {})) {
        const cid = req.body.communityId;
        updates.communityId = cid === null ? null : Number.isInteger(Number(cid)) ? Number(cid) : null;
      }

      const updated = await updateRoomAdvancedSettings(roomId, updates);
      if (updated) {
        broadcastToRoom(roomId, {
          type: 'room:updated',
          room: {
            id: updated.id,
            adminOnly: updated.adminOnly,
            disappearingSeconds: updated.disappearingSeconds,
            communityId: updated.communityId,
          },
        });
      }
      res.json({ room: updated });
    } catch (error) {
      res.status(500).json({ error: 'Gagal memperbarui pengaturan lanjutan ruang.' });
    }
  });

  app.patch('/api/rooms/:roomId/members/:targetUserId/role', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const roomId = Number(req.params['roomId']);
      const targetUserId = Number(req.params['targetUserId']);
      const nextRole = req.body?.role === 'admin' ? 'admin' : 'member';
      const room = await getRoomById(roomId);
      if (!room || room.isDirect) {
        res.status(404).json({ error: 'Ruang tidak ditemukan.' });
        return;
      }
      if (room.createdById !== user.id) {
        res.status(403).json({ error: 'Hanya pemilik grup yang dapat mengatur peran admin.' });
        return;
      }
      await updateMemberRole(roomId, targetUserId, nextRole);
      const members = await getRoomMembers(roomId);
      broadcastToRoom(roomId, { type: 'room:members_updated', roomId, members });
      res.json({ members });
    } catch {
      res.status(500).json({ error: 'Gagal memperbarui peran anggota.' });
    }
  });

  app.delete('/api/rooms/:roomId/members/:targetUserId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const roomId = Number(req.params['roomId']);
      const targetUserId = Number(req.params['targetUserId']);
      const room = await getRoomById(roomId);
      if (!room || room.isDirect) {
        res.status(404).json({ error: 'Ruang tidak ditemukan.' });
        return;
      }
      const role = await getMemberRole(roomId, user.id);
      if (room.createdById !== user.id && role !== 'admin' && targetUserId !== user.id) {
        res.status(403).json({ error: 'Tidak memiliki izin untuk mengeluarkan anggota ini.' });
        return;
      }
      await removeRoomMember(roomId, targetUserId);
      const members = await getRoomMembers(roomId);
      broadcastToRoom(roomId, { type: 'room:members_updated', roomId, members });
      res.json({ ok: true, members });
    } catch {
      res.status(500).json({ error: 'Gagal mengeluarkan anggota.' });
    }
  });

  // ---------- Date search + Export chat ----------
  app.get('/api/rooms/:roomId/export', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const roomId = Number(req.params['roomId']);
      const access = await assertRoomAccess(roomId, user.id);
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      const msgs = await getRoomMessages(roomId, 200, user.id);
      const lines = [
        `Riwayat Obrolan Obrol — ${access.room.name}`,
        `Diekspor pada: ${new Date().toLocaleString('id-ID')}`,
        '---',
        ...msgs.map(
          (m) =>
            `[${new Date(m.createdAt).toLocaleString('id-ID')}] ${m.sender.displayName}: ${
              m.body || (m.attachment ? `[Lampiran: ${m.attachment.name}]` : '[Pesan khusus]')
            }`,
        ),
      ];
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="obrol-${access.room.slug}.txt"`,
      );
      res.send(lines.join('\n'));
    } catch {
      res.status(500).json({ error: 'Gagal mengekspor obrolan.' });
    }
  });

  app.get('/api/rooms/:roomId/search-date', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const roomId = Number(req.params['roomId']);
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
      const date = typeof req.query['date'] === 'string' ? req.query['date'].trim() : '';
      const access = await assertRoomAccess(roomId, user.id);
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined;
      const results = await searchRoomMessages(roomId, q, user.id, validDate);
      res.json({ results });
    } catch {
      res.status(500).json({ error: 'Gagal mencari pesan berdasarkan tanggal.' });
    }
  });

  // ---------- Star, Delete-for-me, Forward, View-Once ----------
  app.post('/api/messages/:messageId/star', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const messageId = Number(req.params['messageId']);
      const isStarred = await toggleMessageStar(messageId, user.id);
      res.json({ messageId, isStarred });
    } catch {
      res.status(500).json({ error: 'Gagal menyematkan bintang pada pesan.' });
    }
  });

  app.get('/api/starred', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const roomId = req.query['roomId'] ? Number(req.query['roomId']) : undefined;
      const items = await getStarredMessagesForUser(
        user.id,
        roomId && Number.isInteger(roomId) ? roomId : undefined,
      );
      res.json({ items });
    } catch {
      res.status(500).json({ error: 'Gagal memuat pesan berbintang.' });
    }
  });

  app.post('/api/messages/:messageId/hide', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const messageId = Number(req.params['messageId']);
      await hideMessageForUser(messageId, user.id);
      res.json({ ok: true, messageId });
    } catch {
      res.status(500).json({ error: 'Gagal menghapus pesan untuk Anda.' });
    }
  });

  app.post('/api/messages/:messageId/forward', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const messageId = Number(req.params['messageId']);
      const targetRoomId = Number(req.body?.targetRoomId);
      const src = await getMessageByIdHydrated(messageId, user.id);
      if (!src) {
        res.status(404).json({ error: 'Pesan sumber tidak ditemukan.' });
        return;
      }
      const srcAccess = await assertRoomAccess(src.roomId, user.id);
      const dstAccess = await assertRoomAccess(targetRoomId, user.id);
      if (!srcAccess.ok || !dstAccess.ok) {
        res.status(403).json({ error: 'Anda tidak memiliki akses ke ruang sumber atau tujuan.' });
        return;
      }
      const bodyText = src.body || (src.attachment ? `Lampiran: ${src.attachment.name}` : '');
      const saved = await insertMessage({
        roomId: targetRoomId,
        userId: user.id,
        body: bodyText,
        messageType: 'forwarded',
        forwardedFromName: src.sender.displayName,
      });
      broadcastToRoom(targetRoomId, { type: 'message:new', roomId: targetRoomId, message: saved });
      await emitRoomPreview(dstAccess.room, saved);
      res.status(201).json({ message: saved });
    } catch {
      res.status(500).json({ error: 'Gagal meneruskan pesan.' });
    }
  });

  app.post('/api/messages/:messageId/open-once', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const messageId = Number(req.params['messageId']);
      const msg = await getMessageByIdHydrated(messageId, user.id);
      if (!msg) {
        res.status(404).json({ error: 'Pesan tidak ditemukan.' });
        return;
      }
      const access = await assertRoomAccess(msg.roomId, user.id);
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      const result = await markViewOnceOpened(messageId);
      if (!result) {
        res.status(404).json({ error: 'Pesan sekali lihat tidak tersedia.' });
        return;
      }
      broadcastToRoom(msg.roomId, {
        type: 'message:view_once_opened',
        roomId: msg.roomId,
        messageId,
        openedAt: result.openedAt,
      });
      res.json(result);
    } catch {
      res.status(500).json({ error: 'Gagal membuka pesan sekali lihat.' });
    }
  });

  // ---------- Polls ----------
  app.post('/api/rooms/:roomId/polls', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const roomId = Number(req.params['roomId']);
      const access = await assertRoomAccess(roomId, user.id);
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
      const rawOptions = Array.isArray(req.body?.options) ? req.body.options : [];
      const options = rawOptions
        .map((o: unknown) => (typeof o === 'string' ? o.trim() : ''))
        .filter(Boolean)
        .slice(0, 8);
      const allowMultiple = Boolean(req.body?.allowMultiple);

      if (question.length < 2 || options.length < 2) {
        res.status(400).json({ error: 'Isi pertanyaan dan minimal 2 opsi pilihan.' });
        return;
      }

      const { messageId } = await createPollMessage({
        roomId,
        userId: user.id,
        question,
        options,
        allowMultiple,
      });
      const saved = await getMessageByIdHydrated(messageId, user.id);
      if (saved) {
        broadcastToRoom(roomId, { type: 'message:new', roomId, message: saved });
        await emitRoomPreview(access.room, saved);
      }
      res.status(201).json({ message: saved });
    } catch {
      res.status(500).json({ error: 'Gagal membuat polling.' });
    }
  });

  app.post('/api/polls/:pollId/vote', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const pollId = Number(req.params['pollId']);
      const optionId = Number(req.body?.optionId);
      const result = await voteInPoll(pollId, optionId, user.id);
      if (!result || !result.poll) {
        res.status(404).json({ error: 'Polling tidak ditemukan.' });
        return;
      }
      broadcastToRoom(result.roomId, {
        type: 'poll:updated',
        roomId: result.roomId,
        poll: result.poll,
      });
      res.json({ poll: result.poll });
    } catch {
      res.status(500).json({ error: 'Gagal mengirim suara polling.' });
    }
  });

  // ---------- Group Events ----------
  app.post('/api/rooms/:roomId/events', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const roomId = Number(req.params['roomId']);
      const access = await assertRoomAccess(roomId, user.id);
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const location = typeof req.body?.location === 'string' ? req.body.location.trim() : '';
      const eventAt = new Date(String(req.body?.eventAt ?? ''));
      if (title.length < 2 || Number.isNaN(eventAt.getTime())) {
        res.status(400).json({ error: 'Isi judul acara dan tanggal/waktu yang valid.' });
        return;
      }

      const { messageId } = await createEventMessage({
        roomId,
        userId: user.id,
        title,
        description,
        location,
        eventAt,
      });
      const saved = await getMessageByIdHydrated(messageId, user.id);
      if (saved) {
        broadcastToRoom(roomId, { type: 'message:new', roomId, message: saved });
        await emitRoomPreview(access.room, saved);
      }
      res.status(201).json({ message: saved });
    } catch {
      res.status(500).json({ error: 'Gagal membuat acara grup.' });
    }
  });

  app.post('/api/events/:eventId/rsvp', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const eventId = Number(req.params['eventId']);
      const status =
        req.body?.status === 'maybe' || req.body?.status === 'declined' ? req.body.status : 'going';
      const result = await rsvpGroupEvent(eventId, user.id, status);
      if (!result || !result.event) {
        res.status(404).json({ error: 'Acara tidak ditemukan.' });
        return;
      }
      broadcastToRoom(result.roomId, {
        type: 'event:updated',
        roomId: result.roomId,
        event: result.event,
      });
      res.json({ event: result.event });
    } catch {
      res.status(500).json({ error: 'Gagal menyimpan konfirmasi kehadiran.' });
    }
  });

  // ---------- Status Updates ----------
  app.get('/api/status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const statuses = await listActiveStatuses(user.id);
      res.json({ statuses });
    } catch {
      res.status(500).json({ error: 'Gagal memuat status.' });
    }
  });

  app.post('/api/status', jsonUpload, requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const rawType = typeof req.body?.type === 'string' ? req.body.type : 'text';
      const type: 'text' | 'image' | 'video' | 'voice' | 'music' =
        rawType === 'image' || rawType === 'video' || rawType === 'voice' || rawType === 'music'
          ? rawType
          : 'text';
      const rawAudience = typeof req.body?.audience === 'string' ? req.body.audience : 'all';
      const audience =
        rawAudience === 'contacts' || rawAudience === 'selected' || rawAudience === 'only_me'
          ? rawAudience
          : 'all';
      const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      const bgColor = typeof req.body?.bgColor === 'string' ? req.body.bgColor.trim() : '#0f766e';
      const mediaMime = typeof req.body?.mediaMime === 'string' ? req.body.mediaMime.trim() : null;
      const rawData = typeof req.body?.base64Data === 'string' ? req.body.base64Data.trim() : null;

      let cleanBase64: string | null = null;
      if (type === 'image') {
        if (!mediaMime || !isImageMime(mediaMime) || !rawData) {
          res.status(400).json({ error: 'Gambar status tidak valid (gunakan PNG, JPG, atau WebP).' });
          return;
        }
        const b64 = rawData.includes(',') ? rawData.split(',')[1] ?? '' : rawData;
        if (!b64 || Buffer.from(b64, 'base64').length > MAX_ATTACHMENT_BYTES) {
          res.status(400).json({ error: 'Ukuran gambar maksimal 2,5 MB.' });
          return;
        }
        cleanBase64 = b64;
      } else if (type === 'voice') {
        const mimeBase = (mediaMime || '').split(';')[0]?.trim().toLowerCase() || '';
        const allowedAudio = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/mp3'];
        if (!rawData || !allowedAudio.includes(mimeBase)) {
          res.status(400).json({ error: 'Rekaman suara tidak valid.' });
          return;
        }
        const b64 = rawData.includes(',') ? rawData.split(',')[1] ?? '' : rawData;
        if (!b64 || Buffer.from(b64, 'base64').length > MAX_ATTACHMENT_BYTES) {
          res.status(400).json({ error: 'Ukuran audio maksimal 2,5 MB.' });
          return;
        }
        cleanBase64 = b64;
      } else if (type === 'video') {
        const mimeBase = (mediaMime || '').split(';')[0]?.trim().toLowerCase() || '';
        const allowedVideo = ['video/mp4', 'video/webm', 'video/quicktime'];
        if (!rawData || !allowedVideo.includes(mimeBase)) {
          res.status(400).json({ error: 'Video status harus berformat MP4, WebM, atau MOV.' });
          return;
        }
        const b64 = rawData.includes(',') ? rawData.split(',')[1] ?? '' : rawData;
        if (!b64 || Buffer.from(b64, 'base64').length > 3_500_000) {
          res.status(400).json({ error: 'Ukuran video maksimal 3,5 MB.' });
          return;
        }
        cleanBase64 = b64;
      } else if (!body) {
        res.status(400).json({ error: type === 'music' ? 'Masukkan URL musik yang valid.' : 'Tulis teks status terlebih dahulu.' });
        return;
      }

      const row = await createStatusUpdate({
        userId: user.id,
        type,
        body,
        bgColor,
        mediaData: cleanBase64,
        mediaMime: cleanBase64 ? mediaMime : null,
        audience,
      });
      broadcastGlobal({ type: 'status:new', statusId: row.id, userId: user.id });
      res.status(201).json({ id: row.id });
    } catch {
      res.status(500).json({ error: 'Gagal membuat status.' });
    }
  });

  app.post('/api/status/upload', requireAuth, async (req: AuthRequest, res) => {
    let tempFilePath: string | null = null;
    try {
      const user = await ensurePrincipalUser(req);
      const rawType = safeDecodeHeader(req.headers['x-status-type'], 20);
      const type: 'image' | 'video' | 'voice' =
        rawType === 'video' ? 'video' : rawType === 'voice' ? 'voice' : 'image';
      const rawAudience = safeDecodeHeader(req.headers['x-status-audience'], 20);
      const audience =
        rawAudience === 'contacts' || rawAudience === 'selected' || rawAudience === 'only_me'
          ? rawAudience
          : 'all';
      const rawBg = safeDecodeHeader(req.headers['x-status-bg'], 16);
      const bgColor = /^#[0-9a-fA-F]{3,8}$/.test(rawBg) ? rawBg : '#0f766e';
      const body = safeDecodeHeader(req.headers['x-status-body'], 4000);
      const mediaMimeRaw =
        safeDecodeHeader(req.headers['x-media-mime'], 80) ||
        (typeof req.headers['content-type'] === 'string' ? req.headers['content-type'] : '');
      const mimeBase = normalizeMimeBase(mediaMimeRaw);

      if (type === 'image' && !isAllowedStatusImageMime(mimeBase)) {
        res.status(400).json({
          error: 'Format foto tidak didukung. Gunakan JPG, PNG, WebP, GIF, atau AVIF.',
        });
        return;
      }
      if (type === 'video' && !isAllowedStatusVideoMime(mimeBase)) {
        res.status(400).json({
          error: 'Format video tidak didukung. Gunakan MP4, WebM, MOV, atau M4V.',
        });
        return;
      }
      if (type === 'voice' && !isAllowedStatusAudioMime(mimeBase)) {
        res.status(400).json({ error: 'Format audio tidak didukung.' });
        return;
      }

      const maxBytes = getStatusMaxBytes(type);
      const declaredLength = Number(req.headers['content-length'] || 0);
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        res.status(413).json({
          error:
            type === 'video'
              ? `Ukuran video maksimal ${Math.round(MAX_STATUS_VIDEO_BYTES / (1024 * 1024 * 1024))} GB.`
              : type === 'voice'
                ? `Ukuran audio maksimal ${Math.round(MAX_STATUS_AUDIO_BYTES / (1024 * 1024))} MB.`
                : `Ukuran foto maksimal ${Math.round(MAX_STATUS_PHOTO_BYTES / (1024 * 1024))} MB.`,
        });
        return;
      }

      // Prevent premature Node HTTP timeout on large multi-GB streaming video uploads
      req.setTimeout(0);
      res.setTimeout(0);

      const ext = MIME_TO_EXT[mimeBase] || (type === 'video' ? 'mp4' : type === 'voice' ? 'webm' : 'jpg');
      ensureStatusMediaDir();
      const storedFilename = `${crypto.randomUUID()}.${ext}`;
      tempFilePath = path.join(STATUS_MEDIA_DIR, storedFilename);

      const writeStream = fs.createWriteStream(tempFilePath);
      let bytesWritten = 0;
      let tooLarge = false;

      await new Promise<void>((resolve, reject) => {
        req.on('data', (chunk: Buffer) => {
          bytesWritten += chunk.length;
          if (bytesWritten > maxBytes) {
            tooLarge = true;
            req.unpipe(writeStream);
            writeStream.destroy();
            req.destroy();
            resolve();
            return;
          }
          if (!writeStream.write(chunk)) {
            req.pause();
            writeStream.once('drain', () => req.resume());
          }
        });
        req.on('end', () => {
          if (!tooLarge) {
            writeStream.end(() => resolve());
          }
        });
        req.on('error', (err) => {
          writeStream.destroy();
          reject(err);
        });
        req.on('aborted', () => {
          writeStream.destroy();
          reject(new Error('Upload dibatalkan.'));
        });
        writeStream.on('error', (err) => {
          reject(err);
        });
      });

      if (tooLarge) {
        if (tempFilePath && fs.existsSync(tempFilePath)) {
          fs.unlinkSync(tempFilePath);
        }
        if (!res.headersSent) {
          res.status(413).json({
            error:
              type === 'video'
                ? 'Ukuran video melebihi batas 9 GB.'
                : type === 'voice'
                  ? 'Ukuran audio melebihi batas 5 MB.'
                  : 'Ukuran foto melebihi batas 25 MB.',
          });
        }
        return;
      }

      if (bytesWritten === 0) {
        if (tempFilePath && fs.existsSync(tempFilePath)) {
          fs.unlinkSync(tempFilePath);
        }
        res.status(400).json({ error: 'File media kosong.' });
        return;
      }

      const row = await createStatusUpdate({
        userId: user.id,
        type,
        body,
        bgColor,
        mediaData: `${STATUS_FILE_PREFIX}${storedFilename}`,
        mediaMime: mimeBase,
        audience,
      });
      tempFilePath = null; // Owned by DB record now
      broadcastGlobal({ type: 'status:new', statusId: row.id, userId: user.id });
      res.status(201).json({ id: row.id, bytes: bytesWritten });
    } catch {
      if (tempFilePath && fs.existsSync(tempFilePath)) {
        try {
          fs.unlinkSync(tempFilePath);
        } catch {
          // ignore cleanup failure
        }
      }
      if (!res.headersSent) {
        res.status(500).json({ error: 'Gagal mengunggah media status.' });
      }
    }
  });

  app.get('/api/status/:statusId/media', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensurePrincipalUser(req);
      const statusId = Number(req.params['statusId']);
      if (!Number.isInteger(statusId) || statusId <= 0) {
        res.status(400).end();
        return;
      }
      const row = await getStatusMedia(statusId);
      if (!row || !row.mediaData || !row.mediaMime) {
        res.status(404).end();
        return;
      }

      const safeFilePath = resolveSafeStatusFilePath(row.mediaData);
      if (safeFilePath) {
        if (!fs.existsSync(safeFilePath)) {
          res.status(404).end();
          return;
        }
        const stat = fs.statSync(safeFilePath);
        const totalSize = stat.size;
        res.setHeader('Content-Type', row.mediaMime);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.setHeader('X-Content-Type-Options', 'nosniff');

        const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
        if (rangeHeader) {
          const parsed = parseByteRange(rangeHeader, totalSize);
          if (!parsed) {
            res.setHeader('Content-Range', `bytes */${totalSize}`);
            res.status(416).end();
            return;
          }
          const chunkSize = parsed.end - parsed.start + 1;
          res.status(206);
          res.setHeader('Content-Range', `bytes ${parsed.start}-${parsed.end}/${totalSize}`);
          res.setHeader('Content-Length', String(chunkSize));
          fs.createReadStream(safeFilePath, { start: parsed.start, end: parsed.end }).pipe(res);
          return;
        }

        res.setHeader('Content-Length', String(totalSize));
        fs.createReadStream(safeFilePath).pipe(res);
        return;
      }

      // Backwards compatible legacy base64 rows
      const buf = Buffer.from(row.mediaData, 'base64');
      res.setHeader('Content-Type', row.mediaMime);
      res.setHeader('Cache-Control', 'private, max-age=1800');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Length', String(buf.length));
      res.send(buf);
    } catch {
      res.status(500).end();
    }
  });

  app.post('/api/status/:statusId/view', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      await recordStatusView(Number(req.params['statusId']), user.id);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Gagal mencatat tayangan status.' });
    }
  });

  app.post('/api/status/:statusId/react', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim().slice(0, 12) : '';
      if (!emoji) {
        res.status(400).json({ error: 'Pilih emoji reaksi.' });
        return;
      }
      await reactToStatus(Number(req.params['statusId']), user.id, emoji);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Gagal memberi reaksi status.' });
    }
  });

  app.delete('/api/status/:statusId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const statusId = Number(req.params['statusId']);
      const existing = await getStatusMedia(statusId);
      const ok = await deleteStatusUpdate(statusId, user.id);
      if (!ok) {
        res.status(404).json({ error: 'Status tidak ditemukan.' });
        return;
      }
      const safeFilePath = resolveSafeStatusFilePath(existing?.mediaData);
      if (safeFilePath && fs.existsSync(safeFilePath)) {
        try {
          fs.unlinkSync(safeFilePath);
        } catch {
          // ignore cleanup failure
        }
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Gagal menghapus status.' });
    }
  });

  // ---------- Channels ----------
  app.get('/api/channels', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const q = typeof req.query['q'] === 'string' ? req.query['q'] : '';
      const channels = await listChannels(user.id, q);
      res.json({ channels });
    } catch {
      res.status(500).json({ error: 'Gagal memuat saluran.' });
    }
  });

  app.post('/api/channels', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      if (name.length < 2 || name.length > 60) {
        res.status(400).json({ error: 'Nama saluran harus antara 2–60 karakter.' });
        return;
      }
      const ch = await createChannel({
        name,
        description,
        isPrivate: Boolean(req.body?.isPrivate),
        createdById: user.id,
      });
      res.status(201).json({ channel: ch });
    } catch {
      res.status(500).json({ error: 'Gagal membuat saluran.' });
    }
  });

  app.post('/api/channels/:channelId/follow', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const isFollowing = await toggleFollowChannel(Number(req.params['channelId']), user.id);
      res.json({ isFollowing });
    } catch {
      res.status(500).json({ error: 'Gagal mengubah status mengikuti saluran.' });
    }
  });

  app.get('/api/channels/:channelId/posts', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const posts = await listChannelPosts(Number(req.params['channelId']), user.id);
      res.json({ posts });
    } catch {
      res.status(500).json({ error: 'Gagal memuat kiriman saluran.' });
    }
  });

  app.post('/api/channels/:channelId/posts', jsonUpload, requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const channelId = Number(req.params['channelId']);
      const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      const mediaMime = typeof req.body?.mediaMime === 'string' ? req.body.mediaMime.trim() : null;
      const rawData = typeof req.body?.base64Data === 'string' ? req.body.base64Data.trim() : null;
      if (!body && !rawData) {
        res.status(400).json({ error: 'Tulis isi kiriman saluran terlebih dahulu.' });
        return;
      }
      let cleanBase64: string | null = null;
      if (rawData && mediaMime && isImageMime(mediaMime)) {
        const b64 = rawData.includes(',') ? rawData.split(',')[1] ?? '' : rawData;
        if (!b64 || Buffer.from(b64, 'base64').length > MAX_ATTACHMENT_BYTES) {
          res.status(400).json({ error: 'Ukuran gambar maksimal 2,5 MB.' });
          return;
        }
        cleanBase64 = b64;
      }
      const post = await createChannelPost({
        channelId,
        authorId: user.id,
        body,
        mediaData: cleanBase64,
        mediaMime,
      });
      if (!post) {
        res.status(403).json({ error: 'Hanya pemilik saluran yang dapat membuat kiriman.' });
        return;
      }
      broadcastGlobal({ type: 'channel:post', channelId, postId: post.id });
      res.status(201).json({ post });
    } catch {
      res.status(500).json({ error: 'Gagal mengirim pembaruan saluran.' });
    }
  });

  app.get('/api/channel-posts/:postId/media', requireAuth, async (_req: AuthRequest, res) => {
    const row = await getChannelPostMedia(Number(_req.params['postId']));
    if (!row || !row.mediaData || !row.mediaMime) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', row.mediaMime);
    res.send(Buffer.from(row.mediaData, 'base64'));
  });

  app.post('/api/channel-posts/:postId/react', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim().slice(0, 12) : '👍';
      await toggleChannelPostReaction(Number(req.params['postId']), user.id, emoji);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Gagal memberi reaksi.' });
    }
  });

  app.delete('/api/channel-posts/:postId', requireAuth, async (req: AuthRequest, res) => {
    const user = await ensurePrincipalUser(req);
    const ok = await deleteChannelPost(Number(req.params['postId']), user.id);
    if (!ok) {
      res.status(403).json({ error: 'Tidak diizinkan menghapus kiriman ini.' });
      return;
    }
    res.json({ ok: true });
  });

  // ---------- Communities ----------
  app.get('/api/communities', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const communities = await listCommunities(user.id);
      res.json({ communities });
    } catch {
      res.status(500).json({ error: 'Gagal memuat komunitas.' });
    }
  });

  app.post('/api/communities', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      if (name.length < 2 || name.length > 60) {
        res.status(400).json({ error: 'Nama komunitas harus antara 2–60 karakter.' });
        return;
      }
      const cm = await createCommunity({
        name,
        description,
        isPrivate: Boolean(req.body?.isPrivate),
        createdById: user.id,
      });
      res.status(201).json({ community: cm });
    } catch {
      res.status(500).json({ error: 'Gagal membuat komunitas.' });
    }
  });

  app.post('/api/communities/join', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const inviteCode = typeof req.body?.inviteCode === 'string' ? req.body.inviteCode.trim() : '';
      const cm = await joinCommunityByCode(inviteCode, user.id);
      if (!cm) {
        res.status(404).json({ error: 'Kode undangan komunitas tidak ditemukan.' });
        return;
      }
      res.json({ community: cm });
    } catch {
      res.status(500).json({ error: 'Gagal bergabung ke komunitas.' });
    }
  });

  app.get('/api/communities/:communityId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const detail = await getCommunityDetail(Number(req.params['communityId']), user.id);
      if (!detail) {
        res.status(404).json({ error: 'Komunitas tidak ditemukan.' });
        return;
      }
      res.json({ community: detail });
    } catch {
      res.status(500).json({ error: 'Gagal memuat detail komunitas.' });
    }
  });

  app.post('/api/communities/:communityId/join', requireAuth, async (req: AuthRequest, res) => {
    const user = await ensurePrincipalUser(req);
    await joinCommunity(Number(req.params['communityId']), user.id);
    res.json({ ok: true });
  });

  app.post('/api/communities/:communityId/announcements', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const communityId = Number(req.params['communityId']);
      const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      if (!body) {
        res.status(400).json({ error: 'Tulis pengumuman terlebih dahulu.' });
        return;
      }
      const ann = await postCommunityAnnouncement(communityId, user.id, body);
      if (!ann) {
        res.status(403).json({ error: 'Hanya admin komunitas yang dapat mengirim pengumuman.' });
        return;
      }
      broadcastGlobal({ type: 'community:announcement', communityId });
      res.status(201).json({ announcement: ann });
    } catch {
      res.status(500).json({ error: 'Gagal mengirim pengumuman.' });
    }
  });

  // ---------- Calls History ----------
  app.get('/api/calls', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const calls = await listUserCalls(user.id);
      res.json({ calls });
    } catch {
      res.status(500).json({ error: 'Gagal memuat riwayat panggilan.' });
    }
  });

  app.post('/api/calls', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const calleeId = req.body?.calleeId ? Number(req.body.calleeId) : null;
      const roomId = req.body?.roomId ? Number(req.body.roomId) : null;
      const callType = req.body?.callType === 'video' ? 'video' : 'voice';
      if (calleeId) {
        const target = await getUserById(calleeId);
        if (!target) {
          res.status(404).json({ error: 'Kontak tujuan tidak ditemukan.' });
          return;
        }
      }
      const row = await createCallRecord({ callerId: user.id, calleeId, roomId, callType });
      res.status(201).json({ call: row });
    } catch {
      res.status(500).json({ error: 'Gagal memulai catatan panggilan.' });
    }
  });

  app.patch('/api/calls/:callId', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensurePrincipalUser(req);
      const callId = Number(req.params['callId']);
      const status = typeof req.body?.status === 'string' ? req.body.status : undefined;
      const durationSeconds =
        Number.isFinite(Number(req.body?.durationSeconds)) ? Number(req.body.durationSeconds) : undefined;
      const ended = status === 'ended' || status === 'missed' || status === 'declined';
      const updated = await updateCallRecord(callId, {
        status,
        durationSeconds,
        ...(ended ? { endedAt: new Date() } : {}),
      });
      res.json({ call: updated });
    } catch {
      res.status(500).json({ error: 'Gagal memperbarui status panggilan.' });
    }
  });

  // ---------- Privacy, Profile, PINs, Blocks, Sessions, Storage, Backup ----------
  app.get('/api/settings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const [settings, blocked, sessions, storage] = await Promise.all([
        getOrCreatePrivacySettings(user.id),
        listBlockedUsers(user.id),
        listUserSessions(user.id, getSessionFingerprint(req)),
        getStorageStats(user.id),
      ]);
      res.json({
        settings,
        blockedUsers: blocked,
        sessions,
        storage,
        profile: {
          displayName: user.displayName,
          username: user.username,
          about: user.about,
          hasTwoFactorPin: Boolean(user.twoFactorPinHash),
          hasChatLockPin: Boolean(user.chatLockPinHash),
        },
      });
    } catch {
      res.status(500).json({ error: 'Gagal memuat pengaturan akun.' });
    }
  });

  app.patch('/api/settings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const updates: Record<string, unknown> = {};
      const boolKeys = ['readReceipts', 'aiConsent'] as const;
      for (const k of boolKeys) {
        if (typeof req.body?.[k] === 'boolean') updates[k] = req.body[k];
      }
      const strKeys = [
        'lastSeenVisibility',
        'onlineVisibility',
        'photoVisibility',
        'aboutVisibility',
        'themePreference',
        'wallpaper',
        'fontSize',
      ] as const;
      for (const k of strKeys) {
        if (typeof req.body?.[k] === 'string') updates[k] = req.body[k];
      }
      const settings = await updatePrivacySettings(user.id, updates);
      res.json({ settings });
    } catch {
      res.status(500).json({ error: 'Gagal menyimpan pengaturan.' });
    }
  });

  app.patch('/api/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const fields: { displayName?: string; username?: string | null; about?: string } = {};
      if (typeof req.body?.displayName === 'string') {
        const name = req.body.displayName.trim();
        if (name.length >= 2 && name.length <= 60) fields.displayName = name;
      }
      if (typeof req.body?.username === 'string') {
        const clean = req.body.username.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 30);
        fields.username = clean || null;
      }
      if (typeof req.body?.about === 'string') {
        fields.about = req.body.about.trim().slice(0, 180) || 'Hai! Saya menggunakan Obrol.';
      }
      const updated = await updateUserProfileFields(user.id, fields);
      res.json({
        user: updated
          ? {
              id: updated.id,
              uid: updated.uid,
              email: updated.email,
              phoneNumber: updated.phoneNumber,
              username: updated.username,
              about: updated.about,
              displayName: updated.displayName,
              avatarUrl: updated.avatarUrl,
              authProvider: updated.authProvider,
              hasTwoFactorPin: Boolean(updated.twoFactorPinHash),
              hasChatLockPin: Boolean(updated.chatLockPinHash),
            }
          : null,
      });
    } catch {
      res.status(500).json({ error: 'Gagal memperbarui profil.' });
    }
  });

  app.post('/api/security/pin', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const kind = req.body?.kind === 'twoFactor' ? 'twoFactor' : 'chatLock';
      const pin = typeof req.body?.pin === 'string' ? req.body.pin.replace(/\D/g, '') : '';
      if (req.body?.remove === true) {
        await setUserPin(user.id, kind, null);
        res.json({ ok: true, enabled: false });
        return;
      }
      if (pin.length !== 6) {
        res.status(400).json({ error: 'PIN harus berupa 6 digit angka.' });
        return;
      }
      await setUserPin(user.id, kind, pin);
      res.json({ ok: true, enabled: true });
    } catch {
      res.status(500).json({ error: 'Gagal menyimpan PIN keamanan.' });
    }
  });

  app.post('/api/security/verify-pin', requireAuth, async (req: AuthRequest, res) => {
    const user = await ensurePrincipalUser(req);
    const kind = req.body?.kind === 'twoFactor' ? 'twoFactor' : 'chatLock';
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.replace(/\D/g, '') : '';
    const ok =
      kind === 'twoFactor'
        ? verifyPin(pin, user.twoFactorPinHash, user.twoFactorPinSalt)
        : verifyPin(pin, user.chatLockPinHash, user.chatLockPinSalt);
    res.json({ ok });
  });

  app.post('/api/blocks', requireAuth, async (req: AuthRequest, res) => {
    const user = await ensurePrincipalUser(req);
    const targetId = Number(req.body?.targetUserId);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: 'Pengguna tidak valid.' });
      return;
    }
    await blockUser(user.id, targetId);
    const blocked = await listBlockedUsers(user.id);
    res.json({ blockedUsers: blocked });
  });

  app.delete('/api/blocks/:targetUserId', requireAuth, async (req: AuthRequest, res) => {
    const user = await ensurePrincipalUser(req);
    await unblockUser(user.id, Number(req.params['targetUserId']));
    const blocked = await listBlockedUsers(user.id);
    res.json({ blockedUsers: blocked });
  });

  // ---------- User Reports (Forwarded to Admin Panel) ----------
  app.post('/api/reports', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const check = validateUserReportInput({
        targetUserId: req.body?.targetUserId,
        reason: req.body?.reason,
        note: req.body?.note,
      });
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      if (check.targetUserId === user.id) {
        res.status(400).json({ error: 'Anda tidak dapat melaporkan akun Anda sendiri.' });
        return;
      }
      const targetUser = await getUserById(check.targetUserId);
      if (!targetUser) {
        res.status(404).json({ error: 'Akun pengguna yang dilaporkan tidak ditemukan.' });
        return;
      }
      const rawRoomId = Number(req.body?.roomId);
      const roomId = Number.isInteger(rawRoomId) && rawRoomId > 0 ? rawRoomId : null;

      const [created] = await db
        .insert(userReports)
        .values({
          reporterId: user.id,
          targetUserId: targetUser.id,
          roomId,
          reason: check.reason,
          note: check.note,
          status: 'pending',
        })
        .returning();

      broadcastGlobal({
        type: 'admin:report_created',
        reportId: created.id,
        targetUserId: targetUser.id,
      });

      res.json({
        ok: true,
        report: {
          id: created.id,
          reason: created.reason,
          status: created.status,
          createdAt: created.createdAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('POST /api/reports error:', error);
      res.status(500).json({ error: 'Gagal mengirim laporan ke admin.' });
    }
  });

  app.delete('/api/sessions/:sessionId', requireAuth, async (req: AuthRequest, res) => {
    const user = await ensurePrincipalUser(req);
    await revokeUserSession(user.id, String(req.params['sessionId']));
    const sessions = await listUserSessions(user.id, getSessionFingerprint(req));
    res.json({ sessions });
  });

  app.get('/api/backup/export', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const [backupData, settings, starred, callLogs] = await Promise.all([
        buildFullBackupRooms(user.id),
        getOrCreatePrivacySettings(user.id),
        getStarredMessagesForUser(user.id),
        listUserCalls(user.id),
      ]);
      const payload = {
        version: 2,
        exportedAt: new Date().toISOString(),
        app: 'Obrol',
        profile: {
          displayName: user.displayName,
          username: user.username,
          about: user.about,
          authProvider: user.authProvider,
        },
        summary: {
          roomCount: backupData.rooms.length,
          totalMessages: backupData.totalMessages,
          totalMedia: backupData.totalMedia,
        },
        settings,
        rooms: backupData.rooms,
        starredMessages: starred,
        calls: callLogs,
      };
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="obrol-backup.json"');
      res.send(JSON.stringify(payload, null, 2));
    } catch {
      res.status(500).json({ error: 'Gagal membuat cadangan data.' });
    }
  });

  app.delete('/api/account', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const confirm = String(req.body?.confirm ?? '').trim().toUpperCase();
      if (confirm !== 'HAPUS') {
        res.status(400).json({ error: 'Ketik "HAPUS" untuk mengonfirmasi penghapusan akun.' });
        return;
      }
      await deleteUserAccountData(user.id);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Gagal menghapus akun.' });
    }
  });

  // ---------- Global Search ----------
  app.get('/api/search', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const q = typeof req.query['q'] === 'string' ? req.query['q'] : '';
      const results = await runGlobalSearch(user.id, q);
      res.json(results);
    } catch {
      res.status(500).json({ error: 'Gagal menjalankan pencarian global.' });
    }
  });

  // ---------- Optional Gemini AI Assistant (Explicit Consent Required) ----------
  app.get('/api/ai/history', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const settings = await getOrCreatePrivacySettings(user.id);
      const messages = settings.aiConsent ? await listAiMessages(user.id) : [];
      res.json({ consent: settings.aiConsent, messages });
    } catch {
      res.status(500).json({ error: 'Gagal memuat riwayat Asisten AI.' });
    }
  });

  app.delete('/api/ai/history', requireAuth, async (req: AuthRequest, res) => {
    const user = await ensurePrincipalUser(req);
    await clearAiMessages(user.id);
    res.json({ ok: true });
  });

  app.post('/api/ai/chat', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const settings = await getOrCreatePrivacySettings(user.id);
      if (!settings.aiConsent) {
        res.status(403).json({
          error: 'Aktifkan persetujuan Asisten AI terlebih dahulu sebelum mengirim pertanyaan.',
        });
        return;
      }
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      if (!prompt || prompt.length > 2000) {
        res.status(400).json({ error: 'Tulis pertanyaan antara 1–2000 karakter.' });
        return;
      }

      const history = await listAiMessages(user.id);
      const userMsg = await appendAiMessage(user.id, 'user', prompt);
      const replyText = await askObrolAssistant(history, prompt);
      const assistantMsg = await appendAiMessage(user.id, 'assistant', replyText);
      res.json({ userMessage: userMsg, assistantMessage: assistantMsg });
    } catch (error) {
      console.error('AI chat error:', error);
      res.status(502).json({
        error:
          error instanceof Error
            ? error.message
            : 'Layanan Asisten AI sedang tidak dapat diakses.',
      });
    }
  });

  app.post('/api/ai/summarize', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await ensurePrincipalUser(req);
      const settings = await getOrCreatePrivacySettings(user.id);
      if (!settings.aiConsent) {
        res.status(403).json({
          error: 'Aktifkan persetujuan Asisten AI terlebih dahulu untuk merangkum percakapan.',
        });
        return;
      }
      const roomId = Number(req.body?.roomId);
      const access = await assertRoomAccess(roomId, user.id);
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      const msgs = await getRoomMessages(roomId, 40, user.id);
      const plainMsgs = msgs
        .filter((m) => m.body && !m.isViewOnce)
        .map((m) => ({
          senderName: m.sender.displayName,
          body: m.body,
          createdAt: m.createdAt,
        }));
      const summary = await summarizeChatTranscript(access.room.name, plainMsgs);
      res.json({ summary });
    } catch (error) {
      console.error('AI summarize error:', error);
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Gagal merangkum percakapan.',
      });
    }
  });

  // ---------- Inline @ai Smart Assistant Inside Chat Rooms ----------
  const aiMentionRateMap = new Map<number, number[]>();

  async function getOrCreateObrolAiBot(): Promise<UserRow> {
    const [existing] = await db
      .select()
      .from(users)
      .where(eq(users.uid, OBROL_AI_BOT_UID))
      .limit(1);
    if (existing) return existing;

    await db
      .insert(users)
      .values({
        uid: OBROL_AI_BOT_UID,
        displayName: OBROL_AI_DISPLAY_NAME,
        username: 'ai',
        about: 'Asisten AI pintar bawaan Obrol. Sebut @ai di ruang obrolan untuk jawaban instan.',
        authProvider: 'google',
        role: 'bot',
        isVerified: true,
      })
      .onConflictDoNothing({ target: users.uid });

    const [created] = await db
      .select()
      .from(users)
      .where(eq(users.uid, OBROL_AI_BOT_UID))
      .limit(1);
    if (!created) {
      throw new Error('Gagal menyiapkan akun Obrol AI.');
    }
    return created;
  }

  app.post('/api/rooms/:roomId/ai-ask', requireAuth, async (req: AuthRequest, res) => {
    const user = await ensurePrincipalUser(req);
    const roomId = Number(req.params['roomId']);
    const access = await assertRoomAccess(roomId, user.id);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    // Simple sliding-window rate limit: max 12 @ai calls per minute per user
    const nowMs = Date.now();
    const recentHits = (aiMentionRateMap.get(user.id) ?? []).filter((t) => nowMs - t < 60_000);
    if (recentHits.length >= 12) {
      res.status(429).json({
        error: 'Terlalu banyak panggilan @ai. Tunggu sebentar lalu coba lagi.',
      });
      return;
    }
    recentHits.push(nowMs);
    aiMentionRateMap.set(user.id, recentHits);

    const rawPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const parsed = parseAiMention(rawPrompt);
    const cleanPrompt = (parsed.hasMention ? parsed.prompt : rawPrompt).slice(0, 1500);
    const rawReplyToId = req.body?.replyToMessageId;
    const replyToId =
      typeof rawReplyToId === 'number' && Number.isInteger(rawReplyToId) && rawReplyToId > 0
        ? rawReplyToId
        : null;

    let bot: UserRow | null = null;
    try {
      bot = await getOrCreateObrolAiBot();
      broadcastToRoom(roomId, {
        type: 'typing',
        roomId,
        userId: bot.id,
        displayName: OBROL_AI_DISPLAY_NAME,
        isTyping: true,
      });

      const recentMsgs = await getRoomMessages(roomId, 12, user.id);
      const context = recentMsgs
        .filter((m) => m.body && !m.isViewOnce)
        .slice(-8)
        .map((m) => ({
          senderName: m.sender.displayName,
          body: m.body,
        }));

      const replyText = await askInlineRoomAi({
        roomName: access.room.name,
        senderName: user.displayName,
        prompt: cleanPrompt,
        recentMessages: context,
      });

      const saved = await insertMessage({
        roomId,
        userId: bot.id,
        body: replyText,
        messageType: 'ai',
        replyToId,
      });

      broadcastToRoom(roomId, { type: 'message:new', roomId, message: saved });
      await emitRoomPreview(access.room, saved);

      res.json({ ok: true, message: saved });
    } catch (error) {
      console.error('POST /api/rooms/:roomId/ai-ask error:', error);
      const msg =
        error instanceof Error ? error.message : 'Obrol AI sedang tidak dapat merespons.';
      res.status(msg.includes('belum dikonfigurasi') ? 503 : 502).json({ error: msg });
    } finally {
      if (bot) {
        broadcastToRoom(roomId, {
          type: 'typing',
          roomId,
          userId: bot.id,
          displayName: OBROL_AI_DISPLAY_NAME,
          isTyping: false,
        });
      }
    }
  });

  // ---------- Public First-Page Chat Admin & Report Support ----------
  const supportRateMap = new Map<string, number[]>();

  app.get('/api/support/thread', async (req, res) => {
    try {
      const token = typeof req.query['token'] === 'string' ? req.query['token'].trim() : '';
      if (!isValidSupportThreadToken(token)) {
        res.status(400).json({ error: 'Token sesi chat tidak valid.' });
        return;
      }
      const rows = await db
        .select({
          id: adminSupportMessages.id,
          senderRole: adminSupportMessages.senderRole,
          senderName: adminSupportMessages.senderName,
          category: adminSupportMessages.category,
          body: adminSupportMessages.body,
          status: adminSupportMessages.status,
          createdAt: adminSupportMessages.createdAt,
        })
        .from(adminSupportMessages)
        .where(eq(adminSupportMessages.threadToken, token))
        .orderBy(asc(adminSupportMessages.createdAt))
        .limit(100);
      res.json({ messages: rows });
    } catch (err) {
      console.error('GET /api/support/thread error:', err);
      res.status(500).json({ error: 'Gagal memuat percakapan admin.' });
    }
  });

  app.post('/api/support/send', async (req, res) => {
    try {
      const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
      const nowMs = Date.now();
      const recent = (supportRateMap.get(ip) ?? []).filter((t) => nowMs - t < 60_000);
      if (recent.length >= 15) {
        res.status(429).json({
          error: 'Terlalu banyak pesan ke admin. Tunggu sebentar lalu coba lagi.',
        });
        return;
      }
      recent.push(nowMs);
      supportRateMap.set(ip, recent);

      const parsed = validateSupportMessageInput({
        threadToken: req.body?.threadToken,
        senderName: req.body?.senderName,
        contactInfo: req.body?.contactInfo,
        category: req.body?.category,
        body: req.body?.body,
      });
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const [saved] = await db
        .insert(adminSupportMessages)
        .values({
          threadToken: parsed.data.threadToken,
          senderRole: 'user',
          senderName: parsed.data.senderName,
          contactInfo: parsed.data.contactInfo,
          category: parsed.data.category,
          body: parsed.data.body,
          status: 'open',
        })
        .returning({
          id: adminSupportMessages.id,
          senderRole: adminSupportMessages.senderRole,
          senderName: adminSupportMessages.senderName,
          category: adminSupportMessages.category,
          body: adminSupportMessages.body,
          status: adminSupportMessages.status,
          createdAt: adminSupportMessages.createdAt,
        });

      broadcastGlobal({
        type: 'admin:support_message',
        category: parsed.data.category,
      });

      res.status(201).json({ ok: true, message: saved });
    } catch (err) {
      console.error('POST /api/support/send error:', err);
      res.status(500).json({ error: 'Gagal mengirim pesan ke admin.' });
    }
  });

  registerChatDataRoutes(app, { jsonUpload, ensurePrincipalUser });

  // Expose helper usage verification
  void getRoomMemberIds;
  void isUserInRoom;
  void broadcastToUser;
}
