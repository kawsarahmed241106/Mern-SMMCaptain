import mongoose from 'mongoose';
import { campaignSummary } from '../utils/campaign.js';
import { baseSchemaOptions } from './plugins.js';

export const ORDER_STATUSES = ['pending', 'processing', 'partial', 'completed', 'cancelled'];
export const PAYMENT_STATUSES = ['unpaid', 'creating', 'pending', 'paid', 'failed', 'cancelled'];

// Orders exist only after a verified payment or an admin-created offline order.
const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    createdAt: { type: Date, default: Date.now, index: true },
    customerPhone: { type: String, required: true },
    // Digits only, used to search/track by phone however the number was typed.
    customerPhoneDigits: { type: String, required: true, index: true },
    adWhatsapp: { type: String, default: '' },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ORDER_STATUSES, default: 'pending' },

    // The checkout token that paid for this order (unique: finalisation is idempotent).
    paymentToken: { type: String, unique: true, sparse: true, select: false },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'unpaid' },
    paymentInvoiceId: { type: String, default: null },
    paymentAmount: { type: Number, default: null },
    paymentMethod: { type: String, default: null },
    paymentTransactionId: { type: String, default: null },
    paymentAttemptedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },

    processingStartedAt: { type: Date, default: null },
    completionAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    cancellationReason: { type: String, default: null },
    partialReason: { type: String, default: null },
    // Optional extra text the admin adds to a Partial or Cancelled notification.
    statusNote: { type: String, default: null },
    // When the current status was entered (part of the notification idempotency key).
    statusChangedAt: { type: Date, default: null },
    // WhatsApp message types this order may send, chosen by the admin for offline orders.
    // Absent (online orders) = every message.
    whatsappMessages: { type: [String], default: undefined },
    // The ad campaign's ID in Meta Ads Manager, typed by the admin. Admin-only, optional.
    campaignId: { type: String, default: null },
    // Profit in BDT for each ad dollar, entered by the admin. Admin-only: never sent to customers.
    profitPerUsd: { type: Number, default: null },
    // Ads Renew: extra days after the original period (details.days × details.dailyBudgetUsd).
    renewals: [{
      _id: false,
      days: { type: Number, required: true },
      dailyBudgetUsd: { type: Number, required: true },
      renewedAt: { type: Date, required: true },
      // null = same as the order's profitPerUsd
      profitPerUsd: { type: Number, default: null },
      renewedBy: { type: String, default: null },
      // Only when a completed order was renewed: its campaign had ended and started again.
      previousEndedAt: { type: Date, default: null },
      restartedAt: { type: Date, default: null }
    }]
  },
  baseSchemaOptions
);

// Periods and totals including renewals (utils/campaign.js), part of every order response.
orderSchema.virtual('campaign').get(function campaign() { return campaignSummary(this); });

orderSchema.index({ paymentStatus: 1, createdAt: -1 });
orderSchema.index({ status: 1, completionAt: 1 });

export const Order = mongoose.model('Order', orderSchema, 'orders');
