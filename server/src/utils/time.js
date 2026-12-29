import { badRequest } from './httpError.js';

// Bangladesh time (Asia/Dhaka) is UTC+06:00 with no daylight saving.
export const DAY_MS = 24 * 60 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;
const DHAKA_OFFSET = '+06:00';

/** "YYYYMMDD" for the given instant in Dhaka. */
export function dhakaDateKey(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(date)
      .map(part => [part.type, part.value])
  );
  return `${parts.year}${parts.month}${parts.day}`;
}


/** Parses a Dhaka wall-clock "YYYY-MM-DDTHH:mm" (from a date + time input) into a Date, or null. */
export function parseDhakaLocal(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00${DHAKA_OFFSET}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

const dhakaDateFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'long', year: 'numeric' });
const dhakaTimeFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit', hour12: true });

/** "14 December 2026" in Dhaka, or '' for no date. */
export const formatDhakaDate = value => (value ? dhakaDateFormat.format(new Date(value)) : '');
/** "10:00 AM" in Dhaka, or '' for no date. */
export const formatDhakaTime = value => (value ? dhakaTimeFormat.format(new Date(value)) : '');
/** "14 December 2026, 10:00 AM" in Dhaka. */
export const formatDhakaDateTime = value => (value ? `${formatDhakaDate(value)}, ${formatDhakaTime(value)}` : '');

// Dhaka calendar days as whole numbers, so ranges of days are plain arithmetic.
const DHAKA_OFFSET_MS = 6 * HOUR_MS;
export const dayOf = time => Math.floor((new Date(time).getTime() + DHAKA_OFFSET_MS) / DAY_MS);
/** The instant a day starts in Dhaka. */
export const dayStart = day => new Date(day * DAY_MS - DHAKA_OFFSET_MS);
/** "YYYY-MM-DD" */
export const dayKey = day => new Date(day * DAY_MS).toISOString().slice(0, 10);

export function parseDay(value) {
  const date = parseDhakaLocal(`${value}T00:00`);
  // The key check refuses dates that roll over, such as 2026-02-31.
  if (!date || dayKey(dayOf(date)) !== value) throw badRequest('Enter dates as YYYY-MM-DD.');
  return dayOf(date);
}
