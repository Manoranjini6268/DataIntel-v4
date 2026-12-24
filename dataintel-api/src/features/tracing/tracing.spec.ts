import { priceOf, setupLangfuse } from './langfuse-setup';
import { SpanCleaner } from './span-cleaner';
import { tracingConfig } from './tracing-config';

const KEYS = { LANGFUSE_PUBLIC_KEY: 'pk-lf-1', LANGFUSE_SECRET_KEY: 'sk-lf-1' };

describe('tracing settings', () => {
  it('records nothing until both keys are set', () => {
    expect(tracingConfig({})).toBeNull();
    expect(tracingConfig({ LANGFUSE_PUBLIC_KEY: 'pk-lf-1' })).toBeNull();
  });

  it('uses this computer and leaves content out by default', () => {
    expect(tracingConfig(KEYS)).toMatchObject({ baseUrl: 'http://localhost:3100', recordContent: false });
  });

  it('records content only for a plain "true"', () => {
    expect(tracingConfig({ ...KEYS, LANGFUSE_RECORD_CONTENT: 'True' })!.recordContent).toBe(true);
    expect(tracingConfig({ ...KEYS, LANGFUSE_RECORD_CONTENT: '1' })!.recordContent).toBe(false);
  });
});

describe('SpanCleaner', () => {
  const span = () => ({
    requestContext: { turn: { datasource: { password: 'secret' } } },
    attributes: { instructions: 'rules', tools: ['t'], usage: { inputTokens: 10, outputTokens: 8, outputDetails: { reasoning: 5, text: 3 } } },
    metadata: { runId: 'r' },
  });

  it('never lets the turn context out, even when content is recorded', () => {
    for (const recorded of [true, false]) expect(new SpanCleaner(recorded).process(span()).requestContext).toBeUndefined();
  });

  it("never records the provider's response headers", () => {
    const sent = { ...span(), metadata: { runId: 'r', headers: { 'set-cookie': 'x', 'openai-organization': 'acme' } } };
    expect(new SpanCleaner(true).process(sent).metadata).toEqual({ runId: 'r', reasoningTokens: 5 });
  });

  it('removes the instructions unless content is recorded', () => {
    expect(new SpanCleaner(false).process(span()).attributes).not.toHaveProperty('instructions');
    expect(new SpanCleaner(true).process(span()).attributes.instructions).toBe('rules');
  });

  it('keeps reasoning tokens as a note, so they are not counted twice', () => {
    const cleaned = new SpanCleaner(false).process(span());
    expect(cleaned.attributes.usage).toMatchObject({ inputTokens: 10, outputTokens: 8, outputDetails: { text: 3 } });
    expect(cleaned.attributes.usage.outputDetails.reasoning).toBeUndefined();
    expect(cleaned.metadata).toEqual({ runId: 'r', reasoningTokens: 5 });
  });
});

describe('setupLangfuse', () => {
  const config = tracingConfig(KEYS)!;
  let sent: unknown[];

  function langfuse(models: { modelName: string; matchPattern: string }[], status = 200) {
    sent = [];
    jest.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
      if (init?.body) sent.push(JSON.parse(String(init.body)));
      const body = String(url).endsWith('/projects') ? { data: [{ name: 'DataIntel' }] } : { data: models, meta: { totalPages: 1 } };
      return new Response(JSON.stringify(body), { status });
    });
  }
  afterEach(() => jest.restoreAllMocks());

  it('adds a missing price once', async () => {
    langfuse([{ modelName: 'gpt-5.6-luna', matchPattern: '(?i)^(openai/)?(gpt-5.6-luna)$' }]);
    await setupLangfuse(config, 'openai/gpt-6-luna');
    expect(sent).toEqual([priceOf('gpt-6-luna')]);

    langfuse([priceOf('gpt-6-luna')]);
    await setupLangfuse(config, 'openai/gpt-6-luna');
    expect(sent).toEqual([]);
  });

  it('says so when it knows no price, and when the keys are wrong', async () => {
    langfuse([]);
    expect((await setupLangfuse(config, 'openai/some-model')).join(' ')).toContain('no price for some-model');
    expect(sent).toEqual([]);
    langfuse([], 401);
    await expect(setupLangfuse(config, 'openai/gpt-6-luna')).rejects.toThrow(/does not accept these keys/);
  });

  it('prices a million tokens of each kind as OpenAI does', () => {
    const [standard] = priceOf('gpt-6-luna').pricingTiers;
    expect(standard.prices).toEqual({ input: 0.1e-6, input_cached_tokens: 0.01e-6, input_cache_creation: 0.125e-6, output: 0.5e-6 });
  });
});
