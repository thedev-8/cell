import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Play, RefreshCw, RotateCw, Search, Square, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

export function ServicesView() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showDesktopInfra, setShowDesktopInfra] = useState(false);
  const [logsUnit, setLogsUnit] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const servicesQuery = useQuery({
    queryKey: ['services'],
    queryFn: () => api.getServices(false),
    refetchInterval: 15_000,
  });

  const logsQuery = useQuery({
    queryKey: ['service-logs', logsUnit],
    queryFn: () => api.getServiceLogs(logsUnit!, 140),
    enabled: Boolean(logsUnit),
  });

  const controlMut = useMutation({
    mutationFn: ({ unit, action }: { unit: string; action: 'start' | 'stop' | 'restart' }) =>
      api.controlService(unit, action),
    onSuccess: (res) => {
      setNotice(`${res.unit}: ${res.action} complete (state: ${res.active})`);
      void qc.invalidateQueries({ queryKey: ['services'] });
      if (logsUnit === res.unit) void logsQuery.refetch();
    },
    onError: (err: Error) => setNotice(err.message),
  });

  const rows = (servicesQuery.data ?? []).filter((s) => {
    if (!showDesktopInfra && s.isDesktopInfra) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return s.unit.toLowerCase().includes(q) || s.description.toLowerCase().includes(q);
  });

  const handleAction = (unit: string, action: 'start' | 'stop' | 'restart') => {
    if (action === 'stop' && !window.confirm(`Stop user service "${unit}"?`)) return;
    if (action === 'restart' && !window.confirm(`Restart user service "${unit}"?`)) return;
    controlMut.mutate({ unit, action });
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2F2B27] bg-[#1B1917] px-5 py-3.5">
        <div>
          <h1 className="text-[20px] font-semibold text-[#EDE8DF]">Systemd User Services</h1>
          <p className="text-[13px] text-[#A69D91]">
            Inspect live service states, read journalctl logs, and start, restart, or stop bots and daemons.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-[#A69D91]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter services…"
              aria-label="Filter services"
              className="min-h-[38px] w-48 rounded border border-[#2F2B27] bg-[#24211E] pr-3 pl-8 text-[13.5px] text-[#EDE8DF] placeholder:text-[#A69D91]/70"
            />
          </div>

          <label className="flex min-h-[38px] cursor-pointer items-center gap-2 rounded border border-[#2F2B27] bg-[#24211E] px-3 text-[13px] text-[#A69D91]">
            <input
              type="checkbox"
              checked={showDesktopInfra}
              onChange={(e) => setShowDesktopInfra(e.target.checked)}
              className="accent-[#E8751A]"
            />
            <span>Show OS daemons</span>
          </label>

          <button
            type="button"
            onClick={() => void api.getServices(true).then(() => qc.invalidateQueries({ queryKey: ['services'] }))}
            className="flex min-h-[38px] items-center gap-1.5 rounded border border-[#2F2B27] bg-[#24211E] px-3 text-[13px] text-[#EDE8DF] hover:border-[#E8751A]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex-1 overflow-y-auto p-5">
          {notice && (
            <div className="mb-4 flex items-center justify-between rounded border border-[#2F2B27] bg-[#1B1917] px-3.5 py-2 text-[13px] text-[#EDE8DF]">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-[#A69D91] hover:text-[#EDE8DF]"
                aria-label="Dismiss message"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {servicesQuery.isLoading ? (
            <p className="text-[14px] text-[#A69D91]">Querying systemd --user…</p>
          ) : rows.length === 0 ? (
            <p className="text-[14px] text-[#A69D91]">No matching user services found.</p>
          ) : (
            <div className="overflow-x-auto rounded border border-[#2F2B27] bg-[#1B1917]">
              <table className="w-full border-collapse text-left text-[13.5px]">
                <thead>
                  <tr className="border-b border-[#2F2B27] bg-[#24211E] text-[12px] text-[#A69D91]">
                    <th className="px-4 py-2.5 font-medium">Unit</th>
                    <th className="px-3 py-2.5 font-medium">State</th>
                    <th className="hidden px-3 py-2.5 font-medium md:table-cell">Description</th>
                    <th className="px-4 py-2.5 text-right font-medium">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2F2B27]">
                  {rows.map((s) => {
                    const isActive = s.active === 'active';
                    const isFailed = s.active === 'failed';
                    return (
                      <tr key={s.unit} className="hover:bg-[#24211E]/60">
                        <td className="px-4 py-3 font-mono text-[12.5px] font-medium text-[#EDE8DF]">
                          {s.unit}
                        </td>
                        <td className="px-3 py-3 font-mono text-[12px]">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded px-2 py-0.5',
                              isActive
                                ? 'bg-[#5EA87E]/15 text-[#5EA87E]'
                                : isFailed
                                  ? 'bg-[#DF5B4E]/20 text-[#DF5B4E]'
                                  : 'bg-[#24211E] text-[#A69D91]'
                            )}
                          >
                            {s.active}/{s.sub}
                          </span>
                        </td>
                        <td className="hidden max-w-[360px] truncate px-3 py-3 text-[13px] text-[#A69D91] md:table-cell">
                          {s.description}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setLogsUnit(s.unit)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#2F2B27] bg-[#24211E] px-2.5 text-[12.5px] text-[#EDE8DF] hover:border-[#E8751A]"
                            >
                              <FileText className="h-3.5 w-3.5 text-[#E8751A]" />
                              <span>Logs</span>
                            </button>
                            {isActive ? (
                              <>
                                <button
                                  type="button"
                                  disabled={controlMut.isPending}
                                  onClick={() => handleAction(s.unit, 'restart')}
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#2F2B27] bg-[#24211E] px-2.5 text-[12.5px] text-[#EDE8DF] hover:border-[#E5B54A]"
                                  title="Restart service"
                                >
                                  <RotateCw className="h-3.5 w-3.5" />
                                  <span className="hidden sm:inline">Restart</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={controlMut.isPending}
                                  onClick={() => handleAction(s.unit, 'stop')}
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#2F2B27] bg-[#24211E] px-2.5 text-[12.5px] text-[#DF5B4E] hover:border-[#DF5B4E]"
                                  title="Stop service"
                                >
                                  <Square className="h-3.5 w-3.5" />
                                  <span className="hidden sm:inline">Stop</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={controlMut.isPending}
                                onClick={() => handleAction(s.unit, 'start')}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#5EA87E]/60 bg-[#24211E] px-2.5 text-[12.5px] text-[#5EA87E] hover:bg-[#5EA87E]/15"
                              >
                                <Play className="h-3.5 w-3.5" />
                                <span>Start</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Journalctl Log Drawer */}
        {logsUnit && (
          <aside
            aria-label={`Logs for ${logsUnit}`}
            className="flex w-full max-w-[540px] shrink-0 flex-col border-l border-[#2F2B27] bg-[#121110]"
          >
            <div className="flex items-center justify-between border-b border-[#2F2B27] bg-[#1B1917] px-4 py-2.5">
              <div className="min-w-0">
                <div className="truncate font-mono text-[13px] font-semibold text-[#EDE8DF]">
                  {logsUnit}
                </div>
                <div className="text-[11.5px] text-[#A69D91]">journalctl --user (last 140 lines)</div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void logsQuery.refetch()}
                  className="flex h-8 w-8 items-center justify-center rounded border border-[#2F2B27] bg-[#24211E] text-[#EDE8DF]"
                  aria-label="Reload logs"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setLogsUnit(null)}
                  className="flex h-8 w-8 items-center justify-center rounded border border-[#2F2B27] bg-[#24211E] text-[#A69D91] hover:text-[#EDE8DF]"
                  aria-label="Close logs"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <pre className="flex-1 overflow-auto p-3.5 font-mono text-[11.5px] leading-relaxed text-[#EDE8DF]">
              {logsQuery.isLoading
                ? 'Loading journalctl logs…'
                : logsQuery.error
                  ? `Error: ${(logsQuery.error as Error).message}`
                  : logsQuery.data?.logs || '(No log lines returned)'}
            </pre>
          </aside>
        )}
      </div>
    </section>
  );
}
