import { OrderCounter } from '../models/index.js';
import { dhakaDateKey } from '../utils/time.js';

const FIRST_DAILY_NUMBER = 1041;

/**
 * Atomically reserves the next order number for today (Dhaka time): SC-YYYYMMDD-1041, -1042, …
 */
export async function nextOrderNumber(now = new Date()) {
  const dateKey = dhakaDateKey(now);
  const counter = await OrderCounter.collection.findOneAndUpdate(
    { _id: dateKey },
    [{
      $set: {
        lastNumber: {
          $max: [{ $add: [{ $ifNull: ['$lastNumber', FIRST_DAILY_NUMBER - 1] }, 1] }, FIRST_DAILY_NUMBER]
        }
      }
    }],
    { upsert: true, returnDocument: 'after' }
  );
  return `SC-${dateKey}-${counter.lastNumber}`;
}
