import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import request from 'supertest';
import { clearCollections, createAdmin, fakeFetch, startTestServer, stopTestServer } from './helpers.js';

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
const orderInput = {
  customerPhone: '01712345678',
  details: { platform: 'Facebook', postLink: 'https://www.facebook.com/post/1', dailyBudgetUsd: '5', days: '3', termsAccepted: true }
};

async function startCheckout() {
  const intent = await request(app).post('/api/checkout/intents').send(orderInput).expect(201);
  fakeFetch.responses['/api/checkout-v2'] = { json: { status: true, payment_url: 'https://pay.example-panel.com/pay/abc' } };
  return request(app).post('/api/checkout/payment-link')
    .send({ checkoutId: intent.body.checkoutId, checkoutToken: intent.body.checkoutToken });
}

describe('Admin → Uddokta settings', () => {
  it('requires an admin', async () => {
    await request(app).get('/api/admin/payment').expect(401);
    await request(app).put('/api/admin/payment').send({ apiKey: 'x' }).expect(401);
  });

  it('falls back to the environment until something is saved', async () => {
    const { body } = await admin('get', '/payment').expect(200);
    assert.equal(body.payment.apiKeySet, false);
    assert.equal(body.payment.effective.apiKeySet, true);
    assert.equal(body.payment.effective.sources.apiKey, 'env');
    assert.equal(body.payment.configured, true);
  });

  it('stores the API key encrypted, never returns it, and checkout uses the saved values', async () => {
    const saved = await admin('put', '/payment').send({
      baseUrl: 'https://pay.example-panel.com/', apiKey: 'saved-secret-key-1234', billingEmail: 'Pay@Example.com', customerName: 'SMM Buyer'
    }).expect(200);
    assert.equal(saved.body.payment.apiKeySet, true);
    assert.equal(saved.body.payment.baseUrl, 'https://pay.example-panel.com');
    assert.equal(saved.body.payment.billingEmail, 'pay@example.com');
    assert.ok(!JSON.stringify(saved.body).includes('saved-secret-key-1234'));
    assert.equal(saved.body.payment.apiKeyHint, '••••1234');

    const doc = await models.PaymentConfig.findById('uddoktapay').lean();
    assert.ok(doc.apiKey && !doc.apiKey.includes('saved-secret-key'));

    const link = await startCheckout();
    assert.equal(link.status, 200, JSON.stringify(link.body));
    const call = fakeFetch.callsTo('/api/checkout-v2')[0];
    assert.ok(call.url.startsWith('https://pay.example-panel.com/'));
    assert.equal(call.headers['RT-UDDOKTAPAY-API-KEY'], 'saved-secret-key-1234');
    assert.equal(call.body.email, 'pay@example.com');
    assert.equal(call.body.full_name, 'SMM Buyer');
  });

  it('keeps the saved key when the field is left empty, and can remove it', async () => {
    await admin('put', '/payment').send({ apiKey: 'first-key-abcd' }).expect(200);
    await admin('put', '/payment').send({ apiKey: '', billingEmail: 'x@example.com' }).expect(200);
    assert.equal((await admin('get', '/payment')).body.payment.apiKeyHint, '••••abcd');
    const cleared = await admin('put', '/payment').send({ clearApiKey: true }).expect(200);
    assert.equal(cleared.body.payment.apiKeySet, false);
    assert.equal(cleared.body.payment.effective.sources.apiKey, 'env');
  });

  it('rejects a non-https URL and a bad email', async () => {
    await admin('put', '/payment').send({ baseUrl: 'http://insecure.example.com' }).expect(400);
    await admin('put', '/payment').send({ billingEmail: 'not-an-email' }).expect(400);
  });

  it('tests the connection and reports a refused key', async () => {
    fakeFetch.responses['/api/verify-payment'] = { json: { status: false, message: 'Invalid invoice' } };
    const ok = await admin('post', '/payment/test').expect(200);
    assert.equal(ok.body.result.ok, true);

    fakeFetch.responses['/api/verify-payment'] = { status: 401, json: { message: 'Unauthorized Action' } };
    const bad = await admin('post', '/payment/test').expect(200);
    assert.equal(bad.body.result.ok, false);
    assert.match(bad.body.result.message, /refused the API key/);
    assert.equal((await admin('get', '/payment')).body.payment.lastTest.ok, false);
  });
});
