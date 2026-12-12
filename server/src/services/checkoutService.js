import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Order, PaymentIntent } from '../models/index.js';
import { badRequest, conflict, HttpError, notFound } from '../utils/httpError.js';
import { logger } from '../utils/logger.js';
import { digitsOnly, normalizeSearchPhone } from '../utils/phone.js';
import { cleanString, round2 } from '../utils/validate.js';
import { DAY_MS } from '../utils/time.js';
import { sanitizeCheckoutDetails } from './orderDetails.js';
import { getSettings, resolveDollarRate } from './settingsService.js';
import { nextOrderNumber } from './orderNumberService.js';
import { createCharge, verifyInvoice } from './uddoktapayService.js';
import { afterOrderCreated } from './orderAutomation.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertCheckoutToken(token) {
  if (typeof token !== 'string' || !UUID_PATTERN.test(token)) throw badRequest('Invalid payment token.');
}

/**
 * Step 1: stores the submitted form as a private, unpaid checkout intent.
 * The amount is always computed here from the budget and the admin dollar rate.
 */
export async function createCheckoutIntent({ customerPhone, adWhatsapp, details: rawDetails }) {
  const phone = cleanString(customerPhone, 24);
  // Stored with the same rules the tracking search uses, so "01…" and "+880…" find the same order.
  const phoneDigits = normalizeSearchPhone(phone);
  if (!phoneDigits) throw badRequest('A valid customer WhatsApp number is required.');

  const { details, dailyBudgetUsd, days } = sanitizeCheckoutDetails(rawDetails);
  const dollarRate = resolveDollarRate(await getSettings());
  const totalBudgetBdt = round2(dailyBudgetUsd * days * dollarRate);
  Object.assign(details, {
    totalBudgetUsd: round2(dailyBudgetUsd * days),
    dollarRate,
    totalBudgetBdt
  });

  const intent = await PaymentIntent.create({
    checkoutToken: crypto.randomUUID(),
    expiresAt: new Date(Date.now() + DAY_MS),
    customerPhone: phoneDigits,
    adWhatsapp: cleanString(adWhatsapp, 24),
    details,
    paymentAmount: totalBudgetBdt
  });
  return { checkoutId: intent.id, checkoutToken: intent.checkoutToken, expiresAt: intent.expiresAt, amount: totalBudgetBdt };
}

function resultUrl(checkoutId, checkoutToken) {
  return `${env.publicSiteUrl}/payment-result?checkout_id=${encodeURIComponent(checkoutId)}&checkout_token=${encodeURIComponent(checkoutToken)}`;
}

/** Step 2: creates (or reuses) the UddoktaPay payment link for a checkout intent. */
export async function createPaymentLink({ checkoutId, checkoutToken }) {
  if (!mongoose.isValidObjectId(checkoutId)) throw badRequest('Invalid checkout reference.');
  assertCheckoutToken(checkoutToken);

  const intent = await PaymentIntent.findOne({ _id: checkoutId, checkoutToken });
  if (!intent) throw notFound('Payment session not found. Submit the form again.');
  if (intent.createdOrderId || intent.paymentStatus === 'paid') {
    throw conflict('Payment is already complete and the order has been submitted.');
  }
  if (intent.expiresAt.getTime() <= Date.now()) throw new HttpError(410, 'This payment session expired. Please submit the form again.');
  if (intent.paymentStatus === 'pending' && intent.paymentUrl) return { paymentUrl: intent.paymentUrl, checkoutId: intent.id };
  if (intent.paymentStatus === 'creating') throw conflict('A payment link is already being prepared. Please wait a moment.');

  const { dailyBudgetUsd, days, dollarRate } = intent.details || {};
  const expected = round2(Number(dailyBudgetUsd) * Number(days) * Number(dollarRate));
  if (!Number.isFinite(expected) || expected !== round2(intent.paymentAmount)) {
    throw badRequest('The saved payment amount is invalid. Please submit the form again.');
  }

  // Claim the intent so two tabs cannot create two charges at once.
  const claimed = await PaymentIntent.findOneAndUpdate(
    { _id: intent._id, paymentStatus: { $in: ['unpaid', 'failed', 'cancelled'] } },
    { $set: { paymentStatus: 'creating', paymentAttemptedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!claimed) throw conflict('A payment attempt is already in progress. Refresh and try again.');

  try {
    const redirectUrl = resultUrl(intent.id, checkoutToken);
    const paymentUrl = await createCharge({
      amount: intent.paymentAmount,
      checkoutId: intent.id,
      redirectUrl,
      cancelUrl: `${redirectUrl}&payment=cancelled`
    });
    await PaymentIntent.updateOne({ _id: intent._id, paymentStatus: 'creating' }, { $set: { paymentStatus: 'pending', paymentUrl } });
    return { paymentUrl, checkoutId: intent.id };
  } catch (error) {
    logger.error('UddoktaPay checkout creation failed:', error.message);
    await PaymentIntent.updateOne({ _id: intent._id, paymentStatus: 'creating' }, { $set: { paymentStatus: 'failed' } });
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, 'Could not create a UddoktaPay payment link. Please try again.');
  }
}

/**
 * Creates the paid order for a verified checkout. Safe to call repeatedly:
 * the order's unique payment token guarantees a single order per checkout.
 */
export async function finalizePaidOrder(intent, { invoiceId, paymentMethod, transactionId }) {
  if (intent.createdOrderId) {
    if (intent.paymentInvoiceId && intent.paymentInvoiceId !== invoiceId) {
      throw conflict('This payment session was finalized with a different invoice.');
    }
    const existing = await Order.findById(intent.createdOrderId);
    if (!existing) throw notFound('The finalized order could not be found.');
    return { order: existing, created: false };
  }

  let order = await Order.findOne({ paymentToken: intent.checkoutToken });
  let created = false;
  if (!order) {
    try {
      order = await Order.create({
        orderNumber: await nextOrderNumber(),
        customerPhone: intent.customerPhone,
        customerPhoneDigits: digitsOnly(intent.customerPhone),
        adWhatsapp: intent.adWhatsapp,
        details: intent.details,
        status: 'pending',
        paymentToken: intent.checkoutToken,
        paymentStatus: 'paid',
        paymentInvoiceId: invoiceId,
        paymentAmount: intent.paymentAmount,
        paymentMethod: paymentMethod || null,
        paymentTransactionId: transactionId || null,
        paymentAttemptedAt: intent.paymentAttemptedAt,
        paidAt: new Date(),
        statusChangedAt: new Date()
      });
      created = true;
    } catch (error) {
      if (error?.code !== 11000) throw error;
      order = await Order.findOne({ paymentToken: intent.checkoutToken });
      if (!order) throw error;
    }
  }

  await PaymentIntent.updateOne(
    { _id: intent._id },
    {
      $set: {
        paymentStatus: 'paid',
        paymentInvoiceId: invoiceId,
        paymentMethod: paymentMethod || null,
        paymentTransactionId: transactionId || null,
        paidAt: new Date(),
        createdOrderId: order._id
      }
    }
  );
  // The confirmation message is idempotent per order, so a repeated verify cannot send it twice.
  if (created) await afterOrderCreated(order);
  return { order, created };
}

/** Step 3: verifies the invoice with UddoktaPay and finalises the order when paid. */
export async function verifyCheckoutPayment({ invoiceId: rawInvoiceId, checkoutToken }) {
  const invoiceId = typeof rawInvoiceId === 'string' ? rawInvoiceId.trim() : '';
  if (!invoiceId || invoiceId.length > 200 || !/^[\w-]+$/.test(invoiceId)) throw badRequest('Invalid payment reference.');
  assertCheckoutToken(checkoutToken);

  const intent = await PaymentIntent.findOne({ checkoutToken });
  if (!intent) throw notFound('Payment session not found.');

  if (intent.createdOrderId && intent.paymentStatus === 'paid' && intent.paymentInvoiceId === invoiceId) {
    const paidOrder = await Order.findById(intent.createdOrderId).select('orderNumber');
    if (!paidOrder) throw new HttpError(500, 'The paid order could not be loaded.');
    return { paymentStatus: 'paid', orderNumber: paidOrder.orderNumber };
  }
  if (!intent.paymentAmount) throw conflict('This payment session has no valid amount.');

  const payment = await verifyInvoice(invoiceId);
  const metadataCheckoutId = String(payment.metadata?.checkout_id ?? payment.metadata?.order_id ?? '');
  if (metadataCheckoutId !== intent.id) throw new HttpError(403, 'Payment reference does not match this checkout.');

  const amount = Number(payment.amount);
  if (!Number.isFinite(amount) || Math.abs(amount - Number(intent.paymentAmount)) > 0.01) {
    throw conflict('The verified payment amount does not match this checkout.');
  }

  const gatewayStatus = String(payment.status ?? '').toUpperCase();
  if (gatewayStatus === 'COMPLETED') {
    const { order } = await finalizePaidOrder(intent, {
      invoiceId,
      paymentMethod: typeof payment.payment_method === 'string' ? payment.payment_method : null,
      transactionId: typeof payment.transaction_id === 'string' ? payment.transaction_id : null
    });
    return { paymentStatus: 'paid', orderNumber: order.orderNumber };
  }
  if (gatewayStatus === 'PENDING') {
    await PaymentIntent.updateOne({ _id: intent._id }, { $set: { paymentInvoiceId: invoiceId, paymentStatus: 'pending' } });
    return { paymentStatus: 'pending' };
  }
  await PaymentIntent.updateOne(
    { _id: intent._id },
    { $set: { paymentInvoiceId: invoiceId, paymentStatus: gatewayStatus === 'CANCELLED' ? 'cancelled' : 'failed' } }
  );
  return { paymentStatus: 'unpaid' };
}
