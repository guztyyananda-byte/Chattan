import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeBattleSplit,
  computeCreatorDiamonds,
  determineBattleWinnerId,
  formatCompactNumber,
  formatCountdownSec,
  sanitizeLiveChatBody,
  validateLiveStreamInput,
  validatePlaybackUrl,
} from './liveLogic.ts';

test('validateLiveStreamInput validates titles, visibility, slow mode, and playback URLs', () => {
  const ok = validateLiveStreamInput({
    title: '  Obrolan Malam Santai  ',
    description: 'Diskusi teknologi & musik',
    visibility: 'followers',
    playbackUrl: 'https://cdn.example.com/live/stream.m3u8',
    slowModeSec: 15,
    followersOnlyChat: true,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.data.title, 'Obrolan Malam Santai');
    assert.equal(ok.data.visibility, 'followers');
    assert.equal(ok.data.slowModeSec, 15);
    assert.equal(ok.data.followersOnlyChat, true);
    assert.equal(ok.data.playbackUrl, 'https://cdn.example.com/live/stream.m3u8');
  }

  assert.equal(validateLiveStreamInput({ title: 'ab' }).ok, false);
  assert.equal(
    validateLiveStreamInput({ title: 'Valid Title', playbackUrl: 'javascript:alert(1)' }).ok,
    false,
  );
  assert.equal(validatePlaybackUrl('data:text/html,<script>alert(1)</script>'), null);
});

test('sanitizeLiveChatBody blocks spam and trims whitespace', () => {
  const good = sanitizeLiveChatBody('   Halo   semua!   ');
  assert.deepEqual(good, { ok: true, text: 'Halo semua!' });

  const empty = sanitizeLiveChatBody('   ');
  assert.equal(empty.ok, false);

  const spam = sanitizeLiveChatBody('Cek situs slot gacor hari ini');
  assert.equal(spam.ok, false);
});

test('computeCreatorDiamonds and PK battle helpers calculate fairly', () => {
  assert.equal(computeCreatorDiamonds(100, 30), 70);
  assert.equal(computeCreatorDiamonds(10, 30), 7);
  assert.equal(computeCreatorDiamonds(-5, 30), 0);

  assert.deepEqual(computeBattleSplit(0, 0), { hostPct: 50, challengerPct: 50 });
  assert.deepEqual(computeBattleSplit(300, 100), { hostPct: 75, challengerPct: 25 });
  assert.deepEqual(computeBattleSplit(1000, 1), { hostPct: 95, challengerPct: 5 });

  assert.equal(determineBattleWinnerId(1, 50, 2, 20), 1);
  assert.equal(determineBattleWinnerId(1, 20, 2, 50), 2);
  assert.equal(determineBattleWinnerId(1, 40, 2, 40), null);
});

test('formatCompactNumber and formatCountdownSec format display values', () => {
  assert.equal(formatCompactNumber(950), '950');
  assert.equal(formatCompactNumber(1500), '1.5K');
  assert.equal(formatCompactNumber(2000000), '2M');
  assert.equal(formatCountdownSec(125), '02:05');
  assert.equal(formatCountdownSec(-5), '00:00');
});
