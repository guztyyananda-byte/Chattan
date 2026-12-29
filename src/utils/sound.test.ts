import assert from 'node:assert/strict';
import test from 'node:test';
import {
  KEYBOARD_SWITCH_OPTIONS,
  SOUND_CATEGORIES,
  SOUND_TONE_OPTIONS,
  classifyKeyKind,
  filterSoundTones,
  getKeyboardSwitchOption,
  isValidKeyboardSwitch,
  isValidSoundTone,
  getSoundToneOption,
} from './sound';

test('SOUND_TONE_OPTIONS has 10 unique iOS notification tones', () => {
  assert.equal(SOUND_TONE_OPTIONS.length, 10);
  const keys = new Set(SOUND_TONE_OPTIONS.map((t) => t.key));
  assert.equal(keys.size, SOUND_TONE_OPTIONS.length);
});

test('isValidSoundTone accepts all defined tones and rejects unknown ones', () => {
  for (const opt of SOUND_TONE_OPTIONS) {
    assert.equal(isValidSoundTone(opt.key), true);
  }
  assert.equal(isValidSoundTone('unknown_tone'), false);
  assert.equal(isValidSoundTone(null), false);
});

test('filterSoundTones filters by category accurately', () => {
  assert.equal(filterSoundTones('Semua').length, SOUND_TONE_OPTIONS.length);
  for (const cat of SOUND_CATEGORIES) {
    if (cat === 'Semua') continue;
    const items = filterSoundTones(cat);
    assert.ok(items.length > 0, `Category ${cat} should have at least 1 tone`);
    assert.ok(items.every((item) => item.category === cat));
  }
});

test('getSoundToneOption returns matching option', () => {
  assert.equal(getSoundToneOption('aurora').label, 'Aurora');
  assert.equal(getSoundToneOption('droplet').category, 'Alami');
});

test('KEYBOARD_SWITCH_OPTIONS defines 4 unique mechanical switch profiles', () => {
  assert.equal(KEYBOARD_SWITCH_OPTIONS.length, 4);
  const keys = new Set(KEYBOARD_SWITCH_OPTIONS.map((s) => s.key));
  assert.equal(keys.size, 4);
  for (const sw of KEYBOARD_SWITCH_OPTIONS) {
    assert.equal(isValidKeyboardSwitch(sw.key), true);
  }
  assert.equal(isValidKeyboardSwitch('membrane'), false);
  assert.equal(getKeyboardSwitchOption('thock').tag, 'Creamy');
});

test('classifyKeyKind classifies typing keys accurately and ignores modifiers', () => {
  assert.equal(classifyKeyKind('a'), 'alpha');
  assert.equal(classifyKeyKind('Z'), 'alpha');
  assert.equal(classifyKeyKind(' '), 'space');
  assert.equal(classifyKeyKind('Enter'), 'enter');
  assert.equal(classifyKeyKind('Backspace'), 'backspace');
  assert.equal(classifyKeyKind('Shift'), 'ignore');
  assert.equal(classifyKeyKind('Control'), 'ignore');
  assert.equal(classifyKeyKind('ArrowLeft'), 'ignore');
  assert.equal(classifyKeyKind('F12'), 'ignore');
});
