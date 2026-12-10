import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

// Load .env from the server folder first, then the repository root (first value wins).
for (const candidate of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '..', '.env')]) {
  if (existsSync(candidate)) loadDotenv({ path: candidate, quiet: true });
}

const booleanFromString = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().min(1).default('127.0.0.1'),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),

  DATABASE_PATH: z.string().min(1).default('./data/workbench.db'),

  MAX_FILE_SIZE_MB: z.coerce.number().positive().max(50).default(10),
  MAX_FILES_PER_UPLOAD: z.coerce.number().int().min(1).max(25).default(10),
  /** Hard cap on characters kept per document; longer content is truncated with a warning. */
  MAX_DOCUMENT_CHARS: z.coerce.number().int().min(1_000).default(1_000_000),
  CHUNK_SIZE_CHARS: z.coerce.number().int().min(500).max(20_000).default(3_000),

  OCR_ENABLED: booleanFromString.default(true),
  OCR_LANGUAGE: z.string().regex(/^[a-z_+]+$/).default('eng'),
  OCR_TIMEOUT_MS: z.coerce.number().int().min(5_000).default(60_000),
  /** Where OCR language data is cached (must be writable). */
  OCR_CACHE_PATH: z.string().min(1).default('./data/ocr-cache'),

  AI_PROVIDER: z.enum(['mock', 'anthropic', 'auto']).default('auto'),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().min(1).default('claude-opus-5-5'),
  ANTHROPIC_EFFORT: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('medium'),
  ANTHROPIC_TIMEOUT_MS: z.coerce.number().int().min(10_000).default(180_000),
  /** Opt into the API's server-side refusal fallback (beta). */
  ANTHROPIC_SERVER_FALLBACK: booleanFromString.default(true),
  /** Max characters of document text sent to the model in a single extraction call. */
  LLM_MAX_CHARS_PER_REQUEST: z.coerce.number().int().min(2_000).default(120_000),
  LLM_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(3),

  ANALYSIS_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(20),
  UPLOAD_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(30),
});

export type Env = z.infer<typeof EnvSchema>;

export type ResolvedProvider = 'mock' | 'anthropic';

export interface AppConfig extends Env {
  resolvedProvider: ResolvedProvider;
  maxFileSizeBytes: number;
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = parsed.data;
  const hasKey = Boolean(env.ANTHROPIC_API_KEY && env.ANTHROPIC_API_KEY.trim());

  let resolvedProvider: ResolvedProvider;
  if (env.AI_PROVIDER === 'auto') {
    resolvedProvider = hasKey ? 'anthropic' : 'mock';
  } else {
    // An explicit "anthropic" without a key is allowed: the SDK can also resolve
    // ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile.
    resolvedProvider = env.AI_PROVIDER;
  }

  return {
    ...env,
    resolvedProvider,
    maxFileSizeBytes: Math.floor(env.MAX_FILE_SIZE_MB * 1024 * 1024),
  };
}
