import { Order, ORDER_STATUSES } from '../models/index.js';
import { badRequest, conflict, notFound } from '../utils/httpError.js';
import { cleanString } from '../utils/validate.js';
import { DAY_MS } from '../utils/time.js';
import { afterStatusChange } from './orderAutomation.js';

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
    return {
      processingStartedAt: now,
      completionAt: new Date(now.getTime() + days * DAY_MS),
      completedAt: null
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
export async function changeOrderStatus(orderId, nextStatus, { cancellationReason, partialReason, statusNote } = {}) {
  if (!ORDER_STATUSES.includes(nextStatus)) throw badRequest('Choose a valid order status.');
  const order = await Order.findOne({ _id: orderId, paymentStatus: 'paid' });
  if (!order) throw notFound('Order not found.');

  const now = new Date();
  const update = timerFieldsFor(order, nextStatus, now);
  update.status = nextStatus;
  if (nextStatus !== order.status) update.statusChangedAt = now;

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
