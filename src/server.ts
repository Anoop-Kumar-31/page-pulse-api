import { createApp } from './app';
import { config } from './config/env';
import logger from './utils/logger';

const app = createApp();

const server = app.listen(config.port, () => {
  logger.info(
    {
      port: config.port,
      env: config.nodeEnv,
      cacheTtlSeconds: config.cacheTtlSeconds,
      rateLimitMax: config.rateLimitMax,
      concurrencyLimit: config.concurrencyLimit,
    },
    '🚀 Page Pulse server started',
  );
});

/**
 * Graceful shutdown handler.
 *
 * On SIGTERM (sent by hosting platforms, Kubernetes, Docker stop):
 *   1. Stop accepting new connections.
 *   2. Allow in-flight requests to complete (up to 10 s).
 *   3. Exit cleanly.
 *
 * This prevents mid-flight requests from being killed and avoids 503s
 * during rolling deployments.
 */
function gracefulShutdown(signal: string): void {
  logger.info({ signal }, 'Shutdown signal received, closing server…');

  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out — forcing exit');
    process.exit(1);
  }, 10_000);

  server.close(() => {
    clearTimeout(forceExitTimer);
    logger.info('Server closed cleanly');
    process.exit(0);
  });
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception — exiting');
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  logger.fatal({ reason }, 'Unhandled promise rejection — exiting');
  process.exit(1);
});

export { server };
