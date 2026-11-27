// A key is reported as present or absent. Its value never reaches the output.
import type { Env } from "../../labs/02/env.ts";
import { render, runDoctor } from "../../labs/02/solution/index.ts";

// #region keys
const FAKE_KEY = "sk-fake-not-a-real-key-0000"; // EXAMPLE value, not a credential

const machine: Env = {
  async run() {
    return null; // nothing installed; only the keys matter here
  },
  environ: { ANTHROPIC_API_KEY: FAKE_KEY }, // OPENAI_API_KEY is left unset
  exists: () => false,
  portOpen: async () => false,
  httpStatus: async () => null,
};
// #endregion keys

const checks = await runDoctor(machine);
const keyLines = render(checks)
  .split("\n")
  .filter((line) => line.includes("-key"));
console.log(keyLines.join("\n"));
console.log(`value in output: ${render(checks).includes(FAKE_KEY)}`);
