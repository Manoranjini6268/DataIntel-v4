import { Logger } from '@nestjs/common';

/**
 * Which model the Datasource Agent runs on, and how hard it reasons — CDMP's
 * `model.constant.ts`, cut down to the one agent DataIntel-v4 has.
 *
 *   DATASOURCE_LLM_MODEL          Mastra model id, "<provider>/<model>"
 *   DATASOURCE_REASONING_EFFORT   effort while choosing tables and writing SQL ("medium")
 *   DATASOURCE_ANSWER_REASONING_EFFORT  effort for the step after a query returned data,
 *                                 in practice the one writing the answer ("low")
 *
 * Effort is sent to OpenAI models only; the provider drops it for a model that does
 * not reason.
 */
export const DEFAULT_LLM_MODEL = 'openai/gpt-6-luna';

export const REASONING_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

export interface AgentModel {
  model: string;
  reasoningEffort?: ReasoningEffort;
}

export function agentModel(env: NodeJS.ProcessEnv = process.env): AgentModel {
  const model = env.DATASOURCE_LLM_MODEL || env.LLM_MODEL || DEFAULT_LLM_MODEL;
  // SQL is where a wrong answer looks most like a right one, so the effort is pinned
  // rather than left to a default that differs between models.
  const reasoningEffort = effortSetting(env, 'DATASOURCE_REASONING_EFFORT') ?? 'medium';
  return { model, reasoningEffort };
}

export function answerEffort(env: NodeJS.ProcessEnv = process.env): ReasoningEffort {
  return effortSetting(env, 'DATASOURCE_ANSWER_REASONING_EFFORT') ?? 'low';
}

function effortSetting(env: NodeJS.ProcessEnv, name: string): ReasoningEffort | undefined {
  const configured = env[name]?.trim().toLowerCase();
  const recognised = (REASONING_EFFORTS as readonly string[]).includes(configured ?? '');
  if (configured && !recognised) {
    new Logger('AgentModel').warn(`${name}="${configured}" is not one of ${REASONING_EFFORTS.join(', ')}; using the default.`);
  }
  return recognised ? (configured as ReasoningEffort) : undefined;
}

/** The call option that carries the effort, or undefined when there is none to send. */
export function reasoningProviderOptions(model: string, reasoningEffort?: ReasoningEffort) {
  if (!reasoningEffort || !model.startsWith('openai/')) return undefined;
  return { openai: { reasoningEffort } };
}

/** The env var holding the API key for a model's provider: openai/x → OPENAI_API_KEY. */
export function providerKeyName(model: string): string {
  return `${model.split('/')[0].toUpperCase().replace(/[^A-Z0-9]/g, '_')}_API_KEY`;
}
