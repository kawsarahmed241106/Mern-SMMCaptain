import { useEffect, useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { formatDate } from '../format.js';
import { PROVIDER_LABELS } from './labels.jsx';

const EMPTY = {
  activeProvider: null,
  greenApi: { apiUrl: 'https://api.green-api.com', idInstance: '', apiTokenInstance: '', webhookToken: '' },
  metaCloud: { apiVersion: 'v21.0', businessAccountId: '', phoneNumberId: '', accessToken: '', appSecret: '', webhookVerifyToken: '' }
};

function SecretField({ id, label, value, onChange, saved, hint, help }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="password" autoComplete="new-password" value={value} onChange={onChange}
        placeholder={saved ? `Saved (${hint || 'hidden'}) — leave empty to keep` : 'Not set'} />
      {help && <small>{help}</small>}
    </div>
  );
}

function CopyField({ value }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="wa-copy">
      <code>{value}</code>
      <button className="button ghost" type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
      }}>{copied ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

export function ApiSettingsTab() {
  const { request } = useAuth();
  const [view, setView] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [status, setStatus] = useState({ text: '', kind: '' });
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState('');
  const [tests, setTests] = useState({});

  const apply = config => {
    setView(config);
    setForm({
      activeProvider: config.activeProvider,
      greenApi: { ...EMPTY.greenApi, apiUrl: config.greenApi.apiUrl, idInstance: config.greenApi.idInstance },
      metaCloud: {
        ...EMPTY.metaCloud,
        apiVersion: config.metaCloud.apiVersion,
        businessAccountId: config.metaCloud.businessAccountId,
        phoneNumberId: config.metaCloud.phoneNumberId
      }
    });
  };

  useEffect(() => {
    request('/admin/whatsapp/config')
      .then(({ config }) => apply(config))
      .catch(error => setStatus({ text: `Could not load settings: ${error.message}`, kind: 'is-error' }));
  }, [request]);

  const set = (section, key) => event => setForm(current => ({ ...current, [section]: { ...current[section], [key]: event.target.value } }));

  async function save(event) {
    event?.preventDefault();
    setBusy(true);
    setStatus({ text: 'Saving…', kind: '' });
    try {
      const { config } = await request('/admin/whatsapp/config', { method: 'PUT', body: form });
      apply(config);
      setStatus({ text: 'Saved. Credentials are stored encrypted on the server.', kind: 'is-ok' });
      return true;
    } catch (error) {
      setStatus({ text: error.message, kind: 'is-error' });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function clearSecret(path) {
    if (!window.confirm('Remove this saved credential?')) return;
    try {
      const { config } = await request('/admin/whatsapp/config', { method: 'PUT', body: { clear: [path] } });
      apply(config);
    } catch (error) {
      setStatus({ text: error.message, kind: 'is-error' });
    }
  }

  async function test(provider) {
    setTesting(provider);
    try {
      if (!(await save())) return;
      const result = await request('/admin/whatsapp/config/test', { method: 'POST', body: { provider } });
      setTests(current => ({ ...current, [provider]: result }));
    } catch (error) {
      setTests(current => ({ ...current, [provider]: { ok: false, message: error.message } }));
    } finally {
      setTesting('');
    }
  }

  if (!view) return <p className="wa-empty">{status.text || 'Loading WhatsApp settings…'}</p>;
  const g = view.greenApi;
  const m = view.metaCloud;
  const activeReady = form.activeProvider && view[form.activeProvider === 'green_api' ? 'greenApi' : 'metaCloud'].configured;

  const testResult = provider => {
    const result = tests[provider] || (view.lastTest?.provider === provider ? view.lastTest : null);
    if (!result || result.ok === null) return null;
    return (
      <span className={`wa-result ${result.ok ? 'is-ok' : 'is-error'}`}>
        {result.ok ? '✓ ' : '✗ '}{result.message}{result.testedAt ? ` (${formatDate(result.testedAt)})` : ''}
      </span>
    );
  };

  return (
    <form onSubmit={save}>
      <div className="wa-status">
        <span>Active provider: <strong>{view.activeProvider ? PROVIDER_LABELS[view.activeProvider] : 'None'}</strong></span>
        {view.activeProvider
          ? <span className={`wa-badge ${activeReady ? 'ok' : 'bad'}`}>{activeReady ? 'Credentials complete' : 'Credentials incomplete'}</span>
          : <span className="wa-badge bad">Messages will fail until a provider is selected</span>}
        <span>Green API: <span className={`wa-badge ${g.configured ? 'ok' : 'neutral'}`}>{g.configured ? 'Configured' : 'Not configured'}</span></span>
        <span>Meta: <span className={`wa-badge ${m.configured ? 'ok' : 'neutral'}`}>{m.configured ? 'Configured' : 'Not configured'}</span></span>
      </div>

      <section className="panel">
        <div className="panel-heading"><div><h2>Active provider</h2></div></div>
        <div className="wa-provider-choice">
          {[
            ['green_api', 'Green API', 'Uses a WhatsApp number linked by QR code. Free-form messages at any time.'],
            ['meta_cloud', 'Meta WhatsApp Cloud API', 'Official Business API. Free-form text only reaches customers who messaged you in the last 24 hours.'],
            [null, 'Disabled', 'No messages are sent; they are logged as failed.']
          ].map(([value, title, text]) => (
            <label key={String(value)} className={`wa-provider-option${form.activeProvider === value ? ' is-selected' : ''}`}>
              <input type="radio" name="activeProvider" checked={form.activeProvider === value}
                onChange={() => setForm(current => ({ ...current, activeProvider: value }))} />
              <span><strong>{title}</strong><small>{text}</small></span>
            </label>
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading"><div><h2>Green API</h2></div></div>
        <div className="fields two-col">
          <div className="field"><label htmlFor="g-id">Instance ID (idInstance)</label><input id="g-id" value={form.greenApi.idInstance} onChange={set('greenApi', 'idInstance')} placeholder="1101234567" autoComplete="off" /></div>
          <div className="field"><label htmlFor="g-url">API URL (apiUrl)</label><input id="g-url" type="url" value={form.greenApi.apiUrl} onChange={set('greenApi', 'apiUrl')} /></div>
          <div className="field full">
            <SecretField id="g-token" label="API token (apiTokenInstance)" value={form.greenApi.apiTokenInstance} onChange={set('greenApi', 'apiTokenInstance')}
              saved={g.apiTokenInstanceSet} hint={g.apiTokenInstanceHint} />
          </div>
          <div className="field full">
            <label>Webhook URL (for delivery status, optional)</label>
            <CopyField value={view.webhookUrls.greenApi} />
          </div>
          <div className="field full">
            <SecretField id="g-hook" label="Webhook token (webhookUrlToken)" value={form.greenApi.webhookToken} onChange={set('greenApi', 'webhookToken')}
              saved={g.webhookTokenSet} hint={g.webhookTokenHint} />
          </div>
        </div>
        <div className="wa-actions">
          <button className="button ghost" type="button" disabled={busy || testing === 'green_api'} onClick={() => test('green_api')}>
            {testing === 'green_api' ? 'Testing…' : 'Save & test connection'}
          </button>
          {g.apiTokenInstanceSet && <button className="button ghost" type="button" onClick={() => clearSecret('green_api.apiTokenInstance')}>Remove token</button>}
          {testResult('green_api')}
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading"><div><h2>Meta WhatsApp Cloud API</h2><p>From Meta for Developers → your app → WhatsApp → API Setup.</p></div></div>
        <p className="wa-note">Meta only delivers free-form text to customers who messaged your business number in the last 24 hours. Outside that window Meta rejects the message, and it shows as Failed in the logs.</p>
        <div className="fields two-col">
          <div className="field"><label htmlFor="m-waba">WhatsApp Business Account ID</label><input id="m-waba" value={form.metaCloud.businessAccountId} onChange={set('metaCloud', 'businessAccountId')} autoComplete="off" /></div>
          <div className="field"><label htmlFor="m-phone">Phone Number ID</label><input id="m-phone" value={form.metaCloud.phoneNumberId} onChange={set('metaCloud', 'phoneNumberId')} autoComplete="off" /></div>
          <div className="field"><label htmlFor="m-version">Graph API version</label><input id="m-version" value={form.metaCloud.apiVersion} onChange={set('metaCloud', 'apiVersion')} placeholder="v21.0" /></div>
          <div className="field full">
            <SecretField id="m-token" label="Permanent access token" value={form.metaCloud.accessToken} onChange={set('metaCloud', 'accessToken')}
              saved={m.accessTokenSet} hint={m.accessTokenHint} />
          </div>
          <div className="field full">
            <SecretField id="m-secret" label="App secret" value={form.metaCloud.appSecret} onChange={set('metaCloud', 'appSecret')}
              saved={m.appSecretSet} hint={m.appSecretHint} />
          </div>
          <div className="field full">
            <label>Webhook callback URL</label>
            <CopyField value={view.webhookUrls.metaCloud} />
          </div>
          <div className="field full">
            <SecretField id="m-verify" label="Webhook verify token" value={form.metaCloud.webhookVerifyToken} onChange={set('metaCloud', 'webhookVerifyToken')}
              saved={m.webhookVerifyTokenSet} hint={m.webhookVerifyTokenHint} />
          </div>
        </div>
        <div className="wa-actions">
          <button className="button ghost" type="button" disabled={busy || testing === 'meta_cloud'} onClick={() => test('meta_cloud')}>
            {testing === 'meta_cloud' ? 'Testing…' : 'Save & test connection'}
          </button>
          {m.accessTokenSet && <button className="button ghost" type="button" onClick={() => clearSecret('meta_cloud.accessToken')}>Remove token</button>}
          {testResult('meta_cloud')}
        </div>
      </section>

      <div className="form-actions">
        <span className="save-status" aria-live="polite" style={status.kind === 'is-error' ? { color: '#c83d37' } : undefined}>{status.text}</span>
        <button className="button primary save" type="submit" disabled={busy}>Save settings <span>→</span></button>
      </div>
    </form>
  );
}
