import { useEffect, useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { formatInvoiceNumber } from '../format.js';

function buildInvoiceMessage({ dailyBudget, duration, rate, mobileNumber }) {
  const totalBudget = dailyBudget * duration;
  const totalPayable = totalBudget * rate;
  return `আপনি কাইন্ডলি নিচের ইনভয়েস অনুযায়ী পেমেন্টটি কনফার্ম করে আমাদের জানাবেন।

━━━━━━━━━━━━━━
📢 CAMPAIGN DETAILS
- Daily Budget: $${formatInvoiceNumber(dailyBudget)}
- Duration: ${duration} Days
- Total Budget: $${formatInvoiceNumber(totalBudget)}

💰 PAYMENT SUMMARY
- Dollar Rate: ৳${formatInvoiceNumber(rate)}
- Total Payable: ৳${formatInvoiceNumber(totalPayable)}/-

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
  const [dailyBudget, setDailyBudget] = useState('');
  const [duration, setDuration] = useState('');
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

  const totalBudget = (Number(dailyBudget) || 0) * (Number(duration) || 0);
  const totalPayable = totalBudget * (Number(rate) || 0);

  async function handleSubmit(event) {
    event.preventDefault();
    const values = { dailyBudget: Number(dailyBudget), duration: Number(duration), rate: Number(rate), mobileNumber: mobileNumber.trim() };
    if (!Number.isFinite(values.dailyBudget) || values.dailyBudget <= 0 || !Number.isInteger(values.duration) || values.duration < 1 ||
        !Number.isFinite(values.rate) || values.rate < 1) {
      setStatus({ text: 'Enter a valid daily budget, duration, and dollar rate.', error: true });
      return;
    }
    const digits = values.mobileNumber.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) {
      setStatus({ text: 'Enter a mobile banking number with 8 to 15 digits.', error: true });
      return;
    }
    setBusy(true);
    setStatus({ text: 'Saving defaults and generating invoice…', error: false });
    try {
      await request('/admin/settings/invoice-defaults', {
        method: 'PUT',
        body: { dollarRate: values.rate, invoiceMobileBankingNumber: values.mobileNumber }
      });
      setInvoice(buildInvoiceMessage(values));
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

  return (
    <section className="invoice-view" aria-labelledby="orderInvoiceTitle">
      <div className="custom-schedule-view-heading">
        <div><h1 id="orderInvoiceTitle">Invoice</h1></div>
        <button className="button ghost" type="button" onClick={onBack}>Back to Orders</button>
      </div>
      <section className="panel invoice-panel">
        <div className="panel-heading"><div><h2>Invoice Make</h2></div></div>
        <form onSubmit={handleSubmit}>
          <div className="fields two-col invoice-fields">
            <div className="field"><label htmlFor="invoiceDailyBudget">Daily Boost Budget ($)</label><input id="invoiceDailyBudget" type="number" min="0.01" max="1000000" step="0.01" required placeholder="2" autoFocus value={dailyBudget} onChange={e => setDailyBudget(e.target.value)} /></div>
            <div className="field"><label htmlFor="invoiceDuration">Duration (Days)</label><input id="invoiceDuration" type="number" min="1" max="3650" step="1" required placeholder="5" value={duration} onChange={e => setDuration(e.target.value)} /></div>
            <div className="field"><label htmlFor="invoiceDollarRate">Dollar Rate (৳)</label><input id="invoiceDollarRate" type="number" min="1" max="100000" step="0.01" required value={rate} onChange={e => setRate(e.target.value)} /></div>
            <div className="field"><label htmlFor="invoiceMobileBankingNumber">Mobile Banking Number</label><input id="invoiceMobileBankingNumber" type="tel" inputMode="tel" maxLength={24} required value={mobileNumber} onChange={e => setMobileNumber(e.target.value)} /></div>
            <div className="field"><label htmlFor="invoiceTotalBudget">Total Budget ($)</label><input id="invoiceTotalBudget" type="text" readOnly value={`$${formatInvoiceNumber(totalBudget)}`} /></div>
            <div className="field"><label htmlFor="invoiceTotalPayable">Total Payable (৳)</label><input id="invoiceTotalPayable" type="text" readOnly value={`৳${formatInvoiceNumber(totalPayable)}`} /></div>
          </div>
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
