import { Fragment, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { formatDate } from '../format.js';
import { PROVIDER_LABELS, STATUS_LABELS, StatusBadge, TYPE_LABELS } from './labels.jsx';

const EMPTY_FILTERS = { from: '', to: '', type: '', status: '', provider: '', orderId: '', phone: '' };
const when = value => (value ? formatDate(value).replace(' (Bangladesh time)', '') : '—');

function Details({ message }) {
  return (
    <div className="wa-detail">
      <dl>
        <dt>Created</dt><dd>{when(message.createdAt)} by {message.createdBy}</dd>
        <dt>Scheduled</dt><dd>{when(message.scheduledAt)}</dd>
        <dt>Sent</dt><dd>{when(message.sentAt)}</dd>
        {message.deliveredAt && <><dt>Delivered</dt><dd>{when(message.deliveredAt)}</dd></>}
        {message.readAt && <><dt>Read</dt><dd>{when(message.readAt)}</dd></>}
        {message.cancelledAt && <><dt>Cancelled</dt><dd>{when(message.cancelledAt)}</dd></>}
        <dt>Attempts</dt><dd>{message.attemptCount}</dd>
        {message.providerMessageId && <><dt>Provider message ID</dt><dd>{message.providerMessageId}</dd></>}
        {message.error && <><dt>Error / note</dt><dd style={{ color: '#b3261e' }}>{message.error}</dd></>}
      </dl>
      <pre>{message.body}</pre>
      {message.apiResponse && <pre>{JSON.stringify(message.apiResponse, null, 2)}</pre>}
    </div>
  );
}

export function LogsTab({ initialOrderId = '' }) {
  const { request } = useAuth();
  const [filters, setFilters] = useState({ ...EMPTY_FILTERS, orderId: initialOrderId });
  const [applied, setApplied] = useState({ ...EMPTY_FILTERS, orderId: initialOrderId });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams(Object.entries({ ...applied, page, limit: 50 }).filter(([, v]) => v !== ''));
    try {
      setData(await request(`/admin/whatsapp/messages?${params}`));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [request, applied, page]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);

  const set = name => event => setFilters(current => ({ ...current, [name]: event.target.value }));

  async function act(message, action) {
    if (action === 'cancel' && !window.confirm('Cancel this message?')) return;
    if (action === 'retry' && !window.confirm('Send this message again? If it may already have arrived, the customer could get it twice.')) return;
    try {
      await request(`/admin/whatsapp/messages/${message.id}/${action}`, { method: 'POST' });
      load();
    } catch (err) {
      window.alert(err.message);
    }
  }

  return (
    <section className="panel">
      <form className="wa-filters" onSubmit={event => { event.preventDefault(); setPage(1); setApplied(filters); }}>
        <label>From<input type="date" value={filters.from} onChange={set('from')} /></label>
        <label>To<input type="date" value={filters.to} onChange={set('to')} /></label>
        <label>Type<select value={filters.type} onChange={set('type')}><option value="">All</option>
          {Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Status<select value={filters.status} onChange={set('status')}><option value="">All</option>
          {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Provider<select value={filters.provider} onChange={set('provider')}><option value="">All</option>
          {Object.entries(PROVIDER_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Order ID<input value={filters.orderId} onChange={set('orderId')} placeholder="SC-…" /></label>
        <label>WhatsApp number<input value={filters.phone} onChange={set('phone')} placeholder="01…" /></label>
        <label>&nbsp;<span style={{ display: 'flex', gap: 6 }}>
          <button className="button primary" type="submit" style={{ padding: '8px 12px' }}>Filter</button>
          <button className="button ghost" type="button" style={{ padding: '8px 12px' }}
            onClick={() => { setFilters(EMPTY_FILTERS); setApplied(EMPTY_FILTERS); setPage(1); }}>Clear</button>
        </span></label>
      </form>

      {error && <p className="wa-result is-error">{error}</p>}
      {!data && !error && <p className="wa-empty">Loading message log…</p>}
      {data && (
        <>
          <div className="wa-log-wrap">
            <table className="wa-log">
              <thead>
                <tr><th>Created</th><th>Customer</th><th>WhatsApp</th><th>Order</th><th>Type</th><th>Message</th><th>Provider</th><th>Scheduled</th><th>Sent</th><th>Status</th><th /></tr>
              </thead>
              <tbody>
                {data.messages.length === 0 && <tr><td colSpan={11} className="wa-empty">No messages match these filters.</td></tr>}
                {data.messages.map(message => (
                  <Fragment key={message.id}>
                    <tr className={open === message.id ? 'is-open' : ''}>
                      <td>{when(message.createdAt)}</td>
                      <td>{message.customerName || '—'}</td>
                      <td>+{message.phone}</td>
                      <td>{message.orderNumber || '—'}</td>
                      <td>{TYPE_LABELS[message.type] || message.type}</td>
                      <td className="wa-preview" title={message.body}>{message.title ? `${message.title}: ` : ''}{message.body}</td>
                      <td>{PROVIDER_LABELS[message.provider] || '—'}</td>
                      <td>{when(message.scheduledAt)}</td>
                      <td>{when(message.sentAt)}</td>
                      <td><StatusBadge status={message.status} />{message.error && message.status !== 'sent' && <div style={{ color: '#b3261e', marginTop: 4, maxWidth: 220 }}>{message.error}</div>}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button type="button" className="linkish" onClick={() => setOpen(open === message.id ? null : message.id)}>{open === message.id ? 'Hide' : 'Details'}</button>
                        {message.status === 'failed' && <> · <button type="button" className="linkish" onClick={() => act(message, 'retry')}>Retry</button></>}
                        {['scheduled', 'pending'].includes(message.status) && <> · <button type="button" className="linkish" onClick={() => act(message, 'cancel')}>Cancel</button></>}
                      </td>
                    </tr>
                    {open === message.id && <tr className="is-open"><td colSpan={11}><Details message={message} /></td></tr>}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <div className="wa-pager">
            <span>{data.total} message{data.total === 1 ? '' : 's'} · page {data.page} of {data.pages}</span>
            <span style={{ display: 'flex', gap: 6 }}>
              <button className="button ghost" type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
              <button className="button ghost" type="button" disabled={page >= data.pages} onClick={() => setPage(p => p + 1)}>Next</button>
            </span>
          </div>
        </>
      )}
    </section>
  );
}
