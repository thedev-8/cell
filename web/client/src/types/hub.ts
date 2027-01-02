export type NavSection =
  | 'command'
  | 'topics'
  | 'inbox'
  | 'projects'
  | 'services'
  | 'schedules'
  | 'cell';

export type TopicGoalStatus = 'none' | 'active' | 'paused' | 'met';
export type WorkItemStatus = 'todo' | 'in_progress' | 'done' | 'blocked';
export type WorkItemPriority = 'low' | 'normal' | 'high';
export type RunStatus = 'running' | 'done' | 'error' | 'interrupted';
export type InboxKind = 'approval' | 'run_done' | 'run_error' | 'service_alert' | 'schedule_result';
export type InboxSeverity = 'info' | 'warn' | 'critical';
export type InboxStatus = 'open' | 'acknowledged' | 'dismissed';

export interface ToolEvent {
  id: string;
  name: string;
  inputSummary: string;
  status: 'running' | 'done' | 'error';
  ts: number;
}

export interface TopicRecord {
  id: string;
  slug: string;
  title: string;
  projectPath: string;
  blueprint: string;
  model: string;
  effort: string;
  goalText: string;
  goalCriteria: string[];
  goalStatus: TopicGoalStatus;
  sessionId: string | null;
  isMainBoss: boolean;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  running?: boolean;
  openTodos?: number;
  openInbox?: number;
}

export interface MessageRecord {
  id: number;
  topicId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  blueprint: string;
  model: string;
  toolEvents: ToolEvent[];
  runId: string | null;
  createdAt: number;
}

export interface WorkItemRecord {
  id: number;
  topicId: string;
  title: string;
  details: string;
  status: WorkItemStatus;
  priority: WorkItemPriority;
  createdAt: number;
  updatedAt: number;
}

export interface RunRecord {
  id: string;
  topicId: string;
  blueprint: string;
  runtime: string;
  model: string;
  cwd: string;
  prompt: string;
  sessionId: string | null;
  status: RunStatus;
  exitCode: number | null;
  durationMs: number | null;
  summary: string;
  errorText: string;
  startedAt: number;
  finishedAt: number | null;
}

export interface NoteRecord {
  id: number;
  topicId: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface TopicDetailPayload {
  topic: TopicRecord;
  messages: MessageRecord[];
  workItems: WorkItemRecord[];
  notes: NoteRecord[];
  runs: RunRecord[];
  activeRun: {
    runId: string;
    fullText: string;
    tools: ToolEvent[];
    blueprint: string;
    model: string;
    startedAtMs: number;
  } | null;
}

export interface InboxItemRecord {
  id: number;
  kind: InboxKind;
  severity: InboxSeverity;
  title: string;
  summary: string;
  topicId: string | null;
  runId: string | null;
  serviceName: string | null;
  status: InboxStatus;
  createdAt: number;
  resolvedAt: number | null;
}

export interface ScheduleRecord {
  id: number;
  topicId: string;
  name: string;
  prompt: string;
  blueprint: string;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt: number | null;
  nextRunAt: number;
  lastStatus: string;
  createdAt: number;
}

export interface BlueprintInfo {
  name: string;
  runtime: string;
  provider: string;
  model: string;
  permissions: string;
  harness: string;
  fallback: string;
  installed: boolean;
  isLocal: boolean;
  baseUrl: string;
}

export interface ProjectInfo {
  name: string;
  path: string;
  isGit: boolean;
  branch: string;
  dirtyCount: number;
  lastCommit: string;
  lastCommitAt: number | null;
  blueprints: string[];
  taskTotal: number;
  taskDone: number;
  topicId: string | null;
}

export interface ExternalSessionInfo {
  id: string;
  shortId: string;
  runtime: 'antigravity' | 'claude';
  blueprint: string;
  folder: string;
  title: string;
  mtime: number;
  runState: string;
}

export interface SystemdServiceInfo {
  unit: string;
  load: string;
  active: string;
  sub: string;
  description: string;
  isDesktopInfra: boolean;
}

export interface LocalLlmMetrics {
  configured: boolean;
  online: boolean;
  provider: string;
  model: string;
  engine: string;
  nCtx: number;
  tokPerSec: number | null;
  slotsActive: number;
  slotsTotal: number;
  vramFreeMib: number | null;
  kvResidentMib: number | null;
  ramUsedGib: number | null;
  ramTotalGib: number | null;
  conversationCacheMib: number | null;
  cvecActive: string;
  error: string | null;
}

export interface VmTelemetry {
  hostname: string;
  uptimeSec: number;
  loadAvg1m: number;
  loadAvg5m: number;
  cpuCount: number;
  memUsedGib: number;
  memTotalGib: number;
  memUsedPct: number;
  diskUsedGib: number;
  diskTotalGib: number;
  diskUsedPct: number;
  activeRuns: number;
  servicesActive: number;
  servicesTotal: number;
  servicesFailed: number;
  openInbox: number;
  localLlm: LocalLlmMetrics;
  updatedAt: number;
}

export interface CellMetaSnapshot {
  version: string;
  blueprints: BlueprintInfo[];
  vaultKeys: Array<{ name: string; env: string; masked: string; note: string }>;
  learnedRules: Array<{ n: number; text: string; scope: string; where: string; date: string }>;
  learningEnabled: boolean;
  armEnabled: boolean;
  quotaText: string;
}

export interface AuthSession {
  authenticated: boolean;
  csrfToken: string;
  hasPin: boolean;
  locked: boolean;
  workRoot: string;
}

export type HubWsEvent =
  | { type: 'telemetry'; data: VmTelemetry }
  | { type: 'run_started'; data: { topicId: string; run: RunRecord; userMessage: MessageRecord } }
  | { type: 'run_delta'; data: { topicId: string; runId: string; textDelta: string; fullText: string } }
  | { type: 'run_tool'; data: { topicId: string; runId: string; tool: ToolEvent } }
  | { type: 'run_status'; data: { topicId: string; runId: string; phase: string } }
  | { type: 'run_finished'; data: { topicId: string; run: RunRecord; assistantMessage: MessageRecord | null } }
  | { type: 'inbox_updated'; data: { openCount: number; item?: InboxItemRecord } }
  | { type: 'topic_updated'; data: TopicRecord };
