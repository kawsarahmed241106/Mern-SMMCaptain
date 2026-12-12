import mongoose from 'mongoose';
import { baseSchemaOptions } from './plugins.js';

/**
 * UddoktaPay settings saved from Admin → Uddokta (single document, _id 'uddoktapay').
 * An empty field falls back to the matching UDDOKTAPAY_* environment variable.
 */
const paymentConfigSchema = new mongoose.Schema(
  {
    _id: { type: String },
    baseUrl: { type: String, default: '' },
    apiKey: { type: String, default: '' }, // encrypted (utils/crypto.js)
    billingEmail: { type: String, default: '' },
    customerName: { type: String, default: '' },
    lastTest: {
      ok: { type: Boolean, default: null },
      message: { type: String, default: '' },
      testedAt: { type: Date, default: null }
    },
    updatedAt: { type: Date, default: Date.now }
  },
  { ...baseSchemaOptions, _id: false }
);

export const PaymentConfig = mongoose.model('PaymentConfig', paymentConfigSchema, 'payment_config');
