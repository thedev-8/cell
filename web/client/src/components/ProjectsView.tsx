import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, FolderGit2, FolderOpen, Plus, RefreshCw, Search } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { formatRelativeTime, formatUptime } from '@/lib/utils';
import { useHubStore } from '@/store/useHubStore';
import type { ProjectInfo } from '@/types/hub';

interface ProjectsViewProps {
  defaultBlueprint: string;
}

export function ProjectsView({ defaultBlueprint }: ProjectsViewProps) {
  const qc = useQueryClient();
  const openTopic = useHubStore((s) => s.openTopic);
  const telemetry = useHubStore((s) => s.telemetry);
  const [search, setSearch] = useState('');

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.getProjects(),
    refetchInterval: 30_000,
  });

  const launchTopicMut = useMutation({
    mutationFn: (proj: ProjectInfo) =>
      api.createTopic({
        title: proj.name,
        projectPath: proj.path,
        blueprint: proj.blueprints[0] ?? defaultBlueprint,
      }),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['topics'] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
      openTopic(created.id);
    },
  });

  const projects = (projectsQuery.data ?? []).filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.branch.toLowerCase().includes(q) ||
      p.lastCommit.toLowerCase().includes(q)
    );
  });

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2F2B27] bg-[#1B1917] px-5 py-3.5">
        <div>
          <h1 className="text-[20px] font-semibold text-[#EDE8DF]">Projects & Workstation</h1>
          <p className="text-[13px] text-[#A69D91]">
            Auto-discovered repositories and project folders inside your workspace root.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-[#A69D91]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter projects…"
              aria-label="Filter projects"
              className="min-h-[38px] w-52 rounded border border-[#2F2B27] bg-[#24211E] pr-3 pl-8 text-[13.5px] text-[#EDE8DF] placeholder:text-[#A69D91]/70"
            />
          </div>
          <button
            type="button"
            onClick={() => void projectsQuery.refetch()}
            className="flex min-h-[38px] items-center gap-1.5 rounded border border-[#2F2B27] bg-[#24211E] px-3 text-[13px] text-[#EDE8DF] hover:border-[#E8751A]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Rescan</span>
          </button>
        </div>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto p-5">
        {/* VM Hardware Strip */}
        {telemetry && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded border border-[#2F2B27] bg-[#1B1917] p-3">
              <div className="text-[12px] text-[#A69D91]">Host & Uptime</div>
              <div className="mt-1 font-mono text-[15px] font-semibold text-[#EDE8DF]">
                {telemetry.hostname}
              </div>
              <div className="font-mono text-[11.5px] text-[#A69D91]">
                up {formatUptime(telemetry.uptimeSec)} · {telemetry.cpuCount} cores
              </div>
            </div>
            <div className="rounded border border-[#2F2B27] bg-[#1B1917] p-3">
              <div className="text-[12px] text-[#A69D91]">CPU Load (1m / 5m)</div>
              <div className="mt-1 font-mono text-[15px] font-semibold tabular-nums text-[#EDE8DF]">
                {telemetry.loadAvg1m} / {telemetry.loadAvg5m}
              </div>
              <div className="font-mono text-[11.5px] text-[#A69D91]">
                {telemetry.activeRuns} active agent run{telemetry.activeRuns === 1 ? '' : 's'}
              </div>
            </div>
            <div className="rounded border border-[#2F2B27] bg-[#1B1917] p-3">
              <div className="text-[12px] text-[#A69D91]">VM Memory</div>
              <div className="mt-1 font-mono text-[15px] font-semibold tabular-nums text-[#EDE8DF]">
                {telemetry.memUsedGib} / {telemetry.memTotalGib} GiB
              </div>
              <div className="font-mono text-[11.5px] text-[#A69D91]">{telemetry.memUsedPct}% used</div>
            </div>
            <div className="rounded border border-[#2F2B27] bg-[#1B1917] p-3">
              <div className="text-[12px] text-[#A69D91]">Root Disk</div>
              <div className="mt-1 font-mono text-[15px] font-semibold tabular-nums text-[#EDE8DF]">
                {telemetry.diskUsedGib} / {telemetry.diskTotalGib} GiB
              </div>
              <div className="font-mono text-[11.5px] text-[#A69D91]">{telemetry.diskUsedPct}% full</div>
            </div>
          </div>
        )}

        {/* Projects Table */}
        {projectsQuery.isLoading ? (
          <p className="text-[14px] text-[#A69D91]">Scanning workspace folders…</p>
        ) : projectsQuery.error ? (
          <p className="text-[14px] text-[#DF5B4E]">
            Failed to scan projects: {(projectsQuery.error as Error).message}
          </p>
        ) : projects.length === 0 ? (
          <p className="text-[14px] text-[#A69D91]">No matching project folders found.</p>
        ) : (
          <div className="overflow-x-auto rounded border border-[#2F2B27] bg-[#1B1917]">
            <table className="w-full border-collapse text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-[#2F2B27] bg-[#24211E] text-[12px] text-[#A69D91]">
                  <th className="px-4 py-2.5 font-medium">Project</th>
                  <th className="px-3 py-2.5 font-medium">Git</th>
                  <th className="hidden px-3 py-2.5 font-medium md:table-cell">Last Commit</th>
                  <th className="hidden px-3 py-2.5 font-medium sm:table-cell">Blueprints</th>
                  <th className="px-4 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2F2B27]">
                {projects.map((p) => (
                  <tr key={p.path} className="hover:bg-[#24211E]/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2 font-medium text-[#EDE8DF]">
                        {p.isGit ? (
                          <FolderGit2 className="h-4 w-4 shrink-0 text-[#E8751A]" />
                        ) : (
                          <FolderOpen className="h-4 w-4 shrink-0 text-[#A69D91]" />
                        )}
                        <span>{p.name}</span>
                      </div>
                      {p.taskTotal > 0 && (
                        <div className="mt-1 font-mono text-[11.5px] text-[#A69D91]">
                          tasks {p.taskDone}/{p.taskTotal}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono text-[12px]">
                      {p.isGit ? (
                        <div className="flex items-center gap-2">
                          <span className="text-[#EDE8DF]">{p.branch}</span>
                          {p.dirtyCount > 0 ? (
                            <span className="rounded bg-[#E5B54A]/20 px-1.5 py-0.5 text-[11px] text-[#E5B54A]">
                              {p.dirtyCount} dirty
                            </span>
                          ) : (
                            <span className="text-[#5EA87E]">clean</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[#A69D91]">no git</span>
                      )}
                    </td>
                    <td className="hidden max-w-[300px] px-3 py-3 md:table-cell">
                      {p.lastCommit ? (
                        <div>
                          <div className="truncate text-[13px] text-[#EDE8DF]">{p.lastCommit}</div>
                          <div className="font-mono text-[11px] text-[#A69D91]">
                            {formatRelativeTime(p.lastCommitAt)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[#A69D91]">—</span>
                      )}
                    </td>
                    <td className="hidden px-3 py-3 sm:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {p.blueprints.length > 0 ? (
                          p.blueprints.map((bp) => (
                            <span
                              key={bp}
                              className="rounded border border-[#2F2B27] bg-[#121110] px-1.5 py-0.5 font-mono text-[11px] text-[#EDE8DF]"
                            >
                              {bp}
                            </span>
                          ))
                        ) : (
                          <span className="font-mono text-[11px] text-[#A69D91]">none</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {p.topicId ? (
                        <button
                          type="button"
                          onClick={() => openTopic(p.topicId!)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#E8751A]/70 bg-[#24211E] px-2.5 text-[12.5px] font-medium text-[#EDE8DF] hover:bg-[#E8751A] hover:text-[#121110]"
                        >
                          <span>Open topic</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={launchTopicMut.isPending}
                          onClick={() => launchTopicMut.mutate(p)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#2F2B27] bg-[#24211E] px-2.5 text-[12.5px] font-medium text-[#EDE8DF] hover:border-[#E8751A]"
                        >
                          <Plus className="h-3.5 w-3.5 text-[#E8751A]" />
                          <span>Start topic</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
