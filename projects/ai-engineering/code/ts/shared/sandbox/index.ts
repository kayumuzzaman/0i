/**
 * The shared process sandbox, TypeScript track.
 *
 * Import from a chapter example, a lab, an exercise or a project:
 *
 * ```ts
 * import { createSandbox } from "../../../shared/sandbox/index.ts";
 * const sandbox = createSandbox({ timeoutMs: 1000 });
 * const result = await sandbox.run({ argv: ["python3", "-c", "print(42)"] });
 * ```
 *
 * The Python twin is `shared.sandbox.create_sandbox(...)` with snake_case
 * options and a `SandboxResult(exit_code, stdout, stderr, duration_ms)`.
 */

export {
  createSandbox,
  DEFAULT_ALLOWED_COMMANDS,
  DENIED_EXIT_CODE,
  OUTPUT_LIMIT_EXIT_CODE,
  type Sandbox,
  type SandboxCommand,
  type SandboxOptions,
  type SandboxResult,
  TIMEOUT_EXIT_CODE,
  tokenize,
} from "./sandbox.ts";
