import { Order } from '../models/index.js';
import { badRequest } from '../utils/httpError.js';
import { DAY_MS, HOUR_MS, parseDhakaLocal } from '../utils/time.js';
import { campaignPeriods } from '../utils/campaign.js';
import { round2 } from '../utils/validate.js';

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
 * The Dhaka days on which an order spends: one daily budget per campaign day of each period, starting
 * on the day the period began, so the days add up to its budget. A campaign that ended early counts
 * only the 24-hour campaign days that had begun by then. Pending orders have spent nothing.
 */
function spendPeriods(order) {
  if (!order.processingStartedAt || order.status === 'pending') return [];
  let dayBefore = 0; // campaign days in earlier periods
  return (campaignPeriods(order) ?? []).map(({ startsAt, days, runDays, dailyUsd }) => {
    const first = dayOf(startsAt);
    const period = { first, last: first + runDays - 1, dailyUsd, dayBefore, plannedEnd: dayBefore + days };
    dayBefore += runDays;
    return period;
  });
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
    processingStartedAt: { $lt: dayStart(today + 1) },
    // Renewed campaigns can run longer than one period, so they are always checked.
    $or: [{ processingStartedAt: { $gte: dayStart(earliest - MAX_CAMPAIGN_DAYS) } }, { 'renewals.0': { $exists: true } }]
  })
    .select('orderNumber status processingStartedAt completedAt statusChangedAt renewals details.days details.dailyBudgetUsd details.customerName')
    .sort({ processingStartedAt: -1 })
    .lean();

  const days = Array.from({ length: lastDay - firstDay + 1 }, (_, i) => ({ date: dayKey(firstDay + i), totalUsd: 0, orders: [] }));
  const summary = { todayUsd: 0, yesterdayUsd: 0, thisMonthUsd: 0 };
  for (const order of orders) {
    const periods = spendPeriods(order);
    const totalDays = periods.at(-1)?.plannedEnd;
    for (const { first, last, dailyUsd, dayBefore } of periods) {
      const daysWithin = (start, end) => Math.max(0, Math.min(last, end) - Math.max(first, start) + 1);
      summary.todayUsd += dailyUsd * daysWithin(today, today);
      summary.yesterdayUsd += dailyUsd * daysWithin(today - 1, today - 1);
      summary.thisMonthUsd += dailyUsd * daysWithin(monthStart, today);
      for (let day = Math.max(first, firstDay); day <= Math.min(last, lastDay); day += 1) {
        const entry = days[day - firstDay];
        entry.totalUsd += dailyUsd;
        const id = String(order._id);
        const listed = entry.orders.find(item => item.id === id);
        if (listed) {
          // Ended and renewed on the same day: one line with both amounts.
          listed.spendUsd = round2(listed.spendUsd + dailyUsd);
          listed.day = dayBefore + day - first + 1;
          continue;
        }
        entry.orders.push({
          id,
          orderNumber: order.orderNumber,
          customerName: order.details.customerName || '',
          status: order.status,
          day: dayBefore + day - first + 1,
          days: totalDays,
          spendUsd: dailyUsd
        });
      }
    }
  }
  for (const entry of days) entry.totalUsd = round2(entry.totalUsd);
  for (const key of Object.keys(summary)) summary[key] = round2(summary[key]);
  return { today: dayKey(today), summary, totalUsd: round2(days.reduce((sum, entry) => sum + entry.totalUsd, 0)), days };
}
