import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { HubDatabase } from '../src/db/database.js';
import { AgentManager } from '../src/services/agentManager.js';
import { HubAuth } from '../src/services/auth.js';
import { CellBridge } from '../src/services/cellBridge.js';
import { isValidServiceUnit, TelemetryService } from '../src/services/telemetry.js';

describe('Cell Command API & security invariants', () => {
  let tmpDir: string;
  let db: HubDatabase;
  let auth: HubAuth;
  let app: ReturnType<typeof createApp>;
  let agents: AgentManager;
  let cookie: string;
  let csrf: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cell-hub-test-'));
    const projectDir = path.join(tmpDir, 'sample-app');
    fs.mkdirSync(projectDir, { recursive: true });

    db = new HubDatabase(':memory:', tmpDir, 'agy');
    db.setSetting('work_root', tmpDir);
    auth = new HubAuth(db, 4420, 'test-bootstrap-key-1234567890');
    const bridge = new CellBridge(db);
    const telemetry = new TelemetryService(db, bridge);
    agents = new AgentManager(db, bridge, telemetry);
    app = createApp({ db, auth, bridge, telemetry, agents });

    // Exchange bootstrap key for session cookie
    const boot = await request(app)
      .get(`/?k=${auth.bootstrapKey}`)
      .set('Host', '127.0.0.1:4420');
    expect(boot.status).toBe(303);
    const rawCookie = boot.headers['set-cookie']?.[0] ?? '';
    expect(rawCookie).toContain('HttpOnly');
    expect(rawCookie).toContain('SameSite=Strict');
    cookie = rawCookie.split(';')[0] ?? '';

    const sess = await request(app)
      .get('/api/auth/session')
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie);
    expect(sess.status).toBe(200);
    csrf = sess.body.data.csrfToken;
  });

  afterEach(() => {
    agents.stopAll();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('blocks untrusted Host header, missing cookie, and missing CSRF token', async () => {
    const badHost = await request(app).get('/api/topics').set('Host', 'evil.example:4420');
    expect(badHost.status).toBe(403);

    const noCookie = await request(app).get('/api/topics').set('Host', '127.0.0.1:4420');
    expect(noCookie.status).toBe(401);

    const noCsrf = await request(app)
      .post('/api/topics')
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie)
      .send({ title: 'Test', projectPath: tmpDir, blueprint: 'agy' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('INVALID_CSRF');
  });

  it('enforces PIN lock and unlock cleanly', async () => {
    const setRes = await request(app)
      .post('/api/auth/pin')
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie)
      .set('X-Hub-Token', csrf)
      .send({ pin: '4829' });
    expect(setRes.status).toBe(200);

    await request(app)
      .post('/api/auth/lock')
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie)
      .set('X-Hub-Token', csrf);

    const blocked = await request(app)
      .get('/api/topics')
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie);
    expect(blocked.status).toBe(403);

    const badUnlock = await request(app)
      .post('/api/auth/unlock')
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie)
      .set('X-Hub-Token', csrf)
      .send({ pin: '0000' });
    expect(badUnlock.status).toBe(401);

    const goodUnlock = await request(app)
      .post('/api/auth/unlock')
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie)
      .set('X-Hub-Token', csrf)
      .send({ pin: '4829' });
    expect(goodUnlock.status).toBe(200);

    const okAgain = await request(app)
      .get('/api/topics')
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie);
    expect(okAgain.status).toBe(200);
  });

  it('manages topics, work items, notes, schedules, and rejects out-of-workspace paths', async () => {
    const badPath = await request(app)
      .post('/api/topics')
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie)
      .set('X-Hub-Token', csrf)
      .send({ title: 'Escape', projectPath: '/etc', blueprint: 'agy' });
    expect(badPath.status).toBe(400);

    const sampleDir = path.join(tmpDir, 'sample-app');
    const created = await request(app)
      .post('/api/topics')
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie)
      .set('X-Hub-Token', csrf)
      .send({
        title: 'Sample App Launch',
        projectPath: sampleDir,
        blueprint: 'qwen',
        goalText: 'Ship cleanly',
      });
    expect(created.status).toBe(201);
    const topicId = created.body.data.id as string;

    const todo = await request(app)
      .post(`/api/topics/${topicId}/work-items`)
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie)
      .set('X-Hub-Token', csrf)
      .send({ title: 'Run smoke tests', priority: 'high' });
    expect(todo.status).toBe(201);

    const sched = await request(app)
      .post('/api/schedules')
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie)
      .set('X-Hub-Token', csrf)
      .send({
        topicId,
        name: 'Hourly check',
        prompt: 'Check status',
        blueprint: 'qwen',
        intervalMinutes: 60,
      });
    expect(sched.status).toBe(201);

    const detail = await request(app)
      .get(`/api/topics/${topicId}`)
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie);
    expect(detail.status).toBe(200);
    expect(detail.body.data.workItems).toHaveLength(1);
    expect(detail.body.data.topic.goalText).toBe('Ship cleanly');

    // Main boss cannot be deleted
    const delBoss = await request(app)
      .delete('/api/topics/boss')
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie)
      .set('X-Hub-Token', csrf);
    expect(delBoss.status).toBe(404);
  });

  it('validates systemd service unit names strictly', async () => {
    expect(isValidServiceUnit('my-bot.service')).toBe(true);
    expect(isValidServiceUnit('foo@1.service')).toBe(true);
    expect(isValidServiceUnit('../bad.service')).toBe(false);
    expect(isValidServiceUnit('bad;rm.service')).toBe(false);
    expect(isValidServiceUnit('noext')).toBe(false);

    const badLogs = await request(app)
      .get('/api/services/bad;id.service/logs')
      .set('Host', '127.0.0.1:4420')
      .set('Cookie', cookie);
    expect(badLogs.status).toBe(400);
  });
});
