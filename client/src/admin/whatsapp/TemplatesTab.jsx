import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../AuthContext.jsx';

function TemplateCard({ template, variables, onSaved }) {
  const { request } = useAuth();
  const textRef = useRef(null);
  const [body, setBody] = useState(template.body);
  const [enabled, setEnabled] = useState(template.enabled);
  const [status, setStatus] = useState({ text: '', kind: '' });
  const [busy, setBusy] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [testOrder, setTestOrder] = useState('');
  const dirty = body !== template.body || enabled !== template.enabled;

  function insertVariable(name) {
    const el = textRef.current;
    const token = `{{${name}}}`;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  async function save(overrides = {}) {
    setBusy(true);
    setStatus({ text: 'Saving…', kind: '' });
    try {
      const { template: saved } = await request(`/admin/whatsapp/templates/${template.key}`, {
        method: 'PUT',
        body: { body, enabled, ...overrides }
      });
      onSaved(saved);
      if (overrides.body === undefined) setBody(saved.body); // a toggle keeps unsaved text edits
      setEnabled(saved.enabled);
      setStatus({ text: 'Saved.', kind: 'is-ok' });
    } catch (error) {
      setStatus({ text: error.message, kind: 'is-error' });
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    setStatus({ text: 'Sending test…', kind: '' });
    try {
      await request('/admin/whatsapp/templates/test', { method: 'POST', body: { body, phone: testPhone, orderNumber: testOrder } });
      setStatus({ text: 'Test message queued. Check Message logs for the result.', kind: 'is-ok' });
    } catch (error) {
      setStatus({ text: error.message, kind: 'is-error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={`wa-template${enabled ? '' : ' is-disabled'}`}>
      <div className="wa-template-head">
        <div>
          <h3>{template.label}</h3>
        </div>
        <label className="wa-switch">
          <input type="checkbox" checked={enabled} onChange={event => {
            setEnabled(event.target.checked);
            save({ enabled: event.target.checked, body: template.body });
          }} />
          {enabled ? 'Enabled' : 'Disabled'}
        </label>
      </div>
      <div className="wa-template-body">
        <textarea ref={textRef} value={body} onChange={event => setBody(event.target.value)} maxLength={4000}
          aria-label={`${template.label} message text`} />
        <div className="wa-variables" aria-label="Insert a variable">
          {variables.map(([name, description]) => (
            <button key={name} type="button" className="wa-variable" title={description} onClick={() => insertVariable(name)}>{`{{${name}}}`}</button>
          ))}
        </div>
        <div className="wa-test">
          <label>Test WhatsApp number<input type="tel" value={testPhone} onChange={e => setTestPhone(e.target.value)} placeholder="01XXXXXXXXX" /></label>
          <label>Use order (optional)<input value={testOrder} onChange={e => setTestOrder(e.target.value)} placeholder="SC-20261211-1041 or sample data" /></label>
          <button className="button ghost" type="button" disabled={busy || !testPhone.trim()} onClick={sendTest}>Send test</button>
        </div>
        <div className="wa-actions">
          <button className="button primary" type="button" disabled={busy || !dirty} onClick={() => save()}>Save changes</button>
          <button className="button ghost" type="button" disabled={busy || body === template.defaultBody}
            onClick={() => { if (window.confirm('Replace the text with the original default? Click Save changes to keep it.')) setBody(template.defaultBody); }}>
            Restore default text
          </button>
          <span className={`wa-result ${status.kind}`} role="status">{status.text}</span>
        </div>
      </div>
    </article>
  );
}

export function TemplatesTab() {
  const { request } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    request('/admin/whatsapp/templates').then(setData).catch(err => setError(err.message));
  }, [request]);

  if (!data) return <p className="wa-empty">{error || 'Loading templates…'}</p>;
  return (
    <>
      {data.templates.map(template => (
        <TemplateCard key={template.key} template={template} variables={data.variables}
          onSaved={saved => setData(current => ({ ...current, templates: current.templates.map(t => (t.key === saved.key ? saved : t)) }))} />
      ))}
    </>
  );
}
