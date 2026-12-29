import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import request from 'supertest';
import { clearCollections, createAdmin, fakeFetch, startTestServer, stopTestServer } from './helpers.js';

const GREEN_SEND = '/waInstance1101/sendMessage/green-token';
const HOUR = 3600000;
const DAY = 24 * HOUR;

let app;
let token;
let models;
let messages;

before(async () => {
  app = await startTestServer();
  models = await import('../src/models/index.js');
  messages = await import('../src/services/whatsapp/messageService.js');
});
after(stopTestServer);
beforeEach(async () => {
  await clearCollections();
  await createAdmin();
  const res = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'correct horse battery' });
  token = res.body.token;
  let counter = 0;
  fakeFetch.responses[GREEN_SEND] = { json: () => ({ idMessage: `GREEN-${++counter}` }) };
});

const admin = (method, path) => request(app)[method](`/api/admin${path}`).set('Authorization', `Bearer ${token}`);

async function useGreenApi() {
  await admin('put', '/whatsapp/config').send({
    activeProvider: 'green_api',
    greenApi: { apiUrl: 'https://api.green-api.com', idInstance: '1101', apiTokenInstance: 'green-token', webhookToken: 'hook-secret' }
  }).expect(200);
}

async function offlineOrder(days = 3) {
  const res = await admin('post', '/orders/offline').send({
    customerName: 'Rahim', customerPhone: '01812345678', durationDays: days, dailyBudgetUsd: 5,
    facebookVideoLink: 'https://www.facebook.com/watch/?v=1'
  }).expect(201);
  return res.body.order;
}

const setStatus = (id, body) => admin('patch', `/orders/${id}/status`).send(body);
const messagesFor = (orderId, type) => models.WhatsAppMessage.find({ order: orderId, ...(type ? { type } : {}) }).sort({ createdAt: 1 });

describe('API settings', () => {
  it('stores credentials encrypted and never returns them', async () => {
    await useGreenApi();
    const view = await admin('get', '/whatsapp/config').expect(200);
    const text = JSON.stringify(view.body);
    assert.ok(!text.includes('green-token'), 'token not exposed');
    assert.equal(view.body.config.greenApi.apiTokenInstanceSet, true);
    assert.equal(view.body.config.activeProvider, 'green_api');

    const stored = await models.WhatsAppConfig.findById('whatsapp').lean();
    assert.match(stored.greenApi.apiTokenInstance, /^enc:v1:/);

    // Saving without the token keeps it.
    await admin('put', '/whatsapp/config').send({ greenApi: { idInstance: '1101', apiTokenInstance: '' } }).expect(200);
    const again = await models.WhatsAppConfig.findById('whatsapp').lean();
    assert.equal(again.greenApi.apiTokenInstance.length > 0, true);
  });

  it('is admin only', async () => {
    await request(app).get('/api/admin/whatsapp/config').expect(401);
  });
});

describe('order automation', () => {
  it('sends one confirmation for a new order through the active provider', async () => {
    await useGreenApi();
    const order = await offlineOrder();
    await messages.processDueMessages();
    await messages.processDueMessages();

    const sent = await messagesFor(order.id, 'order_confirmation');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].status, 'sent');
    assert.equal(sent[0].provider, 'green_api');
    assert.equal(sent[0].providerMessageId, 'GREEN-1');
    assert.equal(sent[0].phone, '8801812345678');
    assert.match(sent[0].body, new RegExp(order.orderNumber));
    assert.match(sent[0].body, /Rahim/);

    const calls = fakeFetch.callsTo(GREEN_SEND);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.chatId, '8801812345678@c.us');
  });

  it('marks messages failed when no provider is configured', async () => {
    const order = await offlineOrder();
    await messages.processDueMessages();
    const [message] = await messagesFor(order.id, 'order_confirmation');
    assert.equal(message.status, 'failed');
    assert.match(message.error, /No WhatsApp provider/);
  });

  it('processing: sends the message, computes completion and schedules the reminder 24 h before', async () => {
    await useGreenApi();
    const order = await offlineOrder(3);
    const res = await setStatus(order.id, { status: 'processing' }).expect(200);
    const started = new Date(res.body.order.processingStartedAt).getTime();
    const completion = new Date(res.body.order.completionAt).getTime();
    assert.equal(completion - started, 3 * DAY);

    // Setting the same status again must not send a second message.
    await setStatus(order.id, { status: 'processing' }).expect(200);
    await messages.processDueMessages();

    const processing = await messagesFor(order.id, 'order_processing');
    assert.equal(processing.length, 1);
    assert.equal(processing[0].status, 'sent');

    const [reminder] = await messagesFor(order.id, 'expiry_reminder');
    assert.equal(reminder.status, 'scheduled');
    assert.equal(reminder.scheduledAt.getTime(), completion - DAY);
  });

  it('1-day orders get the reminder 6 hours before completion', async () => {
    await useGreenApi();
    const order = await offlineOrder(1);
    const res = await setStatus(order.id, { status: 'processing' }).expect(200);
    const [reminder] = await messagesFor(order.id, 'expiry_reminder');
    assert.equal(reminder.scheduledAt.getTime(), new Date(res.body.order.completionAt).getTime() - 6 * HOUR);
    assert.match(reminder.body, /৬/);
  });

  it('cancelling cancels the reminder and sends the reason', async () => {
    await useGreenApi();
    const order = await offlineOrder();
    await setStatus(order.id, { status: 'processing' }).expect(200);
    await setStatus(order.id, { status: 'cancelled' }).expect(400);
    await setStatus(order.id, { status: 'cancelled', cancellationReason: 'Page access missing', statusNote: 'Refund in 24h' }).expect(200);
    await messages.processDueMessages();

    const [reminder] = await messagesFor(order.id, 'expiry_reminder');
    assert.equal(reminder.status, 'cancelled');
    const [cancelled] = await messagesFor(order.id, 'order_cancelled');
    assert.equal(cancelled.status, 'sent');
    assert.match(cancelled.body, /Page access missing/);
    assert.match(cancelled.body, /Refund in 24h/);
  });

  it('partial requires a reason and is never auto-completed', async () => {
    await useGreenApi();
    const order = await offlineOrder();
    await setStatus(order.id, { status: 'processing' }).expect(200);
    await setStatus(order.id, { status: 'partial' }).expect(400);
    await setStatus(order.id, { status: 'partial', partialReason: 'Budget ran out early' }).expect(200);

    const { completeFinishedCampaigns } = await import('../src/services/schedulerService.js');
    await completeFinishedCampaigns(new Date(Date.now() + 10 * DAY));
    const saved = await models.Order.findById(order.id);
    assert.equal(saved.status, 'partial');

    await messages.processDueMessages();
    const [partial] = await messagesFor(order.id, 'order_partial');
    assert.match(partial.body, /Budget ran out early/);
    assert.equal(partial.status, 'sent');
  });

  it('auto-completes at the completion time and sends the completed message', async () => {
    await useGreenApi();
    const order = await offlineOrder();
    await setStatus(order.id, { status: 'processing' }).expect(200);
    await models.Order.updateOne({ _id: order.id }, { $set: { completionAt: new Date(Date.now() - 1000) } });

    const { runSchedulerTick } = await import('../src/services/schedulerService.js');
    await runSchedulerTick();

    const saved = await models.Order.findById(order.id);
    assert.equal(saved.status, 'completed');
    assert.ok(saved.completedAt);
    const [completed] = await messagesFor(order.id, 'order_completed');
    assert.equal(completed.status, 'sent');
    const [reminder] = await messagesFor(order.id, 'expiry_reminder');
    assert.equal(reminder.status, 'cancelled');
  });

  it('editing the duration reschedules the reminder', async () => {
    await useGreenApi();
    const order = await offlineOrder(3);
    await setStatus(order.id, { status: 'processing' }).expect(200);
    const edited = await admin('patch', `/orders/${order.id}`).send({ days: 5 }).expect(200);
    const completion = new Date(edited.body.order.completionAt).getTime();

    const reminders = await messagesFor(order.id, 'expiry_reminder');
    assert.equal(reminders.length, 2);
    assert.equal(reminders[0].status, 'cancelled');
    assert.equal(reminders[1].status, 'scheduled');
    assert.equal(reminders[1].scheduledAt.getTime(), completion - DAY);
  });

  it('a disabled template sends nothing', async () => {
    await useGreenApi();
    await admin('put', '/whatsapp/templates/order_confirmation').send({ enabled: false }).expect(200);
    const order = await offlineOrder();
    assert.equal((await messagesFor(order.id, 'order_confirmation')).length, 0);
  });
});

describe('sending and retries', () => {
  it('retries temporary failures and fails permanently on rejections', async () => {
    await useGreenApi();
    fakeFetch.responses[GREEN_SEND] = { status: 503, json: { message: 'busy' } };
    const created = await admin('post', '/whatsapp/messages').send({ phone: '01712345678', message: 'Hello' }).expect(201);
    await messages.processDueMessages();
    let message = await models.WhatsAppMessage.findById(created.body.message.id);
    assert.equal(message.status, 'pending');
    assert.equal(message.attemptCount, 1);
    assert.ok(message.nextAttemptAt.getTime() > Date.now());

    fakeFetch.responses[GREEN_SEND] = { status: 400, json: { message: 'bad chatId' } };
    await models.WhatsAppMessage.updateOne({ _id: message._id }, { $set: { nextAttemptAt: new Date() } });
    await messages.processDueMessages();
    message = await models.WhatsAppMessage.findById(message._id);
    assert.equal(message.status, 'failed');
    assert.match(message.error, /bad chatId/);

    fakeFetch.responses[GREEN_SEND] = { json: { idMessage: 'OK-1' } };
    await admin('post', `/whatsapp/messages/${message._id}/retry`).expect(200);
    await messages.processDueMessages();
    message = await models.WhatsAppMessage.findById(message._id);
    assert.equal(message.status, 'sent');
  });

  it('schedules, edits and cancels custom messages', async () => {
    const created = await admin('post', '/whatsapp/messages').send({
      phone: '+8801712345678', message: 'Eid offer', title: 'Promo', sendAtLocal: '2099-01-01T10:00'
    }).expect(201);
    const id = created.body.message.id;
    assert.equal(created.body.message.status, 'scheduled');
    assert.equal(new Date(created.body.message.scheduledAt).toISOString(), '2099-01-01T04:00:00.000Z');

    await admin('patch', `/whatsapp/messages/${id}`).send({ message: 'Updated offer' }).expect(200);
    const scheduled = await admin('get', '/whatsapp/messages?scope=scheduled').expect(200);
    assert.equal(scheduled.body.messages[0].body, 'Updated offer');

    await admin('post', `/whatsapp/messages/${id}/cancel`).expect(200);
    await admin('patch', `/whatsapp/messages/${id}`).send({ message: 'Too late' }).expect(409);
    await admin('post', '/whatsapp/messages').send({ phone: '017', message: 'x' }).expect(400);
  });

  it('filters the message log', async () => {
    await useGreenApi();
    await offlineOrder();
    await admin('post', '/whatsapp/messages').send({ phone: '01799999999', message: 'Hi' }).expect(201);
    await messages.processDueMessages();
    const custom = await admin('get', '/whatsapp/messages?type=custom').expect(200);
    assert.equal(custom.body.total, 1);
    const byPhone = await admin('get', '/whatsapp/messages?phone=01812345678').expect(200);
    assert.equal(byPhone.body.total, 1);
    const sent = await admin('get', '/whatsapp/messages?status=sent&provider=green_api').expect(200);
    assert.equal(sent.body.total, 2);
  });
});

describe('delivery webhooks', () => {
  it('Green API receipts need the webhook token', async () => {
    await useGreenApi();
    await admin('post', '/whatsapp/messages').send({ phone: '01712345678', message: 'Hi' }).expect(201);
    await messages.processDueMessages();
    const body = { typeWebhook: 'outgoingMessageStatus', idMessage: 'GREEN-1', status: 'delivered' };
    await request(app).post('/api/webhooks/green-api').send(body).expect(401);
    await request(app).post('/api/webhooks/green-api').set('Authorization', 'Bearer hook-secret').send(body).expect(200);
    await new Promise(resolve => setTimeout(resolve, 50)); // the receipt is applied after the 200 reply
    const message = await models.WhatsAppMessage.findOne({ providerMessageId: 'GREEN-1' });
    assert.equal(message.status, 'delivered');
  });

  it('Meta receipts need a valid signature', async () => {
    await admin('put', '/whatsapp/config').send({
      activeProvider: 'meta_cloud',
      metaCloud: { phoneNumberId: '555', accessToken: 'meta-token', appSecret: 'app-secret', webhookVerifyToken: 'verify-me' }
    }).expect(200);
    fakeFetch.responses['/v21.0/555/messages'] = { json: { messages: [{ id: 'wamid.ABC' }] } };
    await admin('post', '/whatsapp/messages').send({ phone: '01712345678', message: 'Hi' }).expect(201);
    await messages.processDueMessages();

    const challenge = await request(app).get('/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42').expect(200);
    assert.equal(challenge.text, '42');
    await request(app).get('/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42').expect(403);

    const payload = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.ABC', status: 'read' }] } }] }] });
    const signature = `sha256=${crypto.createHmac('sha256', 'app-secret').update(payload).digest('hex')}`;
    await request(app).post('/api/webhooks/meta').set('Content-Type', 'application/json').set('X-Hub-Signature-256', 'sha256=bad').send(payload).expect(401);
    await request(app).post('/api/webhooks/meta').set('Content-Type', 'application/json').set('X-Hub-Signature-256', signature).send(payload).expect(200);
    await new Promise(resolve => setTimeout(resolve, 50));
    const message = await models.WhatsAppMessage.findOne({ providerMessageId: 'wamid.ABC' });
    assert.equal(message.status, 'delivered');
    assert.ok(message.readAt);
  });
});

describe('templates', () => {
  it('drops lines whose placeholders are empty', async () => {
    const { renderTemplate } = await import('../src/services/whatsapp/templateService.js');
    const text = renderTemplate('Hi {{customer_name}}\nLink: {{post_link}}\nBye', { customer_name: 'Rahim', post_link: '' });
    assert.equal(text, 'Hi Rahim\nBye');
  });

  it('lists all templates with variables', async () => {
    const res = await admin('get', '/whatsapp/templates').expect(200);
    assert.deepEqual(res.body.templates.map(t => t.key).sort(), [
      'expiry_reminder', 'order_cancelled', 'order_completed', 'order_confirmation', 'order_partial', 'order_processing', 'order_renewed'
    ]);
    assert.ok(res.body.variables.some(([name]) => name === 'expected_completion_time'));
  });
});

describe('custom message lists', () => {
  it('splits custom messages into waiting and finished, without order messages', async () => {
    await useGreenApi();
    await offlineOrder(); // queues an order confirmation (not custom)
    const later = await admin('post', '/whatsapp/messages').send({ phone: '01812345678', message: 'Later', sendAtLocal: '2099-01-01T10:00' }).expect(201);
    const now = await admin('post', '/whatsapp/messages').send({ phone: '01812345678', message: 'Now' }).expect(201);
    await messages.processDueMessages();

    const pending = (await admin('get', '/whatsapp/messages?type=custom&scope=scheduled').expect(200)).body;
    assert.deepEqual(pending.messages.map(m => m.id), [later.body.message.id]);

    const sent = (await admin('get', '/whatsapp/messages?type=custom&scope=sent').expect(200)).body;
    assert.deepEqual(sent.messages.map(m => m.id), [now.body.message.id]);
    assert.equal(sent.messages[0].status, 'sent');
    assert.ok(sent.messages.every(m => m.type === 'custom'));
  });
});

describe('message choice for offline orders', () => {
  const create = whatsappMessages => admin('post', '/orders/offline').send({
    customerName: 'Rahim', customerPhone: '01812345678', durationDays: 3, dailyBudgetUsd: 5,
    facebookVideoLink: 'https://www.facebook.com/watch/?v=1', whatsappMessages
  });

  it('sends only the messages the admin picked', async () => {
    const { body } = await create(['order_processing', 'order_cancelled']).expect(201);
    const id = body.order.id;
    assert.deepEqual(body.order.whatsappMessages, ['order_processing', 'order_cancelled']);
    assert.equal((await messagesFor(id, 'order_confirmation')).length, 0);

    await setStatus(id, { status: 'processing' }).expect(200);
    assert.equal((await messagesFor(id, 'order_processing')).length, 1);
    assert.equal((await messagesFor(id, 'expiry_reminder')).length, 0);

    await setStatus(id, { status: 'completed' }).expect(200);
    assert.equal((await messagesFor(id, 'order_completed')).length, 0);
  });

  it('sends nothing when no message is picked', async () => {
    const { body } = await create([]).expect(201);
    await setStatus(body.order.id, { status: 'processing' }).expect(200);
    assert.equal((await messagesFor(body.order.id)).length, 0);
  });

  it('sends every message when no choice is given', async () => {
    const order = await offlineOrder();
    await setStatus(order.id, { status: 'processing' }).expect(200);
    const types = (await messagesFor(order.id)).map(m => m.type).sort();
    assert.deepEqual(types, ['expiry_reminder', 'order_confirmation', 'order_processing']);
  });

  it('rejects unknown message types', async () => {
    await create(['custom']).expect(400);
  });
});

describe('order numbers', () => {
  it('counts up from SC-1452 across days', async () => {
    const first = await offlineOrder();
    const second = await offlineOrder();
    assert.equal(first.orderNumber, 'SC-1452');
    assert.equal(second.orderNumber, 'SC-1453');
    const track = await request(app).get('/api/track').query({ q: 'sc-1453' }).expect(200);
    assert.equal(track.body.orders[0].orderNumber, 'SC-1453');
    const { ORDER_NUMBER_PATTERN } = await import('../src/services/trackService.js');
    assert.ok(ORDER_NUMBER_PATTERN.test('SC-20261211-1041')); // older orders still trackable
    assert.ok(!ORDER_NUMBER_PATTERN.test('SC-0001'));
  });
});
