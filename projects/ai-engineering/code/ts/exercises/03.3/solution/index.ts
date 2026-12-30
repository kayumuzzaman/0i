export type Manager = "npm" | "pnpm" | "yarn" | "pip" | "uv";
export type InstallCheck = {
  manager: Manager;
  requested: string[];
  flagged: string[];
};

const FORMS: [string[], Manager][] = [
  [["npm", "install"], "npm"],
  [["npm", "i"], "npm"],
  [["npm", "add"], "npm"],
  [["pnpm", "add"], "pnpm"],
  [["pnpm", "install"], "pnpm"],
  [["pnpm", "i"], "pnpm"],
  [["yarn", "add"], "yarn"],
  [["pip", "install"], "pip"],
  [["pip3", "install"], "pip"],
  [["python", "-m", "pip", "install"], "pip"],
  [["python3", "-m", "pip", "install"], "pip"],
  [["uv", "pip", "install"], "uv"],
  [["uv", "add"], "uv"],
];
const VALUE_OPTIONS = new Set([
  "-r",
  "--requirement",
  "--requirements",
  "-e",
  "--editable",
  "-c",
  "--constraint",
  "--constraints",
]);

const isPython = (m: Manager) => m === "pip" || m === "uv";

function isSpec(word: string, manager: Manager): boolean {
  return (
    word.includes("://") ||
    /^(?:\.|\/|~|git\+|file:|github:)/.test(word) ||
    // An npm version never holds a ":" or a "/", so react@npm:other is not "react".
    // The only "/" in a name is the one after a scope.
    (!isPython(manager) &&
      (word.includes(":") || word.replace(/^@[^/]*\//, "").includes("/")))
  );
}

/** True for an option whose value this check would have to read as well. */
function isValueOption(word: string, manager: Manager): boolean {
  return (
    VALUE_OPTIONS.has(word) ||
    /^--(?:requirements?|editable|constraints?)=/.test(word) ||
    // pip and uv also take the value with no space: -rrequirements.txt
    (isPython(manager) && /^-[rec]./.test(word))
  );
}

/** The package name in an install argument, normalised for comparison. */
export function packageName(word: string, manager: Manager): string {
  if (isSpec(word, manager)) return word;
  if (isPython(manager))
    return (word.split(/[[=<>!~;@\s]/)[0] ?? "")
      .toLowerCase()
      .replace(/[-_.]+/g, "-");
  const at = word.indexOf("@", word.startsWith("@") ? 1 : 0);
  return (at < 0 ? word : word.slice(0, at)).toLowerCase();
}

/**
 * Catch slopsquatting before it installs: flag every package an install command
 * names that is not already in the lockfile. The starter's comment lists the rules.
 */
export function checkInstall(
  command: string,
  locked: Iterable<string>,
): InstallCheck {
  const words = command.trim().split(/\s+/);
  const form = FORMS.find(([prefix]) => prefix.every((w, i) => words[i] === w));
  if (!form) throw new Error(`not an install command: ${command}`);
  const [prefix, manager] = form;
  const known = new Set([...locked].map((n) => packageName(n, manager)));
  const requested: string[] = [];
  for (const word of words.slice(prefix.length)) {
    if (isValueOption(word, manager))
      throw new Error(`unsupported option: ${word}`);
    if (word.startsWith("-")) continue;
    const name = packageName(word, manager);
    if (!requested.includes(name)) requested.push(name);
  }
  const flagged = requested.filter((n) => isSpec(n, manager) || !known.has(n));
  return { manager, requested, flagged };
}
