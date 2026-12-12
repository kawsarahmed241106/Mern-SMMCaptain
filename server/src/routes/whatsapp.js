// Admin-only WhatsApp management API (mounted under /api/admin/whatsapp, behind requireAdmin).
import { Router } from 'express';
import { getAdminConfigView, saveConfig, testProvider } from '../services/whatsapp/configService.js';
import { listTemplates, saveTemplate, TEMPLATE_VARIABLES } from '../services/whatsapp/templateService.js';
import {
  cancelMessage,
  createCustomMessage,
  listMessages,
  retryMessage,
  sendTestTemplate,
  updateScheduledMessage
} from '../services/whatsapp/messageService.js';

const router = Router();

// A. API settings
router.get('/config', async (_req, res) => res.json({ config: await getAdminConfigView() }));
router.put('/config', async (req, res) => res.json({ config: await saveConfig(req.body ?? {}) }));
router.post('/config/test', async (req, res) => res.json(await testProvider(req.body?.provider)));

// B. Message templates
router.get('/templates', async (_req, res) => res.json({ templates: await listTemplates(), variables: TEMPLATE_VARIABLES }));
router.put('/templates/:key', async (req, res) => {
  const { enabled, body } = req.body ?? {};
  res.json({ template: await saveTemplate(req.params.key, { enabled, body }) });
});
router.post('/templates/test', async (req, res) => {
  res.status(201).json({ message: await sendTestTemplate(req.body ?? {}, req.admin) });
});

// C. Custom messages + D. logs (one collection: scope=scheduled lists the queue)
router.get('/messages', async (req, res) => res.json(await listMessages(req.query)));
router.post('/messages', async (req, res) => res.status(201).json({ message: await createCustomMessage(req.body ?? {}, req.admin) }));
router.patch('/messages/:id', async (req, res) => res.json({ message: await updateScheduledMessage(req.params.id, req.body ?? {}) }));
router.post('/messages/:id/cancel', async (req, res) => res.json({ message: await cancelMessage(req.params.id) }));
router.post('/messages/:id/retry', async (req, res) => res.json({ message: await retryMessage(req.params.id) }));

export default router;
