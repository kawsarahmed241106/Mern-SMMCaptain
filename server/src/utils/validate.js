// Small input-shaping helpers shared by the services.

export const isPlainObject = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;

/** Trimmed string clipped to maxLength; non-strings become ''. */
export const cleanString = (value, maxLength = 500) =>
  typeof value === 'string' ? value.trim().slice(0, maxLength) : '';

export const isMoneyString = value => /^\d+(\.\d{1,2})?$/.test(String(value ?? ''));
export const isWholeDays = value => /^\d{1,3}$/.test(String(value ?? ''));

export function isHttpUrl(value, { httpsOnly = false } = {}) {
  try {
    const url = new URL(value);
    return httpsOnly ? url.protocol === 'https:' : ['http:', 'https:'].includes(url.protocol);
  } catch {
    return false;
  }
}

export function isAllowedHost(value, hosts) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && hosts.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

export function isFacebookVideoLink(value) {
  if (!value || value.length > 2000) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && (host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.watch');
  } catch {
    return false;
  }
}

export const round2 = value => Math.round(Number(value) * 100) / 100;
