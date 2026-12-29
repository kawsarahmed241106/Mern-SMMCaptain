import { Order, ORDER_STATUSES } from '../models/index.js';
import { badRequest, conflict, notFound } from '../utils/httpError.js';
import { cleanString, isMoneyString, isWholeDays, parseProfitPerUsd } from '../utils/validate.js';
import { campaignEnd } from '../utils/campaign.js';
import { DAY_MS } from '../utils/time.js';
import { afterOrderRenewed, afterStatusChange } from './orderAutomation.js';

export function campaignDays(details) {
  const days = Number(details?.days);
  return Number.isInteger(days) && days >= 1 && days <= 365 ? days : null;
}

/** Timer fields that change when an order moves into `nextStatus`. */
export function timerFieldsFor(order, nextStatus, now = new Date()) {
  if (nextStatus === order.status) return {};
  if (nextStatus === 'processing') {
    const days = campaignDays(order.details);
    if (!days) throw badRequest('Cannot start processing: order duration must be between 1 and 365 days.');
    // The whole campaign starts now, so its renewals simply follow the original period again.
    const renewals = (order.renewals ?? []).map(({ days: extraDays, dailyBudgetUsd, renewedAt, renewedBy, profitPerUsd }) => (
      { days: extraDays, dailyBudgetUsd, renewedAt, renewedBy, profitPerUsd, previousEndedAt: null, restartedAt: null }));
    const started = { details: order.details, renewals, processingStartedAt: now, status: 'processing' };
    return {
      processingStartedAt: now,
      completionAt: campaignEnd(started) ?? new Date(now.getTime() + days * DAY_MS),
      completedAt: null,
      ...(renewals.length ? { renewals } : {})
    };
  }
  if (nextStatus === 'partial') return { completionAt: null, completedAt: null };
  if (nextStatus === 'completed') return { completedAt: order.completedAt || now };
  return {};
}

/**
 * Changes an order's status: validates, applies timer fields, saves only if nobody changed
 * the status meanwhile, then runs the WhatsApp automation for the new status.
 * Partial needs `partialReason`, Cancelled needs `cancellationReason`; `statusNote` is optional extra text.
 */
export async function changeOrderStatus(orderId, nextStatus, { cancellationReason, partialReason, statusNote, profitPerUsd } = {}) {
  if (!ORDER_STATUSES.includes(nextStatus)) throw badRequest('Choose a valid order status.');
  const order = await Order.findOne({ _id: orderId, paymentStatus: 'paid' });
  if (!order) throw notFound('Order not found.');

  const now = new Date();
  const update = timerFieldsFor(order, nextStatus, now);
  update.status = nextStatus;
  if (nextStatus !== order.status) update.statusChangedAt = now;
  const profit = parseProfitPerUsd(profitPerUsd);
  if (profit !== undefined) update.profitPerUsd = profit;

  if (nextStatus === 'cancelled') {
    const reason = cancellationReason === undefined ? order.cancellationReason : cleanString(cancellationReason, 1000);
    if (!reason) throw badRequest('Enter a cancellation reason.');
    update.cancellationReason = reason;
  } else if (cancellationReason !== undefined) {
    update.cancellationReason = cleanString(cancellationReason, 1000) || null;
  }
  if (nextStatus === 'partial') {
    const reason = partialReason === undefined ? order.partialReason : cleanString(partialReason, 1000);
    if (!reason) throw badRequest('Enter the reason the order was only partially completed.');
    update.partialReason = reason;
  }
  if (['partial', 'cancelled'].includes(nextStatus)) {
    if (statusNote !== undefined) update.statusNote = cleanString(statusNote, 1000) || null;
    else if (nextStatus !== order.status) update.statusNote = null;
  }

  const saved = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status },
    { $set: update },
    { returnDocument: 'after' }
  );
  if (!saved) throw conflict('This order was changed by someone else. Refresh and try again.');
  await afterStatusChange(saved, order.status);
  return saved;
}

const MAX_RENEWALS = 100;

/**
 * Ads Renew: adds days at the current daily rate, or at a new one when `dailyBudgetUsd` is given.
 * A Processing order continues with the new days after its current ones; a Completed order goes back
 * to Processing and the new days start now. `renewalCount` is how many renewals the admin saw, so a
 * repeated or outdated request cannot renew twice. `notify: false` skips the WhatsApp message.
 */
export async function renewOrder(orderId, { days, dailyBudgetUsd, profitPerUsd, renewalCount, notify = true } = {}, admin) {
  const order = await Order.findOne({ _id: orderId, paymentStatus: 'paid' });
  if (!order) throw notFound('Order not found.');
  if (!['processing', 'completed'].includes(order.status)) throw badRequest('Only Processing or Completed orders can be renewed.');
  if (!isWholeDays(days) || Number(days) < 1 || Number(days) > 365) throw badRequest('Days to add must be a whole number between 1 and 365.');
  if (!campaignEnd({ details: order.details, processingStartedAt: new Date(), status: 'processing' })) {
    throw badRequest('Set a valid duration and daily budget with Edit order before renewing.');
  }
  const count = order.renewals.length;
  if (renewalCount !== undefined && Number(renewalCount) !== count) throw conflict('This order was already renewed. Refresh and check it before renewing again.');
  if (count >= MAX_RENEWALS) throw badRequest('This order has been renewed too many times. Create a new order instead.');

  let rate = Number(order.renewals.at(-1)?.dailyBudgetUsd ?? order.details.dailyBudgetUsd);
  if (dailyBudgetUsd !== undefined && dailyBudgetUsd !== null && dailyBudgetUsd !== '') {
    const minimum = order.details.source === 'admin_offline' ? 0.01 : 2;
    rate = Number(dailyBudgetUsd);
    if (!isMoneyString(dailyBudgetUsd) || rate < minimum || rate > 1000) {
      throw badRequest(`The new daily budget must be between $${minimum.toFixed(2)} and $1,000.00 USD.`);
    }
  }

  const now = new Date();
  const renewal = { days: Number(days), dailyBudgetUsd: rate, renewedAt: now, profitPerUsd: parseProfitPerUsd(profitPerUsd) ?? null, renewedBy: admin?.email ?? null, previousEndedAt: null, restartedAt: null };
  const update = {};
  if (order.status === 'completed') {
    renewal.restartedAt = now;
    renewal.previousEndedAt = order.completedAt ?? order.completionAt ?? now;
    Object.assign(update, { status: 'processing', statusChangedAt: now, completedAt: null });
  }
  if (!order.processingStartedAt) {
    // Completed without ever being started: only the renewed days run.
    if (order.status === 'processing') throw badRequest('Set the processing start time with Edit order before renewing.');
    update.processingStartedAt = now;
    renewal.previousEndedAt = now;
  }
  update.completionAt = campaignEnd({
    details: order.details,
    status: 'processing',
    processingStartedAt: update.processingStartedAt ?? order.processingStartedAt,
    renewals: [...order.renewals, renewal]
  });

  const saved = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status, completionAt: order.completionAt, [`renewals.${count}`]: { $exists: false } },
    { $set: update, $push: { renewals: renewal } },
    { returnDocument: 'after' }
  );
  if (!saved) throw conflict('This order was changed by someone else. Refresh and try again.');
  await afterOrderRenewed(saved, { notify: notify !== false });
  return saved;
}
