import {
  Activity,
  Clock,
  FolderKanban,
  Inbox,
  Layers,
  Lock,
  Radio,
  Server,
  Sliders,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useHubStore } from '@/store/useHubStore';
import type { NavSection, TopicRecord } from '@/types/hub';

interface SidebarProps {
  topics: TopicRecord[];
  openInbox: number;
  failedServices: number;
  hasPin: boolean;
  onLock: () => void;
  onOpenNewTopic: () => void;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Radio }> = [
  { id: 'command', label: 'Command', icon: Radio },
  { id: 'topics', label: 'Topics', icon: Layers },
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'services', label: 'Services', icon: Server },
  { id: 'schedules', label: 'Schedules', icon: Clock },
  { id: 'cell', label: 'Cell & Quotas', icon: Sliders },
];

export function Sidebar({
  topics,
  openInbox,
  failedServices,
  hasPin,
  onLock,
  onOpenNewTopic,
}: SidebarProps) {
  const section = useHubStore((s) => s.section);
  const activeTopicId = useHubStore((s) => s.activeTopicId);
  const mobileNavOpen = useHubStore((s) => s.mobileNavOpen);
  const setSection = useHubStore((s) => s.setSection);
  const openTopic = useHubStore((s) => s.openTopic);
  const setMobileNavOpen = useHubStore((s) => s.setMobileNavOpen);
  const liveByTopic = useHubStore((s) => s.liveByTopic);

  const nonBossTopics = topics.filter((t) => !t.isMainBoss);

  const rail = (
    <aside
      aria-label="Primary navigation"
      className="flex h-full w-[232px] shrink-0 flex-col border-r border-[#2F2B27] bg-[#1B1917]"
    >
      <div className="flex h-13 items-center justify-between border-b border-[#2F2B27] px-4">
        <div className="flex items-center gap-2.5">
          <img src="/favicon.svg" alt="" className="h-6 w-6 shrink-0" />
          <div className="leading-tight">
            <div className="text-[14px] font-semibold text-[#EDE8DF]">Cell Command</div>
            <div className="font-mono text-[11px] text-[#A69D91]">local master desk</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="flex h-9 w-9 items-center justify-center rounded text-[#A69D91] hover:bg-[#24211E] hover:text-[#EDE8DF] lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex flex-col gap-0.5 p-2">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          let badge: string | null = null;
          let badgeTone = 'bg-[#24211E] text-[#A69D91]';
          if (item.id === 'topics' && nonBossTopics.length > 0) {
            badge = String(nonBossTopics.length);
          } else if (item.id === 'inbox' && openInbox > 0) {
            badge = String(openInbox);
            badgeTone = 'bg-[#E8751A]/20 text-[#E8751A]';
          } else if (item.id === 'services' && failedServices > 0) {
            badge = `${failedServices} err`;
            badgeTone = 'bg-[#DF5B4E]/20 text-[#DF5B4E]';
          }

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={cn(
                'flex min-h-[40px] items-center justify-between rounded px-2.5 text-left text-[13.5px] font-medium transition-colors',
                active
                  ? 'bg-[#24211E] text-[#EDE8DF] ring-1 ring-inset ring-[#E8751A]/60'
                  : 'text-[#A69D91] hover:bg-[#24211E]/70 hover:text-[#EDE8DF]'
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-[#E8751A]' : 'text-[#A69D91]')} />
                <span>{item.label}</span>
              </span>
              {badge && (
                <span className={cn('rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums', badgeTone)}>
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="mt-2 flex min-h-0 flex-1 flex-col border-t border-[#2F2B27] px-2 pt-3">
        <div className="mb-1.5 flex items-center justify-between px-2">
          <span className="text-[12px] font-medium text-[#A69D91]">Workstreams</span>
          <button
            type="button"
            onClick={onOpenNewTopic}
            className="rounded px-1.5 py-0.5 text-[12px] font-medium text-[#E8751A] hover:bg-[#24211E]"
          >
            + New
          </button>
        </div>

        <div className="flex-1 space-y-0.5 overflow-y-auto pb-3">
          {nonBossTopics.length === 0 ? (
            <p className="px-2 py-2 text-[12.5px] text-[#A69D91]">
              No project topics yet. Open one from Projects or click + New.
            </p>
          ) : (
            nonBossTopics.map((topic) => {
              const running = Boolean(topic.running || liveByTopic[topic.id]);
              const isSelected = section === 'topics' && activeTopicId === topic.id;
              return (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => openTopic(topic.id)}
                  className={cn(
                    'flex min-h-[38px] w-full items-center justify-between gap-2 rounded px-2 text-left text-[13px] transition-colors',
                    isSelected
                      ? 'bg-[#24211E] text-[#EDE8DF]'
                      : 'text-[#A69D91] hover:bg-[#24211E]/60 hover:text-[#EDE8DF]'
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        'h-2 w-2 shrink-0 rounded-full',
                        running
                          ? 'bg-[#E8751A]'
                          : (topic.openInbox ?? 0) > 0
                            ? 'bg-[#E5B54A]'
                            : 'bg-[#5EA87E]'
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate">{topic.title}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-[#A69D91]">{topic.blueprint}</span>
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-[#2F2B27] px-3 py-2.5 text-[12px] text-[#A69D91]">
        <span className="flex items-center gap-1.5 font-mono text-[11px]">
          <Activity className="h-3.5 w-3.5 text-[#5EA87E]" />
          127.0.0.1
        </span>
        {hasPin && (
          <button
            type="button"
            onClick={onLock}
            className="flex min-h-[32px] items-center gap-1 rounded border border-[#2F2B27] bg-[#24211E] px-2 text-[12px] text-[#EDE8DF] hover:border-[#E8751A]"
          >
            <Lock className="h-3.5 w-3.5 text-[#E8751A]" />
            Lock
          </button>
        )}
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden h-full lg:block">{rail}</div>
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="relative z-10 h-full">{rail}</div>
          <button
            type="button"
            aria-label="Dismiss navigation"
            className="flex-1 bg-black/60"
            onClick={() => setMobileNavOpen(false)}
          />
        </div>
      )}
    </>
  );
}
