import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyAccuracy,
  formatAccuracyMeters,
  formatReverseGeocodeLabel,
  pickBetterFix,
  shouldAcceptLiveFix,
  shouldFinishGpsBurst,
} from './locationAccuracy';

test('classifyAccuracy and formatAccuracyMeters categorize GPS quality accurately', () => {
  assert.equal(classifyAccuracy(12).tier, 'high');
  assert.equal(classifyAccuracy(12).isRough, false);
  assert.equal(classifyAccuracy(12).recommendedZoom, 17);

  assert.equal(classifyAccuracy(85).tier, 'medium');
  assert.equal(classifyAccuracy(85).isRough, false);

  assert.equal(classifyAccuracy(1800).tier, 'coarse');
  assert.equal(classifyAccuracy(1800).isRough, true);
  assert.equal(classifyAccuracy(1800).recommendedZoom, 13);
  assert.equal(classifyAccuracy(12000).recommendedZoom, 11);

  assert.equal(classifyAccuracy(null).tier, 'unknown');

  assert.equal(formatAccuracyMeters(14.6), '±15 m');
  assert.equal(formatAccuracyMeters(2350), '±2,4 km');
  assert.equal(formatAccuracyMeters(null), 'Manual');
});

test('pickBetterFix always keeps the tighter valid GPS reading', () => {
  const coarse = { lat: -6.2088, lng: 106.8456, accuracy: 2500, timestamp: 100 };
  const sharp = { lat: -6.9175, lng: 107.6191, accuracy: 14, timestamp: 200 };
  const worseLater = { lat: -6.2, lng: 106.8, accuracy: 800, timestamp: 300 };

  assert.deepEqual(pickBetterFix(null, coarse), coarse);
  assert.deepEqual(pickBetterFix(coarse, sharp), sharp);
  assert.deepEqual(pickBetterFix(sharp, worseLater), sharp);
  assert.deepEqual(pickBetterFix(sharp, { lat: 999, lng: 106, accuracy: 1 }), sharp);
});

test('shouldAcceptLiveFix blocks sudden coarse network jumps over accurate GPS', () => {
  const gps = { lat: -6.9175, lng: 107.6191, accuracy: 15 };
  const noisyIp = { lat: -6.2088, lng: 106.8456, accuracy: 2400 };
  const betterGps = { lat: -6.9176, lng: 107.6192, accuracy: 10 };
  const tinyDrift = { lat: -6.91751, lng: 107.61911, accuracy: 40 };

  assert.equal(shouldAcceptLiveFix(null, noisyIp), true);
  assert.equal(shouldAcceptLiveFix(gps, noisyIp), false);
  assert.equal(shouldAcceptLiveFix(gps, betterGps), true);
  assert.equal(shouldAcceptLiveFix(gps, tinyDrift), false);
});

test('shouldFinishGpsBurst stops early on crisp lock or timeout', () => {
  assert.equal(shouldFinishGpsBurst({ lat: -6.2, lng: 106.8, accuracy: 10 }, 200), true);
  assert.equal(shouldFinishGpsBurst({ lat: -6.2, lng: 106.8, accuracy: 22 }, 500), false);
  assert.equal(shouldFinishGpsBurst({ lat: -6.2, lng: 106.8, accuracy: 22 }, 1200), true);
  assert.equal(shouldFinishGpsBurst({ lat: -6.2, lng: 106.8, accuracy: 500 }, 3000), false);
  assert.equal(shouldFinishGpsBurst({ lat: -6.2, lng: 106.8, accuracy: 500 }, 7200), true);
});

test('formatReverseGeocodeLabel creates crisp Indonesian area labels', () => {
  const label = formatReverseGeocodeLabel({
    address_components: [
      { long_name: 'Kemang', types: ['neighborhood', 'political'] },
      { long_name: 'Kota Jakarta Selatan', types: ['administrative_area_level_2', 'political'] },
    ],
    formatted_address: 'Jl. Kemang Raya, Kemang, Jakarta Selatan, Indonesia',
  });
  assert.equal(label, 'Kemang, Kota Jakarta Selatan');

  const fallback = formatReverseGeocodeLabel({
    formatted_address: 'Coblong, Bandung, Jawa Barat, 40132, Indonesia',
  });
  assert.equal(fallback, 'Coblong, Bandung');
  assert.equal(formatReverseGeocodeLabel(null), null);
});
