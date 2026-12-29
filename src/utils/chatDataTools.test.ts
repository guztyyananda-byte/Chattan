import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildProcessingReportText,
  buildReadableTranscript,
  buildTransferSummaryText,
  extractSafeUrls,
  MAX_BACKUP_ROOMS,
  processChatAnalytics,
  validateBackupPayload,
} from './chatDataTools.ts';

describe('chatDataTools', () => {
  it('validates a well-formed backup JSON payload and strips unsafe fields', () => {
    const result = validateBackupPayload({
      app: 'Obrol',
      version: 2,
      exportedAt: '2026-12-25T10:00:00.000Z',
      rooms: [
        {
          id: 82,
          name: 'Ruang Santai',
          isDirect: false,
          extraField: 'ignored',
          messages: [
            {
              senderName: 'Apa',
              body: 'Halo semua!',
              messageType: 'text',
              createdAt: '2026-12-25T10:01:00.000Z',
            },
            {
              senderName: 'Kosong',
              body: '   ',
              createdAt: '2026-12-25T10:02:00.000Z',
            },
          ],
        },
      ],
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.data.rooms.length, 1);
    assert.equal(result.data.totalMessages, 1);
    assert.equal(result.data.rooms[0].messages[0].body, 'Halo semua!');
    assert.equal('extraField' in result.data.rooms[0], false);
  });

  it('rejects malformed or oversized backup payloads', () => {
    assert.equal(validateBackupPayload(null).ok, false);
    assert.equal(validateBackupPayload({ rooms: [] }).ok, false);

    const tooManyRooms = Array.from({ length: MAX_BACKUP_ROOMS + 1 }, (_, i) => ({
      name: `Room ${i}`,
      messages: [],
    }));
    const oversized = validateBackupPayload({ rooms: tooManyRooms });
    assert.equal(oversized.ok, false);
  });

  it('extracts only http/https links and blocks javascript:/data: schemes', () => {
    const text =
      'Cek https://tv14.lk21official.cc/film/keren, juga http://example.com/path. Jangan javascript:alert(1) atau data:text/html,<script>';
    const urls = extractSafeUrls(text);
    assert.deepEqual(urls, ['https://tv14.lk21official.cc/film/keren', 'http://example.com/path']);
  });

  it('computes accurate word, emoji, link, media, duplicate, and busiest hour analytics', () => {
    const analytics = processChatAnalytics([
      {
        roomId: 1,
        roomName: 'Santai',
        senderName: 'Apa',
        body: 'Nonton film bareng malam ini 🎉 https://tv14.lk21official.cc/',
        hasAttachment: false,
        createdAt: '2026-12-25T20:10:00.000Z',
      },
      {
        roomId: 1,
        roomName: 'Santai',
        senderName: 'Guztyy',
        body: 'Film keren banget, gas nonton!',
        hasAttachment: true,
        attachmentName: 'poster.jpg',
        createdAt: '2026-12-25T20:15:00.000Z',
      },
      {
        roomId: 1,
        roomName: 'Santai',
        senderName: 'Apa',
        body: 'Nonton film bareng malam ini 🎉 https://tv14.lk21official.cc/',
        hasAttachment: false,
        createdAt: '2026-12-25T20:20:00.000Z',
      },
    ]);

    assert.equal(analytics.totalMessages, 3);
    assert.equal(analytics.totalMedia, 1);
    assert.equal(analytics.totalLinks, 1);
    assert.equal(analytics.totalEmojis, 2);
    assert.equal(analytics.duplicateCount, 1);
    assert.equal(analytics.topWords[0]?.word, 'film');
    assert.equal(analytics.topWords[0]?.count, 3);
    assert.ok(analytics.busiestHour && analytics.busiestHour.count === 3);
    assert.equal(analytics.extractedLinks[0]?.domain, 'tv14.lk21official.cc');
  });

  it('builds readable transcript, transfer summary, and processing report text', () => {
    const transcript = buildReadableTranscript('Santai', [
      { senderName: 'Apa', body: 'Halo!', createdAt: '2026-12-25T10:00:00.000Z' },
    ]);
    assert.match(transcript, /Santai/);
    assert.match(transcript, /Apa: Halo!/);

    const validated = validateBackupPayload({
      app: 'Obrol',
      version: 2,
      exportedAt: '2026-12-25T10:00:00.000Z',
      rooms: [{ name: 'Santai', messages: [{ senderName: 'Apa', body: 'Tes', createdAt: '2026-12-25T10:00:00.000Z' }] }],
    });
    assert.equal(validated.ok, true);
    if (validated.ok) {
      const summary = buildTransferSummaryText(validated.data);
      assert.match(summary, /Ringkasan Transfer Obrol/);
      assert.match(summary, /Santai/);
    }

    const report = buildProcessingReportText(processChatAnalytics([]));
    assert.match(report, /Laporan Pemrosesan Obrolan Obrol/);
  });
});
