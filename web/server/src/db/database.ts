import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  InboxItemRecord,
  InboxKind,
  InboxSeverity,
  InboxStatus,
  MessageRecord,
  NoteRecord,
  RunRecord,
  RunStatus,
  ScheduleRecord,
  ToolEvent,
  TopicGoalStatus,
  TopicRecord,
  WorkItemPriority,
  WorkItemRecord,
  WorkItemStatus,
} from '../types/hub.js';

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

function slugify(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || 'topic';
}

export class HubDatabase {
  private readonly db: Database.Database;

  constructor(dbPath: string, defaultWorkRoot: string, defaultBlueprint: string) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    this.db = new Database(dbPath);
    if (dbPath !== ':memory:') {
      try {
        fs.chmodSync(dbPath, 0o600);
      } catch {
        // Ignore if filesystem does not support chmod
      }
    }
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.migrate();
    this.ensureMainBossTopic(defaultWorkRoot, defaultBlueprint);
  }

  public close(): void {
    this.db.close();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS topics (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL,
        title TEXT NOT NULL,
        project_path TEXT NOT NULL,
        blueprint TEXT NOT NULL,
        model TEXT NOT NULL DEFAULT '',
        effort TEXT NOT NULL DEFAULT 'high',
        goal_text TEXT NOT NULL DEFAULT '',
        goal_criteria_json TEXT NOT NULL DEFAULT '[]',
        goal_status TEXT NOT NULL DEFAULT 'none',
        session_id TEXT,
        is_main_boss INTEGER NOT NULL DEFAULT 0,
        pinned INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        blueprint TEXT NOT NULL DEFAULT '',
        model TEXT NOT NULL DEFAULT '',
        tool_events_json TEXT NOT NULL DEFAULT '[]',
        run_id TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_messages_topic ON messages(topic_id, id);

      CREATE TABLE IF NOT EXISTS work_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        details TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'todo',
        priority TEXT NOT NULL DEFAULT 'normal',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_work_items_topic ON work_items(topic_id, status);

      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
        blueprint TEXT NOT NULL,
        runtime TEXT NOT NULL,
        model TEXT NOT NULL DEFAULT '',
        cwd TEXT NOT NULL,
        prompt TEXT NOT NULL,
        session_id TEXT,
        status TEXT NOT NULL,
        exit_code INTEGER,
        duration_ms INTEGER,
        summary TEXT NOT NULL DEFAULT '',
        error_text TEXT NOT NULL DEFAULT '',
        started_at INTEGER NOT NULL,
        finished_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_runs_topic ON runs(topic_id, started_at DESC);

      CREATE TABLE IF NOT EXISTS inbox_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        severity TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        topic_id TEXT REFERENCES topics(id) ON DELETE SET NULL,
        run_id TEXT,
        service_name TEXT,
        status TEXT NOT NULL DEFAULT 'open',
        created_at INTEGER NOT NULL,
        resolved_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_inbox_status ON inbox_items(status, created_at DESC);

      CREATE TABLE IF NOT EXISTS schedules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        prompt TEXT NOT NULL,
        blueprint TEXT NOT NULL,
        interval_minutes INTEGER NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        last_run_at INTEGER,
        next_run_at INTEGER NOT NULL,
        last_status TEXT NOT NULL DEFAULT 'idle',
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    // Recover any stale "running" rows from an abrupt crash/restart
    this.db
      .prepare(
        `UPDATE runs SET status = 'interrupted', error_text = 'Server restarted while run was active', finished_at = ? WHERE status = 'running'`
      )
      .run(nowSec());
  }

  private ensureMainBossTopic(defaultWorkRoot: string, defaultBlueprint: string): void {
    const existing = this.db.prepare('SELECT id FROM topics WHERE is_main_boss = 1 LIMIT 1').get();
    if (existing) return;
    const now = nowSec();
    this.db
      .prepare(
        `INSERT INTO topics (id, slug, title, project_path, blueprint, model, effort, goal_text, goal_criteria_json, goal_status, session_id, is_main_boss, pinned, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, 1, ?, ?)`
      )
      .run(
        'boss',
        'command',
        'Main Command Agent',
        defaultWorkRoot,
        defaultBlueprint,
        '',
        'high',
        'Coordinate all projects, active agent runs, and local services on this workstation.',
        JSON.stringify([]),
        'active',
        now,
        now
      );
  }

  // --- SETTINGS ---
  public getSetting(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row ? row.value : null;
  }

  public setSetting(key: string, value: string): void {
    this.db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, value);
  }

  public deleteSetting(key: string): void {
    this.db.prepare('DELETE FROM settings WHERE key = ?').run(key);
  }

  // --- TOPICS ---
  private mapTopic(row: Record<string, unknown>): TopicRecord {
    let criteria: string[] = [];
    try {
      const parsed = JSON.parse(String(row.goal_criteria_json ?? '[]'));
      if (Array.isArray(parsed)) criteria = parsed.map(String);
    } catch {
      criteria = [];
    }
    return {
      id: String(row.id),
      slug: String(row.slug),
      title: String(row.title),
      projectPath: String(row.project_path),
      blueprint: String(row.blueprint),
      model: String(row.model ?? ''),
      effort: String(row.effort ?? 'high'),
      goalText: String(row.goal_text ?? ''),
      goalCriteria: criteria,
      goalStatus: String(row.goal_status ?? 'none') as TopicGoalStatus,
      sessionId: row.session_id ? String(row.session_id) : null,
      isMainBoss: Number(row.is_main_boss) === 1,
      pinned: Number(row.pinned) === 1,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
      openTodos: row.open_todos !== undefined ? Number(row.open_todos) : undefined,
      openInbox: row.open_inbox !== undefined ? Number(row.open_inbox) : undefined,
    };
  }

  public listTopics(): TopicRecord[] {
    const rows = this.db
      .prepare(
        `SELECT t.*,
          (SELECT COUNT(*) FROM work_items w WHERE w.topic_id = t.id AND w.status IN ('todo', 'in_progress', 'blocked')) AS open_todos,
          (SELECT COUNT(*) FROM inbox_items i WHERE i.topic_id = t.id AND i.status = 'open') AS open_inbox
         FROM topics t
         ORDER BY t.is_main_boss DESC, t.pinned DESC, t.updated_at DESC`
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapTopic(r));
  }

  public getTopic(id: string): TopicRecord | null {
    const row = this.db
      .prepare(
        `SELECT t.*,
          (SELECT COUNT(*) FROM work_items w WHERE w.topic_id = t.id AND w.status IN ('todo', 'in_progress', 'blocked')) AS open_todos,
          (SELECT COUNT(*) FROM inbox_items i WHERE i.topic_id = t.id AND i.status = 'open') AS open_inbox
         FROM topics t WHERE t.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapTopic(row) : null;
  }

  public getMainBossTopic(): TopicRecord {
    const row = this.db
      .prepare('SELECT * FROM topics WHERE is_main_boss = 1 LIMIT 1')
      .get() as Record<string, unknown>;
    return this.mapTopic(row);
  }

  public findTopicByProjectPath(projectPath: string): TopicRecord | null {
    const row = this.db
      .prepare('SELECT * FROM topics WHERE project_path = ? AND is_main_boss = 0 ORDER BY updated_at DESC LIMIT 1')
      .get(projectPath) as Record<string, unknown> | undefined;
    return row ? this.mapTopic(row) : null;
  }

  public createTopic(input: {
    title: string;
    projectPath: string;
    blueprint: string;
    model?: string;
    effort?: string;
    goalText?: string;
    goalCriteria?: string[];
    sessionId?: string | null;
    pinned?: boolean;
  }): TopicRecord {
    const id = crypto.randomBytes(6).toString('hex');
    const now = nowSec();
    const goalText = input.goalText ?? '';
    const goalStatus: TopicGoalStatus = goalText.trim() ? 'active' : 'none';
    this.db
      .prepare(
        `INSERT INTO topics (id, slug, title, project_path, blueprint, model, effort, goal_text, goal_criteria_json, goal_status, session_id, is_main_boss, pinned, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(
        id,
        slugify(input.title),
        input.title.trim(),
        input.projectPath,
        input.blueprint,
        input.model ?? '',
        input.effort ?? 'high',
        goalText,
        JSON.stringify(input.goalCriteria ?? []),
        goalStatus,
        input.sessionId ?? null,
        input.pinned ? 1 : 0,
        now,
        now
      );
    return this.getTopic(id)!;
  }

  public updateTopic(
    id: string,
    patch: Partial<{
      title: string;
      projectPath: string;
      blueprint: string;
      model: string;
      effort: string;
      goalText: string;
      goalCriteria: string[];
      goalStatus: TopicGoalStatus;
      sessionId: string | null;
      pinned: boolean;
    }>
  ): TopicRecord | null {
    const cur = this.getTopic(id);
    if (!cur) return null;
    const next = {
      title: patch.title ?? cur.title,
      projectPath: patch.projectPath ?? cur.projectPath,
      blueprint: patch.blueprint ?? cur.blueprint,
      model: patch.model ?? cur.model,
      effort: patch.effort ?? cur.effort,
      goalText: patch.goalText ?? cur.goalText,
      goalCriteria: patch.goalCriteria ?? cur.goalCriteria,
      goalStatus: patch.goalStatus ?? cur.goalStatus,
      sessionId: patch.sessionId !== undefined ? patch.sessionId : cur.sessionId,
      pinned: patch.pinned !== undefined ? patch.pinned : cur.pinned,
    };
    this.db
      .prepare(
        `UPDATE topics
         SET title = ?, slug = ?, project_path = ?, blueprint = ?, model = ?, effort = ?,
             goal_text = ?, goal_criteria_json = ?, goal_status = ?, session_id = ?, pinned = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        next.title,
        cur.isMainBoss ? 'command' : slugify(next.title),
        next.projectPath,
        next.blueprint,
        next.model,
        next.effort,
        next.goalText,
        JSON.stringify(next.goalCriteria),
        next.goalStatus,
        next.sessionId,
        next.pinned ? 1 : 0,
        nowSec(),
        id
      );
    return this.getTopic(id);
  }

  public touchTopic(id: string): void {
    this.db.prepare('UPDATE topics SET updated_at = ? WHERE id = ?').run(nowSec(), id);
  }

  public deleteTopic(id: string): boolean {
    const cur = this.getTopic(id);
    if (!cur || cur.isMainBoss) return false;
    const res = this.db.prepare('DELETE FROM topics WHERE id = ? AND is_main_boss = 0').run(id);
    return res.changes > 0;
  }

  // --- MESSAGES ---
  public listMessages(topicId: string, limit = 120): MessageRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM (
           SELECT * FROM messages WHERE topic_id = ? ORDER BY id DESC LIMIT ?
         ) ORDER BY id ASC`
      )
      .all(topicId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => {
      let tools: ToolEvent[] = [];
      try {
        const parsed = JSON.parse(String(r.tool_events_json ?? '[]'));
        if (Array.isArray(parsed)) tools = parsed as ToolEvent[];
      } catch {
        tools = [];
      }
      return {
        id: Number(r.id),
        topicId: String(r.topic_id),
        role: String(r.role) as MessageRecord['role'],
        content: String(r.content),
        blueprint: String(r.blueprint ?? ''),
        model: String(r.model ?? ''),
        toolEvents: tools,
        runId: r.run_id ? String(r.run_id) : null,
        createdAt: Number(r.created_at),
      };
    });
  }

  public appendMessage(input: {
    topicId: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    blueprint?: string;
    model?: string;
    toolEvents?: ToolEvent[];
    runId?: string | null;
  }): MessageRecord {
    const now = nowSec();
    const res = this.db
      .prepare(
        `INSERT INTO messages (topic_id, role, content, blueprint, model, tool_events_json, run_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.topicId,
        input.role,
        input.content,
        input.blueprint ?? '',
        input.model ?? '',
        JSON.stringify(input.toolEvents ?? []),
        input.runId ?? null,
        now
      );
    this.touchTopic(input.topicId);
    return {
      id: Number(res.lastInsertRowid),
      topicId: input.topicId,
      role: input.role,
      content: input.content,
      blueprint: input.blueprint ?? '',
      model: input.model ?? '',
      toolEvents: input.toolEvents ?? [],
      runId: input.runId ?? null,
      createdAt: now,
    };
  }

  public clearMessages(topicId: string): void {
    this.db.prepare('DELETE FROM messages WHERE topic_id = ?').run(topicId);
    this.db.prepare('UPDATE topics SET session_id = NULL, updated_at = ? WHERE id = ?').run(nowSec(), topicId);
  }

  // --- WORK ITEMS ---
  public listWorkItems(topicId: string): WorkItemRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM work_items WHERE topic_id = ? ORDER BY CASE status WHEN \'in_progress\' THEN 0 WHEN \'blocked\' THEN 1 WHEN \'todo\' THEN 2 ELSE 3 END, id DESC')
      .all(topicId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      topicId: String(r.topic_id),
      title: String(r.title),
      details: String(r.details ?? ''),
      status: String(r.status) as WorkItemStatus,
      priority: String(r.priority) as WorkItemPriority,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }));
  }

  public createWorkItem(input: {
    topicId: string;
    title: string;
    details?: string;
    priority?: WorkItemPriority;
  }): WorkItemRecord {
    const now = nowSec();
    const res = this.db
      .prepare(
        `INSERT INTO work_items (topic_id, title, details, status, priority, created_at, updated_at)
         VALUES (?, ?, ?, 'todo', ?, ?, ?)`
      )
      .run(input.topicId, input.title.trim(), input.details ?? '', input.priority ?? 'normal', now, now);
    this.touchTopic(input.topicId);
    return {
      id: Number(res.lastInsertRowid),
      topicId: input.topicId,
      title: input.title.trim(),
      details: input.details ?? '',
      status: 'todo',
      priority: input.priority ?? 'normal',
      createdAt: now,
      updatedAt: now,
    };
  }

  public updateWorkItem(
    id: number,
    patch: Partial<{ title: string; details: string; status: WorkItemStatus; priority: WorkItemPriority }>
  ): WorkItemRecord | null {
    const row = this.db.prepare('SELECT * FROM work_items WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    const now = nowSec();
    const next = {
      title: patch.title ?? String(row.title),
      details: patch.details ?? String(row.details ?? ''),
      status: patch.status ?? (String(row.status) as WorkItemStatus),
      priority: patch.priority ?? (String(row.priority) as WorkItemPriority),
    };
    this.db
      .prepare('UPDATE work_items SET title = ?, details = ?, status = ?, priority = ?, updated_at = ? WHERE id = ?')
      .run(next.title, next.details, next.status, next.priority, now, id);
    return {
      id,
      topicId: String(row.topic_id),
      ...next,
      createdAt: Number(row.created_at),
      updatedAt: now,
    };
  }

  public deleteWorkItem(id: number): boolean {
    return this.db.prepare('DELETE FROM work_items WHERE id = ?').run(id).changes > 0;
  }

  // --- NOTES ---
  public listNotes(topicId: string): NoteRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM notes WHERE topic_id = ? ORDER BY updated_at DESC, id DESC')
      .all(topicId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      topicId: String(r.topic_id),
      content: String(r.content),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }));
  }

  public createNote(topicId: string, content: string): NoteRecord {
    const now = nowSec();
    const res = this.db
      .prepare('INSERT INTO notes (topic_id, content, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(topicId, content.trim(), now, now);
    return {
      id: Number(res.lastInsertRowid),
      topicId,
      content: content.trim(),
      createdAt: now,
      updatedAt: now,
    };
  }

  public deleteNote(id: number): boolean {
    return this.db.prepare('DELETE FROM notes WHERE id = ?').run(id).changes > 0;
  }

  // --- RUNS ---
  private mapRun(r: Record<string, unknown>): RunRecord {
    return {
      id: String(r.id),
      topicId: String(r.topic_id),
      blueprint: String(r.blueprint),
      runtime: String(r.runtime),
      model: String(r.model ?? ''),
      cwd: String(r.cwd),
      prompt: String(r.prompt),
      sessionId: r.session_id ? String(r.session_id) : null,
      status: String(r.status) as RunStatus,
      exitCode: r.exit_code !== null && r.exit_code !== undefined ? Number(r.exit_code) : null,
      durationMs: r.duration_ms !== null && r.duration_ms !== undefined ? Number(r.duration_ms) : null,
      summary: String(r.summary ?? ''),
      errorText: String(r.error_text ?? ''),
      startedAt: Number(r.started_at),
      finishedAt: r.finished_at !== null && r.finished_at !== undefined ? Number(r.finished_at) : null,
    };
  }

  public createRun(input: {
    id: string;
    topicId: string;
    blueprint: string;
    runtime: string;
    model: string;
    cwd: string;
    prompt: string;
    sessionId: string | null;
  }): RunRecord {
    const now = nowSec();
    this.db
      .prepare(
        `INSERT INTO runs (id, topic_id, blueprint, runtime, model, cwd, prompt, session_id, status, started_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'running', ?)`
      )
      .run(
        input.id,
        input.topicId,
        input.blueprint,
        input.runtime,
        input.model,
        input.cwd,
        input.prompt,
        input.sessionId,
        now
      );
    return this.getRun(input.id)!;
  }

  public finishRun(
    id: string,
    patch: {
      status: RunStatus;
      sessionId?: string | null;
      model?: string;
      exitCode?: number | null;
      durationMs?: number | null;
      summary?: string;
      errorText?: string;
    }
  ): RunRecord | null {
    const cur = this.getRun(id);
    if (!cur) return null;
    this.db
      .prepare(
        `UPDATE runs
         SET status = ?, session_id = ?, model = ?, exit_code = ?, duration_ms = ?, summary = ?, error_text = ?, finished_at = ?
         WHERE id = ?`
      )
      .run(
        patch.status,
        patch.sessionId !== undefined ? patch.sessionId : cur.sessionId,
        patch.model ?? cur.model,
        patch.exitCode !== undefined ? patch.exitCode : cur.exitCode,
        patch.durationMs !== undefined ? patch.durationMs : cur.durationMs,
        (patch.summary ?? cur.summary).slice(0, 600),
        (patch.errorText ?? cur.errorText).slice(0, 1200),
        nowSec(),
        id
      );
    return this.getRun(id);
  }

  public getRun(id: string): RunRecord | null {
    const row = this.db.prepare('SELECT * FROM runs WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapRun(row) : null;
  }

  public listRuns(topicId?: string, limit = 50): RunRecord[] {
    const rows = topicId
      ? (this.db
          .prepare('SELECT * FROM runs WHERE topic_id = ? ORDER BY started_at DESC LIMIT ?')
          .all(topicId, limit) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM runs ORDER BY started_at DESC LIMIT ?')
          .all(limit) as Array<Record<string, unknown>>);
    return rows.map((r) => this.mapRun(r));
  }

  // --- INBOX ---
  private mapInbox(r: Record<string, unknown>): InboxItemRecord {
    return {
      id: Number(r.id),
      kind: String(r.kind) as InboxKind,
      severity: String(r.severity) as InboxSeverity,
      title: String(r.title),
      summary: String(r.summary ?? ''),
      topicId: r.topic_id ? String(r.topic_id) : null,
      runId: r.run_id ? String(r.run_id) : null,
      serviceName: r.service_name ? String(r.service_name) : null,
      status: String(r.status) as InboxStatus,
      createdAt: Number(r.created_at),
      resolvedAt: r.resolved_at !== null && r.resolved_at !== undefined ? Number(r.resolved_at) : null,
    };
  }

  public createInboxItem(input: {
    kind: InboxKind;
    severity: InboxSeverity;
    title: string;
    summary?: string;
    topicId?: string | null;
    runId?: string | null;
    serviceName?: string | null;
  }): InboxItemRecord {
    const now = nowSec();
    const res = this.db
      .prepare(
        `INSERT INTO inbox_items (kind, severity, title, summary, topic_id, run_id, service_name, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`
      )
      .run(
        input.kind,
        input.severity,
        input.title.slice(0, 200),
        (input.summary ?? '').slice(0, 1000),
        input.topicId ?? null,
        input.runId ?? null,
        input.serviceName ?? null,
        now
      );
    return this.getInboxItem(Number(res.lastInsertRowid))!;
  }

  public getInboxItem(id: number): InboxItemRecord | null {
    const row = this.db.prepare('SELECT * FROM inbox_items WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapInbox(row) : null;
  }

  public listInbox(filter?: { status?: InboxStatus; kind?: InboxKind; limit?: number }): InboxItemRecord[] {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (filter?.status) {
      clauses.push('status = ?');
      params.push(filter.status);
    }
    if (filter?.kind) {
      clauses.push('kind = ?');
      params.push(filter.kind);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(filter?.limit ?? 100);
    const rows = this.db
      .prepare(`SELECT * FROM inbox_items ${where} ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT ?`)
      .all(...params) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapInbox(r));
  }

  public countOpenInbox(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS cnt FROM inbox_items WHERE status = 'open'").get() as {
      cnt: number;
    };
    return row.cnt;
  }

  public updateInboxStatus(id: number, status: InboxStatus): InboxItemRecord | null {
    const cur = this.getInboxItem(id);
    if (!cur) return null;
    const resolvedAt = status === 'open' ? null : nowSec();
    this.db.prepare('UPDATE inbox_items SET status = ?, resolved_at = ? WHERE id = ?').run(status, resolvedAt, id);
    return this.getInboxItem(id);
  }

  public ackAllInbox(): number {
    return this.db
      .prepare("UPDATE inbox_items SET status = 'acknowledged', resolved_at = ? WHERE status = 'open'")
      .run(nowSec()).changes;
  }

  // --- SCHEDULES ---
  private mapSchedule(r: Record<string, unknown>): ScheduleRecord {
    return {
      id: Number(r.id),
      topicId: String(r.topic_id),
      name: String(r.name),
      prompt: String(r.prompt),
      blueprint: String(r.blueprint),
      intervalMinutes: Number(r.interval_minutes),
      enabled: Number(r.enabled) === 1,
      lastRunAt: r.last_run_at !== null && r.last_run_at !== undefined ? Number(r.last_run_at) : null,
      nextRunAt: Number(r.next_run_at),
      lastStatus: String(r.last_status ?? 'idle'),
      createdAt: Number(r.created_at),
    };
  }

  public listSchedules(): ScheduleRecord[] {
    const rows = this.db.prepare('SELECT * FROM schedules ORDER BY enabled DESC, id DESC').all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => this.mapSchedule(r));
  }

  public getSchedule(id: number): ScheduleRecord | null {
    const row = this.db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapSchedule(row) : null;
  }

  public createSchedule(input: {
    topicId: string;
    name: string;
    prompt: string;
    blueprint: string;
    intervalMinutes: number;
    enabled?: boolean;
  }): ScheduleRecord {
    const now = nowSec();
    const nextRunAt = now + input.intervalMinutes * 60;
    const res = this.db
      .prepare(
        `INSERT INTO schedules (topic_id, name, prompt, blueprint, interval_minutes, enabled, next_run_at, last_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'idle', ?)`
      )
      .run(
        input.topicId,
        input.name.trim(),
        input.prompt.trim(),
        input.blueprint,
        input.intervalMinutes,
        input.enabled === false ? 0 : 1,
        nextRunAt,
        now
      );
    return this.getSchedule(Number(res.lastInsertRowid))!;
  }

  public updateSchedule(
    id: number,
    patch: Partial<{ name: string; prompt: string; blueprint: string; intervalMinutes: number; enabled: boolean }>
  ): ScheduleRecord | null {
    const cur = this.getSchedule(id);
    if (!cur) return null;
    const intervalMinutes = patch.intervalMinutes ?? cur.intervalMinutes;
    const nextRunAt =
      patch.intervalMinutes !== undefined ? nowSec() + intervalMinutes * 60 : cur.nextRunAt;
    this.db
      .prepare(
        `UPDATE schedules SET name = ?, prompt = ?, blueprint = ?, interval_minutes = ?, enabled = ?, next_run_at = ? WHERE id = ?`
      )
      .run(
        patch.name ?? cur.name,
        patch.prompt ?? cur.prompt,
        patch.blueprint ?? cur.blueprint,
        intervalMinutes,
        patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : cur.enabled ? 1 : 0,
        nextRunAt,
        id
      );
    return this.getSchedule(id);
  }

  public markScheduleExecuted(id: number, status: string): void {
    const cur = this.getSchedule(id);
    if (!cur) return;
    const now = nowSec();
    this.db
      .prepare('UPDATE schedules SET last_run_at = ?, next_run_at = ?, last_status = ? WHERE id = ?')
      .run(now, now + cur.intervalMinutes * 60, status, id);
  }

  public listDueSchedules(now: number = nowSec()): ScheduleRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM schedules WHERE enabled = 1 AND next_run_at <= ?')
      .all(now) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapSchedule(r));
  }

  public deleteSchedule(id: number): boolean {
    return this.db.prepare('DELETE FROM schedules WHERE id = ?').run(id).changes > 0;
  }
}
