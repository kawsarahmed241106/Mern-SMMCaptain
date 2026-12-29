import mongoose from 'mongoose';
import { baseSchemaOptions } from './plugins.js';

export const WHATSAPP_PROVIDERS = ['green_api', 'meta_cloud'];

export const MESSAGE_TYPES = [
  'order_confirmation',
  'order_processing',
  'order_completed',
  'order_partial',
  'order_cancelled',
  'order_renewed',
  'expiry_reminder',
  'custom',
  'test'
];

// pending: due now (or waiting for a retry) · scheduled: due later · processing: being sent
// sent / delivered: accepted by WhatsApp · failed · cancelled
export const MESSAGE_STATUSES = ['pending', 'scheduled', 'processing', 'sent', 'delivered', 'failed', 'cancelled'];

/** Single document (_id 'whatsapp') with both providers' settings. Secrets are encrypted (utils/crypto.js). */
const whatsAppConfigSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'whatsapp' },
    activeProvider: { type: String, enum: [...WHATSAPP_PROVIDERS, null], default: null },
    greenApi: {
      apiUrl: { type: String, default: 'https://api.green-api.com' },
      idInstance: { type: String, default: '' },
      apiTokenInstance: { type: String, default: '' }, // encrypted
      webhookToken: { type: String, default: '' } // encrypted
    },
    metaCloud: {
      apiVersion: { type: String, default: 'v21.0' },
      businessAccountId: { type: String, default: '' },
      phoneNumberId: { type: String, default: '' },
      accessToken: { type: String, default: '' }, // encrypted
      appSecret: { type: String, default: '' }, // encrypted
      webhookVerifyToken: { type: String, default: '' } // encrypted
    },
    lastTest: {
      provider: { type: String, default: null },
      ok: { type: Boolean, default: null },
      message: { type: String, default: '' },
      testedAt: { type: Date, default: null }
    },
    updatedAt: { type: Date, default: Date.now }
  },
  { ...baseSchemaOptions, _id: false }
);

export const WhatsAppConfig = mongoose.model('WhatsAppConfig', whatsAppConfigSchema, 'whatsapp_config');

const messageTemplateSchema = new mongoose.Schema(
  {
    _id: { type: String }, // template key, e.g. "order_processing"
    enabled: { type: Boolean, default: true },
    body: { type: String, required: true },
    updatedAt: { type: Date, default: Date.now }
  },
  { ...baseSchemaOptions, _id: false }
);

export const MessageTemplate = mongoose.model('MessageTemplate', messageTemplateSchema, 'whatsapp_templates');

/**
 * One WhatsApp message: the queue entry and its log record at the same time.
 * The worker claims due messages atomically, so they survive restarts and never send twice.
 */
const whatsAppMessageSchema = new mongoose.Schema(
  {
    type: { type: String, enum: MESSAGE_TYPES, required: true },
    status: { type: String, enum: MESSAGE_STATUSES, required: true },
    // Idempotency key: the same order event can only ever create one message.
    dedupeKey: { type: String, default: undefined },

    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    orderNumber: { type: String, default: null },
    customerName: { type: String, default: '' },
    phone: { type: String, required: true }, // international digits
    title: { type: String, default: '' },
    body: { type: String, required: true },
    // Order-dependent context checked again before sending (e.g. the completion time a reminder was planned for).
    context: { type: mongoose.Schema.Types.Mixed, default: {} },

    provider: { type: String, enum: [...WHATSAPP_PROVIDERS, null], default: null },
    scheduledAt: { type: Date, required: true },
    nextAttemptAt: { type: Date, required: true },
    attemptCount: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    readAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    providerMessageId: { type: String, default: null },
    apiResponse: { type: mongoose.Schema.Types.Mixed, default: null },
    error: { type: String, default: null },
    createdBy: { type: String, default: 'system' },
    createdAt: { type: Date, default: Date.now }
  },
  baseSchemaOptions
);

whatsAppMessageSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
whatsAppMessageSchema.index({ status: 1, nextAttemptAt: 1 });
whatsAppMessageSchema.index({ order: 1, type: 1, status: 1 });
whatsAppMessageSchema.index({ createdAt: -1 });
whatsAppMessageSchema.index({ providerMessageId: 1 }, { sparse: true });

export const WhatsAppMessage = mongoose.model('WhatsAppMessage', whatsAppMessageSchema, 'whatsapp_messages');
