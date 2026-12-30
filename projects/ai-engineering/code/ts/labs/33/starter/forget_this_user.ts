/**
 * Lab 33 Starter: Forget-This-User cascading deletion & privacy pipeline.
 * Complete the TODO sections to pass all checkpoints.
 */

export interface PiiScanResult {
  sanitized: string;
  piiTypes: string[];
}

export interface FairnessReport {
  ratio: number;
  /** Pairs in which the decision changed with the demographic marker. */
  flippedPairs: number;
  fair: boolean;
}

export interface StoreReceipt {
  store: string;
  purgedCount: number;
  receiptId: string;
  tombstoneId: string;
  cascadeId: string;
  verified: boolean;
  error?: string;
}

export interface DeletionAuditResult {
  receipts: StoreReceipt[];
  verified: boolean;
  cascadeId: string;
}

export const STORE_NAMES = [
  "POSTGRES",
  "MESSAGES",
  "VECTOR_INDEX",
  "TRACES",
  "EVAL_SETS",
  "FINE_TUNING",
  "MEMORY",
  "CACHE",
] as const;

export class ForgetThisUserPipeline {
  constructor(_dataDir?: string, _failingStores: readonly string[] = []) {
    void _dataDir;
    void _failingStores;
  }

  close(): void {
    // TODO: release any resources you allocate.
  }

  seedUser(
    _userId: string,
    _name: string,
    _messages: string[],
    _chunkIds: string[],
    _sessionKeys: string[],
  ): void {
    // TODO: seed records into every real store, each with the user who owns it.
  }

  redact(_text: string): PiiScanResult {
    // TODO: detect and redact API keys (sk-..., and GitHub's ghp_... and
    // github_pat_...), SSNs and emails.
    return { sanitized: "", piiTypes: [] };
  }

  auditFairness(
    _baselineInputs: string[],
    _counterfactualInputs: string[],
    _classifier: (txt: string) => boolean,
  ): FairnessReport {
    // TODO: count the pairs whose decision changed and compute the four-fifths ratio.
    // The audit is fair only if no pair flipped and the ratio is at least 0.8.
    return { ratio: 0, flippedPairs: 0, fair: false };
  }

  forgetUser(_userId: string): DeletionAuditResult {
    // TODO: append a tombstone to each store before deleting, re-read to verify,
    // and return a receipt per store. Match the whole owner id: "usr_1" is also a
    // part of "usr_10".
    return { receipts: [], verified: false, cascadeId: "" };
  }
}
