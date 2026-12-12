import { useEffect, useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { formatDate } from '../format.js';

const EMPTY = { baseUrl: '', apiKey: '', billingEmail: '', customerName: '' };
const SOURCE_TEXT = { env: 'from server .env', default: 'default', none: 'not set' };

/** Admin → Uddokta: UddoktaPay panel URL, API key (stored encrypted, never shown again) and invoice details. */
export default function PaymentPage() {
  const { request } = useAuth();
  const [view, setView] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [status, setStatus] = useState({ text: '', kind: '' });
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState(null);

  useEffect(() => {
    document.title = 'Uddokta | SMMCaptain Admin';
  }, []);

  const apply = payment => {
    setView(payment);
    setForm({ baseUrl: payment.baseUrl, apiKey: '', billingEmail: payment.billingEmail, customerName: payment.customerName });
  };

  useEffect(() => {
    request('/admin/payment')
      .then(({ payment }) => apply(payment))
      .catch(error => setStatus({ text: `Could not load UddoktaPay settings: ${error.message}`, kind: 'is-error' }));
  }, [request]);

  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));

  async function save(event) {
    event?.preventDefault();
    setBusy(true);
    setStatus({ text: 'Saving…', kind: '' });
    try {
      const { payment } = await request('/admin/payment', { method: 'PUT', body: form });
      apply(payment);
      setStatus({ text: 'Saved. The API key is stored encrypted on the server.', kind: 'is-ok' });
      return true;
    } catch (error) {
      setStatus({ text: error.message, kind: 'is-error' });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function runTest() {
    setTesting(true);
    try {
      if (!(await save())) return;
      const { result } = await request('/admin/payment/test', { method: 'POST' });
      setTest(result);
    } catch (error) {
      setTest({ ok: false, message: error.message });
    } finally {
      setTesting(false);
    }
  }

  async function removeKey() {
    if (!window.confirm('Remove the saved UddoktaPay API key?')) return;
    try {
      const { payment } = await request('/admin/payment', { method: 'PUT', body: { clearApiKey: true } });
      apply(payment);
      setStatus({ text: 'API key removed.', kind: 'is-ok' });
    } catch (error) {
      setStatus({ text: error.message, kind: 'is-error' });
    }
  }

  const heading = (
    <div className="page-heading"><div><h1>Uddokta</h1></div></div>
  );
  if (!view) return <section className="wa-page">{heading}<p className="wa-empty">{status.text || 'Loading…'}</p></section>;

  const { effective } = view;
  const fallback = (key, value) => (view[key] ? '' : effective.sources[key] === 'env' ? `${value} (${SOURCE_TEXT.env})` : value);
  const shownTest = test || (view.lastTest?.ok !== null && view.lastTest?.ok !== undefined ? view.lastTest : null);

  return (
    <section className="wa-page">
      {heading}
      <form onSubmit={save}>
        <div className="wa-status">
          <span>UddoktaPay: <span className={`wa-badge ${view.configured ? 'ok' : 'bad'}`}>{view.configured ? 'Ready for checkout' : 'Not configured — checkout is off'}</span></span>
          <span>API key: <span className={`wa-badge ${effective.apiKeySet ? 'ok' : 'neutral'}`}>
            {view.apiKeySet ? 'Saved' : effective.apiKeySet ? 'From server .env' : 'Not set'}
          </span></span>
        </div>

        <section className="panel">
          <div className="panel-heading"><div><h2>UddoktaPay API</h2></div></div>
          <div className="fields two-col">
            <div className="field full">
              <label htmlFor="u-url">Panel URL (API base URL)</label>
              <input id="u-url" type="url" value={form.baseUrl} onChange={set('baseUrl')} autoComplete="off"
                placeholder={fallback('baseUrl', effective.baseUrl) || 'https://yourname.paymently.io'} />
            </div>
            <div className="field full">
              <label htmlFor="u-key">API key</label>
              <input id="u-key" type="password" autoComplete="new-password" value={form.apiKey} onChange={set('apiKey')}
                placeholder={view.apiKeySet ? `Saved (${view.apiKeyHint || 'hidden'}) — leave empty to keep`
                  : effective.apiKeySet ? 'Using the key from server .env — enter one to replace it' : 'Not set'} />
            </div>
            <div className="field">
              <label htmlFor="u-email">Billing email</label>
              <input id="u-email" type="email" value={form.billingEmail} onChange={set('billingEmail')} autoComplete="off"
                placeholder={fallback('billingEmail', effective.billingEmail) || 'payments@example.com'} />
            </div>
            <div className="field">
              <label htmlFor="u-name">Customer name on invoices</label>
              <input id="u-name" value={form.customerName} onChange={set('customerName')} maxLength={80} autoComplete="off"
                placeholder={effective.customerName} />
            </div>
          </div>
          <div className="wa-actions">
            <button className="button ghost" type="button" disabled={busy || testing} onClick={runTest}>
              {testing ? 'Testing…' : 'Save & test connection'}
            </button>
            {view.apiKeySet && <button className="button ghost" type="button" onClick={removeKey}>Remove key</button>}
            {shownTest && (
              <span className={`wa-result ${shownTest.ok ? 'is-ok' : 'is-error'}`}>
                {shownTest.ok ? '✓ ' : '✗ '}{shownTest.message}{shownTest.testedAt ? ` (${formatDate(shownTest.testedAt)})` : ''}
              </span>
            )}
          </div>
        </section>

        <div className="form-actions">
          <span className="save-status" aria-live="polite" style={status.kind === 'is-error' ? { color: '#c83d37' } : undefined}>{status.text}</span>
          <button className="button primary save" type="submit" disabled={busy}>Save settings <span>→</span></button>
        </div>
      </form>
    </section>
  );
}
