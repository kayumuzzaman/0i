/**
 * The shared prompt registry: a prompt's version history, kept so that a
 * ticket can be re-triaged with an older prompt and the difference measured.
 *
 * The Python twin lives in `code/py/shared/prompts/registry.py`. The two agree
 * name for name, argument for argument, and value for value.
 *
 * Everything here is pure: no clock, no I/O, no network, no dependencies. The
 * registry is an in-memory list of versions; nothing is written to disk.
 */

import { type PromptParts, promptHash } from "./builder.ts";

/** One registered version of a prompt. */
export type PromptVersion = {
  /** The id the prompt was registered under. */
  id: string;
  /** The version number, counting from 1 for each id. */
  version: number;
  /**
   * The content hash of the prompt's parts: a 64-bit FNV-1a digest, sixteen
   * lowercase hex characters. Two registrations with the same hash hold the
   * same prompt.
   */
  hash: string;
  /** The prompt's parts, exactly as they were registered. */
  parts: PromptParts;
};

/**
 * A registry of prompt versions.
 *
 * **The rules.**
 * - `register(id, parts)` adds a version and returns it.
 * - Registering the same content again under the same id does **not** create a
 *   duplicate: the registry returns the version it already holds.
 * - Registering different content under the same id creates the next version.
 *   The earlier versions stay, so the history is inspectable.
 * - `get(id)` returns the latest version, or `undefined` for an id that was
 *   never registered.
 * - `list()` returns every version, in registration order. `list(id)` returns
 *   only that id's versions.
 */
export class PromptRegistry {
  readonly #versions: PromptVersion[] = [];

  /**
   * Register a prompt under an id and return the version record.
   *
   * Registering content that is already the latest version for that id returns
   * that version unchanged; registering different content adds the next
   * version.
   */
  register(id: string, parts: PromptParts): PromptVersion {
    if (typeof id !== "string" || id.trim().length === 0) {
      throw new TypeError("id must be a nonempty string");
    }
    if (parts === null || typeof parts !== "object") {
      throw new TypeError("expected a PromptParts object");
    }
    const hash = promptHash(parts);
    const versions = this.#versions.filter((version) => version.id === id);
    const latest = versions.at(-1);
    if (latest && latest.hash === hash) return latest;
    const version: PromptVersion = {
      id,
      version: versions.length + 1,
      hash,
      parts,
    };
    this.#versions.push(version);
    return version;
  }

  /**
   * The latest version registered under `id`, or `undefined` when the id is
   * unknown.
   *
   * Pass a `version` number to fetch that exact version instead.
   */
  get(id: string, version?: number): PromptVersion | undefined {
    if (typeof id !== "string") {
      throw new TypeError("id must be a string");
    }
    const versions = this.#versions.filter((entry) => entry.id === id);
    if (version === undefined) return versions.at(-1);
    if (!Number.isInteger(version) || version < 1) {
      throw new RangeError("version must be a positive integer");
    }
    return versions.find((entry) => entry.version === version);
  }

  /**
   * Every registered version, in registration order. With an `id`, only that
   * id's versions, oldest first.
   */
  list(id?: string): PromptVersion[] {
    if (id === undefined) return [...this.#versions];
    if (typeof id !== "string") {
      throw new TypeError("id must be a string");
    }
    return this.#versions.filter((entry) => entry.id === id);
  }

  /** How many versions are registered, for all ids or for one id. */
  count(id?: string): number {
    return this.list(id).length;
  }

  /** The ids that have at least one version, in first-registration order. */
  ids(): string[] {
    const seen: string[] = [];
    for (const version of this.#versions) {
      if (!seen.includes(version.id)) seen.push(version.id);
    }
    return seen;
  }
}
