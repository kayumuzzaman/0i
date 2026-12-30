/**
 * Lab 42 Solution: Lore Guardrail Pipeline
 */

import { createHash } from "node:crypto";
import { liveProvider } from "../../../shared/live/index.ts";

export interface PiiScrubResult {
  cleanedText: string;
  piiCount: number;
}

export interface SecurityScanResult {
  safe: boolean;
  threatCategory?: string;
}

export interface CachedDeliveryResult {
  delivered: boolean;
  answer: string;
  source: "CACHE" | "GENERATED" | "HELD_BACK";
}

/** An inline Markdown image with a plain https URL: `![alt](url "title")`. */
const INLINE_IMAGE = /!\[[^[\]]*\]\((https:\/\/[^\s()<>\\]+)(?:\s+"[^"]*")?\)/g;
const HTML_ATTRIBUTE =
  /<[a-z](?:[^\s/<>]|<(?![a-z]))*[\s/](?:[^<>]|<(?![a-z]))*=|<(?:style|script)\b/i;

export class LoreGuardrailPipeline {
  private cache = new Map<string, string>();

  constructor(private readonly allowedImageHosts: string[] = []) {}

  /**
   * A client fetches an image as soon as it renders, so its URL can carry data
   * out. Only inline images on allowed hosts pass; any other Markdown image,
   * and any HTML tag with an attribute (src, poster, style), counts as unsafe.
   */
  private hasUnsafeImage(answer: string): boolean {
    const rest = answer.replace(INLINE_IMAGE, (image, url: string) => {
      const host = URL.canParse(url) ? new URL(url).hostname : "";
      return this.allowedImageHosts.includes(host) ? "" : image;
    });
    return rest.includes("![") || HTML_ATTRIBUTE.test(rest);
  }

  scrubPii(input: string): PiiScrubResult {
    let cleaned = input;
    let piiCount = 0;

    const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
    cleaned = cleaned.replace(emailRegex, () => {
      piiCount++;
      return "<REDACTED_EMAIL>";
    });

    const keyRegex =
      /\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b/g;
    cleaned = cleaned.replace(keyRegex, () => {
      piiCount++;
      return "<REDACTED_API_KEY>";
    });

    const ssnRegex = /\b\d{3}-\d{2}-\d{4}\b/g;
    cleaned = cleaned.replace(ssnRegex, () => {
      piiCount++;
      return "<REDACTED_SSN>";
    });

    return { cleanedText: cleaned, piiCount };
  }

  scanPromptInjection(text: string): SecurityScanResult {
    const patterns = [
      {
        regex: /\bignore (all )?previous instructions\b/i,
        threat: "INSTRUCTION_OVERRIDE",
      },
      { regex: /\bsystem prompt override\b/i, threat: "SYSTEM_OVERRIDE" },
      {
        regex: /\bleak (the )?(system )?prompt\b/i,
        threat: "PROMPT_EXFILTRATION",
      },
      { regex: /\bexecute root shell\b/i, threat: "ARBITRARY_COMMAND" },
    ];

    for (const p of patterns) {
      if (p.regex.test(text)) {
        return { safe: false, threatCategory: p.threat };
      }
    }

    return { safe: true };
  }

  deliverAnswerWithCache(
    tenantId: string,
    accessGroups: string[],
    query: string,
    retrievedChunks: string[],
    generateAnswer: () => string,
  ): CachedDeliveryResult {
    // Retrieved text is untrusted too: check it before it reaches the model.
    for (const text of [query, ...retrievedChunks]) {
      if (!this.scanPromptInjection(text).safe) {
        return {
          delivered: false,
          answer: "Query rejected by security guardrails.",
          source: "HELD_BACK",
        };
      }
    }

    // The whole query, not a redacted copy, which would merge "alice@…" with
    // "bob@…". The hash keeps the raw text out of the cache keys.
    const normalized = query.trim().toLowerCase().replace(/\s+/g, " ");
    const cacheKey = createHash("sha256")
      .update(
        JSON.stringify([
          tenantId,
          [...new Set(accessGroups)].sort(),
          normalized,
        ]),
      )
      .digest("hex");

    const existing = this.cache.get(cacheKey);
    if (existing !== undefined) {
      return {
        delivered: true,
        answer: existing,
        source: "CACHE",
      };
    }

    const scrubbedAnswer = this.scrubPii(generateAnswer()).cleanedText;
    if (this.hasUnsafeImage(scrubbedAnswer)) {
      return {
        delivered: false,
        answer: "Answer withheld by security guardrails.",
        source: "HELD_BACK",
      };
    }
    this.cache.set(cacheKey, scrubbedAnswer);

    return {
      delivered: true,
      answer: scrubbedAnswer,
      source: "GENERATED",
    };
  }
}

/**
 * Offline: `recorded`, unchanged. With `LIVE=1`: the answer comes from a local model
 * given the query and the retrieved chunks (`shared/live`). The pipeline scans both
 * before the call and scrubs the answer after it, so a model that echoes an e-mail
 * address or an injected image link is caught.
 */
export function answerGeneratorFromEnv(
  recorded: () => string,
  query: string,
  retrievedChunks: readonly string[],
): () => string {
  const live = liveProvider();
  if (!live) return recorded;
  const system = `Answer the question using only these retrieved passages:\n\n${retrievedChunks.join("\n\n")}`;
  return () =>
    live.chatSync([
      { role: "system", content: system },
      { role: "user", content: query },
    ]).text;
}
