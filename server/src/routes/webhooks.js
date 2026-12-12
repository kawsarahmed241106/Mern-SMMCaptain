// Delivery receipts from the WhatsApp providers. Mounted before the JSON parser because
// Meta's signature is computed over the raw request body.
import crypto from 'node:crypto';
import express, { Router } from 'express';
import { safeEqual } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';
import { getDecryptedConfig } from '../services/whatsapp/configService.js';
import { applyDeliveryStatus } from '../services/whatsapp/messageService.js';

const router = Router();
const raw = express.raw({ type: '*/*', limit: '1mb' });

const parse = buffer => {
  try {
    return JSON.parse(Buffer.isBuffer(buffer) ? buffer.toString('utf8') : '{}');
  } catch {
    return null;
  }
};

// ---- Meta WhatsApp Cloud API ----

// Subscription check: Meta echoes hub.challenge when the verify token matches.
router.get('/meta', async (req, res) => {
  const { metaCloud } = await getDecryptedConfig();
  const ok = req.query['hub.mode'] === 'subscribe' && metaCloud.webhookVerifyToken &&
    safeEqual(req.query['hub.verify_token'], metaCloud.webhookVerifyToken);
  if (!ok) return res.sendStatus(403);
  res.type('text/plain').send(String(req.query['hub.challenge'] ?? ''));
});

router.post('/meta', raw, async (req, res) => {
  const { metaCloud } = await getDecryptedConfig();
  if (!metaCloud.appSecret) {
    logger.warn('Meta webhook ignored: set the App Secret in WhatsApp → API settings to verify webhook signatures.');
    return res.sendStatus(403);
  }
  const expected = `sha256=${crypto.createHmac('sha256', metaCloud.appSecret).update(req.body || Buffer.alloc(0)).digest('hex')}`;
  if (!safeEqual(req.get('x-hub-signature-256'), expected)) return res.sendStatus(401);

  const payload = parse(req.body);
  res.sendStatus(200); // acknowledge quickly; Meta retries on slow responses
  for (const entry of payload?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      for (const status of change.value?.statuses ?? []) {
        const error = status.errors?.[0];
        await applyDeliveryStatus(status.id, status.status, {
          error: error ? `${error.title || 'Delivery failed'}${error.error_data?.details ? `: ${error.error_data.details}` : ''}` : undefined,
          raw: { status: status.status, timestamp: status.timestamp }
        }).catch(err => logger.error('Meta webhook status update failed:', err));
      }
    }
  }
});

// ---- Green API ----
// Set the webhook URL and "webhookUrlToken" in the Green API console; Green API then sends
// "Authorization: Bearer <token>" with every call.
const GREEN_STATUS = { sent: 'sent', delivered: 'delivered', read: 'read', failed: 'failed', noAccount: 'failed', notInGroup: 'failed' };

router.post('/green-api', raw, async (req, res) => {
  const { greenApi } = await getDecryptedConfig();
  const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!greenApi.webhookToken || !safeEqual(token, greenApi.webhookToken)) return res.sendStatus(401);

  const payload = parse(req.body);
  res.sendStatus(200);
  if (payload?.typeWebhook !== 'outgoingMessageStatus') return;
  const status = GREEN_STATUS[payload.status];
  if (!status) return;
  await applyDeliveryStatus(payload.idMessage, status, {
    error: status === 'failed' ? `Green API reported "${payload.status}"${payload.description ? `: ${payload.description}` : ''}` : undefined,
    raw: { status: payload.status, timestamp: payload.timestamp }
  }).catch(err => logger.error('Green API webhook status update failed:', err));
});

export default router;
