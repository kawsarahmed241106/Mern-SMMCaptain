import { env } from '../../config/env.js';
import { MessageTemplate } from '../../models/index.js';
import { badRequest, notFound } from '../../utils/httpError.js';
import { campaignSummary } from '../../utils/campaign.js';
import { formatDhakaDate, formatDhakaDateTime, formatDhakaTime } from '../../utils/time.js';

const RESULT_VIDEO = 'https://youtu.be/uJWi-3a5Iss';

// Defaults reproduce the messages customers received from the previous system.
export const TEMPLATE_DEFINITIONS = {
  order_confirmation: {
    label: 'Order placed / confirmation',
    trigger: 'A new online order is paid, or an offline order is added (status Pending).',
    body: `✅ আপনার অর্ডার সফলভাবে সাবমিট হয়েছে!

👤 {{customer_name}}
🆔 Order ID: {{order_id}}
📅 অর্ডারের তারিখ: {{order_date}}
💵 অর্ডারের মূল্য: {{order_amount}}
📌 স্ট্যাটাস: {{order_status}}
🔗 Boost Video Link: {{post_link}}

📋 অর্ডারের বিবরণ:
{{order_details}}

📦 অর্ডারের লাইভ আপডেট দেখতে ভিজিট করুন:
{{track_url}}

কোনো কিছু জানার থাকলে বা অন্য কোনো সহযোগিতার জন্য মেসেজ দিন।

ধন্যবাদ ❤️`
  },
  order_processing: {
    label: 'Order processing',
    trigger: 'An admin changes the status from Pending to Processing.',
    body: `আপনার Boost / Ad Run-এর কাজ শুরু হয়ে গেছে। সর্বোচ্চ ১–২ ঘণ্টার মধ্যে ক্যাম্পেইন অ্যাক্টিভ হয়ে যাবে। অনুগ্রহ করে কিছুক্ষণ অপেক্ষা করুন।

👤 {{customer_name}}
🆔 Order ID: {{order_id}}
⏳ মেয়াদ: {{order_duration}}
▶️ শুরু: {{processing_date}}
🏁 সম্ভাব্য সমাপ্তি: {{expected_completion_date}}, {{expected_completion_time}}
🔗 Boost Video Link: {{post_link}}

🎬 বুস্টের রেজাল্ট কীভাবে দেখবেন বুঝতে না পারলে নিচের ভিডিওটি দেখুন:
${RESULT_VIDEO}

কোনো কিছু জানার থাকলে বা সাহায্যের প্রয়োজন হলে আমাদের মেসেজ করবেন। 😊`
  },
  expiry_reminder: {
    label: 'Order expiry reminder',
    trigger: '24 hours before the expected completion (6 hours before for 1-day orders).',
    body: `আপনার Boost / Ad Campaign আগামী {{reminder_hours}} ঘণ্টার মধ্যে সম্পন্ন হয়ে যাবে।

🆔 Order ID: {{order_id}}
🏁 সমাপ্তি: {{expected_completion_date}}, {{expected_completion_time}}
Boost Video: {{post_link}}

বুস্টের সময় বা বাজেট বাড়াতে চাইলে আমাদের জানাবেন অথবা ওয়েবসাইট থেকে আবার অর্ডার করতে পারেন।
🔗 {{site_url}}

🎬 বুস্টের রেজাল্ট দেখার ভিডিও: ${RESULT_VIDEO}

কোনো কিছু জানার থাকলে বা সাহায্যের প্রয়োজন হলে আমাদের মেসেজ করবেন। 😊`
  },
  order_renewed: {
    label: 'Order renewed (Ads Renew)',
    trigger: 'An admin renews an order from its order card.',
    body: `🔄 আপনার Boost / Ad Campaign সফলভাবে রিনিউ করা হয়েছে!

👤 {{customer_name}}
🆔 Order ID: {{order_id}}
➕ নতুন মেয়াদ: {{renewed_days}}
💵 নতুন দৈনিক বাজেট: {{renewed_daily_budget}}
💰 রিনিউ বাজেট: {{renewed_budget}}

📋 সম্পূর্ণ ক্যাম্পেইন:
{{budget_breakdown}}
💰 সর্বমোট: {{total_budget}} ({{total_duration}})
🏁 সম্ভাব্য সমাপ্তি: {{expected_completion_date}}, {{expected_completion_time}}
🔗 Boost Video Link: {{post_link}}

কোনো কিছু জানার থাকলে বা সাহায্যের প্রয়োজন হলে আমাদের মেসেজ করবেন।

ধন্যবাদ ❤️`
  },
  order_completed: {
    label: 'Order completed',
    trigger: 'The expected completion time is reached, or an admin marks the order Completed.',
    body: `✅ আপনার অর্ডারটি ইতিমধ্যে সফলভাবে সম্পন্ন হয়েছে।

🔗 Boost Video Link: {{post_link}}
🆔 Order ID: {{order_id}}

🚀 আবার বুস্ট করতে এখনই ভিজিট করুন:
{{site_url}}

🎬 বুস্টের রেজাল্ট নিজেই দেখতে ভিডিওটি দেখুন:
${RESULT_VIDEO}

আমাদের সার্ভিস নেওয়ার জন্য ধন্যবাদ। ❤️`
  },
  order_partial: {
    label: 'Order partial',
    trigger: 'An admin marks the order Partial and enters a reason.',
    body: `⚠️ *আপনার অর্ডারটি আংশিক সম্পন্ন / স্থগিত করা হয়েছে।*

👤 {{customer_name}}
🆔 *Order ID:* {{order_id}}
📌 স্ট্যাটাস: {{order_status}}
📝 কারণ: {{partial_reason}}
ℹ️ {{additional_info}}

🔗 Boost Video Link: {{post_link}}

🎬 *বুস্টের রেজাল্ট নিজেই দেখতে ভিডিওটি দেখুন:*
${RESULT_VIDEO}

🚀 *আবার বুস্ট করতে এখনই ভিজিট করুন:*
{{site_url}}

আমাদের সার্ভিস নেওয়ার জন্য ধন্যবাদ। ❤️`
  },
  order_cancelled: {
    label: 'Order cancelled',
    trigger: 'An admin marks the order Cancelled and enters a reason.',
    body: `❌ আপনার অর্ডারটি ক্যানসেল করা হয়েছে।

👤 {{customer_name}}
🆔 Order ID: {{order_id}}
📌 স্ট্যাটাস: {{order_status}}
📝 ক্যানসেলের কারণ: {{cancellation_reason}}
ℹ️ {{additional_info}}
🔗 Boost Video Link: {{post_link}}

📦 বিস্তারিত আপডেট জানতে অর্ডারটি ট্র্যাক করুন:
{{track_url}}

🚀 আবার বুস্ট করতে অর্ডার করুন:
{{site_url}}

কোনো কিছু জানতে বা সাহায্যের প্রয়োজন হলে আমাদের মেসেজ করুন।

ধন্যবাদ ❤️`
  }
};

export const TEMPLATE_KEYS = Object.keys(TEMPLATE_DEFINITIONS);

export const TEMPLATE_VARIABLES = [
  ['customer_name', 'Customer name (or "সম্মানিত গ্রাহক")'],
  ['order_id', 'Order ID, e.g. SC-1452'],
  ['order_amount', 'Amount paid'],
  ['order_status', 'Current status (Bangla)'],
  ['order_details', 'Campaign summary (several lines)'],
  ['order_date', 'Order date and time'],
  ['processing_date', 'When processing started'],
  ['order_duration', 'Duration including renewals, e.g. 3 দিন'],
  ['renewed_days', 'Days added by the latest renewal'],
  ['renewed_daily_budget', 'Daily budget of the latest renewal'],
  ['renewed_budget', 'Budget of the latest renewal (daily budget × days)'],
  ['budget_breakdown', 'Every period, one line each, e.g. $5/দিন × 5 দিন = $25'],
  ['total_budget', 'Total budget including renewals, e.g. $49'],
  ['total_duration', 'Total days including renewals'],
  ['expected_completion_date', 'Expected completion date'],
  ['expected_completion_time', 'Expected completion time'],
  ['reminder_hours', '24, or 6 for 1-day orders'],
  ['partial_reason', 'Reason entered for Partial'],
  ['cancellation_reason', 'Reason entered for Cancelled'],
  ['additional_info', 'Optional extra note entered with Partial/Cancelled'],
  ['post_link', 'Boosted post / video link'],
  ['track_url', 'Order tracking page'],
  ['site_url', 'Website address']
];

const STATUS_BN = {
  pending: 'পেন্ডিং',
  processing: 'প্রসেসিং',
  completed: 'সম্পন্ন',
  partial: 'আংশিক সম্পন্ন',
  cancelled: 'বাতিল'
};

const money = (value, symbol) => `${symbol}${Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

function orderAmount(order) {
  const d = order.details || {};
  const bdt = Number(order.paymentAmount ?? d.totalBudgetBdt);
  const usd = Number(d.totalBudgetUsd ?? Number(d.dailyBudgetUsd) * Number(d.days));
  if (Number.isFinite(bdt) && bdt > 0 && Number.isFinite(usd) && usd > 0) return `${money(bdt, '৳')} (${money(usd, '$')})`;
  if (Number.isFinite(bdt) && bdt > 0) return money(bdt, '৳');
  if (Number.isFinite(usd) && usd > 0) return money(usd, '$');
  return '';
}

function orderDetails(order) {
  const d = order.details || {};
  const lines = [];
  if (d.platform) lines.push(`প্ল্যাটফর্ম: ${d.platform}`);
  if (d.goalLabel) lines.push(`লক্ষ্য: ${d.goalLabel}`);
  for (const { dailyUsd, days } of campaignSummary(order)?.periods ?? []) {
    if (dailyUsd > 0) lines.push(`বাজেট: ${money(dailyUsd, '$')}/দিন × ${days} দিন`);
  }
  if (d.orderDescription) lines.push(String(d.orderDescription));
  return lines.join('\n');
}

/** Values for every placeholder, built from an order (or sample data). */
export function orderVariables(order, extra = {}) {
  const d = order.details || {};
  const campaign = campaignSummary(order);
  const renewed = order.renewals?.length ? campaign?.periods.at(-1) : null;
  const duration = campaign ? `${campaign.totalDays} দিন` : '';
  return {
    customer_name: d.customerName || 'সম্মানিত গ্রাহক',
    order_id: order.orderNumber || '',
    order_amount: orderAmount(order),
    order_status: STATUS_BN[order.status] || order.status || '',
    order_details: orderDetails(order),
    order_date: formatDhakaDateTime(order.createdAt),
    processing_date: formatDhakaDateTime(order.processingStartedAt),
    order_duration: duration,
    renewed_days: renewed ? `${renewed.days} দিন` : '',
    renewed_daily_budget: renewed ? money(renewed.dailyUsd, '$') : '',
    renewed_budget: renewed ? money(renewed.totalUsd, '$') : '',
    budget_breakdown: (campaign?.periods ?? [])
      .map(period => `${money(period.dailyUsd, '$')}/দিন × ${period.days} দিন = ${money(period.totalUsd, '$')}`).join('\n'),
    total_budget: campaign ? money(campaign.totalUsd, '$') : '',
    total_duration: duration,
    expected_completion_date: formatDhakaDate(order.completionAt),
    expected_completion_time: formatDhakaTime(order.completionAt),
    reminder_hours: campaign?.reminderHours === 6 ? '৬' : '২৪',
    partial_reason: order.partialReason || '',
    cancellation_reason: order.cancellationReason || '',
    additional_info: order.statusNote || '',
    post_link: d.postLink || '',
    track_url: `${env.publicSiteUrl}/track?order_id=${encodeURIComponent(order.orderNumber || '')}`,
    site_url: `${env.publicSiteUrl}/`,
    ...extra
  };
}

/**
 * Replaces {{placeholders}}. A line whose placeholders are all empty is removed,
 * so optional details (like a missing video link) leave no blank label behind.
 */
export function renderTemplate(body, variables) {
  const lines = String(body).split('\n').flatMap(line => {
    const names = [...line.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(match => match[1]);
    if (names.length && names.every(name => !String(variables[name] ?? '').trim())) return [];
    return [line.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, name) => String(variables[name] ?? ''))];
  });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function ensureTemplates() {
  await Promise.all(TEMPLATE_KEYS.map(key => MessageTemplate.updateOne(
    { _id: key },
    { $setOnInsert: { _id: key, enabled: true, body: TEMPLATE_DEFINITIONS[key].body, updatedAt: new Date() } },
    { upsert: true }
  )));
}

export async function getTemplate(key) {
  return (await MessageTemplate.findById(key).lean())
    || { _id: key, enabled: true, body: TEMPLATE_DEFINITIONS[key].body };
}

export async function listTemplates() {
  const saved = new Map((await MessageTemplate.find().lean()).map(doc => [doc._id, doc]));
  return TEMPLATE_KEYS.map(key => {
    const doc = saved.get(key);
    return {
      key,
      label: TEMPLATE_DEFINITIONS[key].label,
      trigger: TEMPLATE_DEFINITIONS[key].trigger,
      enabled: doc ? doc.enabled : true,
      body: doc ? doc.body : TEMPLATE_DEFINITIONS[key].body,
      defaultBody: TEMPLATE_DEFINITIONS[key].body,
      updatedAt: doc?.updatedAt ?? null
    };
  });
}

export async function saveTemplate(key, { enabled, body }) {
  if (!TEMPLATE_KEYS.includes(key)) throw notFound('Template not found.');
  const set = { updatedAt: new Date() };
  if (enabled !== undefined) set.enabled = Boolean(enabled);
  if (body !== undefined) {
    const text = typeof body === 'string' ? body.replace(/\r\n/g, '\n').trim() : '';
    if (!text || text.length > 4000) throw badRequest('Message text must be between 1 and 4000 characters.');
    set.body = text;
  }
  await MessageTemplate.updateOne({ _id: key }, { $set: set, $setOnInsert: { _id: key } }, { upsert: true });
  return (await listTemplates()).find(template => template.key === key);
}

/** A realistic order used for template previews and test messages; `renewed` adds a renewal to it. */
export function sampleOrder({ renewed = false } = {}) {
  const now = Date.now();
  return {
    orderNumber: 'SC-1452',
    createdAt: new Date(now - 2 * 3600000),
    status: 'processing',
    paymentAmount: 2250,
    processingStartedAt: new Date(now),
    completionAt: new Date(now + (renewed ? 7 : 3) * 86400000),
    renewals: renewed ? [{ days: 4, dailyBudgetUsd: 4 }] : [],
    partialReason: 'পেজের অ্যাক্সেস পাওয়া যায়নি',
    cancellationReason: 'পোস্টটি Facebook-এর নীতিমালা অনুযায়ী বুস্ট করা যায়নি',
    statusNote: 'বাকি টাকা রিফান্ড করা হবে।',
    details: {
      customerName: 'রহিম উদ্দিন',
      platform: 'Facebook',
      goalLabel: 'Messages',
      postLink: 'https://www.facebook.com/watch/?v=123',
      days: 3,
      dailyBudgetUsd: 5,
      totalBudgetUsd: 15
    }
  };
}
