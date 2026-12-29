import { Order, WhatsAppMessage } from '../models/index.js';
import { ORDER_STATUSES } from '../models/Order.js';
import { budgetSummary } from './adminOrderService.js';
import { newOrderTotals } from './salesService.js';
import { getActiveProvider } from './whatsapp/configService.js';
import { campaignSummary } from '../utils/campaign.js';
import { round2 } from '../utils/validate.js';

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

/** UTC instants for the start of today and of this month in Dhaka time. */
function dhakaPeriodStarts(now) {
  const local = new Date(now + DHAKA_OFFSET_MS);
  const today = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - DHAKA_OFFSET_MS;
  const month = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - DHAKA_OFFSET_MS;
  return { today: new Date(today), month: new Date(month) };
}

/** Everything the admin dashboard shows, in one request. */
export async function dashboardSummary(now = Date.now()) {
  const { today, month } = dhakaPeriodStarts(now);
  const paid = { paymentStatus: 'paid' };
  const online = { ...paid, paymentMethod: { $ne: 'offline' } };
  const weekAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);

  const [statusRows, ordersToday, ordersThisMonth, revenueRows, recent, budget, waRows, failedWeek, sentToday, provider, newOrders] = await Promise.all([
    Order.aggregate([{ $match: paid }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Order.countDocuments({ ...paid, createdAt: { $gte: today } }),
    Order.countDocuments({ ...paid, createdAt: { $gte: month } }),
    Order.aggregate([
      { $match: { ...online, paymentAmount: { $type: 'number' } } },
      {
        $group: {
          _id: null,
          total: { $sum: '$paymentAmount' },
          month: { $sum: { $cond: [{ $gte: ['$createdAt', month] }, '$paymentAmount', 0] } }
        }
      }
    ]),
    Order.find(paid).sort({ createdAt: -1 }).limit(6)
      .select('orderNumber status createdAt customerPhone details.customerName details.days details.dailyBudgetUsd paymentMethod renewals')
      .lean(),
    budgetSummary(now),
    WhatsAppMessage.aggregate([
      { $match: { status: { $in: ['pending', 'scheduled', 'processing'] } } },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]),
    WhatsAppMessage.countDocuments({ status: 'failed', createdAt: { $gte: weekAgo } }),
    WhatsAppMessage.countDocuments({ status: { $in: ['sent', 'delivered'] }, sentAt: { $gte: today } }),
    getActiveProvider(),
    newOrderTotals(now)
  ]);

  const byStatus = Object.fromEntries(ORDER_STATUSES.map(status => [status, 0]));
  for (const row of statusRows) if (row._id in byStatus) byStatus[row._id] = row.count;
  const waiting = Object.fromEntries(waRows.map(row => [row._id, row.count]));

  return {
    orders: {
      total: Object.values(byStatus).reduce((sum, count) => sum + count, 0),
      byStatus,
      today: ordersToday,
      thisMonth: ordersThisMonth
    },
    revenue: {
      totalBdt: round2(revenueRows[0]?.total ?? 0),
      thisMonthBdt: round2(revenueRows[0]?.month ?? 0)
    },
    budget,
    newOrders,
    recentOrders: recent.map(order => ({
      id: String(order._id),
      orderNumber: order.orderNumber,
      status: order.status,
      createdAt: order.createdAt,
      customerName: order.details?.customerName || '',
      customerPhone: order.customerPhone,
      days: order.details?.days ?? null,
      dailyBudgetUsd: order.details?.dailyBudgetUsd ?? null,
      renewed: order.renewals?.length ? { totalDays: campaignSummary(order)?.totalDays, totalUsd: campaignSummary(order)?.totalUsd } : null,
      offline: order.paymentMethod === 'offline'
    })),
    whatsapp: {
      provider: provider.provider,
      providerReady: Boolean(provider.provider),
      providerIssue: provider.provider ? null : provider.reason,
      scheduled: waiting.scheduled ?? 0,
      queued: (waiting.pending ?? 0) + (waiting.processing ?? 0),
      sentToday,
      failedThisWeek: failedWeek
    }
  };
}
