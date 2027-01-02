import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Inbox, Plus, RefreshCw, Server, Terminal } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useHubStore } from '@/store/useHubStore';
import type { BlueprintInfo, TopicRecord } from '@/types/hub';
import { ChatThread } from './ChatThread';

interface CommandViewProps {
  topics: TopicRecord[];
  blueprints: BlueprintInfo[];
  openInbox: number;
  onOpenNewTopic: () => void;
}

const QUICK_PROMPTS = [
  {
    label: 'Catch me up',
    icon: RefreshCw,
    prompt:
      'Give me a concise status briefing across my active projects, running systemd user services, and any recent git changes or issues that need attention.',
  },
  {
    label: 'Check services & VM',
    icon: Server,
    prompt:
      'Check all my user systemd services, disk space, memory usage, and local Strata LLM health. Flag anything degraded or needing a restart.',
  },
  {
    label: 'Review open work',
    icon: Terminal,
    prompt:
      'Scan my workspace folders for any .cell-task.md boards or uncommitted git work and summarize what is unfinished.',
  },
];

export function CommandView({ topics, blueprints, openInbox, onOpenNewTopic }: CommandViewProps) {
  const qc = useQueryClient();
  const openTopic = useHubStore((s) => s.openTopic);
  const setSection = useHubStore((s) => s.setSection);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ['topic', 'boss'],
    queryFn: () => api.getTopicDetail('boss'),
    refetchInterval: 15_000,
  });

  const sendMut = useMutation({
    mutationFn: (payload: { text: string; blueprint: string; effort: string }) =>
      api.sendMessage('boss', payload),
    onMutate: () => setActionErr(null),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['topic', 'boss'] });
      void qc.invalidateQueries({ queryKey: ['topics'] });
    },
    onError: (err: Error) => setActionErr(err.message),
  });

  const updateMut = useMutation({
    mutationFn: (patch: { blueprint?: string; effort?: string }) => api.updateTopic('boss', patch),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['topic', 'boss'] });
      void qc.invalidateQueries({ queryKey: ['topics'] });
    },
    onError: (err: Error) => setActionErr(err.message),
  });

  const stopMut = useMutation({
    mutationFn: () => api.stopRun('boss'),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['topic', 'boss'] }),
  });

  const newSessionMut = useMutation({
    mutationFn: () => api.newSession('boss'),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['topic', 'boss'] }),
  });

  const nonBoss = topics.filter((t) => !t.isMainBoss);
  const detail = detailQuery.data;
  const topic = detail?.topic;

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      {/* Quick Dispatch Bar */}
      <div className="border-b border-[#2F2B27] bg-[#121110] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {QUICK_PROMPTS.map((q) => {
            const Icon = q.icon;
            return (
              <button
                key={q.label}
                type="button"
                disabled={sendMut.isPending || !topic}
                onClick={() =>
                  topic &&
                  sendMut.mutate({
                    text: q.prompt,
                    blueprint: topic.blueprint,
                    effort: topic.effort || 'high',
                  })
                }
                className="flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded border border-[#2F2B27] bg-[#1B1917] px-3 text-[13px] font-medium text-[#EDE8DF] hover:border-[#E8751A] disabled:opacity-50"
              >
                <Icon className="h-3.5 w-3.5 text-[#E8751A]" />
                <span>{q.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setSection('inbox')}
            className="flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded border border-[#2F2B27] bg-[#1B1917] px-3 text-[13px] font-medium text-[#EDE8DF] hover:border-[#E5B54A]"
          >
            <Inbox className="h-3.5 w-3.5 text-[#E5B54A]" />
            <span>Needs your OK</span>
            <span className="rounded bg-[#24211E] px-1.5 font-mono text-[11px] tabular-nums text-[#E5B54A]">
              {openInbox}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenNewTopic}
            className="flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded border border-[#2F2B27] bg-[#1B1917] px-3 text-[13px] font-medium text-[#EDE8DF] hover:border-[#E8751A]"
          >
            <Plus className="h-3.5 w-3.5 text-[#E8751A]" />
            <span>New topic</span>
          </button>
        </div>

        {nonBoss.length > 0 && (
          <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="shrink-0 text-[12px] text-[#A69D91]">Open work:</span>
            {nonBoss.slice(0, 8).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => openTopic(t.id)}
                className="flex min-h-[44px] sm:min-h-[30px] shrink-0 items-center gap-1.5 rounded border border-[#2F2B27] bg-[#1B1917] px-2.5 py-1 text-[12px] text-[#EDE8DF] hover:border-[#E8751A]"
              >
                <span
                  className={
                    t.running ? 'h-1.5 w-1.5 rounded-full bg-[#E8751A]' : 'h-1.5 w-1.5 rounded-full bg-[#5EA87E]'
                  }
                />
                <span>{t.title}</span>
                {(t.openTodos ?? 0) > 0 && (
                  <span className="font-mono text-[11px] text-[#A69D91]">{t.openTodos} todo</span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {detailQuery.isLoading ? (
        <div className="flex flex-1 items-center justify-center text-[14px] text-[#A69D91]">
          Loading Main Command Agent…
        </div>
      ) : detailQuery.error || !detail || !topic ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-[14px] text-[#DF5B4E]">
            Could not load command thread: {(detailQuery.error as Error | null)?.message ?? 'Unknown error'}
          </p>
          <button
            type="button"
            onClick={() => void detailQuery.refetch()}
            className="rounded border border-[#2F2B27] bg-[#24211E] px-3 py-1.5 text-[13px] text-[#EDE8DF] hover:border-[#E8751A]"
          >
            Retry
          </button>
        </div>
      ) : (
        <ChatThread
          topic={topic}
          messages={detail.messages}
          blueprints={blueprints}
          sending={sendMut.isPending}
          error={actionErr}
          onSend={(p) => sendMut.mutate(p)}
          onStop={() => stopMut.mutate()}
          onNewSession={() => newSessionMut.mutate()}
          onChangeBlueprint={(blueprint) => updateMut.mutate({ blueprint })}
          onChangeEffort={(effort) => updateMut.mutate({ effort })}
        />
      )}
    </section>
  );
}
