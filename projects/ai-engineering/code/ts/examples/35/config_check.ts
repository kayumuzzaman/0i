// Chapter 35: configuration and secrets for an LLM service, checked at start-up.
//
// 1. Every setting is read from the environment and checked before the service
//    takes traffic. All problems are reported at once, and the process refuses
//    to start rather than fail on the first request.
// 2. The secret (the provider key) is read, used and never printed. Log lines
//    pass through a redactor that masks the key's value and anything shaped
//    like a provider key.
// 3. The settings that change what the model does are hashed into a release
//    id, so a log line, an eval run and a dashboard can say which release they
//    saw. The secret is not part of the hash.
//
// The environments are EXAMPLE data; the key values are fake. The Python twin,
// config_check.py, prints the same.
import { createHash } from "node:crypto";

const PROVIDERS = ["anthropic", "openai", "ollama"];
// A moving alias can change under a running service. Refuse these.
const ALIAS_PATTERN = /(-latest|:latest)$/;
const KEY_SHAPE = /\b(sk-[A-Za-z0-9_-]{8,})/g;

type Env = Record<string, string | undefined>;

export interface ServiceConfig {
  provider: string;
  modelId: string;
  promptVersion: string;
  temperature: number | null; // null: not sent, because many current models refuse it
  maxTokens: number;
  timeoutMs: number;
  apiKey: string; // the secret: used, never printed
}

/**
 * What decides the model's behaviour. Not the key, not the timeout.
 * A service with tools or retrieval adds a version of each here.
 */
export function releaseSettings(c: ServiceConfig): Record<string, unknown> {
  return {
    max_tokens: c.maxTokens,
    model_id: c.modelId,
    prompt_version: c.promptVersion,
    provider: c.provider,
    temperature: c.temperature,
  };
}

export function releaseId(c: ServiceConfig): string {
  // Keys are already in sorted order, so this matches Python's sort_keys.
  const text = JSON.stringify(releaseSettings(c));
  return createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);
}

function num(env: Env, name: string, problems: string[]): number | null {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") {
    problems.push(`${name} is missing`);
    return null;
  }
  const value = Number(raw);
  if (Number.isNaN(value)) {
    problems.push(`${name} is not a number: '${raw}'`);
    return null;
  }
  return value;
}

/** Return the config, or null and every problem found. */
export function loadConfig(env: Env): [ServiceConfig | null, string[]] {
  const problems: string[] = [];
  const provider = env.LLM_PROVIDER ?? "";
  if (!PROVIDERS.includes(provider)) {
    problems.push(
      `LLM_PROVIDER must be one of ${PROVIDERS.join(", ")}, not '${provider}'`,
    );
  }
  const modelId = env.LLM_MODEL_ID ?? "";
  if (modelId === "") problems.push("LLM_MODEL_ID is missing");
  else if (ALIAS_PATTERN.test(modelId)) {
    problems.push(
      `LLM_MODEL_ID '${modelId}' is a moving alias; pin a model id`,
    );
  }
  const promptVersion = env.PROMPT_VERSION ?? "";
  if (!/^v\d+\.\d+\.\d+$/.test(promptVersion)) {
    problems.push(
      `PROMPT_VERSION must look like v1.2.3, not '${promptVersion}'`,
    );
  }
  // Optional: leave it out for a model that refuses the setting (Chapter 5).
  const temperature = env.LLM_TEMPERATURE
    ? num(env, "LLM_TEMPERATURE", problems)
    : null;
  if (temperature !== null && !(temperature >= 0 && temperature <= 1)) {
    problems.push(
      `LLM_TEMPERATURE must be between 0 and 1, not ${temperature}`,
    );
  }
  const maxTokens = num(env, "LLM_MAX_TOKENS", problems);
  if (
    maxTokens !== null &&
    (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 8192)
  ) {
    problems.push(
      `LLM_MAX_TOKENS must be a whole number from 1 to 8192, not ${maxTokens}`,
    );
  }
  const timeout = num(env, "LLM_TIMEOUT_MS", problems);
  if (timeout !== null && !(timeout >= 1000 && timeout <= 120000)) {
    problems.push(`LLM_TIMEOUT_MS must be from 1000 to 120000, not ${timeout}`);
  }
  const apiKey = env.LLM_API_KEY ?? "";
  if ((provider === "anthropic" || provider === "openai") && apiKey === "") {
    problems.push("LLM_API_KEY is missing (needed for a hosted provider)");
  }
  if (problems.length > 0 || maxTokens === null || timeout === null) {
    return [null, problems];
  }
  return [
    {
      provider,
      modelId,
      promptVersion,
      temperature,
      maxTokens,
      timeoutMs: timeout,
      apiKey,
    },
    [],
  ];
}

/** Mask known secret values, then anything shaped like a provider key. */
export function redact(line: string, secrets: string[]): string {
  let out = line;
  for (const secret of secrets)
    if (secret) out = out.split(secret).join("[REDACTED]");
  return out.replace(KEY_SHAPE, "[REDACTED]");
}

function main(): void {
  const good: Env = {
    LLM_PROVIDER: "anthropic",
    LLM_MODEL_ID: "claude-sonnet-5-5",
    PROMPT_VERSION: "v3.2.0",
    LLM_MAX_TOKENS: "1024",
    LLM_TIMEOUT_MS: "30000",
    LLM_API_KEY: "sk-ant-EXAMPLE0000fakekey",
  };
  console.log("== 1. a good environment");
  const [config] = loadConfig(good);
  if (!config) throw new Error("the good environment must load");
  console.log(
    `provider=${config.provider} model=${config.modelId} prompt=${config.promptVersion}`,
  );
  console.log(`release id: ${releaseId(config)}`);

  console.log("== 2. the same release with a new key and a longer timeout");
  const [rotated] = loadConfig({
    ...good,
    LLM_API_KEY: "sk-ant-EXAMPLE1111rotated",
    LLM_TIMEOUT_MS: "45000",
  });
  if (!rotated) throw new Error("the rotated environment must load");
  const same = releaseId(rotated) === releaseId(config) ? "same" : "different";
  console.log(`release id: ${releaseId(rotated)} (${same} release)`);

  console.log("== 3. a new prompt version is a new release");
  const [bumped] = loadConfig({ ...good, PROMPT_VERSION: "v3.3.0" });
  if (!bumped) throw new Error("the bumped environment must load");
  console.log(`release id: ${releaseId(bumped)}`);

  console.log(
    "== 4. a broken environment: every problem, then refuse to start",
  );
  const [none, problems] = loadConfig({
    LLM_PROVIDER: "anthropic",
    LLM_MODEL_ID: "claude-sonnet-latest",
    PROMPT_VERSION: "3.2",
    LLM_MAX_TOKENS: "1024.5",
    LLM_TIMEOUT_MS: "300",
  });
  if (none !== null) throw new Error("the broken environment must not load");
  for (const problem of problems) console.log(`  - ${problem}`);
  console.log(`start-up refused: ${problems.length} problems`);

  console.log("== 5. log lines pass through the redactor");
  const lines = [
    `calling ${config.provider} with key ${config.apiKey}`,
    "upstream echoed: invalid x-api-key sk-proj-EXAMPLE9999leaked",
    `release ${releaseId(config)} answered in 812 ms`,
  ];
  for (const line of lines) console.log(`  ${redact(line, [config.apiKey])}`);
}

main();
