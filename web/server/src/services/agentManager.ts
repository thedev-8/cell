import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { env } from '../config/env.js';
import type { HubDatabase } from '../db/database.js';
import type { HubWsEvent, RunRecord, ToolEvent, TopicRecord } from '../types/hub.js';
import { ConflictError, NotFoundError, ValidationError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { cleanSubprocessEnv, type CellBridge } from './cellBridge.js';
import type { TelemetryService } from './telemetry.js';

type Json = Record<string, unknown>;

function asObj(v: unknown): Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : {};
}

function asStr(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function summarizeToolInput(input: Json): string {
  const keys = Object.keys(input);
  if (keys.length === 0) return '';
  const prioritized = ['CommandLine', 'command', 'Path', 'file_path', 'path', 'query', 'Pattern', 'Role'];
  for (const k of prioritized) {
    if (typeof input[k] === 'string' && input[k]) {
      return `${k}: ${String(input[k]).slice(0, 120)}`;
    }
  }
  const firstKey = keys[0];
  if (!firstKey) return '';
  const val = input[firstKey];
  const str = typeof val === 'string' ? val : JSON.stringify(val ?? '');
  return `${firstKey}: ${str.slice(0, 120)}`;
}

interface ActiveRunState {
  runId: string;
  topicId: string;
  blueprint: string;
  runtime: string;
  model: string;
  proc: ChildProcessWithoutNullStreams;
  startedAtMs: number;
  sessionId: string | null;
  buffer: string;
  stderrTail: string;
  stepText: Map<string, string>;
  fullText: string;
  tools: ToolEvent[];
  toolById: Map<string, ToolEvent>;
  finished: boolean;
  interrupted: boolean;
  pendingSteer: string[];
}

export class AgentManager {
  private activeRuns = new Map<string, ActiveRunState>(); // keyed by topicId
  private listeners = new Set<(event: HubWsEvent) => void>();
  private schedulerTimer: NodeJS.Timeout | null = null;
  private telemetryTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: HubDatabase,
    private readonly bridge: CellBridge,
    private readonly telemetry: TelemetryService
  ) {
    this.telemetry.setActiveRunCountProvider(() => this.activeRuns.size);
  }

  public subscribe(listener: (event: HubWsEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: HubWsEvent): void {
    for (const fn of this.listeners) {
      try {
        fn(event);
      } catch (err) {
        logger.error({ err }, 'Hub WS subscriber failed');
      }
    }
  }

  public startBackgroundLoops(): void {
    if (!this.schedulerTimer) {
      this.schedulerTimer = setInterval(() => {
        void this.tickSchedules();
      }, 30_000);
      this.schedulerTimer.unref();
    }
    if (!this.telemetryTimer) {
      this.telemetryTimer = setInterval(() => {
        void this.broadcastTelemetry();
      }, 6_000);
      this.telemetryTimer.unref();
    }
  }

  public stopAll(): void {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.telemetryTimer) {
      clearInterval(this.telemetryTimer);
      this.telemetryTimer = null;
    }
    for (const state of this.activeRuns.values()) {
      try {
        state.proc.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    this.activeRuns.clear();
  }

  public isTopicRunning(topicId: string): boolean {
    return this.activeRuns.has(topicId);
  }

  public getActiveRunSnapshot(topicId: string): {
    runId: string;
    fullText: string;
    tools: ToolEvent[];
    blueprint: string;
    model: string;
    startedAtMs: number;
  } | null {
    const s = this.activeRuns.get(topicId);
    if (!s) return null;
    return {
      runId: s.runId,
      fullText: s.fullText,
      tools: s.tools,
      blueprint: s.blueprint,
      model: s.model,
      startedAtMs: s.startedAtMs,
    };
  }

  public async broadcastTelemetry(): Promise<void> {
    if (this.listeners.size === 0) return;
    try {
      const snap = await this.telemetry.getTelemetry();
      this.emit({ type: 'telemetry', data: snap });
    } catch {
      // non-fatal
    }
  }

  private async buildBossContextHeader(topic: TopicRecord): Promise<string> {
    if (!topic.isMainBoss || topic.sessionId) return '';
    const topics = this.db.listTopics().filter((t) => !t.isMainBoss).slice(0, 12);
    const openInbox = this.db.listInbox({ status: 'open', limit: 8 });
    const services = (await this.telemetry.listUserServices()).filter((s) => !s.isDesktopInfra);
    const activeCount = services.filter((s) => s.active === 'active').length;
    const failedUnits = services.filter((s) => s.active === 'failed').map((s) => s.unit);

    const lines = [
      '[Cell Command — Main Boss Context]',
      `Workspace root: ${this.bridge.getWorkRoot()}`,
      `Open topics (${topics.length}): ${topics.map((t) => `${t.title} [${t.blueprint}, ${t.projectPath}]`).join('; ') || 'none yet'}`,
      `Open inbox items (${openInbox.length}): ${openInbox.map((i) => i.title).join('; ') || 'none'}`,
      `User systemd services: ${activeCount}/${services.length} active${failedUnits.length ? ` (FAILED: ${failedUnits.join(', ')})` : ''}`,
      'You are the user\'s main workstation coordinator. Inspect projects, run commands, or manage services cleanly and concisely.',
      '---',
    ];
    return `${lines.join('\n')}\n\n`;
  }

  /**
   * Send a user message to a Topic. If an agent is already running on that topic:
   * - Antigravity stream-json processes accept live mid-turn steering on stdin.
   * - Otherwise the steer prompt is queued and immediately executed when the current turn ends.
   */
  public async dispatchMessage(
    topicId: string,
    text: string,
    opts?: { blueprint?: string; model?: string; effort?: string; sourceLabel?: string }
  ): Promise<{ run: RunRecord; steered: boolean }> {
    const cleanText = text.trim();
    if (!cleanText) throw new ValidationError('Message text cannot be empty');

    const topic = this.db.getTopic(topicId);
    if (!topic) throw new NotFoundError(`Topic "${topicId}" not found`);

    // Check if already running -> steer live!
    const existing = this.activeRuns.get(topicId);
    if (existing && !existing.finished) {
      const userMsg = this.db.appendMessage({
        topicId,
        role: 'user',
        content: cleanText,
        blueprint: existing.blueprint,
        model: existing.model,
        runId: existing.runId,
      });
      const currentRun = this.db.getRun(existing.runId);
      if (existing.runtime === 'antigravity' && existing.proc.stdin.writable && !existing.proc.stdin.destroyed) {
        const payload = { event: 'user', message: { content: cleanText } };
        existing.proc.stdin.write(`${JSON.stringify(payload)}\n`);
        this.emit({ type: 'run_status', data: { topicId, runId: existing.runId, phase: 'Steered mid-turn' } });
      } else {
        existing.pendingSteer.push(cleanText);
        this.emit({ type: 'run_status', data: { topicId, runId: existing.runId, phase: 'Follow-up queued' } });
      }
      if (currentRun) {
        this.emit({ type: 'run_started', data: { topicId, run: currentRun, userMessage: userMsg } });
        return { run: currentRun, steered: true };
      }
    }

    const blueprint = opts?.blueprint?.trim() || topic.blueprint;
    const model = opts?.model !== undefined ? opts.model.trim() : topic.model;
    const effort = opts?.effort?.trim() || topic.effort || 'high';

    if (blueprint !== topic.blueprint || model !== topic.model || effort !== topic.effort) {
      this.db.updateTopic(topicId, {
        blueprint,
        model,
        effort,
        // Changing runtime invalidates the previous runtime's sessionId cleanly
        sessionId: blueprint !== topic.blueprint ? null : topic.sessionId,
      });
    }

    const freshTopic = this.db.getTopic(topicId)!;
    const bpInfo = this.bridge.listBlueprints().find((b) => b.name === blueprint);
    const runtime = bpInfo?.runtime ?? (blueprint === 'agy' ? 'antigravity' : 'claude');
    const cwd = fs.existsSync(freshTopic.projectPath) ? freshTopic.projectPath : this.bridge.getWorkRoot();

    const runId = crypto.randomBytes(6).toString('hex');
    const userMessage = this.db.appendMessage({
      topicId,
      role: 'user',
      content: opts?.sourceLabel ? `[${opts.sourceLabel}] ${cleanText}` : cleanText,
      blueprint,
      model,
      runId,
    });

    const run = this.db.createRun({
      id: runId,
      topicId,
      blueprint,
      runtime,
      model: model || bpInfo?.model || '',
      cwd,
      prompt: cleanText,
      sessionId: freshTopic.sessionId,
    });

    const prefix = await this.buildBossContextHeader(freshTopic);
    const fullPrompt = prefix + cleanText;

    const proc = this.spawnAgentProcess({
      blueprint,
      runtime,
      model,
      effort,
      cwd,
      sessionId: freshTopic.sessionId,
      prompt: fullPrompt,
    });

    const state: ActiveRunState = {
      runId,
      topicId,
      blueprint,
      runtime,
      model: run.model,
      proc,
      startedAtMs: Date.now(),
      sessionId: freshTopic.sessionId,
      buffer: '',
      stderrTail: '',
      stepText: new Map(),
      fullText: '',
      tools: [],
      toolById: new Map(),
      finished: false,
      interrupted: false,
      pendingSteer: [],
    };
    this.activeRuns.set(topicId, state);

    this.emit({ type: 'run_started', data: { topicId, run, userMessage } });
    this.emit({ type: 'run_status', data: { topicId, runId, phase: 'Starting agent…' } });
    void this.broadcastTelemetry();

    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk: string) => this.handleStdout(state, chunk));
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (chunk: string) => {
      state.stderrTail = (state.stderrTail + chunk).slice(-3000);
    });
    proc.stdin.on('error', () => undefined);

    proc.on('error', (err) => {
      state.stderrTail = `${state.stderrTail}\n${err.message}`.trim();
      this.finalizeRun(state, null, err.message);
    });

    proc.on('close', (code) => {
      this.finalizeRun(state, code);
    });

    // For Antigravity stream-json, send the user turn via NDJSON stdin and keep stdin open for mid-turn steering
    if (runtime === 'antigravity') {
      const msg = { event: 'user', message: { content: fullPrompt } };
      proc.stdin.write(`${JSON.stringify(msg)}\n`);
    } else {
      // Claude/local print stream-json accepts prompt via argument; close stdin cleanly
      proc.stdin.end();
    }

    return { run, steered: false };
  }

  private spawnAgentProcess(opts: {
    blueprint: string;
    runtime: string;
    model: string;
    effort: string;
    cwd: string;
    sessionId: string | null;
    prompt: string;
  }): ChildProcessWithoutNullStreams {
    const cellExists = fs.existsSync(env.CELL_BIN);

    if (opts.runtime === 'antigravity') {
      const agyArgs = ['--input-format', 'stream-json', '--output-format', 'stream-json'];
      if (opts.sessionId) agyArgs.push('--resume', opts.sessionId);
      if (opts.model) agyArgs.push('--model', opts.model);
      if (opts.effort) agyArgs.push('--effort', opts.effort);

      const bin = cellExists ? env.CELL_BIN : env.AGY_BIN;
      const args = cellExists ? ['run', opts.blueprint, '--', ...agyArgs] : ['--mode', 'auto', ...agyArgs];
      return spawn(bin, args, {
        cwd: opts.cwd,
        env: cleanSubprocessEnv(),
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    }

    // Claude / local Qwen4 blueprint via `cell run <blueprint> -- -p ... --output-format stream-json --verbose`
    const claudeArgs = [
      '-p',
      opts.prompt,
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
    ];
    if (opts.sessionId) claudeArgs.push('--resume', opts.sessionId);
    if (opts.model) claudeArgs.push('--model', opts.model);

    const bin = cellExists ? env.CELL_BIN : env.CLAUDE_BIN;
    const args = cellExists ? ['run', opts.blueprint, '--', ...claudeArgs] : claudeArgs;
    return spawn(bin, args, {
      cwd: opts.cwd,
      env: cleanSubprocessEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  }

  public stopRun(topicId: string): boolean {
    const state = this.activeRuns.get(topicId);
    if (!state || state.finished) return false;
    state.interrupted = true;
    this.emit({ type: 'run_status', data: { topicId, runId: state.runId, phase: 'Stopping…' } });
    try {
      state.proc.kill('SIGINT');
    } catch {
      // already gone
    }
    const force = setTimeout(() => {
      if (!state.finished) {
        try {
          state.proc.kill('SIGTERM');
        } catch {
          // gone
        }
      }
    }, 4500);
    force.unref();
    return true;
  }

  public async retryRun(runId: string): Promise<{ run: RunRecord; steered: boolean }> {
    const prev = this.db.getRun(runId);
    if (!prev) throw new NotFoundError(`Run "${runId}" not found`);
    if (this.activeRuns.has(prev.topicId)) {
      throw new ConflictError('A run is already active on this topic');
    }
    return this.dispatchMessage(prev.topicId, prev.prompt, {
      blueprint: prev.blueprint,
      model: prev.model,
      sourceLabel: 'Retry',
    });
  }

  private handleStdout(state: ActiveRunState, chunk: string): void {
    state.buffer += chunk;
    for (let nl = state.buffer.indexOf('\n'); nl >= 0; nl = state.buffer.indexOf('\n')) {
      const line = state.buffer.slice(0, nl).trim();
      state.buffer = state.buffer.slice(nl + 1);
      if (!line.startsWith('{')) continue;
      let parsed: Json;
      try {
        parsed = JSON.parse(line) as Json;
      } catch {
        continue;
      }
      if (state.runtime === 'antigravity') {
        this.processAgyEvent(state, parsed);
      } else {
        this.processClaudeEvent(state, parsed);
      }
    }
  }

  private processAgyEvent(state: ActiveRunState, m: Json): void {
    const ev = asStr(m.event);

    if (ev === 'init') {
      const init = asObj(m.init);
      const cid = asStr(m.conversation_id) || asStr(init.conversation_id);
      const model = asStr(init.model);
      if (cid) {
        state.sessionId = cid;
        this.db.updateTopic(state.topicId, { sessionId: cid });
      }
      if (model) state.model = model;
      this.emit({ type: 'run_status', data: { topicId: state.topicId, runId: state.runId, phase: 'Thinking…' } });
      return;
    }

    if (ev === 'step_update') {
      const u = asObj(m.step_update);
      const cid = asStr(u.conversation_id);
      if (cid && !state.sessionId) {
        state.sessionId = cid;
        this.db.updateTopic(state.topicId, { sessionId: cid });
      }
      const stepKey = u.step_index !== undefined ? String(u.step_index) : '';
      const stepState = asStr(u.state);
      const stepType = asStr(u.step_type);

      if (stepType === 'agent_response') {
        const delta = asStr(u.text_delta);
        if (delta) {
          const prev = state.stepText.get(stepKey) ?? '';
          state.stepText.set(stepKey, prev + delta);
          state.fullText = Array.from(state.stepText.values()).join('\n\n');
          this.emit({
            type: 'run_delta',
            data: { topicId: state.topicId, runId: state.runId, textDelta: delta, fullText: state.fullText },
          });
        }
        return;
      }

      if (stepType === 'tool') {
        const info = asObj(u.tool_info);
        const name = asStr(u.tool_name) || asStr(info.name) || 'tool';
        const input = asObj(info.parameters);
        const existingTool = state.toolById.get(stepKey);
        if (!existingTool && stepKey) {
          const toolEv: ToolEvent = {
            id: stepKey,
            name,
            inputSummary: summarizeToolInput(input),
            status: 'running',
            ts: Math.floor(Date.now() / 1000),
          };
          state.tools.push(toolEv);
          state.toolById.set(stepKey, toolEv);
          this.emit({ type: 'run_tool', data: { topicId: state.topicId, runId: state.runId, tool: toolEv } });
          this.emit({ type: 'run_status', data: { topicId: state.topicId, runId: state.runId, phase: `Running ${name}…` } });
        }
        if (stepState === 'DONE' && stepKey) {
          const toolEv = state.toolById.get(stepKey);
          if (toolEv) {
            const output = asStr(info.output);
            const failed =
              (info.error !== undefined && info.error !== null) ||
              /^Command exited with code [1-9]/.test(output) ||
              /^Command failed to run:/i.test(output);
            toolEv.status = failed ? 'error' : 'done';
            this.emit({ type: 'run_tool', data: { topicId: state.topicId, runId: state.runId, tool: toolEv } });
          }
        }
        return;
      }
      return;
    }

    if (ev === 'result') {
      const r = asObj(m.result);
      const cid = asStr(r.conversation_id) || state.sessionId;
      if (cid) {
        state.sessionId = cid;
        this.db.updateTopic(state.topicId, { sessionId: cid });
      }
      const responseText = asStr(r.response);
      if (responseText && responseText.length > state.fullText.length) {
        state.fullText = responseText;
      }
      const statusStr = asStr(r.status);
      const errMsg = asStr(r.error);
      const ok = statusStr === 'SUCCESS';
      const interrupted =
        state.interrupted ||
        statusStr === 'INTERRUPTED' ||
        statusStr === 'CANCELED' ||
        /^interrupted$/i.test(errMsg);

      // Close agy process cleanly once this turn's result lands
      try {
        state.proc.stdin.end();
      } catch (err) {
        logger.debug({ err, runId: state.runId }, 'stdin already closed on agy result');
      }
      this.finalizeRun(state, ok ? 0 : 1, interrupted ? '' : errMsg, interrupted);
    }
  }

  private processClaudeEvent(state: ActiveRunState, m: Json): void {
    const t = asStr(m.type);

    if (t === 'system') {
      const sid = asStr(m.session_id);
      const model = asStr(m.model);
      if (sid) {
        state.sessionId = sid;
        this.db.updateTopic(state.topicId, { sessionId: sid });
      }
      if (model) state.model = model;
      this.emit({ type: 'run_status', data: { topicId: state.topicId, runId: state.runId, phase: 'Thinking…' } });
      return;
    }

    if (t === 'stream_event') {
      const ev = asObj(m.event);
      if (asStr(ev.type) === 'content_block_delta') {
        const delta = asObj(ev.delta);
        if (asStr(delta.type) === 'text_delta') {
          const piece = asStr(delta.text);
          if (piece) {
            state.fullText += piece;
            this.emit({
              type: 'run_delta',
              data: { topicId: state.topicId, runId: state.runId, textDelta: piece, fullText: state.fullText },
            });
          }
        }
      }
      return;
    }

    if (t === 'assistant') {
      const msg = asObj(m.message);
      const content = Array.isArray(msg.content) ? msg.content : [];
      for (const rawBlock of content) {
        const b = asObj(rawBlock);
        const bt = asStr(b.type);
        if (bt === 'tool_use') {
          const id = asStr(b.id) || `tool-${state.tools.length + 1}`;
          if (!state.toolById.has(id)) {
            const name = asStr(b.name) || 'tool';
            const toolEv: ToolEvent = {
              id,
              name,
              inputSummary: summarizeToolInput(asObj(b.input)),
              status: 'running',
              ts: Math.floor(Date.now() / 1000),
            };
            state.tools.push(toolEv);
            state.toolById.set(id, toolEv);
            this.emit({ type: 'run_tool', data: { topicId: state.topicId, runId: state.runId, tool: toolEv } });
            this.emit({ type: 'run_status', data: { topicId: state.topicId, runId: state.runId, phase: `Running ${name}…` } });
          }
        } else if (bt === 'text') {
          const txt = asStr(b.text);
          if (txt && !state.fullText.includes(txt)) {
            state.fullText = state.fullText ? `${state.fullText}\n\n${txt}` : txt;
            this.emit({
              type: 'run_delta',
              data: { topicId: state.topicId, runId: state.runId, textDelta: txt, fullText: state.fullText },
            });
          }
        }
      }
      return;
    }

    if (t === 'user') {
      const msg = asObj(m.message);
      const content = Array.isArray(msg.content) ? msg.content : [];
      for (const rawBlock of content) {
        const b = asObj(rawBlock);
        if (asStr(b.type) === 'tool_result') {
          const id = asStr(b.tool_use_id);
          const toolEv = state.toolById.get(id);
          if (toolEv) {
            toolEv.status = b.is_error === true ? 'error' : 'done';
            this.emit({ type: 'run_tool', data: { topicId: state.topicId, runId: state.runId, tool: toolEv } });
          }
        }
      }
      return;
    }

    if (t === 'result') {
      const sid = asStr(m.session_id) || state.sessionId;
      if (sid) {
        state.sessionId = sid;
        this.db.updateTopic(state.topicId, { sessionId: sid });
      }
      const resText = asStr(m.result);
      if (resText && !state.fullText.trim()) {
        state.fullText = resText;
      }
      const isErr = m.is_error === true || asStr(m.subtype) === 'error';
      this.finalizeRun(state, isErr ? 1 : 0, isErr ? resText : '');
    }
  }

  private finalizeRun(
    state: ActiveRunState,
    exitCode: number | null,
    explicitError = '',
    forcedInterrupted = false
  ): void {
    if (state.finished) return;
    state.finished = true;
    this.activeRuns.delete(state.topicId);

    for (const tool of state.tools) {
      if (tool.status === 'running') tool.status = 'done';
    }

    const durationMs = Date.now() - state.startedAtMs;
    const isInterrupted = forcedInterrupted || state.interrupted;
    const ok = !isInterrupted && (exitCode === 0 || (exitCode === null && state.fullText.trim().length > 0 && !explicitError));
    const status = isInterrupted ? 'interrupted' : ok ? 'done' : 'error';
    const errorText = ok || isInterrupted ? '' : explicitError || state.stderrTail || `Process exited with code ${exitCode ?? 'unknown'}`;
    const bodyText =
      state.fullText.trim() ||
      (isInterrupted
        ? '(Run stopped by user)'
        : errorText
          ? `Run failed: ${errorText}`
          : '(Agent finished with no text output)');

    const assistantMessage = this.db.appendMessage({
      topicId: state.topicId,
      role: 'assistant',
      content: bodyText,
      blueprint: state.blueprint,
      model: state.model,
      toolEvents: state.tools,
      runId: state.runId,
    });

    const finishedRun = this.db.finishRun(state.runId, {
      status,
      sessionId: state.sessionId,
      model: state.model,
      exitCode,
      durationMs,
      summary: bodyText.slice(0, 300),
      errorText,
    })!;

    this.emit({
      type: 'run_finished',
      data: { topicId: state.topicId, run: finishedRun, assistantMessage },
    });

    // Notify Inbox on failures or non-boss topic completions
    const topic = this.db.getTopic(state.topicId);
    if (status === 'error') {
      const item = this.db.createInboxItem({
        kind: 'run_error',
        severity: 'critical',
        title: `${topic?.title ?? 'Agent'} run failed (${state.blueprint})`,
        summary: errorText.slice(0, 400),
        topicId: state.topicId,
        runId: state.runId,
      });
      this.emit({ type: 'inbox_updated', data: { openCount: this.db.countOpenInbox(), item } });
    } else if (status === 'done' && topic && !topic.isMainBoss) {
      const item = this.db.createInboxItem({
        kind: 'run_done',
        severity: 'info',
        title: `${topic.title} finished (${Math.round(durationMs / 1000)}s)`,
        summary: bodyText.slice(0, 280),
        topicId: state.topicId,
        runId: state.runId,
      });
      this.emit({ type: 'inbox_updated', data: { openCount: this.db.countOpenInbox(), item } });
    }

    if (topic) {
      this.emit({ type: 'topic_updated', data: { ...topic, running: false } });
    }
    void this.broadcastTelemetry();

    // If follow-up steer messages were queued for a non-interactive runtime, fire the next one now
    if (!isInterrupted && state.pendingSteer.length > 0) {
      const nextPrompt = state.pendingSteer.join('\n\n');
      void this.dispatchMessage(state.topicId, nextPrompt, {
        blueprint: state.blueprint,
        model: state.model,
      }).catch((err) => logger.warn({ err }, 'Queued follow-up dispatch failed'));
    }
  }

  public async runScheduleNow(scheduleId: number): Promise<RunRecord> {
    const sched = this.db.getSchedule(scheduleId);
    if (!sched) throw new NotFoundError(`Schedule #${scheduleId} not found`);
    if (this.activeRuns.has(sched.topicId)) {
      throw new ConflictError('Target topic already has an active run');
    }
    this.db.markScheduleExecuted(sched.id, 'running');
    try {
      const { run } = await this.dispatchMessage(sched.topicId, sched.prompt, {
        blueprint: sched.blueprint,
        sourceLabel: `Schedule: ${sched.name}`,
      });
      this.db.markScheduleExecuted(sched.id, 'dispatched');
      return run;
    } catch (err) {
      this.db.markScheduleExecuted(sched.id, 'error');
      throw err;
    }
  }

  private async tickSchedules(): Promise<void> {
    const due = this.db.listDueSchedules();
    for (const sched of due) {
      if (this.activeRuns.has(sched.topicId)) continue;
      try {
        await this.runScheduleNow(sched.id);
      } catch (err) {
        logger.warn({ err, scheduleId: sched.id }, 'Scheduled run failed to launch');
      }
    }
  }
}
