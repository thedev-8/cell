import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Square,
  Terminal,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { cn, formatTimeShort } from '@/lib/utils';
import { useHubStore } from '@/store/useHubStore';
import type { BlueprintInfo, MessageRecord, ToolEvent, TopicRecord } from '@/types/hub';

interface ChatThreadProps {
  topic: TopicRecord;
  messages: MessageRecord[];
  blueprints: BlueprintInfo[];
  sending: boolean;
  error: string | null;
  onSend: (payload: { text: string; blueprint: string; effort: string }) => void;
  onStop: () => void;
  onNewSession: () => void;
  onChangeBlueprint: (blueprint: string) => void;
  onChangeEffort: (effort: string) => void;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface WindowWithSpeech extends Window {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
}

function ToolTraceList({ tools }: { tools: ToolEvent[] }) {
  const [expanded, setExpanded] = useState(false);
  if (tools.length === 0) return null;

  const runningCount = tools.filter((t) => t.status === 'running').length;
  const errorCount = tools.filter((t) => t.status === 'error').length;

  return (
    <div className="mb-2 rounded border border-[#2F2B27] bg-[#1B1917]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex min-h-[34px] w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left font-mono text-[12px] text-[#A69D91] hover:text-[#EDE8DF]"
      >
        <span className="flex items-center gap-2">
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <Terminal className="h-3.5 w-3.5 text-[#E8751A]" />
          <span>
            {tools.length} tool step{tools.length === 1 ? '' : 's'}
            {runningCount > 0 ? ` (${runningCount} running)` : ''}
            {errorCount > 0 ? ` (${errorCount} failed)` : ''}
          </span>
        </span>
        <span className="truncate text-[11px] text-[#A69D91]">
          {tools[tools.length - 1]?.name}
        </span>
      </button>

      {expanded && (
        <div className="space-y-1 border-t border-[#2F2B27] px-2.5 py-2 font-mono text-[11.5px]">
          {tools.map((t) => (
            <div key={t.id} className="flex items-start gap-2 text-[#A69D91]">
              {t.status === 'error' ? (
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#DF5B4E]" />
              ) : t.status === 'done' ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#5EA87E]" />
              ) : (
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#E8751A]" />
              )}
              <span className="shrink-0 font-medium text-[#EDE8DF]">{t.name}</span>
              {t.inputSummary && <span className="min-w-0 break-all text-[#A69D91]">{t.inputSummary}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ChatThread({
  topic,
  messages,
  blueprints,
  sending,
  error,
  onSend,
  onStop,
  onNewSession,
  onChangeBlueprint,
  onChangeEffort,
}: ChatThreadProps) {
  const [draft, setDraft] = useState('');
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const live = useHubStore((s) => s.liveByTopic[topic.id]);
  const readAloud = useHubStore((s) => s.readAloud);
  const setReadAloud = useHubStore((s) => s.setReadAloud);

  const isRunning = Boolean(topic.running || live);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, live?.fullText, live?.tools.length]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const toggleVoiceInput = () => {
    const w: WindowWithSpeech = window;
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (ev) => {
      const parts: string[] = [];
      for (let i = 0; i < ev.results.length; i++) {
        const chunk = ev.results[i]?.[0]?.transcript;
        if (chunk) parts.push(chunk);
      }
      const spoken = parts.join(' ').trim();
      if (spoken) {
        setDraft((prev) => (prev ? `${prev} ${spoken}` : spoken));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || sending) return;
    onSend({ text: clean, blueprint: topic.blueprint, effort: topic.effort || 'high' });
    setDraft('');
  };

  const speechSupported =
    typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2F2B27] bg-[#1B1917] px-4 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[12.5px] text-[#A69D91]">
            <span>Agent</span>
            <select
              aria-label="Select agent blueprint"
              value={topic.blueprint}
              onChange={(e) => onChangeBlueprint(e.target.value)}
              disabled={isRunning}
              className="min-h-[44px] sm:min-h-[34px] rounded border border-[#2F2B27] bg-[#24211E] px-2 font-mono text-[12.5px] text-[#EDE8DF] disabled:opacity-50"
            >
              {blueprints.map((bp) => (
                <option key={bp.name} value={bp.name}>
                  {bp.name} ({bp.isLocal ? 'local $0' : bp.runtime})
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-[12.5px] text-[#A69D91]">
            <span>Effort</span>
            <select
              aria-label="Select reasoning effort"
              value={topic.effort || 'high'}
              onChange={(e) => onChangeEffort(e.target.value)}
              disabled={isRunning}
              className="min-h-[44px] sm:min-h-[34px] rounded border border-[#2F2B27] bg-[#24211E] px-2 font-mono text-[12.5px] text-[#EDE8DF] disabled:opacity-50"
            >
              <option value="low">low</option>
              <option value="medium">medium</option>
              <option value="high">high</option>
              <option value="xhigh">xhigh</option>
            </select>
          </label>

          {topic.sessionId && (
            <span className="hidden rounded border border-[#2F2B27] bg-[#121110] px-2 py-1 font-mono text-[11px] text-[#A69D91] sm:inline-block">
              session {topic.sessionId.slice(0, 8)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setReadAloud(!readAloud)}
            className={cn(
              'flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded border px-2.5 text-[12.5px] transition-colors sm:min-h-[34px] sm:min-w-0',
              readAloud
                ? 'border-[#E8751A] bg-[#E8751A]/15 text-[#EDE8DF]'
                : 'border-[#2F2B27] bg-[#24211E] text-[#A69D91] hover:text-[#EDE8DF]'
            )}
            aria-label={readAloud ? 'Disable read aloud' : 'Enable read aloud'}
            title="Read finished replies aloud"
          >
            {readAloud ? <Volume2 className="h-3.5 w-3.5 text-[#E8751A]" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">Voice out</span>
          </button>

          <button
            type="button"
            onClick={onNewSession}
            disabled={isRunning}
            className="flex min-h-[44px] sm:min-h-[34px] items-center gap-1.5 rounded border border-[#2F2B27] bg-[#24211E] px-2.5 text-[12.5px] text-[#A69D91] hover:border-[#A69D91] hover:text-[#EDE8DF] disabled:opacity-50"
            title="Start a fresh agent conversation context"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>New session</span>
          </button>
        </div>
      </div>

      {/* Message Feed */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && !live ? (
          <div className="mx-auto max-w-2xl rounded border border-[#2F2B27] bg-[#1B1917] p-5">
            <h1 className="text-[17px] font-semibold text-[#EDE8DF]">
              {topic.isMainBoss ? 'Main Command Agent' : topic.title}
            </h1>
            <p className="mt-1 text-[14px] text-[#A69D91]">
              {topic.isMainBoss
                ? 'Direct one chief agent across your projects, running services, and local models. Switch between agy, Claude (max), and local Qwen4 ($0) above at any time.'
                : `Working directory: ${topic.projectPath}. Messages here run directly inside this folder with its own memory and blueprint.`}
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === 'system') {
              return (
                <div key={msg.id} className="flex items-center gap-3 text-[12px] text-[#A69D91]">
                  <span className="h-px flex-1 bg-[#2F2B27]" />
                  <span>{msg.content}</span>
                  <span className="h-px flex-1 bg-[#2F2B27]" />
                </div>
              );
            }

            const isUser = msg.role === 'user';
            return (
              <article
                key={msg.id}
                className={cn(
                  'mx-auto max-w-3xl rounded border p-3.5',
                  isUser
                    ? 'border-[#2F2B27] bg-[#24211E]'
                    : 'border-[#2F2B27]/80 bg-[#1B1917]'
                )}
              >
                <header className="mb-2 flex items-center justify-between gap-2 text-[12px] text-[#A69D91]">
                  <span className="flex items-center gap-2 font-medium text-[#EDE8DF]">
                    <span
                      className={cn(
                        'h-2 w-2 rounded-full',
                        isUser ? 'bg-[#A69D91]' : 'bg-[#E8751A]'
                      )}
                    />
                    {isUser ? 'You' : msg.blueprint || topic.blueprint}
                    {!isUser && msg.model && (
                      <span className="font-mono text-[11px] font-normal text-[#A69D91]">
                        {msg.model}
                      </span>
                    )}
                  </span>
                  <time className="font-mono text-[11px] tabular-nums">{formatTimeShort(msg.createdAt)}</time>
                </header>

                {!isUser && msg.toolEvents.length > 0 && <ToolTraceList tools={msg.toolEvents} />}

                <div className="whitespace-pre-wrap break-words text-[14.5px] leading-relaxed text-[#EDE8DF]">
                  {msg.content}
                </div>
              </article>
            );
          })
        )}

        {/* Active streaming reply */}
        {live && (
          <article className="mx-auto max-w-3xl rounded border border-[#E8751A]/60 bg-[#1B1917] p-3.5">
            <header className="mb-2 flex items-center justify-between gap-2 text-[12px]">
              <span className="flex items-center gap-2 font-medium text-[#E8751A]">
                <span className="h-2 w-2 rounded-full bg-[#E8751A]" />
                {topic.blueprint} — {live.phase}
              </span>
              <span className="font-mono text-[11px] text-[#A69D91]">live stream</span>
            </header>
            {live.tools.length > 0 && <ToolTraceList tools={live.tools} />}
            {live.fullText ? (
              <div className="whitespace-pre-wrap break-words text-[14.5px] leading-relaxed text-[#EDE8DF]">
                {live.fullText}
              </div>
            ) : (
              <p className="font-mono text-[12.5px] text-[#A69D91]">
                Waiting for agent output…
              </p>
            )}
          </article>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Error banner */}
      {error && (
        <div
          role="alert"
          className="mx-4 mb-2 rounded border border-[#DF5B4E]/60 bg-[#DF5B4E]/10 px-3 py-2 text-[13px] text-[#EDE8DF]"
        >
          {error}
        </div>
      )}

      {/* Persistent Command Composer */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-[#2F2B27] bg-[#1B1917] px-4 py-3"
      >
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <div className="relative flex-1">
            <label htmlFor="command-composer" className="sr-only">
              {isRunning ? 'Steer active agent' : 'Send command to agent'}
            </label>
            <textarea
              id="command-composer"
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
              placeholder={
                isRunning
                  ? 'Steer this agent mid-turn (sent immediately to agy or queued for next step)…'
                  : `Command ${topic.blueprint} in ${topic.projectPath}… (Enter to send, Shift+Enter for newline)`
              }
              className="w-full resize-none rounded border border-[#2F2B27] bg-[#24211E] px-3 py-2 text-[14.5px] text-[#EDE8DF] placeholder:text-[#A69D91]/70 focus:border-[#E8751A] focus:outline-none"
            />
          </div>

          {speechSupported && (
            <button
              type="button"
              onClick={toggleVoiceInput}
              className={cn(
                'flex h-11 w-11 shrink-0 items-center justify-center rounded border transition-colors',
                listening
                  ? 'border-[#E8751A] bg-[#E8751A] text-[#121110]'
                  : 'border-[#2F2B27] bg-[#24211E] text-[#A69D91] hover:text-[#EDE8DF]'
              )}
              aria-label={listening ? 'Stop voice dictation' : 'Start voice dictation'}
              title="Voice dictation"
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          )}

          {isRunning && (
            <button
              type="button"
              onClick={onStop}
              className="flex h-11 shrink-0 items-center gap-1.5 rounded border border-[#DF5B4E] bg-[#DF5B4E]/15 px-3 text-[13.5px] font-medium text-[#EDE8DF] hover:bg-[#DF5B4E]/30"
              aria-label="Stop running agent"
            >
              <Square className="h-3.5 w-3.5 fill-current text-[#DF5B4E]" />
              <span>Stop</span>
            </button>
          )}

          <button
            type="submit"
            disabled={!draft.trim() || sending}
            className="flex h-11 shrink-0 items-center gap-1.5 rounded bg-[#E8751A] px-4 text-[13.5px] font-semibold text-[#121110] hover:bg-[#D46611] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send className="h-4 w-4" />
            <span>{isRunning ? 'Steer' : 'Send'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
