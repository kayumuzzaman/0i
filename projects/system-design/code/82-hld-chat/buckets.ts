// The message store of the chapter's data model: messages are partitioned by conversation and week,
// and read by sequence number ("this conversation, after 4105"). A sequence number does not say which
// week it is in, so each conversation keeps a small index: for every week that has messages, the first
// sequence number stored in it. A read finds its starting week in the index and walks forward through
// the index, one partition per week, until it has enough messages.

export const WEEK = 7 * 24 * 3600 * 1000;

export type Stored = { seq: number; at: number; text: string };
type Entry = { bucket: number; first: number };

export class MessageStore {
  private readonly partitions = new Map<string, Stored[]>();
  private readonly indexes = new Map<string, Entry[]>();
  private readonly width: number;
  partitionsRead = 0;

  constructor(width = WEEK) {
    this.width = width;
  }

  /** Called by the conversation's owner, which gives out sequence numbers in order and stamps them with its clock. */
  append(conv: string, seq: number, at: number, text: string): void {
    const index = this.indexes.get(conv) ?? [];
    const last = index.at(-1);
    // A new owner's clock may be a little behind the old one's. A message never goes into an older
    // bucket than the newest one, so the buckets stay in sequence order.
    const bucket = Math.max(Math.floor(at / this.width), last?.bucket ?? -Infinity);
    if (!last || bucket > last.bucket) index.push({ bucket, first: seq });
    this.indexes.set(conv, index);
    const key = `${conv}/${bucket}`;
    const rows = this.partitions.get(key) ?? [];
    rows.push({ seq, at, text });
    this.partitions.set(key, rows);
  }

  /** The index entries of one conversation, oldest first: one per bucket that has messages. */
  index(conv: string): readonly Entry[] {
    return this.indexes.get(conv) ?? [];
  }

  /** Messages with a sequence number above `after`, oldest first, at most `limit` of them. */
  readAfter(conv: string, after: number, limit: number): Stored[] {
    const index = this.index(conv);
    // The last bucket whose first number is at most after + 1 holds the first message wanted.
    let lo = 0;
    let hi = index.length - 1;
    let start = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if ((index[mid] as Entry).first <= after + 1) { start = mid; lo = mid + 1; } else hi = mid - 1;
    }
    const out: Stored[] = [];
    for (let i = start; i < index.length && out.length < limit; i += 1) {
      this.partitionsRead += 1;
      const rows = this.partitions.get(`${conv}/${(index[i] as Entry).bucket}`) ?? [];
      for (const m of rows) {
        if (m.seq > after && out.length < limit) out.push(m);
      }
    }
    return out;
  }
}
