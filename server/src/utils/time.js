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
