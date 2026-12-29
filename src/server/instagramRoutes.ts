import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { upsertUser } from '../db/queries.ts';
import { issueInstagramSessionToken } from '../lib/session.ts';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 2000;

const INSTAGRAM_AUTHORIZE_URL = 'https://www.instagram.com/oauth/authorize';
const INSTAGRAM_TOKEN_URL = 'https://api.instagram.com/oauth/access_token';
const INSTAGRAM_GRAPH_ME_URL = 'https://graph.instagram.com/me';
const INSTAGRAM_SCOPES = 'instagram_business_basic';

export const INSTAGRAM_STATE_COOKIE = 'oauth_ig_state_nonce';
export const INSTAGRAM_SESSION_COOKIE = 'obrol_ig_session';
export const INSTAGRAM_CALLBACK_PATH = '/auth/instagram/callback';

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

interface InstagramSessionEntry {
  uid: string;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __instagramPendingStates?: Map<string, PendingStateEntry>;
  __instagramSessions?: Map<string, InstagramSessionEntry>;
};

const pendingStates = (globalStore.__instagramPendingStates ??= new Map());
const sessions = (globalStore.__instagramSessions ??= new Map());

function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

function isAllowedOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  try {
    return originHeader === getExpectedOrigin();
  } catch {
    return false;
  }
}

export function getInstagramRedirectUri(): string {
  return `${getAppUrl()}${INSTAGRAM_CALLBACK_PATH}`;
}

export function getInstagramCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = (process.env['INSTAGRAM_CLIENT_ID'] || '').trim();
  const clientSecret = (process.env['INSTAGRAM_CLIENT_SECRET'] || '').trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt <= now) pendingStates.delete(k);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, { nonceHash: sha256Hex(nonce), expiresAt: now + STATE_TTL_MS });
  return { state, nonce };
}

function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

function saveInstagramSession(sessionId: string, entry: Omit<InstagramSessionEntry, 'expiresAt'>): void {
  const now = Date.now();
  for (const [k, v] of sessions.entries()) {
    if (v.expiresAt <= now) sessions.delete(k);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldest = sessions.keys().next().value;
    if (!oldest) break;
    sessions.delete(oldest);
  }
  sessions.set(sessionId, { ...entry, expiresAt: now + SESSION_TTL_MS });
}

function getInstagramSession(sessionId: string | undefined): InstagramSessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

function renderCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider: 'instagram' }
    : {
        type: 'OAUTH_AUTH_ERROR',
        provider: 'instagram',
        error: errorMessage || 'Login Instagram gagal.',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Login Instagram berhasil. Jendela ini akan tertutup otomatis.'
    : 'Login Instagram gagal. Anda dapat menutup jendela ini dan mencoba lagi.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Instagram Login</title></head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}

const SESSION_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: INSTAGRAM_CALLBACK_PATH,
};

export function registerInstagramRoutes(app: Express): void {
  app.get('/api/auth/instagram/status', (_req: Request, res: Response) => {
    const creds = getInstagramCredentials();
    res.json({
      configured: Boolean(creds),
      redirectUri: getInstagramRedirectUri(),
    });
  });

  app.get('/api/auth/instagram/url', (_req: Request, res: Response) => {
    const creds = getInstagramCredentials();
    if (!creds) {
      res.status(503).json({
        error:
          'Login resmi Instagram belum dikonfigurasi. Tambahkan INSTAGRAM_CLIENT_ID dan INSTAGRAM_CLIENT_SECRET di Settings > Secrets.',
      });
      return;
    }

    const { state, nonce } = createOAuthState();
    res.cookie(INSTAGRAM_STATE_COOKIE, nonce, {
      ...STATE_COOKIE_BASE,
      maxAge: STATE_TTL_MS,
    });

    const params = new URLSearchParams({
      enable_fb_login: '0',
      force_authentication: '1',
      client_id: creds.clientId,
      redirect_uri: getInstagramRedirectUri(),
      response_type: 'code',
      scope: INSTAGRAM_SCOPES,
      state,
    });
    res.json({ url: `${INSTAGRAM_AUTHORIZE_URL}?${params.toString()}` });
  });

  app.get(
    [INSTAGRAM_CALLBACK_PATH, `${INSTAGRAM_CALLBACK_PATH}/`],
    async (req: Request, res: Response) => {
      const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
      const errorDesc =
        typeof req.query['error_description'] === 'string'
          ? req.query['error_description']
          : undefined;
      const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
      const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
      const stateNonce = req.cookies?.[INSTAGRAM_STATE_COOKIE] as string | undefined;

      res.clearCookie(INSTAGRAM_STATE_COOKIE, STATE_COOKIE_BASE);

      if (error || !code || !consumeOAuthState(state, stateNonce)) {
        res
          .status(400)
          .type('html')
          .send(renderCallbackHtml(false, errorDesc || error || 'State OAuth tidak valid.'));
        return;
      }

      const creds = getInstagramCredentials();
      if (!creds) {
        res
          .status(500)
          .type('html')
          .send(renderCallbackHtml(false, 'Konfigurasi Instagram OAuth belum tersedia.'));
        return;
      }

      try {
        const tokenResp = await fetch(INSTAGRAM_TOKEN_URL, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            client_id: creds.clientId,
            client_secret: creds.clientSecret,
            grant_type: 'authorization_code',
            redirect_uri: getInstagramRedirectUri(),
            code,
          }),
        });

        const tokenJson = (await tokenResp.json().catch(() => null)) as
          | { access_token?: string; user_id?: string | number; error_message?: string }
          | null;

        if (!tokenResp.ok || !tokenJson?.access_token) {
          throw new Error(tokenJson?.error_message || 'Penukaran token Instagram gagal.');
        }

        // Fetch strictly basic public profile info (no passwords, no private messages)
        const profileUrl = new URL(INSTAGRAM_GRAPH_ME_URL);
        profileUrl.searchParams.set('fields', 'user_id,username,name,profile_picture_url');
        profileUrl.searchParams.set('access_token', tokenJson.access_token);

        const profileResp = await fetch(profileUrl.toString(), {
          headers: { Accept: 'application/json' },
        });
        const profileJson = (await profileResp.json().catch(() => null)) as
          | {
              id?: string;
              user_id?: string | number;
              username?: string;
              name?: string;
              profile_picture_url?: string;
            }
          | null;

        const igId = String(profileJson?.user_id || profileJson?.id || tokenJson.user_id || '').trim();
        if (!igId) {
          throw new Error('Profil Instagram tidak dapat dibaca.');
        }

        const igUsername =
          typeof profileJson?.username === 'string' && profileJson.username.trim()
            ? profileJson.username.trim().slice(0, 40)
            : null;
        const displayName =
          (typeof profileJson?.name === 'string' && profileJson.name.trim()) ||
          (igUsername ? `@${igUsername}` : `Instagram ${igId.slice(-6)}`);
        const avatarUrl = sanitizeHttpsUrl(profileJson?.profile_picture_url);

        const user = await upsertUser({
          uid: `instagram:${igId}`,
          username: igUsername,
          displayName,
          avatarUrl,
          authProvider: 'instagram',
        });

        // Store minimal server-side session entry keyed by HttpOnly cookie (never return IG token to browser)
        const sessionId = crypto.randomBytes(32).toString('hex');
        saveInstagramSession(sessionId, {
          uid: user.uid,
          username: user.username ?? igUsername,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
        });

        res.cookie(INSTAGRAM_SESSION_COOKIE, sessionId, {
          ...SESSION_COOKIE_BASE,
          maxAge: SESSION_TTL_MS,
        });
        res.type('html').send(renderCallbackHtml(true));
      } catch (err) {
        console.error('Instagram OAuth callback error:', err);
        res
          .status(500)
          .type('html')
          .send(renderCallbackHtml(false, 'Gagal memverifikasi login Instagram.'));
      }
    },
  );

  app.get('/api/auth/instagram/session', async (req: Request, res: Response) => {
    const sid = req.cookies?.[INSTAGRAM_SESSION_COOKIE] as string | undefined;
    const session = getInstagramSession(sid);
    if (!session) {
      res.json({ connected: false });
      return;
    }

    try {
      const user = await upsertUser({
        uid: session.uid,
        username: session.username,
        displayName: session.displayName,
        avatarUrl: session.avatarUrl,
        authProvider: 'instagram',
      });
      const token = issueInstagramSessionToken({
        uid: user.uid,
        username: user.username ?? session.username,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
      });

      res.json({
        connected: true,
        token,
        user: {
          id: user.id,
          uid: user.uid,
          email: user.email,
          phoneNumber: user.phoneNumber,
          username: user.username,
          about: user.about,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
          authProvider: user.authProvider,
          hasTwoFactorPin: Boolean(user.twoFactorPinHash),
          hasChatLockPin: Boolean(user.chatLockPinHash),
        },
      });
    } catch (err) {
      console.error('Instagram session lookup failed:', err);
      res.status(500).json({ error: 'Gagal memuat sesi Instagram.' });
    }
  });

  app.post('/api/auth/instagram/logout', (req: Request, res: Response) => {
    if (!isAllowedOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sid = req.cookies?.[INSTAGRAM_SESSION_COOKIE] as string | undefined;
    if (sid) sessions.delete(sid);
    res.clearCookie(INSTAGRAM_SESSION_COOKIE, SESSION_COOKIE_BASE);
    res.json({ ok: true });
  });
}
