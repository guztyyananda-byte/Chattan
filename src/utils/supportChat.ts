export type SupportCategory = 'chat' | 'report_user' | 'account' | 'otp' | 'bug';

export interface SupportCategoryOption {
  key: SupportCategory;
  labelId: string;
  labelEn: string;
}

export const SUPPORT_CATEGORY_OPTIONS: SupportCategoryOption[] = [
  { key: 'chat', labelId: 'Chat Admin / Tanya', labelEn: 'Admin Chat / Question' },
  { key: 'report_user', labelId: 'Laporkan Pengguna', labelEn: 'Report User' },
  { key: 'account', labelId: 'Kendala Akun', labelEn: 'Account Issue' },
  { key: 'otp', labelId: 'OTP Tidak Masuk', labelEn: 'OTP Not Received' },
  { key: 'bug', labelId: 'Laporkan Bug', labelEn: 'Report Bug' },
];

const VALID_CATEGORIES = new Set<string>(SUPPORT_CATEGORY_OPTIONS.map((c) => c.key));
const THREAD_TOKEN_RE = /^[a-zA-Z0-9_-]{24,64}$/;

export function isValidSupportThreadToken(token: unknown): token is string {
  return typeof token === 'string' && THREAD_TOKEN_RE.test(token.trim());
}

export function getSupportCategoryLabel(category: string, isEn = false): string {
  const found = SUPPORT_CATEGORY_OPTIONS.find((c) => c.key === category);
  if (!found) return isEn ? 'Admin Chat' : 'Chat Admin';
  return isEn ? found.labelEn : found.labelId;
}

export interface ValidatedSupportInput {
  threadToken: string;
  senderName: string;
  contactInfo: string;
  category: SupportCategory;
  body: string;
}

export function validateSupportMessageInput(input: {
  threadToken?: unknown;
  senderName?: unknown;
  contactInfo?: unknown;
  category?: unknown;
  body?: unknown;
}): { ok: true; data: ValidatedSupportInput } | { ok: false; error: string } {
  if (!isValidSupportThreadToken(input.threadToken)) {
    return { ok: false, error: 'Token sesi chat admin tidak valid.' };
  }
  const rawBody = typeof input.body === 'string' ? input.body.trim() : '';
  if (!rawBody) {
    return { ok: false, error: 'Tulis pesan atau detail laporan terlebih dahulu.' };
  }
  if (rawBody.length > 1000) {
    return { ok: false, error: 'Pesan maksimal 1000 karakter.' };
  }

  const rawName = typeof input.senderName === 'string' ? input.senderName.trim() : '';
  const senderName = (rawName || 'Pengunjung').slice(0, 60);

  const rawContact = typeof input.contactInfo === 'string' ? input.contactInfo.trim() : '';
  const contactInfo = rawContact.slice(0, 100);

  const rawCat = typeof input.category === 'string' ? input.category.trim() : 'chat';
  const category: SupportCategory = VALID_CATEGORIES.has(rawCat)
    ? (rawCat as SupportCategory)
    : 'chat';

  return {
    ok: true,
    data: {
      threadToken: input.threadToken.trim(),
      senderName,
      contactInfo,
      category,
      body: rawBody,
    },
  };
}
