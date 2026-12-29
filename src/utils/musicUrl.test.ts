import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeStatusBody,
  deriveTitleFromMusicUrl,
  encodeStatusBody,
  parseMusicUrl,
} from './musicUrl.ts';

test('parseMusicUrl classifies direct audio file URLs safely', () => {
  const mp3 = parseMusicUrl('https://cdn.example.com/audio/lofi-night_01.mp3?token=abc');
  assert.ok(mp3);
  assert.equal(mp3.kind, 'audio');
  assert.equal(mp3.label, 'Audio');
  assert.equal(mp3.host, 'cdn.example.com');
  assert.equal(deriveTitleFromMusicUrl(mp3.openUrl), 'lofi night 01');

  const m4a = parseMusicUrl('https://example.org/track.M4A');
  assert.ok(m4a);
  assert.equal(m4a.kind, 'audio');
});

test('parseMusicUrl converts YouTube and YouTube Music URLs to nocookie embeds', () => {
  const yt = parseMusicUrl('https://music.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.ok(yt);
  assert.equal(yt.kind, 'youtube');
  assert.equal(yt.label, 'YouTube Music');
  assert.equal(yt.embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');

  const short = parseMusicUrl('https://youtu.be/dQw4w9WgXcQ?t=12');
  assert.ok(short);
  assert.equal(short.kind, 'youtube');
  assert.equal(short.embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');

  const list = parseMusicUrl('https://www.youtube.com/playlist?list=PL1234567890abcdef');
  assert.ok(list);
  assert.equal(list.kind, 'youtube');
  assert.equal(
    list.embedUrl,
    'https://www.youtube-nocookie.com/embed/videoseries?list=PL1234567890abcdef',
  );
});

test('parseMusicUrl handles SoundCloud and generic HTTPS links', () => {
  const sc = parseMusicUrl('https://soundcloud.com/artist/track-name');
  assert.ok(sc);
  assert.equal(sc.kind, 'soundcloud');
  assert.equal(sc.label, 'SoundCloud');
  assert.ok(sc.embedUrl?.startsWith('https://w.soundcloud.com/player/?url='));

  const generic = parseMusicUrl('https://music.example.com/album/42');
  assert.ok(generic);
  assert.equal(generic.kind, 'link');
  assert.equal(generic.host, 'music.example.com');
});

test('parseMusicUrl rejects unsafe or invalid URLs', () => {
  assert.equal(parseMusicUrl(''), null);
  assert.equal(parseMusicUrl('not a url'), null);
  assert.equal(parseMusicUrl('javascript:alert(1)'), null);
  assert.equal(parseMusicUrl('data:audio/mp3;base64,AAAA'), null);
  assert.equal(parseMusicUrl('ftp://example.com/song.mp3'), null);
});

test('encodeStatusBody and decodeStatusBody round-trip generic music metadata', () => {
  const encoded = encodeStatusBody({
    text: 'Lagi santai dengerin lagu',
    font: 'bold',
    stickers: ['🎧'],
    musicUrl: 'https://cdn.example.com/chill.mp3',
    musicTitle: 'Chill Night',
  });
  const decoded = decodeStatusBody(encoded);
  assert.equal(decoded.text, 'Lagi santai dengerin lagu');
  assert.equal(decoded.font, 'bold');
  assert.deepEqual(decoded.stickers, ['🎧']);
  assert.equal(decoded.musicUrl, 'https://cdn.example.com/chill.mp3');
  assert.equal(decoded.musicTitle, 'Chill Night');
});
