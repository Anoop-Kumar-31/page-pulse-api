import pino from 'pino';
import { config } from '../config/env';

/**
 * Singleton Pino logger.
 *
 * Pino is chosen over Winston because it is ~5× faster (benchmarked by the
 * Pino team) and outputs newline-delimited JSON that integrates directly with
 * log aggregation tools (ElasticSearch, Datadog, Grafana Loki).
 */
const logger = pino({
  level: config.logLevel,
  // Pretty-print in development so humans can read it in the terminal.
  // In production logs are NDJSON consumed by the log aggregator.
  ...(config.nodeEnv === 'development'
    ? {
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname',
          },
        },
      }
    : {}),
});

export default logger;
