import { Order } from '../models/index.js';
import { normalizeSearchPhone } from '../utils/phone.js';

// SC-1452 (current) or SC-20261211-1041 (orders made before the switch).
export const ORDER_NUMBER_PATTERN = /^SC-(?:\d{8}-(?:\d{5}|[1-9]\d{3,})|[1-9]\d{3,})$/;

// Only status and timing are public: never the phone number or campaign details.
const PUBLIC_FIELDS = 'orderNumber createdAt status processingStartedAt completionAt completedAt cancellationReason';

const toPublic = order => ({
  orderNumber: order.orderNumber,
  createdAt: order.createdAt,
  status: order.status,
  processingStartedAt: order.processingStartedAt,
  completionAt: order.completionAt,
  completedAt: order.completedAt,
  cancellationReason: order.status === 'cancelled' ? order.cancellationReason : null
});

/** Finds paid orders by order number ("SC-…") or by the customer's WhatsApp number. */
export async function trackOrders(search) {
  const value = String(search ?? '').trim();
  if (!value || value.length > 64) return [];

  if (/^SC-/i.test(value)) {
    const orderNumber = value.toUpperCase();
    if (!ORDER_NUMBER_PATTERN.test(orderNumber)) return [];
    const order = await Order.findOne({ orderNumber, paymentStatus: 'paid' }).select(PUBLIC_FIELDS).lean();
    return order ? [toPublic(order)] : [];
  }

  const phoneDigits = normalizeSearchPhone(value);
  if (!phoneDigits) return [];
  const orders = await Order.find({ customerPhoneDigits: phoneDigits, paymentStatus: 'paid' })
    .select(PUBLIC_FIELDS)
    .sort({ createdAt: -1, orderNumber: -1 })
    .limit(100)
    .lean();
  return orders.map(toPublic);
}
