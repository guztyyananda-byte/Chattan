export interface BackupMessageItem {
  id?: number;
  senderName: string;
  body: string;
  messageType?: string;
  attachmentName?: string | null;
  createdAt: string;
}

export interface BackupRoomItem {
  id?: number;
  name: string;
  isDirect?: boolean;
  isSelfChat?: boolean;
  messages: BackupMessageItem[];
}

export interface ValidatedBackupPayload {
  app: string;
  version: number;
  exportedAt: string;
  rooms: BackupRoomItem[];
  totalMessages: number;
}

export interface ProcessingMessageInput {
  id?: number;
  roomId?: number;
  roomName?: string;
  senderName: string;
  body: string;
  hasAttachment?: boolean;
  attachmentName?: string | null;
  attachmentMime?: string | null;
  createdAt: string;
}

export interface ExtractedLinkItem {
  url: string;
  domain: string;
  roomName: string;
  senderName: string;
  createdAt: string;
}

export interface TopWordItem {
  word: string;
  count: number;
}

export interface HourActivityItem {
  hour: number;
  label: string;
  count: number;
}

export interface ChatProcessingResult {
  totalMessages: number;
  totalWords: number;
  totalCharacters: number;
  totalMedia: number;
  totalLinks: number;
  totalEmojis: number;
  duplicateCount: number;
  averageWordsPerMessage: number;
  busiestHour: HourActivityItem | null;
  topWords: TopWordItem[];
  extractedLinks: ExtractedLinkItem[];
  hourlyActivity: HourActivityItem[];
  topSenders: Array<{ name: string; count: number }>;
}

export const MAX_BACKUP_ROOMS = 40;
export const MAX_BACKUP_MESSAGES_PER_ROOM = 500;
export const MAX_BACKUP_TOTAL_MESSAGES = 1500;
export const MAX_BACKUP_BODY_LENGTH = 4000;
export const MAX_BACKUP_NAME_LENGTH = 100;

const STOP_WORDS = new Set([
  // Indonesian
  'yang', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'ada', 'untuk', 'dengan',
  'pada', 'adalah', 'saya', 'aku', 'kamu', 'anda', 'kita', 'kami', 'mereka',
  'dia', 'nya', 'tidak', 'tak', 'bukan', 'juga', 'sudah', 'telah', 'akan',
  'bisa', 'dapat', 'harus', 'mau', 'ingin', 'kalau', 'jika', 'bila', 'tapi',
  'tetapi', 'karena', 'atau', 'dalam', 'atas', 'bawah', 'sama', 'lebih',
  'sangat', 'banget', 'lagi', 'aja', 'saja', 'ya', 'yah', 'iya', 'oke', 'ok',
  'dong', 'deh', 'nih', 'tuh', 'kok', 'kan', 'lah', 'pun', 'apa', 'siapa',
  'mana', 'kapan', 'bagaimana', 'kenapa', 'semua', 'seperti', 'biar', 'agar',
  'masih', 'belum', 'hanya', 'saat', 'waktu', 'hari', 'ini', 'itu', 'buat',
  'jadi', 'udah', 'gak', 'nggak', 'ga', 'enggak', 'yg', 'dgn', 'utk', 'dlm',
  // English
  'the', 'and', 'for', 'that', 'this', 'with', 'you', 'your', 'are', 'was',
  'were', 'have', 'has', 'had', 'not', 'but', 'from', 'they', 'them', 'their',
  'will', 'would', 'could', 'should', 'what', 'when', 'where', 'which', 'who',
  'how', 'can', 'just', 'like', 'about', 'into', 'out', 'all', 'also', 'been',
  'one', 'two', 'more', 'some', 'very', 'here', 'there', 'then', 'than',
  // System / URL noise
  'http', 'https', 'www', 'com', 'net', 'org', 'pesan', 'lampiran', 'khusus',
]);

function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function normalizeIsoDate(value: unknown): string {
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

/**
 * Strictly validates an uploaded Obrol backup JSON payload before import.
 * Caps room/message counts, strips unexpected fields, and guards against malformed data.
 */
export function validateBackupPayload(raw: unknown): {
  ok: true;
  data: ValidatedBackupPayload;
} | {
  ok: false;
  error: string;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Format file cadangan tidak valid (harus objek JSON).' };
  }

  const obj = raw as Record<string, unknown>;
  const rawRooms = Array.isArray(obj['rooms']) ? obj['rooms'] : null;
  if (!rawRooms || rawRooms.length === 0) {
    return { ok: false, error: 'File cadangan tidak memiliki data ruang obrolan.' };
  }

  if (rawRooms.length > MAX_BACKUP_ROOMS) {
    return {
      ok: false,
      error: `Maksimal ${MAX_BACKUP_ROOMS} ruang obrolan per sekali transfer.`,
    };
  }

  const validatedRooms: BackupRoomItem[] = [];
  let totalMessages = 0;

  for (const roomEntry of rawRooms) {
    if (!roomEntry || typeof roomEntry !== 'object' || Array.isArray(roomEntry)) continue;
    const r = roomEntry as Record<string, unknown>;
    const name = clampString(r['name'], MAX_BACKUP_NAME_LENGTH) || 'Obrolan Pulihan';
    const rawMsgs = Array.isArray(r['messages']) ? r['messages'] : [];

    const messages: BackupMessageItem[] = [];
    for (const msgEntry of rawMsgs.slice(0, MAX_BACKUP_MESSAGES_PER_ROOM)) {
      if (totalMessages >= MAX_BACKUP_TOTAL_MESSAGES) break;
      if (!msgEntry || typeof msgEntry !== 'object' || Array.isArray(msgEntry)) continue;
      const m = msgEntry as Record<string, unknown>;
      const body = clampString(m['body'], MAX_BACKUP_BODY_LENGTH);
      const attachmentName = m['attachmentName'] ? clampString(m['attachmentName'], 180) : null;
      if (!body && !attachmentName) continue;

      const senderName = clampString(m['senderName'], 80) || 'Pengguna Obrol';
      const rawType = typeof m['messageType'] === 'string' ? m['messageType'] : 'text';
      const safeType = ['text', 'image', 'file', 'audio', 'video', 'system'].includes(rawType)
        ? rawType
        : 'text';

      messages.push({
        id: typeof m['id'] === 'number' && Number.isFinite(m['id']) ? m['id'] : undefined,
        senderName,
        body,
        messageType: safeType,
        attachmentName,
        createdAt: normalizeIsoDate(m['createdAt']),
      });
      totalMessages += 1;
    }

    validatedRooms.push({
      id: typeof r['id'] === 'number' && Number.isFinite(r['id']) ? r['id'] : undefined,
      name,
      isDirect: Boolean(r['isDirect']),
      isSelfChat: Boolean(r['isSelfChat']),
      messages,
    });
  }

  if (validatedRooms.length === 0) {
    return { ok: false, error: 'Tidak ada ruang obrolan valid di dalam file.' };
  }

  return {
    ok: true,
    data: {
      app: clampString(obj['app'], 40) || 'Obrol',
      version: typeof obj['version'] === 'number' && obj['version'] >= 1 ? Math.floor(obj['version']) : 1,
      exportedAt: normalizeIsoDate(obj['exportedAt']),
      rooms: validatedRooms,
      totalMessages,
    },
  };
}

/**
 * Extracts only safe http/https URLs from message text (blocks javascript:, data:, etc.).
 */
export function extractSafeUrls(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/https?:\/\/[^\s<>"')\]}]+/gi) ?? [];
  const seen = new Set<string>();
  const safe: string[] = [];

  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?]+$/, '');
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      const href = parsed.toString();
      if (!seen.has(href)) {
        seen.add(href);
        safe.push(href);
      }
    } catch {
      // ignore invalid URL fragment
    }
  }
  return safe;
}

/**
 * Formats a room transcript into a clean, readable .txt document.
 */
export function buildReadableTranscript(
  roomName: string,
  messages: Array<{ senderName: string; body: string; attachmentName?: string | null; createdAt: string }>,
): string {
  const header = [
    `=== Transkrip Obrolan Obrol ===`,
    `Ruang: ${roomName}`,
    `Total pesan: ${messages.length}`,
    `Diekspor: ${new Date().toLocaleString('id-ID')}`,
    '-------------------------------',
    '',
  ];

  const lines = messages.map((m) => {
    const ts = new Date(m.createdAt);
    const tsLabel = Number.isNaN(ts.getTime()) ? m.createdAt : ts.toLocaleString('id-ID');
    const content = m.body.trim() || (m.attachmentName ? `[Lampiran: ${m.attachmentName}]` : '[Pesan]');
    return `[${tsLabel}] ${m.senderName}: ${content}`;
  });

  return [...header, ...lines].join('\n');
}

/**
 * Generates a short plain-text summary suitable for copying or transferring across devices.
 */
export function buildTransferSummaryText(backup: ValidatedBackupPayload): string {
  const lines = [
    `Ringkasan Transfer Obrol (v${backup.version})`,
    `Tanggal Cadangan: ${new Date(backup.exportedAt).toLocaleString('id-ID')}`,
    `Jumlah Ruang: ${backup.rooms.length}`,
    `Total Pesan: ${backup.totalMessages}`,
    '',
    'Daftar Ruang:',
    ...backup.rooms.slice(0, 15).map((r) => `- ${r.name} (${r.messages.length} pesan)`),
  ];
  if (backup.rooms.length > 15) {
    lines.push(`... dan ${backup.rooms.length - 15} ruang lainnya.`);
  }
  return lines.join('\n');
}

/**
 * Computes rich client/server chat processing metrics over visible messages.
 */
export function processChatAnalytics(messages: ProcessingMessageInput[]): ChatProcessingResult {
  const wordCounts = new Map<string, number>();
  const senderCounts = new Map<string, number>();
  const hourBuckets = new Array<number>(24).fill(0);
  const extractedLinks: ExtractedLinkItem[] = [];
  const seenUrls = new Set<string>();
  const seenFingerprints = new Set<string>();

  let totalWords = 0;
  let totalCharacters = 0;
  let totalMedia = 0;
  let totalEmojis = 0;
  let duplicateCount = 0;

  const emojiRegex = /\p{Extended_Pictographic}/gu;

  for (const msg of messages) {
    const body = (msg.body ?? '').trim();
    if (msg.hasAttachment || msg.attachmentName) totalMedia += 1;

    // Sender distribution
    const sender = msg.senderName || 'Pengguna';
    senderCounts.set(sender, (senderCounts.get(sender) ?? 0) + 1);

    // Hour distribution
    const date = new Date(msg.createdAt);
    if (!Number.isNaN(date.getTime())) {
      hourBuckets[date.getHours()] += 1;
    }

    if (body) {
      totalCharacters += body.length;

      // Emoji count
      const emojiMatches = body.match(emojiRegex);
      if (emojiMatches) totalEmojis += emojiMatches.length;

      // Duplicate detection (same room + sender + normalized text within same day/text)
      const fingerprint = `${msg.roomId ?? 0}|${sender.toLowerCase()}|${body.toLowerCase()}`;
      if (body.length >= 4) {
        if (seenFingerprints.has(fingerprint)) duplicateCount += 1;
        else seenFingerprints.add(fingerprint);
      }

      // Safe URL extraction
      const urls = extractSafeUrls(body);
      for (const url of urls) {
        if (seenUrls.has(url)) continue;
        seenUrls.add(url);
        let domain = url;
        try {
          domain = new URL(url).hostname.replace(/^www\./, '');
        } catch {
          domain = url;
        }
        if (extractedLinks.length < 30) {
          extractedLinks.push({
            url,
            domain,
            roomName: msg.roomName || 'Obrolan',
            senderName: sender,
            createdAt: msg.createdAt,
          });
        }
      }

      // Word tokenization (strip URLs first so domains don't pollute top words)
      const textWithoutUrls = body.replace(/https?:\/\/\S+/gi, ' ');
      const words = textWithoutUrls
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 0);

      totalWords += words.length;
      for (const w of words) {
        if (w.length < 3 || /^\d+$/.test(w) || STOP_WORDS.has(w)) continue;
        wordCounts.set(w, (wordCounts.get(w) ?? 0) + 1);
      }
    }
  }

  const topWords: TopWordItem[] = [...wordCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([word, count]) => ({ word, count }));

  const topSenders = [...senderCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => ({ name, count }));

  const hourlyActivity: HourActivityItem[] = hourBuckets.map((count, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    count,
  }));

  const maxHour = hourlyActivity.reduce<HourActivityItem | null>((best, curr) => {
    if (curr.count === 0) return best;
    if (!best || curr.count > best.count) return curr;
    return best;
  }, null);

  return {
    totalMessages: messages.length,
    totalWords,
    totalCharacters,
    totalMedia,
    totalLinks: seenUrls.size,
    totalEmojis,
    duplicateCount,
    averageWordsPerMessage:
      messages.length > 0 ? Math.round((totalWords / messages.length) * 10) / 10 : 0,
    busiestHour: maxHour,
    topWords,
    extractedLinks,
    hourlyActivity,
    topSenders,
  };
}

/**
 * Generates a downloadable plain-text report from chat processing analytics.
 */
export function buildProcessingReportText(result: ChatProcessingResult): string {
  const lines = [
    '=== Laporan Pemrosesan Obrolan Obrol ===',
    `Dibuat pada: ${new Date().toLocaleString('id-ID')}`,
    '---------------------------------------',
    `Total Pesan       : ${result.totalMessages}`,
    `Total Kata        : ${result.totalWords}`,
    `Total Karakter    : ${result.totalCharacters}`,
    `Rata-rata Kata/Pesan: ${result.averageWordsPerMessage}`,
    `Lampiran Media    : ${result.totalMedia}`,
    `Tautan Unik       : ${result.totalLinks}`,
    `Jumlah Emoji      : ${result.totalEmojis}`,
    `Pesan Duplikat    : ${result.duplicateCount}`,
    `Jam Teraktif      : ${result.busiestHour ? `${result.busiestHour.label} (${result.busiestHour.count} pesan)` : '-'}`,
    '',
    'Kata Paling Sering Digunakan:',
    ...(result.topWords.length > 0
      ? result.topWords.map((w, i) => `${i + 1}. ${w.word} (${w.count}x)`)
      : ['- Belum ada data kata yang cukup']),
    '',
    'Tautan yang Diekstrak:',
    ...(result.extractedLinks.length > 0
      ? result.extractedLinks.map((l) => `- [${l.roomName}] ${l.url}`)
      : ['- Tidak ada tautan ditemukan']),
  ];
  return lines.join('\n');
}
