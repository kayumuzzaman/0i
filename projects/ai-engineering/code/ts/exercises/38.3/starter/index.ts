/**
 * Exercise 38.3 Starter: LiteLLM Sidecar Client Adapter with Fallbacks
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
    void sidecarEndpoint; // Part of the exercise API; sidecar calls are a TODO.
  }

  async sendChat(
    _prompt: string,
    _options: ChatOptions,
    _mockServerFn?: (
      model: string,
      attempt: number,
    ) => { success: boolean; reply?: string },
  ): Promise<ChatResponse> {
    // TODO: Implement retry loop with fallback model support
    throw new Error("Not implemented");
  }
}
