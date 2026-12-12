import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { formatDate } from '../format.js';
import { dhakaParts, StatusBadge } from './labels.jsx';

const blankForm = () => ({ phone: '', title: '', message: '', date: dhakaParts().date, time: '' });

function ScheduledItem({ message, onChanged }) {
  const { request } = useAuth();
  const [editing, setEditing] = useState(false);
  const at = dhakaParts(message.scheduledAt);
  const [form, setForm] = useState({ phone: message.phone, title: message.title, message: message.body, date: at.date, time: at.time });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const editable = message.status === 'scheduled' && message.type === 'custom';

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await request(`/admin/whatsapp/messages/${message.id}`, {
        method: 'PATCH',
        body: { phone: form.phone, title: form.title, message: form.message, sendAtLocal: `${form.date}T${form.time}` }
      });
      setEditing(false);
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!window.confirm(`Cancel this message to +${message.phone}?`)) return;
    try {
      await request(`/admin/whatsapp/messages/${message.id}/cancel`, { method: 'POST' });
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  async function retry() {
    if (!window.confirm(`Send this message to +${message.phone} again?`)) return;
    try {
      await request(`/admin/whatsapp/messages/${message.id}/retry`, { method: 'POST' });
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  const set = name => event => setForm(current => ({ ...current, [name]: event.target.value }));

  return (
    <article className="wa-item">
      <div className="wa-item-top">
        <StatusBadge status={message.status} />
        <span>{message.sentAt ? `Sent ${formatDate(message.sentAt)}` : formatDate(message.scheduledAt)}</span>
        <span>+{message.phone}</span>
        {message.orderNumber && <span>{message.orderNumber}</span>}
        {message.title && <span>· {message.title}</span>}
      </div>
      {editing ? (
        <form className="wa-form" onSubmit={save}>
          <label>WhatsApp number<input type="tel" value={form.phone} onChange={set('phone')} required /></label>
          <label>Title<input value={form.title} onChange={set('title')} maxLength={120} /></label>
          <label>Date (Bangladesh)<input type="date" value={form.date} min={dhakaParts().date} onChange={set('date')} required /></label>
          <label>Time (Bangladesh)<input type="time" value={form.time} onChange={set('time')} required /></label>
          <label className="full">Message<textarea value={form.message} onChange={set('message')} maxLength={4000} required /></label>
          <div className="wa-item-actions full">
            <button className="button primary" type="submit" disabled={busy}>Save</button>
            <button className="button ghost" type="button" onClick={() => setEditing(false)}>Close</button>
          </div>
        </form>
      ) : (
        <p className="wa-item-body">{message.body}</p>
      )}
      {message.status === 'failed' && message.error && <p className="wa-result is-error">{message.error}</p>}
      {error && <p className="wa-result is-error" role="alert">{error}</p>}
      {!editing && (
        <div className="wa-item-actions">
          {editable && <button className="button ghost" type="button" onClick={() => setEditing(true)}>Edit</button>}
          {['scheduled', 'pending'].includes(message.status) && <button className="button ghost" type="button" onClick={cancel}>Cancel message</button>}
          {message.status === 'failed' && <button className="button ghost" type="button" onClick={retry}>Retry</button>}
        </div>
      )}
    </article>
  );
}

export function CustomMessagesTab() {
  const { request } = useAuth();
  const [form, setForm] = useState(blankForm);
  const [status, setStatus] = useState({ text: '', kind: '' });
  const [busy, setBusy] = useState(false);
  const [lists, setLists] = useState({ pending: null, sent: null });
  const [totals, setTotals] = useState({ pending: null, sent: null });
  const [view, setView] = useState('pending');

  // Only custom messages: order messages (confirmation, reminders…) are in Message logs.
  const loadQueue = useCallback(async () => {
    try {
      const [pending, sent] = await Promise.all([
        request('/admin/whatsapp/messages?type=custom&scope=scheduled&limit=100'),
        request('/admin/whatsapp/messages?type=custom&scope=sent&limit=100')
      ]);
      setLists({ pending: pending.messages, sent: sent.messages });
      setTotals({ pending: pending.total, sent: sent.total });
    } catch (error) {
      setStatus({ text: `Could not load scheduled messages: ${error.message}`, kind: 'is-error' });
    }
  }, [request]);

  useEffect(() => {
    loadQueue();
    const timer = setInterval(loadQueue, 15000);
    return () => clearInterval(timer);
  }, [loadQueue]);

  const set = name => event => setForm(current => ({ ...current, [name]: event.target.value }));

  async function submit(mode) {
    if (!form.phone.trim() || !form.message.trim()) {
      setStatus({ text: 'Enter a WhatsApp number and a message.', kind: 'is-error' });
      return;
    }
    if (mode === 'schedule' && (!form.date || !form.time)) {
      setStatus({ text: 'Choose a date and time to schedule the message.', kind: 'is-error' });
      return;
    }
    // Send now ignores the date and time fields, so make sure that is what the admin wants.
    if (mode === 'now' && form.time
      && !window.confirm(`You set a scheduled time (${form.date} ${form.time}). Send the message now instead?`)) {
      return;
    }
    setBusy(true);
    setStatus({ text: mode === 'now' ? 'Sending…' : 'Scheduling…', kind: '' });
    try {
      const { message } = await request('/admin/whatsapp/messages', {
        method: 'POST',
        body: {
          phone: form.phone,
          title: form.title,
          message: form.message,
          sendAtLocal: mode === 'schedule' ? `${form.date}T${form.time}` : undefined
        }
      });
      setForm(blankForm());
      setStatus({
        text: mode === 'now' ? 'Message queued to send now. See Message logs for the result.' : `Scheduled for ${formatDate(message.scheduledAt)}.`,
        kind: 'is-ok'
      });
      loadQueue();
    } catch (error) {
      setStatus({ text: error.message, kind: 'is-error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="panel">
        <div className="panel-heading"><div><h2>New custom message</h2><p>Send to any WhatsApp number now, or at a Bangladesh date and time.</p></div></div>
        <form className="wa-form" onSubmit={event => { event.preventDefault(); submit('schedule'); }}>
          <label>WhatsApp number<input type="tel" inputMode="tel" value={form.phone} onChange={set('phone')} placeholder="01XXXXXXXXX or +8801XXXXXXXXX" maxLength={24} /></label>
          <label>Title (for your reference)<input value={form.title} onChange={set('title')} maxLength={120} placeholder="e.g. Eid offer for Rahim" /></label>
          <label className="full">Message<textarea value={form.message} onChange={set('message')} maxLength={4000} placeholder="Type the WhatsApp message" /></label>
          <label>Scheduled date (Bangladesh)<input type="date" value={form.date} min={dhakaParts().date} onChange={set('date')} /></label>
          <label>Scheduled time (Bangladesh)<input type="time" value={form.time} onChange={set('time')} /></label>
          <div className="wa-actions full">
            <button className="button primary" type="submit" disabled={busy}>Schedule message</button>
            <button className="button ghost" type="button" disabled={busy} onClick={() => submit('now')}>Send now</button>
            <span className={`wa-result ${status.kind}`} role="status">{status.text}</span>
          </div>
        </form>
      </section>

      <section className="panel">
        <div className="panel-heading"><div><h2>Scheduled messages</h2></div></div>
        <div className="wa-subtabs" role="tablist" aria-label="Scheduled messages">
          {[['pending', 'Pending'], ['sent', 'Sent']].map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={view === key}
              className={`wa-subtab${view === key ? ' is-active' : ''}`} onClick={() => setView(key)}>
              {label}{totals[key] !== null && <span className="wa-subtab-count">{totals[key]}</span>}
            </button>
          ))}
        </div>
        <div className="wa-list" role="tabpanel">
          {lists[view] === null && <p className="wa-empty">Loading…</p>}
          {lists[view]?.length === 0 && <p className="wa-empty">{view === 'pending' ? 'No messages are waiting to be sent.' : 'No messages have been sent yet.'}</p>}
          {lists[view]?.map(message => <ScheduledItem key={`${message.id}:${message.status}:${message.scheduledAt}:${message.body.length}`} message={message} onChanged={loadQueue} />)}
        </div>
      </section>
    </>
  );
}
