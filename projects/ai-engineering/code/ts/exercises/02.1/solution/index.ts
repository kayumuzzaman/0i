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

const DEFAULT_MIN_NODE = 26;

/** Read `--min-node=N` from argv; default 26. */
function minNode(argv: string[]): number {
  let min = DEFAULT_MIN_NODE;
  for (const token of argv) {
    if (!token.startsWith("--min-node=")) continue;
    const value = token.slice("--min-node=".length);
    if (!/^[1-9][0-9]*$/.test(value)) {
      throw new Error(
        `--min-node must be a positive whole number, got "${value}"`,
      );
    }
    min = Number(value);
  }
  return min;
}

/**
 * Reports whether `node` is installed and new enough.
 *
 * A token `--min-node=N` in `argv` sets the minimum to N (default 26); N must be a
 * positive whole number written with only the ASCII digits 0-9, or an Error mentioning
 * `--min-node` is thrown.
 */
export async function nodeCheck(env: Env, argv: string[] = []): Promise<Check> {
  const min = minNode(argv);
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
  if (!(major >= min)) {
    return {
      name: "node",
      status: "error",
      detail: `${text} is too old; this book needs Node ${min} or later`,
      nextStep: `Install Node ${min} and open a new terminal.`,
    };
  }
  return { name: "node", status: "ok", detail: text, nextStep: "" };
}
