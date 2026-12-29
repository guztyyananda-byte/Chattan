import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUBBLE_GRADIENT_PRESETS,
  DEFAULT_BUBBLE_GRADIENT,
  buildBubbleGradientCss,
  getBubbleContrastRatio,
  getReadableTextColor,
  isValidHexColor,
  normalizeBubbleGradient,
} from './bubbleThemes';

test('isValidHexColor validates strict 6-digit hex strings', () => {
  assert.equal(isValidHexColor('#007AFF'), true);
  assert.equal(isValidHexColor('#abcdef'), true);
  assert.equal(isValidHexColor('#fff'), false);
  assert.equal(isValidHexColor('007AFF'), false);
  assert.equal(isValidHexColor('#GGGGGG'), false);
});

test('normalizeBubbleGradient guards unknown presets, angles, and bad hex colors', () => {
  assert.deepEqual(normalizeBubbleGradient(null), DEFAULT_BUBBLE_GRADIENT);
  assert.deepEqual(
    normalizeBubbleGradient({
      preset: 'unknown' as never,
      fromHex: 'bad',
      toHex: '#123456',
      angle: 77 as never,
    }),
    {
      preset: 'solid',
      fromHex: '#007AFF',
      toHex: '#123456',
      angle: 135,
    },
  );
  assert.deepEqual(
    normalizeBubbleGradient({
      preset: 'custom',
      fromHex: '#ff5500',
      toHex: '#112233',
      angle: 90,
    }),
    {
      preset: 'custom',
      fromHex: '#FF5500',
      toHex: '#112233',
      angle: 90,
    },
  );
});

test('buildBubbleGradientCss generates valid CSS linear gradients for presets and custom', () => {
  assert.equal(buildBubbleGradientCss(DEFAULT_BUBBLE_GRADIENT), null);
  assert.equal(
    buildBubbleGradientCss({ preset: 'ocean', fromHex: '#000000', toHex: '#111111', angle: 135 }),
    'linear-gradient(135deg, #007AFF, #06B6D4)',
  );
  assert.equal(
    buildBubbleGradientCss({ preset: 'custom', fromHex: '#FF0080', toHex: '#7928CA', angle: 225 }),
    'linear-gradient(225deg, #FF0080, #7928CA)',
  );
  assert.ok(BUBBLE_GRADIENT_PRESETS.length >= 7);
});

test('getReadableTextColor switches to dark slate on very light custom gradients', () => {
  const darkTheme = { preset: 'midnight' as const, fromHex: '#1E293B', toHex: '#334155', angle: 135 as const };
  assert.equal(getReadableTextColor(darkTheme), '#FFFFFF');
  assert.ok(getBubbleContrastRatio(darkTheme) >= 4.5);

  const brightCustom = { preset: 'custom' as const, fromHex: '#FEF08A', toHex: '#A7F3D0', angle: 135 as const };
  assert.equal(getReadableTextColor(brightCustom), '#0F172A');
  assert.ok(getBubbleContrastRatio(brightCustom) >= 7);
});
