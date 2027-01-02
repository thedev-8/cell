import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  FolderOpen,
  History,
  Link2,
  Play,
  Plus,
  StickyNote,
  Target,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { cn, formatDuration, formatRelativeTime } from '@/lib/utils';
import { useHubStore } from '@/store/useHubStore';
import type { BlueprintInfo, TopicGoalStatus, TopicRecord } from '@/types/hub';
import { ChatThread } from './ChatThread';

interface TopicsViewProps {
  topics: TopicRecord[];
  blueprints: BlueprintInfo[];
  onOpenNewTopic: () => void;
}

export function TopicsView({ topics, blueprints, onOpenNewTopic }: TopicsViewProps) {
  const qc = useQueryClient();
  const activeTopicId = useHubStore((s) => s.activeTopicId);
  const openTopic = useHubStore((s) => s.openTopic);

  const nonBoss = topics.filter((t) => !t.isMainBoss);
  const selectedId =
    nonBoss.some((t) => t.id === activeTopicId) ? activeTopicId : nonBoss[0]?.id ?? '';

  const [mobilePane, setMobilePane] = useState<'chat' | 'inspector'>('chat');
  const [todoDraft, setTodoDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [goalEditing, setGoalEditing] = useState(false);
  const [goalDraft, setGoalDraft] = useState('');
  const [actionErr, setActionErr] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ['topic', selectedId],
    queryFn: () => api.getTopicDetail(selectedId),
    enabled: Boolean(selectedId),
    refetchInterval: 15_000,
  });

  const detail = detailQuery.data;
  const topic = detail?.topic;

  const sessionsQuery = useQuery({
    queryKey: ['external-sessions', topic?.projectPath],
    queryFn: () => api.getExternalSessions(topic?.projectPath),
    enabled: Boolean(topic?.projectPath),
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['topic', selectedId] });
    void qc.invalidateQueries({ queryKey: ['topics'] });
  };

  const sendMut = useMutation({
    mutationFn: (payload: { text: string; blueprint: string; effort: string }) =>
      api.sendMessage(selectedId, payload),
    onMutate: () => setActionErr(null),
    onSuccess: invalidate,
    onError: (e: Error) => setActionErr(e.message),
  });

  const updateTopicMut = useMutation({
    mutationFn: (patch: Parameters<typeof api.updateTopic>[1]) => api.updateTopic(selectedId, patch),
    onSuccess: () => {
      setGoalEditing(false);
      invalidate();
    },
    onError: (e: Error) => setActionErr(e.message),
  });

  const deleteTopicMut = useMutation({
    mutationFn: (id: string) => api.deleteTopic(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['topics'] });
      const remaining = nonBoss.filter((t) => t.id !== selectedId);
      if (remaining[0]) openTopic(remaining[0].id);
    },
  });

  const addTodoMut = useMutation({
    mutationFn: (title: string) => api.createWorkItem(selectedId, { title }),
    onSuccess: () => {
      setTodoDraft('');
      invalidate();
    },
  });

  const toggleTodoMut = useMutation({
    mutationFn: ({ id, done }: { id: number; done: boolean }) =>
      api.updateWorkItem(id, { status: done ? 'done' : 'todo' }),
    onSuccess: invalidate,
  });

  const delTodoMut = useMutation({
    mutationFn: (id: number) => api.deleteWorkItem(id),
    onSuccess: invalidate,
  });

  const addNoteMut = useMutation({
    mutationFn: (content: string) => api.createNote(selectedId, content),
    onSuccess: () => {
      setNoteDraft('');
      invalidate();
    },
  });

  const delNoteMut = useMutation({
    mutationFn: (id: number) => api.deleteNote(id),
    onSuccess: invalidate,
  });

  const stopMut = useMutation({
    mutationFn: () => api.stopRun(selectedId),
    onSuccess: invalidate,
  });

  const newSessionMut = useMutation({
    mutationFn: () => api.newSession(selectedId),
    onSuccess: invalidate,
  });

  if (nonBoss.length === 0) {
    return (
      <section className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="text-[20px] font-semibold text-[#EDE8DF]">No project topics yet</h1>
        <p className="max-w-md text-[14px] text-[#A69D91]">
          Create a topic to bind a project folder, a persistent goal, checklist items, and a dedicated agent session (agy, Claude, or local Qwen4).
        </p>
        <button
          type="button"
          onClick={onOpenNewTopic}
          className="flex min-h-[42px] items-center gap-2 rounded bg-[#E8751A] px-4 text-[14px] font-semibold text-[#121110] hover:bg-[#D46611]"
        >
          <Plus className="h-4 w-4" />
          Create first topic
        </button>
      </section>
    );
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      {/* Topic Selector Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2F2B27] bg-[#121110] px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <select
            aria-label="Active topic"
            value={selectedId}
            onChange={(e) => openTopic(e.target.value)}
            className="min-h-[36px] max-w-[260px] rounded border border-[#2F2B27] bg-[#1B1917] px-2.5 text-[14px] font-semibold text-[#EDE8DF]"
          >
            {nonBoss.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} ({t.blueprint})
              </option>
            ))}
          </select>

          {topic && (
            <span className="hidden items-center gap-1.5 font-mono text-[12px] text-[#A69D91] md:flex">
              <FolderOpen className="h-3.5 w-3.5 text-[#E8751A]" />
              <span className="max-w-[320px] truncate">{topic.projectPath}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded border border-[#2F2B27] bg-[#1B1917] p-0.5 xl:hidden">
            <button
              type="button"
              onClick={() => setMobilePane('chat')}
              className={cn(
                'rounded px-2.5 py-1 text-[12px] font-medium',
                mobilePane === 'chat' ? 'bg-[#24211E] text-[#EDE8DF]' : 'text-[#A69D91]'
              )}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('inspector')}
              className={cn(
                'rounded px-2.5 py-1 text-[12px] font-medium',
                mobilePane === 'inspector' ? 'bg-[#24211E] text-[#EDE8DF]' : 'text-[#A69D91]'
              )}
            >
              Goal & Tasks
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenNewTopic}
            className="flex min-h-[36px] items-center gap-1.5 rounded border border-[#2F2B27] bg-[#1B1917] px-3 text-[13px] font-medium text-[#EDE8DF] hover:border-[#E8751A]"
          >
            <Plus className="h-3.5 w-3.5 text-[#E8751A]" />
            <span>New</span>
          </button>

          {topic && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Delete topic "${topic.title}" and its local history? (Project files are untouched.)`)) {
                  deleteTopicMut.mutate(topic.id);
                }
              }}
              className="flex min-h-[36px] w-9 items-center justify-center rounded border border-[#2F2B27] bg-[#1B1917] text-[#A69D91] hover:border-[#DF5B4E] hover:text-[#DF5B4E]"
              aria-label="Delete topic"
              title="Delete topic"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Split: Chat + Right Inspector */}
      {detailQuery.isLoading || !detail || !topic ? (
        <div className="flex flex-1 items-center justify-center text-[14px] text-[#A69D91]">
          Loading topic workbench…
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div
            className={cn(
              'flex min-h-0 min-w-0 flex-1 flex-col',
              mobilePane === 'inspector' ? 'hidden xl:flex' : 'flex'
            )}
          >
            <ChatThread
              topic={topic}
              messages={detail.messages}
              blueprints={blueprints}
              sending={sendMut.isPending}
              error={actionErr}
              onSend={(p) => sendMut.mutate(p)}
              onStop={() => stopMut.mutate()}
              onNewSession={() => newSessionMut.mutate()}
              onChangeBlueprint={(blueprint) => updateTopicMut.mutate({ blueprint })}
              onChangeEffort={(effort) => updateTopicMut.mutate({ effort })}
            />
          </div>

          {/* Right Inspector Rail */}
          <aside
            aria-label="Topic goal, tasks, and run history"
            className={cn(
              'w-full shrink-0 space-y-5 overflow-y-auto border-l border-[#2F2B27] bg-[#1B1917] p-4 xl:w-[340px]',
              mobilePane === 'chat' ? 'hidden xl:block' : 'block'
            )}
          >
            {/* Goal Block */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[#EDE8DF]">
                  <Target className="h-4 w-4 text-[#E8751A]" />
                  <span>Goal</span>
                </h2>
                <select
                  aria-label="Goal status"
                  value={topic.goalStatus}
                  onChange={(e) => updateTopicMut.mutate({ goalStatus: e.target.value as TopicGoalStatus })}
                  className="rounded border border-[#2F2B27] bg-[#24211E] px-2 py-0.5 font-mono text-[11.5px] text-[#EDE8DF]"
                >
                  <option value="none">No goal</option>
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                  <option value="met">Met</option>
                </select>
              </div>

              {goalEditing ? (
                <div className="space-y-2">
                  <textarea
                    rows={4}
                    value={goalDraft}
                    onChange={(e) => setGoalDraft(e.target.value)}
                    className="w-full rounded border border-[#2F2B27] bg-[#24211E] p-2 text-[13px] text-[#EDE8DF]"
                    placeholder="Define what done looks like for this topic…"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateTopicMut.mutate({
                          goalText: goalDraft,
                          goalStatus: goalDraft.trim() ? 'active' : 'none',
                        })
                      }
                      className="rounded bg-[#E8751A] px-3 py-1 text-[12.5px] font-semibold text-[#121110]"
                    >
                      Save goal
                    </button>
                    <button
                      type="button"
                      onClick={() => setGoalEditing(false)}
                      className="rounded border border-[#2F2B27] px-3 py-1 text-[12.5px] text-[#A69D91]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded border border-[#2F2B27] bg-[#24211E] p-3">
                  <p className="text-[13px] text-[#EDE8DF]">
                    {topic.goalText || 'No goal set yet.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setGoalDraft(topic.goalText);
                      setGoalEditing(true);
                    }}
                    className="mt-2 text-[12px] font-medium text-[#E8751A] hover:underline"
                  >
                    Edit goal
                  </button>
                </div>
              )}
            </div>

            {/* Work Items / Todos */}
            <div>
              <h2 className="mb-2 text-[13.5px] font-semibold text-[#EDE8DF]">
                Work Items ({detail.workItems.filter((w) => w.status !== 'done').length} open)
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (todoDraft.trim()) addTodoMut.mutate(todoDraft.trim());
                }}
                className="mb-2 flex gap-1.5"
              >
                <input
                  type="text"
                  value={todoDraft}
                  onChange={(e) => setTodoDraft(e.target.value)}
                  placeholder="Add task…"
                  aria-label="New task title"
                  className="min-h-[36px] flex-1 rounded border border-[#2F2B27] bg-[#24211E] px-2.5 text-[13px] text-[#EDE8DF] placeholder:text-[#A69D91]/70"
                />
                <button
                  type="submit"
                  disabled={!todoDraft.trim()}
                  className="flex min-h-[36px] items-center justify-center rounded border border-[#2F2B27] bg-[#24211E] px-2.5 text-[#E8751A] hover:border-[#E8751A] disabled:opacity-40"
                  aria-label="Add task"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </form>

              <ul className="space-y-1.5">
                {detail.workItems.map((item) => {
                  const done = item.status === 'done';
                  return (
                    <li
                      key={item.id}
                      className="flex items-start justify-between gap-2 rounded border border-[#2F2B27] bg-[#24211E] px-2.5 py-2 text-[13px]"
                    >
                      <button
                        type="button"
                        onClick={() => toggleTodoMut.mutate({ id: item.id, done: !done })}
                        className="flex min-w-0 flex-1 items-start gap-2 text-left"
                      >
                        <span
                          className={cn(
                            'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                            done ? 'border-[#5EA87E] bg-[#5EA87E] text-[#121110]' : 'border-[#A69D91]'
                          )}
                        >
                          {done && <Check className="h-3 w-3" />}
                        </span>
                        <span className={cn('break-words', done && 'text-[#A69D91] line-through')}>
                          {item.title}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        {!done && (
                          <button
                            type="button"
                            onClick={() =>
                              sendMut.mutate({
                                text: `Work on task: ${item.title}`,
                                blueprint: topic.blueprint,
                                effort: topic.effort || 'high',
                              })
                            }
                            className="rounded p-1 text-[#E8751A] hover:bg-[#1B1917]"
                            title="Dispatch task to agent"
                            aria-label={`Dispatch task ${item.title}`}
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => delTodoMut.mutate(item.id)}
                          className="rounded p-1 text-[#A69D91] hover:text-[#DF5B4E]"
                          aria-label={`Delete task ${item.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Attach existing terminal session */}
            {sessionsQuery.data && sessionsQuery.data.length > 0 && (
              <div>
                <h2 className="mb-2 flex items-center gap-1.5 text-[13.5px] font-semibold text-[#EDE8DF]">
                  <Link2 className="h-4 w-4 text-[#E8751A]" />
                  <span>Resume Terminal Session</span>
                </h2>
                <div className="space-y-1.5">
                  {sessionsQuery.data.slice(0, 5).map((s) => {
                    const attached = topic.sessionId === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => updateTopicMut.mutate({ sessionId: s.id })}
                        className={cn(
                          'w-full rounded border px-2.5 py-2 text-left text-[12.5px] transition-colors',
                          attached
                            ? 'border-[#E8751A] bg-[#24211E] text-[#EDE8DF]'
                            : 'border-[#2F2B27] bg-[#121110] text-[#A69D91] hover:border-[#A69D91] hover:text-[#EDE8DF]'
                        )}
                      >
                        <div className="truncate font-medium text-[#EDE8DF]">{s.title}</div>
                        <div className="mt-0.5 flex items-center justify-between font-mono text-[11px] text-[#A69D91]">
                          <span>{s.shortId}</span>
                          <span>{attached ? 'attached' : formatRelativeTime(s.mtime)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Notes */}
            <div>
              <h2 className="mb-2 flex items-center gap-1.5 text-[13.5px] font-semibold text-[#EDE8DF]">
                <StickyNote className="h-4 w-4 text-[#E8751A]" />
                <span>Notes</span>
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (noteDraft.trim()) addNoteMut.mutate(noteDraft.trim());
                }}
                className="mb-2 flex gap-1.5"
              >
                <input
                  type="text"
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Pin a quick note…"
                  aria-label="New note"
                  className="min-h-[36px] flex-1 rounded border border-[#2F2B27] bg-[#24211E] px-2.5 text-[13px] text-[#EDE8DF] placeholder:text-[#A69D91]/70"
                />
                <button
                  type="submit"
                  disabled={!noteDraft.trim()}
                  className="flex min-h-[36px] items-center justify-center rounded border border-[#2F2B27] bg-[#24211E] px-2.5 text-[#E8751A] hover:border-[#E8751A] disabled:opacity-40"
                  aria-label="Save note"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </form>
              <div className="space-y-1.5">
                {detail.notes.map((n) => (
                  <div
                    key={n.id}
                    className="flex items-start justify-between gap-2 rounded border border-[#2F2B27] bg-[#24211E] px-2.5 py-2 text-[12.5px] text-[#EDE8DF]"
                  >
                    <p className="whitespace-pre-wrap break-words">{n.content}</p>
                    <button
                      type="button"
                      onClick={() => delNoteMut.mutate(n.id)}
                      className="shrink-0 text-[#A69D91] hover:text-[#DF5B4E]"
                      aria-label="Delete note"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Recent Runs */}
            <div>
              <h2 className="mb-2 flex items-center gap-1.5 text-[13.5px] font-semibold text-[#EDE8DF]">
                <History className="h-4 w-4 text-[#E8751A]" />
                <span>Run History ({detail.runs.length})</span>
              </h2>
              <div className="space-y-1.5">
                {detail.runs.slice(0, 8).map((r) => (
                  <div
                    key={r.id}
                    className="rounded border border-[#2F2B27] bg-[#121110] px-2.5 py-2 text-[12px]"
                  >
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span
                        className={cn(
                          r.status === 'done'
                            ? 'text-[#5EA87E]'
                            : r.status === 'error'
                              ? 'text-[#DF5B4E]'
                              : r.status === 'running'
                                ? 'text-[#E8751A]'
                                : 'text-[#E5B54A]'
                        )}
                      >
                        {r.status} · {r.blueprint}
                      </span>
                      <span className="text-[#A69D91]">{formatDuration(r.durationMs)}</span>
                    </div>
                    <p className="mt-1 truncate text-[#A69D91]">{r.prompt}</p>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
