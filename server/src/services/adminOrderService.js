import mongoose from 'mongoose';
import { Order, WhatsAppMessage } from '../models/index.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/httpError.js';
import { digitsOnly, normalizeAdminPhone } from '../utils/phone.js';
import { cleanString, isFacebookVideoLink, isMoneyString, isWholeDays, parseProfitPerUsd, round2 } from '../utils/validate.js';
import { campaignEnd, campaignSummary, remainingBudget } from '../utils/campaign.js';
import { parseDhakaLocal } from '../utils/time.js';
import { nextOrderNumber } from './orderNumberService.js';
import { afterOrderCreated, afterScheduleChange } from './orderAutomation.js';
import { toWhatsappNumber } from '../utils/phone.js';
import { ORDER_MESSAGE_TYPES } from './whatsapp/messageService.js';

const assertObjectId = (id, label = 'Order') => {
  if (!mongoose.isValidObjectId(id)) throw notFound(`${label} not found.`);
};

/** Optional Campaign ID: undefined = not sent, null = empty. */
function parseCampaignId(value) {
  if (value === undefined) return undefined;
  const id = String(value ?? '').trim();
  if (id.length > 100) throw badRequest('Campaign ID must be 100 characters or fewer.');
  return id || null;
}

/** All paid orders, newest first, or the ones matching an order number, id or WhatsApp number, or all or part of a Campaign ID. */
export async function listOrders({ search, campaignId } = {}) {
  const query = String(search ?? '').trim();
  const filter = { paymentStatus: 'paid' };
  const campaign = parseCampaignId(campaignId);
  if (campaign) filter.campaignId = { $regex: campaign.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  let limit = 0; // MongoDB treats 0 as no limit
  if (query) {
    if (/^SC-/i.test(query)) {
      filter.orderNumber = query.toUpperCase();
      limit = 1;
    } else if (mongoose.isValidObjectId(query) && /^[0-9a-f]{24}$/i.test(query)) {
      filter._id = query;
      limit = 1;
    } else {
      const phone = normalizeAdminPhone(query);
      if (!phone) throw badRequest('Enter a valid WhatsApp number or an Order ID such as SC-1452.');
      filter.customerPhoneDigits = digitsOnly(phone);
    }
  }
  return Order.find(filter).sort({ createdAt: -1 }).limit(limit);
}

/** Remaining USD budget: all pending orders, plus processing balances that drop by one daily budget every 24 hours. */
export async function budgetSummary(now = Date.now()) {
  const orders = await Order.find({ paymentStatus: 'paid', status: { $in: ['pending', 'processing'] } })
    .select('status details processingStartedAt renewals')
    .lean();
  let pendingAdBudget = 0;
  let processingRemainingBalance = 0;
  for (const order of orders) {
    if (order.status === 'pending') pendingAdBudget += campaignSummary(order)?.totalUsd ?? 0;
    else processingRemainingBalance += remainingBudget(order, now);
  }
  return { pendingAdBudget: round2(pendingAdBudget), processingRemainingBalance: round2(processingRemainingBalance) };
}

/** Admin edit of an order's contact and campaign fields. */
export async function updateOrder(orderId, input) {
  assertObjectId(orderId);

  const order = await Order.findOne({ _id: orderId, paymentStatus: 'paid' });
  if (!order) throw notFound('Order not found.');
  const details = { ...(order.details || {}) };
  const update = {};

  if (input.customerPhone !== undefined) {
    const phone = normalizeAdminPhone(input.customerPhone);
    if (!phone) throw badRequest('Enter a valid customer WhatsApp number.');
    update.customerPhone = phone;
    update.customerPhoneDigits = digitsOnly(phone);
  }
  if (input.adWhatsapp !== undefined) {
    const adWhatsapp = String(input.adWhatsapp ?? '').trim();
    if (adWhatsapp.length > 24) throw badRequest('Ad recipient WhatsApp number is too long.');
    update.adWhatsapp = adWhatsapp;
  }
  if (input.customerName !== undefined) {
    const name = cleanString(input.customerName, 120);
    details.customerName = name || null;
  }
  if (input.orderDescription !== undefined) details.orderDescription = cleanString(input.orderDescription, 2000);
  if (input.postLink !== undefined) details.postLink = cleanString(input.postLink, 2000) || null;
  if (input.days !== undefined && input.days !== '' && input.days !== null) {
    if (!isWholeDays(input.days) || Number(input.days) < 1 || Number(input.days) > 365) {
      throw badRequest('Duration must be a whole number between 1 and 365 days.');
    }
    details.days = Number(input.days);
  }
  if (input.dailyBudgetUsd !== undefined && input.dailyBudgetUsd !== '' && input.dailyBudgetUsd !== null) {
    const budget = Number(input.dailyBudgetUsd);
    const minimum = details.source === 'admin_offline' ? 0.01 : 2;
    if (!isMoneyString(input.dailyBudgetUsd) || budget < minimum || budget > 1000) {
      throw badRequest(`Daily boost budget must be between $${minimum.toFixed(2)} and $1,000.00 USD.`);
    }
    details.dailyBudgetUsd = budget;
  }
  if (Number.isFinite(Number(details.days)) && Number.isFinite(Number(details.dailyBudgetUsd))) {
    details.totalBudgetUsd = round2(Number(details.days) * Number(details.dailyBudgetUsd));
  }
  update.details = details;
  const profit = parseProfitPerUsd(input.profitPerUsd);
  if (profit !== undefined) update.profitPerUsd = profit;
  const campaignId = parseCampaignId(input.campaignId);
  if (campaignId !== undefined) update.campaignId = campaignId;

  if (input.processingStartedAtLocal) {
    if (order.status !== 'processing') throw badRequest('The start time can only be changed while the order is Processing.');
    const startedAt = parseDhakaLocal(input.processingStartedAtLocal);
    if (!startedAt) throw badRequest('Enter a valid processing start date and time.');
    if (startedAt.getTime() > Date.now() + 60000) throw badRequest('The processing start time cannot be in the future.');
    update.processingStartedAt = startedAt;
  }

  const startedAt = update.processingStartedAt || order.processingStartedAt;
  if (order.status === 'processing' && startedAt && Number(details.days) >= 1) {
    const restart = order.renewals.find(renewal => renewal.restartedAt);
    if (restart && startedAt > restart.previousEndedAt) throw badRequest('The start time must be before the order was renewed.');
    update.completionAt = campaignEnd({ details, renewals: order.renewals, processingStartedAt: startedAt, status: 'processing' }) ?? order.completionAt;
  }

  const saved = await Order.findOneAndUpdate({ _id: order._id, status: order.status, [`renewals.${order.renewals.length}`]: { $exists: false } }, { $set: update }, { returnDocument: 'after' });
  if (!saved) throw conflict('This order was changed by someone else. Refresh and try again.');

  // Messages still waiting to be sent go to the new number.
  if (update.customerPhone && update.customerPhone !== order.customerPhone) {
    await WhatsAppMessage.updateMany(
      { order: saved._id, type: { $ne: 'custom' }, status: { $in: ['scheduled', 'pending'] } },
      { $set: { phone: toWhatsappNumber(saved.customerPhone) } }
    );
  }
  if (saved.status === 'processing' && saved.completionAt?.getTime() !== order.completionAt?.getTime()) {
    await afterScheduleChange(saved);
  }
  return saved;
}

/** Records an order taken outside the website: starts Pending and already paid. */
export async function createOfflineOrder(input) {
  const phone = normalizeAdminPhone(input.customerPhone);
  if (!phone) throw badRequest('Enter a valid customer WhatsApp number.');
  const customerName = cleanString(input.customerName, 500);
  if (customerName.length > 120) throw badRequest('Customer name is too long.');
  const orderDescription = typeof input.orderDescription === 'string' ? input.orderDescription.trim() : '';
  if (orderDescription.length > 2000) throw badRequest('Order details must be 2000 characters or fewer.');
  const days = Number(input.durationDays);
  if (!Number.isInteger(days) || days < 1 || days > 365) throw badRequest('Duration must be between 1 and 365 days.');
  const daily = Number(input.dailyBudgetUsd);
  if (!Number.isFinite(daily) || daily <= 0 || daily > 1000 || round2(daily) !== daily) {
    throw badRequest('Daily boost budget must be greater than $0 and no more than $1,000.00 USD, with up to two decimal places.');
  }
  const facebookVideoLink = cleanString(input.facebookVideoLink, 2001);
  if (!isFacebookVideoLink(facebookVideoLink)) throw badRequest('Enter a valid HTTPS Facebook video or fb.watch link.');

  // Which WhatsApp messages this order sends; missing = all (older admin clients).
  let whatsappMessages;
  if (input.whatsappMessages !== undefined) {
    if (!Array.isArray(input.whatsappMessages) || input.whatsappMessages.some(type => !ORDER_MESSAGE_TYPES.includes(type))) {
      throw badRequest('Choose WhatsApp messages from the list.');
    }
    whatsappMessages = ORDER_MESSAGE_TYPES.filter(type => input.whatsappMessages.includes(type));
  }

  const order = await Order.create({
    orderNumber: await nextOrderNumber(),
    customerPhone: phone,
    customerPhoneDigits: digitsOnly(phone),
    adWhatsapp: '',
    details: {
      source: 'admin_offline',
      customerName: customerName || null,
      orderDescription,
      postLink: facebookVideoLink,
      days,
      dailyBudgetUsd: daily,
      totalBudgetUsd: round2(daily * days),
      paymentMethodLabel: 'Offline payment'
    },
    status: 'pending',
    paymentStatus: 'paid',
    paymentMethod: 'offline',
    paidAt: new Date(),
    statusChangedAt: new Date(),
    whatsappMessages,
    campaignId: parseCampaignId(input.campaignId) ?? null,
    profitPerUsd: parseProfitPerUsd(input.profitPerUsd) ?? null
  });
  await afterOrderCreated(order);
  return order;
}

/** Permanently deletes an order after the admin re-enters their password. */
export async function deleteOrder(orderId, admin, password) {
  assertObjectId(orderId);
  if (!password || !(await admin.verifyPassword(password))) {
    // 403, not 401: the session is still valid, only this confirmation failed.
    throw forbidden('Password was not accepted. Check your admin password and try again.');
  }
  const order = await Order.findByIdAndDelete(orderId);
  if (!order) throw notFound('Order not found.');
  // Keep the message history, but nothing more is sent for a deleted order.
  await WhatsAppMessage.updateMany(
    { order: order._id, status: { $in: ['scheduled', 'pending'] } },
    { $set: { status: 'cancelled', cancelledAt: new Date(), error: 'Order was deleted.' } }
  );
  return order;
}
