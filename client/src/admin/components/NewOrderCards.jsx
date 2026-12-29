import { useEffect, useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { formatBdt, formatUsd } from '../format.js';
import { Icon } from './icons.jsx';

const countText = ({ orders, renewals }) => {
  const parts = [];
  if (orders) parts.push(`${orders} order${orders === 1 ? '' : 's'}`);
  if (renewals) parts.push(`${renewals} renewal${renewals === 1 ? '' : 's'}`);
  return parts.join(' · ');
};

/** What each group of cards shows; `read` picks its figures from a period's totals. */
const KINDS = {
  orders: { label: 'New orders', icon: 'dollar', empty: 'No new orders', read: total => ({ ...total, amount: formatUsd(total.totalUsd) }) },
  profit: { label: 'Profit', icon: 'report', empty: 'No profit yet', read: ({ profit }) => ({ ...profit, amount: formatBdt(profit.totalBdt) }) }
};

function Card({ kind, label, total, children, note }) {
  const shown = total && kind.read(total);
  return (
    <div className="dash-card dash-stat">
      <div className="dash-stat-top">{children || <span>{label}</span>}<Icon name={kind.icon} size={20} /></div>
      <strong className="dash-stat-value">{shown ? shown.amount : '—'}</strong>
      <p className="dash-stat-note">{note || (shown ? countText(shown) || kind.empty : 'Loading…')}</p>
    </div>
  );
}

/** Dollars or profit of new orders (and renewals): fixed periods plus any one date. */
export function NewOrderCards({ totals, kind: kindName = 'orders' }) {
  const kind = KINDS[kindName];
  const { request } = useAuth();
  const [date, setDate] = useState('');
  const [picked, setPicked] = useState(null);
  const [error, setError] = useState('');

  // `totals` changes on every dashboard refresh, which also keeps the chosen date current.
  useEffect(() => {
    if (!date) return undefined;
    let current = true;
    request(`/admin/new-orders?date=${date}`)
      .then(result => { if (current) { setPicked(result); setError(''); } })
      .catch(err => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [request, date, totals]);

  const result = picked?.date === date ? picked : null;
  return (
    <div className="dash-grid dash-new-orders">
      <Card kind={kind} label={`${kind.label} today`} total={totals?.today} />
      <Card kind={kind} label={`${kind.label} yesterday`} total={totals?.yesterday} />
      <Card kind={kind} label={`${kind.label}, last 7 days`} total={totals?.last7Days} />
      <Card kind={kind} label={`${kind.label}, last 30 days`} total={totals?.last30Days} />
      <Card kind={kind} total={date ? result : null} note={error || (date ? '' : 'Choose a date to see its total')}>
        <label className="dash-date">{kind.label} on
          <input type="date" value={date} max={totals?.date} onChange={event => { setDate(event.target.value); setError(''); }} />
        </label>
      </Card>
    </div>
  );
}
