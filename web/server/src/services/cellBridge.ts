import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { env } from '../config/env.js';
import type { HubDatabase } from '../db/database.js';
import type {
  BlueprintInfo,
  CellMetaSnapshot,
  ExternalSessionInfo,
  ProjectInfo,
} from '../types/hub.js';
import { logger } from '../utils/logger.js';

const execFileAsync = promisify(execFile);

export function cleanSubprocessEnv(): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (
      k === 'BOT_TOKEN' ||
      k.startsWith('CLAUDE') ||
      k.startsWith('ANTHROPIC_') ||
      k.startsWith('ANTIGRAVITY_')
    ) {
      continue;
    }
    out[k] = v;
  }
  return out;
}

interface ParsedTomlSection {
  [key: string]: string | boolean | number;
}

/** Lightweight, safe TOML subset reader for ~/.config/cell/config.toml (never logs secrets). */
function parseSimpleToml(raw: string): Record<string, ParsedTomlSection> {
  const sections: Record<string, ParsedTomlSection> = {};
  let current = 'root';
  sections[current] = {};

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header && header[1]) {
      current = header[1].trim();
      sections[current] ??= {};
      continue;
    }
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let valStr = line.slice(eq + 1).trim();
    // Strip trailing inline comment outside quotes
    if (!valStr.startsWith('"') && !valStr.startsWith("'")) {
      const hashIdx = valStr.indexOf('#');
      if (hashIdx >= 0) valStr = valStr.slice(0, hashIdx).trim();
    }
    if (valStr.startsWith('"') && valStr.endsWith('"')) {
      sections[current]![key] = valStr.slice(1, -1);
    } else if (valStr.startsWith("'") && valStr.endsWith("'")) {
      sections[current]![key] = valStr.slice(1, -1);
    } else if (valStr === 'true' || valStr === 'false') {
      sections[current]![key] = valStr === 'true';
    } else if (/^-?\d+(\.\d+)?$/.test(valStr)) {
      sections[current]![key] = Number(valStr);
    } else {
      sections[current]![key] = valStr;
    }
  }
  return sections;
}

function whichSync(bin: string): boolean {
  if (!bin) return false;
  if (bin.includes('/')) {
    try {
      fs.accessSync(bin, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }
  const pathEnv = process.env.PATH ?? '';
  for (const dir of pathEnv.split(path.delimiter)) {
    const full = path.join(dir, bin);
    try {
      fs.accessSync(full, fs.constants.X_OK);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        logger.debug({ full, err }, 'Skipping non-executable PATH entry');
      }
    }
  }
  return false;
}

function maskKey(val: string): string {
  if (!val) return '';
  if (val.length <= 8) return '****';
  return `${val.slice(0, 4)}…${val.slice(-4)}`;
}

export class CellBridge {
  private quotaCache: { ts: number; text: string } = { ts: 0, text: '' };
  private versionCache = '';

  constructor(private readonly db: HubDatabase) {}

  public getWorkRoot(): string {
    return this.db.getSetting('work_root') ?? env.WORK_ROOT;
  }

  public isPathAllowed(targetPath: string): boolean {
    const resolved = path.resolve(targetPath);
    const workRoot = path.resolve(this.getWorkRoot());
    const home = path.resolve(os.homedir());
    return (
      resolved === workRoot ||
      resolved.startsWith(workRoot + path.sep) ||
      resolved === home
    );
  }

  private readConfigToml(): Record<string, ParsedTomlSection> {
    const cfgPath = path.join(env.CELL_HOME, 'config.toml');
    try {
      return parseSimpleToml(fs.readFileSync(cfgPath, 'utf8'));
    } catch {
      return {};
    }
  }

  public listBlueprints(): BlueprintInfo[] {
    const sections = this.readConfigToml();
    const providers: Record<string, ParsedTomlSection> = {};
    for (const [sec, data] of Object.entries(sections)) {
      if (sec.startsWith('providers.')) {
        providers[sec.slice('providers.'.length)] = data;
      }
    }

    const out: BlueprintInfo[] = [];
    for (const [sec, data] of Object.entries(sections)) {
      if (!sec.startsWith('blueprints.')) continue;
      const name = sec.slice('blueprints.'.length);
      if (name.includes('.')) continue; // skip sub-tables like blueprints.qwen.env
      const runtime = String(data.runtime ?? 'claude');
      const provider = String(data.provider ?? '');
      const prov = providers[provider] ?? {};
      const baseUrl = String(data.base_url ?? prov.base_url ?? '');
      const binary =
        runtime === 'antigravity'
          ? env.AGY_BIN
          : runtime === 'claude'
            ? env.CLAUDE_BIN
            : runtime;
      const isLocal =
        String(data.harness ?? '') === 'local' ||
        /^https?:\/\/(127\.0\.0\.1|localhost|10\.|192\.168\.)/i.test(baseUrl);

      out.push({
        name,
        runtime,
        provider,
        model: String(data.model ?? prov.default_model ?? ''),
        permissions: String(data.permissions ?? ''),
        harness: String(data.harness ?? ''),
        fallback: String(data.fallback ?? ''),
        installed: whichSync(binary),
        isLocal,
        baseUrl,
      });
    }

    // Ensure at least default agy/claude entries appear cleanly if config is minimal
    if (out.length === 0) {
      out.push({
        name: env.DEFAULT_BLUEPRINT,
        runtime: 'antigravity',
        provider: 'google',
        model: '',
        permissions: 'bypass',
        harness: '',
        fallback: '',
        installed: whichSync(env.AGY_BIN),
        isLocal: false,
        baseUrl: '',
      });
    }

    return out.sort((a, b) => {
      if (a.name === env.DEFAULT_BLUEPRINT) return -1;
      if (b.name === env.DEFAULT_BLUEPRINT) return 1;
      return a.name.localeCompare(b.name);
    });
  }

  /**
   * Internal-only lookup for polling local LLM /metrics without ever exposing the key over HTTP.
   */
  public getLocalLlmEndpoint(): { baseUrl: string; provider: string; model: string; apiKey: string } | null {
    const sections = this.readConfigToml();
    const blueprints = this.listBlueprints();
    const localBp = blueprints.find((b) => b.isLocal && b.baseUrl);
    if (!localBp) return null;

    const bpSec = sections[`blueprints.${localBp.name}`] ?? {};
    const provSec = sections[`providers.${localBp.provider}`] ?? {};
    const keysSec = sections['keys'] ?? {};
    const apiKey = String(
      bpSec.api_key || provSec.api_key || keysSec[localBp.provider] || ''
    );
    return {
      baseUrl: localBp.baseUrl.replace(/\/+$/, ''),
      provider: localBp.provider || localBp.name,
      model: localBp.model,
      apiKey,
    };
  }

  public async getCellVersion(): Promise<string> {
    if (this.versionCache) return this.versionCache;
    try {
      const { stdout } = await execFileAsync(env.CELL_BIN, ['--version'], {
        timeout: 4000,
        env: cleanSubprocessEnv(),
      });
      this.versionCache = stdout.trim();
      return this.versionCache;
    } catch {
      return 'cell';
    }
  }

  public async getQuotaText(force = false): Promise<string> {
    const now = Date.now();
    if (!force && this.quotaCache.text && now - this.quotaCache.ts < 60_000) {
      return this.quotaCache.text;
    }
    try {
      const { stdout } = await execFileAsync(env.AGY_BIN, ['usage'], {
        timeout: 10_000,
        env: cleanSubprocessEnv(),
      });
      const clean = stdout.replace(/\x1b\[[0-9;]*m/g, '').trim();
      this.quotaCache = { ts: now, text: clean };
      return clean;
    } catch {
      return this.quotaCache.text || 'Quota check unavailable right now.';
    }
  }

  public async getCellMeta(forceQuota = false): Promise<CellMetaSnapshot> {
    const sections = this.readConfigToml();
    const version = await this.getCellVersion();
    const blueprints = this.listBlueprints();
    const armEnabled = Boolean(sections['arm']?.enabled);
    const learningEnabled = sections['learn']?.enabled !== false;

    // Vault: ONLY names, env var names, masked display, notes — NEVER raw values!
    const vaultKeys: CellMetaSnapshot['vaultKeys'] = [];
    const vaultPath = path.join(env.CELL_HOME, 'vault.toml');
    try {
      const vSec = parseSimpleToml(fs.readFileSync(vaultPath, 'utf8'));
      for (const [sec, data] of Object.entries(vSec)) {
        if (!sec.startsWith('keys.') && !sec.includes('/')) continue;
        const name = sec.startsWith('keys.') ? sec.slice(5) : sec;
        const rawVal = String(data.value ?? '');
        vaultKeys.push({
          name: name.replace(/^"|"$/g, ''),
          env: String(data.env ?? ''),
          masked: maskKey(rawVal),
          note: String(data.note ?? '').slice(0, 200),
        });
      }
    } catch {
      // No vault yet
    }

    // Learned rules (stored by cell in ~/.config/cell/learn/rules.json)
    const learnedRules: CellMetaSnapshot['learnedRules'] = [];
    const learnPath = path.join(env.CELL_HOME, 'learn', 'rules.json');
    try {
      const raw = JSON.parse(fs.readFileSync(learnPath, 'utf8')) as {
        rules?: Array<Record<string, unknown>>;
      };
      for (const [i, r] of (raw.rules ?? []).entries()) {
        learnedRules.push({
          n: i + 1,
          text: String(r.text ?? ''),
          scope: r.root ? 'project' : 'global',
          where: String(r.root ?? ''),
          date: String(r.date ?? ''),
        });
      }
    } catch {
      // No learned rules yet
    }

    const quotaText = await this.getQuotaText(forceQuota);

    return {
      version,
      blueprints,
      vaultKeys: vaultKeys.sort((a, b) => a.name.localeCompare(b.name)),
      learnedRules,
      learningEnabled,
      armEnabled,
      quotaText,
    };
  }

  public async toggleArm(enabled: boolean): Promise<string> {
    const { stdout } = await execFileAsync(env.CELL_BIN, ['arm', enabled ? 'on' : 'off'], {
      timeout: 8000,
      env: cleanSubprocessEnv(),
    });
    return stdout.trim() || (enabled ? 'Desktop arm enabled' : 'Desktop arm disabled');
  }

  public async listProjects(): Promise<ProjectInfo[]> {
    const workRoot = this.getWorkRoot();
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(workRoot, { withFileTypes: true });
    } catch {
      return [];
    }

    const topics = this.db.listTopics().filter((t) => !t.isMainBoss);
    const topicByPath = new Map<string, string>();
    for (const t of topics) {
      topicByPath.set(path.resolve(t.projectPath), t.id);
    }

    const dirs = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .sort((a, b) => a.name.localeCompare(b.name));

    const results = await Promise.all(
      dirs.map(async (d): Promise<ProjectInfo> => {
        const full = path.join(workRoot, d.name);
        const blueprints: string[] = [];
        let isGit = false;
        let taskTotal = 0;
        let taskDone = 0;

        try {
          const children = await fsp.readdir(full);
          for (const c of children) {
            if (c === '.git') isGit = true;
            const m = /^\.(?:claude|antigravity|kimi|codex)-env-(.+)$/.exec(c);
            if (m && m[1] && !blueprints.includes(m[1])) {
              blueprints.push(m[1]);
            }
          }
          if (children.includes('.cell-task.md')) {
            const taskTxt = await fsp.readFile(path.join(full, '.cell-task.md'), 'utf8');
            const matches = taskTxt.match(/^\s*-\s*\[([ xX])\]/gm) ?? [];
            taskTotal = matches.length;
            taskDone = matches.filter((m) => /\[[xX]\]/.test(m)).length;
          }
        } catch {
          // Ignore unreadable dirs
        }

        let branch = '';
        let dirtyCount = 0;
        let lastCommit = '';
        let lastCommitAt: number | null = null;

        if (isGit) {
          try {
            const [stRes, logRes] = await Promise.all([
              execFileAsync('git', ['-C', full, 'status', '--porcelain=v1', '-b'], {
                timeout: 2500,
              }),
              execFileAsync('git', ['-C', full, 'log', '-1', '--format=%ct\t%s'], {
                timeout: 2500,
              }).catch(() => ({ stdout: '' })),
            ]);
            const lines = stRes.stdout.split(/\r?\n/).filter(Boolean);
            const first = lines[0] ?? '';
            const bm = /^##\s+([^\s.]+)/.exec(first);
            branch = bm?.[1] ?? 'HEAD';
            dirtyCount = Math.max(0, lines.length - 1);
            const [tsStr, subj] = logRes.stdout.trim().split('\t');
            if (tsStr && /^\d+$/.test(tsStr)) lastCommitAt = Number(tsStr);
            if (subj) lastCommit = subj.slice(0, 100);
          } catch {
            // Non-fatal git probe error
          }
        }

        return {
          name: d.name,
          path: full,
          isGit,
          branch,
          dirtyCount,
          lastCommit,
          lastCommitAt,
          blueprints: blueprints.sort(),
          taskTotal,
          taskDone,
          topicId: topicByPath.get(path.resolve(full)) ?? null,
        };
      })
    );

    return results.sort((a, b) => (b.lastCommitAt ?? 0) - (a.lastCommitAt ?? 0));
  }

  public async listExternalSessions(folderFilter?: string, limit = 40): Promise<ExternalSessionInfo[]> {
    const out: ExternalSessionInfo[] = [];

    // 1. Antigravity conversations from ~/.gemini/antigravity-cli/cache/conversation_metadata.json
    const agyMetaPath = path.join(
      os.homedir(),
      '.gemini',
      'antigravity-cli',
      'cache',
      'conversation_metadata.json'
    );
    try {
      const raw = JSON.parse(await fsp.readFile(agyMetaPath, 'utf8')) as Record<string, unknown>;
      const entries =
        Array.isArray(raw)
          ? raw
          : typeof raw === 'object' && raw !== null
            ? Object.entries(raw).map(([id, val]) => ({
                id,
                ...(typeof val === 'object' && val !== null ? (val as Record<string, unknown>) : {}),
              }))
            : [];

      for (const item of entries) {
        const rec = item as Record<string, unknown>;
        const id = String(rec.id ?? rec.conversationId ?? '');
        if (!id || id.length < 8) continue;
        const uris = Array.isArray(rec.workspaceURIs)
          ? rec.workspaceURIs
          : Array.isArray(rec.WorkspaceURIs)
            ? rec.WorkspaceURIs
            : [];
        const firstUri = String(uris[0] ?? rec.cwd ?? '');
        const folder = firstUri.startsWith('file://')
          ? decodeURIComponent(firstUri.slice(7))
          : firstUri;
        if (folderFilter && folder && path.resolve(folder) !== path.resolve(folderFilter)) {
          continue;
        }
        const title = String(rec.title ?? rec.summary ?? '(untitled)').trim().slice(0, 140);
        const mtimeRaw = rec.lastModifiedTime ?? rec.updateTime ?? rec.mtime ?? 0;
        const mtime =
          typeof mtimeRaw === 'number'
            ? mtimeRaw > 1e12
              ? Math.floor(mtimeRaw / 1000)
              : mtimeRaw
            : typeof mtimeRaw === 'string' && mtimeRaw
              ? Math.floor(Date.parse(mtimeRaw) / 1000) || 0
              : 0;
        out.push({
          id,
          shortId: id.slice(0, 8),
          runtime: 'antigravity',
          blueprint: 'agy',
          folder,
          title,
          mtime,
          runState: String(rec.runState ?? 'IDLE'),
        });
      }
    } catch (err) {
      logger.debug({ err }, 'Could not read agy conversation_metadata.json');
    }

    // 2. Fallback/supplement via `agy conversations list` if metadata cache empty
    if (out.length === 0) {
      try {
        const { stdout } = await execFileAsync(env.AGY_BIN, ['conversations', 'list'], {
          timeout: 5000,
          env: cleanSubprocessEnv(),
        });
        for (const line of stdout.split(/\r?\n/)) {
          const m = /^([0-9a-f-]{8,36})\s+(.+)$/i.exec(line.trim());
          if (m && m[1] && m[2]) {
            out.push({
              id: m[1],
              shortId: m[1].slice(0, 8),
              runtime: 'antigravity',
              blueprint: 'agy',
              folder: '',
              title: m[2].trim().slice(0, 140),
              mtime: Math.floor(Date.now() / 1000),
              runState: 'IDLE',
            });
          }
        }
      } catch {
        // Ignore if unavailable
      }
    }

    return out
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, limit);
  }
}
