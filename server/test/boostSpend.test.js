import assert from 'node:assert/strict';
import { after, before, beforeEach, it } from 'node:test';
import request from 'supertest';
import { clearCollections, createAdmin, startTestServer, stopTestServer } from './helpers.js';

let app;
let token;
let models;
let boostSpend;
let sequence = 0;
const NOW = new Date('2026-12-10T12:00:00+06:00').getTime();
const at = value => new Date(`${value}:00+06:00`);

before(async () => {
  app = await startTestServer();
  models = await import('../src/models/index.js');
  ({ boostSpend } = await import('../src/services/boostSpendService.js'));
});
after(stopTestServer);
beforeEach(async () => {
  await clearCollections();
  await createAdmin();
  const res = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'correct horse battery' });
  token = res.body.token;
});

const addOrder = ({ days = 3, daily = 5, ...fields }) => models.Order.create({
  orderNumber: `SC-${9000 + (sequence += 1)}`, customerPhone: '+8801711111111', customerPhoneDigits: '8801711111111',
  paymentStatus: 'paid', details: { days, dailyBudgetUsd: daily }, ...fields
});
const totals = result => Object.fromEntries(result.days.filter(day => day.totalUsd).map(day => [day.date, day.totalUsd]));

it('counts each daily budget once per Dhaka day and never beyond today', async () => {
  await addOrder({ status: 'processing', processingStartedAt: at('2026-12-09T20:00'), days: 5, daily: '10.50' });
  await addOrder({ status: 'completed', processingStartedAt: at('2026-12-07T00:30'), completedAt: at('2026-12-10T00:30') });
  await addOrder({ status: 'pending', daily: 100 });
  const result = await boostSpend({}, NOW);
  assert.equal(result.days.length, 7);
  assert.equal(result.days.at(-1).date, '2026-12-10');
  assert.deepEqual(totals(result), { '2026-12-07': 5, '2026-12-08': 5, '2026-12-09': 15.5, '2026-12-10': 10.5 });
  assert.deepEqual(result.summary, { todayUsd: 10.5, yesterdayUsd: 15.5, thisMonthUsd: 36 });
  assert.equal(result.totalUsd, 36);
  assert.equal(result.days.at(-1).orders[0].day, 2);
});

it('stops counting when a campaign is cancelled, partial or completed early', async () => {
  const start = at('2026-12-05T10:00');
  await addOrder({ status: 'cancelled', processingStartedAt: start, statusChangedAt: at('2026-12-06T09:00'), days: 5, daily: 1 });
  await addOrder({ status: 'partial', processingStartedAt: start, statusChangedAt: at('2026-12-06T11:00'), days: 5, daily: 10 });
  await addOrder({ status: 'completed', processingStartedAt: start, completedAt: at('2026-12-07T11:00'), days: 5, daily: 100 });
  await addOrder({ status: 'cancelled', statusChangedAt: start, daily: 1000 }); // never started
  assert.deepEqual(totals(await boostSpend({}, NOW)), { '2026-12-05': 111, '2026-12-06': 110, '2026-12-07': 100 });
});

it('shows past date ranges, including campaigns that started before them', async () => {
  await addOrder({ status: 'completed', processingStartedAt: at('2026-11-28T10:00'), completedAt: at('2026-12-03T10:00'), days: 5 });
  const result = await boostSpend({ from: '2026-11-30', to: '2026-12-01' }, NOW);
  assert.deepEqual(totals(result), { '2026-11-30': 5, '2026-12-01': 5 });
  assert.equal(result.summary.thisMonthUsd, 10);
});

it('is admin only and validates the range', async () => {
  await request(app).get('/api/admin/boost-spend').expect(401);
  const get = query => request(app).get(`/api/admin/boost-spend${query}`).set('Authorization', `Bearer ${token}`);
  assert.equal((await get('').expect(200)).body.days.length, 7);
  assert.equal((await get('?days=30&to=2026-03-01').expect(200)).body.days[0].date, '2026-01-31');
  await get('?days=0').expect(400);
  await get('?from=2026-02-31').expect(400);
  await get('?from=2026-03-02&to=2026-03-01').expect(400);
  await get('?from=2025-01-01&to=2026-01-01').expect(400);
});
