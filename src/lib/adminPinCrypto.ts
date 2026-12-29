import crypto from 'node:crypto';

const SCRYPT_KEY_LENGTH = 32;
const SCRYPT_SALT_BYTES = 16;

function scryptAsync(secret: string, salt: string, keyLength: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // Uses Node.js default scrypt parameters (N=16384, r=8, p=1) to stay compatible with existing DB hashes.
    crypto.scrypt(secret, salt, keyLength, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

export async function hashAdminPinAsync(pin: string): Promise<{ hash: string; salt: string }> {
  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES).toString('hex');
  const derived = await scryptAsync(pin, salt, SCRYPT_KEY_LENGTH);
  return {
    hash: derived.toString('hex'),
    salt,
  };
}

export async function verifyAdminPinAsync(
  pin: string,
  storedHash: string | null | undefined,
  storedSalt: string | null | undefined,
): Promise<boolean> {
  if (!pin || !storedHash || !storedSalt) return false;
  if (!/^[0-9a-f]+$/i.test(storedHash)) return false;
  const candidate = await scryptAsync(pin, storedSalt, SCRYPT_KEY_LENGTH);
  const stored = Buffer.from(storedHash, 'hex');
  if (candidate.length !== stored.length) return false;
  return crypto.timingSafeEqual(candidate, stored);
}

export function verifyEnvPasscode(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  const candidateDigest = crypto.createHash('sha256').update(candidate).digest();
  const expectedDigest = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
}

export interface PinRateLimiter {
  check: (key: string, nowMs?: number) => { allowed: true } | { allowed: false; retryAfterSec: number };
  recordFailure: (key: string, nowMs?: number) => { blocked: boolean; remaining: number; retryAfterSec: number };
  reset: (key: string) => void;
}

export function createPinRateLimiter(options?: {
  maxAttempts?: number;
  windowMs?: number;
}): PinRateLimiter {
  const maxAttempts = options?.maxAttempts ?? 5;
  const windowMs = options?.windowMs ?? 15 * 60_000;
  const attempts = new Map<string, number[]>();

  function prune(key: string, nowMs: number): number[] {
    const cutoff = nowMs - windowMs;
    const recent = (attempts.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length > 0) attempts.set(key, recent);
    else attempts.delete(key);
    return recent;
  }

  return {
    check(key, nowMs = Date.now()) {
      const recent = prune(key, nowMs);
      if (recent.length >= maxAttempts) {
        const oldest = recent[0] ?? nowMs;
        const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
        return { allowed: false, retryAfterSec };
      }
      return { allowed: true };
    },
    recordFailure(key, nowMs = Date.now()) {
      const recent = prune(key, nowMs);
      recent.push(nowMs);
      attempts.set(key, recent);
      const blocked = recent.length >= maxAttempts;
      const oldest = recent[0] ?? nowMs;
      const retryAfterSec = blocked ? Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000)) : 0;
      return {
        blocked,
        remaining: Math.max(0, maxAttempts - recent.length),
        retryAfterSec,
      };
    },
    reset(key) {
      attempts.delete(key);
    },
  };
}
