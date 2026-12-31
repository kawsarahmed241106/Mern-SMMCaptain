import assert from 'node:assert/strict';
import { after, before, beforeEach, it } from 'node:test';
import request from 'supertest';
import { clearCollections, createAdmin, startTestServer, stopTestServer } from './helpers.js';

let app;
let token;
let models;
let sales;
let sequence = 0;
const NOW = new Date('2026-12-10T12:00:00+06:00').getTime();
const at = value => new Date(`${value}:00+06:00`);

before(async () => {
  app = await startTestServer();
  models = await import('../src/models/index.js');
  sales = await import('../src/services/salesService.js');
});
after(stopTestServer);
beforeEach(async () => {
  await clearCollections();
  await createAdmin();
  const res = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'correct horse battery' });
  token = res.body.token;
});

const admin = (method, path) => request(app)[method](`/api/admin${path}`).set('Authorization', `Bearer ${token}`);
const addOrder = (createdAt, { days = 2, daily = 5, ...fields } = {}) => models.Order.create({
  orderNumber: `SC-${9000 + (sequence += 1)}`, customerPhone: '+8801711111111', customerPhoneDigits: '8801711111111',
  paymentStatus: 'paid', status: 'pending', createdAt: at(createdAt), details: { days, dailyBudgetUsd: daily }, ...fields
});
const offline = body => admin('post', '/orders/offline').send({
  customerPhone: '01812345678', durationDays: 5, dailyBudgetUsd: 5, facebookVideoLink: 'https://www.facebook.com/watch/?v=1', ...body
});

it('totals new orders for today, yesterday, 7 and 30 days in Dhaka time', async () => {
  await addOrder('2026-12-10T00:05'); // $10, no profit rate
  await addOrder('2026-12-09T23:55', { daily: 7.5, profitPerUsd: 10 }); // $15 → ৳150
  await addOrder('2026-12-04T00:00', { days: 1 }); // first of the 7 days, $5
  await addOrder('2026-12-03T23:59', { days: 1, daily: 1 }); // 30 days only
  await addOrder('2026-11-10T23:59', { daily: 100 }); // too old
  await addOrder('2026-12-10T01:00', { status: 'cancelled', daily: 100 });
  await addOrder('2026-10-01T10:00', { // old order renewed today, $12
    status: 'processing', processingStartedAt: at('2026-10-01T10:00'), renewals: [{ days: 3, dailyBudgetUsd: 4, profitPerUsd: 5, renewedAt: at('2026-12-10T09:00') }]
  });
  const totals = await sales.newOrderTotals(NOW);
  assert.deepEqual(totals.today, { totalUsd: 22, orders: 1, renewals: 1, profit: { totalBdt: 60, orders: 0, renewals: 1 } });
  assert.deepEqual(totals.yesterday, { totalUsd: 15, orders: 1, renewals: 0, profit: { totalBdt: 150, orders: 1, renewals: 0 } });
  assert.equal(totals.last7Days.totalUsd, 42);
  assert.deepEqual(totals.last7Days.profit, { totalBdt: 210, orders: 1, renewals: 1 });
  assert.equal(totals.last30Days.totalUsd, 43);
  assert.deepEqual(await sales.newOrdersOn('2026-11-10'), { date: '2026-11-10', totalUsd: 200, orders: 1, renewals: 0, profit: { totalBdt: 0, orders: 0, renewals: 0 } });
});

it('reports profit and order dollars per day', async () => {
  await addOrder('2026-03-05T10:00', { profitPerUsd: 10 }); // $10 → ৳100
  await addOrder('2026-03-05T11:00', { profitPerUsd: 2.5 }); // $10 → ৳25
  await addOrder('2026-04-01T10:00'); // older order without a rate: no profit
  await addOrder('2026-05-01T10:00', { // stopped after 1 of 4 days: ৳5 × $5
    days: 4, profitPerUsd: 5, status: 'partial', processingStartedAt: at('2026-05-01T11:00'), statusChangedAt: at('2026-05-02T09:00')
  });
  await addOrder('2025-12-31T23:00', { profitPerUsd: 1, status: 'processing', processingStartedAt: at('2025-12-31T23:00'),
    renewals: [{ days: 2, dailyBudgetUsd: 4, renewedAt: at('2026-01-02T10:00') }, { days: 1, dailyBudgetUsd: 4, profitPerUsd: 3, renewedAt: at('2026-01-02T11:00') }] });
  const report = await sales.salesReport('2026', NOW);
  assert.deepEqual(report.days, [
    { date: '2026-01-02', orders: 0, renewals: 2, totalUsd: 12, profitBdt: 20 },
    { date: '2026-03-05', orders: 2, renewals: 0, totalUsd: 20, profitBdt: 125 },
    { date: '2026-04-01', orders: 1, renewals: 0, totalUsd: 10, profitBdt: 0 },
    { date: '2026-05-01', orders: 1, renewals: 0, totalUsd: 20, profitBdt: 25 }
  ]);
  assert.equal(report.firstDate, '2025-12-31');
  assert.equal(report.today, '2026-12-10');
  assert.deepEqual((await sales.salesReport('2025', NOW)).days.map(day => day.profitBdt), [10]);
});

it('saves profit per dollar when adding, starting, editing and renewing an order', async () => {
  const added = (await offline({ profitPerUsd: '12.50' }).expect(201)).body.order;
  assert.equal(added.profitPerUsd, 12.5);

  const order = (await offline().expect(201)).body.order;
  assert.equal(order.profitPerUsd, null);
  const started = (await admin('patch', `/orders/${order.id}/status`).send({ status: 'processing', profitPerUsd: '10' }).expect(200)).body.order;
  assert.equal(started.profitPerUsd, 10);
  assert.equal((await admin('patch', `/orders/${order.id}`).send({ customerName: 'Rahim' }).expect(200)).body.order.profitPerUsd, 10);
  assert.equal((await admin('patch', `/orders/${order.id}`).send({ profitPerUsd: '8' }).expect(200)).body.order.profitPerUsd, 8);
  const renewed = (await admin('post', `/orders/${order.id}/renew`).send({ days: 6, dailyBudgetUsd: 4, profitPerUsd: '5' }).expect(200)).body.order;
  assert.equal(renewed.renewals[0].profitPerUsd, 5);
  // Restarting the campaign must not lose the renewal's profit rate.
  await admin('patch', `/orders/${order.id}/status`).send({ status: 'completed' }).expect(200);
  await admin('patch', `/orders/${order.id}/status`).send({ status: 'processing' }).expect(200);

  const { body } = await admin('get', '/reports/sales').expect(200);
  assert.equal(body.days[0].profitBdt, 25 * 12.5 + 25 * 8 + 24 * 5);
  assert.equal((await admin('get', '/dashboard').expect(200)).body.newOrders.today.totalUsd, 74);

  const track = await request(app).get('/api/track').query({ q: order.orderNumber }).expect(200);
  assert.ok(!JSON.stringify(track.body).includes('profit')); // never public
});

it('keeps an optional Campaign ID on offline orders, for admins only', async () => {
  const order = (await offline({ campaignId: ' 120210000000000001 ' }).expect(201)).body.order;
  assert.equal(order.campaignId, '120210000000000001');
  assert.equal((await offline().expect(201)).body.order.campaignId, null);
  await offline({ campaignId: 'x'.repeat(101) }).expect(400);
  assert.equal((await admin('patch', `/orders/${order.id}`).send({ customerName: 'Rahim' }).expect(200)).body.order.campaignId, '120210000000000001');
  const track = await request(app).get('/api/track').query({ q: order.orderNumber }).expect(200);
  assert.ok(!JSON.stringify(track.body).includes('120210000000000001'));
  assert.equal((await admin('patch', `/orders/${order.id}`).send({ campaignId: '' }).expect(200)).body.order.campaignId, null);
});

it('accepts an empty profit per dollar everywhere', async () => {
  const order = (await offline({ profitPerUsd: '' }).expect(201)).body.order;
  assert.equal(order.profitPerUsd, null);
  const started = (await admin('patch', `/orders/${order.id}/status`).send({ status: 'processing', profitPerUsd: '' }).expect(200)).body.order;
  assert.equal(started.status, 'processing');
  assert.equal(started.profitPerUsd, null);
  const renew = () => admin('post', `/orders/${order.id}/renew`).send({ days: 2, dailyBudgetUsd: 5, profitPerUsd: '' }).expect(200);
  assert.equal((await renew()).body.order.renewals[0].profitPerUsd, null);
  const profit = async () => (await admin('get', '/dashboard').expect(200)).body.newOrders.today.profit;
  assert.deepEqual(await profit(), { totalBdt: 0, orders: 0, renewals: 0 });
  // Adding the rate later also covers the renewal that was left empty.
  await admin('patch', `/orders/${order.id}`).send({ profitPerUsd: '10' }).expect(200);
  assert.deepEqual(await profit(), { totalBdt: 350, orders: 1, renewals: 1 });
});

it('finds orders by all or part of their Campaign ID', async () => {
  const first = (await offline({ campaignId: '120210000000000001' }).expect(201)).body.order;
  const second = (await offline({ campaignId: 'Eid.Sale-2' }).expect(201)).body.order;
  await offline().expect(201); // no Campaign ID
  const find = async campaignId => (await admin('get', '/orders').query({ campaignId }).expect(200)).body.orders.map(order => order.orderNumber);
  assert.deepEqual(await find(' 120210000000000001 '), [first.orderNumber]);
  assert.deepEqual(await find('0001'), [first.orderNumber]);
  assert.deepEqual(await find('eid.sale'), [second.orderNumber]);
  assert.deepEqual(await find('.*'), []); // typed characters are not a pattern
  assert.deepEqual(await find('999'), []);
  assert.equal((await find('')).length, 3);
});

it('validates input and requires an admin', async () => {
  await request(app).get('/api/admin/reports/sales').expect(401);
  await request(app).get('/api/admin/new-orders').expect(401);
  for (const bad of ['-1', 'abc', '1001', '1.234']) await offline({ profitPerUsd: bad }).expect(400);
  await admin('get', '/new-orders').expect(400);
  await admin('get', '/new-orders?date=2026-02-31').expect(400);
  await admin('get', '/reports/sales?year=1999').expect(400);
  await admin('get', '/reports/sales?year=abc').expect(400);
});
