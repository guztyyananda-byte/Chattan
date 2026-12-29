import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getSupportCategoryLabel,
  isValidSupportThreadToken,
  validateSupportMessageInput,
} from './supportChat.ts';

test('isValidSupportThreadToken enforces safe token length and charset', () => {
  assert.equal(isValidSupportThreadToken('abc123def456_7890-abcdef123456'), true);
  assert.equal(isValidSupportThreadToken('short'), false);
  assert.equal(isValidSupportThreadToken('../traversal/../123456789012345'), false);
  assert.equal(isValidSupportThreadToken(''), false);
});

test('validateSupportMessageInput validates body, length, defaults, and category', () => {
  const valid = validateSupportMessageInput({
    threadToken: 'thread_1234567890_abcdef123456',
    senderName: '  Budi  ',
    contactInfo: '08123456789',
    category: 'report_user',
    body: '  Ada akun spam mengganggu  ',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.data.senderName, 'Budi');
    assert.equal(valid.data.category, 'report_user');
    assert.equal(valid.data.body, 'Ada akun spam mengganggu');
  }

  const fallback = validateSupportMessageInput({
    threadToken: 'thread_1234567890_abcdef123456',
    category: 'unknown_cat',
    body: 'Halo admin',
  });
  assert.equal(fallback.ok, true);
  if (fallback.ok) {
    assert.equal(fallback.data.senderName, 'Pengunjung');
    assert.equal(fallback.data.category, 'chat');
  }

  assert.equal(
    validateSupportMessageInput({
      threadToken: 'thread_1234567890_abcdef123456',
      body: '   ',
    }).ok,
    false,
  );
  assert.equal(
    validateSupportMessageInput({
      threadToken: 'thread_1234567890_abcdef123456',
      body: 'a'.repeat(1001),
    }).ok,
    false,
  );
  assert.equal(getSupportCategoryLabel('otp', false), 'OTP Tidak Masuk');
  assert.equal(getSupportCategoryLabel('report_user', true), 'Report User');
});
