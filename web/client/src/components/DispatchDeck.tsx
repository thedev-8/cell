import { Cpu, HardDrive, Radio, Server, Wifi, WifiOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useHubStore } from '@/store/useHubStore';

export function DispatchDeck() {
  const telemetry = useHubStore((s) => s.telemetry);
  const wsConnected = useHubStore((s) => s.wsConnected);
  const setSection = useHubStore((s) => s.setSection);

  const llm = telemetry?.localLlm;
  const cacheWarn = llm?.online && llm.conversationCacheMib === 0;

  return (
    <footer
      aria-label="Live workstation dispatch deck"
      className="flex h-11 sm:h-9 shrink-0 items-center justify-between gap-4 overflow-x-auto border-t border-[#2F2B27] bg-[#1B1917] px-3 font-mono text-[11.5px] text-[#A69D91] tabular-nums"
    >
      <div className="flex shrink-0 items-center gap-4">
        <span className="flex items-center gap-1.5">
          {wsConnected ? (
            <Wifi className="h-3.5 w-3.5 text-[#5EA87E]" />
          ) : (
            <WifiOff className="h-3.5 w-3.5 text-[#DF5B4E]" />
          )}
          <span className={wsConnected ? 'text-[#EDE8DF]' : 'text-[#DF5B4E]'}>
            {wsConnected ? 'Stream synced' : 'Reconnecting'}
          </span>
        </span>

        {llm?.configured && (
          <button
            type="button"
            onClick={() => setSection('cell')}
            className="flex min-h-[44px] sm:min-h-0 items-center gap-2 rounded px-1.5 py-0.5 hover:bg-[#24211E] hover:text-[#EDE8DF]"
            title="Inspect local LLM metrics"
          >
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                llm.online ? (cacheWarn ? 'bg-[#E5B54A]' : 'bg-[#5EA87E]') : 'bg-[#DF5B4E]'
              )}
            />
            <span className="text-[#EDE8DF]">{llm.model || llm.provider}</span>
            {llm.online ? (
              <>
                {llm.tokPerSec !== null && <span>{llm.tokPerSec} tok/s</span>}
                <span>
                  slots {llm.slotsActive}/{llm.slotsTotal}
                </span>
                {llm.vramFreeMib !== null && <span>VRAM free {llm.vramFreeMib} MiB</span>}
                {llm.conversationCacheMib !== null && (
                  <span className={cacheWarn ? 'text-[#E5B54A]' : undefined}>
                    cache {llm.conversationCacheMib} MiB
                  </span>
                )}
              </>
            ) : (
              <span className="text-[#DF5B4E]">offline</span>
            )}
          </button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-4">
        <button
          type="button"
          onClick={() => setSection('topics')}
          className="flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-[#24211E] hover:text-[#EDE8DF]"
        >
          <Radio className={cn('h-3.5 w-3.5', (telemetry?.activeRuns ?? 0) > 0 ? 'text-[#E8751A]' : 'text-[#A69D91]')} />
          <span>agents {telemetry?.activeRuns ?? 0}</span>
        </button>

        <button
          type="button"
          onClick={() => setSection('services')}
          className="flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-[#24211E] hover:text-[#EDE8DF]"
        >
          <Server
            className={cn(
              'h-3.5 w-3.5',
              (telemetry?.servicesFailed ?? 0) > 0 ? 'text-[#DF5B4E]' : 'text-[#5EA87E]'
            )}
          />
          <span>
            services {telemetry?.servicesActive ?? 0}/{telemetry?.servicesTotal ?? 0}
          </span>
        </button>

        {telemetry && (
          <button
            type="button"
            onClick={() => setSection('projects')}
            className="hidden items-center gap-3 rounded px-1.5 py-0.5 hover:bg-[#24211E] hover:text-[#EDE8DF] sm:flex"
          >
            <span className="flex items-center gap-1">
              <Cpu className="h-3.5 w-3.5" />
              load {telemetry.loadAvg1m}
            </span>
            <span>
              RAM {telemetry.memUsedGib}/{telemetry.memTotalGib}G
            </span>
            <span className="flex items-center gap-1">
              <HardDrive className="h-3.5 w-3.5" />
              disk {telemetry.diskUsedPct}%
            </span>
          </button>
        )}
      </div>
    </footer>
  );
}
