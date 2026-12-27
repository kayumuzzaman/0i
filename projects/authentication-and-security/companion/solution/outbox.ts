// Emails are written to a local file, one JSON object a line, instead of being sent.
// Open the file to "receive" them; tests read it back.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import type { Ctx } from './context.ts';

export interface Email { to: string; subject: string; text: string; at: number }

export function sendEmail(ctx: Ctx, mail: Omit<Email, 'at'>): void {
  appendFileSync(ctx.outboxPath, `${JSON.stringify({ ...mail, at: ctx.clock.now() })}\n`);
}

export function readOutbox(path: string): Email[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Email);
}

/** The first link to this app in an email's text, or null. */
export function linkIn(mail: Email, origin: string): string | null {
  const m = mail.text.match(new RegExp(`${origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/[^\\s]+`));
  return m ? m[0] : null;
}
