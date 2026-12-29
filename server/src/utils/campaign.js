// A campaign is its original period (details.days × details.dailyBudgetUsd) followed by one period
// per renewal. Everything that needs a duration, an end time or dollars works from these periods.
import { DAY_MS } from './time.js';
import { isMoneyString, isWholeDays, round2 } from './validate.js';

const toMs = value => (value ? new Date(value).getTime() : null);
const daysBegun = (from, until) => Math.max(0, Math.ceil((until - from) / DAY_MS));

/**
 * The campaign's periods in order, or null when the order has no valid duration and budget:
 *  - days × dailyUsd is the planned budget of the period
 *  - startsAt (ms) is null until processing starts
 *  - runDays is lower than days when the campaign ended before the period did
 */
export function campaignPeriods(order) {
  const { days, dailyBudgetUsd } = order.details ?? {};
  if (!isWholeDays(days) || Number(days) < 1 || Number(days) > 365 || !isMoneyString(dailyBudgetUsd)) return null;

  const periods = [{ days: Number(days), runDays: Number(days), dailyUsd: Number(dailyBudgetUsd), startsAt: toMs(order.processingStartedAt) }];
  const endAt = time => {
    for (const period of periods) {
      if (period.startsAt !== null) period.runDays = Math.min(period.runDays, daysBegun(period.startsAt, time));
    }
  };
  for (const renewal of order.renewals ?? []) {
    const previous = periods.at(-1);
    let startsAt = previous.startsAt === null ? null : previous.startsAt + previous.days * DAY_MS;
    if (renewal.restartedAt) {
      // Renewed after it had completed: earlier periods stopped then, and this one began at the renewal.
      endAt(toMs(renewal.previousEndedAt));
      startsAt = toMs(renewal.restartedAt);
    }
    periods.push({ days: renewal.days, runDays: renewal.days, dailyUsd: renewal.dailyBudgetUsd, startsAt });
  }
  if (['completed', 'partial', 'cancelled'].includes(order.status)) {
    const endedAt = toMs(order.status === 'completed' ? order.completedAt : order.statusChangedAt);
    if (endedAt !== null) endAt(endedAt);
  }
  return periods;
}

/** When the last period ends, or null before processing starts. */
export function campaignEnd(order) {
  const last = campaignPeriods(order)?.at(-1);
  return last && last.startsAt !== null ? new Date(last.startsAt + last.days * DAY_MS) : null;
}

/** Budget not yet used: each period drops by one daily budget per full 24 hours. */
export function remainingBudget(order, now = Date.now()) {
  return round2((campaignPeriods(order) ?? []).reduce((sum, { startsAt, runDays, dailyUsd }) => {
    const elapsed = Math.max(0, Math.floor((now - (startsAt ?? now)) / DAY_MS));
    return sum + dailyUsd * Math.max(0, runDays - elapsed);
  }, 0));
}

/** Totals sent to the admin panel with every order, or null without a valid duration and budget. */
export function campaignSummary(order) {
  const periods = campaignPeriods(order);
  if (!periods) return null;
  const renewals = order.renewals ?? [];
  const lastRestart = renewals.findLastIndex(renewal => renewal.restartedAt);
  const currentRun = periods.slice(lastRestart + 1).reduce((sum, period) => sum + period.days, 0);
  return {
    periods: periods.map(period => ({ ...period, totalUsd: round2(period.days * period.dailyUsd) })),
    totalDays: periods.reduce((sum, period) => sum + period.days, 0),
    totalUsd: round2(periods.reduce((sum, period) => sum + period.days * period.dailyUsd, 0)),
    // The expiry reminder goes out this long before the end.
    reminderHours: currentRun === 1 ? 6 : 24
  };
}
