/**
 * A chat that keeps its history on OpenAI's servers with the Responses API.
 *
 * `post(body)` sends one POST /v1/responses request and resolves to the parsed JSON
 * response. The tests pass a fake, so no key or network is needed.
 *
 * Contract (the tests check exactly this):
 * - `send(text)` rejects with an Error for blank text, without calling `post`.
 * - The body is {model, input: text, store: true}, plus `instructions` when the
 *   conversation has them (top-level instructions do not carry over, so send them on
 *   every turn), plus `previous_response_id` once there is an earlier response.
 * - A response whose `status` is not "completed" rejects with an Error whose message
 *   contains that status; a response without a string `id` rejects with an Error.
 *   In both cases `responseId` keeps its previous value.
 * - On success, `responseId` becomes the response's `id`, and `send` resolves to the
 *   text of every `output_text` part inside `message` items, joined in order.
 * - An error from `post` propagates unchanged and is not retried.
 * - `reset()` forgets the chain, so the next turn starts a new conversation.
 */
export type Post = (body: Record<string, unknown>) => Promise<unknown>;

export class Conversation {
  responseId: string | undefined;

  constructor(
    private readonly post: Post,
    private readonly model: string,
    private readonly instructions?: string,
  ) {}

  async send(text: string): Promise<string> {
    void [this.post, this.model, this.instructions, text];
    throw new Error(
      "not implemented yet: build the request, call post, read the reply",
    );
  }

  reset(): void {
    throw new Error("not implemented yet");
  }
}
