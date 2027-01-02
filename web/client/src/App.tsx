import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Menu } from 'lucide-react';
import { useState } from 'react';
import { CellMetaView } from '@/components/CellMetaView';
import { CommandView } from '@/components/CommandView';
import { DispatchDeck } from '@/components/DispatchDeck';
import { InboxView } from '@/components/InboxView';
import { NewTopicModal } from '@/components/NewTopicModal';
import { ProjectsView } from '@/components/ProjectsView';
import { SchedulesView } from '@/components/SchedulesView';
import { ServicesView } from '@/components/ServicesView';
import { Sidebar } from '@/components/Sidebar';
import { TopicsView } from '@/components/TopicsView';
import { useHubStream } from '@/hooks/useHubStream';
import { api } from '@/lib/api';
import { useHubStore } from '@/store/useHubStore';

export function App() {
  const qc = useQueryClient();
  const section = useHubStore((s) => s.section);
  const telemetry = useHubStore((s) => s.telemetry);
  const setMobileNavOpen = useHubStore((s) => s.setMobileNavOpen);
  const [newTopicOpen, setNewTopicOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinErr, setPinErr] = useState<string | null>(null);

  const sessionQuery = useQuery({
    queryKey: ['auth-session'],
    queryFn: () => api.getSession(),
    retry: false,
  });

  const ready = Boolean(sessionQuery.data?.authenticated && !sessionQuery.data.locked);
  useHubStream(ready);

  const topicsQuery = useQuery({
    queryKey: ['topics'],
    queryFn: () => api.getTopics(),
    enabled: ready,
    refetchInterval: 15_000,
  });

  const metaQuery = useQuery({
    queryKey: ['cell-meta'],
    queryFn: () => api.getCellMeta(false),
    enabled: ready,
    staleTime: 60_000,
  });

  const lockMut = useMutation({
    mutationFn: () => api.lock(),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['auth-session'] }),
  });

  const openPinMut = useMutation({
    mutationFn: (pin: string) => api.unlock(pin),
    onSuccess: () => {
      setPinInput('');
      setPinErr(null);
      void qc.invalidateQueries({ queryKey: ['auth-session'] });
    },
    onError: (e: Error) => setPinErr(e.message),
  });

  if (sessionQuery.isLoading) {
    return (
      <main className="flex h-full items-center justify-center bg-[#121110] text-[14px] text-[#A69D91]">
        Connecting to Cell Command…
      </main>
    );
  }

  if (sessionQuery.error) {
    return (
      <main className="flex h-full items-center justify-center bg-[#121110] p-6">
        <div className="max-w-md rounded border border-[#2F2B27] bg-[#1B1917] p-6">
          <h1 className="text-[18px] font-semibold text-[#E8751A]">Session required</h1>
          <p className="mt-2 text-[14px] text-[#A69D91]">
            Open Cell Command using the secret localhost link printed by <code className="font-mono text-[#EDE8DF]">cell hub</code>.
          </p>
        </div>
      </main>
    );
  }

  if (sessionQuery.data?.locked) {
    return (
      <main className="flex h-full items-center justify-center bg-[#121110] p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (pinInput.trim()) openPinMut.mutate(pinInput.trim());
          }}
          className="w-full max-w-sm rounded border border-[#2F2B27] bg-[#1B1917] p-6"
        >
          <div className="flex items-center gap-2 text-[#E8751A]">
            <Lock className="h-5 w-5" />
            <h1 className="text-[18px] font-semibold text-[#EDE8DF]">Cell Command Locked</h1>
          </div>
          <p className="mt-1.5 text-[13.5px] text-[#A69D91]">
            Enter your local console PIN to resume.
          </p>
          <input
            type="password"
            autoFocus
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="PIN"
            aria-label="Enter console PIN"
            className="mt-4 min-h-[42px] w-full rounded border border-[#2F2B27] bg-[#24211E] px-3 text-[15px] text-[#EDE8DF]"
          />
          {pinErr && <p className="mt-2 text-[13px] text-[#DF5B4E]">{pinErr}</p>}
          <button
            type="submit"
            disabled={!pinInput.trim() || openPinMut.isPending}
            className="mt-4 min-h-[42px] w-full rounded bg-[#E8751A] text-[14px] font-semibold text-[#121110] hover:bg-[#D46611] disabled:opacity-45"
          >
            Enter console
          </button>
        </form>
      </main>
    );
  }

  const topics = topicsQuery.data ?? [];
  const blueprints = metaQuery.data?.blueprints ?? [
    {
      name: 'agy',
      runtime: 'antigravity',
      provider: 'google',
      model: '',
      permissions: 'bypass',
      harness: '',
      fallback: '',
      installed: true,
      isLocal: false,
      baseUrl: '',
    },
  ];
  const openInbox = telemetry?.openInbox ?? 0;
  const failedServices = telemetry?.servicesFailed ?? 0;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#121110] text-[#EDE8DF]">
      {/* Mobile Header */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#2F2B27] bg-[#1B1917] px-3 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          className="flex h-11 w-11 items-center justify-center rounded text-[#EDE8DF] hover:bg-[#24211E]"
          aria-label="Open navigation menu"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <img src="/favicon.svg" alt="" className="h-5 w-5" />
          <span className="text-[14px] font-semibold">Cell Command</span>
        </div>
        <span className="font-mono text-[11px] text-[#A69D91]">
          {openInbox > 0 ? `${openInbox} inbox` : 'local'}
        </span>
      </header>

      {/* Body: Sidebar + Active Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          topics={topics}
          openInbox={openInbox}
          failedServices={failedServices}
          hasPin={Boolean(sessionQuery.data?.hasPin)}
          onLock={() => lockMut.mutate()}
          onOpenNewTopic={() => setNewTopicOpen(true)}
        />

        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {section === 'command' && (
            <CommandView
              topics={topics}
              blueprints={blueprints}
              openInbox={openInbox}
              onOpenNewTopic={() => setNewTopicOpen(true)}
            />
          )}
          {section === 'topics' && (
            <TopicsView
              topics={topics}
              blueprints={blueprints}
              onOpenNewTopic={() => setNewTopicOpen(true)}
            />
          )}
          {section === 'inbox' && <InboxView />}
          {section === 'projects' && (
            <ProjectsView defaultBlueprint={blueprints[0]?.name ?? 'agy'} />
          )}
          {section === 'services' && <ServicesView />}
          {section === 'schedules' && <SchedulesView topics={topics} blueprints={blueprints} />}
          {section === 'cell' && (
            <CellMetaView
              hasPin={Boolean(sessionQuery.data?.hasPin)}
              onPinChanged={() => void qc.invalidateQueries({ queryKey: ['auth-session'] })}
            />
          )}
        </main>
      </div>

      {/* Signature Element: Live Dispatch Deck */}
      <DispatchDeck />

      <NewTopicModal
        open={newTopicOpen}
        workRoot={sessionQuery.data?.workRoot ?? ''}
        blueprints={blueprints}
        onClose={() => setNewTopicOpen(false)}
      />
    </div>
  );
}
