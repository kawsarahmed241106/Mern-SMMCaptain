import { Order } from '../models/index.js';
import { badRequest } from '../utils/httpError.js';
import { DAY_MS, HOUR_MS, parseDhakaLocal } from '../utils/time.js';
import { isMoneyString, isWholeDays, round2 } from '../utils/validate.js';

const DHAKA_OFFSET_MS = 6 * HOUR_MS;
const MAX_CAMPAIGN_DAYS = 365;
const MAX_RANGE_DAYS = 92;
const DEFAULT_RANGE_DAYS = 7;

// Dhaka calendar days are handled as whole numbers, so ranges are plain arithmetic.
const dayOf = time => Math.floor((new Date(time).getTime() + DHAKA_OFFSET_MS) / DAY_MS);
const dayStart = day => new Date(day * DAY_MS - DHAKA_OFFSET_MS);
const dayKey = day => new Date(day * DAY_MS).toISOString().slice(0, 10);

function parseDay(value) {
  const date = parseDhakaLocal(`${value}T00:00`);
  // The key check refuses dates that roll over, such as 2026-02-31.
  if (!date || dayKey(dayOf(date)) !== value) throw badRequest('Enter dates as YYYY-MM-DD.');
  return dayOf(date);
}

/**
 * The Dhaka days on which an order spends its daily budget: one per campaign day, starting on the
 * day processing began, so the days add up to daily budget × duration. A campaign that ended early
 * counts only the 24-hour campaign days that had begun by then. Pending orders have spent nothing.
 */
export function spendDays(order) {
  if (!order.processingStartedAt || order.status === 'pending') return null;
  const { days, dailyBudgetUsd } = order.details ?? {};
  if (!isMoneyString(dailyBudgetUsd) || !isWholeDays(days)) return null;
  let count = Math.min(Number(days), MAX_CAMPAIGN_DAYS);
  if (order.status !== 'processing') {
    const endedAt = order.status === 'completed' ? order.completedAt : order.statusChangedAt;
    if (endedAt) {
      const ran = new Date(endedAt).getTime() - new Date(order.processingStartedAt).getTime();
      count = Math.min(count, Math.max(0, Math.ceil(ran / DAY_MS)));
    }
  }
  if (count < 1) return null;
  const first = dayOf(order.processingStartedAt);
  return { first, last: first + count - 1, dailyUsd: Number(dailyBudgetUsd) };
}

/** Boost spend (USD) per Dhaka day: `from`–`to` (YYYY-MM-DD), or the last `count` days up to `to` (default 7, today). */
export async function boostSpend({ from, to, count } = {}, now = Date.now()) {
  const today = dayOf(now);
  const lastDay = Math.min(to ? parseDay(to) : today, today);
  const length = count === undefined ? DEFAULT_RANGE_DAYS : Number(count);
  if (!Number.isInteger(length) || length < 1) throw badRequest('Choose a valid number of days.');
  const firstDay = from ? parseDay(from) : lastDay - length + 1;
  if (firstDay > lastDay) throw badRequest('The start date must not be after the end date or in the future.');
  if (lastDay - firstDay >= MAX_RANGE_DAYS) throw badRequest(`Choose at most ${MAX_RANGE_DAYS} days.`);

  const monthStart = today - new Date(today * DAY_MS).getUTCDate() + 1;
  const earliest = Math.min(firstDay, monthStart, today - 1);
  const orders = await Order.find({
    paymentStatus: 'paid',
    status: { $ne: 'pending' },
    processingStartedAt: { $gte: dayStart(earliest - MAX_CAMPAIGN_DAYS), $lt: dayStart(today + 1) }
  })
    .select('orderNumber status processingStartedAt completedAt statusChangedAt details.days details.dailyBudgetUsd details.customerName')
    .sort({ processingStartedAt: -1 })
    .lean();

  const days = Array.from({ length: lastDay - firstDay + 1 }, (_, i) => ({ date: dayKey(firstDay + i), totalUsd: 0, orders: [] }));
  const summary = { todayUsd: 0, yesterdayUsd: 0, thisMonthUsd: 0 };
  for (const order of orders) {
    const spend = spendDays(order);
    if (!spend) continue;
    const { first, last, dailyUsd } = spend;
    const daysWithin = (start, end) => Math.max(0, Math.min(last, end) - Math.max(first, start) + 1);
    summary.todayUsd += dailyUsd * daysWithin(today, today);
    summary.yesterdayUsd += dailyUsd * daysWithin(today - 1, today - 1);
    summary.thisMonthUsd += dailyUsd * daysWithin(monthStart, today);
    for (let day = Math.max(first, firstDay); day <= Math.min(last, lastDay); day += 1) {
      const entry = days[day - firstDay];
      entry.totalUsd += dailyUsd;
      entry.orders.push({
        id: String(order._id),
        orderNumber: order.orderNumber,
        customerName: order.details.customerName || '',
        status: order.status,
        day: day - first + 1,
        days: Number(order.details.days),
        spendUsd: dailyUsd
      });
    }
  }
  for (const entry of days) entry.totalUsd = round2(entry.totalUsd);
  for (const key of Object.keys(summary)) summary[key] = round2(summary[key]);
  return { today: dayKey(today), summary, totalUsd: round2(days.reduce((sum, entry) => sum + entry.totalUsd, 0)), days };
}
