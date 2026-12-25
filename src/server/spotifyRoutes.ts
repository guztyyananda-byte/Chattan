import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 2000;

const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';
const SPOTIFY_SCOPES = [
  'user-read-private',
  'user-read-email',
  'user-read-recently-played',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
].join(' ');

export const SPOTIFY_STATE_COOKIE = 'oauth_state_nonce';
export const SPOTIFY_SESSION_COOKIE = 'oauth_session';

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

interface SpotifySessionEntry {
  accessToken: string;
  refreshToken: string | null;
  tokenExpiresAt: number;
  sessionExpiresAt: number;
  profile: {
    id: string;
    displayName: string;
    email: string | null;
    imageUrl: string | null;
    product: string | null;
  };
}

const globalStore = globalThis as typeof globalThis & {
  __spotifyPendingStates?: Map<string, PendingStateEntry>;
  __spotifySessions?: Map<string, SpotifySessionEntry>;
};

const pendingStates = (globalStore.__spotifyPendingStates ??= new Map());
const sessions = (globalStore.__spotifySessions ??= new Map());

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

function getRedirectUri(): string {
  return `${getAppUrl()}/auth/callback`;
}

function getSpotifyCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = (process.env['SPOTIFY_CLIENT_ID'] || '').trim();
  const clientSecret = (process.env['SPOTIFY_CLIENT_SECRET'] || '').trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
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

function consumeOAuthState(incomingState: string | undefined, cookieNonce: string | undefined): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function renderCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider: 'spotify' }
    : { type: 'OAUTH_AUTH_ERROR', provider: 'spotify', error: errorMessage || 'Spotify authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const text = success
    ? 'Spotify connected. This window will close automatically.'
    : 'Spotify connection failed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Spotify OAuth</title></head>
  <body style="font-family:-apple-system,system-ui,sans-serif;padding:24px;text-align:center;">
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
    <p>${text}</p>
  </body>
</html>`;
}

function getSessionFromReq(req: Request): { sid: string; session: SpotifySessionEntry } | null {
  const cookies = (req as Request & { cookies?: Record<string, string | undefined> }).cookies;
  const sid = cookies?.[SPOTIFY_SESSION_COOKIE];
  if (!sid) return null;
  const entry = sessions.get(sid);
  if (!entry) return null;
  if (entry.sessionExpiresAt <= Date.now()) {
    sessions.delete(sid);
    return null;
  }
  return { sid, session: entry };
}

async function ensureFreshSpotifyToken(session: SpotifySessionEntry): Promise<string | null> {
  if (Date.now() < session.tokenExpiresAt - 30_000) {
    return session.accessToken;
  }
  if (!session.refreshToken) return null;
  const creds = getSpotifyCredentials();
  if (!creds) return null;

  try {
    const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken,
    });
    const resp = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) return null;
    session.accessToken = data.access_token;
    if (data.refresh_token) session.refreshToken = data.refresh_token;
    session.tokenExpiresAt = Date.now() + (data.expires_in ?? 3600) * 1000;
    return session.accessToken;
  } catch {
    return null;
  }
}

const SESSION_COOKIE_OPTS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_OPTS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

export function registerSpotifyRoutes(app: Express): void {
  // Public status (never leaks clientSecret or access tokens)
  app.get('/api/spotify/status', (req, res) => {
    const creds = getSpotifyCredentials();
    const found = getSessionFromReq(req);
    res.json({
      configured: Boolean(creds),
      connected: Boolean(found),
      profile: found ? found.session.profile : null,
      redirectUri: getRedirectUri(),
    });
  });

  // Start OAuth popup (returns Spotify authorize URL directly)
  app.get('/api/spotify/auth/url', (_req, res) => {
    const creds = getSpotifyCredentials();
    if (!creds) {
      res.status(400).json({
        error: 'Spotify Client ID & Secret belum diatur di Pengaturan → Secrets.',
        redirectUri: getRedirectUri(),
      });
      return;
    }

    const { state, nonce } = createOAuthState();
    res.cookie(SPOTIFY_STATE_COOKIE, nonce, { ...STATE_COOKIE_OPTS, maxAge: STATE_TTL_MS });

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: creds.clientId,
      scope: SPOTIFY_SCOPES,
      redirect_uri: getRedirectUri(),
      state,
      show_dialog: 'true',
    });

    res.json({ url: `${SPOTIFY_AUTHORIZE_URL}?${params.toString()}` });
  });

  // OAuth callback handler (register both /auth/callback and /auth/callback/)
  const handleCallback = async (req: Request, res: Response) => {
    const cookies = (req as Request & { cookies?: Record<string, string | undefined> }).cookies;
    const cookieNonce = cookies?.[SPOTIFY_STATE_COOKIE];
    res.clearCookie(SPOTIFY_STATE_COOKIE, STATE_COOKIE_OPTS);

    const errParam = typeof req.query['error'] === 'string' ? req.query['error'] : null;
    if (errParam) {
      res.status(400).send(renderCallbackHtml(false, errParam));
      return;
    }

    const stateParam = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const codeParam = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    if (!consumeOAuthState(stateParam, cookieNonce)) {
      res.status(403).send(renderCallbackHtml(false, 'Sesi verifikasi tidak valid atau kedaluwarsa.'));
      return;
    }

    const creds = getSpotifyCredentials();
    if (!creds || !codeParam) {
      res.status(400).send(renderCallbackHtml(false, 'Kode otorisasi Spotify tidak ditemukan.'));
      return;
    }

    try {
      const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
      const tokenBody = new URLSearchParams({
        grant_type: 'authorization_code',
        code: codeParam,
        redirect_uri: getRedirectUri(),
      });

      const tokenRes = await fetch(SPOTIFY_TOKEN_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: tokenBody.toString(),
      });

      if (!tokenRes.ok) {
        res.status(400).send(renderCallbackHtml(false, 'Gagal menukar token dengan Spotify.'));
        return;
      }

      const tokenData = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
      };
      if (!tokenData.access_token) {
        res.status(400).send(renderCallbackHtml(false, 'Respons token Spotify kosong.'));
        return;
      }

      const meRes = await fetch(`${SPOTIFY_API_BASE}/me`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (!meRes.ok) {
        res.status(400).send(renderCallbackHtml(false, 'Gagal membaca profil Spotify.'));
        return;
      }
      const me = (await meRes.json()) as {
        id?: string;
        display_name?: string;
        email?: string;
        images?: Array<{ url?: string }>;
        product?: string;
      };

      const now = Date.now();
      for (const [k, v] of sessions.entries()) {
        if (v.sessionExpiresAt <= now) sessions.delete(k);
      }
      while (sessions.size >= MAX_SESSIONS) {
        const oldest = sessions.keys().next().value;
        if (!oldest) break;
        sessions.delete(oldest);
      }

      const sid = crypto.randomBytes(32).toString('hex');
      sessions.set(sid, {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token ?? null,
        tokenExpiresAt: now + (tokenData.expires_in ?? 3600) * 1000,
        sessionExpiresAt: now + SESSION_TTL_MS,
        profile: {
          id: me.id || 'spotify-user',
          displayName: me.display_name || me.id || 'Pengguna Spotify',
          email: me.email ?? null,
          imageUrl: me.images?.[0]?.url ?? null,
          product: me.product ?? null,
        },
      });

      res.cookie(SPOTIFY_SESSION_COOKIE, sid, { ...SESSION_COOKIE_OPTS, maxAge: SESSION_TTL_MS });
      res.status(200).send(renderCallbackHtml(true));
    } catch (err) {
      console.error('Spotify callback error:', err);
      res.status(500).send(renderCallbackHtml(false, 'Kesalahan server saat menghubungkan Spotify.'));
    }
  };

  app.get('/auth/callback', handleCallback);
  app.get('/auth/callback/', handleCallback);

  // Logout (Origin-checked for SameSite=None cookie CSRF safety)
  app.post('/api/spotify/logout', (req, res) => {
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (!isAllowedOrigin(originHeader)) {
      res.status(403).json({ error: 'Origin tidak valid.' });
      return;
    }
    const found = getSessionFromReq(req);
    if (found) sessions.delete(found.sid);
    res.clearCookie(SPOTIFY_SESSION_COOKIE, SESSION_COOKIE_OPTS);
    res.json({ ok: true });
  });

  // Personal Spotify playlists
  app.get('/api/spotify/playlists', async (req, res) => {
    const found = getSessionFromReq(req);
    if (!found) {
      res.status(401).json({ error: 'Hubungkan akun Spotify terlebih dahulu.', needAuth: true });
      return;
    }
    const token = await ensureFreshSpotifyToken(found.session);
    if (!token) {
      sessions.delete(found.sid);
      res.status(401).json({ error: 'Sesi Spotify berakhir. Silakan hubungkan kembali.', needAuth: true });
      return;
    }
    try {
      const resp = await fetch(`${SPOTIFY_API_BASE}/me/playlists?limit=20`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) {
        res.status(resp.status).json({ error: 'Gagal memuat playlist Spotify.' });
        return;
      }
      const data = (await resp.json()) as {
        items?: Array<{
          id: string;
          name: string;
          images?: Array<{ url?: string }>;
          tracks?: { total?: number };
          external_urls?: { spotify?: string };
        }>;
      };
      res.json({
        playlists: (data.items || []).map((pl) => ({
          id: pl.id,
          name: pl.name,
          imageUrl: pl.images?.[0]?.url ?? null,
          trackCount: pl.tracks?.total ?? 0,
          url: pl.external_urls?.spotify || `https://open.spotify.com/playlist/${pl.id}`,
        })),
      });
    } catch {
      res.status(500).json({ error: 'Gagal terhubung ke Spotify.' });
    }
  });

  // Recently played tracks
  app.get('/api/spotify/recent', async (req, res) => {
    const found = getSessionFromReq(req);
    if (!found) {
      res.status(401).json({ error: 'Hubungkan akun Spotify terlebih dahulu.', needAuth: true });
      return;
    }
    const token = await ensureFreshSpotifyToken(found.session);
    if (!token) {
      sessions.delete(found.sid);
      res.status(401).json({ error: 'Sesi Spotify berakhir.', needAuth: true });
      return;
    }
    try {
      const resp = await fetch(`${SPOTIFY_API_BASE}/me/player/recently-played?limit=12`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) {
        res.status(resp.status).json({ error: 'Gagal memuat lagu terakhir diputar.' });
        return;
      }
      const data = (await resp.json()) as {
        items?: Array<{
          track?: {
            id: string;
            name: string;
            artists?: Array<{ name: string }>;
            album?: { name?: string; images?: Array<{ url?: string }> };
            external_urls?: { spotify?: string };
          };
        }>;
      };
      res.json({
        tracks: (data.items || [])
          .filter((i) => i.track?.id)
          .map((i) => ({
            id: i.track!.id,
            name: i.track!.name,
            artist: (i.track!.artists || []).map((a) => a.name).join(', '),
            imageUrl: i.track!.album?.images?.[0]?.url ?? null,
            url: i.track!.external_urls?.spotify || `https://open.spotify.com/track/${i.track!.id}`,
          })),
      });
    } catch {
      res.status(500).json({ error: 'Gagal terhubung ke Spotify.' });
    }
  });

  // Search tracks on Spotify
  app.get('/api/spotify/search', async (req, res) => {
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
    if (!q) {
      res.status(400).json({ error: 'Masukkan kata kunci lagu atau artis.' });
      return;
    }
    const found = getSessionFromReq(req);
    if (!found) {
      res.status(401).json({ error: 'Hubungkan akun Spotify untuk mencari lagu langsung.', needAuth: true });
      return;
    }
    const token = await ensureFreshSpotifyToken(found.session);
    if (!token) {
      sessions.delete(found.sid);
      res.status(401).json({ error: 'Sesi Spotify berakhir.', needAuth: true });
      return;
    }
    try {
      const url = `${SPOTIFY_API_BASE}/search?type=track&limit=12&q=${encodeURIComponent(q)}`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) {
        res.status(resp.status).json({ error: 'Pencarian Spotify gagal.' });
        return;
      }
      const data = (await resp.json()) as {
        tracks?: {
          items?: Array<{
            id: string;
            name: string;
            artists?: Array<{ name: string }>;
            album?: { name?: string; images?: Array<{ url?: string }> };
            external_urls?: { spotify?: string };
          }>;
        };
      };
      res.json({
        tracks: (data.tracks?.items || []).map((t) => ({
          id: t.id,
          name: t.name,
          artist: (t.artists || []).map((a) => a.name).join(', '),
          imageUrl: t.album?.images?.[0]?.url ?? null,
          url: t.external_urls?.spotify || `https://open.spotify.com/track/${t.id}`,
        })),
      });
    } catch {
      res.status(500).json({ error: 'Gagal mencari di Spotify.' });
    }
  });
}
