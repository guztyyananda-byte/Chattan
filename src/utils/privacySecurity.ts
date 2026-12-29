export type MediaVisibilityMode = 'default' | 'yes' | 'no';

export type ReportReasonKey = 'spam' | 'harassment' | 'scam' | 'inappropriate' | 'other';

export const REPORT_REASON_OPTIONS: Array<{
  key: ReportReasonKey;
  label: string;
  desc: string;
}> = [
  { key: 'spam', label: 'Spam / Pesan Massal', desc: 'Mengirim pesan berulang atau promosi mengganggu' },
  { key: 'harassment', label: 'Pelecehan / Intimidasi', desc: 'Kata-kata kasar, ancaman, atau perundungan' },
  { key: 'scam', label: 'Penipuan / Phishing', desc: 'Meminta uang, OTP, atau tautan mencurigakan' },
  { key: 'inappropriate', label: 'Konten Tidak Pantas', desc: 'Mengirim media atau teks melanggar norma' },
  { key: 'other', label: 'Alasan Lainnya', desc: 'Jelaskan singkat pada kolom catatan' },
];

export const DEFAULT_CONTACT_LISTS = ['Favorit', 'Keluarga', 'Teman', 'Kerja', 'Penting'];

export const DISAPPEARING_OPTIONS: Array<{ label: string; desc: string; seconds: number | null }> = [
  { label: 'Mati', desc: 'Pesan tetap tersimpan seperti biasa', seconds: null },
  { label: '24 Jam', desc: 'Pesan otomatis hilang setelah 1 hari', seconds: 86_400 },
  { label: '7 Hari', desc: 'Pesan otomatis hilang setelah 1 minggu', seconds: 604_800 },
  { label: '90 Hari', desc: 'Pesan otomatis hilang setelah 3 bulan', seconds: 7_776_000 },
];

/**
 * Deterministic 64-bit mixing hash (FNV-1a style expanded into 12 chunks)
 * so both users in a DM always compute the exact same 60-digit safety code synchronously
 * on both browser and Node.js without needing async crypto APIs.
 */
function hashChunk(seed: string, round: number): number {
  let h1 = 0x811c9dc5 ^ (round * 0x9e3779b1);
  let h2 = 0x01000193 ^ (round * 0x85ebca6b);
  const input = `${round}:${seed}:${round * 31}`;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + (i & 7);
    h2 = Math.imul(h2, 0xc2b2ae35) >>> 0;
  }
  const mixed = ((h1 ^ (h2 >>> 13)) >>> 0) % 100000;
  return mixed;
}

/**
 * Builds a canonical symmetric pair seed regardless of user order.
 */
export function buildPairSeed(userA: string, userB: string): string {
  const [first, second] = [userA.trim(), userB.trim()].sort((a, b) => a.localeCompare(b));
  return `obrol-e2e-v1::${first}::${second}`;
}

/**
 * Generates a deterministic 60-digit safety number split into 12 groups of 5 digits.
 */
export function generateSafetyNumberGroups(userA: string, userB: string): string[] {
  const seed = buildPairSeed(userA, userB);
  const groups: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    const num = hashChunk(seed, i + 1);
    groups.push(String(num).padStart(5, '0'));
  }
  return groups;
}

export function formatSafetyNumber(groups: string[]): string {
  return groups.join(' ');
}

/**
 * Generates a deterministic square QR-like verification matrix (21x21)
 * with authentic 3-corner finder patterns encoded from the safety number.
 */
export function generateSecurityQrMatrix(safetyCode: string, size = 21): boolean[][] {
  const matrix: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const placeFinder = (startR: number, startC: number) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const nr = startR + r;
        const nc = startC + c;
        if (nr < 0 || nc < 0 || nr >= size || nc >= size) continue;
        reserved[nr][nc] = true;
        if (r === -1 || r === 7 || c === -1 || c === 7) {
          matrix[nr][nc] = false;
        } else {
          const isOuter = r === 0 || r === 6 || c === 0 || c === 6;
          const isInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          matrix[nr][nc] = isOuter || isInner;
        }
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    reserved[6][i] = true;
    reserved[i][6] = true;
    matrix[6][i] = i % 2 === 0;
    matrix[i][6] = i % 2 === 0;
  }

  // Fill data cells deterministically from safetyCode
  let idx = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (reserved[r][c]) continue;
      const chunkVal = hashChunk(`${safetyCode}:${r}:${c}`, idx);
      matrix[r][c] = chunkVal % 2 === 0;
      idx += 1;
    }
  }

  return matrix;
}

export function isValidReportReason(value: unknown): value is ReportReasonKey {
  return REPORT_REASON_OPTIONS.some((opt) => opt.key === value);
}

export function validateUserReportInput(input: {
  targetUserId?: unknown;
  reason?: unknown;
  note?: unknown;
}): { ok: true; targetUserId: number; reason: ReportReasonKey; note: string } | { ok: false; error: string } {
  const targetUserId = Number(input.targetUserId);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return { ok: false, error: 'Target pengguna tidak valid.' };
  }
  const reasonRaw = typeof input.reason === 'string' ? input.reason.trim().toLowerCase() : '';
  if (!isValidReportReason(reasonRaw)) {
    return { ok: false, error: 'Pilih alasan laporan yang valid.' };
  }
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 600) : '';
  return { ok: true, targetUserId, reason: reasonRaw, note };
}

export function getReportReasonLabel(reason: string): string {
  return REPORT_REASON_OPTIONS.find((r) => r.key === reason)?.label ?? reason;
}
