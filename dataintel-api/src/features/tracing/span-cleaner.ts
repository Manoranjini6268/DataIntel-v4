interface LiveSpan {
  attributes?: Record<string, any>;
  metadata?: Record<string, any>;
  requestContext?: unknown;
}

/**
 * Last look at a span before it leaves the API. Inputs and outputs are already hidden by the
 * run's own options when content is not recorded; this removes what those options leave in.
 */
export class SpanCleaner {
  readonly name = 'dataintel-span-cleaner';

  constructor(private readonly recordContent: boolean) {}

  process(span?: any): any {
    const live = span as LiveSpan | undefined;
    if (!live) return span;
    // The turn's context holds the datasource with its stored password. It is never recorded.
    live.requestContext = undefined;
    if (live.attributes) {
      const attributes = { ...live.attributes };
      if (!this.recordContent) for (const key of ['instructions', 'prompt', 'tools']) delete attributes[key];
      // Reasoning tokens are part of the output tokens. Sent as their own count, Langfuse adds them to the total again.
      const reasoning = attributes.usage?.outputDetails?.reasoning;
      if (reasoning !== undefined) {
        attributes.usage = { ...attributes.usage, outputDetails: { ...attributes.usage.outputDetails, reasoning: undefined } };
        live.metadata = { ...live.metadata, reasoningTokens: reasoning };
      }
      live.attributes = attributes;
    }
    return span;
  }

  async shutdown(): Promise<void> {}
}
