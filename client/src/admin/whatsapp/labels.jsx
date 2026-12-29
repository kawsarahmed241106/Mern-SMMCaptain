export const PROVIDER_LABELS = { green_api: 'Green API', meta_cloud: 'Meta Cloud API' };

export const TYPE_LABELS = {
  order_confirmation: 'Order confirmation',
  order_processing: 'Processing',
  order_completed: 'Completed',
  order_partial: 'Partial',
  order_cancelled: 'Cancelled',
  order_renewed: 'Renewed',
  expiry_reminder: 'Expiry reminder',
  custom: 'Custom',
  test: 'Template test'
};

export const STATUS_LABELS = {
  pending: 'Pending',
  scheduled: 'Scheduled',
  processing: 'Processing',
  sent: 'Sent',
  delivered: 'Delivered',
  failed: 'Failed',
  cancelled: 'Cancelled'
};

export function StatusBadge({ status }) {
  return <span className={`wa-badge ${status}`}>{STATUS_LABELS[status] || status}</span>;
}

/** "2026-12-11" and "10:30" for Dhaka date/time inputs. */
export function dhakaParts(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(date)).map(part => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
