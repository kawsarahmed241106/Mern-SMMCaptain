// Phone number helpers. Bangladesh (880) is the default country everywhere.

export const digitsOnly = value => String(value ?? '').replace(/\D/g, '');

/**
 * Normalises an admin-entered customer number to "+<country><number>".
 * Returns null when the result is not 8–15 digits.
 */
export function normalizeAdminPhone(input) {
  const raw = String(input ?? '').trim();
  let digits = digitsOnly(raw);
  if (raw.startsWith('00')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = `880${digits.slice(1)}`;
  else if (!digits.startsWith('880') && digits.length <= 10) digits = `880${digits}`;
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}

/** Digits a customer may type on the tracking page, normalised the same way orders are stored. */
export function normalizeSearchPhone(input) {
  const raw = String(input ?? '').trim();
  const digits = digitsOnly(raw);
  let normalized;
  if (raw.startsWith('+')) normalized = digits;
  else if (digits.startsWith('0')) normalized = `880${digits.slice(1)}`;
  else if (digits.startsWith('880')) normalized = digits;
  else if (digits.length <= 10) normalized = `880${digits}`;
  else normalized = digits;
  return /^\d{8,15}$/.test(normalized) ? normalized : null;
}

/** International digits used to send a WhatsApp message (0… local numbers become 880…). */
export const toWhatsappNumber = input => normalizeSearchPhone(input);
