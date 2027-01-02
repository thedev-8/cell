import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import type { HubDatabase } from './db/database.js';
import { createApiRouter } from './routes/api.js';
import type { AgentManager } from './services/agentManager.js';
import type { HubAuth } from './services/auth.js';
import type { CellBridge } from './services/cellBridge.js';
import type { TelemetryService } from './services/telemetry.js';
import { AppError } from './utils/errors.js';
import { logger } from './utils/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp(deps: {
  db: HubDatabase;
  auth: HubAuth;
  bridge: CellBridge;
  telemetry: TelemetryService;
  agents: AgentManager;
}): express.Express {
  const app = express();
  const { auth } = deps;

  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", 'ws://127.0.0.1:*', 'ws://localhost:*'],
          fontSrc: ["'self'", 'data:'],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'self'"],
        },
      },
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'no-referrer' },
    })
  );

  // Strict Host header validation (DNS rebinding protection)
  app.use((req, res, next) => {
    if (!auth.isHostAllowed(req.headers.host)) {
      res.status(403).type('text/plain').send('Cell Command answers only on 127.0.0.1 or localhost.');
      return;
    }
    next();
  });

  // Bootstrap secret-link exchange: /?k=<token> -> HttpOnly SameSite=Strict cookie + 303 /
  app.get('/', (req, res, next) => {
    const k = typeof req.query.k === 'string' ? req.query.k : '';
    if (k) {
      if (!auth.verifyBootstrapKey(k)) {
        res
          .status(403)
          .type('text/plain')
          .send('That startup link has expired. Open the link printed by `cell hub`.');
        return;
      }
      res.setHeader(
        'Set-Cookie',
        `${auth.cookieName}=${auth.sessionToken}; Path=/; HttpOnly; SameSite=Strict`
      );
      res.setHeader('Cache-Control', 'no-store');
      res.redirect(303, '/');
      return;
    }
    next();
  });

  // Require valid HttpOnly session cookie for everything except favicon
  app.use((req, res, next) => {
    if (req.path === '/favicon.svg' || req.path === '/favicon.ico') {
      next();
      return;
    }
    if (!auth.isSignedIn(req)) {
      if (req.path.startsWith('/api/')) {
        res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Open Cell Command using the secret link printed by `cell hub`.',
          },
        });
        return;
      }
      res
        .status(403)
        .type('text/html')
        .send(
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Cell Command — Access Key Required</title>` +
            `<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#121110;color:#EDE8DF;font:15px/1.5 system-ui,sans-serif}` +
            `main{max-width:460px;padding:28px;border:1px solid #2F2B27;background:#1B1917;border-radius:6px}` +
            `h1{margin:0 0 8px;font-size:18px;color:#E8751A}p{margin:0;color:#A69D91}code{color:#EDE8DF}</style></head>` +
            `<body><main><h1>Cell Command requires its startup link</h1>` +
            `<p>Open the URL containing <code>?k=...</code> printed by <code>cell hub</code> (or <code>cell hub --status</code>). Bare localhost access is refused by design.</p></main></body></html>`
        );
      return;
    }
    next();
  });

  app.use(express.json({ limit: '256kb' }));

  // Origin + CSRF check on every API mutation
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const origin = req.headers.origin;
      const site = typeof req.headers['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'] : undefined;
      if (!auth.isOriginAllowed(origin, site)) {
        res.status(403).json({ error: { code: 'FORBIDDEN_ORIGIN', message: 'Cross-origin mutation blocked' } });
        return;
      }
      const token = typeof req.headers['x-hub-token'] === 'string' ? req.headers['x-hub-token'] : undefined;
      if (!auth.verifyCsrf(token)) {
        res.status(403).json({ error: { code: 'INVALID_CSRF', message: 'Session token mismatch; reload the page.' } });
        return;
      }
    }
    next();
  });

  // Request logging (without secrets)
  app.use('/api', (req, res, next) => {
    const t0 = Date.now();
    res.on('finish', () => {
      logger.info({ method: req.method, path: req.originalUrl, status: res.statusCode, ms: Date.now() - t0 }, 'api');
    });
    next();
  });

  app.use('/api', createApiRouter(deps));

  // Serve built React SPA when present
  const clientDist = path.resolve(__dirname, '..', '..', 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, { maxAge: '1h', index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // Global error handler (registered last)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request parameters',
          details: err.issues,
        },
      });
      return;
    }
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      });
      return;
    }
    logger.error({ err }, 'Unhandled server error');
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Unexpected server error',
      },
    });
  });

  return app;
}
