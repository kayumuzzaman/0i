/**
 * Exercise 38.3 Solution: LiteLLM Sidecar Client Adapter with Fallbacks
 */

export interface ChatOptions {
  model: string;
  fallbackModel?: string;
  maxRetries?: number;
}

export interface ChatResponse {
  reply: string;
  modelUsed: string;
  attempts: number;
}

export class LiteLlmSidecarAdapter {
  constructor(sidecarEndpoint: string) {
    void sidecarEndpoint; // Config seam for the adapter; dispatch is injected per call.
  }

  async sendChat(
    prompt: string,
    options: ChatOptions,
    mockServerFn?: (
      model: string,
      attempt: number,
    ) => { success: boolean; reply?: string },
  ): Promise<ChatResponse> {
    const maxRetries = options.maxRetries ?? 2;
    let attempts = 0;

    // Try primary model
    for (let i = 0; i <= maxRetries; i++) {
      attempts++;
      const res = mockServerFn
        ? mockServerFn(options.model, attempts)
        : { success: true, reply: `Echo from ${options.model}: ${prompt}` };

      if (res.success && res.reply) {
        return { reply: res.reply, modelUsed: options.model, attempts };
      }
    }

    // Fallback model if primary failed
    if (options.fallbackModel) {
      attempts++;
      const fallbackRes = mockServerFn
        ? mockServerFn(options.fallbackModel, attempts)
        : {
            success: true,
            reply: `Fallback from ${options.fallbackModel}: ${prompt}`,
          };

      if (fallbackRes.success && fallbackRes.reply) {
        return {
          reply: fallbackRes.reply,
          modelUsed: options.fallbackModel,
          attempts,
        };
      }
    }

    throw new Error(`All attempts failed for model ${options.model}`);
  }
}
