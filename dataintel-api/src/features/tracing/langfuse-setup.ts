/**
 * Checks the Langfuse keys, and adds the price of the model in use when Langfuse has none:
 * without a price it counts tokens but shows no cost. Safe to run again.
 *
 *   npm run langfuse:setup
 */
import { existsSync } from 'node:fs';
import { agentModel } from '../chat/agent/model.constant';
import { TracingConfig, tracingConfig } from './tracing-config';

const MILLION = 1_000_000;
/** Prompts longer than this are charged at the higher rates. */
const LONG_PROMPT = 272_000;

interface Rates {
  input: number;
  cached: number;
  cacheWrite: number;
  output: number;
}

/** USD per million tokens. OpenAI's standard rates on 24 December 2026: https://developers.openai.com/api/docs/pricing */
const PRICES: Record<string, { standard: Rates; long: Rates }> = {
  'gpt-6-luna': {
    standard: { input: 0.1, cached: 0.01, cacheWrite: 0.125, output: 0.5 },
    long: { input: 0.2, cached: 0.02, cacheWrite: 0.25, output: 0.75 },
  },
};

interface KnownModel {
  modelName: string;
  matchPattern: string;
}

export async function setupLangfuse(config: TracingConfig, model: string): Promise<string[]> {
  const call = async (path: string, body?: unknown) => {
    const res = await fetch(`${config.baseUrl}/api/public${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        'content-type': 'application/json',
        authorization: `Basic ${Buffer.from(`${config.publicKey}:${config.secretKey}`).toString('base64')}`,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {
      throw new Error(`Langfuse did not answer at ${config.baseUrl}. Is it running?`);
    });
    if (res.status === 401) throw new Error('Langfuse does not accept these keys. Copy both again from the project settings.');
    if (!res.ok) throw new Error(`Langfuse refused ${path} (${res.status}): ${(await res.text()).slice(0, 300)}`);
    return res.json() as Promise<any>;
  };

  const project = (await call('/projects')).data[0];
  const said = [`Connected to the Langfuse project "${project.name}" at ${config.baseUrl}.`];

  const known: KnownModel[] = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const found = await call(`/models?limit=100&page=${page}`);
    known.push(...found.data);
    pages = found.meta.totalPages;
  }
  const name = model.slice(model.indexOf('/') + 1);
  if (known.some((m) => matches(m, name))) return [...said, `It has a price for ${name}.`];
  if (!PRICES[name]) return [...said, `It has no price for ${name}, so cost will be empty. Add one in Langfuse under Settings, Models.`];
  await call('/models', priceOf(name));
  return [...said, `Added the price of ${name}. It applies to answers from now on.`];
}

/** Langfuse patterns are Postgres ones, where a leading (?i) ignores case. */
function matches({ matchPattern }: KnownModel, name: string): boolean {
  try {
    return new RegExp(matchPattern.replace(/^\(\?i\)/, ''), 'i').test(name);
  } catch {
    return false;
  }
}

export function priceOf(name: string) {
  const { standard, long } = PRICES[name];
  const each = (perMillion: number) => Number((perMillion / MILLION).toPrecision(10));
  const prices = (rates: Rates) => ({
    input: each(rates.input),
    input_cached_tokens: each(rates.cached),
    input_cache_creation: each(rates.cacheWrite),
    output: each(rates.output),
  });
  return {
    modelName: name,
    matchPattern: `(?i)^(openai/)?${name.replace(/\./g, '\\.')}(-\\d{4}-\\d{2}-\\d{2})?$`,
    unit: 'TOKENS',
    pricingTiers: [
      { name: 'Standard', isDefault: true, priority: 0, conditions: [], prices: prices(standard) },
      { name: 'Long prompt', isDefault: false, priority: 1, conditions: [{ usageDetailPattern: '^input', operator: 'gt', value: LONG_PROMPT }], prices: prices(long) },
    ],
  };
}

async function main(): Promise<void> {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const config = tracingConfig();
  if (!config) throw new Error('Set LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY in .env first. See .env.example.');
  for (const line of await setupLangfuse(config, agentModel().model)) console.log(line);
}

if (require.main === module) {
  main().catch((err: Error) => {
    console.error(err.message);
    process.exit(1);
  });
}
