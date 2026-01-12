// Structured logging using pino

import pino from 'pino';

const isDev = process.env.NODE_ENV !== 'production';

// Note: pino-pretty transport doesn't work well with Bun's runtime
// Using basic pino without transport for compatibility
export const logger = pino({
  level: process.env.LOG_LEVEL || (isDev ? 'debug' : 'info'),
});

// Create a child logger with a specific context
export function createLogger(context: string): pino.Logger {
  return logger.child({ context });
}
