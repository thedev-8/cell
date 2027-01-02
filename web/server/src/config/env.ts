import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

const homeDir = os.homedir();

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(0).max(65535).default(4420),
  CELL_HOME: z.string().default(path.join(homeDir, '.config', 'cell')),
  HUB_DB_PATH: z.string().optional(),
  WORK_ROOT: z.string().default(path.join(homeDir, 'work')),
  CELL_BIN: z.string().default(path.join(homeDir, 'bin', 'cell')),
  AGY_BIN: z.string().default('agy'),
  CLAUDE_BIN: z.string().default('claude'),
  HUB_BOOTSTRAP_KEY: z.string().optional(),
  DEFAULT_BLUEPRINT: z.string().default('agy'),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.issues);
  process.exit(1);
}

const raw = parsed.data;

// Strictly restrict to loopback unless explicitly overridden by tests (still localhost only).
if (raw.HOST !== '127.0.0.1' && raw.HOST !== 'localhost') {
  console.error(`Refusing to bind Cell Command to non-loopback host "${raw.HOST}". Use 127.0.0.1.`);
  process.exit(1);
}

export const env = {
  ...raw,
  HUB_DB_PATH: raw.HUB_DB_PATH ?? path.join(raw.CELL_HOME, 'hub.db'),
};
