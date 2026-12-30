/**
 * Lab 18: ReAct Agent from Scratch (TypeScript reference solution).
 *
 * The loop executes planned tool calls from a recorded Responses provider or
 * from the legacy mock provider. Reflections are the recorded reasoning items;
 * budgets and cycle detection are enforced by real counters, not by matching
 * authored output strings.
 */

import {
  mergeTurnMessages,
  type ResponsesParams,
  type ResponsesSeam,
  reasoningText,
} from "../../../examples/18/recorded.ts";
import type {
  AgentMessage,
  AgentStatus,
  MockAgentProvider,
  ToolCall,
  ToolDefinition,
  ToolRegistry,
  ToolResult,
} from "../../../shared/agents/index.ts";
import {
  fromResponsesItems,
  toResponsesItems,
  toResponsesTools,
} from "../../../shared/agents/index.ts";

export interface Reflection {
  step: number;
  note: string;
}

export interface StepResult {
  step: number;
  thought?: string;
  plan?: string;
  reflection?: string;
  toolCalls?: ToolCall[];
  observations?: ToolResult[];
  finalAnswer?: string;
}

export type RunStatus = AgentStatus | "cycle_detected";

export interface BudgetUsage {
  steps: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  totalCost: number;
  isExceeded: boolean;
  exceededReason: string | null;
}

export interface RunResult {
  finalAnswer: string;
  steps: StepResult[];
  status: RunStatus;
  totalSteps: number;
  messages: AgentMessage[];
  plan: string;
  reflections: Reflection[];
  budget: BudgetUsage;
  cycle?: { repeatedSignature: string; cycleLength: number };
}

export interface AgentOptions {
  tools: ToolRegistry;
  provider: MockAgentProvider | ResponsesSeam;
  recordedTools?: readonly ToolDefinition[];
  systemPrompt?: string;
  maxSteps?: number;
  maxTokens?: number;
  maxCost?: number;
  detectCycles?: boolean;
}

interface BudgetLimits {
  maxTokens: number;
  maxCost: number;
  inputPrice: number;
  outputPrice: number;
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
    .join(",")}}`;
}

function signature(call: ToolCall): string {
  let args: unknown = call.arguments;
  if (typeof args === "string") {
    try {
      args = JSON.parse(args);
    } catch {
      // Not JSON: compare the raw text. The registry reports the error.
    }
  }
  return `${call.name}:${canonical(args)}`;
}

/** Periodic-cycle detection over canonical tool-call signatures. */
export class CycleDetector {
  private readonly signatures: string[] = [];
  constructor(readonly maxHistory = 50) {}

  record(
    call: ToolCall,
  ):
    | { hasCycle: boolean; cycleLength: number; repeatedSignature: string }
    | undefined {
    this.signatures.push(signature(call));
    if (this.signatures.length > this.maxHistory) this.signatures.shift();
    const n = this.signatures.length;
    for (let period = 1; period <= Math.floor(n / 2); period += 1) {
      const recent = this.signatures.slice(n - period);
      const previous = this.signatures.slice(n - 2 * period, n - period);
      if (recent.every((sig, i) => sig === previous[i])) {
        return {
          hasCycle: true,
          cycleLength: period,
          repeatedSignature: recent[0],
        };
      }
    }
    return undefined;
  }
}

export class ReActAgent {
  readonly tools: ToolRegistry;
  readonly provider: MockAgentProvider | ResponsesSeam;
  readonly recordedTools: readonly ToolDefinition[];
  readonly systemPrompt: string;
  readonly maxSteps: number;
  readonly detectCycles: boolean;
  private readonly limits: BudgetLimits;

  constructor(options: AgentOptions) {
    this.tools = options.tools;
    this.provider = options.provider;
    this.recordedTools = options.recordedTools ?? options.tools.list();
    this.systemPrompt =
      options.systemPrompt ??
      "You are a ReAct agent. First write a short plan in your thinking. " +
        "Then choose actions one at a time. After every tool observation, " +
        "reflect on what it means in your thinking before the next action or final answer.";
    this.maxSteps = options.maxSteps ?? 5;
    this.detectCycles = options.detectCycles ?? false;
    this.limits = {
      maxTokens: options.maxTokens ?? 100_000,
      maxCost: options.maxCost ?? 10,
      inputPrice: 3 / 1_000_000,
      outputPrice: 15 / 1_000_000,
    };
  }

  private isResponsesProvider(): boolean {
    return (
      typeof (this.provider as ResponsesSeam).responses?.create === "function"
    );
  }

  private async nextResponse(messages: AgentMessage[]): Promise<{
    response: AgentMessage;
    inputTokens: number;
    outputTokens: number;
  }> {
    if (this.isResponsesProvider()) {
      const params: ResponsesParams = {
        model: "recorded-fixture",
        input: toResponsesItems(messages) as ResponsesParams["input"],
        tools: toResponsesTools(this.recordedTools),
      };
      const recorded = await (this.provider as ResponsesSeam).responses.create(
        params,
      );
      const response = mergeTurnMessages(fromResponsesItems(recorded.output));
      return {
        response,
        inputTokens: recorded.inputTokens,
        outputTokens: recorded.outputTokens,
      };
    }
    return {
      response: await (this.provider as MockAgentProvider).generateNext(
        messages,
      ),
      inputTokens: 0,
      outputTokens: 0,
    };
  }

  async run(task: string): Promise<RunResult> {
    const messages: AgentMessage[] = [
      { role: "system", content: this.systemPrompt },
      { role: "user", content: task },
    ];
    const steps: StepResult[] = [];
    const reflections: Reflection[] = [];
    const detector = new CycleDetector();
    let plan = "No plan was recorded by the provider.";
    let status: RunStatus = "running";
    let finalAnswer = "";
    let cycle: RunResult["cycle"];
    let currentStep = 0;
    const limits = this.limits;
    // A fresh count for every run: one agent can answer many tasks.
    const usage: BudgetUsage = {
      steps: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      totalCost: 0,
      isExceeded: false,
      exceededReason: null,
    };

    while (currentStep < this.maxSteps) {
      currentStep += 1;
      const { response, inputTokens, outputTokens } =
        await this.nextResponse(messages);

      // Budget accounting runs on every step, with recorded provider usage.
      usage.steps = currentStep;
      usage.inputTokens += inputTokens;
      usage.outputTokens += outputTokens;
      usage.totalTokens += inputTokens + outputTokens;
      usage.totalCost +=
        inputTokens * limits.inputPrice + outputTokens * limits.outputPrice;
      if (usage.totalTokens >= limits.maxTokens) {
        usage.exceededReason = `Token limit reached: ${usage.totalTokens} >= ${limits.maxTokens}`;
      } else if (usage.totalCost >= limits.maxCost) {
        usage.exceededReason = `Cost limit reached: $${usage.totalCost.toFixed(4)}`;
      }
      usage.isExceeded = usage.exceededReason !== null;

      // Reflections are the recorded reasoning, not the final answer text.
      const thought =
        reasoningText(response.reasoningItems ?? []) ||
        response.thinking ||
        (response.content.startsWith("Thought:")
          ? response.content
          : undefined);
      if (currentStep === 1 && thought) plan = thought;
      else if (thought) reflections.push({ step: currentStep, note: thought });

      const calls =
        response.toolCalls && response.toolCalls.length > 0
          ? response.toolCalls
          : undefined;

      if (calls) {
        // Stop before the tools run: no model call will read their results.
        if (usage.isExceeded) {
          status = "budget_exceeded";
          finalAnswer = `Execution stopped: ${usage.exceededReason}.`;
          break;
        }
        let detected: ReturnType<CycleDetector["record"]>;
        if (this.detectCycles) {
          for (const call of calls) {
            detected = detector.record(call);
            if (detected) break;
          }
        }
        if (detected) {
          cycle = {
            repeatedSignature: detected.repeatedSignature,
            cycleLength: detected.cycleLength,
          };
          status = "cycle_detected";
          finalAnswer = `Execution stopped: repeated tool cycle of length ${detected.cycleLength} detected.`;
          break;
        }

        messages.push(response);
        const observations = await this.tools.executeParallel(calls);
        for (const obs of observations) {
          messages.push({
            role: "tool",
            content: obs.isError
              ? `Tool Error: ${obs.error}`
              : JSON.stringify(obs.result),
            toolResult: obs,
          });
        }
        steps.push({
          step: currentStep,
          thought,
          plan: currentStep === 1 ? thought : undefined,
          reflection: currentStep > 1 ? thought : undefined,
          toolCalls: calls,
          observations,
        });
      } else {
        finalAnswer = response.content;
        messages.push(response);
        steps.push({
          step: currentStep,
          thought,
          plan: currentStep === 1 ? thought : undefined,
          reflection: currentStep > 1 ? thought : undefined,
          finalAnswer,
        });
        status = "completed";
        break;
      }
    }

    if (status === "running") {
      status = "budget_exceeded";
      usage.isExceeded = true;
      usage.exceededReason = `maximum steps (${this.maxSteps}) exceeded`;
      finalAnswer = `Execution stopped: maximum steps (${this.maxSteps}) exceeded without reaching a final answer.`;
    }

    return {
      finalAnswer,
      steps,
      status,
      totalSteps: currentStep,
      messages,
      plan,
      reflections,
      budget: usage,
      ...(cycle ? { cycle } : {}),
    };
  }
}
