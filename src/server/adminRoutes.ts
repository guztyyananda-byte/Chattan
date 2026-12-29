import crypto from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminCredentials,
  adminSupportMessages,
  messages,
  roomMembers,
  rooms,
  userLocations,
  userReports,
  userSessions,
  users,
} from '../db/schema.ts';
import {
  createPinRateLimiter,
  hashAdminPinAsync,
  verifyAdminPinAsync,
  verifyEnvPasscode,
} from '../lib/adminPinCrypto.ts';
import { validateLoginPinInput, validateNewAdminPin } from '../utils/adminPin.ts';
import { isValidSupportThreadToken } from '../utils/supportChat.ts';
import {
  issueAdminSessionToken,
  verifyAdminSessionToken,
  verifyAuthToken,
  type AdminSessionSource,
} from '../lib/session.ts';
import {
  buildDailyAnalyticsSeries,
  parseAnalyticsDays,
  validateAdminUserPatch,
  type AdminUserDTO,
  type AdminUserRole,
} from '../utils/adminLogic.ts';

interface AdminRouteDeps {
  getOnlineUserIds: () => number[];
  broadcastGlobal: (payload: unknown) => void;
}

interface AdminRequest extends Request {
  adminUsername?: string;
  adminSource?: AdminSessionSource;
}

const ADMIN_CREDENTIAL_USERNAME = 'admin';
const adminPinLimiter = createPinRateLimiter({ maxAttempts: 5, windowMs: 15 * 60_000 });

function getEnvAdminPasscode(): string {
  return (process.env['ADMIN_PASSCODE'] || '').trim();
}

function getClientIpKey(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  const firstFwd = Array.isArray(fwd) ? fwd[0] : typeof fwd === 'string' ? fwd.split(',')[0] : '';
  return (firstFwd || req.ip || req.socket.remoteAddress || 'unknown').trim().slice(0, 80);
}

function getAdminOwnerEmail(): string {
  const configured = (process.env['ADMIN_OWNER_EMAIL'] || '').trim().toLowerCase();
  return configured || 'guztyyananda@gmail.com';
}

function toSafeRole(role: string | null | undefined): AdminUserRole {
  if (role === 'admin' || role === 'moderator' || role === 'user') return role;
  return 'user';
}

function mapUserRowToDto(
  u: typeof users.$inferSelect,
  onlineSet: Set<number>,
  roomCountMap: Map<number, number>,
  msgCountMap: Map<number, number>,
): AdminUserDTO {
  return {
    id: u.id,
    uid: u.uid,
    displayName: u.displayName,
    username: u.username ?? null,
    email: u.email ?? null,
    phoneNumber: u.phoneNumber ?? null,
    about: u.about,
    avatarUrl: u.avatarUrl ?? null,
    authProvider: u.authProvider,
    role: toSafeRole(u.role),
    isVerified: Boolean(u.isVerified),
    isSuspended: Boolean(u.isSuspended),
    isOnline: onlineSet.has(u.id),
    roomCount: roomCountMap.get(u.id) ?? 0,
    messageCount: msgCountMap.get(u.id) ?? 0,
    createdAt: u.createdAt.toISOString(),
    lastSeenAt: u.lastSeenAt.toISOString(),
  };
}

export async function requireAdmin(
  req: AdminRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Akses admin diperlukan. Silakan masuk sebagai admin.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Token admin tidak valid.' });
    return;
  }

  // 1) Check dedicated HMAC-signed admin session token (from /api/admin/sso-login or /api/admin/pin-login)
  const adminPrincipal = verifyAdminSessionToken(token);
  if (adminPrincipal) {
    req.adminUsername = adminPrincipal.username;
    req.adminSource = adminPrincipal.source;
    next();
    return;
  }

  // 2) Allow signed-in app user whose database role is explicitly 'admin'
  //    or whose verified Google email matches the app owner email
  try {
    const userPrincipal = await verifyAuthToken(token);
    if (userPrincipal) {
      const [row] = await db
        .select({ id: users.id, displayName: users.displayName, role: users.role, isSuspended: users.isSuspended })
        .from(users)
        .where(eq(users.uid, userPrincipal.uid))
        .limit(1);
      if (row && row.role === 'admin' && !row.isSuspended) {
        req.adminUsername = row.displayName;
        req.adminSource = 'sso';
        next();
        return;
      }
      const isVerifiedOwner =
        userPrincipal.authProvider === 'google' &&
        Boolean(userPrincipal.emailVerified) &&
        Boolean(userPrincipal.email) &&
        userPrincipal.email!.trim().toLowerCase() === getAdminOwnerEmail() &&
        !row?.isSuspended;
      if (isVerifiedOwner) {
        req.adminUsername = row?.displayName || userPrincipal.displayName;
        req.adminSource = 'sso';
        next();
        return;
      }
    }
  } catch {
    // Fall through to 403/401
  }

  res.status(403).json({ error: 'Akses ditolak: hak admin diperlukan.' });
}

export function registerAdminRoutes(app: Express, deps: AdminRouteDeps): void {
  // Public PIN status (returns only booleans & timestamp — never hashes or salts)
  app.get('/api/admin/pin/status', async (_req, res) => {
    try {
      const envOverride = Boolean(getEnvAdminPasscode());
      const [row] = await db
        .select({ id: adminCredentials.id, updatedAt: adminCredentials.updatedAt })
        .from(adminCredentials)
        .where(eq(adminCredentials.username, ADMIN_CREDENTIAL_USERNAME))
        .limit(1);
      const hasDbPin = Boolean(row);
      res.json({
        configured: envOverride || hasDbPin,
        needsSetup: !envOverride && !hasDbPin,
        envOverride,
        updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
      });
    } catch (err) {
      console.error('GET /api/admin/pin/status error:', err);
      res.status(500).json({ error: 'Gagal memeriksa status keamanan PIN admin.' });
    }
  });

  // One-time first-run PIN setup (locks permanently once DB row exists or ADMIN_PASSCODE env is set)
  app.post('/api/admin/pin/setup', async (req, res) => {
    try {
      if (getEnvAdminPasscode()) {
        res.status(409).json({
          error: 'PIN Admin sudah diatur melalui variabel lingkungan server (ADMIN_PASSCODE).',
        });
        return;
      }

      const checked = validateNewAdminPin(
        String(req.body?.pin ?? ''),
        req.body?.confirmPin !== undefined ? String(req.body.confirmPin) : undefined,
      );
      if (!checked.ok) {
        res.status(400).json({ error: checked.error });
        return;
      }

      const { hash, salt } = await hashAdminPinAsync(checked.pin);
      const [inserted] = await db
        .insert(adminCredentials)
        .values({
          username: ADMIN_CREDENTIAL_USERNAME,
          passwordHash: hash,
          salt,
          claimedAt: new Date(),
          updatedAt: new Date(),
        })
        .onConflictDoNothing({ target: adminCredentials.username })
        .returning({ username: adminCredentials.username, updatedAt: adminCredentials.updatedAt });

      if (!inserted) {
        res.status(409).json({
          error: 'PIN Admin sudah pernah diatur. Silakan masuk dengan PIN atau akun Google Admin.',
        });
        return;
      }

      const token = issueAdminSessionToken({ username: inserted.username, source: 'pin' });
      res.status(201).json({
        token,
        admin: { username: inserted.username, source: 'pin' },
        updatedAt: inserted.updatedAt.toISOString(),
      });
    } catch (err) {
      console.error('POST /api/admin/pin/setup error:', err);
      res.status(500).json({ error: 'Gagal menyimpan PIN admin pertama.' });
    }
  });

  // Verify Admin PIN via env override or PostgreSQL scrypt hash (rate-limited)
  app.post('/api/admin/pin-login', async (req, res) => {
    const ipKey = `pin-login:${getClientIpKey(req)}`;
    const rate = adminPinLimiter.check(ipKey);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        error: `Terlalu banyak percobaan PIN gagal. Coba lagi dalam ${Math.ceil(rate.retryAfterSec / 60)} menit.`,
        retryAfterSec: rate.retryAfterSec,
      });
      return;
    }

    const parsed = validateLoginPinInput(req.body?.pin);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    try {
      const envPasscode = getEnvAdminPasscode();
      let valid = false;
      let username = ADMIN_CREDENTIAL_USERNAME;

      if (envPasscode) {
        valid = verifyEnvPasscode(parsed.pin, envPasscode);
      } else {
        const [cred] = await db
          .select({
            username: adminCredentials.username,
            passwordHash: adminCredentials.passwordHash,
            salt: adminCredentials.salt,
          })
          .from(adminCredentials)
          .where(eq(adminCredentials.username, ADMIN_CREDENTIAL_USERNAME))
          .limit(1);

        if (!cred) {
          res.status(409).json({
            error: 'PIN Admin belum diatur. Buat PIN pertama terlebih dahulu.',
            needsSetup: true,
          });
          return;
        }
        username = cred.username;
        valid = await verifyAdminPinAsync(parsed.pin, cred.passwordHash, cred.salt);
      }

      if (!valid) {
        const failure = adminPinLimiter.recordFailure(ipKey);
        if (failure.blocked) {
          res.setHeader('Retry-After', String(failure.retryAfterSec));
          res.status(429).json({
            error: `PIN salah terlalu sering. Akses dikunci sementara (${Math.ceil(failure.retryAfterSec / 60)} menit).`,
            retryAfterSec: failure.retryAfterSec,
          });
          return;
        }
        res.status(401).json({
          error: `PIN Admin salah. Sisa percobaan: ${failure.remaining}.`,
          remainingAttempts: failure.remaining,
        });
        return;
      }

      adminPinLimiter.reset(ipKey);
      const token = issueAdminSessionToken({ username, source: 'pin' });
      res.json({ token, admin: { username, source: 'pin' } });
    } catch (err) {
      console.error('POST /api/admin/pin-login error:', err);
      res.status(500).json({ error: 'Gagal memverifikasi PIN admin.' });
    }
  });

  // Protected PIN security metadata for Admin Dashboard
  app.get('/api/admin/pin/security', requireAdmin, async (req: AdminRequest, res) => {
    try {
      const envOverride = Boolean(getEnvAdminPasscode());
      const [row] = await db
        .select({ updatedAt: adminCredentials.updatedAt, claimedAt: adminCredentials.claimedAt })
        .from(adminCredentials)
        .where(eq(adminCredentials.username, ADMIN_CREDENTIAL_USERNAME))
        .limit(1);

      res.json({
        sessionSource: req.adminSource || 'sso',
        configured: envOverride || Boolean(row),
        envOverride,
        algorithm: envOverride ? 'env' : 'scrypt',
        updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
        claimedAt: row?.claimedAt ? row.claimedAt.toISOString() : null,
      });
    } catch (err) {
      console.error('GET /api/admin/pin/security error:', err);
      res.status(500).json({ error: 'Gagal memuat info keamanan PIN.' });
    }
  });

  // Protected route to set or rotate Admin PIN in PostgreSQL using async scrypt + random salt
  app.post('/api/admin/pin/update', requireAdmin, async (req: AdminRequest, res) => {
    try {
      if (getEnvAdminPasscode()) {
        res.status(409).json({
          error:
            'PIN saat ini dikunci oleh variabel server ADMIN_PASSCODE. Hapus/ubah variabel tersebut di pengaturan server untuk mengatur PIN via PostgreSQL.',
        });
        return;
      }

      const newPinCheck = validateNewAdminPin(
        String(req.body?.newPin ?? ''),
        req.body?.confirmPin !== undefined ? String(req.body.confirmPin) : undefined,
      );
      if (!newPinCheck.ok) {
        res.status(400).json({ error: newPinCheck.error });
        return;
      }

      // Require current PIN confirmation when authenticated via PIN session (SSO owner can reset forgotten PIN)
      if (req.adminSource !== 'sso') {
        const ipKey = `pin-update:${getClientIpKey(req)}`;
        const rate = adminPinLimiter.check(ipKey);
        if (!rate.allowed) {
          res.setHeader('Retry-After', String(rate.retryAfterSec));
          res.status(429).json({
            error: `Terlalu banyak percobaan PIN saat ini gagal. Coba lagi dalam ${Math.ceil(rate.retryAfterSec / 60)} menit.`,
            retryAfterSec: rate.retryAfterSec,
          });
          return;
        }

        const currentParsed = validateLoginPinInput(req.body?.currentPin);
        if (!currentParsed.ok) {
          res.status(400).json({ error: 'Masukkan PIN saat ini untuk konfirmasi.' });
          return;
        }

        const [existingCred] = await db
          .select({
            passwordHash: adminCredentials.passwordHash,
            salt: adminCredentials.salt,
          })
          .from(adminCredentials)
          .where(eq(adminCredentials.username, ADMIN_CREDENTIAL_USERNAME))
          .limit(1);

        if (existingCred) {
          const ok = await verifyAdminPinAsync(
            currentParsed.pin,
            existingCred.passwordHash,
            existingCred.salt,
          );
          if (!ok) {
            const failure = adminPinLimiter.recordFailure(ipKey);
            res.status(failure.blocked ? 429 : 401).json({
              error: failure.blocked
                ? `PIN saat ini salah terlalu sering. Coba lagi dalam ${Math.ceil(failure.retryAfterSec / 60)} menit.`
                : `PIN saat ini tidak cocok. Sisa percobaan: ${failure.remaining}.`,
            });
            return;
          }
          adminPinLimiter.reset(ipKey);
        }
      }

      const now = new Date();
      const { hash, salt } = await hashAdminPinAsync(newPinCheck.pin);

      const [saved] = await db
        .insert(adminCredentials)
        .values({
          username: ADMIN_CREDENTIAL_USERNAME,
          passwordHash: hash,
          salt,
          claimedAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: adminCredentials.username,
          set: {
            passwordHash: hash,
            salt,
            updatedAt: now,
          },
        })
        .returning({ updatedAt: adminCredentials.updatedAt });

      res.json({
        ok: true,
        algorithm: 'scrypt',
        updatedAt: saved?.updatedAt ? saved.updatedAt.toISOString() : now.toISOString(),
      });
    } catch (err) {
      console.error('POST /api/admin/pin/update error:', err);
      res.status(500).json({ error: 'Gagal memperbarui PIN admin di PostgreSQL.' });
    }
  });

  // Server-verified Admin SSO login (requires verified owner Google email or existing DB admin role)
  app.post('/api/admin/sso-login', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Silakan masuk dengan akun Google admin terlebih dahulu.' });
      return;
    }
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (!bearer) {
      res.status(401).json({ error: 'Token akun tidak valid.' });
      return;
    }

    try {
      const principal = await verifyAuthToken(bearer);
      if (!principal) {
        res.status(401).json({ error: 'Sesi akun tidak valid. Silakan masuk kembali.' });
        return;
      }

      const [existing] = await db
        .select({
          id: users.id,
          displayName: users.displayName,
          role: users.role,
          isSuspended: users.isSuspended,
        })
        .from(users)
        .where(eq(users.uid, principal.uid))
        .limit(1);

      if (existing?.isSuspended) {
        res.status(403).json({ error: 'Akun ini sedang ditangguhkan.' });
        return;
      }

      const isDbAdmin = existing?.role === 'admin';
      const isVerifiedOwner =
        principal.authProvider === 'google' &&
        Boolean(principal.emailVerified) &&
        Boolean(principal.email) &&
        principal.email!.trim().toLowerCase() === getAdminOwnerEmail();

      if (!isDbAdmin && !isVerifiedOwner) {
        res.status(403).json({
          error: 'Akun ini belum memiliki izin Admin. Silakan masuk dengan akun Google pemilik.',
        });
        return;
      }

      let adminName = existing?.displayName || principal.displayName || 'admin';
      if (isVerifiedOwner && existing && existing.role !== 'admin') {
        const [updated] = await db
          .update(users)
          .set({ role: 'admin', isVerified: true, lastSeenAt: new Date() })
          .where(eq(users.id, existing.id))
          .returning({ displayName: users.displayName });
        if (updated?.displayName) adminName = updated.displayName;
      } else if (isVerifiedOwner && !existing) {
        const [inserted] = await db
          .insert(users)
          .values({
            uid: principal.uid,
            email: principal.email,
            displayName: (principal.displayName || 'Admin').slice(0, 80),
            avatarUrl: principal.avatarUrl,
            authProvider: principal.authProvider,
            role: 'admin',
            isVerified: true,
            lastSeenAt: new Date(),
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: { role: 'admin', isVerified: true, lastSeenAt: new Date() },
          })
          .returning({ displayName: users.displayName });
        if (inserted?.displayName) adminName = inserted.displayName;
      }

      const token = issueAdminSessionToken({ username: adminName, source: 'sso' });
      res.json({ token, admin: { username: adminName, source: 'sso' } });
    } catch (err) {
      console.error('POST /api/admin/sso-login error:', err);
      res.status(500).json({ error: 'Gagal memverifikasi akses admin.' });
    }
  });

  // Full admin overview: stats + all users enriched with live online status & counts
  app.get('/api/admin/overview', requireAdmin, async (req: AdminRequest, res) => {
    try {
      const onlineIds = deps.getOnlineUserIds();
      const onlineSet = new Set(onlineIds);

      const [allUsers, roomCountsRows, msgCountsRows, totalRoomsRows, totalMsgsRows] =
        await Promise.all([
          db.select().from(users).orderBy(desc(users.lastSeenAt), desc(users.id)),
          db
            .select({
              userId: roomMembers.userId,
              count: sql<number>`count(*)::int`,
            })
            .from(roomMembers)
            .groupBy(roomMembers.userId),
          db
            .select({
              userId: messages.userId,
              count: sql<number>`count(*)::int`,
            })
            .from(messages)
            .groupBy(messages.userId),
          db.select({ count: sql<number>`count(*)::int` }).from(rooms),
          db.select({ count: sql<number>`count(*)::int` }).from(messages),
        ]);

      const roomCountMap = new Map<number, number>(
        roomCountsRows.map((r) => [r.userId, Number(r.count || 0)]),
      );
      const msgCountMap = new Map<number, number>(
        msgCountsRows.map((r) => [r.userId, Number(r.count || 0)]),
      );

      const userDtos = allUsers.map((u) =>
        mapUserRowToDto(u, onlineSet, roomCountMap, msgCountMap),
      );

      const stats = {
        totalUsers: userDtos.length,
        onlineUsers: userDtos.filter((u) => u.isOnline).length,
        adminUsers: userDtos.filter((u) => u.role === 'admin' || u.role === 'moderator').length,
        suspendedUsers: userDtos.filter((u) => u.isSuspended).length,
        totalRooms: Number(totalRoomsRows[0]?.count || 0),
        totalMessages: Number(totalMsgsRows[0]?.count || 0),
      };

      res.json({
        adminUsername: req.adminUsername || 'admin',
        adminSource: req.adminSource || 'sso',
        stats,
        users: userDtos,
        serverTime: new Date().toISOString(),
      });
    } catch (err) {
      console.error('GET /api/admin/overview error:', err);
      res.status(500).json({ error: 'Gagal memuat data pengguna.' });
    }
  });

  // Real-time daily analytics for Admin Panel Recharts (daily messages & active users)
  app.get('/api/admin/analytics', requireAdmin, async (req, res) => {
    try {
      const days = parseAnalyticsDays(req.query['days']);
      const lang = req.query['lang'] === 'en' ? 'en' : 'id';
      const now = new Date();
      const startUtc = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
          (days - 1) * 86_400_000,
      );
      const startIso = startUtc.toISOString();

      const [dailyMsgResult, dailyActiveResult, rangeActiveResult] = await Promise.all([
        db.execute<{ day: string; count: number }>(sql`
          SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
                 COUNT(*)::int AS count
          FROM messages
          WHERE created_at >= ${startIso}::timestamptz
          GROUP BY 1
          ORDER BY 1 ASC
        `),
        db.execute<{ day: string; count: number }>(sql`
          WITH activity AS (
            SELECT to_char(date_trunc('day', m.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
                   m.user_id
            FROM messages m
            WHERE m.created_at >= ${startIso}::timestamptz
            UNION
            SELECT to_char(date_trunc('day', u.last_seen_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
                   u.id AS user_id
            FROM users u
            WHERE u.last_seen_at >= ${startIso}::timestamptz
            UNION
            SELECT to_char(date_trunc('day', s.last_active_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
                   s.user_id
            FROM user_sessions s
            WHERE s.last_active_at >= ${startIso}::timestamptz
          )
          SELECT day, COUNT(DISTINCT user_id)::int AS count
          FROM activity
          GROUP BY day
          ORDER BY day ASC
        `),
        db.execute<{ count: number }>(sql`
          WITH activity AS (
            SELECT user_id FROM messages WHERE created_at >= ${startIso}::timestamptz
            UNION
            SELECT id AS user_id FROM users WHERE last_seen_at >= ${startIso}::timestamptz
            UNION
            SELECT user_id FROM user_sessions WHERE last_active_at >= ${startIso}::timestamptz
          )
          SELECT COUNT(DISTINCT user_id)::int AS count FROM activity
        `),
      ]);

      const messageMap: Record<string, number> = {};
      for (const row of dailyMsgResult.rows) {
        if (row.day) messageMap[String(row.day)] = Number(row.count || 0);
      }
      const activeMap: Record<string, number> = {};
      for (const row of dailyActiveResult.rows) {
        if (row.day) activeMap[String(row.day)] = Number(row.count || 0);
      }
      const activeUsersInRange = Number(rangeActiveResult.rows[0]?.count || 0);

      const analytics = buildDailyAnalyticsSeries(
        days,
        messageMap,
        activeMap,
        activeUsersInRange,
        now,
        lang,
      );
      res.json(analytics);
    } catch (err) {
      console.error('GET /api/admin/analytics error:', err);
      res.status(500).json({ error: 'Gagal memuat analitik aktivitas.' });
    }
  });

  // Detailed account inspection for a specific user ID
  app.get('/api/admin/users/:userId/details', requireAdmin, async (req, res) => {
    try {
      const userId = Number(req.params['userId']);
      if (!Number.isInteger(userId) || userId <= 0) {
        res.status(400).json({ error: 'ID pengguna tidak valid.' });
        return;
      }

      const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!userRow) {
        res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
        return;
      }

      const onlineSet = new Set(deps.getOnlineUserIds());
      const [joinedRooms, msgCountRow, sessions, locRows] = await Promise.all([
        db
          .select({
            id: rooms.id,
            name: rooms.name,
            isDirect: rooms.isDirect,
            role: roomMembers.role,
            joinedAt: roomMembers.joinedAt,
          })
          .from(roomMembers)
          .innerJoin(rooms, eq(roomMembers.roomId, rooms.id))
          .where(eq(roomMembers.userId, userId))
          .orderBy(desc(roomMembers.joinedAt))
          .limit(30),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(messages)
          .where(eq(messages.userId, userId)),
        db
          .select({
            id: userSessions.id,
            deviceLabel: userSessions.deviceLabel,
            lastActiveAt: userSessions.lastActiveAt,
            revokedAt: userSessions.revokedAt,
          })
          .from(userSessions)
          .where(eq(userSessions.userId, userId))
          .orderBy(desc(userSessions.lastActiveAt))
          .limit(10),
        db
          .select({
            lat: userLocations.lat,
            lng: userLocations.lng,
            label: userLocations.label,
            isSharing: userLocations.isSharing,
            updatedAt: userLocations.updatedAt,
          })
          .from(userLocations)
          .where(eq(userLocations.userId, userId))
          .limit(1),
      ]);

      const roomCountMap = new Map<number, number>([[userId, joinedRooms.length]]);
      const msgCountMap = new Map<number, number>([[userId, Number(msgCountRow[0]?.count || 0)]]);
      const loc = locRows[0];

      res.json({
        user: mapUserRowToDto(userRow, onlineSet, roomCountMap, msgCountMap),
        rooms: joinedRooms.map((r) => ({
          id: r.id,
          name: r.name,
          isDirect: r.isDirect,
          role: r.role,
          joinedAt: r.joinedAt.toISOString(),
        })),
        sessions: sessions.map((s) => ({
          id: s.id,
          deviceLabel: s.deviceLabel,
          lastActiveAt: s.lastActiveAt.toISOString(),
          revokedAt: s.revokedAt ? s.revokedAt.toISOString() : null,
        })),
        location: loc
          ? {
              lat: loc.lat,
              lng: loc.lng,
              label: loc.label,
              isSharing: loc.isSharing,
              updatedAt: loc.updatedAt.toISOString(),
            }
          : null,
      });
    } catch (err) {
      console.error('GET /api/admin/users/:userId/details error:', err);
      res.status(500).json({ error: 'Gagal memuat detail pengguna.' });
    }
  });

  // Create user directly from Admin dashboard
  app.post('/api/admin/users', requireAdmin, async (req, res) => {
    try {
      const checked = validateAdminUserPatch(req.body || {});
      if (!checked.ok) {
        res.status(400).json({ error: checked.error });
        return;
      }
      if (!checked.data.displayName) {
        res.status(400).json({ error: 'Nama tampilan wajib diisi.' });
        return;
      }

      const generatedUid = checked.data.phoneNumber
        ? `phone:${checked.data.phoneNumber.replace(/\s+/g, '')}`
        : `admin:${crypto.randomUUID()}`;

      const [created] = await db
        .insert(users)
        .values({
          uid: generatedUid,
          displayName: checked.data.displayName,
          username: checked.data.username ?? null,
          email: checked.data.email ?? null,
          phoneNumber: checked.data.phoneNumber ?? null,
          about: checked.data.about ?? 'Hai! Saya menggunakan Obrol.',
          avatarUrl: checked.data.avatarUrl ?? null,
          authProvider: checked.data.phoneNumber ? 'phone' : 'admin',
          role: checked.data.role ?? 'user',
          isVerified: checked.data.isVerified ?? false,
          isSuspended: checked.data.isSuspended ?? false,
        })
        .returning();

      const dto = mapUserRowToDto(
        created!,
        new Set(deps.getOnlineUserIds()),
        new Map(),
        new Map(),
      );

      deps.broadcastGlobal({
        type: 'admin:user_updated',
        userId: dto.id,
      });

      res.status(201).json({ user: dto });
    } catch (err: unknown) {
      const pgCode =
        typeof err === 'object' && err && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (pgCode === '23505') {
        res.status(409).json({ error: 'Nomor telepon atau UID tersebut sudah terdaftar.' });
        return;
      }
      console.error('POST /api/admin/users error:', err);
      res.status(500).json({ error: 'Gagal membuat akun pengguna baru.' });
    }
  });

  // Direct inline/modal edit of any user account
  app.patch('/api/admin/users/:userId', requireAdmin, async (req, res) => {
    try {
      const userId = Number(req.params['userId']);
      if (!Number.isInteger(userId) || userId <= 0) {
        res.status(400).json({ error: 'ID pengguna tidak valid.' });
        return;
      }

      const checked = validateAdminUserPatch(req.body || {});
      if (!checked.ok) {
        res.status(400).json({ error: checked.error });
        return;
      }

      const patchValues: Partial<typeof users.$inferInsert> = {};
      if ('displayName' in checked.data) patchValues.displayName = checked.data.displayName;
      if ('username' in checked.data) patchValues.username = checked.data.username;
      if ('email' in checked.data) patchValues.email = checked.data.email;
      if ('phoneNumber' in checked.data) patchValues.phoneNumber = checked.data.phoneNumber;
      if ('about' in checked.data) patchValues.about = checked.data.about;
      if ('avatarUrl' in checked.data) patchValues.avatarUrl = checked.data.avatarUrl;
      if ('role' in checked.data) patchValues.role = checked.data.role;
      if ('isVerified' in checked.data) patchValues.isVerified = checked.data.isVerified;
      if ('isSuspended' in checked.data) patchValues.isSuspended = checked.data.isSuspended;

      if (Object.keys(patchValues).length === 0) {
        res.status(400).json({ error: 'Tidak ada perubahan yang dikirim.' });
        return;
      }

      const [updated] = await db
        .update(users)
        .set(patchValues)
        .where(eq(users.id, userId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
        return;
      }

      const [rcRows, mcRows] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(roomMembers)
          .where(eq(roomMembers.userId, userId)),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(messages)
          .where(eq(messages.userId, userId)),
      ]);

      const dto = mapUserRowToDto(
        updated,
        new Set(deps.getOnlineUserIds()),
        new Map([[userId, Number(rcRows[0]?.count || 0)]]),
        new Map([[userId, Number(mcRows[0]?.count || 0)]]),
      );

      deps.broadcastGlobal({
        type: 'user:updated',
        user: {
          id: dto.id,
          displayName: dto.displayName,
          avatarUrl: dto.avatarUrl,
        },
      });

      res.json({ user: dto });
    } catch (err) {
      console.error('PATCH /api/admin/users/:userId error:', err);
      res.status(500).json({ error: 'Gagal menyimpan perubahan akun pengguna.' });
    }
  });

  // Delete user account permanently
  app.delete('/api/admin/users/:userId', requireAdmin, async (req, res) => {
    try {
      const userId = Number(req.params['userId']);
      if (!Number.isInteger(userId) || userId <= 0) {
        res.status(400).json({ error: 'ID pengguna tidak valid.' });
        return;
      }

      const [deleted] = await db
        .delete(users)
        .where(eq(users.id, userId))
        .returning({ id: users.id, displayName: users.displayName });

      if (!deleted) {
        res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
        return;
      }

      deps.broadcastGlobal({
        type: 'admin:user_deleted',
        userId: deleted.id,
      });

      res.json({ ok: true, deletedId: deleted.id });
    } catch (err) {
      console.error('DELETE /api/admin/users/:userId error:', err);
      res.status(500).json({ error: 'Gagal menghapus akun pengguna.' });
    }
  });

  // List user reports submitted from contact profiles
  app.get('/api/admin/reports', requireAdmin, async (_req, res) => {
    try {
      const [reportRows, allUsers] = await Promise.all([
        db.select().from(userReports).orderBy(desc(userReports.createdAt)).limit(100),
        db
          .select({
            id: users.id,
            displayName: users.displayName,
            username: users.username,
            isSuspended: users.isSuspended,
          })
          .from(users),
      ]);
      const userMap = new Map(allUsers.map((u) => [u.id, u]));

      const reports = reportRows.map((r) => {
        const reporter = userMap.get(r.reporterId);
        const target = userMap.get(r.targetUserId);
        return {
          id: r.id,
          reporterId: r.reporterId,
          reporterName: reporter?.displayName ?? `User #${r.reporterId}`,
          targetUserId: r.targetUserId,
          targetName: target?.displayName ?? `User #${r.targetUserId}`,
          targetUsername: target?.username ?? null,
          targetSuspended: Boolean(target?.isSuspended),
          roomId: r.roomId,
          reason: r.reason,
          note: r.note,
          status: r.status,
          adminNote: r.adminNote,
          createdAt: r.createdAt.toISOString(),
          resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
        };
      });

      const pendingCount = reports.filter((r) => r.status === 'pending').length;
      res.json({ reports, pendingCount });
    } catch (err) {
      console.error('GET /api/admin/reports error:', err);
      res.status(500).json({ error: 'Gagal memuat laporan pengguna.' });
    }
  });

  // Update report review status
  app.patch('/api/admin/reports/:reportId', requireAdmin, async (req, res) => {
    try {
      const reportId = Number(req.params['reportId']);
      if (!Number.isInteger(reportId) || reportId <= 0) {
        res.status(400).json({ error: 'ID laporan tidak valid.' });
        return;
      }
      const nextStatus = String(req.body?.status ?? '');
      if (!['pending', 'reviewed', 'resolved'].includes(nextStatus)) {
        res.status(400).json({ error: 'Status laporan tidak valid.' });
        return;
      }
      const adminNote =
        typeof req.body?.adminNote === 'string' ? req.body.adminNote.trim().slice(0, 400) : undefined;

      const [updated] = await db
        .update(userReports)
        .set({
          status: nextStatus,
          ...(adminNote !== undefined ? { adminNote } : {}),
          resolvedAt: nextStatus === 'resolved' ? new Date() : null,
        })
        .where(eq(userReports.id, reportId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Laporan tidak ditemukan.' });
        return;
      }
      res.json({ ok: true, report: updated });
    } catch (err) {
      console.error('PATCH /api/admin/reports/:reportId error:', err);
      res.status(500).json({ error: 'Gagal memperbarui status laporan.' });
    }
  });

  // List first-page visitor Chat Admin & Report threads
  app.get('/api/admin/support', requireAdmin, async (_req, res) => {
    try {
      const rows = await db
        .select()
        .from(adminSupportMessages)
        .orderBy(asc(adminSupportMessages.createdAt))
        .limit(500);

      const map = new Map<
        string,
        {
          threadToken: string;
          senderName: string;
          contactInfo: string;
          category: string;
          status: string;
          lastMessage: string;
          lastSenderRole: string;
          updatedAt: string;
          messageCount: number;
          messages: Array<{
            id: number;
            senderRole: string;
            senderName: string;
            category: string;
            body: string;
            createdAt: string;
          }>;
        }
      >();

      for (const r of rows) {
        const existing = map.get(r.threadToken);
        const msgDto = {
          id: r.id,
          senderRole: r.senderRole,
          senderName: r.senderName,
          category: r.category,
          body: r.body,
          createdAt: r.createdAt.toISOString(),
        };
        if (!existing) {
          map.set(r.threadToken, {
            threadToken: r.threadToken,
            senderName: r.senderRole === 'user' ? r.senderName : 'Pengunjung',
            contactInfo: r.contactInfo,
            category: r.category,
            status: r.status,
            lastMessage: r.body,
            lastSenderRole: r.senderRole,
            updatedAt: r.createdAt.toISOString(),
            messageCount: 1,
            messages: [msgDto],
          });
        } else {
          if (r.senderRole === 'user') {
            existing.senderName = r.senderName;
            if (r.contactInfo) existing.contactInfo = r.contactInfo;
            existing.category = r.category;
          }
          existing.status = r.status;
          existing.lastMessage = r.body;
          existing.lastSenderRole = r.senderRole;
          existing.updatedAt = r.createdAt.toISOString();
          existing.messageCount += 1;
          existing.messages.push(msgDto);
        }
      }

      const threads = Array.from(map.values()).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
      const openCount = threads.filter((t) => t.status === 'open').length;
      res.json({ threads, openCount });
    } catch (err) {
      console.error('GET /api/admin/support error:', err);
      res.status(500).json({ error: 'Gagal memuat pesan Chat Admin.' });
    }
  });

  // Reply to a visitor support thread as Admin
  app.post('/api/admin/support/:threadToken/reply', requireAdmin, async (req, res) => {
    try {
      const threadToken = String(req.params['threadToken'] || '').trim();
      if (!isValidSupportThreadToken(threadToken)) {
        res.status(400).json({ error: 'Token percakapan tidak valid.' });
        return;
      }
      const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      if (!body || body.length > 1000) {
        res.status(400).json({ error: 'Balasan admin harus 1–1000 karakter.' });
        return;
      }
      const [inserted] = await db
        .insert(adminSupportMessages)
        .values({
          threadToken,
          senderRole: 'admin',
          senderName: 'Admin Obrol',
          contactInfo: '',
          category: 'chat',
          body,
          status: 'replied',
        })
        .returning();
      await db
        .update(adminSupportMessages)
        .set({ status: 'replied' })
        .where(eq(adminSupportMessages.threadToken, threadToken));
      res.status(201).json({ ok: true, message: inserted });
    } catch (err) {
      console.error('POST /api/admin/support/:threadToken/reply error:', err);
      res.status(500).json({ error: 'Gagal mengirim balasan admin.' });
    }
  });

  // Mark a visitor support thread resolved/open
  app.patch('/api/admin/support/:threadToken/status', requireAdmin, async (req, res) => {
    try {
      const threadToken = String(req.params['threadToken'] || '').trim();
      if (!isValidSupportThreadToken(threadToken)) {
        res.status(400).json({ error: 'Token percakapan tidak valid.' });
        return;
      }
      const status = String(req.body?.status || '');
      if (!['open', 'replied', 'resolved'].includes(status)) {
        res.status(400).json({ error: 'Status percakapan tidak valid.' });
        return;
      }
      await db
        .update(adminSupportMessages)
        .set({ status })
        .where(eq(adminSupportMessages.threadToken, threadToken));
      res.json({ ok: true, status });
    } catch (err) {
      console.error('PATCH /api/admin/support/:threadToken/status error:', err);
      res.status(500).json({ error: 'Gagal memperbarui status percakapan.' });
    }
  });
}
