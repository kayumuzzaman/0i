// Project C's "Run it" command as a standalone, offline file. The region below
// is the code shown in projects/c-docs-qa.html; only the import paths are
// relative to this file instead of the code/ts working directory.
// #region evaluate
import {
  loadQuestions,
  loadUsers,
} from "../../projects/c-docs-qa/solution/documents.ts";
import { RecordedProvider } from "../../projects/c-docs-qa/solution/provider.ts";
import { DocsQaService } from "../../projects/c-docs-qa/solution/service.ts";

const users = loadUsers();
const reader = users.find((u) => u.id === "kestrel-platform-reader");
const questions = loadQuestions();
const question = questions.find((q) => q.id === "KES-QUESTION-001");
if (!reader || !question) throw new Error("missing fixture");

const service = new DocsQaService({ provider: new RecordedProvider() });
const result = await service.answer(question.text, reader);
console.log(result.answer);
console.log(result.citations.map((c) => `${c.documentId} ${c.chunkId}`));
console.log(await service.recommend("KES-DOC-001", reader, 3));
// #endregion evaluate
