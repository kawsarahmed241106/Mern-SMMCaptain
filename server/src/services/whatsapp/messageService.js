// WhatsApp message queue + log. Every message is a MongoDB document, so scheduled messages,
// reminders and retries survive server restarts. Sending claims one message atomically
// (status → processing), which also guarantees a message is never sent twice.
import { EventEmitter } from 'node:events';
import mongoose from 'mongoose';
import { MESSAGE_STATUSES, MESSAGE_TYPES, Order, WHATSAPP_PROVIDERS, WhatsAppMessage } from '../../models/index.js';
import { badRequest, conflict, notFound } from '../../utils/httpError.js';
import { logger } from '../../utils/logger.js';
import { toWhatsappNumber } from '../../utils/phone.js';
import { DAY_MS, HOUR_MS, parseDhakaLocal } from '../../utils/time.js';
import { campaignSummary } from '../../utils/campaign.js';
import { cleanString } from '../../utils/validate.js';
import { getActiveProvider } from './configService.js';
import { ProviderError } from './providers.js';
import { getTemplate, orderVariables, renderTemplate, sampleOrder } from './templateService.js';

export const MAX_ATTEMPTS = 5;
const SEND_LOCK_MS = 2 * 60 * 1000;
const BATCH_SIZE = 25;
const retryDelay = attempt => Math.min(30, 2 ** (attempt - 1)) * 60 * 1000; // 1, 2, 4, 8 … minutes

/** Emits 'due' when a message should go out now, so the worker does not wait for its next tick. */
export const queueEvents = new EventEmitter();

// Order messages that are only valid while the order is still in this status.
const REQUIRED_STATUS = {
  order_processing: 'processing',
  order_completed: 'completed',
  order_partial: 'partial',
  order_cancelled: 'cancelled',
  order_renewed: 'processing',
  expiry_reminder: 'processing'
};

async function createMessage(fields) {
  const now = new Date();
  const scheduledAt = fields.scheduledAt || now;
  const isFuture = scheduledAt.getTime() > now.getTime();
  try {
    const message = await WhatsAppMessage.create({
      ...fields,
      status: isFuture ? 'scheduled' : 'pending',
      scheduledAt,
      nextAttemptAt: scheduledAt,
      createdAt: now
    });
    if (!isFuture) queueEvents.emit('due');
    return { message, created: true };
  } catch (error) {
    if (error?.code !== 11000 || !fields.dedupeKey) throw error;
    // Same event already queued: never create a duplicate.
    return { message: await WhatsAppMessage.findOne({ dedupeKey: fields.dedupeKey }), created: false };
  }
}

// ---------------- Order notifications ----------------

/**
 * Queues the template message for an order event. `eventTime` makes the idempotency key,
 * so repeating the same status change can never send the same message twice.
 */
/** Order messages an admin can switch on or off for an offline order. */
export const ORDER_MESSAGE_TYPES = ['order_confirmation', 'order_processing', 'expiry_reminder', 'order_completed', 'order_cancelled', 'order_partial'];

/**
 * Online orders send every message; an offline order only the ones the admin picked.
 * The renewal message is not on that list: the admin decides it each time they renew.
 */
export const orderAllowsMessage = (order, type) => type === 'order_renewed' || !Array.isArray(order.whatsappMessages) || order.whatsappMessages.includes(type);

export async function notifyOrder(order, type, eventTime = order.statusChangedAt || order.createdAt) {
  if (!orderAllowsMessage(order, type)) return null;
  const template = await getTemplate(type);
  if (!template.enabled) return null;
  const phone = toWhatsappNumber(order.customerPhone);
  if (!phone) {
    logger.warn(`Order ${order.orderNumber}: no valid WhatsApp number, ${type} not sent.`);
    return null;
  }
  const dedupeKey = type === 'order_confirmation'
    ? `order:${order._id}:order_confirmation`
    : `order:${order._id}:${type}:${new Date(eventTime).getTime()}`;
  const { message } = await createMessage({
    type,
    dedupeKey,
    order: order._id,
    orderNumber: order.orderNumber,
    customerName: order.details?.customerName || '',
    phone,
    body: renderTemplate(template.body, orderVariables(order)),
    context: { status: REQUIRED_STATUS[type] || null }
  });
  return message;
}

/** When the reminder for this completion time is due: 24 h before, or 6 h before for 1-day orders. */
export function reminderTimeFor(order) {
  if (!order.completionAt) return null;
  const lead = (campaignSummary(order)?.reminderHours ?? 24) * HOUR_MS;
  return new Date(new Date(order.completionAt).getTime() - lead);
}

/** Cancels every not-yet-sent expiry reminder of an order. */
export async function cancelOrderReminders(orderId, reason = 'Order changed before the reminder time.') {
  await WhatsAppMessage.updateMany(
    { order: orderId, type: 'expiry_reminder', status: { $in: ['scheduled', 'pending'] } },
    { $set: { status: 'cancelled', cancelledAt: new Date(), error: reason } }
  );
}

/**
 * (Re)plans the expiry reminder for a Processing order's current completion time.
 * Reminders planned for an older completion time are cancelled.
 */
export async function scheduleExpiryReminder(order) {
  if (order.status !== 'processing' || !order.completionAt || !orderAllowsMessage(order, 'expiry_reminder')) {
    await cancelOrderReminders(order._id);
    return null;
  }
  const completionMs = new Date(order.completionAt).getTime();
  await WhatsAppMessage.updateMany(
    { order: order._id, type: 'expiry_reminder', status: { $in: ['scheduled', 'pending'] }, 'context.completionAt': { $ne: completionMs } },
    { $set: { status: 'cancelled', cancelledAt: new Date(), error: 'Completion time changed; a new reminder was scheduled.' } }
  );
  if (completionMs <= Date.now()) return null; // already over: no reminder
  const template = await getTemplate('expiry_reminder');
  if (!template.enabled) return null;
  const phone = toWhatsappNumber(order.customerPhone);
  if (!phone) return null;
  const remindAt = reminderTimeFor(order);
  const { message } = await createMessage({
    type: 'expiry_reminder',
    dedupeKey: `order:${order._id}:expiry_reminder:${completionMs}`,
    order: order._id,
    orderNumber: order.orderNumber,
    customerName: order.details?.customerName || '',
    phone,
    body: renderTemplate(template.body, orderVariables(order)),
    // A reminder whose time has passed (e.g. the order was edited) goes out right away.
    scheduledAt: remindAt.getTime() > Date.now() ? remindAt : new Date(),
    context: { status: 'processing', completionAt: completionMs }
  });
  return message;
}

// ---------------- Sending ----------------

/** Re-checks an order message right before sending. Returns a reason to cancel it, or null. */
async function staleReason(message) {
  if (!message.order) return null;
  const order = await Order.findById(message.order);
  if (!order) return { reason: 'The order was deleted.' };
  const required = REQUIRED_STATUS[message.type];
  if (required && order.status !== required) return { reason: `Order is now "${order.status}", so this message is no longer relevant.` };
  if (message.type === 'expiry_reminder') {
    if (!order.completionAt || order.completionAt.getTime() !== Number(message.context?.completionAt)) {
      return { reason: 'The completion time changed after this reminder was scheduled.' };
    }
    if (order.completionAt.getTime() <= Date.now()) return { reason: 'The order already reached its completion time.' };
    const template = await getTemplate('expiry_reminder');
    if (!template.enabled) return { reason: 'The expiry reminder template is disabled.' };
    return { order, body: renderTemplate(template.body, orderVariables(order)) }; // fresh data
  }
  return null;
}

async function finish(id, set) {
  await WhatsAppMessage.updateOne({ _id: id, status: 'processing' }, { $set: { lockedUntil: null, ...set } });
}

async function sendClaimed(message) {
  const check = await staleReason(message);
  if (check?.reason) return finish(message._id, { status: 'cancelled', cancelledAt: new Date(), error: check.reason });

  const active = await getActiveProvider();
  if (!active.provider) return finish(message._id, { status: 'failed', error: active.reason });

  const body = check?.body || message.body;
  try {
    const result = await active.client.send(active.settings, { phone: message.phone, body });
    await finish(message._id, {
      status: 'sent',
      body,
      provider: active.provider,
      sentAt: new Date(),
      providerMessageId: result.providerMessageId,
      apiResponse: result.response,
      error: null
    });
  } catch (error) {
    const providerError = error instanceof ProviderError ? error : new ProviderError(error.message);
    const retry = providerError.retryable && message.attemptCount < MAX_ATTEMPTS;
    await finish(message._id, {
      status: retry ? 'pending' : 'failed',
      provider: active.provider,
      nextAttemptAt: new Date(Date.now() + retryDelay(message.attemptCount)),
      apiResponse: providerError.response,
      error: retry
        ? `Attempt ${message.attemptCount} of ${MAX_ATTEMPTS} failed, retrying: ${providerError.message}`
        : providerError.message
    });
    logger.warn(`WhatsApp ${message.type} to ${message.phone} failed (attempt ${message.attemptCount}): ${providerError.message}`);
  }
}

/**
 * Messages stuck in "processing" (the server stopped mid-send) are marked failed, not resent:
 * WhatsApp may already have delivered them. An admin can retry them from the log.
 */
async function releaseInterrupted() {
  await WhatsAppMessage.updateMany(
    { status: 'processing', lockedUntil: { $lte: new Date() } },
    { $set: { status: 'failed', lockedUntil: null, error: 'Sending was interrupted (server restart). Check WhatsApp before retrying.' } }
  );
}

/** Sends every due message. Called by the background worker. */
export async function processDueMessages() {
  await releaseInterrupted();
  for (let count = 0; count < BATCH_SIZE; count++) {
    const now = new Date();
    const message = await WhatsAppMessage.findOneAndUpdate(
      { status: { $in: ['pending', 'scheduled'] }, nextAttemptAt: { $lte: now } },
      { $set: { status: 'processing', lockedUntil: new Date(now.getTime() + SEND_LOCK_MS) }, $inc: { attemptCount: 1 } },
      { sort: { nextAttemptAt: 1 }, returnDocument: 'after' }
    );
    if (!message) return;
    await sendClaimed(message);
  }
  queueEvents.emit('due'); // more left: keep going
}

// ---------------- Delivery receipts (webhooks) ----------------

const STATUS_RANK = { sent: 1, delivered: 2 };

/** Applies a provider delivery receipt: 'sent' | 'delivered' | 'read' | 'failed'. Never moves backwards. */
export async function applyDeliveryStatus(providerMessageId, status, { error, raw } = {}) {
  if (!providerMessageId) return;
  const message = await WhatsAppMessage.findOne({ providerMessageId });
  if (!message) return;
  const now = new Date();
  const set = {};
  if (status === 'failed') {
    set.status = 'failed';
    set.error = error || 'WhatsApp reported that the message could not be delivered.';
  } else if (status === 'read') {
    set.status = 'delivered';
    set.readAt = now;
    if (!message.deliveredAt) set.deliveredAt = now;
  } else if (status === 'delivered') {
    if ((STATUS_RANK[message.status] || 0) <= STATUS_RANK.delivered) set.status = 'delivered';
    set.deliveredAt = message.deliveredAt || now;
  } else {
    return;
  }
  if (raw) set['context.lastReceipt'] = raw;
  await WhatsAppMessage.updateOne({ _id: message._id }, { $set: set });
}

// ---------------- Admin: custom messages, log, retry ----------------

const assertId = id => {
  if (!mongoose.isValidObjectId(id)) throw notFound('Message not found.');
};

function parseRecipient(value) {
  const phone = toWhatsappNumber(value);
  if (!phone) throw badRequest('Enter a WhatsApp number with 8 to 15 digits, e.g. 01712345678 or +8801712345678.');
  return phone;
}

function parseBody(value) {
  const body = cleanString(value, 4001);
  if (!body || body.length > 4000) throw badRequest('Enter a message between 1 and 4000 characters.');
  return body;
}

function parseFutureTime(sendAtLocal) {
  const at = parseDhakaLocal(sendAtLocal);
  if (!at) throw badRequest('Choose a date and time.');
  if (at.getTime() <= Date.now()) throw badRequest('Choose a future date and time (Bangladesh time).');
  return at;
}

/** Sends now (`sendAtLocal` empty) or schedules a message to any number. */
export async function createCustomMessage({ phone, message, title, sendAtLocal, customerName, orderNumber }, admin) {
  const recipient = parseRecipient(phone);
  const body = parseBody(message);
  const scheduledAt = sendAtLocal ? parseFutureTime(sendAtLocal) : new Date();
  let order = null;
  const number = cleanString(orderNumber, 40).toUpperCase();
  if (number) {
    order = await Order.findOne({ orderNumber: number }).select('_id orderNumber details');
    if (!order) throw badRequest(`Order ${number} was not found.`);
  }
  const { message: created } = await createMessage({
    type: 'custom',
    phone: recipient,
    body,
    title: cleanString(title, 120),
    customerName: cleanString(customerName, 120) || order?.details?.customerName || '',
    order: order?._id ?? null,
    orderNumber: order?.orderNumber ?? null,
    scheduledAt,
    createdBy: admin?.email || 'admin'
  });
  return created;
}

/** Edits a scheduled message before it is sent. */
export async function updateScheduledMessage(id, { phone, message, title, sendAtLocal }) {
  assertId(id);
  const set = {};
  if (phone !== undefined) set.phone = parseRecipient(phone);
  if (message !== undefined) set.body = parseBody(message);
  if (title !== undefined) set.title = cleanString(title, 120);
  if (sendAtLocal !== undefined) {
    set.scheduledAt = parseFutureTime(sendAtLocal);
    set.nextAttemptAt = set.scheduledAt;
  }
  const updated = await WhatsAppMessage.findOneAndUpdate({ _id: id, status: 'scheduled' }, { $set: set }, { returnDocument: 'after' });
  if (!updated) throw conflict('Only messages that are still scheduled can be edited.');
  return updated;
}

export async function cancelMessage(id) {
  assertId(id);
  const updated = await WhatsAppMessage.findOneAndUpdate(
    { _id: id, status: { $in: ['scheduled', 'pending'] } },
    { $set: { status: 'cancelled', cancelledAt: new Date(), error: 'Cancelled by an admin.' } },
    { returnDocument: 'after' }
  );
  if (!updated) throw conflict('This message is already being sent, was sent, or is no longer scheduled.');
  return updated;
}

/** Puts a failed message back in the queue (an explicit admin decision). */
export async function retryMessage(id) {
  assertId(id);
  const now = new Date();
  const updated = await WhatsAppMessage.findOneAndUpdate(
    { _id: id, status: 'failed' },
    { $set: { status: 'pending', nextAttemptAt: now, attemptCount: 0, error: null } },
    { returnDocument: 'after' }
  );
  if (!updated) throw conflict('Only failed messages can be retried.');
  queueEvents.emit('due');
  return updated;
}

/** Message log with filters; dates are Dhaka calendar days ("YYYY-MM-DD"). */
export async function listMessages(query = {}) {
  const filter = {};
  if (MESSAGE_TYPES.includes(query.type)) filter.type = query.type;
  if (MESSAGE_STATUSES.includes(query.status)) filter.status = query.status;
  if (WHATSAPP_PROVIDERS.includes(query.provider)) filter.provider = query.provider;
  const orderNumber = cleanString(query.orderId, 40).toUpperCase();
  if (orderNumber) filter.orderNumber = orderNumber;
  const phone = cleanString(query.phone, 24);
  if (phone) {
    const digits = toWhatsappNumber(phone);
    if (!digits) throw badRequest('Enter a valid WhatsApp number to filter by.');
    filter.phone = digits;
  }
  const from = parseDhakaLocal(`${cleanString(query.from, 10)}T00:00`);
  const to = parseDhakaLocal(`${cleanString(query.to, 10)}T00:00`);
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = from;
    if (to) filter.createdAt.$lt = new Date(to.getTime() + DAY_MS);
  }
  // scope=scheduled: still waiting to go out; scope=sent: finished (sent, delivered or failed).
  if (query.scope === 'scheduled') filter.status = { $in: ['scheduled', 'pending', 'processing'] };
  if (query.scope === 'sent') filter.status = { $in: ['sent', 'delivered', 'failed'] };

  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 50));
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const sort = query.scope === 'scheduled' ? { scheduledAt: 1 }
    : query.scope === 'sent' ? { sentAt: -1, scheduledAt: -1 }
      : { createdAt: -1 };
  const [messages, total] = await Promise.all([
    WhatsAppMessage.find(filter).sort(sort).skip((page - 1) * limit).limit(limit),
    WhatsAppMessage.countDocuments(filter)
  ]);
  return { messages, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}

/** Sends a template with sample (or real order) data to a test number right away. */
export async function sendTestTemplate({ body, phone, orderNumber }, admin) {
  const recipient = parseRecipient(phone);
  const text = parseBody(body);
  let order = null;
  const number = cleanString(orderNumber, 40).toUpperCase();
  if (number) {
    order = await Order.findOne({ orderNumber: number });
    if (!order) throw badRequest(`Order ${number} was not found.`);
  }
  const { message } = await createMessage({
    type: 'test',
    phone: recipient,
    title: 'Template test',
    body: renderTemplate(text, orderVariables(order || sampleOrder({ renewed: /\{\{\s*renewed_/.test(text) }))),
    createdBy: admin?.email || 'admin'
  });
  return message;
}
