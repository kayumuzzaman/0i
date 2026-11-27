import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { connect } from "node:net";

// #region env
/** What a check can report. Optional tools stop at "optional-missing". */
export type Status = "ok" | "missing" | "optional-missing" | "error";

export type Check = {
  name: string;
  status: Status;
  detail: string;
  /** What to do next. Empty only when status is "ok". */
  nextStep: string;
};

export type RunResult = { code: number; stdout: string };

/**
 * Everything the doctor may touch. Tests pass a fake, so no real tool,
 * port or network is needed; `realEnv()` is what `run.ts` uses.
 */
export type Env = {
  /** Run a command. `null` means the command is not installed. */
  run(cmd: string, args: string[]): Promise<RunResult | null>;
  /** Environment variables. Check presence only; never print one. */
  environ: Record<string, string | undefined>;
  /** Does this path exist (from the repository root)? */
  exists(path: string): boolean;
  /** Can a TCP connection to host:port be opened? */
  portOpen(host: string, port: number): Promise<boolean>;
  /** HTTP status of a GET, or `null` if nothing answered. */
  httpStatus(url: string): Promise<number | null>;
};

// #endregion env

/** These five must be present for any lab to run. Everything else is optional. */
export const REQUIRED = ["node", "pnpm", "python", "uv", "git"] as const;

export function realEnv(): Env {
  return {
    run: (cmd, args) =>
      new Promise((resolve) => {
        execFile(cmd, args, { timeout: 8000 }, (error, stdout) => {
          if (!error) return resolve({ code: 0, stdout: String(stdout) });
          const code = (error as NodeJS.ErrnoException).code;
          if (code === "ENOENT") return resolve(null);
          resolve({
            code: typeof code === "number" ? code : 1,
            stdout: String(stdout),
          });
        });
      }),
    environ: process.env,
    exists: (path) => existsSync(path),
    portOpen: (host, port) =>
      new Promise((resolve) => {
        const socket = connect({ host, port, timeout: 1000 });
        socket.once("connect", () => {
          socket.destroy();
          resolve(true);
        });
        socket.once("timeout", () => {
          socket.destroy();
          resolve(false);
        });
        socket.once("error", () => resolve(false));
      }),
    httpStatus: async (url) => {
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(1500),
        });
        return response.status;
      } catch {
        return null;
      }
    },
  };
}
