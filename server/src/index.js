import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { bootAutomation } from './services/automationService.js';
import logger from './utils/logger.js';

async function main() {
  await connectDB();
  // Start scheduled automation (once per process; skipped with a warning
  // when Mongo is unavailable — on-demand sync still works). A failure
  // here must never prevent the API from starting.
  try { await bootAutomation(); } catch (err) { logger.warn(`[automation] bootAutomation failed (on-demand sync still available): ${err.message}`); }
  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info(`KDP Intelligence API listening on port ${env.PORT} (${env.NODE_ENV})`);
  });
  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signal} — shutting down gracefully`);
    server.close(async () => {
      try { await disconnectDB(); } catch (e) { logger.error('Error disconnecting DB', { message: e.message }); }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
main().catch((err) => {
  logger.error('Failed to start server', { message: err.message, stack: err.stack });
  process.exit(1);
});
