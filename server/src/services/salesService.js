// New order dollars and profit per Dhaka day. An order counts on the day it was placed and each
// renewal on the day it was made. Cancelled orders are left out.
import { Order } from '../models/index.js';
import { campaignPeriods } from '../utils/campaign.js';
import { badRequest } from '../utils/httpError.js';
import { dayKey, dayOf, dayStart, parseDay } from '../utils/time.js';
import { round2 } from '../utils/validate.js';

const COUNTED = { paymentStatus: 'paid', status: { $ne: 'cancelled' } };

/** Every order and renewal made from `firstDay` to `lastDay` (day numbers, inclusive). */
async function salesBetween(firstDay, lastDay) {
  const range = { $gte: dayStart(firstDay), $lt: dayStart(lastDay + 1) };
  const orders = await Order.find({ ...COUNTED, $or: [{ createdAt: range }, { renewals: { $elemMatch: { renewedAt: range } } }] })
    .select('orderNumber createdAt status processingStartedAt completedAt statusChangedAt profitPerUsd renewals details.days details.dailyBudgetUsd')
    .sort({ createdAt: 1 })
    .lean();
  return orders.flatMap(order => (campaignPeriods(order) ?? []).map((period, index) => {
    const renewal = index ? order.renewals[index - 1] : null;
    const rate = renewal?.profitPerUsd ?? order.profitPerUsd ?? null;
    // A Partial order only earned profit on the days that ran.
    const earnedDays = order.status === 'partial' ? period.runDays : period.days;
    return {
      orderNumber: order.orderNumber,
      day: dayOf(renewal ? renewal.renewedAt : order.createdAt),
      isRenewal: Boolean(renewal),
      usd: period.days * period.dailyUsd,
      profitBdt: rate === null ? null : earnedDays * period.dailyUsd * rate
    };
  })).filter(sale => sale.day >= firstDay && sale.day <= lastDay);
}

const countSales = sales => ({
  orders: sales.filter(sale => !sale.isRenewal).length,
  renewals: sales.filter(sale => sale.isRenewal).length
});

/** `profit` covers only the orders that have a profit per dollar; older orders have none and are not counted. */
function total(sales) {
  const withProfit = sales.filter(sale => sale.profitBdt !== null);
  return {
    totalUsd: round2(sales.reduce((sum, sale) => sum + sale.usd, 0)),
    ...countSales(sales),
    profit: { totalBdt: round2(withProfit.reduce((sum, sale) => sum + sale.profitBdt, 0)), ...countSales(withProfit) }
  };
}

/** Dashboard cards; "last 7 / 30 days" include today. */
export async function newOrderTotals(now = Date.now()) {
  const today = dayOf(now);
  const sales = await salesBetween(today - 29, today);
  const since = (first, last = today) => total(sales.filter(sale => sale.day >= first && sale.day <= last));
  return { date: dayKey(today), today: since(today), yesterday: since(today - 1, today - 1), last7Days: since(today - 6), last30Days: since(today - 29) };
}

/** New orders on one date (YYYY-MM-DD). */
export async function newOrdersOn(date) {
  const day = parseDay(String(date ?? ''));
  return { date: dayKey(day), ...total(await salesBetween(day, day)) };
}

/** Per-day order dollars and profit for a year. Days without orders are left out. */
export async function salesReport(year, now = Date.now()) {
  const today = dayKey(dayOf(now));
  const currentYear = Number(today.slice(0, 4));
  const first = await Order.findOne(COUNTED).sort({ createdAt: 1 }).select('createdAt').lean();
  const firstDate = first ? dayKey(dayOf(first.createdAt)) : today;
  const chosen = year === undefined ? currentYear : Number(year);
  if (!Number.isInteger(chosen) || chosen < 2000 || chosen > currentYear) throw badRequest('Choose a valid year.');

  const days = new Map();
  for (const sale of await salesBetween(parseDay(`${chosen}-01-01`), parseDay(`${chosen}-12-31`))) {
    const date = dayKey(sale.day);
    const entry = days.get(date) ?? { date, orders: 0, renewals: 0, totalUsd: 0, profitBdt: 0 };
    entry[sale.isRenewal ? 'renewals' : 'orders'] += 1;
    entry.totalUsd = round2(entry.totalUsd + sale.usd);
    // Orders without a profit per dollar add nothing here.
    entry.profitBdt = round2(entry.profitBdt + (sale.profitBdt ?? 0));
    days.set(date, entry);
  }
  return {
    year: chosen,
    today,
    firstDate,
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
  };
}
