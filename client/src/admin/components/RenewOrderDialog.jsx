import { useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { formatBdt, formatUsd, periodText } from '../format.js';
import { Dialog } from './Dialog.jsx';

function RenewOrderForm({ order, onRenewed, onCancel }) {
  const { request } = useAuth();
  const { periods, totalUsd, totalDays } = order.campaign;
  const currentRate = periods.at(-1).dailyUsd;
  const [mode, setMode] = useState('same');
  const [days, setDays] = useState('');
  const [rate, setRate] = useState('');
  const [profit, setProfit] = useState(String(order.renewals.at(-1)?.profitPerUsd ?? order.profitPerUsd ?? ''));
  // Left empty, a renewal uses the order's own rate, if it has one.
  const profitRate = profit === '' ? order.profitPerUsd : Number(profit);
  const [notify, setNotify] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const added = { days: Number(days) || 0, dailyUsd: mode === 'new' ? Number(rate) || 0 : currentRate };
  added.totalUsd = added.days * added.dailyUsd;
  const ready = added.days > 0 && added.dailyUsd > 0;

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const { order: updated } = await request(`/admin/orders/${order.id}/renew`, {
        method: 'POST',
        body: { days: Number(days), dailyBudgetUsd: mode === 'new' ? rate : undefined, profitPerUsd: profit, renewalCount: order.renewals.length, notify }
      });
      onRenewed(updated);
    } catch (renewError) {
      setError(renewError.message || 'Could not renew this order.');
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <h2 id="renewOrderTitle">Renew {order.orderNumber}</h2>
      <p className="edit-order-copy">
        {order.status === 'completed'
          ? 'This order is completed. The new days start now and it moves back to Processing.'
          : 'The new days start when the current ones finish.'}
      </p>
      <fieldset className="renew-modes">
        <legend>Daily rate</legend>
        {[['same', `Same rate (${formatUsd(currentRate)} per day)`], ['new', 'New rate']].map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="renewMode" checked={mode === value} onChange={() => setMode(value)} />
            {label}
          </label>
        ))}
      </fieldset>
      <label htmlFor="renewDays">Days to add *</label>
      <input id="renewDays" type="number" min="1" max="365" step="1" required data-autofocus value={days} onChange={e => setDays(e.target.value)} />
      {mode === 'new' && (
        <>
          <label htmlFor="renewRate">New daily rate (USD) *</label>
          <input id="renewRate" type="number" min={order.details?.source === 'admin_offline' ? 0.01 : 2} max="1000" step="0.01" required value={rate} onChange={e => setRate(e.target.value)} />
        </>
      )}
      <label htmlFor="renewProfit">Profit per dollar (৳) <span>(optional)</span></label>
      <input id="renewProfit" type="number" min="0" max="1000" step="0.01" placeholder={order.profitPerUsd == null ? 'e.g. 10' : `Same as the order (${formatBdt(order.profitPerUsd)})`} value={profit} onChange={e => setProfit(e.target.value)} />
      <dl className="renew-summary" aria-live="polite">
        {periods.map((period, index) => (
          <div key={index}><dt>{index ? `Renewal ${index}` : 'Previous ad'}: {periodText(period)}</dt><dd>{formatUsd(period.totalUsd)}</dd></div>
        ))}
        <div className="is-new"><dt>New renewal{ready ? `: ${periodText(added)}` : ''}</dt><dd>{ready ? formatUsd(added.totalUsd) : '—'}</dd></div>
        <div className="is-total"><dt>Total ({totalDays + added.days} days)</dt><dd>{formatUsd(totalUsd + added.totalUsd)}</dd></div>
        {ready && profitRate != null && <div><dt>Profit from this renewal</dt><dd>{formatBdt(added.totalUsd * profitRate)}</dd></div>}
      </dl>
      <label className="renew-notify"><input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} />Send the renewal message on WhatsApp</label>
      {error && <p className="edit-order-error" role="alert">{error}</p>}
      <div className="offline-order-actions">
        <button className="button ghost" type="button" onClick={onCancel}>Cancel</button>
        <button className="button primary" type="submit" disabled={saving}>{saving ? 'Renewing…' : 'Renew order'}</button>
      </div>
    </form>
  );
}

export function RenewOrderDialog({ order, onClose, onRenewed }) {
  return (
    <Dialog open={Boolean(order)} onClose={onClose} className="edit-order-dialog" labelledBy="renewOrderTitle">
      {order && <RenewOrderForm order={order} onRenewed={onRenewed} onCancel={onClose} />}
    </Dialog>
  );
}
