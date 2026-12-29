import assert from 'node:assert/strict';
import { after, before, it } from 'node:test';
import request from 'supertest';
import { createAdmin, startTestServer, stopTestServer } from './helpers.js';

let app;
let token;

before(async () => {
  app = await startTestServer();
  await createAdmin();
  const res = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'correct horse battery' });
  token = res.body.token;
});
after(stopTestServer);

const save = body => request(app).put('/api/admin/settings/invoice-defaults').set('Authorization', `Bearer ${token}`).send(body);

it('saves invoice defaults, and a service invoice leaves the dollar rate alone', async () => {
  await save({ dollarRate: 142.5, invoiceMobileBankingNumber: '01700000000' }).expect(200);
  const { settings } = (await save({ invoiceMobileBankingNumber: '01800000000' }).expect(200)).body;
  assert.equal(settings.dollarRate, 142.5);
  assert.equal(settings.invoiceMobileBankingNumber, '01800000000');
  await save({ dollarRate: 0, invoiceMobileBankingNumber: '01800000000' }).expect(400);
  await save({ dollarRate: '', invoiceMobileBankingNumber: '01800000000' }).expect(400);
  await save({ invoiceMobileBankingNumber: '123' }).expect(400);
});
