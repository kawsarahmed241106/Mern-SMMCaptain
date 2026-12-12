import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../shared/api.js';
import { SiteHeader } from '../components/SiteHeader.jsx';
import { SiteNotice } from '../components/SiteNotice.jsx';

export default function PaymentResultPage() {
  const [params] = useSearchParams();
  const checkoutId = params.get('checkout_id');
  const invoiceId = params.get('invoice_id');
  const checkoutToken = params.get('checkout_token');
  const cancelled = params.get('payment') === 'cancelled';

  // retryMode: 'checkout' (start payment again), 'verify' (check status again) or null.
  const [state, setState] = useState({ text: 'পেমেন্ট যাচাই করা হচ্ছে…', orderNumber: '', retryMode: null });
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const show = (text, orderNumber = '', retryMode = null) => setState({ text, orderNumber, retryMode });

  const verify = useCallback(async () => {
    if (cancelled && !invoiceId) {
      show('পেমেন্ট সম্পন্ন হয়নি। পেমেন্ট সফল না হওয়া পর্যন্ত কোনো অর্ডার জমা হবে না।', '', checkoutToken && checkoutId ? 'checkout' : null);
      return;
    }
    if (!invoiceId || !checkoutToken) {
      show('পেমেন্ট রেফারেন্স পাওয়া যায়নি। এখনো কোনো অর্ডার জমা হয়নি।', '', checkoutToken && checkoutId ? 'checkout' : null);
      return;
    }
    let data;
    try {
      data = await apiRequest('/checkout/verify', { method: 'POST', body: { invoiceId, checkoutToken } });
    } catch {
      show('পেমেন্ট যাচাই করা যায়নি। পেমেন্ট নিশ্চিত না হওয়া পর্যন্ত অর্ডার জমা হবে না।', '', 'verify');
      return;
    }
    if (data?.paymentStatus === 'paid' && data.orderNumber) {
      show('পেমেন্ট সফল হয়েছে এবং আপনার অর্ডার সফলভাবে সাবমিট হয়েছে। ধন্যবাদ!', data.orderNumber);
    } else if (data?.paymentStatus === 'pending') {
      show('পেমেন্ট যাচাই চলছে। নিশ্চিত না হওয়া পর্যন্ত অর্ডার জমা হবে না। কিছুক্ষণ পর আবার দেখুন।', '', 'verify');
    } else {
      show('পেমেন্ট সম্পন্ন হয়নি, তাই কোনো অর্ডার জমা হয়নি।', '', 'checkout');
    }
  }, [cancelled, checkoutId, checkoutToken, invoiceId]);

  async function beginPaymentAgain() {
    if (!checkoutId || !checkoutToken) throw new Error('এই পেমেন্ট সেশনের রেফারেন্স পাওয়া যায়নি।');
    const data = await apiRequest('/checkout/payment-link', { method: 'POST', body: { checkoutId, checkoutToken } });
    if (!data?.paymentUrl) throw new Error('নতুন পেমেন্ট লিংক তৈরি করা যায়নি।');
    const paymentUrl = new URL(data.paymentUrl);
    if (paymentUrl.protocol !== 'https:') throw new Error('UddoktaPay নিরাপদ পেমেন্ট লিংক দেয়নি।');
    window.location.assign(paymentUrl.href);
  }

  async function handleRetry() {
    const mode = state.retryMode;
    setBusy(true);
    try {
      if (mode === 'verify') await verify();
      else await beginPaymentAgain();
    } catch (error) {
      show(error.message || 'পেমেন্ট প্রক্রিয়া করা যায়নি।', '', mode || 'checkout');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    document.title = 'পেমেন্টের অবস্থা | SMMCaptain.xyz';
    if (started.current) return;
    started.current = true;
    verify().catch(() => show('পেমেন্ট যাচাই করা যায়নি। এখনো কোনো অর্ডার জমা হয়নি।', '', 'verify'));
  }, [verify]);

  const { text, orderNumber, retryMode } = state;
  const retryLabel = busy
    ? (retryMode === 'verify' ? 'পেমেন্ট যাচাই হচ্ছে…' : 'প্রক্রিয়াধীন…')
    : (retryMode === 'verify' ? 'পেমেন্টের অবস্থা আবার দেখুন' : 'পেমেন্ট আবার চেষ্টা করুন');

  return (
    <>
      <SiteHeader variant="inner" />
      <SiteNotice />
      <main className="track-main">
        <section className="track-card" aria-live="polite">
          <div className="track-icon" aria-hidden="true">৳</div>
          <h1>পেমেন্টের অবস্থা</h1>
          <p className="track-sub">{text}</p>
          {orderNumber && (
            <>
              <p className="order-number">{`অর্ডার আইডি: ${orderNumber}`}</p>
              <div className="payment-success-help">
                <p>আপনার বুস্ট ক্যাম্পেইনের রেজাল্ট কীভাবে নিজেই দেখবেন, তা জানতে নিচের ভিডিওটি দেখুন।</p>
                <a href="https://youtu.be/uJWi-3a5Iss?si=YAQBJkZUh5u7okf0" target="_blank" rel="noopener noreferrer">বুস্টের রেজাল্ট দেখার ভিডিও</a>
              </div>
            </>
          )}
          {retryMode && (
            <button className="primary payment-return-link" type="button" disabled={busy} onClick={handleRetry}>{retryLabel}</button>
          )}
          {orderNumber && (
            <Link className="primary payment-return-link" to={`/track?order_id=${encodeURIComponent(orderNumber)}`}>অর্ডার স্টেটাস দেখুন</Link>
          )}
          <Link className="secondary payment-return-link" to="/">মূল পেজে ফিরুন</Link>
        </section>
      </main>
    </>
  );
}
