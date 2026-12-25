/**
 * Exercise 22.1: Permission Mode Classifier (Warm-up).
 *
 * Classify actions into "auto", "ask", or "deny" permission modes based on
 * least privilege and risk profile.
 */

export type PermissionMode = "auto" | "ask" | "deny";

export class PermissionClassifier {
  /**
   * Classify a shell command or SQL query into auto, ask, or deny.
   *
   * Look at every word: `cat README.md /etc/passwd` and `git branch -D main` start
   * like read-only commands and are not.
   */
  classify(_action: string): PermissionMode {
    // TODO: implement classification rules
    return "ask";
  }
}
