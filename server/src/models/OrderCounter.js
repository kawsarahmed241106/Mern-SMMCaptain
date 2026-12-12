import mongoose from 'mongoose';

// Per-day order sequence (Dhaka date "YYYYMMDD" -> last number used).
const orderCounterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    lastNumber: { type: Number, required: true }
  },
  { versionKey: false }
);

export const OrderCounter = mongoose.model('OrderCounter', orderCounterSchema, 'order_counters');
