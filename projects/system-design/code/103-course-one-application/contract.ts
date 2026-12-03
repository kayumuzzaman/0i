// The shop's shared language. Task 4 fills in the rest; the simulator needs only this error.
export class HttpError extends Error {
  status: number;
  retryAfterMs: number | undefined;
  constructor(status: number, message: string, retryAfterMs?: number) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}
