import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatFpsLabel,
  formatMediaBytes,
  formatVideoDuration,
  getResolutionTier,
  isAllowedStatusImageMime,
  isAllowedStatusVideoMime,
  parseByteRange,
  sanitizeStoredMediaFilename,
} from './statusMedia.ts';

test('getResolutionTier accurately classifies 4K, 2K, FHD, HD, and SD including portrait', () => {
  assert.equal(getResolutionTier(3840, 2160), '4K');
  assert.equal(getResolutionTier(2160, 3840), '4K'); // portrait 4K
  assert.equal(getResolutionTier(4096, 2160), '4K');
  assert.equal(getResolutionTier(2560, 1440), '2K');
  assert.equal(getResolutionTier(1920, 1080), 'FHD');
  assert.equal(getResolutionTier(1280, 720), 'HD');
  assert.equal(getResolutionTier(854, 480), 'SD');
  assert.equal(getResolutionTier(0, 1080), null);
});

test('formatFpsLabel normalizes common frame rates cleanly', () => {
  assert.equal(formatFpsLabel(59.94), '60 FPS');
  assert.equal(formatFpsLabel(60), '60 FPS');
  assert.equal(formatFpsLabel(119.88), '120 FPS');
  assert.equal(formatFpsLabel(29.97), '30 FPS');
  assert.equal(formatFpsLabel(24), '24 FPS');
  assert.equal(formatFpsLabel(undefined), null);
});

test('MIME allowlists accept safe high-res image and video formats and reject SVG/HTML', () => {
  assert.equal(isAllowedStatusImageMime('image/jpeg'), true);
  assert.equal(isAllowedStatusImageMime('image/avif'), true);
  assert.equal(isAllowedStatusImageMime('image/svg+xml'), false);
  assert.equal(isAllowedStatusImageMime('text/html'), false);
  assert.equal(isAllowedStatusVideoMime('video/mp4; codecs="avc1"'), true);
  assert.equal(isAllowedStatusVideoMime('video/quicktime'), true);
  assert.equal(isAllowedStatusVideoMime('application/javascript'), false);
});

test('sanitizeStoredMediaFilename blocks traversal and accepts only UUID filenames', () => {
  assert.equal(
    sanitizeStoredMediaFilename('file:123e4567-e89b-12d3-a456-426614174000.mp4'),
    '123e4567-e89b-12d3-a456-426614174000.mp4',
  );
  assert.equal(sanitizeStoredMediaFilename('file:../../etc/passwd'), null);
  assert.equal(sanitizeStoredMediaFilename('file:not-a-uuid.mp4'), null);
  assert.equal(sanitizeStoredMediaFilename('base64data=='), null);
});

test('parseByteRange supports standard, open-ended, and suffix HTTP ranges safely', () => {
  assert.deepEqual(parseByteRange('bytes=0-1023', 10000), { start: 0, end: 1023 });
  assert.deepEqual(parseByteRange('bytes=5000-', 10000), { start: 5000, end: 9999 });
  assert.deepEqual(parseByteRange('bytes=-500', 10000), { start: 9500, end: 9999 });
  assert.deepEqual(parseByteRange('bytes=0-999999', 1000), { start: 0, end: 999 });
  assert.equal(parseByteRange('bytes=5000-1000', 10000), null);
  assert.equal(parseByteRange('bytes=10000-', 10000), null);
  assert.equal(parseByteRange(undefined, 10000), null);
});

test('formatMediaBytes and formatVideoDuration format human-readable labels', () => {
  assert.equal(formatMediaBytes(512), '512 B');
  assert.equal(formatMediaBytes(2048), '2.0 KB');
  assert.equal(formatMediaBytes(15 * 1024 * 1024), '15.0 MB');
  assert.equal(formatMediaBytes(9 * 1024 * 1024 * 1024), '9.00 GB');
  assert.equal(formatVideoDuration(8), '0:08');
  assert.equal(formatVideoDuration(75), '1:15');
});
