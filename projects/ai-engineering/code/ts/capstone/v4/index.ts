/**
 * Lore Capstone v4 = v3 + a real process sandbox, recorded multimodal seams and
 * idempotent ambient digests.
 *
 * The sandbox is the shared OS-process boundary from code/ts/shared/sandbox: a shell-free
 * argv, a new temporary working directory for each run, a scrubbed environment, a timeout
 * and (on macOS) a Seatbelt profile that denies writes outside the workdir and all network
 * access. There is no regex denylist anywhere in this version.
 */
import { createHash } from "node:crypto";
import {
  applyAccessFilter,
  type ScoredId,
} from "../../shared/retrieval/index.ts";
import {
  createSandbox,
  DENIED_EXIT_CODE,
  type SandboxCommand,
  type SandboxOptions,
  TIMEOUT_EXIT_CODE,
} from "../../shared/sandbox/index.ts";
import {
  ACCESS,
  AccessDeniedError,
  type AppOptions,
  createApp as createV3App,
  createService as createV3Service,
  HeldBackError,
  jsonBody,
  type LoreService,
  requireScope,
  type ServiceOptions,
} from "../v3/index.ts";

export {
  DENIED_EXIT_CODE,
  TIMEOUT_EXIT_CODE,
} from "../../shared/sandbox/index.ts";
export * from "../v3/index.ts";

export const VERSION = "v4" as const;
export const V4_CAPABILITIES = [
  "sandbox.process-boundary",
  "media.recorded-seams",
  "ambient.idempotent-digest",
] as const;

export interface SandboxExecutionResult {
  success: boolean;
  stdout: string;
  stderr: string;
  exitCode: number;
  error?: string;
  executionTimeMs: number;
  enforcement: "seatbelt" | "process-only";
}

/**
 * Policy wrapper: the shared sandbox is the boundary; this only picks an argv allowlist.
 *
 * Every run gets a sandbox of its own, closed when the run ends. One sandbox for the whole
 * service would keep one user's files for the next user of any tenant.
 */
export class LoreSandboxExecutor {
  private readonly options: SandboxOptions;

  constructor(options: { timeoutMs?: number } = {}) {
    this.options = {
      timeoutMs: options.timeoutMs ?? 1000,
      allowedCommands: [
        "echo",
        "cat",
        "printf",
        "node",
        "python3",
        "true",
        "false",
      ],
    };
  }

  async execute(
    command: SandboxCommand,
    input = "",
  ): Promise<SandboxExecutionResult> {
    const sandbox = createSandbox(this.options);
    try {
      const result = await sandbox.run(command, input);
      return {
        success: result.exitCode === 0,
        stdout: result.stdout,
        stderr: result.stderr,
        exitCode: result.exitCode,
        error:
          result.exitCode === DENIED_EXIT_CODE
            ? "Command denied by the process sandbox"
            : result.exitCode === TIMEOUT_EXIT_CODE
              ? "Command exceeded its wall-clock deadline"
              : undefined,
        executionTimeMs: result.durationMs,
        enforcement: sandbox.enforcement,
      };
    } finally {
      sandbox.close();
    }
  }
}

export interface AudioTranscriptResult {
  text: string;
  durationSeconds: number;
  confidence: number;
}

export interface VisionDescriptionResult {
  description: string;
  tags: string[];
}

export interface AmbientEvent {
  source: string;
  summary: string;
  timestamp: number;
  requiredGroup?: string;
}

export interface AmbientDigestResult {
  digestId: string;
  tenantId: string;
  summary: string;
  sourcesCount: number;
  status: "DRAFT_READY";
}

export class LoreMultimodalProcessor {
  constructor(private readonly service: LoreService) {}

  async transcribeAudio(
    tenantId: string,
    audioBase64: string,
    language = "en",
  ): Promise<AudioTranscriptResult> {
    const bytes = Buffer.from(audioBase64, "base64").length;
    if (bytes === 0) throw new Error("Empty audio buffer");
    const response = await this.service.complete({
      purpose: "transcription",
      model: "recorded-stt",
      tenantId,
      messages: [{ role: "user", content: `${language}:${bytes}` }],
    });
    return {
      text: response.tokens.join(""),
      durationSeconds: Math.max(1, Math.round(bytes / 16000)),
      confidence: Number(response.metadata?.confidence ?? 0),
    };
  }

  async describeImage(
    tenantId: string,
    imageBase64: string,
    prompt: string,
  ): Promise<VisionDescriptionResult> {
    const bytes = Buffer.from(imageBase64, "base64").length;
    if (bytes === 0) throw new Error("Empty image buffer");
    const response = await this.service.complete({
      purpose: "vision",
      model: "recorded-vlm",
      tenantId,
      messages: [{ role: "user", content: `${prompt}:${bytes}` }],
    });
    return {
      description: response.tokens.join(""),
      tags: (response.metadata?.tags as string[] | undefined) ?? [],
    };
  }
}

export class LoreAmbientService {
  private readonly digests = new Map<string, AmbientDigestResult>();

  constructor(private readonly service: LoreService) {}

  async runAmbientDigest(
    tenantId: string,
    events: AmbientEvent[],
    idempotencyKey: string,
    userGroups: string[],
  ): Promise<AmbientDigestResult> {
    // Every tenant may use the same key for the same hour, and users with other groups
    // see other events: a stored digest belongs to the tenant, the groups and the key.
    const lookup = JSON.stringify([
      tenantId,
      [...new Set(userGroups)].sort(),
      idempotencyKey,
    ]);
    const stored = this.digests.get(lookup);
    if (stored) return stored;
    // Ambient jobs are not part of a user's session: filter through the same
    // deny-by-default boundary before an event may reach a recording.
    const candidates: ScoredId[] = events.map((e, i) => ({
      id: `${i}`,
      score: 1,
      tenantId,
      accessGroups: e.requiredGroup ? [e.requiredGroup] : ["tenant"],
    }));
    const permitted = applyAccessFilter(candidates, [...userGroups, "tenant"], {
      tenantId,
    });
    const visible = permitted.map((c) => events[Number(c.id)] as AmbientEvent);
    const response = await this.service.complete({
      purpose: "ambient-digest",
      model: "recorded-summariser",
      tenantId,
      messages: [
        {
          role: "user",
          content: visible.map((e) => `[${e.source}] ${e.summary}`).join("\n"),
        },
      ],
    });
    const digest: AmbientDigestResult = {
      digestId: `digest_${tenantId}_${createHash("sha256")
        .update(lookup)
        .digest("hex")
        .slice(0, 12)}`,
      tenantId,
      summary: response.tokens.join(""),
      sourcesCount: visible.length,
      status: "DRAFT_READY",
    };
    this.digests.set(lookup, digest);
    return digest;
  }
}

export const sandboxOf = (service: LoreService): LoreSandboxExecutor =>
  service.state.sandbox as LoreSandboxExecutor;
export const mediaOf = (service: LoreService): LoreMultimodalProcessor =>
  service.state.media as LoreMultimodalProcessor;
export const ambientOf = (service: LoreService): LoreAmbientService =>
  service.state.ambient as LoreAmbientService;

export function createService(options: ServiceOptions = {}): LoreService {
  const service = createV3Service(options);
  service.capabilities.push(...V4_CAPABILITIES);
  service.scopes.push("sandbox:run", "media:read", "ambient:run");
  service.state.sandbox = new LoreSandboxExecutor();
  service.state.media = new LoreMultimodalProcessor(service);
  service.state.ambient = new LoreAmbientService(service);
  return service;
}

export function createApp(
  options: AppOptions = { service: createService() },
): HonoApp {
  return createV3App({
    service: options.service,
    extend(app, svc) {
      app.post("/sandbox/run", requireScope(svc, "sandbox:run"), async (c) => {
        const body = await jsonBody<{
          argv?: string[];
          input?: string;
          tenantId?: string;
        }>(c);
        if (!Array.isArray(body.argv) || body.argv.length === 0) {
          return c.json({ error: "argv must be a non-empty array" }, 400);
        }
        const session = c.get("session");
        if (body.tenantId && body.tenantId !== session.tenantId) {
          return c.json({ error: ACCESS.denied }, 403);
        }
        const result = await sandboxOf(svc).execute(
          { argv: body.argv.map(String) },
          body.input ?? "",
        );
        svc.stream.emit(session, "sandbox", {
          exitCode: result.exitCode,
          enforcement: result.enforcement,
        });
        return c.json(result, result.success ? 200 : 400);
      });

      app.post(
        "/media/transcribe",
        requireScope(svc, "media:read"),
        async (c) => {
          const body = await jsonBody<{
            audioBase64?: string;
            language?: string;
          }>(c);
          // Text that is not base64 decodes to nothing.
          const { audioBase64 = "", language } = body;
          if (Buffer.from(audioBase64, "base64").length === 0)
            return c.json({ error: "audioBase64 is required" }, 400);
          try {
            return c.json(
              await mediaOf(svc).transcribeAudio(
                c.get("session").tenantId,
                audioBase64,
                language,
              ),
            );
          } catch (error) {
            if (
              error instanceof AccessDeniedError ||
              error instanceof HeldBackError
            )
              throw error;
            return c.json({ error: "upstream provider unavailable" }, 502);
          }
        },
      );

      app.post(
        "/ambient/digest",
        requireScope(svc, "ambient:run"),
        async (c) => {
          const session = c.get("session");
          const body = await jsonBody<{
            tenantId?: string;
            events?: AmbientEvent[];
          }>(c);
          const key = c.req.header("X-Idempotency-Key");
          if (!key || !Array.isArray(body.events)) {
            return c.json(
              { error: "X-Idempotency-Key and events are required" },
              400,
            );
          }
          const tenantId = body.tenantId ?? session.tenantId;
          try {
            svc.assertTenant(session, tenantId);
          } catch (error) {
            return c.json({ error: (error as Error).message }, 403);
          }
          try {
            return c.json(
              await ambientOf(svc).runAmbientDigest(
                tenantId,
                body.events,
                key,
                session.accessGroups,
              ),
            );
          } catch (error) {
            if (
              error instanceof AccessDeniedError ||
              error instanceof HeldBackError
            )
              throw error;
            return c.json({ error: "upstream provider unavailable" }, 502);
          }
        },
      );

      options.extend?.(app, svc);
    },
  });
}

type HonoApp = ReturnType<typeof createV3App>;
