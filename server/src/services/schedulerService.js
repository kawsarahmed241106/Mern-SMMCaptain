// Background worker (every SCHEDULER_INTERVAL_MS, default 10 s, plus immediately when a
// message is queued). All state lives in MongoDB, so nothing is lost when the server restarts:
//  1. completes Processing orders whose expected completion time has passed,
//  2. sends due WhatsApp messages (order notifications, expiry reminders, custom messages).
import { env } from '../config/env.js';
import { Order } from '../models/index.js';
import { logger } from '../utils/logger.js';
import { afterStatusChange } from './orderAutomation.js';
import { processDueMessages, queueEvents } from './whatsapp/messageService.js';

export async function completeFinishedCampaigns(now = new Date()) {
  const due = await Order.find({ status: 'processing', completionAt: { $ne: null, $lte: now } })
    .sort({ completionAt: 1 })
    .limit(100)
    .select('_id');
  let completed = 0;
  for (const { _id } of due) {
    // Conditional on still being Processing: a Partial or Cancelled order is never auto-completed.
    const order = await Order.findOneAndUpdate(
      { _id, status: 'processing', completionAt: { $ne: null, $lte: now } },
      { $set: { status: 'completed', completedAt: now, statusChangedAt: now } },
      { returnDocument: 'after' }
    );
    if (order) {
      completed++;
      await afterStatusChange(order, 'processing');
    }
  }
  return completed;
}

export async function runSchedulerTick() {
  await completeFinishedCampaigns();
  await processDueMessages();
}

let timer = null;
let running = false;
let again = false;

async function tick() {
  if (running) {
    again = true; // run once more after the current pass
    return;
  }
  running = true;
  try {
    do {
      again = false;
      await runSchedulerTick();
    } while (again);
  } catch (error) {
    logger.error('Scheduler run failed:', error);
  } finally {
    running = false;
  }
}

const onDue = () => setImmediate(tick);

export function startScheduler() {
  if (timer) return;
  timer = setInterval(tick, env.schedulerIntervalMs);
  timer.unref?.();
  queueEvents.on('due', onDue);
  tick();
  logger.info(`Scheduler started (every ${env.schedulerIntervalMs / 1000}s).`);
}

export function stopScheduler() {
  if (timer) clearInterval(timer);
  queueEvents.off('due', onDue);
  timer = null;
}
