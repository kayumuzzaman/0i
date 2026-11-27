// A pretend laptop: the five required tools and nothing else. No real command runs.
import type { Env } from "../../labs/02/env.ts";
import { exitCode, render, runDoctor } from "../../labs/02/solution/index.ts";

// #region fake
const answers: Record<string, string> = {
  "node --version": "v26.13.0\n",
  "pnpm --version": "12.18.0\n",
  "python3 --version": "Python 3.13.1\n",
  "uv --version": "uv 0.13.4\n",
  "git --version": "git version 2.50.0\n",
};

const machine: Env = {
  async run(cmd, args) {
    const stdout = answers[`${cmd} ${args.join(" ")}`];
    return stdout === undefined ? null : { code: 0, stdout }; // null = not installed
  },
  environ: {},
  exists: () => true,
  portOpen: async () => false,
  httpStatus: async () => null,
};
// #endregion fake

const checks = await runDoctor(machine);
console.log(render(checks));
console.log(`exit code: ${exitCode(checks)}`);
