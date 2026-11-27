import { fileURLToPath } from "node:url";
import { repoFromDir } from "./repo.ts";

const args = process.argv.slice(2);
if (args.some((x) => x !== "--solution") || args.length > 1)
  throw new Error("usage: run.ts [--solution]");
const folder = args.includes("--solution") ? "solution" : "starter";
const { scoreReadiness } = await import(`./${folder}/index.ts`);

// #region report
const repos = [
  ["before", fileURLToPath(new URL("fixture/before", import.meta.url))],
  ["after", fileURLToPath(new URL(`${folder}/repo`, import.meta.url))],
] as const;
for (const [label, dir] of repos) {
  const { score, items } = scoreReadiness(repoFromDir(dir));
  console.log(`${label}: ${score}/100`);
  for (const item of items)
    console.log(
      `  ${item.passed ? "[x]" : "[ ]"} ${item.id.padEnd(26)} ${String(item.weight).padStart(2)}`,
    );
}
// #endregion report
