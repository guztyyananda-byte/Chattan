import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AI_QUICK_PROMPTS,
  OBROL_AI_BOT_UID,
  insertAiMention,
  isAiBotMessage,
  parseAiMention,
  shouldShowAiAutocomplete,
} from './aiMention.ts';

test('parseAiMention detects @ai at start, middle, and case-insensitively', () => {
  assert.deepEqual(parseAiMention('@ai rekomendasi kopi enak?'), {
    hasMention: true,
    prompt: 'rekomendasi kopi enak?',
  });
  assert.deepEqual(parseAiMention('Halo @AI, tolong bantu jelaskan ini'), {
    hasMention: true,
    prompt: 'Halo, tolong bantu jelaskan ini',
  });
  assert.deepEqual(parseAiMention('@ai'), {
    hasMention: true,
    prompt: '',
  });
});

test('parseAiMention ignores emails and unrelated @words', () => {
  assert.equal(parseAiMention('hubungi cs@airmail.com ya').hasMention, false);
  assert.equal(parseAiMention('halo @airlangga').hasMention, false);
  assert.equal(parseAiMention('selamat pagi semua').hasMention, false);
});

test('shouldShowAiAutocomplete triggers only on trailing @, @a, or @ai', () => {
  assert.equal(shouldShowAiAutocomplete('@'), true);
  assert.equal(shouldShowAiAutocomplete('@a'), true);
  assert.equal(shouldShowAiAutocomplete('halo @ai'), true);
  assert.equal(shouldShowAiAutocomplete('halo @ai '), false);
  assert.equal(shouldShowAiAutocomplete('email@a'), false);
  assert.equal(shouldShowAiAutocomplete('halo'), false);
});

test('insertAiMention replaces trailing token cleanly or appends @ai ', () => {
  assert.equal(insertAiMention(''), '@ai ');
  assert.equal(insertAiMention('@'), '@ai ');
  assert.equal(insertAiMention('tolong @a'), 'tolong @ai ');
  assert.equal(insertAiMention('halo teman'), 'halo teman @ai ');
});

test('isAiBotMessage recognizes bot UID and ai messageType', () => {
  assert.equal(isAiBotMessage({ messageType: 'ai', sender: { uid: 'user:1' } }), true);
  assert.equal(isAiBotMessage({ messageType: 'text', sender: { uid: OBROL_AI_BOT_UID } }), true);
  assert.equal(isAiBotMessage({ messageType: 'text', sender: { uid: 'phone:+628' } }), false);
  assert.ok(AI_QUICK_PROMPTS.length >= 4);
});
