// Project B's "Run it" command as a standalone, offline file. The region below
// is the code shown in projects/b-triage.html; only the import paths are relative
// to this file instead of the code/ts working directory.
// #region evaluate
import {
  heldOutSlice,
  loadTickets,
} from "../../projects/b-triage/solution/dataset.ts";
import { RecordedProvider } from "../../projects/b-triage/solution/provider.ts";
import { TriageService } from "../../projects/b-triage/solution/triage.ts";

const service = new TriageService({ provider: new RecordedProvider() });
const report = await service.evaluate(heldOutSlice(loadTickets()));
console.log(report.perCategory);
console.log("accuracy", report.accuracy, "macro F1", report.macroF1);
// #endregion evaluate
