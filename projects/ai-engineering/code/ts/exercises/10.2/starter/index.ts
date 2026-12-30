/**
 * Exercise 10.2: a prompt registry that refuses to lie about its history.
 *
 * The shared registry in `shared/prompts` keeps a version history: registering
 * the same content again returns the version it already holds, and different
 * content adds the next version. This exercise puts a stricter rule on top:
 * a version number is a promise, so registering a *different* content under an
 * id and version that already exists is an error, not a silent overwrite.
 *
 * YOUR CHANGE: implement `VersionedRegistry`.
 * - `register(id, parts)` returns the version record for that content.
 *   Registering the latest content of that id again returns the existing
 *   version, unchanged.
 * - Registering different content under an id that has no versions yet creates
 *   version 1.
 * - Registering content that differs from the latest version of an id creates
 *   the next version number and keeps the earlier ones. That holds for older
 *   content too: going back to it is a new version.
 * - `registerVersion(id, version, parts)` pins a version number explicitly. It
 *   refuses with an `Error` whose message is exactly
 *   "version 2 of triage already holds different content" when that version
 *   number is taken by different content, and with an `Error` whose message is
 *   exactly "version 2 of triage does not exist yet" when the version number is
 *   above the next free one. The next free number is allowed and adds that
 *   version.
 *   Registering the *same* content under the same version number is allowed and
 *   returns that version.
 * - `live(id)` reports which versions are live: the ids and version numbers
 *   that are registered, newest first, as `{ id, version }` objects.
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
  /** Register a prompt under an id and return the version record. */
  register(_id: string, _parts: PromptParts): Version {
    throw new Error("not implemented yet");
  }

  /**
   * Pin a version number explicitly.
   *
   * Refuses with an `Error` when that version number is taken by different
   * content ("version N of ID already holds different content") or is above the
   * next free number ("version N of ID does not exist yet").
   */
  registerVersion(_id: string, _version: number, _parts: PromptParts): Version {
    throw new Error("not implemented yet");
  }

  /** Every registered version, in registration order. */
  list(_id?: string): Version[] {
    throw new Error("not implemented yet");
  }

  /** The version with this number, or undefined. */
  get(_id: string, _version: number): Version | undefined {
    throw new Error("not implemented yet");
  }

  /** Which versions are live, newest first. */
  live(): LiveVersion[] {
    throw new Error("not implemented yet");
  }
}

/** The content hash of a prompt's parts: the shared layer's hash, re-exported. */
export { promptHash };
