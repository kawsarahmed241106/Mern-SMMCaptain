import { SiteSettings } from '../models/index.js';
import { badRequest } from '../utils/httpError.js';
import { cleanString, isAllowedHost, isHttpUrl, isPlainObject } from '../utils/validate.js';
import { digitsOnly } from '../utils/phone.js';

const SETTINGS_ID = 'site';

export const DEFAULT_SETTINGS = Object.freeze({
  brandName: 'SMMCaptain.xyz',
  topNote: 'বুস্ট করুন খুব সহজে',
  logoImage: '',
  heroTitle: 'এখন আপনার বিজনেসের জন্য বুস্ট বা অ্যাড রান করুন আপনি নিজেই।',
  heroDescription: 'পোস্ট বা ভিডিওর লিংক দিয়ে আপনি নিজেই এখন বুস্ট করতে পারবেন। আপনার পছন্দমতো কাস্টমার বেছে নিতে পারবেন। বাজেট, দিনের সংখ্যা এবং অন্যান্য সেটিংস নিজেই ঠিক করতে পারবেন। সবকিছু সেট করা হয়ে গেলে নিজেই বুস্টের অর্ডার সাবমিট করতে পারবেন।',
  orderGuideVideo: '',
  dollarRate: 150,
  invoiceMobileBankingNumber: '01648883782',
  exchangeRateNote: '— এক্সট্রা কোনো সার্ভিস চার্জ নেই।',
  profileUrl: 'https://www.facebook.com/',
  profileLabel: 'Facebook Profile — Demo Link',
  instructionVideo: 'https://youtu.be/O_YPBHqmFxQ?si=zcvCkVSxzFRAY7DM',
  supportWhatsapp: '8801300400618',
  supportWhatsappCommunityLink: 'https://chat.whatsapp.com/IdRgMpDssqZDy68i29Iq2H',
  supportCallNumber: '01300400618',
  noticeText: ''
});

// Settings only the admin dashboard needs; never sent to the public website.
const PRIVATE_KEYS = ['invoiceMobileBankingNumber'];

export async function ensureSettingsDocument() {
  await SiteSettings.updateOne(
    { _id: SETTINGS_ID },
    { $setOnInsert: { settings: { ...DEFAULT_SETTINGS }, updatedAt: new Date() } },
    { upsert: true }
  );
}

export async function getSettings() {
  const doc = await SiteSettings.findById(SETTINGS_ID).lean();
  return { ...DEFAULT_SETTINGS, ...(doc?.settings || {}) };
}

export async function getPublicSettings() {
  const settings = await getSettings();
  for (const key of PRIVATE_KEYS) delete settings[key];
  return settings;
}

/** Current ৳ per $1 rate; falls back to 150 when the saved value is unusable. */
export function resolveDollarRate(settings) {
  const value = String(settings?.dollarRate ?? '');
  const rate = /^\d+(\.\d{1,2})?$/.test(value) ? Number(value) : 150;
  return Math.max(rate || 150, 1);
}

const countWords = text => (text.trim() ? text.trim().split(/\s+/u).length : 0);

/** Validates the full admin settings form and returns the cleaned values. */
export function validateSettingsInput(input) {
  if (!isPlainObject(input)) throw badRequest('Settings must be an object.');
  const text = (key, max) => cleanString(input[key], max);
  const out = {
    brandName: text('brandName', 80),
    topNote: text('topNote', 140),
    logoImage: text('logoImage', 2000),
    heroTitle: text('heroTitle', 180),
    heroDescription: text('heroDescription', 400),
    orderGuideVideo: text('orderGuideVideo', 2000),
    exchangeRateNote: text('exchangeRateNote', 140),
    profileUrl: text('profileUrl', 2000),
    profileLabel: text('profileLabel', 120),
    instructionVideo: text('instructionVideo', 2000),
    invoiceMobileBankingNumber: text('invoiceMobileBankingNumber', 24),
    supportWhatsappCommunityLink: text('supportWhatsappCommunityLink', 2000),
    noticeText: typeof input.noticeText === 'string' ? input.noticeText.trim().slice(0, 6000) : ''
  };

  const rate = Number(input.dollarRate);
  if (!Number.isFinite(rate) || rate < 1 || rate > 100000) throw badRequest('Enter an exchange rate between 1 and 100000.');
  out.dollarRate = Math.round(rate * 100) / 100;

  out.supportWhatsapp = digitsOnly(input.supportWhatsapp);
  if (out.supportWhatsapp && (out.supportWhatsapp.length < 8 || out.supportWhatsapp.length > 15)) {
    throw badRequest('Enter an international WhatsApp support number with 8 to 15 digits.');
  }
  out.supportCallNumber = cleanString(input.supportCallNumber, 24).replace(/[^\d+]/g, '');
  if (out.supportCallNumber && !/^\+?\d{8,15}$/.test(out.supportCallNumber)) {
    throw badRequest('Enter a valid local or international call number with 8 to 15 digits.');
  }
  if (out.supportWhatsappCommunityLink && !isAllowedHost(out.supportWhatsappCommunityLink, ['chat.whatsapp.com'])) {
    throw badRequest('Enter a valid https://chat.whatsapp.com invitation link.');
  }
  for (const key of ['profileUrl', 'logoImage', 'instructionVideo', 'orderGuideVideo']) {
    if (out[key] && !isHttpUrl(out[key])) throw badRequest(`${key}: enter a valid URL starting with http:// or https://`);
  }
  if (out.orderGuideVideo && !isHttpUrl(out.orderGuideVideo, { httpsOnly: true })) {
    throw badRequest('Use a secure order guide video link starting with https://');
  }
  if (countWords(out.noticeText) > 500) throw badRequest('Notice text can contain at most 500 words.');
  if (out.invoiceMobileBankingNumber) {
    const digits = digitsOnly(out.invoiceMobileBankingNumber);
    if (digits.length < 8 || digits.length > 15) throw badRequest('Enter a mobile banking number with 8 to 15 digits.');
  }
  return out;
}

async function mergeAndSave(partial) {
  const current = await getSettings();
  const settings = { ...current, ...partial };
  await SiteSettings.updateOne(
    { _id: SETTINGS_ID },
    { $set: { settings, updatedAt: new Date() } },
    { upsert: true }
  );
  return settings;
}

export async function saveSettings(input) {
  return mergeAndSave(validateSettingsInput(input));
}

/** Saves the invoice tool's defaults without touching other settings. Service invoices send no dollar rate, so it stays as it is. */
export async function saveInvoiceDefaults({ dollarRate, invoiceMobileBankingNumber }) {
  const changes = {};
  if (dollarRate !== undefined) {
    const rate = Number(dollarRate);
    if (!Number.isFinite(rate) || rate < 1 || rate > 100000) throw badRequest('Enter a dollar rate between 1 and 100000.');
    changes.dollarRate = Math.round(rate * 100) / 100;
  }
  const number = cleanString(invoiceMobileBankingNumber, 24);
  const digits = digitsOnly(number);
  if (digits.length < 8 || digits.length > 15) throw badRequest('Enter a mobile banking number with 8 to 15 digits.');
  return mergeAndSave({ ...changes, invoiceMobileBankingNumber: number });
}
