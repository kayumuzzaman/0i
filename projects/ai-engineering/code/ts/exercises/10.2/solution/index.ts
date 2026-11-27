/**
 * Exercise 10.2, the reference solution: a prompt registry that refuses to lie
 * about its history.
 *
 * The content hash comes from the shared layer (`shared/prompts`), so a version
 * is identified the same way everywhere in the book.
 */
import {
  type PromptParts,
  type PromptVersion,
  promptHash,
} from "../../../shared/prompts/index.ts";

/** One registered version of a prompt. */
export type Version = PromptVersion;

/** A live version, as `live` reports it. */
export type LiveVersion = { id: string; version: number };

export class VersionedRegistry {
  readonly #versions: Version[] = [];

  /** Register a prompt under an id and return the version record. */
  register(id: string, parts: PromptParts): Version {
    const hash = promptHash(parts);
    const mine = this.#versions.filter((version) => version.id === id);
    const latest = mine.at(-1);
    if (latest && latest.hash === hash) return latest;
    const version: Version = {
      id,
      version: mine.length + 1,
      hash,
      parts,
    };
    this.#versions.push(version);
    return version;
  }

  /**
   * Pin a version number explicitly.
   *
   * Refuses with an `Error` when that version number is taken by different
   * content ("version N of ID already holds different content") or is above the
   * highest one registered ("version N of ID does not exist yet").
   */
  registerVersion(id: string, version: number, parts: PromptParts): Version {
    const hash = promptHash(parts);
    const mine = this.#versions.filter((entry) => entry.id === id);
    const taken = mine.find((entry) => entry.version === version);
    if (taken) {
      if (taken.hash === hash) return taken;
      throw new Error(
        `version ${version} of ${id} already holds different content`,
      );
    }
    if (version > mine.length + 1) {
      throw new Error(`version ${version} of ${id} does not exist yet`);
    }
    const record: Version = { id, version, hash, parts };
    this.#versions.push(record);
    return record;
  }

  /** Every registered version, in registration order. */
  list(id?: string): Version[] {
    if (id === undefined) return [...this.#versions];
    return this.#versions.filter((entry) => entry.id === id);
  }

  /** The version with this number, or undefined. */
  get(id: string, version: number): Version | undefined {
    return this.#versions.find(
      (entry) => entry.id === id && entry.version === version,
    );
  }

  /** Which versions are live, newest first. */
  live(): LiveVersion[] {
    return [...this.#versions]
      .reverse()
      .map((entry) => ({ id: entry.id, version: entry.version }));
  }
}

/** The content hash of a prompt's parts: the shared layer's hash, re-exported. */
export { promptHash };
