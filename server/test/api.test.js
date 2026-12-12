import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import request from 'supertest';
import { clearCollections, createAdmin, fakeFetch, startTestServer, stopTestServer } from './helpers.js';

let app;
before(async () => { app = await startTestServer(); });
after(stopTestServer);
beforeEach(clearCollections);

const orderInput = {
  customerPhone: '01712345678',
  details: { platform: 'Facebook', postLink: 'https://www.facebook.com/post/1', dailyBudgetUsd: '5', days: '3', termsAccepted: true }
};

async function payForOrder({ status = 'COMPLETED' } = {}) {
  const intent = await request(app).post('/api/checkout/intents').send(orderInput).expect(201);
  fakeFetch.responses['/api/checkout-v2'] = { json: { status: true, payment_url: 'https://gateway.paymently.io/pay/abc' } };
  await request(app).post('/api/checkout/payment-link')
    .send({ checkoutId: intent.body.checkoutId, checkoutToken: intent.body.checkoutToken }).expect(200);
  fakeFetch.responses['/api/verify-payment'] = {
    json: body => ({ invoice_id: body.invoice_id, status, amount: String(intent.body.amount), metadata: { checkout_id: intent.body.checkoutId } })
  };
  const verify = await request(app).post('/api/checkout/verify')
    .send({ invoiceId: 'INV-1', checkoutToken: intent.body.checkoutToken }).expect(200);
  return { intent: intent.body, verify: verify.body };
}

async function adminToken() {
  await createAdmin();
  const res = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'correct horse battery' }).expect(200);
  return res.body.token;
}

describe('public settings', () => {
  it('returns settings without private keys', async () => {
    const res = await request(app).get('/api/settings').expect(200);
    assert.equal(res.body.settings.dollarRate, 150);
    assert.equal(res.body.settings.author_phone, undefined);
    assert.equal(res.body.settings.invoiceMobileBankingNumber, undefined);
  });
});

describe('checkout', () => {
  it('computes the amount on the server from budget, days and the dollar rate', async () => {
    const res = await request(app).post('/api/checkout/intents')
      .send({ ...orderInput, details: { ...orderInput.details, totalBudgetBdt: 1 } }).expect(201);
    assert.equal(res.body.amount, 5 * 3 * 150);
  });

  it('rejects budgets outside the allowed range', async () => {
    await request(app).post('/api/checkout/intents')
      .send({ ...orderInput, details: { ...orderInput.details, dailyBudgetUsd: '1' } }).expect(400);
  });

  it('creates one paid order after verification, idempotently', async () => {
    const { intent, verify } = await payForOrder();
    assert.equal(verify.paymentStatus, 'paid');
    assert.match(verify.orderNumber, /^SC-\d{8}-1041$/);

    const again = await request(app).post('/api/checkout/verify')
      .send({ invoiceId: 'INV-1', checkoutToken: intent.checkoutToken }).expect(200);
    assert.equal(again.body.orderNumber, verify.orderNumber);

    const { Order } = await import('../src/models/index.js');
    assert.equal(await Order.countDocuments(), 1, 'exactly one order created');
  });

  it('does not create an order while payment is pending', async () => {
    const { verify } = await payForOrder({ status: 'PENDING' });
    assert.equal(verify.paymentStatus, 'pending');
    const track = await request(app).get('/api/track?q=01712345678').expect(200);
    assert.equal(track.body.orders.length, 0);
  });

  it('rejects a verified amount that does not match the checkout', async () => {
    const intent = await request(app).post('/api/checkout/intents').send(orderInput).expect(201);
    fakeFetch.responses['/api/verify-payment'] = {
      json: body => ({ invoice_id: body.invoice_id, status: 'COMPLETED', amount: '10', metadata: { checkout_id: intent.body.checkoutId } })
    };
    await request(app).post('/api/checkout/verify').send({ invoiceId: 'INV-2', checkoutToken: intent.body.checkoutToken }).expect(409);
  });

  it('refuses untrusted payment URLs from the gateway', async () => {
    const intent = await request(app).post('/api/checkout/intents').send(orderInput).expect(201);
    fakeFetch.responses['/api/checkout-v2'] = { json: { status: true, payment_url: 'https://evil.example.com/pay' } };
    await request(app).post('/api/checkout/payment-link')
      .send({ checkoutId: intent.body.checkoutId, checkoutToken: intent.body.checkoutToken }).expect(502);
  });
});

describe('tracking', () => {
  it('finds paid orders by order number and by phone, with public fields only', async () => {
    const { verify } = await payForOrder();
    const byNumber = await request(app).get(`/api/track?q=${verify.orderNumber}`).expect(200);
    assert.equal(byNumber.body.orders.length, 1);
    assert.equal(byNumber.body.orders[0].status, 'pending');
    assert.equal(byNumber.body.orders[0].customerPhone, undefined);
    assert.equal(byNumber.body.orders[0].details, undefined);

    const byPhone = await request(app).get('/api/track?q=+880 1712-345678').expect(200);
    assert.equal(byPhone.body.orders.length, 1);
  });
});

describe('admin', () => {
  it('requires a valid token', async () => {
    await request(app).get('/api/admin/orders').expect(401);
    await request(app).get('/api/admin/orders').set('Authorization', 'Bearer nope').expect(401);
  });

  it('rejects a wrong password', async () => {
    await createAdmin();
    await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'wrong password' }).expect(401);
  });

  it('lists orders and moves an order to processing with timers', async () => {
    const token = await adminToken();
    await payForOrder();
    const list = await request(app).get('/api/admin/orders').set('Authorization', `Bearer ${token}`).expect(200);
    assert.equal(list.body.orders.length, 1);
    const order = list.body.orders[0];

    const updated = await request(app).patch(`/api/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${token}`).send({ status: 'processing' }).expect(200);
    assert.equal(updated.body.order.status, 'processing');
    const started = new Date(updated.body.order.processingStartedAt).getTime();
    const completion = new Date(updated.body.order.completionAt).getTime();
    assert.equal(completion - started, 3 * 86400000);

    const budget = await request(app).get('/api/admin/orders/budget-summary').set('Authorization', `Bearer ${token}`).expect(200);
    assert.equal(budget.body.processingRemainingBalance, 15);
  });

  it('moves an order to Partial and edits it without a customer message', async () => {
    const token = await adminToken();
    await payForOrder();
    const { body } = await request(app).get('/api/admin/orders').set('Authorization', `Bearer ${token}`);
    const id = body.orders[0].id;
    const partial = await request(app).patch(`/api/admin/orders/${id}/status`)
      .set('Authorization', `Bearer ${token}`).send({ status: 'partial', partialReason: 'Budget ran out' }).expect(200);
    assert.equal(partial.body.order.status, 'partial');
    const edited = await request(app).patch(`/api/admin/orders/${id}`)
      .set('Authorization', `Bearer ${token}`).send({ days: 4 }).expect(200);
    assert.equal(edited.body.order.details.days, 4);
    assert.equal(edited.body.order.details.totalBudgetUsd, 20);
  });

  it('requires a reason to cancel', async () => {
    const token = await adminToken();
    await payForOrder();
    const { body } = await request(app).get('/api/admin/orders').set('Authorization', `Bearer ${token}`);
    await request(app).patch(`/api/admin/orders/${body.orders[0].id}/status`)
      .set('Authorization', `Bearer ${token}`).send({ status: 'cancelled' }).expect(400);
  });

  it('deletes an order only with the admin password', async () => {
    const token = await adminToken();
    await payForOrder();
    const { body } = await request(app).get('/api/admin/orders').set('Authorization', `Bearer ${token}`);
    const id = body.orders[0].id;
    await request(app).delete(`/api/admin/orders/${id}`).set('Authorization', `Bearer ${token}`).send({ password: 'bad' }).expect(403);
    await request(app).delete(`/api/admin/orders/${id}`).set('Authorization', `Bearer ${token}`)
      .send({ password: 'correct horse battery' }).expect(200);
    const after = await request(app).get('/api/admin/orders').set('Authorization', `Bearer ${token}`);
    assert.equal(after.body.orders.length, 0);
  });

  it('saves settings and validates them', async () => {
    const token = await adminToken();
    const current = await request(app).get('/api/admin/settings').set('Authorization', `Bearer ${token}`).expect(200);
    await request(app).put('/api/admin/settings').set('Authorization', `Bearer ${token}`)
      .send({ settings: { ...current.body.settings, dollarRate: 0 } }).expect(400);
    const saved = await request(app).put('/api/admin/settings').set('Authorization', `Bearer ${token}`)
      .send({ settings: { ...current.body.settings, dollarRate: 160 } }).expect(200);
    assert.equal(saved.body.settings.dollarRate, 160);
    const intent = await request(app).post('/api/checkout/intents').send(orderInput).expect(201);
    assert.equal(intent.body.amount, 5 * 3 * 160);
    await request(app).put('/api/admin/settings').set('Authorization', `Bearer ${token}`)
      .send({ settings: { ...current.body.settings, dollarRate: 150 } }).expect(200);
  });

  it('creates an offline order', async () => {
    const token = await adminToken();
    const res = await request(app).post('/api/admin/orders/offline').set('Authorization', `Bearer ${token}`).send({
      customerPhone: '+8801812345678', durationDays: 2, dailyBudgetUsd: 1.5,
      facebookVideoLink: 'https://www.facebook.com/watch/?v=1'
    }).expect(201);
    assert.equal(res.body.order.status, 'pending');
    assert.equal(res.body.order.details.source, 'admin_offline');
  });
});

describe('scheduler', () => {
  it('completes finished campaigns', async () => {
    const token = await adminToken();
    await payForOrder();
    const { body } = await request(app).get('/api/admin/orders').set('Authorization', `Bearer ${token}`);
    await request(app).patch(`/api/admin/orders/${body.orders[0].id}/status`)
      .set('Authorization', `Bearer ${token}`).send({ status: 'processing' }).expect(200);

    const { Order } = await import('../src/models/index.js');
    await Order.updateOne({ _id: body.orders[0].id }, { $set: { completionAt: new Date(Date.now() - 1000) } });

    const { runSchedulerTick } = await import('../src/services/schedulerService.js');
    await runSchedulerTick();

    const order = await Order.findById(body.orders[0].id);
    assert.equal(order.status, 'completed');
    assert.ok(order.completedAt);
  });
});
