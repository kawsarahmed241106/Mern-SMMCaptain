// Formatting helpers for the admin dashboard (all times shown in Bangladesh time).
const dhakaDateTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' });

export const formatDate = value => `${dhakaDateTime.format(new Date(value))} (Bangladesh time)`;

export const formatUsd = value =>
  `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const formatBdt = value =>
  `৳${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const formatInvoiceNumber = value =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(value) || 0);

export const ORDER_STATUSES = [
  { value: 'pending', label: 'Pending' },
  { value: 'processing', label: 'Processing' },
  { value: 'completed', label: 'Completed' },
  { value: 'partial', label: 'Partial' },
  { value: 'cancelled', label: 'Cancelled' }
];

export const statusLabel = value => ORDER_STATUSES.find(item => item.value === value)?.label || 'Pending';
export const normaliseStatus = value => (ORDER_STATUSES.some(item => item.value === value) ? value : 'pending');

const plural = count => `${count} day${count === 1 ? '' : 's'}`;
/** "$5.00 × 5 days" for one campaign period (the original ad or a renewal). */
export const periodText = period => `${formatUsd(period.dailyUsd)} × ${plural(period.days)}`;

/** Processing balance: every period's budget minus one daily budget per full 24 hours it has run. */
export function getRemainingBalance(order, now = Date.now()) {
  if (order.status !== 'processing' || !order.campaign) return null;
  return order.campaign.periods.reduce((sum, { startsAt, runDays, dailyUsd }) => {
    const elapsed = Math.max(0, Math.floor((now - (startsAt ?? now)) / 86400000));
    return sum + dailyUsd * Math.max(0, runDays - elapsed);
  }, 0);
}
