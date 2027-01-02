import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowUpRight, Check, CheckCheck, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { cn, formatRelativeTime } from '@/lib/utils';
import { useHubStore } from '@/store/useHubStore';
import type { InboxStatus } from '@/types/hub';

export function InboxView() {
  const qc = useQueryClient();
  const openTopic = useHubStore((s) => s.openTopic);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [feedback, setFeedback] = useState<string | null>(null);

  const inboxQuery = useQuery({
    queryKey: ['inbox', filter],
    queryFn: () => api.getInbox(filter === 'open' ? 'open' : undefined),
    refetchInterval: 10_000,
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['inbox'] });
    void qc.invalidateQueries({ queryKey: ['topics'] });
  };

  const updateMut = useMutation({
    mutationFn: ({ id, status }: { id: number; status: InboxStatus }) => api.updateInbox(id, status),
    onSuccess: invalidate,
  });

  const ackAllMut = useMutation({
    mutationFn: () => api.ackAllInbox(),
    onSuccess: () => {
      setFeedback('Cleared all open inbox items.');
      invalidate();
    },
  });

  const retryMut = useMutation({
    mutationFn: (runId: string) => api.retryRun(runId),
    onSuccess: (res) => {
      setFeedback('Retry dispatched.');
      invalidate();
      openTopic(res.run.topicId);
    },
    onError: (err: Error) => setFeedback(err.message),
  });

  const items = inboxQuery.data ?? [];

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2F2B27] bg-[#1B1917] px-5 py-3.5">
        <div>
          <h1 className="text-[20px] font-semibold text-[#EDE8DF]">Inbox</h1>
          <p className="text-[13px] text-[#A69D91]">
            Completed topic runs, failed runs ready to retry, and flagged items awaiting review.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded border border-[#2F2B27] bg-[#121110] p-0.5">
            {(['open', 'all'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={cn(
                  'min-h-[34px] rounded px-3 text-[13px] font-medium capitalize',
                  filter === tab ? 'bg-[#24211E] text-[#EDE8DF]' : 'text-[#A69D91] hover:text-[#EDE8DF]'
                )}
              >
                {tab}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={ackAllMut.isPending || items.filter((i) => i.status === 'open').length === 0}
            onClick={() => ackAllMut.mutate()}
            className="flex min-h-[36px] items-center gap-1.5 rounded border border-[#2F2B27] bg-[#24211E] px-3 text-[13px] font-medium text-[#EDE8DF] hover:border-[#E8751A] disabled:opacity-45"
          >
            <CheckCheck className="h-4 w-4 text-[#5EA87E]" />
            <span>Acknowledge all</span>
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-5">
        {feedback && (
          <div className="mb-4 rounded border border-[#2F2B27] bg-[#1B1917] px-3.5 py-2 text-[13px] text-[#EDE8DF]">
            {feedback}
          </div>
        )}

        {inboxQuery.isLoading ? (
          <p className="text-[14px] text-[#A69D91]">Loading inbox…</p>
        ) : inboxQuery.error ? (
          <p className="text-[14px] text-[#DF5B4E]">
            Failed to load inbox: {(inboxQuery.error as Error).message}
          </p>
        ) : items.length === 0 ? (
          <div className="rounded border border-[#2F2B27] bg-[#1B1917] p-6 text-center">
            <p className="text-[15px] font-medium text-[#EDE8DF]">Inbox clear</p>
            <p className="mt-1 text-[13.5px] text-[#A69D91]">
              When background topic runs finish, scheduled jobs report back, or a run fails, items land here.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {items.map((item) => (
              <article
                key={item.id}
                className={cn(
                  'rounded border bg-[#1B1917] p-4',
                  item.status === 'open' && item.severity === 'critical'
                    ? 'border-[#DF5B4E]/70'
                    : item.status === 'open'
                      ? 'border-[#2F2B27]'
                      : 'border-[#2F2B27]/60 opacity-70'
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.severity === 'critical' && (
                        <AlertTriangle className="h-4 w-4 shrink-0 text-[#DF5B4E]" />
                      )}
                      <h2 className="text-[15px] font-semibold text-[#EDE8DF]">{item.title}</h2>
                      <span className="rounded bg-[#24211E] px-2 py-0.5 font-mono text-[11px] text-[#A69D91]">
                        {item.kind}
                      </span>
                      <span className="font-mono text-[11.5px] text-[#A69D91]">
                        {formatRelativeTime(item.createdAt)}
                      </span>
                    </div>
                    {item.summary && (
                      <p className="mt-1.5 whitespace-pre-wrap text-[13.5px] text-[#A69D91]">
                        {item.summary}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.runId && item.kind === 'run_error' && (
                      <button
                        type="button"
                        onClick={() => retryMut.mutate(item.runId!)}
                        className="flex min-h-[36px] items-center gap-1.5 rounded bg-[#E8751A] px-3 text-[13px] font-semibold text-[#121110] hover:bg-[#D46611]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry run
                      </button>
                    )}
                    {item.topicId && (
                      <button
                        type="button"
                        onClick={() => openTopic(item.topicId!)}
                        className="flex min-h-[36px] items-center gap-1 rounded border border-[#2F2B27] bg-[#24211E] px-2.5 text-[13px] text-[#EDE8DF] hover:border-[#E8751A]"
                      >
                        <span>Open topic</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {item.status === 'open' && (
                      <>
                        <button
                          type="button"
                          onClick={() => updateMut.mutate({ id: item.id, status: 'acknowledged' })}
                          className="flex min-h-[36px] items-center gap-1 rounded border border-[#2F2B27] bg-[#24211E] px-2.5 text-[13px] text-[#5EA87E] hover:border-[#5EA87E]"
                          aria-label={`Acknowledge ${item.title}`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>OK</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => updateMut.mutate({ id: item.id, status: 'dismissed' })}
                          className="flex min-h-[36px] w-9 items-center justify-center rounded border border-[#2F2B27] bg-[#24211E] text-[#A69D91] hover:text-[#EDE8DF]"
                          aria-label={`Dismiss ${item.title}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
