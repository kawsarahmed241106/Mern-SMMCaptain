import assert from 'node:assert/strict';
import { after, before, beforeEach, it } from 'node:test';
import request from 'supertest';
import { clearCollections, createAdmin, startTestServer, stopTestServer } from './helpers.js';

let app;
let token;
let models;

before(async () => {
  app = await startTestServer();
  models = await import('../src/models/index.js');
});
after(stopTestServer);
beforeEach(async () => {
  await clearCollections();
  await createAdmin();
  const res = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'correct horse battery' });
  token = res.body.token;
});

const admin = (method, path) => request(app)[method](`/api/admin${path}`).set('Authorization', `Bearer ${token}`);

it('requires an admin', async () => {
  await request(app).get('/api/admin/dashboard').expect(401);
});

it('summarises orders, revenue and WhatsApp activity', async () => {
  const first = await admin('post', '/orders/offline').send({
    customerName: 'Rahim', customerPhone: '01812345678', durationDays: 2, dailyBudgetUsd: 5,
    facebookVideoLink: 'https://www.facebook.com/watch/?v=1'
  }).expect(201);
  await admin('post', '/orders/offline').send({
    customerName: 'Karim', customerPhone: '01912345678', durationDays: 1, dailyBudgetUsd: 3,
    facebookVideoLink: 'https://www.facebook.com/watch/?v=2'
  }).expect(201);
  await admin('patch', `/orders/${first.body.order.id}/status`).send({ status: 'processing' }).expect(200);

  // A paid online order counts towards revenue; an unpaid one is ignored everywhere.
  await models.Order.create({
    orderNumber: 'SC-20261201-0001', customerPhone: '+8801711111111', customerPhoneDigits: '8801711111111',
    status: 'completed', paymentStatus: 'paid', paymentMethod: 'bkash', paymentAmount: 2250, details: { days: 1, dailyBudgetUsd: '15' }
  });
  await models.Order.create({
    orderNumber: 'SC-20261201-0002', customerPhone: '+8801722222222', customerPhoneDigits: '8801722222222',
    status: 'pending', paymentStatus: 'unpaid', paymentAmount: 999, details: {}
  });

  const { body } = await admin('get', '/dashboard').expect(200);
  assert.equal(body.orders.total, 3);
  assert.deepEqual(body.orders.byStatus, { pending: 1, processing: 1, partial: 0, completed: 1, cancelled: 0 });
  assert.equal(body.orders.today, 3);
  assert.equal(body.revenue.totalBdt, 2250);
  assert.equal(body.budget.pendingAdBudget, 3);
  assert.equal(body.budget.processingRemainingBalance, 10);
  assert.equal(body.recentOrders.length, 3);
  assert.equal(body.recentOrders[0].orderNumber, 'SC-20261201-0001');
  assert.ok(body.recentOrders.some(order => order.customerName === 'Rahim' && order.offline));
  // Two confirmations and one processing message; the test worker has not run, so they wait in the queue.
  assert.equal(body.whatsapp.providerReady, false);
  assert.ok(body.whatsapp.providerIssue);
  assert.equal(body.whatsapp.queued + body.whatsapp.failedThisWeek, 3);
  assert.equal(body.whatsapp.scheduled, 1); // the expiry reminder
});

it('lists every paid order, not just the latest 100', async () => {
  const orders = Array.from({ length: 120 }, (_, i) => ({
    orderNumber: `SC-20261201-${String(i + 1).padStart(4, '0')}`,
    customerPhone: '+8801711111111', customerPhoneDigits: '8801711111111',
    status: 'pending', paymentStatus: 'paid', details: {}, createdAt: new Date(Date.now() - i * 1000)
  }));
  await models.Order.insertMany(orders);
  const { body } = await admin('get', '/orders').expect(200);
  assert.equal(body.orders.length, 120);
  assert.equal(body.orders[0].orderNumber, 'SC-20261201-0001'); // newest first
});
