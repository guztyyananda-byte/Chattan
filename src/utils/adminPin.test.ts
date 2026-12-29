import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  createPinRateLimiter,
  hashAdminPinAsync,
  verifyAdminPinAsync,
  verifyEnvPasscode,
} from '../lib/adminPinCrypto.ts';
import { validateLoginPinInput, validateNewAdminPin } from './adminPin.ts';

test('validateNewAdminPin enforces 6–12 digits and rejects weak patterns', () => {
  assert.equal(validateNewAdminPin('258046', '258046').ok, true);
  assert.equal(validateNewAdminPin('12345', '12345').ok, false);
  assert.equal(validateNewAdminPin('123456', '123456').ok, false);
  assert.equal(validateNewAdminPin('654321', '654321').ok, false);
  assert.equal(validateNewAdminPin('888888', '888888').ok, false);
  assert.equal(validateNewAdminPin('25a046', '25a046').ok, false);
  assert.equal(validateNewAdminPin('258046', '999999').ok, false);
  assert.equal(validateNewAdminPin('1234567890123', '1234567890123').ok, false);
});

test('validateLoginPinInput allows legacy 4+ char pins for backward compatibility', () => {
  assert.equal(validateLoginPinInput('4821').ok, true);
  assert.equal(validateLoginPinInput('abc').ok, false);
  assert.equal(validateLoginPinInput('').ok, false);
});

test('hashAdminPinAsync and verifyAdminPinAsync round-trip safely with random salt', async () => {
  const first = await hashAdminPinAsync('739154');
  const second = await hashAdminPinAsync('739154');
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.hash, second.hash);
  assert.equal(await verifyAdminPinAsync('739154', first.hash, first.salt), true);
  assert.equal(await verifyAdminPinAsync('739155', first.hash, first.salt), false);
  assert.equal(await verifyAdminPinAsync('739154', null, first.salt), false);
  assert.equal(await verifyAdminPinAsync('739154', 'not-hex', first.salt), false);
});

test('verifyAdminPinAsync verifies legacy sync scrypt hashes stored in PostgreSQL', async () => {
  const salt = crypto.randomBytes(16).toString('hex');
  const legacyHash = crypto.scryptSync('904271', salt, 32).toString('hex');
  assert.equal(await verifyAdminPinAsync('904271', legacyHash, salt), true);
  assert.equal(await verifyAdminPinAsync('104271', legacyHash, salt), false);
});

test('verifyEnvPasscode uses timing-safe SHA-256 digest comparison', () => {
  assert.equal(verifyEnvPasscode('super-secret', 'super-secret'), true);
  assert.equal(verifyEnvPasscode('super-secre', 'super-secret'), false);
  assert.equal(verifyEnvPasscode('', 'super-secret'), false);
});

test('createPinRateLimiter blocks after max failed attempts and resets on success', () => {
  const limiter = createPinRateLimiter({ maxAttempts: 3, windowMs: 60_000 });
  const t0 = 1_000_000;
  assert.equal(limiter.check('1.2.3.4', t0).allowed, true);
  assert.equal(limiter.recordFailure('1.2.3.4', t0).blocked, false);
  assert.equal(limiter.recordFailure('1.2.3.4', t0 + 1000).blocked, false);
  const third = limiter.recordFailure('1.2.3.4', t0 + 2000);
  assert.equal(third.blocked, true);
  assert.equal(third.remaining, 0);

  const blocked = limiter.check('1.2.3.4', t0 + 5000);
  assert.equal(blocked.allowed, false);
  if (!blocked.allowed) assert.ok(blocked.retryAfterSec >= 50);

  // Other IPs are unaffected
  assert.equal(limiter.check('5.6.7.8', t0 + 5000).allowed, true);

  // Window expiration allows retrying
  assert.equal(limiter.check('1.2.3.4', t0 + 61_000).allowed, true);

  // Reset clears failures
  limiter.recordFailure('1.2.3.4', t0 + 62_000);
  limiter.reset('1.2.3.4');
  assert.equal(limiter.check('1.2.3.4', t0 + 62_000).allowed, true);
});
