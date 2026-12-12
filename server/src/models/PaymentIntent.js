import mongoose from 'mongoose';
import { baseSchemaOptions } from './plugins.js';
import { PAYMENT_STATUSES } from './Order.js';

// Unpaid form submissions. An Order is created only after the gateway confirms payment.
const paymentIntentSchema = new mongoose.Schema(
  {
    checkoutToken: { type: String, required: true, unique: true },
    createdAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true, index: true },
    customerPhone: { type: String, required: true },
    adWhatsapp: { type: String, default: '' },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'unpaid' },
    paymentInvoiceId: { type: String, default: null },
    paymentUrl: { type: String, default: null },
    paymentAmount: { type: Number, required: true },
    paymentMethod: { type: String, default: null },
    paymentTransactionId: { type: String, default: null },
    paymentAttemptedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    createdOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null }
  },
  baseSchemaOptions
);

paymentIntentSchema.index(
  { paymentInvoiceId: 1 },
  { unique: true, partialFilterExpression: { paymentInvoiceId: { $type: 'string' } } }
);

export const PaymentIntent = mongoose.model('PaymentIntent', paymentIntentSchema, 'payment_intents');
