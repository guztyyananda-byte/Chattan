import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AGORA_DEFAULT_AUDIO_PRESET,
  AGORA_DEFAULT_VIDEO_PRESET,
  AGORA_LOW_LATENCY_LEVEL,
  AGORA_PROJECT_ID,
  AGORA_ULTRA_LOW_LATENCY_LEVEL,
  classifyAgoraError,
  getAudienceRoleOptions,
  shouldPublishMedia,
  validateAgoraLiveConfig,
} from './agoraLive.ts';

const VALID_APP_ID = '0123456789abcdef0123456789abcdef';

test('exposes target Console project ID, HD defaults, and latency levels', () => {
  assert.equal(AGORA_PROJECT_ID, 'MDy-uc9fu');
  assert.equal(AGORA_LOW_LATENCY_LEVEL, 1);
  assert.equal(AGORA_ULTRA_LOW_LATENCY_LEVEL, 2);
  assert.equal(AGORA_DEFAULT_VIDEO_PRESET, '1080p_2');
  assert.equal(AGORA_DEFAULT_AUDIO_PRESET, 'high_quality_stereo');
  assert.deepEqual(getAudienceRoleOptions(), { level: 1 });
  assert.deepEqual(getAudienceRoleOptions(2), { level: 2 });
});

test('explains clearly when Console Project ID MDy-uc9fu is entered in App ID field', () => {
  const res = validateAgoraLiveConfig({
    appId: 'MDy-uc9fu',
    channel: 'obrol-live',
    uidInput: '',
    token: '',
    role: 'host',
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.field, 'appId');
    assert.match(res.error, /Project ID/i);
    assert.match(res.error, /Manage credentials/i);
  }
});

test('only host role publishes media; audience never publishes', () => {
  assert.equal(shouldPublishMedia('host'), true);
  assert.equal(shouldPublishMedia('audience'), false);
});

test('accepts valid host and audience configs with optional UID and token', () => {
  const host = validateAgoraLiveConfig({
    appId: `  ${VALID_APP_ID}  `,
    channel: 'obrol-live',
    uidInput: '1001',
    token: '  temp-token-abc  ',
    role: 'host',
  });
  assert.equal(host.ok, true);
  if (host.ok) {
    assert.equal(host.appId, VALID_APP_ID);
    assert.equal(host.channel, 'obrol-live');
    assert.equal(host.uid, 1001);
    assert.equal(host.token, 'temp-token-abc');
    assert.equal(host.role, 'host');
  }

  const audience = validateAgoraLiveConfig({
    appId: VALID_APP_ID,
    channel: 'obrol-live',
    uidInput: '',
    token: '',
    role: 'audience',
  });
  assert.equal(audience.ok, true);
  if (audience.ok) {
    assert.equal(audience.uid, null);
    assert.equal(audience.token, null);
    assert.equal(audience.role, 'audience');
  }
});

test('rejects empty/invalid App ID, channel, and out-of-range UID', () => {
  const emptyApp = validateAgoraLiveConfig({
    appId: '',
    channel: 'obrol-live',
    uidInput: '',
    token: '',
    role: 'host',
  });
  assert.equal(emptyApp.ok, false);
  if (!emptyApp.ok) assert.equal(emptyApp.field, 'appId');

  const badApp = validateAgoraLiveConfig({
    appId: 'short bad',
    channel: 'obrol-live',
    uidInput: '',
    token: '',
    role: 'host',
  });
  assert.equal(badApp.ok, false);
  if (!badApp.ok) assert.equal(badApp.field, 'appId');

  const emptyChannel = validateAgoraLiveConfig({
    appId: VALID_APP_ID,
    channel: '   ',
    uidInput: '',
    token: '',
    role: 'host',
  });
  assert.equal(emptyChannel.ok, false);
  if (!emptyChannel.ok) assert.equal(emptyChannel.field, 'channel');

  const badUid = validateAgoraLiveConfig({
    appId: VALID_APP_ID,
    channel: 'obrol-live',
    uidInput: 'abc',
    token: '',
    role: 'audience',
  });
  assert.equal(badUid.ok, false);
  if (!badUid.ok) assert.equal(badUid.field, 'uid');

  const zeroUid = validateAgoraLiveConfig({
    appId: VALID_APP_ID,
    channel: 'obrol-live',
    uidInput: '0',
    token: '',
    role: 'audience',
  });
  assert.equal(zeroUid.ok, false);
  if (!zeroUid.ok) assert.equal(zeroUid.field, 'uid');
});

test('classifies common Agora RTC errors clearly in ID and EN', () => {
  const tokenErr = classifyAgoraError(new Error('invalid token: dynamic key expired'), true);
  assert.match(tokenErr, /Temp Token/i);

  const permErr = classifyAgoraError(new Error('NotAllowedError: Permission denied'), false);
  assert.match(permErr, /Izin kamera atau mikrofon/i);

  const secErr = classifyAgoraError(new Error('WEB_SECURITY_RESTRICT'), true);
  assert.match(secErr, /HTTPS/i);

  const vendorErr = classifyAgoraError(new Error('CAN_NOT_GET_GATEWAY_SERVER: invalid vendor key'), false);
  assert.match(vendorErr, /MDy-uc9fu/);
});
