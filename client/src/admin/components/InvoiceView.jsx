import { useEffect, useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { formatInvoiceNumber } from '../format.js';

const newOrder = id => ({ id, videoLink: '', dailyBudget: '', duration: '' });
const orderTotal = order => (Number(order.dailyBudget) || 0) * (Number(order.duration) || 0);
const sumOrders = orders => orders.reduce((sum, order) => sum + orderTotal(order), 0);

function campaignText({ videoLink, dailyBudget, duration }, index) {
  return `📢 CAMPAIGN DETAILS ${index + 1}
- Boost Video Link: ${videoLink}
- Daily Budget: $${formatInvoiceNumber(dailyBudget)}
- Duration: ${duration} ${duration === 1 ? 'Day' : 'Days'}
- Total Budget: $${formatInvoiceNumber(dailyBudget * duration)}`;
}

function boostBody({ orders, rate }) {
  const totalBudget = sumOrders(orders);
  return `${orders.map(campaignText).join('\n\n')}

Total Boost Budget: $${formatInvoiceNumber(totalBudget)}

💰 PAYMENT SUMMARY
- Dollar Rate: ৳${formatInvoiceNumber(rate)}
- Total Payable: ৳${formatInvoiceNumber(totalBudget * rate)}`;
}

function serviceBody({ description, amount }) {
  return `📢 CAMPAIGN DETAILS
-- ${description}

💰 PAYMENT SUMMARY
- Total Payable: ৳${formatInvoiceNumber(amount)}`;
}

/** The greeting and payment details are the same on every invoice. */
function buildInvoiceMessage(body, mobileNumber) {
  return `আপনি কাইন্ডলি নিচের ইনভয়েস অনুযায়ী পেমেন্টটি কনফার্ম করে আমাদের জানাবেন।

━━━━━━━━━━━━━━
${body}

━━━━━━━━━━━━━━
📱 MOBILE BANKING (SEND MONEY)
Number: ${mobileNumber}
Personal Number – Send Money
bKash | Nagad | Rocket | Upay

🏦 BANK ACCOUNT DETAILS

👤 Account Name: Sifat Hossain
📍 Branch: Savar Branch

City Bank
Account Number: 2304720425001

Islami Bank Bangladesh PLC
Account Number: 20501300207614900

Mutual Trust Bank (MTB)
Account Number: 1311004074345

Dutch-Bangla Bank PLC (DBBL)
Account Number: 1371580497850

━━━━━━━━━━━━━━
✅ পেমেন্ট সম্পন্ন করে Transaction ID / Screenshot আমাদের পাঠিয়ে দিন।

ধন্যবাদ আমাদের সঙ্গে থাকার জন্য। ❤️`;
}

export function InvoiceView({ onBack }) {
  const { request } = useAuth();
  const [type, setType] = useState('boost'); // 'boost' or 'service'
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [orders, setOrders] = useState([newOrder(1)]);
  const [rate, setRate] = useState('150');
  const [mobileNumber, setMobileNumber] = useState('01648883782');
  const [invoice, setInvoice] = useState('');
  const [status, setStatus] = useState({ text: '', error: false });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    request('/admin/settings')
      .then(({ settings }) => {
        setRate(String(settings.dollarRate ?? 150));
        setMobileNumber(settings.invoiceMobileBankingNumber || '01648883782');
      })
      .catch(error => setStatus({ text: `Could not load saved invoice defaults: ${error.message}`, error: true }));
  }, [request]);

  const totalBudget = sumOrders(orders);
  const totalPayable = totalBudget * (Number(rate) || 0);

  // Any change hides the generated invoice, so an outdated amount cannot be copied.
  function edit(change) {
    setInvoice('');
    setStatus({ text: '', error: false });
    change();
  }

  const updateOrder = (id, field, value) =>
    edit(() => setOrders(current => current.map(order => (order.id === id ? { ...order, [field]: value } : order))));
  const addOrder = () => edit(() => setOrders(current => [...current, newOrder(current.at(-1).id + 1)]));
  const removeOrder = id => edit(() => setOrders(current => current.filter(order => order.id !== id)));

  /** The invoice text and rate, or an error message. */
  function readBoost() {
    const values = {
      orders: orders.map(order => ({
        videoLink: order.videoLink.trim(), dailyBudget: Number(order.dailyBudget), duration: Number(order.duration)
      })),
      rate: Number(rate)
    };
    const invalid = values.orders.findIndex(({ videoLink, dailyBudget, duration }) =>
      !videoLink || !Number.isFinite(dailyBudget) || dailyBudget <= 0 || !Number.isInteger(duration) || duration < 1);
    if (invalid !== -1) return { error: `Enter a video link, daily budget and duration for order ${invalid + 1}.` };
    if (!Number.isFinite(values.rate) || values.rate < 1) return { error: 'Enter a valid dollar rate.' };
    return { body: boostBody(values), rate: values.rate };
  }

  function readService() {
    const values = { description: description.trim(), amount: Number(amount) };
    if (!values.description) return { error: 'Enter a description.' };
    if (!Number.isFinite(values.amount) || values.amount <= 0) return { error: 'Enter the total payable amount.' };
    return { body: serviceBody(values) };
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const result = type === 'service' ? readService() : readBoost();
    if (result.error) {
      setStatus({ text: result.error, error: true });
      return;
    }
    const number = mobileNumber.trim();
    const digits = number.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) {
      setStatus({ text: 'Enter a mobile banking number with 8 to 15 digits.', error: true });
      return;
    }
    setBusy(true);
    setStatus({ text: 'Saving defaults and generating invoice…', error: false });
    try {
      await request('/admin/settings/invoice-defaults', {
        method: 'PUT',
        body: { dollarRate: result.rate, invoiceMobileBankingNumber: number }
      });
      setInvoice(buildInvoiceMessage(result.body, number));
      setStatus({ text: '', error: false });
    } catch (error) {
      setStatus({ text: error.message || 'Could not save invoice defaults.', error: true });
    } finally {
      setBusy(false);
    }
  }

  async function copyInvoice() {
    try {
      await navigator.clipboard.writeText(invoice);
      setStatus({ text: 'Invoice copied to clipboard.', error: false });
    } catch {
      setStatus({ text: 'Could not access the clipboard. Check browser permissions and try again.', error: true });
    }
  }

  const mobileField = (
    <div className="field"><label htmlFor="invoiceMobileBankingNumber">Mobile Banking Number</label><input id="invoiceMobileBankingNumber" type="tel" inputMode="tel" maxLength={24} required value={mobileNumber} onChange={e => edit(() => setMobileNumber(e.target.value))} /></div>
  );

  return (
    <section className="invoice-view" aria-labelledby="orderInvoiceTitle">
      <div className="custom-schedule-view-heading">
        <div><h1 id="orderInvoiceTitle">Invoice</h1></div>
        <button className="button ghost" type="button" onClick={onBack}>Back to Orders</button>
      </div>
      <section className="panel invoice-panel">
        <div className="panel-heading"><div><h2>Invoice Make</h2></div>
          <div className="boost-range" role="group" aria-label="Invoice type">
            {[['boost', 'Boost invoice'], ['service', 'Service invoice']].map(([key, label]) => (
              <button key={key} type="button" disabled={busy} aria-pressed={type === key} onClick={() => edit(() => setType(key))}>{label}</button>
            ))}
          </div>
        </div>
        <form onSubmit={handleSubmit}>
          {type === 'service' && (
            <div className="fields two-col invoice-fields">
              <div className="field invoice-description"><label htmlFor="invoiceDescription">Description</label><textarea id="invoiceDescription" rows={5} maxLength={3000} required autoFocus placeholder="Describe the service" value={description} onChange={e => edit(() => setDescription(e.target.value))} /></div>
              <div className="field"><label htmlFor="invoiceAmount">Total Payable Amount (৳)</label><input id="invoiceAmount" type="number" min="0.01" max="100000000" step="0.01" required placeholder="1500" value={amount} onChange={e => edit(() => setAmount(e.target.value))} /></div>
              {mobileField}
            </div>
          )}
          {type === 'boost' && orders.map((order, index) => {
            const suffix = index ? ` ${index + 1}` : '';
            const input = (field, label, props) => (
              <div className="field">
                <label htmlFor={`invoice-${field}-${order.id}`}>{label}{suffix}</label>
                <input id={`invoice-${field}-${order.id}`} required value={order[field]} onChange={e => updateOrder(order.id, field, e.target.value)} {...props} />
              </div>
            );
            return (
              <fieldset key={order.id} className="invoice-order">
                <legend>Order {index + 1}</legend>
                {orders.length > 1 && (
                  <button className="button ghost invoice-order-remove" type="button" aria-label={`Remove order ${index + 1}`} onClick={() => removeOrder(order.id)}>Remove</button>
                )}
                {input('videoLink', 'Boost Video Link', { type: 'text', inputMode: 'url', maxLength: 2000, placeholder: 'https://www.facebook.com/…', autoFocus: true })}
                {input('dailyBudget', 'Daily Boost Budget ($)', { type: 'number', min: '0.01', max: '1000000', step: '0.01', placeholder: '2' })}
                {input('duration', 'Duration (Days)', { type: 'number', min: '1', max: '3650', step: '1', placeholder: '5' })}
                <p className="invoice-order-total">Total Budget{suffix}: <strong>${formatInvoiceNumber(orderTotal(order))}</strong></p>
              </fieldset>
            );
          })}
          {type === 'boost' && <button className="button ghost invoice-add" type="button" onClick={addOrder}><span aria-hidden="true">+</span> Add another order</button>}
          {type === 'boost' && <div className="fields two-col invoice-fields">
            <div className="field"><label htmlFor="invoiceDollarRate">Dollar Rate (৳)</label><input id="invoiceDollarRate" type="number" min="1" max="100000" step="0.01" required value={rate} onChange={e => edit(() => setRate(e.target.value))} /></div>
            {mobileField}
            <div className="field"><label htmlFor="invoiceTotalBudget">Total Boost Budget ($)</label><input id="invoiceTotalBudget" type="text" readOnly value={`$${formatInvoiceNumber(totalBudget)}`} /></div>
            <div className="field"><label htmlFor="invoiceTotalPayable">Total Payable (৳)</label><input id="invoiceTotalPayable" type="text" readOnly value={`৳${formatInvoiceNumber(totalPayable)}`} /></div>
          </div>}
          <p className={`invoice-status${status.error ? ' is-error' : ''}`} role="status" aria-live="polite">{status.text}</p>
          <button className="button primary invoice-generate" type="submit" disabled={busy}>Invoice Generate</button>
        </form>
        {invoice && (
          <section className="invoice-preview" aria-labelledby="invoicePreviewTitle">
            <div className="invoice-preview-heading"><div><h3 id="invoicePreviewTitle">Payment invoice</h3></div><button className="button primary" type="button" onClick={copyInvoice}>Copy</button></div>
            <pre>{invoice}</pre>
          </section>
        )}
      </section>
    </section>
  );
}
