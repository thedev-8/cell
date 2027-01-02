import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { HubDatabase } from './db/database.js';
import { AgentManager } from './services/agentManager.js';
import { HubAuth } from './services/auth.js';
import { CellBridge } from './services/cellBridge.js';
import { TelemetryService } from './services/telemetry.js';
import { logger } from './utils/logger.js';

const db = new HubDatabase(env.HUB_DB_PATH, env.WORK_ROOT, env.DEFAULT_BLUEPRINT);
const auth = new HubAuth(db, env.PORT, env.HUB_BOOTSTRAP_KEY);
const bridge = new CellBridge(db);
const telemetry = new TelemetryService(db, bridge);
const agents = new AgentManager(db, bridge, telemetry);

const app = createApp({ db, auth, bridge, telemetry, agents });
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });
const clients = new Set<WebSocket>();

server.on('upgrade', (req, socket, head) => {
  const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
  if (pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const origin = req.headers.origin;
  const site = typeof req.headers['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'] : undefined;
  if (!auth.isHostAllowed(req.headers.host) || !auth.isOriginAllowed(origin, site) || !auth.isSignedIn(req)) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

wss.on('connection', (ws) => {
  clients.add(ws);
  void telemetry.getTelemetry().then((data) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type: 'telemetry', data }));
    }
  });
  ws.on('close', () => clients.delete(ws));
  ws.on('error', () => clients.delete(ws));
});

const unsub = agents.subscribe((event) => {
  const payload = JSON.stringify(event);
  for (const ws of clients) {
    if (ws.readyState === ws.OPEN) {
      ws.send(payload);
    }
  }
});

// Persist runtime link metadata (0600) inside ~/.config/cell/hub-runtime.json so `cell hub --status` can display it
const runtimeFile = path.join(env.CELL_HOME, 'hub-runtime.json');

server.listen(env.PORT, env.HOST, () => {
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : env.PORT;
  auth.setPort(actualPort);
  agents.startBackgroundLoops();

  try {
    fs.mkdirSync(env.CELL_HOME, { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      runtimeFile,
      JSON.stringify({ pid: process.pid, port: actualPort, url: auth.bootstrapUrl, startedAt: Math.floor(Date.now() / 1000) }),
      { mode: 0o600 }
    );
  } catch (err) {
    logger.warn({ err }, 'Could not write hub-runtime.json');
  }

  console.log(`Cell Command listening on ${auth.bootstrapUrl}`);
  logger.info({ port: actualPort, host: env.HOST }, 'Cell Command started');
});

function shutdown(signal: string): void {
  logger.info({ signal }, 'Shutting down Cell Command');
  unsub();
  agents.stopAll();
  for (const ws of clients) ws.close();
  wss.close();
  try {
    if (fs.existsSync(runtimeFile)) fs.unlinkSync(runtimeFile);
  } catch {
    // ignore
  }
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
