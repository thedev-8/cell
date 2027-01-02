import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import type { HubDatabase } from '../db/database.js';
import type { LocalLlmMetrics, SystemdServiceInfo, VmTelemetry } from '../types/hub.js';
import type { CellBridge } from './cellBridge.js';
import { ValidationError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

const execFileAsync = promisify(execFile);

const UNIT_NAME_RE = /^[a-zA-Z0-9@._-]+\.service$/;

const DESKTOP_INFRA_PREFIXES = [
  'at-spi-',
  'dbus',
  'dconf',
  'filter-chain',
  'gnome-',
  'gpg-',
  'gvfs-',
  'pipewire',
  'snap.',
  'speech-dispatcher',
  'xdg-',
  'wireplumber',
  'pulseaudio',
  'ubuntu-',
  'tracker-',
  'evolution-',
];

export function isValidServiceUnit(unit: string): boolean {
  return UNIT_NAME_RE.test(unit) && unit.length <= 128 && !unit.includes('..');
}

function isDesktopInfraUnit(unit: string): boolean {
  return DESKTOP_INFRA_PREFIXES.some((p) => unit.startsWith(p));
}

export class TelemetryService {
  private lastDisk: { ts: number; usedGib: number; totalGib: number; pct: number } = {
    ts: 0,
    usedGib: 0,
    totalGib: 0,
    pct: 0,
  };
  private lastServices: { ts: number; list: SystemdServiceInfo[] } = { ts: 0, list: [] };
  private activeRunCountFn: () => number = () => 0;

  constructor(
    private readonly db: HubDatabase,
    private readonly bridge: CellBridge
  ) {}

  public setActiveRunCountProvider(fn: () => number): void {
    this.activeRunCountFn = fn;
  }

  public async listUserServices(force = false): Promise<SystemdServiceInfo[]> {
    const now = Date.now();
    if (!force && this.lastServices.list.length > 0 && now - this.lastServices.ts < 8_000) {
      return this.lastServices.list;
    }
    try {
      const { stdout } = await execFileAsync(
        'systemctl',
        ['--user', 'list-units', '--type=service', '--all', '--no-pager', '--no-legend', '--plain'],
        { timeout: 4000 }
      );
      const list: SystemdServiceInfo[] = [];
      for (const raw of stdout.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        const m = /^(\S+\.service)\s+(\S+)\s+(\S+)\s+(\S+)\s*(.*)$/.exec(line);
        if (!m || !m[1]) continue;
        list.push({
          unit: m[1],
          load: m[2] ?? '',
          active: m[3] ?? '',
          sub: m[4] ?? '',
          description: (m[5] ?? '').trim(),
          isDesktopInfra: isDesktopInfraUnit(m[1]),
        });
      }
      // Sort user app services first, failed first, then active
      list.sort((a, b) => {
        if (a.isDesktopInfra !== b.isDesktopInfra) return a.isDesktopInfra ? 1 : -1;
        if ((a.active === 'failed') !== (b.active === 'failed')) return a.active === 'failed' ? -1 : 1;
        if ((a.active === 'active') !== (b.active === 'active')) return a.active === 'active' ? -1 : 1;
        return a.unit.localeCompare(b.unit);
      });
      this.lastServices = { ts: now, list };
      return list;
    } catch {
      return this.lastServices.list;
    }
  }

  public async getServiceLogs(unit: string, lines = 80): Promise<string> {
    if (!isValidServiceUnit(unit)) {
      throw new ValidationError(`Invalid systemd service unit name: ${unit}`);
    }
    const clamped = Math.max(10, Math.min(300, lines));
    const { stdout } = await execFileAsync(
      'journalctl',
      ['--user', '-u', unit, '-n', String(clamped), '--no-pager', '--output=short-iso'],
      { timeout: 5000 }
    );
    return stdout;
  }

  public async controlService(
    unit: string,
    action: 'start' | 'stop' | 'restart'
  ): Promise<{ unit: string; action: string; active: string }> {
    if (!isValidServiceUnit(unit)) {
      throw new ValidationError(`Invalid systemd service unit name: ${unit}`);
    }
    await execFileAsync('systemctl', ['--user', action, unit], { timeout: 12_000 });
    this.lastServices.ts = 0; // bust cache
    const { stdout } = await execFileAsync('systemctl', ['--user', 'is-active', unit], {
      timeout: 3000,
    }).catch((err: { stdout?: string }) => ({ stdout: String(err.stdout ?? 'inactive') }));
    return { unit, action, active: stdout.trim() };
  }

  public async probeLocalLlm(): Promise<LocalLlmMetrics> {
    const ep = this.bridge.getLocalLlmEndpoint();
    if (!ep) {
      return {
        configured: false,
        online: false,
        provider: '',
        model: '',
        engine: '',
        nCtx: 0,
        tokPerSec: null,
        slotsActive: 0,
        slotsTotal: 0,
        vramFreeMib: null,
        kvResidentMib: null,
        ramUsedGib: null,
        ramTotalGib: null,
        conversationCacheMib: null,
        cvecActive: '',
        error: null,
      };
    }

    const headers: Record<string, string> = {};
    if (ep.apiKey) {
      headers['Authorization'] = `Bearer ${ep.apiKey}`;
      headers['x-api-key'] = ep.apiKey;
    }

    try {
      const [propsRes, metricsRes] = await Promise.all([
        fetch(`${ep.baseUrl}/props`, { headers, signal: AbortSignal.timeout(1800) }).catch((err) => {
          logger.debug({ err }, 'Local LLM /props probe failed');
          return null;
        }),
        fetch(`${ep.baseUrl}/metrics`, { headers, signal: AbortSignal.timeout(1800) }).catch((err) => {
          logger.debug({ err }, 'Local LLM /metrics probe failed');
          return null;
        }),
      ]);

      if (!propsRes?.ok && !metricsRes?.ok) {
        return {
          configured: true,
          online: false,
          provider: ep.provider,
          model: ep.model,
          engine: '',
          nCtx: 0,
          tokPerSec: null,
          slotsActive: 0,
          slotsTotal: 0,
          vramFreeMib: null,
          kvResidentMib: null,
          ramUsedGib: null,
          ramTotalGib: null,
          conversationCacheMib: null,
          cvecActive: '',
          error: 'Local LLM endpoint unreachable',
        };
      }

      let model = ep.model;
      let nCtx = 0;
      let slotsTotal = 1;
      if (propsRes?.ok) {
        const props = (await propsRes.json()) as Record<string, unknown>;
        if (typeof props.model_alias === 'string' && props.model_alias) model = props.model_alias;
        if (typeof props.n_ctx === 'number') nCtx = props.n_ctx;
        if (typeof props.total_slots === 'number') slotsTotal = props.total_slots;
      }

      let engine = '';
      let tokPerSec: number | null = null;
      let slotsActive = 0;
      let vramFreeMib: number | null = null;
      let kvResidentMib: number | null = null;
      let ramUsedGib: number | null = null;
      let ramTotalGib: number | null = null;
      let conversationCacheMib: number | null = null;
      let cvecActive = '';

      if (metricsRes?.ok) {
        const txt = await metricsRes.text();
        if (txt.trimStart().startsWith('{')) {
          // Strata JSON /metrics schema
          try {
            const j = JSON.parse(txt) as Record<string, unknown>;
            const eng = (j.engine && typeof j.engine === 'object' ? j.engine : {}) as Record<string, unknown>;
            const live = (j.live && typeof j.live === 'object' ? j.live : {}) as Record<string, unknown>;
            const hw = (j.hardware && typeof j.hardware === 'object' ? j.hardware : {}) as Record<string, unknown>;
            const reqs = Array.isArray(j.requests) ? (j.requests as Array<Record<string, unknown>>) : [];

            if (typeof eng.model === 'string' && eng.model) model = eng.model;
            if (typeof eng.engine === 'string') engine = eng.engine;
            else if (typeof eng.version === 'string') engine = eng.version;
            if (typeof eng.context === 'number') nCtx = eng.context;
            if (typeof eng.vram_free_mib === 'number') vramFreeMib = eng.vram_free_mib;
            if (typeof eng.kv_resident === 'number') kvResidentMib = eng.kv_resident;
            if (typeof eng.conversation_cache_mib === 'number') conversationCacheMib = eng.conversation_cache_mib;
            if (typeof eng.cvec === 'string') cvecActive = eng.cvec;

            slotsActive = live.state && live.state !== 'idle' ? 1 : 0;
            if (typeof live.tok_s === 'number' && live.tok_s > 0) {
              tokPerSec = live.tok_s;
            } else if (reqs[0] && typeof reqs[0].decode_tok_s === 'number') {
              tokPerSec = reqs[0].decode_tok_s;
            }
            if (typeof hw.ram_used === 'number' && typeof hw.ram_total === 'number' && hw.ram_total > 0) {
              ramUsedGib = Math.round((hw.ram_used / 1024 ** 3) * 10) / 10;
              ramTotalGib = Math.round((hw.ram_total / 1024 ** 3) * 10) / 10;
            }
          } catch (err) {
            logger.debug({ err }, 'Failed parsing JSON /metrics');
          }
        } else {
          // Standard llama.cpp Prometheus text /metrics schema
          const metricVal = (name: string): number | null => {
            const m = new RegExp(`^${name}(?:\\{[^}]*\\})?\\s+([0-9.eE+-]+)`, 'm').exec(txt);
            return m && m[1] !== undefined ? Number(m[1]) : null;
          };
          const labelVal = (name: string, label: string): string => {
            const m = new RegExp(`^${name}\\{[^}]*${label}="([^"]+)"`, 'm').exec(txt);
            return m?.[1] ?? '';
          };

          engine = labelVal('strata_build_info', 'engine') || labelVal('llama_build_info', 'version') || '';
          cvecActive = labelVal('strata_control_vector_info', 'spec') || labelVal('strata_cvec_info', 'mode') || '';
          tokPerSec =
            metricVal('llamacpp:predicted_tokens_seconds') ??
            metricVal('llama_predicted_tokens_seconds');
          const active =
            metricVal('llamacpp:requests_processing') ??
            metricVal('llama_requests_processing');
          if (active !== null) slotsActive = Math.round(active);
          vramFreeMib = metricVal('strata_vram_free_mib');
          kvResidentMib = metricVal('strata_kv_resident_mib');
          conversationCacheMib = metricVal('strata_conversation_cache_mib');
        }
      }

      return {
        configured: true,
        online: true,
        provider: ep.provider,
        model,
        engine,
        nCtx,
        tokPerSec: tokPerSec !== null ? Math.round(tokPerSec * 10) / 10 : null,
        slotsActive,
        slotsTotal,
        vramFreeMib: vramFreeMib !== null ? Math.round(vramFreeMib) : null,
        kvResidentMib: kvResidentMib !== null ? Math.round(kvResidentMib) : null,
        ramUsedGib,
        ramTotalGib,
        conversationCacheMib: conversationCacheMib !== null ? Math.round(conversationCacheMib) : null,
        cvecActive,
        error: null,
      };
    } catch {
      return {
        configured: true,
        online: false,
        provider: ep.provider,
        model: ep.model,
        engine: '',
        nCtx: 0,
        tokPerSec: null,
        slotsActive: 0,
        slotsTotal: 0,
        vramFreeMib: null,
        kvResidentMib: null,
        ramUsedGib: null,
        ramTotalGib: null,
        conversationCacheMib: null,
        cvecActive: '',
        error: 'Timed out reaching local LLM',
      };
    }
  }

  private async getDiskUsage(): Promise<{ usedGib: number; totalGib: number; pct: number }> {
    const now = Date.now();
    if (this.lastDisk.totalGib > 0 && now - this.lastDisk.ts < 30_000) {
      return this.lastDisk;
    }
    try {
      const { stdout } = await execFileAsync('df', ['-B1', '/'], { timeout: 2500 });
      const lines = stdout.trim().split(/\r?\n/);
      const parts = (lines[1] ?? '').trim().split(/\s+/);
      const total = Number(parts[1] ?? 0);
      const used = Number(parts[2] ?? 0);
      if (total > 0) {
        this.lastDisk = {
          ts: now,
          usedGib: Math.round((used / 1024 ** 3) * 10) / 10,
          totalGib: Math.round((total / 1024 ** 3) * 10) / 10,
          pct: Math.round((used / total) * 1000) / 10,
        };
      }
    } catch {
      // keep prior
    }
    return this.lastDisk;
  }

  public async getTelemetry(): Promise<VmTelemetry> {
    const [disk, services, localLlm] = await Promise.all([
      this.getDiskUsage(),
      this.listUserServices(),
      this.probeLocalLlm(),
    ]);

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);
    const loads = os.loadavg();
    const appServices = services.filter((s) => !s.isDesktopInfra);

    return {
      hostname: os.hostname(),
      uptimeSec: Math.floor(os.uptime()),
      loadAvg1m: Math.round((loads[0] ?? 0) * 100) / 100,
      loadAvg5m: Math.round((loads[1] ?? 0) * 100) / 100,
      cpuCount: os.cpus().length,
      memUsedGib: Math.round((usedMem / 1024 ** 3) * 10) / 10,
      memTotalGib: Math.round((totalMem / 1024 ** 3) * 10) / 10,
      memUsedPct: Math.round((usedMem / totalMem) * 1000) / 10,
      diskUsedGib: disk.usedGib,
      diskTotalGib: disk.totalGib,
      diskUsedPct: disk.pct,
      activeRuns: this.activeRunCountFn(),
      servicesActive: appServices.filter((s) => s.active === 'active').length,
      servicesTotal: appServices.length,
      servicesFailed: appServices.filter((s) => s.active === 'failed').length,
      openInbox: this.db.countOpenInbox(),
      localLlm,
      updatedAt: Math.floor(Date.now() / 1000),
    };
  }
}
