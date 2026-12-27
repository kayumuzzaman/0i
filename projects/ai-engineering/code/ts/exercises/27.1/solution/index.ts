/**
 * Exercise 27.1: ChatML Formatter
 * Validates and formats role/content objects into ChatML tokens with proper start and end markers.
 */

export interface ChatMessage {
  role: "system" | "user" | "assistant" | string;
  content: string;
}

const ALLOWED_ROLES = new Set(["system", "user", "assistant"]);

export function formatChatMessage(message: ChatMessage): string {
  if (!message || typeof message !== "object") {
    throw new Error("Message must be an object");
  }
  const role = message.role ? message.role.trim().toLowerCase() : "";
  if (!ALLOWED_ROLES.has(role)) {
    throw new Error(
      `Invalid role '${message.role}'. Allowed roles: system, user, assistant`,
    );
  }
  if (
    !message.content ||
    typeof message.content !== "string" ||
    message.content.trim().length === 0
  ) {
    throw new Error("Message content cannot be empty");
  }
  // The content is kept exactly as written: in training data the whitespace
  // is part of the target (indented code, a trailing newline).
  return `<|im_start|>${role}\n${message.content}<|im_end|>`;
}

export function formatChatML(messages: ChatMessage[]): string {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("Messages must be a non-empty array");
  }
  return messages.map((m) => formatChatMessage(m)).join("\n");
}
