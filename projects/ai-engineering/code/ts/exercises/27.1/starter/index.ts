/**
 * Exercise 27.1: ChatML Formatter
 * Starter template.
 */

export interface ChatMessage {
  role: "system" | "user" | "assistant" | string;
  content: string;
}

export function formatChatMessage(_message: ChatMessage): string {
  // TODO: Validate role and content, format into <|im_start|>role\ncontent<|im_end|>
  return "";
}

export function formatChatML(_messages: ChatMessage[]): string {
  // TODO: Format all turns and join with newline
  return "";
}
