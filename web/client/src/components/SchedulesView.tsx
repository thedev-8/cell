import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Play, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { formatRelativeTime } from '@/lib/utils';
import type { BlueprintInfo, TopicRecord } from '@/types/hub';

interface SchedulesViewProps {
  topics: TopicRecord[];
  blueprints: BlueprintInfo[];
}

export function SchedulesView({ topics, blueprints }: SchedulesViewProps) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [topicId, setTopicId] = useState('boss');
  const [blueprint, setBlueprint] = useState(
    blueprints.find((b) => b.isLocal)?.name ?? blueprints[0]?.name ?? 'agy'
  );
  const [intervalMinutes, setIntervalMinutes] = useState('60');
  const [prompt, setPrompt] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const schedulesQuery = useQuery({
    queryKey: ['schedules'],
    queryFn: () => api.getSchedules(),
    refetchInterval: 20_000,
  });

  const createMut = useMutation({
    mutationFn: () =>
      api.createSchedule({
        topicId,
        name: name.trim(),
        prompt: prompt.trim(),
        blueprint,
        intervalMinutes: Number(intervalMinutes) || 60,
        enabled: true,
      }),
    onSuccess: () => {
      setName('');
      setPrompt('');
      setNotice('Schedule saved.');
      void qc.invalidateQueries({ queryKey: ['schedules'] });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const toggleMut = useMutation({
    mutationFn: ({ id, enabled }: { id: number; enabled: boolean }) =>
      api.updateSchedule(id, { enabled }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['schedules'] }),
  });

  const runNowMut = useMutation({
    mutationFn: (id: number) => api.runScheduleNow(id),
    onSuccess: () => {
      setNotice('Scheduled prompt dispatched.');
      void qc.invalidateQueries({ queryKey: ['schedules'] });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const delMut = useMutation({
    mutationFn: (id: number) => api.deleteSchedule(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['schedules'] }),
  });

  const schedules = schedulesQuery.data ?? [];

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="border-b border-[#2F2B27] bg-[#1B1917] px-5 py-3.5">
        <h1 className="text-[20px] font-semibold text-[#EDE8DF]">Recurring Schedules</h1>
        <p className="text-[13px] text-[#A69D91]">
          Run periodic audits, health checks, or monitoring prompts automatically on your $0 local model or agy.
        </p>
      </header>

      <div className="flex-1 space-y-6 overflow-y-auto p-5">
        {notice && (
          <div className="rounded border border-[#2F2B27] bg-[#1B1917] px-3.5 py-2 text-[13px] text-[#EDE8DF]">
            {notice}
          </div>
        )}

        {/* Create Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && prompt.trim()) createMut.mutate();
          }}
          className="rounded border border-[#2F2B27] bg-[#1B1917] p-4"
        >
          <h2 className="mb-3 text-[15px] font-semibold text-[#EDE8DF]">New Schedule</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-[12.5px] text-[#A69D91]">
              <span>Name</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Morning service check"
                className="mt-1 min-h-[38px] w-full rounded border border-[#2F2B27] bg-[#24211E] px-2.5 text-[13.5px] text-[#EDE8DF]"
              />
            </label>

            <label className="block text-[12.5px] text-[#A69D91]">
              <span>Target Topic</span>
              <select
                value={topicId}
                onChange={(e) => setTopicId(e.target.value)}
                className="mt-1 min-h-[38px] w-full rounded border border-[#2F2B27] bg-[#24211E] px-2.5 text-[13.5px] text-[#EDE8DF]"
              >
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-[12.5px] text-[#A69D91]">
              <span>Blueprint</span>
              <select
                value={blueprint}
                onChange={(e) => setBlueprint(e.target.value)}
                className="mt-1 min-h-[38px] w-full rounded border border-[#2F2B27] bg-[#24211E] px-2.5 font-mono text-[13px] text-[#EDE8DF]"
              >
                {blueprints.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name} ({b.isLocal ? 'local $0' : b.runtime})
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-[12.5px] text-[#A69D91]">
              <span>Every (minutes)</span>
              <input
                type="number"
                min={5}
                max={10080}
                value={intervalMinutes}
                onChange={(e) => setIntervalMinutes(e.target.value)}
                className="mt-1 min-h-[38px] w-full rounded border border-[#2F2B27] bg-[#24211E] px-2.5 font-mono text-[13.5px] text-[#EDE8DF]"
              />
            </label>
          </div>

          <label className="mt-3 block text-[12.5px] text-[#A69D91]">
            <span>Prompt</span>
            <textarea
              required
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Check systemd user services and report any failed units or high disk usage."
              className="mt-1 w-full rounded border border-[#2F2B27] bg-[#24211E] px-2.5 py-2 text-[13.5px] text-[#EDE8DF]"
            />
          </label>

          <button
            type="submit"
            disabled={createMut.isPending || !name.trim() || !prompt.trim()}
            className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded bg-[#E8751A] px-4 text-[13.5px] font-semibold text-[#121110] hover:bg-[#D46611] disabled:opacity-45"
          >
            <Plus className="h-4 w-4" />
            <span>Create schedule</span>
          </button>
        </form>

        {/* Schedules List */}
        {schedules.length === 0 ? (
          <p className="text-[14px] text-[#A69D91]">No schedules created yet.</p>
        ) : (
          <div className="space-y-2.5">
            {schedules.map((s) => {
              const targetTitle = topics.find((t) => t.id === s.topicId)?.title ?? s.topicId;
              return (
                <article
                  key={s.id}
                  className="flex flex-wrap items-start justify-between gap-3 rounded border border-[#2F2B27] bg-[#1B1917] p-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Clock className="h-4 w-4 text-[#E8751A]" />
                      <h3 className="text-[15px] font-semibold text-[#EDE8DF]">{s.name}</h3>
                      <span className="rounded bg-[#24211E] px-2 py-0.5 font-mono text-[11px] text-[#EDE8DF]">
                        {s.blueprint}
                      </span>
                      <span className="font-mono text-[12px] text-[#A69D91]">
                        every {s.intervalMinutes}m · {targetTitle}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[13.5px] text-[#A69D91]">{s.prompt}</p>
                    <div className="mt-1.5 font-mono text-[11.5px] text-[#A69D91]">
                      last run: {formatRelativeTime(s.lastRunAt)} ({s.lastStatus})
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleMut.mutate({ id: s.id, enabled: !s.enabled })}
                      className="min-h-[36px] rounded border border-[#2F2B27] bg-[#24211E] px-3 font-mono text-[12px] text-[#EDE8DF] hover:border-[#E8751A]"
                    >
                      {s.enabled ? 'On' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      disabled={runNowMut.isPending}
                      onClick={() => runNowMut.mutate(s.id)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded border border-[#2F2B27] bg-[#24211E] px-3 text-[13px] text-[#EDE8DF] hover:border-[#E8751A]"
                    >
                      <Play className="h-3.5 w-3.5 text-[#E8751A]" />
                      <span>Run now</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => delMut.mutate(s.id)}
                      className="flex min-h-[36px] w-9 items-center justify-center rounded border border-[#2F2B27] bg-[#24211E] text-[#A69D91] hover:text-[#DF5B4E]"
                      aria-label={`Delete schedule ${s.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
