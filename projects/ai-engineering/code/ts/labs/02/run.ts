// Run the doctor against YOUR machine: pnpm exec tsx labs/02/run.ts [--solution]
// It reads only version output, port answers and whether keys are set; it makes no
// request beyond http://localhost:11434 and never prints a key's value.
import { fileURLToPath } from "node:url";
import { realEnv } from "./env.ts";

const folder = process.argv.includes("--solution") ? "solution" : "starter";
const { runDoctor, exitCode, render } = await import(`./${folder}/index.ts`);

// The repository root is four folders above this file (code/ts/labs/02).
process.chdir(fileURLToPath(new URL("../../../../", import.meta.url)));
const checks = await runDoctor(realEnv());
console.log(render(checks));
process.exitCode = exitCode(checks);
