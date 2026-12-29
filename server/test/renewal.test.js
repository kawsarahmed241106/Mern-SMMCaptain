import assert from 'node:assert/strict';
import { after, before, beforeEach, it } from 'node:test';
import request from 'supertest';
import { clearCollections, createAdmin, startTestServer, stopTestServer } from './helpers.js';

const DAY = 86400000;
let app;
let token;
let models;
let boostSpend;
let completeFinishedCampaigns;

before(async () => {
  app = await startTestServer();
  models = await import('../src/models/index.js');
  ({ boostSpend } = await import('../src/services/boostSpendService.js'));
  ({ completeFinishedCampaigns } = await import('../src/services/schedulerService.js'));
});
after(stopTestServer);
beforeEach(async () => {
  await clearCollections();
  await createAdmin();
  const res = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'correct horse battery' });
  token = res.body.token;
});

const admin = (method, path) => request(app)[method](`/api/admin${path}`).set('Authorization', `Bearer ${token}`);
const renew = (id, body) => admin('post', `/orders/${id}/renew`).send(body);
const messages = (order, type) => models.WhatsAppMessage.find({ order, type }).sort({ createdAt: 1 });
const ms = value => new Date(value).getTime();

async function processingOrder({ days = 5, daily = 5, ...extra } = {}) {
  const { body } = await admin('post', '/orders/offline').send({
    customerName: 'Rahim', customerPhone: '01812345678', durationDays: days, dailyBudgetUsd: daily,
    facebookVideoLink: 'https://www.facebook.com/watch/?v=1', ...extra
  }).expect(201);
  return (await admin('patch', `/orders/${body.order.id}/status`).send({ status: 'processing' }).expect(200)).body.order;
}

it('renews at a new rate: $5 × 5 days + $4 × 6 days = $49', async () => {
  const order = await processingOrder();
  const { body } = await renew(order.id, { days: 6, dailyBudgetUsd: 4, renewalCount: 0 }).expect(200);
  assert.equal(body.order.campaign.totalUsd, 49);
  assert.equal(body.order.campaign.totalDays, 11);
  assert.equal(body.order.status, 'processing');
  assert.equal(ms(body.order.completionAt), ms(order.processingStartedAt) + 11 * DAY);
  assert.equal(body.order.details.days, 5); // the original ad is untouched
  assert.equal((await admin('get', '/orders/budget-summary')).body.processingRemainingBalance, 49);

  const start = ms(order.processingStartedAt);
  const spend = await boostSpend({ count: 12 }, start + 11 * DAY);
  assert.deepEqual(spend.days.map(day => day.totalUsd), [5, 5, 5, 5, 5, 4, 4, 4, 4, 4, 4, 0]);
  assert.equal(spend.days[5].orders[0].day, 6);
  assert.equal(spend.days[5].orders[0].days, 11);
});

it('keeps the current daily rate when no new one is given', async () => {
  const order = await processingOrder();
  await renew(order.id, { days: 2 }).expect(200);
  await renew(order.id, { days: 1, dailyBudgetUsd: '3.50' }).expect(200);
  const { body } = await renew(order.id, { days: 2 }).expect(200);
  assert.deepEqual(body.order.renewals.map(r => r.dailyBudgetUsd), [5, 3.5, 3.5]);
  assert.equal(body.order.campaign.totalUsd, 25 + 10 + 3.5 + 7);
});

it('sends the editable renewal message and moves the expiry reminder', async () => {
  const order = await processingOrder({ whatsappMessages: ['expiry_reminder'] });
  await admin('put', '/whatsapp/templates/order_renewed').send({ body: 'Renewed {{order_id}}: +{{renewed_days}}, {{renewed_budget}}\n{{budget_breakdown}}\nTotal {{total_budget}}' }).expect(200);
  const { body } = await renew(order.id, { days: 6, dailyBudgetUsd: 4 }).expect(200);
  const [sent, ...more] = await messages(order.id, 'order_renewed');
  assert.equal(more.length, 0);
  assert.equal(sent.body, `Renewed ${order.orderNumber}: +6 দিন, $24\n$5/দিন × 5 দিন = $25\n$4/দিন × 6 দিন = $24\nTotal $49`);
  const reminders = await messages(order.id, 'expiry_reminder');
  assert.deepEqual(reminders.map(r => r.status), ['cancelled', 'scheduled']);
  assert.equal(reminders[1].scheduledAt.getTime(), ms(body.order.completionAt) - DAY);

  await renew(order.id, { days: 1, notify: false }).expect(200);
  assert.equal((await messages(order.id, 'order_renewed')).length, 1);
});

it('restarts a completed order now, without charging unused or idle days', async () => {
  const order = await processingOrder();
  // Ran 2 of 5 days, was completed early, then stayed idle for 3 days.
  const now = Date.now();
  await models.Order.updateOne({ _id: order.id }, { $set: {
    status: 'completed', processingStartedAt: new Date(now - 5 * DAY), completionAt: new Date(now), completedAt: new Date(now - 3 * DAY - 1000)
  } });
  const { body } = await renew(order.id, { days: 1, dailyBudgetUsd: 4 }).expect(200);
  assert.equal(body.order.status, 'processing');
  assert.equal(body.order.completedAt, null);
  assert.ok(Math.abs(ms(body.order.completionAt) - now - DAY) < 5000);
  assert.equal(body.order.campaign.reminderHours, 6);
  assert.equal((await messages(order.id, 'order_processing')).length, 1); // only the original one
  assert.equal((await messages(order.id, 'order_renewed')).length, 1);
  assert.deepEqual((await boostSpend({ count: 7 })).days.map(day => day.totalUsd), [0, 5, 5, 0, 0, 0, 4]);
  assert.equal((await admin('get', '/orders/budget-summary')).body.processingRemainingBalance, 4);

  assert.equal(await completeFinishedCampaigns(new Date(now + DAY - 60000)), 0);
  assert.equal(await completeFinishedCampaigns(new Date(now + DAY + 60000)), 1);
});

it('keeps renewed days when the original duration is edited or the order is restarted', async () => {
  const order = await processingOrder();
  await renew(order.id, { days: 6, dailyBudgetUsd: 4 }).expect(200);
  const edited = (await admin('patch', `/orders/${order.id}`).send({ days: '3' }).expect(200)).body.order;
  assert.equal(edited.campaign.totalUsd, 39);
  assert.equal(ms(edited.completionAt), ms(order.processingStartedAt) + 9 * DAY);
  await admin('patch', `/orders/${order.id}/status`).send({ status: 'completed' }).expect(200);
  const again = (await admin('patch', `/orders/${order.id}/status`).send({ status: 'processing' }).expect(200)).body.order;
  assert.equal(ms(again.completionAt), ms(again.processingStartedAt) + 9 * DAY);
});

it('refuses repeats, wrong statuses and invalid values', async () => {
  await request(app).post('/api/admin/orders/650000000000000000000000/renew').send({ days: 1 }).expect(401);
  const order = await processingOrder();
  for (const bad of [{ days: 0 }, { days: 1.5 }, { days: 366 }, {}, { days: 1, dailyBudgetUsd: 0 }, { days: 1, dailyBudgetUsd: 1001 }]) {
    await renew(order.id, bad).expect(400);
  }
  const both = await Promise.all([1, 2].map(() => renew(order.id, { days: 1, renewalCount: 0 })));
  assert.deepEqual(both.map(res => res.status).sort(), [200, 409]);
  await renew(order.id, { days: 1, renewalCount: 0 }).expect(409);
  await admin('patch', `/orders/${order.id}/status`).send({ status: 'cancelled', cancellationReason: 'x' }).expect(200);
  await renew(order.id, { days: 1 }).expect(400);
});
