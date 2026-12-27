import { createHmac, timingSafeEqual } from "node:crypto";

// The sender signs the time and the body, so an old request cannot be replayed later.
export function sign(body: string, key: Buffer, at = Math.floor(Date.now() / 1000)): string {
  const mac = createHmac("sha256", key).update(`${at}.${body}`).digest("hex");
  return `t=${at},v1=${mac}`;
}

export function verify(body: string, header: string, key: Buffer, now = Math.floor(Date.now() / 1000)): boolean {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const at = Number(parts.t);
  if (!Number.isFinite(at) || Math.abs(now - at) > 300) return false; // older than five minutes
  const expected = createHmac("sha256", key).update(`${at}.${body}`).digest();
  const given = Buffer.from(String(parts.v1 ?? ""), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
