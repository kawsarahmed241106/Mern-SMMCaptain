import { useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { formatBdt } from '../format.js';
import { Dialog } from './Dialog.jsx';

/** Dhaka wall-clock "YYYY-MM-DDTHH:mm" for a datetime-local input. */
function dhakaLocalValue(value) {
  if (!value) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(value)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function EditOrderForm({ order, onSaved, onCancel }) {
  const { request } = useAuth();
  const [fields, setFields] = useState({
    customerPhone: order.customerPhone || '',
    adWhatsapp: order.adWhatsapp || '',
    customerName: order.details?.customerName || '',
    orderDescription: order.details?.orderDescription || '',
    postLink: order.details?.postLink || '',
    days: String(order.details?.days ?? ''),
    dailyBudgetUsd: String(order.details?.dailyBudgetUsd ?? ''),
    profitPerUsd: String(order.profitPerUsd ?? ''),
    campaignId: order.campaignId || '',
    processingStartedAt: dhakaLocalValue(order.processingStartedAt)
  });
  const startedInitially = dhakaLocalValue(order.processingStartedAt);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const update = (name, value) => setFields(current => ({ ...current, [name]: value }));

  const renewals = order.renewals ?? [];
  const totalBudget = Number(fields.days) && Number(fields.dailyBudgetUsd) ? `$${(Number(fields.days) * Number(fields.dailyBudgetUsd)).toFixed(2)}` : '—';

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const { order: updated } = await request(`/admin/orders/${order.id}`, {
        method: 'PATCH',
        body: {
          customerPhone: fields.customerPhone.trim(),
          adWhatsapp: fields.adWhatsapp.trim(),
          customerName: fields.customerName.trim(),
          orderDescription: fields.orderDescription.trim(),
          postLink: fields.postLink.trim(),
          days: fields.days || undefined,
          dailyBudgetUsd: fields.dailyBudgetUsd || undefined,
          profitPerUsd: fields.profitPerUsd,
          campaignId: fields.campaignId.trim(),
          processingStartedAtLocal: order.status === 'processing' && fields.processingStartedAt !== startedInitially
            ? fields.processingStartedAt : undefined
        }
      });
      onSaved(updated);
    } catch (saveError) {
      setError(saveError.message || 'Could not save order changes.');
      setSaving(false);
    }
  }

  const text = (name, props = {}) => (
    <input id={`edit-${name}`} value={fields[name]} onChange={e => update(name, e.target.value)} {...props} />
  );

  return (
    <form onSubmit={handleSubmit}>
      <p className="eyebrow">ORDER MANAGEMENT</p>
      <h2 id="editOrderTitle">Edit order</h2>
      <p className="edit-order-copy">Update the customer contact details and campaign settings.</p>
      <label htmlFor="edit-customerPhone">Customer WhatsApp number *</label>
      {text('customerPhone', { type: 'tel', maxLength: 24, required: true, 'data-autofocus': true })}
      <label htmlFor="edit-adWhatsapp">Ad recipient WhatsApp</label>
      {text('adWhatsapp', { type: 'tel', maxLength: 24 })}
      <label htmlFor="edit-customerName">Customer name</label>
      {text('customerName', { type: 'text', maxLength: 120 })}
      <label htmlFor="edit-orderDescription">Order details</label>
      <textarea id="edit-orderDescription" rows={3} maxLength={2000} value={fields.orderDescription} onChange={e => update('orderDescription', e.target.value)} />
      <label htmlFor="edit-postLink">Facebook video link</label>
      {text('postLink', { type: 'url', maxLength: 2000, placeholder: 'https://www.facebook.com/...' })}
      <label htmlFor="edit-campaignId">Campaign ID</label>
      {text('campaignId', { type: 'text', maxLength: 100, autoComplete: 'off' })}
      {renewals.length > 0 && <p className="offline-budget-total">These two fields change the ad before its renewals. Renewed days stay as they are.</p>}
      <label htmlFor="edit-days">Duration (days)</label>
      {text('days', { type: 'number', min: 1, max: 365, step: 1 })}
      <label htmlFor="edit-dailyBudgetUsd">Daily boost budget (USD)</label>
      {text('dailyBudgetUsd', { type: 'number', min: order.details?.source === 'admin_offline' ? 0.01 : 2, max: 1000, step: 0.01 })}
      <p className="offline-budget-total" aria-live="polite">{renewals.length ? 'Ad budget before renewal' : 'Total ad budget'}: <strong>{totalBudget}</strong></p>
      <label htmlFor="edit-profitPerUsd">Profit per dollar (৳)</label>
      {text('profitPerUsd', { type: 'number', min: 0, max: 1000, step: 0.01 })}
      {order.status === 'processing' && (
        <>
          <label htmlFor="edit-processingStartedAt">Processing started (Bangladesh time)</label>
          {text('processingStartedAt', { type: 'datetime-local', max: dhakaLocalValue(new Date()) })}
          <p className="offline-budget-total">Changing the start time or duration recalculates the expected completion and reschedules the expiry reminder.</p>
        </>
      )}
      {error && <p className="edit-order-error" role="alert">{error}</p>}
      <div className="offline-order-actions">
        <button className="button ghost" type="button" onClick={onCancel}>Cancel</button>
        <button className="button primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
      </div>
    </form>
  );
}

export function EditOrderDialog({ order, onClose, onSaved }) {
  return (
    <Dialog open={Boolean(order)} onClose={onClose} className="edit-order-dialog" labelledBy="editOrderTitle">
      {order && <EditOrderForm order={order} onSaved={onSaved} onCancel={onClose} />}
    </Dialog>
  );
}

function DeleteOrderForm({ order, onDeleted, onCancel }) {
  const { request } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await request(`/admin/orders/${order.id}`, { method: 'DELETE', body: { password } });
      onDeleted(order);
    } catch (deleteError) {
      setError(deleteError.message || 'Could not delete this order.');
      setPassword('');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <p className="eyebrow">PERMANENT ACTION</p>
      <h2 id="deleteOrderTitle">Delete this order?</h2>
      <p className="delete-order-copy">This permanently deletes order <strong>{order.orderNumber}</strong> and its saved details. Enter your admin password to continue.</p>
      <label htmlFor="deleteOrderPassword">Admin password</label>
      <input id="deleteOrderPassword" type="password" autoComplete="current-password" required data-autofocus value={password} onChange={e => setPassword(e.target.value)} />
      {error && <p className="delete-order-error" role="alert">{error}</p>}
      <div className="delete-order-actions">
        <button className="button ghost" type="button" onClick={onCancel}>Cancel</button>
        <button className="delete-order-confirm" type="submit" disabled={busy}>Confirm delete</button>
      </div>
    </form>
  );
}

export function DeleteOrderDialog({ order, onClose, onDeleted }) {
  return (
    <Dialog open={Boolean(order)} onClose={onClose} className="delete-order-dialog" labelledBy="deleteOrderTitle">
      {order && <DeleteOrderForm order={order} onDeleted={onDeleted} onCancel={onClose} />}
    </Dialog>
  );
}

function isFacebookVideoLink(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    return url.protocol === 'https:' && (host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.watch');
  } catch {
    return false;
  }
}

/** WhatsApp messages an offline order can send; all are on by default. */
const OFFLINE_MESSAGES = [
  ['order_confirmation', 'Order placed'],
  ['order_processing', 'Order processing'],
  ['expiry_reminder', 'Expiry reminder'],
  ['order_completed', 'Order completed'],
  ['order_cancelled', 'Order cancelled'],
  ['order_partial', 'Order partial']
];

function OfflineOrderForm({ onCreated, onCancel }) {
  const { request } = useAuth();
  const [fields, setFields] = useState({ customerName: '', customerPhone: '', orderDescription: '', facebookVideoLink: '', campaignId: '', durationDays: '1', dailyBudgetUsd: '2', profitPerUsd: '' });
  const [messages, setMessages] = useState(() => OFFLINE_MESSAGES.map(([type]) => type));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const allMessages = messages.length === OFFLINE_MESSAGES.length;
  const toggleMessage = type => setMessages(current => (current.includes(type) ? current.filter(t => t !== type) : [...current, type]));
  const set = name => event => setFields(current => ({ ...current, [name]: event.target.value }));
  const total = (Number(fields.durationDays) || 0) * (Number(fields.dailyBudgetUsd) || 0);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    const link = fields.facebookVideoLink.trim();
    if (!isFacebookVideoLink(link)) {
      const input = event.currentTarget.elements.namedItem('facebook_video_link');
      input.setCustomValidity('Enter a valid HTTPS Facebook video or fb.watch link.');
      input.reportValidity();
      input.setCustomValidity('');
      return;
    }
    setSaving(true);
    try {
      const { order } = await request('/admin/orders/offline', {
        method: 'POST',
        body: {
          customerPhone: fields.customerPhone.trim(),
          customerName: fields.customerName.trim(),
          orderDescription: fields.orderDescription.trim(),
          facebookVideoLink: link,
          campaignId: fields.campaignId.trim(),
          durationDays: Number(fields.durationDays),
          dailyBudgetUsd: Number(fields.dailyBudgetUsd),
          profitPerUsd: fields.profitPerUsd,
          whatsappMessages: messages
        }
      });
      onCreated(order);
    } catch (createError) {
      setError(createError.message || 'Could not create the offline order.');
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <p className="eyebrow">ADMIN ORDER ENTRY</p>
      <h2 id="offlineOrderTitle">Add an offline order</h2>
      <p className="offline-order-copy">Record an order placed offline. It will start as Pending and be marked paid.</p>
      <label htmlFor="offlineCustomerName">Customer name <span>(optional)</span></label>
      <input id="offlineCustomerName" type="text" maxLength={120} autoComplete="name" placeholder="Customer name" value={fields.customerName} onChange={set('customerName')} />
      <label htmlFor="offlineCustomerPhone">Customer WhatsApp number *</label>
      <input id="offlineCustomerPhone" type="tel" inputMode="tel" maxLength={24} autoComplete="tel" placeholder="+8801XXXXXXXXX" required data-autofocus value={fields.customerPhone} onChange={set('customerPhone')} />
      <label htmlFor="offlineOrderDescription">Order details</label>
      <textarea id="offlineOrderDescription" rows={4} maxLength={2000} placeholder="Briefly describe the service or order" value={fields.orderDescription} onChange={set('orderDescription')} />
      <label htmlFor="offlineFacebookVideo">Facebook video link *</label>
      <input id="offlineFacebookVideo" name="facebook_video_link" type="url" inputMode="url" maxLength={2000} placeholder="https://www.facebook.com/..." required value={fields.facebookVideoLink} onChange={set('facebookVideoLink')} />
      <label htmlFor="offlineCampaignId">Campaign ID <span>(optional)</span></label>
      <input id="offlineCampaignId" type="text" maxLength={100} autoComplete="off" placeholder="e.g. 120210000000000000" value={fields.campaignId} onChange={set('campaignId')} />
      <label htmlFor="offlineOrderDays">Duration (days) *</label>
      <input id="offlineOrderDays" type="number" min="1" max="365" required value={fields.durationDays} onChange={set('durationDays')} />
      <label htmlFor="offlineDailyBudget">Daily boost budget (USD) *</label>
      <input id="offlineDailyBudget" type="number" max="1000" step="0.01" required value={fields.dailyBudgetUsd} onChange={set('dailyBudgetUsd')} />
      <p className="offline-budget-total" aria-live="polite">Total ad budget: <strong>{`${total.toFixed(2)}`}</strong></p>
      <label htmlFor="offlineProfit">Profit per dollar (৳) <span>(optional)</span></label>
      <input id="offlineProfit" type="number" min="0" max="1000" step="0.01" placeholder="e.g. 10" value={fields.profitPerUsd} onChange={set('profitPerUsd')} />
      {fields.profitPerUsd !== '' && <p className="offline-budget-total" aria-live="polite">Total profit: <strong>{formatBdt(total * Number(fields.profitPerUsd))}</strong></p>}
      <fieldset className="offline-messages">
        <legend>
          WhatsApp messages to send
          <button type="button" className="offline-messages-toggle" onClick={() => setMessages(allMessages ? [] : OFFLINE_MESSAGES.map(([type]) => type))}>
            {allMessages ? 'Select none' : 'Select all'}
          </button>
        </legend>
        <div className="offline-messages-grid">
          {OFFLINE_MESSAGES.map(([type, label]) => (
            <label key={type} className="offline-message-option">
              <input type="checkbox" checked={messages.includes(type)} onChange={() => toggleMessage(type)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && <p className="offline-order-error" role="alert">{error}</p>}
      <div className="offline-order-actions">
        <button className="button ghost" type="button" onClick={onCancel}>Cancel</button>
        <button className="button primary" type="submit" disabled={saving}>{saving ? 'Creating…' : 'Create order'}</button>
      </div>
    </form>
  );
}

export function OfflineOrderDialog({ open, onClose, onCreated }) {
  return (
    <Dialog open={open} onClose={onClose} className="offline-order-dialog" labelledBy="offlineOrderTitle">
      <OfflineOrderForm onCreated={onCreated} onCancel={onClose} />
    </Dialog>
  );
}
