import type { ChatFilter, RoomSummary } from '../types/chat';

export const BASE_DOCUMENT_TITLE = 'Obrol — Ruang Chat Real-Time';

/**
 * Formats the browser tab title with a live unread message badge.
 */
export function formatDocumentTitle(
  unreadCount: number,
  baseTitle: string = BASE_DOCUMENT_TITLE,
): string {
  const safeCount = Number.isFinite(unreadCount) ? Math.max(0, Math.floor(unreadCount)) : 0;
  if (safeCount <= 0) return baseTitle;
  const label = safeCount > 99 ? '99+' : String(safeCount);
  return `(${label}) ${baseTitle}`;
}

/**
 * Matches a room against a sidebar search query across name, description,
 * last message preview, sender name, and DM partner username/phone.
 */
export function matchesRoomSearch(room: RoomSummary, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const normalizedHandle = q.startsWith('@') ? q.slice(1) : q;

  if (room.name.toLowerCase().includes(q)) return true;
  if (room.description && room.description.toLowerCase().includes(q)) return true;
  if (room.lastMessage?.body && room.lastMessage.body.toLowerCase().includes(q)) return true;
  if (room.lastMessage?.senderName && room.lastMessage.senderName.toLowerCase().includes(q)) return true;
  if (room.dmPartner?.displayName && room.dmPartner.displayName.toLowerCase().includes(q)) return true;
  if (room.dmPartner?.username && room.dmPartner.username.toLowerCase().includes(normalizedHandle)) {
    return true;
  }
  if (room.dmPartner?.about && room.dmPartner.about.toLowerCase().includes(q)) {
    return true;
  }
  return false;
}

/**
 * Filters rooms by the active sidebar folder pill.
 */
export function matchesRoomFilter(room: RoomSummary, filter: ChatFilter): boolean {
  if (filter === 'archived') return Boolean(room.isArchived);
  if (filter === 'locked') return Boolean(room.isLocked);
  if (room.isArchived) return false;
  if (room.isLocked && filter !== 'all') return false;
  if (filter === 'unread') return room.unreadCount > 0;
  if (filter === 'groups') return !room.isDirect && !room.isSelfChat;
  if (filter === 'direct') return room.isDirect;
  if (filter === 'favorites') return Boolean(room.isFavorite);
  return true;
}

export type ChatFilterCounts = Record<ChatFilter, number>;

/**
 * Computes live badge counts for each folder pill in the chat sidebar.
 * For `unread`, counts rooms with unread messages (excluding archived/locked).
 */
export function computeChatFilterCounts(rooms: RoomSummary[]): ChatFilterCounts {
  const counts: ChatFilterCounts = {
    all: 0,
    unread: 0,
    groups: 0,
    direct: 0,
    favorites: 0,
    archived: 0,
    locked: 0,
  };

  for (const room of rooms) {
    if (room.isArchived) {
      counts.archived += 1;
      continue;
    }
    if (room.isLocked) {
      counts.locked += 1;
      counts.all += 1;
      continue;
    }
    counts.all += 1;
    if (room.unreadCount > 0) counts.unread += 1;
    if (!room.isDirect && !room.isSelfChat) counts.groups += 1;
    if (room.isDirect) counts.direct += 1;
    if (room.isFavorite) counts.favorites += 1;
  }

  return counts;
}

export type MediaCategory = 'all' | 'image' | 'video' | 'audio' | 'file';

export function classifyAttachmentCategory(meta: {
  isImage?: boolean;
  isVideo?: boolean;
  isAudio?: boolean;
  mime?: string;
}): Exclude<MediaCategory, 'all'> {
  const mime = (meta.mime || '').toLowerCase();
  if (meta.isImage || mime.startsWith('image/')) return 'image';
  if (meta.isVideo || mime.startsWith('video/')) return 'video';
  if (meta.isAudio || mime.startsWith('audio/')) return 'audio';
  return 'file';
}
