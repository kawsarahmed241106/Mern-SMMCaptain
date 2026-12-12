// Formatting helpers for the admin dashboard (all times shown in Bangladesh time).
const dhakaDateTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' });

export const formatDate = value => `${dhakaDateTime.format(new Date(value))} (Bangladesh time)`;

export const formatUsd = value =>
  `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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

/** Processing balance: total budget minus one daily budget per full 24 hours since processing started. */
export function getRemainingBalance(order, now = Date.now()) {
  const dailyBudget = Number(order.details?.dailyBudgetUsd);
  const days = Number(order.details?.days);
  const startedAt = order.processingStartedAt ? new Date(order.processingStartedAt).getTime() : now;
  if (order.status !== 'processing' || !Number.isFinite(dailyBudget) || dailyBudget < 0 ||
      !Number.isInteger(days) || days < 1 || !Number.isFinite(startedAt)) return null;
  const elapsedDays = Math.max(0, Math.floor((now - startedAt) / 86400000));
  return Math.max(0, dailyBudget * days - dailyBudget * Math.min(days, elapsedDays));
}
