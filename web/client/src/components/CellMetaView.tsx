import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Cpu, KeyRound, Lock, Monitor, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useHubStore } from '@/store/useHubStore';

interface CellMetaViewProps {
  hasPin: boolean;
  onPinChanged: () => void;
}

export function CellMetaView({ hasPin, onPinChanged }: CellMetaViewProps) {
  const qc = useQueryClient();
  const telemetry = useHubStore((s) => s.telemetry);
  const [pinDraft, setPinDraft] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const metaQuery = useQuery({
    queryKey: ['cell-meta'],
    queryFn: () => api.getCellMeta(false),
    staleTime: 30_000,
  });

  const armMut = useMutation({
    mutationFn: (enabled: boolean) => api.toggleArm(enabled),
    onSuccess: (res) => {
      setNotice(res.message);
      void qc.invalidateQueries({ queryKey: ['cell-meta'] });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const setPinMut = useMutation({
    mutationFn: (pin: string) => api.setPin(pin),
    onSuccess: () => {
      setPinDraft('');
      setNotice('Local console PIN enabled.');
      onPinChanged();
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const clearPinMut = useMutation({
    mutationFn: () => api.clearPin(),
    onSuccess: () => {
      setNotice('Local console PIN removed.');
      onPinChanged();
    },
  });

  const meta = metaQuery.data;
  const llm = telemetry?.localLlm;

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2F2B27] bg-[#1B1917] px-5 py-3.5">
        <div>
          <h1 className="text-[20px] font-semibold text-[#EDE8DF]">Cell & Local Inference</h1>
          <p className="text-[13px] text-[#A69D91]">
            {meta?.version || 'cell'} · Blueprints, live local LLM metrics, account quota, vault names, and console lock.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void api.getCellMeta(true).then(() => qc.invalidateQueries({ queryKey: ['cell-meta'] }))}
          className="flex min-h-[38px] items-center gap-1.5 rounded border border-[#2F2B27] bg-[#24211E] px-3 text-[13px] text-[#EDE8DF] hover:border-[#E8751A]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh quota</span>
        </button>
      </header>

      <div className="flex-1 space-y-6 overflow-y-auto p-5">
        {notice && (
          <div className="rounded border border-[#2F2B27] bg-[#1B1917] px-3.5 py-2 text-[13px] text-[#EDE8DF]">
            {notice}
          </div>
        )}

        {/* Local LLM / Strata Live Panel */}
        {llm?.configured && (
          <div className="rounded border border-[#2F2B27] bg-[#1B1917] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[15px] font-semibold text-[#EDE8DF]">
                <Cpu className="h-4 w-4 text-[#E8751A]" />
                <span>Local LLM Telemetry ({llm.model || llm.provider})</span>
              </h2>
              <span
                className={cn(
                  'rounded px-2 py-0.5 font-mono text-[11.5px]',
                  llm.online ? 'bg-[#5EA87E]/15 text-[#5EA87E]' : 'bg-[#DF5B4E]/20 text-[#DF5B4E]'
                )}
              >
                {llm.online ? `online${llm.engine ? ` · engine ${llm.engine}` : ''}` : 'offline'}
              </span>
            </div>

            {llm.online ? (
              <div className="mt-3 grid grid-cols-2 gap-3 font-mono text-[12.5px] sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded border border-[#2F2B27] bg-[#121110] p-2.5">
                  <div className="text-[11px] text-[#A69D91]">Context</div>
                  <div className="mt-0.5 text-[#EDE8DF]">{llm.nCtx ? `${Math.round(llm.nCtx / 1024)}k` : '—'}</div>
                </div>
                <div className="rounded border border-[#2F2B27] bg-[#121110] p-2.5">
                  <div className="text-[11px] text-[#A69D91]">Speed</div>
                  <div className="mt-0.5 text-[#EDE8DF]">{llm.tokPerSec !== null ? `${llm.tokPerSec} tok/s` : '—'}</div>
                </div>
                <div className="rounded border border-[#2F2B27] bg-[#121110] p-2.5">
                  <div className="text-[11px] text-[#A69D91]">VRAM Free / KV</div>
                  <div className="mt-0.5 text-[#EDE8DF]">
                    {llm.vramFreeMib ?? '—'} / {llm.kvResidentMib ?? '—'} MiB
                  </div>
                </div>
                <div className="rounded border border-[#2F2B27] bg-[#121110] p-2.5">
                  <div className="text-[11px] text-[#A69D91]">Host RAM</div>
                  <div className="mt-0.5 text-[#EDE8DF]">
                    {llm.ramUsedGib !== null && llm.ramTotalGib !== null
                      ? `${llm.ramUsedGib}/${llm.ramTotalGib}G`
                      : '—'}
                  </div>
                </div>
                <div className="rounded border border-[#2F2B27] bg-[#121110] p-2.5">
                  <div className="text-[11px] text-[#A69D91]">Conv Cache</div>
                  <div
                    className={cn(
                      'mt-0.5',
                      llm.conversationCacheMib === 0 ? 'text-[#E5B54A]' : 'text-[#5EA87E]'
                    )}
                  >
                    {llm.conversationCacheMib !== null ? `${llm.conversationCacheMib} MiB` : '—'}
                  </div>
                </div>
                <div className="rounded border border-[#2F2B27] bg-[#121110] p-2.5">
                  <div className="text-[11px] text-[#A69D91]">Control Vector</div>
                  <div className="mt-0.5 truncate text-[#EDE8DF]">{llm.cvecActive || 'none'}</div>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-[13px] text-[#A69D91]">{llm.error ?? 'Local LLM server is not responding.'}</p>
            )}
          </div>
        )}

        {/* Blueprints + Quota */}
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded border border-[#2F2B27] bg-[#1B1917] p-4">
            <h2 className="mb-3 text-[15px] font-semibold text-[#EDE8DF]">Configured Blueprints</h2>
            <div className="space-y-2">
              {(meta?.blueprints ?? []).map((bp) => (
                <div
                  key={bp.name}
                  className="flex items-center justify-between rounded border border-[#2F2B27] bg-[#121110] px-3 py-2 text-[13px]"
                >
                  <div>
                    <span className="font-mono font-semibold text-[#EDE8DF]">{bp.name}</span>
                    <span className="ml-2 font-mono text-[11.5px] text-[#A69D91]">
                      {bp.runtime} {bp.model ? `· ${bp.model}` : ''}
                    </span>
                  </div>
                  <span
                    className={cn(
                      'font-mono text-[11.5px]',
                      bp.isLocal || bp.installed ? 'text-[#5EA87E]' : 'text-[#A69D91]'
                    )}
                  >
                    {bp.isLocal ? 'local $0' : bp.installed ? 'ready' : 'not installed'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded border border-[#2F2B27] bg-[#1B1917] p-4">
            <h2 className="mb-3 text-[15px] font-semibold text-[#EDE8DF]">Antigravity Account Quota</h2>
            <pre className="max-h-56 overflow-auto rounded border border-[#2F2B27] bg-[#121110] p-3 font-mono text-[12px] text-[#EDE8DF]">
              {metaQuery.isLoading ? 'Checking quota…' : meta?.quotaText || 'No quota output available.'}
            </pre>
          </div>
        </div>

        {/* Security & Desktop Controls */}
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded border border-[#2F2B27] bg-[#1B1917] p-4">
            <h2 className="mb-2 flex items-center gap-2 text-[15px] font-semibold text-[#EDE8DF]">
              <Lock className="h-4 w-4 text-[#E8751A]" />
              <span>Local Console PIN</span>
            </h2>
            <p className="mb-3 text-[13px] text-[#A69D91]">
              Console is strictly bound to 127.0.0.1 with an HttpOnly session cookie. Optionally add a PIN lock button for extra privacy.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (pinDraft.trim().length >= 4) setPinMut.mutate(pinDraft.trim());
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="password"
                minLength={4}
                maxLength={32}
                value={pinDraft}
                onChange={(e) => setPinDraft(e.target.value)}
                placeholder={hasPin ? 'Set new PIN (4+ chars)' : 'Choose PIN (4+ chars)'}
                aria-label="Console PIN"
                className="min-h-[38px] flex-1 rounded border border-[#2F2B27] bg-[#24211E] px-3 text-[13.5px] text-[#EDE8DF]"
              />
              <button
                type="submit"
                disabled={pinDraft.trim().length < 4 || setPinMut.isPending}
                className="min-h-[38px] rounded bg-[#E8751A] px-3.5 text-[13px] font-semibold text-[#121110] disabled:opacity-45"
              >
                {hasPin ? 'Update PIN' : 'Enable PIN'}
              </button>
              {hasPin && (
                <button
                  type="button"
                  onClick={() => clearPinMut.mutate()}
                  className="min-h-[38px] rounded border border-[#2F2B27] bg-[#24211E] px-3 text-[13px] text-[#DF5B4E]"
                >
                  Remove
                </button>
              )}
            </form>
          </div>

          <div className="rounded border border-[#2F2B27] bg-[#1B1917] p-4">
            <h2 className="mb-2 flex items-center gap-2 text-[15px] font-semibold text-[#EDE8DF]">
              <Monitor className="h-4 w-4 text-[#E8751A]" />
              <span>
                Desktop Arm (<code className="font-mono text-[13px] text-[#A69D91]">cell arm</code>)
              </span>
            </h2>
            <p className="mb-3 text-[13px] text-[#A69D91]">
              Allow or block agents from seeing and interacting with the VM desktop and browser.
            </p>
            <button
              type="button"
              disabled={armMut.isPending || !meta}
              onClick={() => meta && armMut.mutate(!meta.armEnabled)}
              className={cn(
                'min-h-[38px] rounded border px-4 text-[13.5px] font-medium',
                meta?.armEnabled
                  ? 'border-[#5EA87E] bg-[#5EA87E]/15 text-[#EDE8DF]'
                  : 'border-[#2F2B27] bg-[#24211E] text-[#A69D91]'
              )}
            >
              {meta?.armEnabled ? 'Desktop arm is ON — click to disable' : 'Desktop arm is OFF — click to enable'}
            </button>
          </div>
        </div>

        {/* Vault (masked names only) + Learned Rules */}
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded border border-[#2F2B27] bg-[#1B1917] p-4">
            <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-[#EDE8DF]">
              <KeyRound className="h-4 w-4 text-[#E8751A]" />
              <span>Vault Keys ({meta?.vaultKeys.length ?? 0})</span>
            </h2>
            <p className="mb-2 text-[12px] text-[#A69D91]">
              Secret values are never sent to the browser. Add or use keys in a terminal with{' '}
              <code className="font-mono text-[#EDE8DF]">cell vault</code>.
            </p>
            <div className="max-h-52 space-y-1.5 overflow-y-auto">
              {(meta?.vaultKeys ?? []).map((k) => (
                <div
                  key={k.name}
                  className="flex items-center justify-between rounded border border-[#2F2B27] bg-[#121110] px-3 py-1.5 font-mono text-[12px]"
                >
                  <span className="text-[#EDE8DF]">{k.name}</span>
                  <span className="text-[#A69D91]">{k.env || k.masked}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded border border-[#2F2B27] bg-[#1B1917] p-4">
            <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-[#EDE8DF]">
              <BookOpen className="h-4 w-4 text-[#E8751A]" />
              <span>Learned Rules ({meta?.learnedRules.length ?? 0})</span>
            </h2>
            <div className="max-h-52 space-y-1.5 overflow-y-auto text-[12.5px]">
              {(meta?.learnedRules ?? []).map((r) => (
                <div key={r.n} className="rounded border border-[#2F2B27] bg-[#121110] px-3 py-2 text-[#EDE8DF]">
                  <span className="mr-1.5 font-mono text-[11px] text-[#E8751A]">#{r.n}</span>
                  {r.text}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
