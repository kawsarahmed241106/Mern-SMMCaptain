import { OrderCounter } from '../models/index.js';

const COUNTER_ID = 'order';
export const FIRST_ORDER_NUMBER = 1452;

/** Atomically reserves the next order number: SC-1452, SC-1453, … (one sequence for all orders). */
export async function nextOrderNumber() {
  const counter = await OrderCounter.collection.findOneAndUpdate(
    { _id: COUNTER_ID },
    [{
      $set: {
        lastNumber: {
          $max: [{ $add: [{ $ifNull: ['$lastNumber', FIRST_ORDER_NUMBER - 1] }, 1] }, FIRST_ORDER_NUMBER]
        }
      }
    }],
    { upsert: true, returnDocument: 'after' }
  );
  return `SC-${counter.lastNumber}`;
}
