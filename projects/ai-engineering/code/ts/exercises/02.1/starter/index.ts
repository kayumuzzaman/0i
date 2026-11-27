export type Check = {
  name: string;
  status: "ok" | "missing" | "optional-missing" | "error";
  detail: string;
  nextStep: string;
};
export type Env = {
  run(
    cmd: string,
    args: string[],
  ): Promise<{ code: number; stdout: string } | null>;
};

const MIN_NODE = 26;

/**
 * Reports whether `node` is installed and new enough.
 *
 * This starter works, but the minimum is fixed at 26. YOUR CHANGE: read it from
 * `argv`. A token of the form `--min-node=N` sets the minimum to N; with no such
 * token the minimum stays 26. Other tokens are ignored.
 *
 * Contract (the tests check exactly this):
 * - node not installed (`env.run` returns null): status "missing", non-empty nextStep.
 * - major version below the minimum: status "error", non-empty nextStep, and a detail
 *   that contains the minimum as a number. Otherwise status "ok", empty nextStep.
 * - N must be a positive whole number written with only the ASCII digits 0-9 ("24").
 *   Anything else throws an Error whose message contains `--min-node`: "abc", "0",
 *   "-1", "+5", "2.5", "1e2", "0x10", "24x", " 24" (a space), "٢٤" (non-ASCII digits)
 *   or an empty value.
 */
export async function nodeCheck(env: Env, argv: string[] = []): Promise<Check> {
  void argv;
  const result = await env.run("node", ["--version"]);
  if (result === null) {
    return {
      name: "node",
      status: "missing",
      detail: "node was not found",
      nextStep: "Install Node (nvm install 26, or nodejs.org).",
    };
  }
  const text = result.stdout.trim();
  const major = Number(/^v?(\d+)\./.exec(text)?.[1]);
  if (!(major >= MIN_NODE)) {
    return {
      name: "node",
      status: "error",
      detail: `${text} is too old; this book needs Node ${MIN_NODE} or later`,
      nextStep: `Install Node ${MIN_NODE} and open a new terminal.`,
    };
  }
  return { name: "node", status: "ok", detail: text, nextStep: "" };
}
