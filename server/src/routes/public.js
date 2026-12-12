import { Router } from 'express';
import { checkoutLimiter, trackLimiter } from '../middleware/rateLimits.js';
import { getPublicSettings } from '../services/settingsService.js';
import { createCheckoutIntent, createPaymentLink, verifyCheckoutPayment } from '../services/checkoutService.js';
import { trackOrders } from '../services/trackService.js';

const router = Router();

router.get('/settings', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ settings: await getPublicSettings() });
});

router.post('/checkout/intents', checkoutLimiter, async (req, res) => {
  const { customerPhone, adWhatsapp, details } = req.body ?? {};
  res.status(201).json(await createCheckoutIntent({ customerPhone, adWhatsapp, details }));
});

router.post('/checkout/payment-link', checkoutLimiter, async (req, res) => {
  const { checkoutId, checkoutToken } = req.body ?? {};
  res.json(await createPaymentLink({ checkoutId, checkoutToken }));
});

router.post('/checkout/verify', checkoutLimiter, async (req, res) => {
  const { invoiceId, checkoutToken } = req.body ?? {};
  res.json(await verifyCheckoutPayment({ invoiceId, checkoutToken }));
});

router.get('/track', trackLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ orders: await trackOrders(req.query.q) });
});

export default router;
