import mongoose from 'mongoose';

// Order number sequence: _id "order" -> last number used (SC-1452, SC-1453, …).
// Older per-day documents ("YYYYMMDD") belong to the previous SC-YYYYMMDD-NNNN format.
const orderCounterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    lastNumber: { type: Number, required: true }
  },
  { versionKey: false }
);

export const OrderCounter = mongoose.model('OrderCounter', orderCounterSchema, 'order_counters');
