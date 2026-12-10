import { createAppContainer } from './app.js';
import { loadConfig } from './config/env.js';

const config = loadConfig();
const container = createAppContainer(config);
const { app, logger } = container;

const server = app.listen(config.PORT, config.HOST, () => {
  logger.info('Server listening', {
    url: `http://${config.HOST}:${config.PORT}`,
    provider: config.resolvedProvider,
    ocrEnabled: config.OCR_ENABLED,
  });
});
server.requestTimeout = 120_000;
server.headersTimeout = 65_000;

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('Shutting down', { signal });
  server.close();
  const forceExit = setTimeout(() => process.exit(1), 15_000);
  forceExit.unref();
  try {
    await container.shutdown();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', { error: reason instanceof Error ? reason.message : String(reason) });
});
