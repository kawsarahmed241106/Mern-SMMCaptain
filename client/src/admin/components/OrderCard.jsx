import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../AuthContext.jsx';
import {
  formatBdt,
  formatDate,
  formatUsd,
  getRemainingBalance,
  normaliseStatus,
  ORDER_STATUSES,
  periodText,
  statusLabel
} from '../format.js';
import { OrderDetails } from './OrderDetails.jsx';

const dhakaDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'long', year: 'numeric' });
const dhakaTime = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit', hour12: true });

function remainingText(ms) {
  if (ms <= 0) return 'Due now — completing automatically';
  const minutes = Math.floor(ms / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  return [days && `${days}d`, (days || hours) && `${hours}h`, `${mins}m`].filter(Boolean).join(' ');
}

function OrderTimer({ order, now }) {
  const days = order.campaign?.totalDays;
  const items = [];
  if (order.processingStartedAt) items.push(['Order start', formatDate(order.processingStartedAt)]);
  if (days && order.processingStartedAt) items.push(['Duration', `${days} day${days === 1 ? '' : 's'}`]);
  if (order.status !== 'partial' && order.completionAt) {
    const at = new Date(order.completionAt);
    items.push(['Expected completion date', dhakaDate.format(at)]);
    items.push(['Expected completion time', `${dhakaTime.format(at)} (Bangladesh time)`]);
    if (order.status === 'processing') {
      items.push(['Remaining time', remainingText(at.getTime() - now)]);
      const reminder = new Date(at.getTime() - (order.campaign?.reminderHours ?? 24) * 3600000);
      items.push(['Expiry reminder', reminder.getTime() > now ? formatDate(reminder) : 'Sent or due now']);
    }
  }
  if (order.completedAt) items.push(['Completed', formatDate(order.completedAt)]);
  if (order.status === 'processing') {
    const remaining = getRemainingBalance(order, now);
    if (remaining !== null) items.push(['Remaining balance', formatUsd(remaining)]);
  }
  if (order.status === 'partial' && order.partialReason) items.push(['Partial reason', order.partialReason]);
  if (order.status === 'cancelled' && order.cancellationReason) items.push(['Cancellation reason', order.cancellationReason]);
  if (['partial', 'cancelled'].includes(order.status) && order.statusNote) items.push(['Additional info', order.statusNote]);
  if (!items.length) return null;
  return <div className="order-timer">{items.map(([label, value]) => <p key={label}>{`${label}: ${value}`}</p>)}</div>;
}

/** Previous ad + renewals = total, once an order has been renewed. */
function RenewalSummary({ campaign }) {
  return (
    <dl className="renew-summary">
      {campaign.periods.map((period, index) => (
        <div key={index}><dt>{index ? `Renewal ${index}` : 'Previous ad'}: {periodText(period)}</dt><dd>{formatUsd(period.totalUsd)}</dd></div>
      ))}
      <div className="is-total"><dt>Total ({campaign.totalDays} days)</dt><dd>{formatUsd(campaign.totalUsd)}</dd></div>
    </dl>
  );
}

const REASON_FORMS = {
  partial: {
    reasonLabel: 'Reason for partial completion *',
    placeholder: 'Explain why the order was only partially completed',
    button: 'Save Partial & send WhatsApp',
    reasonKey: 'partialReason'
  },
  cancelled: {
    reasonLabel: 'Cancellation reason *',
    placeholder: 'Explain why this order is being cancelled',
    button: 'Save cancellation & send WhatsApp',
    reasonKey: 'cancellationReason'
  }
};

export function OrderCard({ order, now, onOrderChange, onEdit, onDelete, onRenew }) {
  const { request } = useAuth();
  const status = normaliseStatus(order.status);
  const [selectValue, setSelectValue] = useState(status);
  const [reasons, setReasons] = useState({ partial: order.partialReason || '', cancelled: order.cancellationReason || '' });
  const [note, setNote] = useState(order.statusNote || '');
  const [profit, setProfit] = useState('');
  const [saveMessage, setSaveMessage] = useState({ text: '', error: false });
  const [busy, setBusy] = useState(false);
  const isOffline = order.details?.source === 'admin_offline' || order.paymentMethod === 'offline';
  const reasonForm = REASON_FORMS[selectValue];
  // Starting an order for the first time asks for its profit rate if it has none (every online order).
  // Orders that ran before profit was tracked are never asked.
  const needsProfit = order.profitPerUsd == null && !order.processingStartedAt;
  const askProfit = selectValue === 'processing' && status !== 'processing' && needsProfit;
  const canRenew = ['processing', 'completed'].includes(status) && order.campaign;

  async function saveStatus(nextStatus, extra = {}) {
    setBusy(true);
    setSaveMessage({ text: 'Saving…', error: false });
    try {
      const { order: updated } = await request(`/admin/orders/${order.id}/status`, { method: 'PATCH', body: { status: nextStatus, ...extra } });
      setSaveMessage({
        text: updated.status !== status ? 'Status saved. The WhatsApp message (if enabled) is queued.' : 'Saved.',
        error: false
      });
      onOrderChange(updated, { moved: true });
    } catch (error) {
      setSelectValue(status);
      setSaveMessage({ text: error.message || 'Could not save status.', error: true });
    } finally {
      setBusy(false);
    }
  }

  function handleSelect(event) {
    const next = event.target.value;
    setSelectValue(next);
    if (REASON_FORMS[next]) {
      setSaveMessage({ text: 'Enter the reason, then save.', error: false });
      return;
    }
    if (next === status) return;
    if (next === 'processing' && needsProfit) {
      setSaveMessage({ text: 'Add the profit per dollar if you want, then start processing.', error: false });
      return;
    }
    const warning = next === 'pending' && status === 'processing'
      ? 'Move this order back to Pending? Its timer and expiry reminder will be cleared.'
      : null;
    if (warning && !window.confirm(warning)) {
      setSelectValue(status);
      return;
    }
    saveStatus(next);
  }

  function startProcessing(event) {
    event.preventDefault();
    saveStatus('processing', { profitPerUsd: profit });
  }

  function saveWithReason() {
    const reason = reasons[selectValue].trim();
    if (!reason) {
      setSaveMessage({ text: 'Enter a reason.', error: true });
      return;
    }
    saveStatus(selectValue, { [reasonForm.reasonKey]: reason, statusNote: note.trim() });
  }

  return (
    <article className="order-card">
      <div className="order-head">
        <div className="order-heading-copy">
          <div className="order-title-row">
            <h2>{order.orderNumber}</h2>
            <span className={`order-type-badge ${isOffline ? 'order-type-offline' : 'order-type-online'}`}>{isOffline ? 'Offline' : 'Online'}</span>
          </div>
          <p className="order-date">{formatDate(order.createdAt)}</p>
        </div>
        <div className="order-head-actions">
          <span className={`order-status status-${status}`} aria-label={`Order status: ${statusLabel(status)}`}>{statusLabel(status)}</span>
          {canRenew && <button className="renew-order-button" type="button" onClick={() => onRenew(order)}>Ads Renew</button>}
          <button className="delete-order-button" type="button" onClick={() => onDelete(order)}>Delete order</button>
          <button className="edit-order-button" type="button" onClick={() => onEdit(order)}>Edit order</button>
        </div>
      </div>

      <OrderTimer order={order} now={now} />
      {order.renewals?.length > 0 && order.campaign && <RenewalSummary campaign={order.campaign} />}

      <div className="order-status-control">
        <label>Order status</label>
        <select aria-label={`Change status for ${order.orderNumber}`} value={selectValue} disabled={busy} onChange={handleSelect}>
          {ORDER_STATUSES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
        {askProfit && (
          <form className="status-reason-fields" onSubmit={startProcessing}>
            <label>Profit per dollar (৳) (optional)
              <input type="number" min="0" max="1000" step="0.01" autoFocus placeholder="e.g. 10" value={profit} onChange={e => setProfit(e.target.value)} />
            </label>
            {profit !== '' && order.campaign && <p>Total profit: <strong>{formatBdt(order.campaign.totalUsd * Number(profit))}</strong> on {formatUsd(order.campaign.totalUsd)}</p>}
            <div>
              <button className="button primary" type="submit" disabled={busy}>Start processing & send WhatsApp</button>
              <button className="button ghost" type="button" disabled={busy} onClick={() => { setSelectValue(status); setSaveMessage({ text: '', error: false }); }}>Cancel</button>
            </div>
          </form>
        )}
        {reasonForm && (
          <div className="status-reason-fields">
            <label>{reasonForm.reasonLabel}
              <textarea rows={3} maxLength={1000} placeholder={reasonForm.placeholder}
                value={reasons[selectValue]} onChange={e => setReasons(current => ({ ...current, [selectValue]: e.target.value }))} />
            </label>
            <label>Additional information (optional)
              <textarea rows={2} maxLength={1000} placeholder="e.g. refund details or next steps" value={note} onChange={e => setNote(e.target.value)} />
            </label>
            <div>
              <button className="button primary" type="button" disabled={busy} onClick={saveWithReason}>{reasonForm.button}</button>
            </div>
          </div>
        )}
        <span className={`status-save-message${saveMessage.error ? ' is-error' : ''}`} role="status">{saveMessage.text}</span>
      </div>

      <div className="order-contact">
        <p>{`Contact WhatsApp: ${order.customerPhone}`}</p>
        {order.adWhatsapp && <p>{`Message recipient WhatsApp: ${order.adWhatsapp}`}</p>}
        {order.campaignId && <p style={{ overflowWrap: 'anywhere' }}>{`Campaign ID: ${order.campaignId}`}</p>}
        {order.profitPerUsd != null && <p>{`Profit per dollar: ${formatBdt(order.profitPerUsd)}`}</p>}
        <Link className="order-wa-link" to={`/whatsapp?tab=logs&order=${encodeURIComponent(order.orderNumber)}`}>WhatsApp messages for this order →</Link>
      </div>

      <details>
        <summary>View campaign details</summary>
        <OrderDetails details={order.details ?? {}} renewed={order.renewals?.length > 0} />
      </details>
    </article>
  );
}
