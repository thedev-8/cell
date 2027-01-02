import type {
  AuthSession,
  CellMetaSnapshot,
  ExternalSessionInfo,
  InboxItemRecord,
  InboxStatus,
  NoteRecord,
  ProjectInfo,
  RunRecord,
  ScheduleRecord,
  SystemdServiceInfo,
  TopicDetailPayload,
  TopicGoalStatus,
  TopicRecord,
  VmTelemetry,
  WorkItemPriority,
  WorkItemRecord,
  WorkItemStatus,
} from '@/types/hub';

let csrfToken = '';

export function setCsrfToken(token: string): void {
  csrfToken = token;
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers ?? {});
  const method = (init?.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    headers.set('Content-Type', 'application/json');
    if (csrfToken) headers.set('X-Hub-Token', csrfToken);
  }
  const res = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers,
  });
  const body = (await res.json().catch(() => ({}))) as {
    data?: T;
    error?: { code?: string; message?: string };
  };
  if (!res.ok) {
    throw new Error(body.error?.message ?? `Request failed (${res.status})`);
  }
  return body.data as T;
}

export const api = {
  getSession: async (): Promise<AuthSession> => {
    const sess = await apiFetch<AuthSession>('/api/auth/session');
    if (sess.csrfToken) setCsrfToken(sess.csrfToken);
    return sess;
  },
  lock: () => apiFetch<{ locked: boolean; hasPin: boolean }>('/api/auth/lock', { method: 'POST', body: '{}' }),
  unlock: (pin: string) =>
    apiFetch<{ locked: boolean }>('/api/auth/unlock', { method: 'POST', body: JSON.stringify({ pin }) }),
  setPin: (pin: string) =>
    apiFetch<{ hasPin: boolean }>('/api/auth/pin', { method: 'POST', body: JSON.stringify({ pin }) }),
  clearPin: () => apiFetch<{ hasPin: boolean }>('/api/auth/pin', { method: 'DELETE' }),

  getTelemetry: () => apiFetch<VmTelemetry>('/api/telemetry'),
  getCellMeta: (fresh = false) => apiFetch<CellMetaSnapshot>(`/api/cell/meta${fresh ? '?fresh=1' : ''}`),
  toggleArm: (enabled: boolean) =>
    apiFetch<{ enabled: boolean; message: string }>('/api/cell/arm', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  getProjects: () => apiFetch<ProjectInfo[]>('/api/projects'),
  getExternalSessions: (folder?: string) =>
    apiFetch<ExternalSessionInfo[]>(
      `/api/sessions${folder ? `?folder=${encodeURIComponent(folder)}` : ''}`
    ),

  getTopics: () => apiFetch<TopicRecord[]>('/api/topics'),
  getTopicDetail: (id: string) => apiFetch<TopicDetailPayload>(`/api/topics/${encodeURIComponent(id)}`),
  createTopic: (body: {
    title: string;
    projectPath: string;
    blueprint: string;
    model?: string;
    effort?: string;
    goalText?: string;
    sessionId?: string | null;
    pinned?: boolean;
  }) => apiFetch<TopicRecord>('/api/topics', { method: 'POST', body: JSON.stringify(body) }),
  updateTopic: (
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
  ) =>
    apiFetch<TopicRecord>(`/api/topics/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteTopic: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/topics/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  sendMessage: (
    topicId: string,
    body: { text: string; blueprint?: string; model?: string; effort?: string }
  ) =>
    apiFetch<{ run: RunRecord; steered: boolean }>(
      `/api/topics/${encodeURIComponent(topicId)}/messages`,
      { method: 'POST', body: JSON.stringify(body) }
    ),
  stopRun: (topicId: string) =>
    apiFetch<{ stopped: boolean }>(`/api/topics/${encodeURIComponent(topicId)}/stop`, {
      method: 'POST',
      body: '{}',
    }),
  newSession: (topicId: string) =>
    apiFetch<TopicRecord>(`/api/topics/${encodeURIComponent(topicId)}/new-session`, {
      method: 'POST',
      body: '{}',
    }),

  createWorkItem: (
    topicId: string,
    body: { title: string; details?: string; priority?: WorkItemPriority }
  ) =>
    apiFetch<WorkItemRecord>(`/api/topics/${encodeURIComponent(topicId)}/work-items`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateWorkItem: (
    id: number,
    patch: Partial<{ title: string; details: string; status: WorkItemStatus; priority: WorkItemPriority }>
  ) =>
    apiFetch<WorkItemRecord>(`/api/work-items/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteWorkItem: (id: number) => apiFetch<{ deleted: boolean }>(`/api/work-items/${id}`, { method: 'DELETE' }),

  createNote: (topicId: string, content: string) =>
    apiFetch<NoteRecord>(`/api/topics/${encodeURIComponent(topicId)}/notes`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
  deleteNote: (id: number) => apiFetch<{ deleted: boolean }>(`/api/notes/${id}`, { method: 'DELETE' }),

  retryRun: (runId: string) =>
    apiFetch<{ run: RunRecord }>(`/api/runs/${encodeURIComponent(runId)}/retry`, {
      method: 'POST',
      body: '{}',
    }),

  getInbox: (status?: InboxStatus) =>
    apiFetch<InboxItemRecord[]>(`/api/inbox${status ? `?status=${status}` : ''}`),
  updateInbox: (id: number, status: InboxStatus) =>
    apiFetch<InboxItemRecord>(`/api/inbox/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  ackAllInbox: () => apiFetch<{ acknowledged: number }>('/api/inbox/ack-all', { method: 'POST', body: '{}' }),

  getServices: (fresh = false) =>
    apiFetch<SystemdServiceInfo[]>(`/api/services${fresh ? '?fresh=1' : ''}`),
  getServiceLogs: (unit: string, lines = 120) =>
    apiFetch<{ unit: string; logs: string }>(
      `/api/services/${encodeURIComponent(unit)}/logs?lines=${lines}`
    ),
  controlService: (unit: string, action: 'start' | 'stop' | 'restart') =>
    apiFetch<{ unit: string; action: string; active: string }>(
      `/api/services/${encodeURIComponent(unit)}/action`,
      { method: 'POST', body: JSON.stringify({ action }) }
    ),

  getSchedules: () => apiFetch<ScheduleRecord[]>('/api/schedules'),
  createSchedule: (body: {
    topicId: string;
    name: string;
    prompt: string;
    blueprint: string;
    intervalMinutes: number;
    enabled?: boolean;
  }) => apiFetch<ScheduleRecord>('/api/schedules', { method: 'POST', body: JSON.stringify(body) }),
  updateSchedule: (
    id: number,
    patch: Partial<{ name: string; prompt: string; blueprint: string; intervalMinutes: number; enabled: boolean }>
  ) =>
    apiFetch<ScheduleRecord>(`/api/schedules/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  runScheduleNow: (id: number) =>
    apiFetch<RunRecord>(`/api/schedules/${id}/run`, { method: 'POST', body: '{}' }),
  deleteSchedule: (id: number) => apiFetch<{ deleted: boolean }>(`/api/schedules/${id}`, { method: 'DELETE' }),
};
