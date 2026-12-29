import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatSafetyNumber,
  generateSafetyNumberGroups,
  generateSecurityQrMatrix,
  getReportReasonLabel,
  validateUserReportInput,
} from './privacySecurity.ts';

test('generateSafetyNumberGroups is symmetric and always produces 60 digits (12 x 5)', () => {
  const aToB = generateSafetyNumberGroups('phone:+628111', 'phone:+628222');
  const bToA = generateSafetyNumberGroups('phone:+628222', 'phone:+628111');
  assert.deepEqual(aToB, bToA);
  assert.equal(aToB.length, 12);
  assert.ok(aToB.every((g) => /^\d{5}$/.test(g)));
  assert.equal(formatSafetyNumber(aToB).replace(/\s/g, '').length, 60);

  const other = generateSafetyNumberGroups('phone:+628111', 'phone:+628999');
  assert.notDeepEqual(aToB, other);
});

test('generateSecurityQrMatrix creates deterministic 21x21 matrix with finder patterns', () => {
  const m1 = generateSecurityQrMatrix('12345 67890');
  const m2 = generateSecurityQrMatrix('12345 67890');
  assert.equal(m1.length, 21);
  assert.equal(m1[0].length, 21);
  assert.deepEqual(m1, m2);
  // Top-left finder corner
  assert.equal(m1[0][0], true);
  assert.equal(m1[3][3], true);
  assert.equal(m1[1][1], false);
});

test('validateUserReportInput validates targetUserId, reason, and note length', () => {
  assert.equal(validateUserReportInput({ targetUserId: 0, reason: 'spam' }).ok, false);
  assert.equal(validateUserReportInput({ targetUserId: 205, reason: 'invalid' }).ok, false);

  const okRes = validateUserReportInput({
    targetUserId: 205,
    reason: 'scam',
    note: 'Meminta OTP terus menerus',
  });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.targetUserId, 205);
    assert.equal(okRes.reason, 'scam');
    assert.equal(getReportReasonLabel(okRes.reason), 'Penipuan / Phishing');
  }
});
