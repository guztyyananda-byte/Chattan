export const ADMIN_PIN_MIN_LENGTH = 6;
export const ADMIN_PIN_MAX_LENGTH = 12;

export type AdminPinValidationResult =
  | { ok: true; pin: string }
  | { ok: false; error: string };

function isSequentialDigits(pin: string): boolean {
  let asc = true;
  let desc = true;
  for (let i = 1; i < pin.length; i += 1) {
    const prev = pin.charCodeAt(i - 1);
    const curr = pin.charCodeAt(i);
    if (curr !== prev + 1) asc = false;
    if (curr !== prev - 1) desc = false;
  }
  return asc || desc;
}

export function validateNewAdminPin(
  rawPin: string,
  confirmPin?: string,
  isEn = false,
): AdminPinValidationResult {
  const pin = rawPin.trim();
  if (!/^\d+$/.test(pin)) {
    return {
      ok: false,
      error: isEn
        ? 'Admin PIN must contain digits only (0–9).'
        : 'PIN Admin hanya boleh berisi angka (0–9).',
    };
  }
  if (pin.length < ADMIN_PIN_MIN_LENGTH || pin.length > ADMIN_PIN_MAX_LENGTH) {
    return {
      ok: false,
      error: isEn
        ? `Admin PIN must be ${ADMIN_PIN_MIN_LENGTH}–${ADMIN_PIN_MAX_LENGTH} digits.`
        : `PIN Admin harus terdiri dari ${ADMIN_PIN_MIN_LENGTH}–${ADMIN_PIN_MAX_LENGTH} digit angka.`,
    };
  }
  if (/^(\d)\1+$/.test(pin)) {
    return {
      ok: false,
      error: isEn
        ? 'PIN cannot repeat the same digit (e.g. 000000).'
        : 'PIN tidak boleh mengulang angka yang sama (mis. 000000).',
    };
  }
  if (isSequentialDigits(pin)) {
    return {
      ok: false,
      error: isEn
        ? 'PIN cannot be a simple sequence (e.g. 123456 or 654321).'
        : 'PIN tidak boleh berupa urutan angka sederhana (mis. 123456 atau 654321).',
    };
  }
  if (confirmPin !== undefined && confirmPin.trim() !== pin) {
    return {
      ok: false,
      error: isEn
        ? 'New PIN confirmation does not match.'
        : 'Konfirmasi PIN baru tidak cocok.',
    };
  }
  return { ok: true, pin };
}

export function validateLoginPinInput(rawPin: string): { ok: true; pin: string } | { ok: false; error: string } {
  const pin = typeof rawPin === 'string' ? rawPin.trim() : '';
  if (!pin || pin.length < 4 || pin.length > 64) {
    return { ok: false, error: 'Masukkan PIN Admin yang valid.' };
  }
  return { ok: true, pin };
}
