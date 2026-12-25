import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPOTIFY_CURATED_PRESETS,
  decodeStatusBody,
  encodeStatusBody,
  parseSpotifyUrl,
} from './spotify.ts';

test('parseSpotifyUrl parses track, playlist, album, intl-id, embed, and spotify URI formats', () => {
  const track = parseSpotifyUrl('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=123');
  assert.ok(track);
  assert.equal(track.type, 'track');
  assert.equal(track.embedUrl, 'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC?utm_source=generator');

  const intl = parseSpotifyUrl('https://open.spotify.com/intl-id/playlist/37i9dQZF1DWWQRwui0ExPn');
  assert.ok(intl);
  assert.equal(intl.type, 'playlist');

  const uri = parseSpotifyUrl('spotify:album:1DFixLWuPkv3KT3TnV35m3');
  assert.ok(uri);
  assert.equal(uri.type, 'album');

  assert.equal(parseSpotifyUrl('https://evil.example.com/track/4uLU6hMCjMI75M1A2tKUQC'), null);
  assert.equal(parseSpotifyUrl('javascript:alert(1)'), null);
});

test('all curated Spotify presets parse to valid embed URLs', () => {
  assert.ok(SPOTIFY_CURATED_PRESETS.length >= 4);
  for (const preset of SPOTIFY_CURATED_PRESETS) {
    const parsed = parseSpotifyUrl(preset.url);
    assert.ok(parsed, `Invalid preset URL: ${preset.url}`);
  }
});

test('encodeStatusBody and decodeStatusBody round-trip text, stickers, font, and music', () => {
  assert.equal(encodeStatusBody({ text: 'Halo!' }), 'Halo!');
  assert.deepEqual(decodeStatusBody('Halo!'), { text: 'Halo!' });

  const encoded = encodeStatusBody({
    text: 'Lagi santai',
    font: 'serif',
    stickers: ['🎧', '✨'],
    musicUrl: 'https://open.spotify.com/playlist/37i9dQZF1DWWQRwui0ExPn',
    musicTitle: 'Lo-Fi Beats',
  });
  const decoded = decodeStatusBody(encoded);
  assert.equal(decoded.text, 'Lagi santai');
  assert.equal(decoded.font, 'serif');
  assert.deepEqual(decoded.stickers, ['🎧', '✨']);
  assert.equal(decoded.musicTitle, 'Lo-Fi Beats');
});
