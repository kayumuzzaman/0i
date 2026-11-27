// Appendix F interview drill: a token-bucket rate limiter. The region below is
// the snippet shown in the book; the export line is not shown.
// #region token-bucket
type Bucket = { tokens: number; lastMs: number };
function allow(
  nowMs: number,
  ratePerSec: number,
  capacity: number,
  state: Bucket,
): boolean {
  const elapsed = Math.max(0, (nowMs - state.lastMs) / 1000);
  state.tokens = Math.min(capacity, state.tokens + elapsed * ratePerSec);
  state.lastMs = nowMs;
  if (state.tokens < 1) return false;
  state.tokens -= 1;
  return true;
}

// #endregion token-bucket

export type { Bucket };
export { allow };
