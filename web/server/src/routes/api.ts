import { Router, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { HubDatabase } from '../db/database.js';
import type { AgentManager } from '../services/agentManager.js';
import type { HubAuth } from '../services/auth.js';
import type { CellBridge } from '../services/cellBridge.js';
import { isValidServiceUnit, type TelemetryService } from '../services/telemetry.js';
import { ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from '../utils/errors.js';

const GoalStatusSchema = z.enum(['none', 'active', 'paused', 'met']);
const WorkItemStatusSchema = z.enum(['todo', 'in_progress', 'done', 'blocked']);
const WorkItemPrioritySchema = z.enum(['low', 'normal', 'high']);
const InboxStatusSchema = z.enum(['open', 'acknowledged', 'dismissed']);
const InboxKindSchema = z.enum(['approval', 'run_done', 'run_error', 'service_alert', 'schedule_result']);

const CreateTopicSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    projectPath: z.string().trim().min(1).max(500),
    blueprint: z.string().trim().min(1).max(60),
    model: z.string().trim().max(120).optional(),
    effort: z.enum(['none', 'low', 'medium', 'high', 'xhigh', 'max']).optional(),
    goalText: z.string().trim().max(2000).optional(),
    goalCriteria: z.array(z.string().trim().min(1).max(300)).max(12).optional(),
    sessionId: z.string().trim().max(120).nullable().optional(),
    pinned: z.boolean().optional(),
  })
  .strict();

const UpdateTopicSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    projectPath: z.string().trim().min(1).max(500).optional(),
    blueprint: z.string().trim().min(1).max(60).optional(),
    model: z.string().trim().max(120).optional(),
    effort: z.enum(['none', 'low', 'medium', 'high', 'xhigh', 'max']).optional(),
    goalText: z.string().trim().max(2000).optional(),
    goalCriteria: z.array(z.string().trim().min(1).max(300)).max(12).optional(),
    goalStatus: GoalStatusSchema.optional(),
    sessionId: z.string().trim().max(120).nullable().optional(),
    pinned: z.boolean().optional(),
  })
  .strict();

const SendMessageSchema = z
  .object({
    text: z.string().trim().min(1).max(20_000),
    blueprint: z.string().trim().min(1).max(60).optional(),
    model: z.string().trim().max(120).optional(),
    effort: z.enum(['none', 'low', 'medium', 'high', 'xhigh', 'max']).optional(),
  })
  .strict();

const CreateWorkItemSchema = z
  .object({
    title: z.string().trim().min(1).max(240),
    details: z.string().trim().max(2000).optional(),
    priority: WorkItemPrioritySchema.optional(),
  })
  .strict();

const UpdateWorkItemSchema = z
  .object({
    title: z.string().trim().min(1).max(240).optional(),
    details: z.string().trim().max(2000).optional(),
    status: WorkItemStatusSchema.optional(),
    priority: WorkItemPrioritySchema.optional(),
  })
  .strict();

const CreateNoteSchema = z
  .object({
    content: z.string().trim().min(1).max(4000),
  })
  .strict();

const CreateScheduleSchema = z
  .object({
    topicId: z.string().trim().min(1).max(40),
    name: z.string().trim().min(1).max(120),
    prompt: z.string().trim().min(1).max(4000),
    blueprint: z.string().trim().min(1).max(60),
    intervalMinutes: z.coerce.number().int().min(5).max(10_080),
    enabled: z.boolean().optional(),
  })
  .strict();

const UpdateScheduleSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    prompt: z.string().trim().min(1).max(4000).optional(),
    blueprint: z.string().trim().min(1).max(60).optional(),
    intervalMinutes: z.coerce.number().int().min(5).max(10_080).optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

const InboxQuerySchema = z.object({
  status: InboxStatusSchema.optional(),
  kind: InboxKindSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

const InboxPatchSchema = z
  .object({
    status: InboxStatusSchema,
  })
  .strict();

const ServiceActionSchema = z
  .object({
    action: z.enum(['start', 'stop', 'restart']),
  })
  .strict();

const PinSchema = z
  .object({
    pin: z.string().trim().min(4).max(32),
  })
  .strict();

const ArmToggleSchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict();

const IdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

function asyncRoute(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void fn(req, res, next).catch(next);
  };
}

export function createApiRouter(deps: {
  db: HubDatabase;
  auth: HubAuth;
  bridge: CellBridge;
  telemetry: TelemetryService;
  agents: AgentManager;
}): Router {
  const router = Router();
  const { db, auth, bridge, telemetry, agents } = deps;

  const pinLimiter = rateLimit({
    windowMs: 60_000,
    max: 6,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many PIN attempts. Wait 1 minute.' } },
  });

  // --- AUTH / LOCK ROUTES (accessible while locked, still require valid session cookie) ---
  router.get('/auth/session', (_req, res) => {
    res.json({
      data: {
        authenticated: true,
        csrfToken: auth.csrfToken,
        hasPin: auth.hasPin(),
        locked: auth.isLocked(),
        workRoot: bridge.getWorkRoot(),
      },
    });
  });

  router.post('/auth/unlock', pinLimiter, (req, res, next) => {
    try {
      const { pin } = PinSchema.parse(req.body);
      if (!auth.unlock(pin)) {
        throw new UnauthorizedError('Incorrect PIN');
      }
      res.json({ data: { locked: false } });
    } catch (err) {
      next(err);
    }
  });

  // Block all other API calls if locked by PIN
  router.use((_req, _res, next) => {
    if (auth.isLocked()) {
      return next(new ForbiddenError('Console is locked. Enter your PIN to unlock.'));
    }
    next();
  });

  router.post('/auth/lock', (_req, res) => {
    auth.lock();
    res.json({ data: { locked: auth.isLocked(), hasPin: auth.hasPin() } });
  });

  router.post('/auth/pin', (req, res, next) => {
    try {
      const { pin } = PinSchema.parse(req.body);
      auth.setPin(pin);
      res.json({ data: { hasPin: true, locked: false } });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/auth/pin', (_req, res) => {
    auth.clearPin();
    res.json({ data: { hasPin: false, locked: false } });
  });

  // --- TELEMETRY & CELL META ---
  router.get(
    '/telemetry',
    asyncRoute(async (_req, res) => {
      const data = await telemetry.getTelemetry();
      res.json({ data });
    })
  );

  router.get(
    '/cell/meta',
    asyncRoute(async (req, res) => {
      const force = req.query.fresh === '1';
      const data = await bridge.getCellMeta(force);
      res.json({ data });
    })
  );

  router.post(
    '/cell/arm',
    asyncRoute(async (req, res) => {
      const { enabled } = ArmToggleSchema.parse(req.body);
      const message = await bridge.toggleArm(enabled);
      res.json({ data: { enabled, message } });
    })
  );

  // --- PROJECTS & SESSIONS ---
  router.get(
    '/projects',
    asyncRoute(async (_req, res) => {
      const data = await bridge.listProjects();
      res.json({ data, meta: { count: data.length, workRoot: bridge.getWorkRoot() } });
    })
  );

  router.get(
    '/sessions',
    asyncRoute(async (req, res) => {
      const folder = typeof req.query.folder === 'string' && req.query.folder.trim() ? req.query.folder.trim() : undefined;
      const data = await bridge.listExternalSessions(folder, 50);
      res.json({ data, meta: { count: data.length } });
    })
  );

  // --- TOPICS ---
  router.get('/topics', (_req, res) => {
    const topics = db.listTopics().map((t) => ({
      ...t,
      running: agents.isTopicRunning(t.id),
    }));
    res.json({ data: topics, meta: { count: topics.length } });
  });

  router.post('/topics', (req, res, next) => {
    try {
      const body = CreateTopicSchema.parse(req.body);
      const resolved = path.resolve(body.projectPath);
      if (!bridge.isPathAllowed(resolved) || !fs.existsSync(resolved)) {
        throw new ValidationError('Project path must be an existing directory inside your workspace');
      }
      const created = db.createTopic({ ...body, projectPath: resolved });
      res.status(201).json({ data: { ...created, running: false } });
    } catch (err) {
      next(err);
    }
  });

  router.get('/topics/:id', (req, res, next) => {
    try {
      const topic = db.getTopic(String(req.params.id));
      if (!topic) throw new NotFoundError('Topic not found');
      res.json({
        data: {
          topic: { ...topic, running: agents.isTopicRunning(topic.id) },
          messages: db.listMessages(topic.id, 150),
          workItems: db.listWorkItems(topic.id),
          notes: db.listNotes(topic.id),
          runs: db.listRuns(topic.id, 30),
          activeRun: agents.getActiveRunSnapshot(topic.id),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/topics/:id', (req, res, next) => {
    try {
      const id = String(req.params.id);
      const patch = UpdateTopicSchema.parse(req.body);
      if (patch.projectPath) {
        const resolved = path.resolve(patch.projectPath);
        if (!bridge.isPathAllowed(resolved) || !fs.existsSync(resolved)) {
          throw new ValidationError('Project path must be an existing directory inside your workspace');
        }
        patch.projectPath = resolved;
      }
      const updated = db.updateTopic(id, patch);
      if (!updated) throw new NotFoundError('Topic not found');
      res.json({ data: { ...updated, running: agents.isTopicRunning(id) } });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/topics/:id', (req, res, next) => {
    try {
      const id = String(req.params.id);
      if (agents.isTopicRunning(id)) {
        agents.stopRun(id);
      }
      const ok = db.deleteTopic(id);
      if (!ok) throw new NotFoundError('Topic not found or cannot delete Main Command Agent');
      res.json({ data: { deleted: true, id } });
    } catch (err) {
      next(err);
    }
  });

  // --- TOPIC CHAT / DISPATCH / STOP / NEW SESSION ---
  router.post(
    '/topics/:id/messages',
    asyncRoute(async (req, res) => {
      const id = String(req.params.id);
      const body = SendMessageSchema.parse(req.body);
      const result = await agents.dispatchMessage(id, body.text, {
        blueprint: body.blueprint,
        model: body.model,
        effort: body.effort,
      });
      res.status(202).json({ data: result });
    })
  );

  router.post('/topics/:id/stop', (req, res) => {
    const id = String(req.params.id);
    const stopped = agents.stopRun(id);
    res.json({ data: { stopped } });
  });

  router.post('/topics/:id/new-session', (req, res, next) => {
    try {
      const id = String(req.params.id);
      const topic = db.getTopic(id);
      if (!topic) throw new NotFoundError('Topic not found');
      if (agents.isTopicRunning(id)) agents.stopRun(id);
      const updated = db.updateTopic(id, { sessionId: null });
      db.appendMessage({
        topicId: id,
        role: 'system',
        content: 'Started a fresh session thread.',
      });
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  // --- WORK ITEMS & NOTES ---
  router.post('/topics/:id/work-items', (req, res, next) => {
    try {
      const id = String(req.params.id);
      if (!db.getTopic(id)) throw new NotFoundError('Topic not found');
      const body = CreateWorkItemSchema.parse(req.body);
      const item = db.createWorkItem({ topicId: id, ...body });
      res.status(201).json({ data: item });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/work-items/:id', (req, res, next) => {
    try {
      const { id } = IdParamSchema.parse(req.params);
      const patch = UpdateWorkItemSchema.parse(req.body);
      const updated = db.updateWorkItem(id, patch);
      if (!updated) throw new NotFoundError('Work item not found');
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/work-items/:id', (req, res, next) => {
    try {
      const { id } = IdParamSchema.parse(req.params);
      if (!db.deleteWorkItem(id)) throw new NotFoundError('Work item not found');
      res.json({ data: { deleted: true, id } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/topics/:id/notes', (req, res, next) => {
    try {
      const id = String(req.params.id);
      if (!db.getTopic(id)) throw new NotFoundError('Topic not found');
      const { content } = CreateNoteSchema.parse(req.body);
      const note = db.createNote(id, content);
      res.status(201).json({ data: note });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/notes/:id', (req, res, next) => {
    try {
      const { id } = IdParamSchema.parse(req.params);
      if (!db.deleteNote(id)) throw new NotFoundError('Note not found');
      res.json({ data: { deleted: true, id } });
    } catch (err) {
      next(err);
    }
  });

  // --- RUNS ---
  router.get('/runs', (_req, res) => {
    const runs = db.listRuns(undefined, 80);
    res.json({ data: runs, meta: { count: runs.length } });
  });

  router.post(
    '/runs/:id/retry',
    asyncRoute(async (req, res) => {
      const result = await agents.retryRun(String(req.params.id));
      res.status(202).json({ data: result });
    })
  );

  // --- INBOX ---
  router.get('/inbox', (req, res, next) => {
    try {
      const query = InboxQuerySchema.parse(req.query);
      const items = db.listInbox(query);
      res.json({ data: items, meta: { count: items.length, openCount: db.countOpenInbox() } });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/inbox/:id', (req, res, next) => {
    try {
      const { id } = IdParamSchema.parse(req.params);
      const { status } = InboxPatchSchema.parse(req.body);
      const updated = db.updateInboxStatus(id, status);
      if (!updated) throw new NotFoundError('Inbox item not found');
      res.json({ data: updated, meta: { openCount: db.countOpenInbox() } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/inbox/ack-all', (_req, res) => {
    const count = db.ackAllInbox();
    res.json({ data: { acknowledged: count, openCount: 0 } });
  });

  // --- SYSTEMD USER SERVICES ---
  router.get(
    '/services',
    asyncRoute(async (req, res) => {
      const force = req.query.fresh === '1';
      const data = await telemetry.listUserServices(force);
      res.json({ data, meta: { count: data.length } });
    })
  );

  router.get(
    '/services/:unit/logs',
    asyncRoute(async (req, res) => {
      const unit = String(req.params.unit);
      if (!isValidServiceUnit(unit)) throw new ValidationError('Invalid service unit name');
      const lines = z.coerce.number().int().min(10).max(300).default(100).parse(req.query.lines);
      const logs = await telemetry.getServiceLogs(unit, lines);
      res.json({ data: { unit, logs } });
    })
  );

  router.post(
    '/services/:unit/action',
    asyncRoute(async (req, res) => {
      const unit = String(req.params.unit);
      const { action } = ServiceActionSchema.parse(req.body);
      const result = await telemetry.controlService(unit, action);
      res.json({ data: result });
    })
  );

  // --- SCHEDULES ---
  router.get('/schedules', (_req, res) => {
    const data = db.listSchedules();
    res.json({ data, meta: { count: data.length } });
  });

  router.post('/schedules', (req, res, next) => {
    try {
      const body = CreateScheduleSchema.parse(req.body);
      if (!db.getTopic(body.topicId)) throw new NotFoundError('Target topic not found');
      const created = db.createSchedule(body);
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/schedules/:id', (req, res, next) => {
    try {
      const { id } = IdParamSchema.parse(req.params);
      const patch = UpdateScheduleSchema.parse(req.body);
      const updated = db.updateSchedule(id, patch);
      if (!updated) throw new NotFoundError('Schedule not found');
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/schedules/:id/run',
    asyncRoute(async (req, res) => {
      const { id } = IdParamSchema.parse(req.params);
      const run = await agents.runScheduleNow(id);
      res.status(202).json({ data: run });
    })
  );

  router.delete('/schedules/:id', (req, res, next) => {
    try {
      const { id } = IdParamSchema.parse(req.params);
      if (!db.deleteSchedule(id)) throw new NotFoundError('Schedule not found');
      res.json({ data: { deleted: true, id } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
