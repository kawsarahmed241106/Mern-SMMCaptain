import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../shared/api.js';
import { SiteHeader } from '../components/SiteHeader.jsx';
import { SiteNotice } from '../components/SiteNotice.jsx';

const STATUS_LABELS = {
  pending: 'Pending · অর্ডার জমা হয়েছে',
  processing: 'প্রক্রিয়াধীন · কাজ চলছে',
  completed: 'সম্পন্ন · সম্পন্ন হয়েছে',
  cancelled: 'Cancelled · বাতিল হয়েছে'
};

const dhakaFormatter = new Intl.DateTimeFormat('bn-BD', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' });

function OrderTime({ label, value }) {
  if (!value) return null;
  return <p className="track-order-date">{`${label}: ${dhakaFormatter.format(new Date(value))} (বাংলাদেশ সময়)`}</p>;
}

export default function TrackPage() {
  const [searchParams] = useSearchParams();
  const inputRef = useRef(null);
  const initialSearch = searchParams.get('order_id') || searchParams.get('phone') || '';
  const [value, setValue] = useState(initialSearch);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // { message, error } | { orders }

  const lookupOrder = useCallback(async rawValue => {
    const searchValue = rawValue.trim();
    const isOrderId = /^SC-/i.test(searchValue);
    const phoneDigits = searchValue.replace(/\D/g, '');
    if (isOrderId && !/^SC-\d{8}-(?:\d{5}|[1-9]\d{3,})$/.test(searchValue.toUpperCase())) {
      setResult({ message: 'সঠিক অর্ডার আইডি লিখুন। উদাহরণ: SC-20261024-1041', error: true });
      inputRef.current?.focus();
      return;
    }
    if (!isOrderId && (phoneDigits.length < 8 || phoneDigits.length > 15)) {
      setResult({ message: 'সঠিক অর্ডার আইডি অথবা ৮–১৫ সংখ্যার যোগাযোগ নম্বর লিখুন।', error: true });
      inputRef.current?.focus();
      return;
    }

    setBusy(true);
    setResult({ message: 'অর্ডারের তথ্য খোঁজা হচ্ছে…' });
    try {
      const { orders } = await apiRequest(`/track?q=${encodeURIComponent(searchValue)}`);
      if (!orders?.length) {
        setResult({
          message: isOrderId
            ? 'এই আইডিতে কোনো পেইড অর্ডার পাওয়া যায়নি। আইডিটি আবার যাচাই করুন।'
            : 'এই নম্বরে কোনো পেইড অর্ডার পাওয়া যায়নি। নম্বরটি যাচাই করুন।',
          error: true
        });
        return;
      }
      setResult({ orders });
    } catch (error) {
      console.error('Could not track the order.', error);
      setResult({ message: error.status === 429 ? error.message : 'অর্ডারের তথ্য আনা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।', error: true });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (initialSearch) lookupOrder(initialSearch);
  }, [initialSearch, lookupOrder]);

  useEffect(() => {
    document.title = 'Track your order | SMMCaptain.xyz';
  }, []);

  return (
    <>
      <SiteHeader variant="inner" />
      <SiteNotice />
      <main className="track-main">
        <section className="track-card" aria-labelledby="trackTitle">
          <div className="track-icon" aria-hidden="true">↗</div>
          <p className="track-eyebrow">ORDER SUPPORT</p>
          <h1 id="trackTitle">Track your order</h1>
          <p className="track-intro">অর্ডার আইডি অথবা অর্ডারের সময় দেওয়া যোগাযোগ নম্বর দিয়ে আপনার অর্ডারের অবস্থা দেখুন।</p>
          <form className="track-form" onSubmit={event => { event.preventDefault(); lookupOrder(value); }}>
            <label htmlFor="orderId">অর্ডার আইডি বা যোগাযোগ নম্বর</label>
            <div className="track-input-row">
              <input id="orderId" ref={inputRef} name="orderId" type="text" placeholder="SC-20261024-1041 অথবা 017XXXXXXXX"
                autoComplete="off" maxLength={32} required value={value} onChange={event => setValue(event.target.value)} />
              <button className="primary" type="submit" disabled={busy}>{busy ? 'খোঁজা হচ্ছে…' : 'অর্ডার স্টেটাস দেখুন'}</button>
            </div>
            <p className="track-hint">নম্বর দিয়ে খুঁজলে নতুন অর্ডার আগে দেখানো হবে।</p>
          </form>

          {result && (
            <div className={`track-result${result.error ? ' error' : ''}`} role="status" aria-live="polite">
              {result.orders ? (
                <>
                  <p className="track-result-title">{result.orders.length === 1 ? 'অর্ডার পাওয়া গেছে' : `আপনার অর্ডারসমূহ (${result.orders.length})`}</p>
                  {result.orders.map(order => (
                    <article className="track-order-item" key={order.orderNumber}>
                      <div className="track-order-top">
                        <strong className="track-order-number">{order.orderNumber}</strong>
                        <span className={`track-order-status status-${order.status || 'pending'}`}>{STATUS_LABELS[order.status] || STATUS_LABELS.pending}</span>
                      </div>
                      <OrderTime label="জমা দেওয়ার সময়" value={order.createdAt} />
                      <OrderTime label="কাজ শুরু হয়েছে" value={order.processingStartedAt} />
                      <OrderTime label="সম্ভাব্য সম্পন্নের সময়" value={order.completionAt} />
                      <OrderTime label="সম্পন্ন হয়েছে" value={order.completedAt} />
                      {order.status === 'cancelled' && order.cancellationReason && (
                        <p className="track-cancellation-reason">{`বাতিলের কারণ: ${order.cancellationReason}`}</p>
                      )}
                    </article>
                  ))}
                </>
              ) : (
                <p className="track-result-title">{result.message}</p>
              )}
            </div>
          )}
        </section>
      </main>
    </>
  );
}
