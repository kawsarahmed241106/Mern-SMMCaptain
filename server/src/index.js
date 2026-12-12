import { assertRequiredEnv, env } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { createApp } from './app.js';
import { ensureSettingsDocument } from './services/settingsService.js';
import { ensureTemplates } from './services/whatsapp/templateService.js';
import { getActiveProvider } from './services/whatsapp/configService.js';
import { paymentGatewayConfigured } from './services/uddoktapayService.js';
import { startScheduler, stopScheduler } from './services/schedulerService.js';
import { logger } from './utils/logger.js';

async function main() {
  assertRequiredEnv();
  await connectDatabase(env.mongoUri);
  await ensureSettingsDocument();
  await ensureTemplates();

  const whatsapp = await getActiveProvider();
  if (!whatsapp.provider) logger.warn(`WhatsApp messages will fail until a provider is set up: ${whatsapp.reason}`);
  if (!(await paymentGatewayConfigured())) logger.warn('UddoktaPay is not configured: set it in Admin → Uddokta (or UDDOKTAPAY_* in .env). Checkout will return 503.');

  const server = createApp().listen(env.port, () => {
    logger.info(`SMMCaptain API listening on http://localhost:${env.port} (${env.nodeEnv}).`);
  });
  if (env.schedulerEnabled) startScheduler();

  const shutdown = async signal => {
    logger.info(`${signal} received, shutting down.`);
    stopScheduler();
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch(error => {
  logger.error('Server failed to start:', error);
  process.exit(1);
});
