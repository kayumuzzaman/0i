// Project B's "Run it" command as a standalone file: offline, or live with LIVE=1. The region below
// is the code shown in projects/b-triage.html; only the import paths are relative
// to this file instead of the code/ts working directory.
// #region evaluate
import {
  heldOutSlice,
  loadTickets,
} from "../../projects/b-triage/solution/dataset.ts";
import { RecordedProvider } from "../../projects/b-triage/solution/provider.ts";
import { TriageService } from "../../projects/b-triage/solution/triage.ts";
import { providerFromEnv } from "../../shared/live/index.ts";

// Offline: the recordings. With LIVE=1: a local model (see Run the code).
const service = new TriageService({
  provider: providerFromEnv(new RecordedProvider()),
});
const report = await service.evaluate(heldOutSlice(loadTickets()));
console.log(report.perCategory);
console.log("accuracy", report.accuracy, "macro F1", report.macroF1);
// #endregion evaluate
