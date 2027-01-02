import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  redact: {
    paths: [
      'req.headers.cookie',
      'req.headers.authorization',
      'req.headers["x-hub-token"]',
      '*.apiKey',
      '*.api_key',
      '*.token',
      '*.pin',
    ],
    censor: '[REDACTED]',
  },
});
