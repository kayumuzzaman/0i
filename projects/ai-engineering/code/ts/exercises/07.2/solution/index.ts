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

type Part = { type?: unknown; text?: unknown };
type Item = { type?: unknown; content?: unknown };

export class Conversation {
  responseId: string | undefined;

  constructor(
    private readonly post: Post,
    private readonly model: string,
    private readonly instructions?: string,
  ) {}

  async send(text: string): Promise<string> {
    if (!text.trim()) throw new Error("say something first");
    const body: Record<string, unknown> = {
      model: this.model,
      input: text,
      store: true,
    };
    if (this.instructions) body.instructions = this.instructions;
    if (this.responseId) body.previous_response_id = this.responseId;

    const response = (await this.post(body)) as {
      id?: unknown;
      status?: unknown;
      output?: unknown;
    };
    if (response.status !== "completed") {
      throw new Error(
        `response ${String(response.status)}: not a finished answer`,
      );
    }
    if (typeof response.id !== "string") throw new Error("response has no id");

    const items = Array.isArray(response.output)
      ? (response.output as Item[])
      : [];
    const reply = items
      .filter((item) => item.type === "message" && Array.isArray(item.content))
      .flatMap((item) => item.content as Part[])
      .filter(
        (part) => part.type === "output_text" && typeof part.text === "string",
      )
      .map((part) => part.text as string)
      .join("");
    this.responseId = response.id;
    return reply;
  }

  reset(): void {
    this.responseId = undefined;
  }
}
