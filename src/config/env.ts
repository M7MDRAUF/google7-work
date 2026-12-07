import { z } from 'zod';

const ServerEnvSchema = z.object({
  SQL_HOST: z.string().min(1).optional(),
  SQL_PORT: z.coerce.number().int().positive().optional(),
  SQL_DB_NAME: z.string().min(1).optional(),
  SQL_USER: z.string().min(1).optional(),
  SQL_PASSWORD: z.string().min(1).optional(),
  ZADLOOP_USER_AGENT_CONTACT: z.string().default('owner@zadloop.local'),
  USAJOBS_API_KEY: z.string().optional().default(''),
  USAJOBS_USER_AGENT_EMAIL: z.string().optional().default(''),
  ZADLOOP_CONNECTIVITY_PROBE_URL: z
    .string()
    .url()
    .default('https://www.google.com/generate_204'),
  ZADLOOP_SCHEDULER_CADENCE_SECONDS: z.coerce.number().int().min(300).default(7200),
  ZADLOOP_MAX_RUN_DURATION_SECONDS: z.coerce.number().int().min(300).max(7000).default(5400),
  ZADLOOP_LOCAL_OWNER_MODE: z.string().optional().default('false'),
  ZADLOOP_LOCAL_OWNER_EMAIL: z.string().optional().default('owner@localhost'),
});

export type ServerConfig = z.infer<typeof ServerEnvSchema>;

let cachedConfig: ServerConfig | null = null;

export function getServerConfig(): ServerConfig {
  if (cachedConfig) return cachedConfig;
  const parsed = ServerEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid ZadLoop configuration for keys: ${missing}`);
  }
  cachedConfig = parsed.data;
  return cachedConfig;
}

export const ZADLOOP_VERSION = '3.1.0';
export const ZADLOOP_POLICY_VERSION = 'v3.1.0-det';
export const ZADLOOP_RELEVANCE_VERSION = 'rel_v1';
export const ZADLOOP_CANONICAL_URL_VERSION = 'canon_v1';
export const ZADLOOP_GTFS_AS_OF = '2026-03-28';
export const ZADLOOP_TIMEZONE = 'America/Los_Angeles';

export function buildHonestUserAgent(): string {
  const { ZADLOOP_USER_AGENT_CONTACT } = getServerConfig();
  return `ZadLoopJobDiscovery/3.1 (+contact: ${ZADLOOP_USER_AGENT_CONTACT})`;
}
