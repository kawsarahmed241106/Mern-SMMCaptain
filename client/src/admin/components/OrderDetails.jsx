const displayValue = value => {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.length ? value.join(', ') : '';
  return String(value);
};

const usd = value => `$${Number(value).toLocaleString('en-US')}`;

const OFFLINE_SECTIONS = [
  ['Offline order details', [
    ['customerName', 'Customer name'],
    ['orderDescription', 'Order details'],
    ['postLink', 'Facebook video link'],
    ['days', 'Duration', value => `${value} days`],
    ['dailyBudgetUsd', 'Daily boost budget', value => `$${Number(value).toFixed(2)} USD`],
    ['totalBudgetUsd', 'Total ad budget', value => `$${Number(value).toFixed(2)} USD`],
    ['paymentMethodLabel', 'Payment']
  ]]
];

// Same order as sections 1–4 of the public order form.
const ONLINE_SECTIONS = [
  ['1. Post information', [
    ['platform', 'Platform'],
    ['postLink', 'Post / video link'],
    ['accessConfirmed', 'Page access confirmed']
  ]],
  ['2. Campaign goal', [
    ['goalLabel', 'Goal'],
    ['messageChannels', 'Message channels'],
    ['adWhatsapp', 'WhatsApp destination'],
    ['messageTemplate', 'Message template'],
    ['customMessage', 'Custom message'],
    ['leadType', 'Lead collection method'],
    ['leadOffer', 'Lead information requested'],
    ['salesUrl', 'Product / sales link'],
    ['destinationUrl', 'Destination link']
  ]],
  ['3. Audience', [
    ['country', 'Country'],
    ['district', 'District'],
    ['upazila', 'Upazila'],
    ['location', 'Area / city'],
    ['radiusKm', 'Target radius', value => `${value} km`],
    ['gender', 'Gender'],
    ['ageMin', 'Age range', (_value, data) => (data.ageMin != null || data.ageMax != null ? `${data.ageMin ?? '—'}–${data.ageMax ?? '—'}` : '')],
    ['interests', 'Interests']
  ]],
  ['4. Schedule and budget', [
    ['days', 'Duration', value => `${value} days`],
    ['schedule', 'Schedule'],
    ['scheduleStart', 'Start time'],
    ['scheduleEnd', 'End time'],
    ['dailyBudgetUsd', 'Daily budget', usd],
    ['dollarRate', 'Exchange rate', value => `৳${Number(value).toLocaleString('en-US')} / $1`],
    ['totalBudgetUsd', 'Total budget (USD)', usd],
    ['totalBudgetBdt', 'Total budget (BDT)', value => `৳${Number(value).toLocaleString('en-US')}`]
  ]],
  ['Confirmation', [['termsAccepted', 'Terms accepted']]]
];

// On a renewed order these describe the ad before its renewals.
const ORIGINAL_ONLY = ['days', 'dailyBudgetUsd', 'totalBudgetUsd', 'totalBudgetBdt'];

function DetailSection({ title, details, fields, renewed }) {
  const rows = fields
    .map(([key, label, formatter]) => {
      const raw = details[key];
      if ((raw === null || raw === undefined || raw === '') && key !== 'ageMin') return null;
      const value = formatter ? formatter(raw, details) : displayValue(raw);
      return value ? { label: renewed && ORIGINAL_ONLY.includes(key) ? `${label} (before renewal)` : label, value } : null;
    })
    .filter(Boolean);
  if (!rows.length) return null;
  return (
    <section className="order-detail-section">
      <h3>{title}</h3>
      <dl className="order-detail-grid">
        {rows.map(({ label, value }) => (
          <div key={label} style={{ display: 'contents' }}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
    </section>
  );
}

export function OrderDetails({ details = {}, renewed = false }) {
  const sections = details.source === 'admin_offline' ? OFFLINE_SECTIONS : ONLINE_SECTIONS;
  const rendered = sections.map(([title, fields]) => <DetailSection key={title} title={title} details={details} fields={fields} renewed={renewed} />);
  const hasContent = sections.some(([, fields]) => fields.some(([key]) => details[key] !== undefined && details[key] !== null && details[key] !== ''));
  return (
    <div className="order-details-content">
      {rendered}
      {!hasContent && <p className="muted">No campaign details were saved.</p>}
    </div>
  );
}
