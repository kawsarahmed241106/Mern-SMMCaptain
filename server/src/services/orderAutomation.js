// Connects order events to WhatsApp automation. A messaging problem is logged and never
// blocks the order change itself; the message log in the admin panel shows what happened.
import { logger } from '../utils/logger.js';
import { cancelOrderReminders, notifyOrder, scheduleExpiryReminder } from './whatsapp/messageService.js';

const STATUS_MESSAGES = {
  processing: 'order_processing',
  completed: 'order_completed',
  partial: 'order_partial',
  cancelled: 'order_cancelled'
};

async function safely(label, task) {
  try {
    await task();
  } catch (error) {
    logger.error(`WhatsApp automation failed (${label}):`, error);
  }
}

/** A new paid online order, or a new offline order (status Pending). */
export const afterOrderCreated = order => safely(`order ${order.orderNumber} created`, () => notifyOrder(order, 'order_confirmation'));

/** The order entered a new status. */
export async function afterStatusChange(order, previousStatus) {
  if (order.status === previousStatus) return;
  await safely(`order ${order.orderNumber} → ${order.status}`, async () => {
    if (order.status === 'processing') await scheduleExpiryReminder(order);
    else await cancelOrderReminders(order._id, `Order moved to ${order.status}.`);
    const type = STATUS_MESSAGES[order.status];
    if (type) await notifyOrder(order, type, order.statusChangedAt);
  });
}

/** Ads Renew: re-plan the reminder for the new end and tell the customer (unless the admin opted out). */
export async function afterOrderRenewed(order, { notify }) {
  await safely(`order ${order.orderNumber} renewed: reminder`, () => scheduleExpiryReminder(order));
  if (notify) await safely(`order ${order.orderNumber} renewed`, () => notifyOrder(order, 'order_renewed', order.renewals.at(-1).renewedAt));
}

/** Duration or start time changed: re-plan the reminder for the new completion time. */
export const afterScheduleChange = order => safely(`order ${order.orderNumber} rescheduled`, () => scheduleExpiryReminder(order));
