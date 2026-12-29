import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RoomSummary } from '../types/chat';
import {
  BASE_DOCUMENT_TITLE,
  classifyAttachmentCategory,
  computeChatFilterCounts,
  formatDocumentTitle,
  matchesRoomFilter,
  matchesRoomSearch,
} from './chatUxHelpers';

function makeRoom(overrides: Partial<RoomSummary> = {}): RoomSummary {
  return {
    id: 1,
    slug: 'room-1',
    name: 'Tim Produk',
    description: 'Diskusi harian produk',
    isPrivate: false,
    isDirect: false,
    isSelfChat: false,
    inviteCode: null,
    createdById: 1,
    memberCount: 3,
    unreadCount: 0,
    updatedAt: '2026-12-29T00:00:00.000Z',
    lastMessage: null,
    ...overrides,
  };
}

describe('formatDocumentTitle', () => {
  it('returns base title when unread count is 0 or invalid', () => {
    assert.equal(formatDocumentTitle(0), BASE_DOCUMENT_TITLE);
    assert.equal(formatDocumentTitle(-3), BASE_DOCUMENT_TITLE);
    assert.equal(formatDocumentTitle(Number.NaN), BASE_DOCUMENT_TITLE);
  });

  it('prefixes unread count and caps at 99+', () => {
    assert.equal(formatDocumentTitle(4, 'Obrol'), '(4) Obrol');
    assert.equal(formatDocumentTitle(120, 'Obrol'), '(99+) Obrol');
  });
});

describe('matchesRoomSearch', () => {
  it('matches room name, last message preview, sender name, and DM handle', () => {
    const room = makeRoom({
      name: 'Budi Santoso',
      isDirect: true,
      dmPartner: {
        id: 2,
        uid: 'u-2',
        displayName: 'Budi Santoso',
        username: 'budisantoso',
        about: 'Product designer di Jakarta',
        avatarUrl: null,
        authProvider: 'google',
      },
      lastMessage: {
        id: 99,
        body: 'Kirim file presentasi besok pagi ya',
        senderId: 2,
        senderName: 'Budi Santoso',
        createdAt: '2026-12-29T01:00:00.000Z',
      },
    });

    assert.equal(matchesRoomSearch(room, ''), true);
    assert.equal(matchesRoomSearch(room, 'presentasi'), true);
    assert.equal(matchesRoomSearch(room, '@budisantoso'), true);
    assert.equal(matchesRoomSearch(room, 'jakarta'), true);
    assert.equal(matchesRoomSearch(room, 'tidak-ada'), false);
  });
});

describe('computeChatFilterCounts & matchesRoomFilter', () => {
  it('separates archived, locked, unread, groups, direct, and favorites cleanly', () => {
    const rooms: RoomSummary[] = [
      makeRoom({ id: 1, unreadCount: 2, isFavorite: true }), // group + unread + favorite
      makeRoom({ id: 2, isDirect: true, unreadCount: 1 }), // direct + unread
      makeRoom({ id: 3, isArchived: true, unreadCount: 5 }), // archived only
      makeRoom({ id: 4, isLocked: true, unreadCount: 3 }), // locked + all only
      makeRoom({ id: 5, isSelfChat: true }), // self chat (all only)
    ];

    const counts = computeChatFilterCounts(rooms);
    assert.deepEqual(counts, {
      all: 4,
      unread: 2,
      groups: 1,
      direct: 1,
      favorites: 1,
      archived: 1,
      locked: 1,
    });

    assert.equal(matchesRoomFilter(rooms[2]!, 'all'), false);
    assert.equal(matchesRoomFilter(rooms[2]!, 'archived'), true);
    assert.equal(matchesRoomFilter(rooms[3]!, 'unread'), false);
    assert.equal(matchesRoomFilter(rooms[3]!, 'locked'), true);
  });
});

describe('classifyAttachmentCategory', () => {
  it('classifies images, videos, audio, and generic files', () => {
    assert.equal(classifyAttachmentCategory({ isImage: true, mime: 'application/octet-stream' }), 'image');
    assert.equal(classifyAttachmentCategory({ mime: 'video/mp4' }), 'video');
    assert.equal(classifyAttachmentCategory({ mime: 'audio/webm' }), 'audio');
    assert.equal(classifyAttachmentCategory({ mime: 'application/pdf' }), 'file');
  });
});
