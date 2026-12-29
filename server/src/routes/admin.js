import { Router } from 'express';
import { requireAdmin } from '../middleware/auth.js';
import { getSettings, saveInvoiceDefaults, saveSettings } from '../services/settingsService.js';
import { changeOrderStatus, renewOrder } from '../services/orderLifecycleService.js';
import { budgetSummary, createOfflineOrder, deleteOrder, listOrders, updateOrder } from '../services/adminOrderService.js';

import whatsappRoutes from './whatsapp.js';
import { dashboardSummary } from '../services/dashboardService.js';
import { newOrdersOn, salesReport } from '../services/salesService.js';
import { boostSpend } from '../services/boostSpendService.js';
import { getAdminPaymentView, savePaymentConfig, testPaymentConfig } from '../services/uddoktapayService.js';

const router = Router();
router.use(requireAdmin);
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// Site settings
router.get('/dashboard', async (_req, res) => res.json(await dashboardSummary()));
router.get('/new-orders', async (req, res) => res.json(await newOrdersOn(req.query.date)));
router.get('/reports/sales', async (req, res) => res.json(await salesReport(req.query.year)));
router.get('/boost-spend', async (req, res) => res.json(await boostSpend({ from: req.query.from, to: req.query.to, count: req.query.days })));
router.get('/settings', async (_req, res) => res.json({ settings: await getSettings() }));
router.put('/settings', async (req, res) => res.json({ settings: await saveSettings(req.body?.settings) }));
router.put('/settings/invoice-defaults', async (req, res) => res.json({ settings: await saveInvoiceDefaults(req.body ?? {}) }));

// UddoktaPay (API key is write-only: responses never include it)
router.get('/payment', async (_req, res) => res.json({ payment: await getAdminPaymentView() }));
router.put('/payment', async (req, res) => res.json({ payment: await savePaymentConfig(req.body ?? {}) }));
router.post('/payment/test', async (_req, res) => res.json({ result: await testPaymentConfig() }));

// Orders
router.get('/orders', async (req, res) => res.json({ orders: await listOrders({ search: req.query.search, campaignId: req.query.campaignId }) }));
router.get('/orders/budget-summary', async (_req, res) => res.json(await budgetSummary()));
router.post('/orders/offline', async (req, res) => res.status(201).json({ order: await createOfflineOrder(req.body ?? {}) }));
router.patch('/orders/:id/status', async (req, res) => {
  const { status, cancellationReason, partialReason, statusNote, profitPerUsd } = req.body ?? {};
  res.json({ order: await changeOrderStatus(req.params.id, status, { cancellationReason, partialReason, statusNote, profitPerUsd }) });
});
router.post('/orders/:id/renew', async (req, res) => res.json({ order: await renewOrder(req.params.id, req.body ?? {}, req.admin) }));
router.patch('/orders/:id', async (req, res) => res.json({ order: await updateOrder(req.params.id, req.body ?? {}) }));
router.delete('/orders/:id', async (req, res) => {
  const order = await deleteOrder(req.params.id, req.admin, req.body?.password);
  res.json({ deleted: true, orderNumber: order.orderNumber });
});

// WhatsApp automation management
router.use('/whatsapp', whatsappRoutes);

export default router;
