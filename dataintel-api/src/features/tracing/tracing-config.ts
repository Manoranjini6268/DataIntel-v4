/**
 * Where token usage and cost go. Off unless a Langfuse project's two keys are set.
 *
 *   LANGFUSE_BASE_URL          the Langfuse server; this computer's own by default, never the cloud
 *   LANGFUSE_PUBLIC_KEY        keys of the project that is DataIntel's alone
 *   LANGFUSE_SECRET_KEY
 *   LANGFUSE_RECORD_CONTENT    "true" also records questions, answers, queries and rows
 */
export interface TracingConfig {
  baseUrl: string;
  publicKey: string;
  secretKey: string;
  recordContent: boolean;
}

export const LOCAL_LANGFUSE = 'http://localhost:3100';

export function tracingConfig(env: NodeJS.ProcessEnv = process.env): TracingConfig | null {
  const publicKey = env.LANGFUSE_PUBLIC_KEY?.trim();
  const secretKey = env.LANGFUSE_SECRET_KEY?.trim();
  if (!publicKey || !secretKey) return null;
  return {
    baseUrl: (env.LANGFUSE_BASE_URL?.trim() || LOCAL_LANGFUSE).replace(/\/+$/, ''),
    publicKey,
    secretKey,
    recordContent: env.LANGFUSE_RECORD_CONTENT?.trim().toLowerCase() === 'true',
  };
}
