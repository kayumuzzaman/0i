# AI Engineering code-block inventory

Schema: `nav4-code-inventory/v1`. Generated from the source pages by `tools/snippets.py`; `public/` is never read. Machine-readable copy: `inventory.json`.

**731 `<pre>` blocks** across 57 pages (366 synced, 365 unsynced). Kinds: config 17, output 126, prose-diagram 29, py 122, shell 307, ts 130.

A block is *synced* when its `<pre>` sits inside a `sync:code` or `sync:output` region; the file it points to is taken from `data-src` (falling back to the marker's `src`). *Runnable* means imports, definitions, assignments, calls or commands appear as written; a trailing `...`/`…` or a comment-only block is a fragment. `both` in the language column means language-agnostic (shell/config/diagram).

## Counts per page and kind

| Page | Blocks | ts | py | shell | config | output | prose-diagram | pseudo | synced | unsynced runnable ts/py |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| chapters/02-your-workbench.html | 21 | 3 | 3 | 11 | 0 | 4 | 0 | 0 | 10 | 0 |
| chapters/03-coding-agents-in-depth.html | 18 | 2 | 2 | 11 | 1 | 2 | 0 | 0 | 7 | 0 |
| chapters/04-inside-an-llm.html | 30 | 3 | 3 | 16 | 0 | 8 | 0 | 0 | 14 | 0 |
| chapters/05-sampling-and-the-context-window.html | 38 | 4 | 4 | 18 | 4 | 8 | 0 | 0 | 16 | 0 |
| chapters/06-the-model-landscape.html | 22 | 2 | 2 | 14 | 0 | 4 | 0 | 0 | 8 | 0 |
| chapters/07-calling-models.html | 50 | 13 | 13 | 14 | 2 | 6 | 2 | 0 | 32 | 0 |
| chapters/08-reasoning-models-and-thinking.html | 24 | 2 | 2 | 14 | 0 | 6 | 0 | 0 | 10 | 0 |
| chapters/09-open-local-and-in-browser-models.html | 37 | 5 | 5 | 16 | 2 | 8 | 1 | 0 | 18 | 0 |
| chapters/10-prompt-engineering.html | 19 | 2 | 2 | 10 | 0 | 4 | 1 | 0 | 8 | 0 |
| chapters/11-context-engineering-and-memory.html | 16 | 2 | 2 | 8 | 0 | 4 | 0 | 0 | 8 | 0 |
| chapters/12-embeddings.html | 20 | 2 | 2 | 12 | 0 | 4 | 0 | 0 | 8 | 0 |
| chapters/13-vector-databases.html | 22 | 2 | 2 | 13 | 2 | 3 | 0 | 0 | 7 | 0 |
| chapters/14-rag-end-to-end.html | 22 | 2 | 2 | 12 | 0 | 4 | 2 | 0 | 8 | 0 |
| chapters/15-advanced-rag.html | 14 | 1 | 1 | 8 | 0 | 2 | 2 | 0 | 4 | 0 |
| chapters/16-tools-and-function-calling.html | 6 | 1 | 1 | 2 | 0 | 2 | 0 | 0 | 4 | 0 |
| chapters/17-workflows-and-agent-patterns.html | 14 | 1 | 1 | 10 | 0 | 2 | 0 | 0 | 4 | 0 |
| chapters/18-agents-from-scratch.html | 6 | 1 | 1 | 2 | 0 | 2 | 0 | 0 | 4 | 0 |
| chapters/19-langgraph.html | 6 | 1 | 1 | 2 | 0 | 2 | 0 | 0 | 4 | 0 |
| chapters/20-agent-frameworks-and-multi-agent.html | 6 | 2 | 2 | 0 | 0 | 2 | 0 | 0 | 6 | 0 |
| chapters/21-long-running-agents.html | 6 | 1 | 1 | 0 | 0 | 3 | 1 | 0 | 4 | 0 |
| chapters/22-sandboxes-and-permissions.html | 7 | 1 | 1 | 1 | 0 | 2 | 2 | 0 | 4 | 0 |
| chapters/23-computer-use-and-browser-agents.html | 6 | 2 | 2 | 0 | 0 | 2 | 0 | 0 | 6 | 0 |
| chapters/24-mcp-a2a-and-interoperability.html | 6 | 1 | 1 | 0 | 0 | 4 | 0 | 0 | 4 | 0 |
| chapters/25-vision-images-and-video.html | 6 | 2 | 2 | 0 | 0 | 2 | 0 | 0 | 6 | 0 |
| chapters/26-voice-and-realtime-agents.html | 6 | 2 | 2 | 0 | 0 | 2 | 0 | 0 | 6 | 0 |
| chapters/27-fine-tuning-and-distillation.html | 8 | 0 | 0 | 8 | 0 | 0 | 0 | 0 | 0 | 0 |
| chapters/28-serving-and-inference.html | 8 | 0 | 0 | 8 | 0 | 0 | 0 | 0 | 0 | 0 |
| chapters/29-evals-for-llm-apps.html | 4 | 1 | 1 | 0 | 0 | 2 | 0 | 0 | 4 | 0 |
| chapters/30-evaluating-agents.html | 12 | 1 | 1 | 8 | 0 | 2 | 0 | 0 | 4 | 0 |
| chapters/31-observability.html | 12 | 1 | 1 | 8 | 0 | 2 | 0 | 0 | 4 | 0 |
| chapters/32-security.html | 12 | 1 | 1 | 8 | 0 | 2 | 0 | 0 | 4 | 0 |
| chapters/33-privacy-governance-and-compliance.html | 9 | 1 | 1 | 4 | 0 | 2 | 1 | 0 | 4 | 0 |
| chapters/34-cost-latency-and-reliability.html | 4 | 1 | 1 | 0 | 0 | 2 | 0 | 0 | 4 | 0 |
| chapters/35-deploying-and-operating.html | 4 | 1 | 1 | 0 | 0 | 2 | 0 | 0 | 4 | 0 |
| chapters/36-building-ai-products.html | 10 | 1 | 1 | 4 | 0 | 2 | 2 | 0 | 4 | 0 |
| chapters/37-agent-front-ends-and-channels.html | 4 | 1 | 1 | 0 | 0 | 2 | 0 | 0 | 4 | 0 |
| chapters/38-lore-chat-and-rag.html | 10 | 1 | 1 | 5 | 1 | 2 | 0 | 0 | 4 | 0 |
| chapters/39-lore-the-agent.html | 8 | 1 | 1 | 3 | 0 | 2 | 1 | 0 | 4 | 0 |
| chapters/40-lore-mcp-and-more.html | 8 | 1 | 1 | 3 | 1 | 2 | 0 | 0 | 4 | 0 |
| chapters/41-lore-measured.html | 8 | 1 | 1 | 4 | 0 | 2 | 0 | 0 | 4 | 0 |
| chapters/42-lore-safe.html | 8 | 1 | 1 | 4 | 0 | 2 | 0 | 0 | 4 | 0 |
| chapters/43-lore-operating-it.html | 8 | 1 | 1 | 4 | 0 | 2 | 0 | 0 | 4 | 0 |
| appendix/c-cheat-sheets.html | 16 | 8 | 8 | 0 | 0 | 0 | 0 | 0 | 16 | 0 |
| appendix/d-primers.html | 34 | 14 | 8 | 7 | 2 | 2 | 1 | 0 | 16 | 0 |
| appendix/e-maths-and-statistics.html | 24 | 10 | 10 | 2 | 0 | 2 | 0 | 0 | 22 | 0 |
| appendix/f-system-design-and-interviews.html | 17 | 7 | 7 | 0 | 0 | 0 | 3 | 0 | 14 | 0 |
| appendix/g-gpus-and-inference-internals.html | 8 | 0 | 0 | 0 | 0 | 0 | 8 | 0 | 0 | 0 |
| projects/a-chatbot.html | 12 | 3 | 3 | 4 | 2 | 0 | 0 | 0 | 6 | 0 |
| projects/b-triage.html | 16 | 5 | 5 | 6 | 0 | 0 | 0 | 0 | 10 | 0 |
| projects/c-docs-qa.html | 10 | 2 | 2 | 6 | 0 | 0 | 0 | 0 | 4 | 0 |
| projects/d-research-agent.html | 4 | 1 | 1 | 2 | 0 | 0 | 0 | 0 | 2 | 0 |
| projects/e-coding-agent.html | 4 | 1 | 1 | 2 | 0 | 0 | 0 | 0 | 2 | 0 |
| projects/f-voice-assistant.html | 4 | 1 | 1 | 2 | 0 | 0 | 0 | 0 | 2 | 0 |
| projects/g-distil-and-serve.html | 4 | 1 | 1 | 2 | 0 | 0 | 0 | 0 | 2 | 0 |
| projects/h-chatbot-to-production.html | 5 | 2 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |
| capstone.html | 1 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 |
| run-the-code.html | 7 | 0 | 0 | 6 | 0 | 0 | 1 | 0 | 0 | 0 |

## Work lists by area

These are the unsynced blocks that must stay runnable or carry a caption pointing at a tested file, plus the shell/config blocks the smoke script owns (C3).

| Area | total | synced | unsynced | runnable ts | runnable py | fragments | shell | config |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| chapters 01-09 | 240 | 115 | 125 | 0 | 0 | 0 | 114 | 9 |
| chapters 10-15 | 113 | 43 | 70 | 0 | 0 | 0 | 63 | 2 |
| chapters 16-24 | 63 | 40 | 23 | 0 | 0 | 0 | 17 | 0 |
| chapters 25-37 | 99 | 48 | 51 | 0 | 0 | 0 | 48 | 0 |
| chapters 38-43 | 50 | 24 | 26 | 0 | 0 | 0 | 23 | 2 |
| capstone | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| projects | 59 | 28 | 31 | 0 | 0 | 2 | 27 | 2 |
| appendix | 99 | 68 | 31 | 0 | 0 | 8 | 9 | 2 |
| other | 7 | 0 | 7 | 0 | 0 | 0 | 6 | 0 |

## Blocks per page

### chapters/02-your-workbench.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `services` | both | no | shell | yes | 3 | `make up # starts Postgres with pgvector on localhost:5432 (never pulls an image)` |
| 2 | `tests` | ts | code: `code/ts/examples/02/fake-machine.ts` | ts | yes | 18 | `const answers: Record<string, string> = {` |
| 3 | `tests` | py | code: `code/py/examples/02/fake_machine.py` | py | yes | 21 | `answers = {` |
| 4 | `tests` | ts | output: `code/ts/examples/02/fake-machine.txt` | output | no | 22 | `ok node: v26.13.0` |
| 5 | `tests` | py | output: `code/py/examples/02/fake_machine.txt` | output | no | 22 | `ok node: v26.13.0` |
| 6 | `lab` | ts | code: `code/ts/labs/02/env.ts` | ts | yes | 30 | `/** What a check can report. Optional tools stop at "optional-missing". */` |
| 7 | `lab` | py | code: `code/py/labs/02/starter/index.py` | py | no | 32 | `Status = Literal["ok", "missing", "optional-missing", "error"]` |
| 8 | `lab` | ts | no | shell | yes | 2 | `cd code/ts` |
| 9 | `lab` | py | no | shell | yes | 2 | `cd code/py` |
| 10 | `lab` | ts | no | shell | yes | 2 | `pnpm exec tsx labs/02/run.ts` |
| 11 | `lab` | py | no | shell | yes | 2 | `uv run python labs/02/run.py` |
| 12 | `lab` | ts | code: `code/ts/examples/02/key-presence.ts` | ts | yes | 11 | `const FAKE_KEY = "sk-fake-not-a-real-key-0000"; // EXAMPLE value, not a credential` |
| 13 | `lab` | py | code: `code/py/examples/02/key_presence.py` | py | yes | 9 | `FAKE_KEY = "sk-fake-not-a-real-key-0000" # EXAMPLE value, not a credential` |
| 14 | `lab` | ts | output: `code/ts/examples/02/key-presence.txt` | output | no | 3 | `ok anthropic-key: ANTHROPIC_API_KEY is set (value hidden)` |
| 15 | `lab` | py | output: `code/py/examples/02/key_presence.txt` | output | no | 3 | `ok anthropic-key: ANTHROPIC_API_KEY is set (value hidden)` |
| 16 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 02.1` |
| 17 | `exercises` | py | no | shell | yes | 2 | `uv run ex 02.1` |
| 18 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 02.2` |
| 19 | `exercises` | py | no | shell | yes | 2 | `uv run ex 02.2` |
| 20 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 02.3` |
| 21 | `exercises` | py | no | shell | yes | 2 | `uv run ex 02.3` |

### chapters/03-coding-agents-in-depth.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `parallel` | both | no | shell | yes | 4 | `git worktree add ../notes-search -b feat/search` |
| 2 | `headless` | both | code: `.github/workflows/agent-review.yml` | config | yes | 89 | `# Chapter 3 lab: a static-analysis gate on every pull request, plus an optional` |
| 3 | `agent-ready` | ts | code: `code/ts/labs/03/solution/index.ts` | ts | yes | 48 | `/** Each check, its weight (the weights total 100) and what to do if it fails. */` |
| 4 | `agent-ready` | py | code: `code/py/labs/03/solution/index.py` | py | no | 12 | `# Each check, its weight (the weights total 100) and what to do if it fails.` |
| 5 | `lab` | ts | no | shell | yes | 2 | `cd code/ts` |
| 6 | `lab` | py | no | shell | yes | 2 | `cd code/py` |
| 7 | `lab` | ts | no | shell | yes | 2 | `pnpm exec tsx labs/03/run.ts` |
| 8 | `lab` | py | no | shell | yes | 2 | `uv run python labs/03/run.py` |
| 9 | `lab` | ts | code: `code/ts/labs/03/run.ts` | ts | yes | 12 | `const repos = [` |
| 10 | `lab` | py | code: `code/py/labs/03/run.py` | py | yes | 6 | `for label, root in (("before", LAB / "fixture" / "before"), ("after", LAB / folder / "rep…` |
| 11 | `lab` | ts | output: `code/ts/labs/03/run.txt` | output | yes | 20 | `before: 10/100` |
| 12 | `lab` | py | output: `code/py/labs/03/run.txt` | output | yes | 20 | `before: 10/100` |
| 13 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 03.1` |
| 14 | `exercises` | py | no | shell | yes | 2 | `uv run ex 03.1` |
| 15 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 03.2` |
| 16 | `exercises` | py | no | shell | yes | 2 | `uv run ex 03.2` |
| 17 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 03.3` |
| 18 | `exercises` | py | no | shell | yes | 2 | `uv run ex 03.3` |

### chapters/04-inside-an-llm.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `topic-ai-engineer-2WbVpRLqwi3Oeqk1JPui4` | ts | no | shell | yes | 2 | `cd code/ts` |
| 2 | `topic-ai-engineer-2WbVpRLqwi3Oeqk1JPui4` | py | no | shell | yes | 2 | `cd code/py` |
| 3 | `topic-ai-engineer-2WbVpRLqwi3Oeqk1JPui4` | ts | code: `code/ts/examples/04/tokenizer.ts` | ts | yes | 26 | `export function encodeChunk(` |
| 4 | `topic-ai-engineer-2WbVpRLqwi3Oeqk1JPui4` | py | code: `code/py/examples/04/tokenizer.py` | py | yes | 23 | `Ranks = dict[tuple[int, int], int] # pair -> the order it was learned in` |
| 5 | `topic-ai-engineer-2WbVpRLqwi3Oeqk1JPui4` | ts | output: `code/ts/examples/04/tokenizer.txt` | output | yes | 6 | `chapter04-teaching-bpe: 450 tokens` |
| 6 | `topic-ai-engineer-2WbVpRLqwi3Oeqk1JPui4` | py | output: `code/py/examples/04/tokenizer.txt` | output | yes | 6 | `chapter04-teaching-bpe: 450 tokens` |
| 7 | `topic-inference-engineering-2KY3T5JVHQB…` | ts | no | shell | yes | 1 | `pnpm exec tsx examples/04/attention.ts` |
| 8 | `topic-inference-engineering-2KY3T5JVHQB…` | py | no | shell | yes | 1 | `uv run python examples/04/attention.py` |
| 9 | `topic-inference-engineering-2KY3T5JVHQB…` | ts | code: `code/ts/examples/04/attention.ts` | ts | yes | 10 | `function attend(query: number[], keys: number[][]): number[] {` |
| 10 | `topic-inference-engineering-2KY3T5JVHQB…` | py | code: `code/py/examples/04/attention.py` | py | yes | 8 | `def attend(query: list[float], keys: list[list[float]]) -> list[float]:` |
| 11 | `topic-inference-engineering-2KY3T5JVHQB…` | ts | output: `code/ts/examples/04/attention.txt` | output | no | 5 | `'The' 0.105 ####` |
| 12 | `topic-inference-engineering-2KY3T5JVHQB…` | py | output: `code/py/examples/04/attention.txt` | output | no | 5 | `'The' 0.105 ####` |
| 13 | `topic-ai-agents-1fiWPBV99E2YncqdCgUw2` | ts | no | shell | yes | 1 | `pnpm exec tsx examples/04/loop.ts` |
| 14 | `topic-ai-agents-1fiWPBV99E2YncqdCgUw2` | py | no | shell | yes | 1 | `uv run python examples/04/loop.py` |
| 15 | `topic-ai-agents-1fiWPBV99E2YncqdCgUw2` | ts | code: `code/ts/examples/04/loop.ts` | ts | yes | 12 | `const tokens = ["The", " cat"];` |
| 16 | `topic-ai-agents-1fiWPBV99E2YncqdCgUw2` | py | code: `code/py/examples/04/loop.py` | py | yes | 9 | `tokens = ["The", " cat"]` |
| 17 | `topic-ai-agents-1fiWPBV99E2YncqdCgUw2` | ts | output: `code/ts/examples/04/loop.txt` | output | no | 7 | `step 1: 'The cat' -> ' sat' (2.0)` |
| 18 | `topic-ai-agents-1fiWPBV99E2YncqdCgUw2` | py | output: `code/py/examples/04/loop.txt` | output | no | 7 | `step 1: 'The cat' -> ' sat' (2.0)` |
| 19 | `lab` | ts | no | shell | yes | 2 | `cd code/ts` |
| 20 | `lab` | py | no | shell | yes | 2 | `cd code/py` |
| 21 | `lab` | ts | no | shell | yes | 2 | `pnpm exec tsx labs/04/run.ts` |
| 22 | `lab` | py | no | shell | yes | 2 | `uv run python labs/04/run.py` |
| 23 | `lab` | ts | output: `code/ts/labs/04/run.txt` | output | no | 21 | `Teaching tokenizer counts, not a provider's. EXAMPLE workload:` |
| 24 | `lab` | py | output: `code/py/labs/04/run.txt` | output | no | 21 | `Teaching tokenizer counts, not a provider's. EXAMPLE workload:` |
| 25 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 04.1` |
| 26 | `exercises` | py | no | shell | yes | 2 | `uv run ex 04.1` |
| 27 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 04.2` |
| 28 | `exercises` | py | no | shell | yes | 2 | `uv run ex 04.2` |
| 29 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 04.3` |
| 30 | `exercises` | py | no | shell | yes | 2 | `uv run ex 04.3` |

### chapters/05-sampling-and-the-context-window.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `topic-ai-agents-L1zL1GzqjSAjF06pIIXhy` | ts | no | shell | yes | 2 | `cd code/ts` |
| 2 | `topic-ai-agents-L1zL1GzqjSAjF06pIIXhy` | py | no | shell | yes | 2 | `cd code/py` |
| 3 | `topic-ai-agents-L1zL1GzqjSAjF06pIIXhy` | ts | code: `code/ts/examples/05/temperature.ts` | ts | yes | 7 | `function softmax(scores: number[], temperature: number): number[] {` |
| 4 | `topic-ai-agents-L1zL1GzqjSAjF06pIIXhy` | py | code: `code/py/examples/05/temperature.py` | py | yes | 8 | `def softmax(scores: list[float], temperature: float) -> list[float]:` |
| 5 | `topic-ai-agents-L1zL1GzqjSAjF06pIIXhy` | ts | output: `code/ts/examples/05/temperature.txt` | output | yes | 4 | `T=0.2 tea 0.993 coffee 0.007 water 0.000 juice 0.000 moon 0.000` |
| 6 | `topic-ai-agents-L1zL1GzqjSAjF06pIIXhy` | py | output: `code/py/examples/05/temperature.txt` | output | yes | 4 | `T=0.2 tea 0.993 coffee 0.007 water 0.000 juice 0.000 moon 0.000` |
| 7 | `topic-ai-engineer-0_pa739kMPWHfuSQV-VO7` | ts | no | shell | yes | 2 | `cd code/ts` |
| 8 | `topic-ai-engineer-0_pa739kMPWHfuSQV-VO7` | py | no | shell | yes | 2 | `cd code/py` |
| 9 | `topic-ai-engineer-0_pa739kMPWHfuSQV-VO7` | ts | code: `code/ts/examples/05/penalty.ts` | ts | yes | 4 | `// CTRL's penalty: divide the score of every token already generated by theta.` |
| 10 | `topic-ai-engineer-0_pa739kMPWHfuSQV-VO7` | py | code: `code/py/examples/05/penalty.py` | py | yes | 5 | `# CTRL's penalty: divide the score of every token already generated by theta.` |
| 11 | `topic-ai-engineer-0_pa739kMPWHfuSQV-VO7` | ts | output: `code/ts/examples/05/penalty.txt` | output | no | 3 | `no penalty tea 0.636 coffee 0.234 water 0.086 juice 0.032 moon 0.012` |
| 12 | `topic-ai-engineer-0_pa739kMPWHfuSQV-VO7` | py | output: `code/py/examples/05/penalty.txt` | output | no | 3 | `no penalty tea 0.636 coffee 0.234 water 0.086 juice 0.032 moon 0.012` |
| 13 | `topic-ai-engineer-SF07y6d-JcE1-pzXeBOU7` | ts | no | shell | yes | 2 | `cd code/ts` |
| 14 | `topic-ai-engineer-SF07y6d-JcE1-pzXeBOU7` | py | no | shell | yes | 2 | `cd code/py` |
| 15 | `topic-ai-engineer-SF07y6d-JcE1-pzXeBOU7` | ts | code: `code/ts/examples/05/context.ts` | ts | yes | 7 | `let input = system;` |
| 16 | `topic-ai-engineer-SF07y6d-JcE1-pzXeBOU7` | py | code: `code/py/examples/05/context.py` | py | yes | 6 | `input_tokens = system` |
| 17 | `topic-ai-engineer-SF07y6d-JcE1-pzXeBOU7` | ts | output: `code/ts/examples/05/context.txt` | output | no | 7 | `window 8192; 1024 reserved for the reply` |
| 18 | `topic-ai-engineer-SF07y6d-JcE1-pzXeBOU7` | py | output: `code/py/examples/05/context.txt` | output | no | 7 | `window 8192; 1024 reserved for the reply` |
| 19 | `recovery` | ts | no | shell | yes | 2 | `cd code/ts` |
| 20 | `recovery` | py | no | shell | yes | 2 | `cd code/py` |
| 21 | `recovery` | ts | code: `code/ts/examples/05/truncation.ts` | ts | yes | 6 | `function verdict(reply: Completion): string {` |
| 22 | `recovery` | py | code: `code/py/examples/05/truncation.py` | py | yes | 9 | `def verdict(reply: Completion) -> str:` |
| 23 | `recovery` | ts | output: `code/ts/examples/05/truncation.txt` | output | no | 6 | `reason parses verdict` |
| 24 | `recovery` | py | output: `code/py/examples/05/truncation.txt` | output | no | 6 | `reason parses verdict` |
| 25 | `lab` | ts | no | shell | yes | 2 | `cd code/ts` |
| 26 | `lab` | py | no | shell | yes | 2 | `cd code/py` |
| 27 | `lab` | ts | no | shell | yes | 2 | `pnpm exec tsx labs/05/run.ts` |
| 28 | `lab` | py | no | shell | yes | 2 | `uv run python labs/05/run.py` |
| 29 | `lab` | ts | no | config | yes | 1 | `LIVE=1 BACKEND=ollama pnpm exec tsx labs/05/run.ts --solution` |
| 30 | `lab` | py | no | config | yes | 1 | `LIVE=1 BACKEND=ollama uv run python labs/05/run.py --solution` |
| 31 | `lab` | ts | no | config | yes | 1 | `LIVE=1 BACKEND=openai pnpm exec tsx labs/05/run.ts --solution` |
| 32 | `lab` | py | no | config | yes | 1 | `LIVE=1 BACKEND=openai uv run python labs/05/run.py --solution` |
| 33 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 05.1` |
| 34 | `exercises` | py | no | shell | yes | 2 | `uv run ex 05.1` |
| 35 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 05.2` |
| 36 | `exercises` | py | no | shell | yes | 2 | `uv run ex 05.2` |
| 37 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 05.3` |
| 38 | `exercises` | py | no | shell | yes | 2 | `uv run ex 05.3` |

### chapters/06-the-model-landscape.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `pricing` | ts | no | shell | yes | 2 | `cd code/ts` |
| 2 | `pricing` | py | no | shell | yes | 2 | `cd code/py` |
| 3 | `pricing` | ts | code: `code/ts/examples/06/cost.ts` | ts | yes | 18 | `function calculateCost(model: Model, usage: Usage) {` |
| 4 | `pricing` | py | code: `code/py/examples/06/cost.py` | py | yes | 19 | `def calculate_cost(model: dict[str, Any], usage: dict[str, int]) -> dict[str, Any]:` |
| 5 | `pricing` | ts | output: `code/ts/examples/06/cost.txt` | output | no | 8 | `20,000-token prompt, 15,000 cached, 600 output` |
| 6 | `pricing` | py | output: `code/py/examples/06/cost.txt` | output | no | 8 | `20,000-token prompt, 15,000 cached, 600 output` |
| 7 | `comparing` | ts | no | shell | yes | 2 | `cd code/ts` |
| 8 | `comparing` | py | no | shell | yes | 2 | `cd code/py` |
| 9 | `comparing` | ts | code: `code/ts/examples/06/choose.ts` | ts | yes | 18 | `// Hard limits first, then rank. A value the provider page did not confirm (null)` |
| 10 | `comparing` | py | code: `code/py/examples/06/choose.py` | py | yes | 20 | `# Hard limits first, then rank. A value the provider page did not confirm (None)` |
| 11 | `comparing` | ts | output: `code/ts/examples/06/choose.txt` | output | no | 6 | `context >= 200000, output <= $5/M, permissive only: false` |
| 12 | `comparing` | py | output: `code/py/examples/06/choose.txt` | output | no | 6 | `context >= 200000, output <= $5/M, permissive only: false` |
| 13 | `lab` | ts | no | shell | yes | 2 | `cd code/ts` |
| 14 | `lab` | py | no | shell | yes | 2 | `cd code/py` |
| 15 | `lab` | ts | no | shell | yes | 2 | `pnpm exec tsx labs/06/run.ts` |
| 16 | `lab` | py | no | shell | yes | 2 | `uv run python labs/06/run.py` |
| 17 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 06.1` |
| 18 | `exercises` | py | no | shell | yes | 2 | `uv run ex 06.1` |
| 19 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 06.2` |
| 20 | `exercises` | py | no | shell | yes | 2 | `uv run ex 06.2` |
| 21 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 06.3` |
| 22 | `exercises` | py | no | shell | yes | 2 | `uv run ex 06.3` |

### chapters/07-calling-models.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `topic-ai-engineer-MUDBYjR7uCUZQ-kQxi2K_` | ts | code: `code/ts/labs/07/solution/chatkit.ts` | ts | yes | 35 | `export type SseEvent = { event: string \| null; data: string };` |
| 2 | `topic-ai-engineer-MUDBYjR7uCUZQ-kQxi2K_` | py | code: `code/py/labs/07/solution/chatkit.py` | py | yes | 32 | `class SseEvent(TypedDict):` |
| 3 | `topic-ai-engineer-MUDBYjR7uCUZQ-kQxi2K_` | ts | no | shell | yes | 2 | `cd code/ts` |
| 4 | `topic-ai-engineer-MUDBYjR7uCUZQ-kQxi2K_` | py | no | shell | yes | 2 | `cd code/py` |
| 5 | `topic-ai-engineer-MUDBYjR7uCUZQ-kQxi2K_` | ts | code: `code/ts/examples/07/streams.ts` | ts | yes | 6 | `let pieces = 0;` |
| 6 | `topic-ai-engineer-MUDBYjR7uCUZQ-kQxi2K_` | py | code: `code/py/examples/07/streams.py` | py | yes | 7 | `pieces = 0` |
| 7 | `topic-ai-engineer-MUDBYjR7uCUZQ-kQxi2K_` | ts | output: `code/ts/examples/07/streams.txt` | output | no | 4 | `anthropic 16 events 6 text pieces stop stop (end_turn) in 18 out 41` |
| 8 | `topic-ai-engineer-MUDBYjR7uCUZQ-kQxi2K_` | py | output: `code/py/examples/07/streams.txt` | output | no | 4 | `anthropic 16 events 6 text pieces stop stop (end_turn) in 18 out 41` |
| 9 | `layer` | ts | code: `code/ts/examples/07/contract.ts` | ts | yes | 100 | `export type Role = "system" \| "user" \| "assistant";` |
| 10 | `layer` | py | code: `code/py/examples/07/contract.py` | py | no | 117 | `Role = Literal["system", "user", "assistant"]` |
| 11 | `topic-audit-I1` | ts | code: `code/ts/labs/07/solution/chatkit.ts` | ts | yes | 123 | `export type ModelProfile = {` |
| 12 | `topic-audit-I1` | py | code: `code/py/labs/07/solution/chatkit.py` | py | yes | 88 | `class ModelProfile(TypedDict):` |
| 13 | `topic-audit-I1` | ts | no | shell | yes | 1 | `pnpm exec tsx examples/07/settings.ts` |
| 14 | `topic-audit-I1` | py | no | shell | yes | 1 | `uv run python examples/07/settings.py` |
| 15 | `topic-audit-I1` | ts | output: `code/ts/examples/07/settings.txt` | output | no | 7 | `claude-opus-5-5 sent: reasoningEffort=high dropped: temperature, topP` |
| 16 | `topic-audit-I1` | py | output: `code/py/examples/07/settings.txt` | output | no | 7 | `claude-opus-5-5 sent: reasoningEffort=high dropped: temperature, topP` |
| 17 | `topic-audit-K1` | ts | code: `code/ts/labs/07/solution/chatkit.ts` | ts | yes | 35 | `export const STOP_REASONS: Record<string, Record<string, StopReason>> = {` |
| 18 | `topic-audit-K1` | py | code: `code/py/labs/07/solution/chatkit.py` | py | yes | 37 | `STOP_REASONS: dict[str, dict[str, StopReason]] = {` |
| 19 | `topic-audit-K1` | ts | code: `code/ts/labs/07/solution/providers.ts` | ts | yes | 44 | `export function anthropicRequest(` |
| 20 | `topic-audit-K1` | py | code: `code/py/labs/07/solution/providers.py` | py | yes | 37 | `def anthropic_request(messages: list[Message], options: ChatOptions) -> Built:` |
| 21 | `topic-audit-K1` | ts | code: `code/ts/labs/07/solution/providers.ts` | ts | yes | 60 | `export function anthropicTranslator(` |
| 22 | `topic-audit-K1` | py | code: `code/py/labs/07/solution/providers.py` | py | yes | 46 | `class AnthropicTranslator:` |
| 23 | `topic-ai-engineer-bqqY0gsZkBpcHMZw1hcZ5` | ts | no | shell | yes | 1 | `pnpm exec tsx examples/07/cache_cost.ts` |
| 24 | `topic-ai-engineer-bqqY0gsZkBpcHMZw1hcZ5` | py | no | shell | yes | 1 | `uv run python examples/07/cache_cost.py` |
| 25 | `topic-ai-engineer-bqqY0gsZkBpcHMZw1hcZ5` | ts | code: `code/ts/examples/07/cache_cost.ts` | ts | yes | 5 | `type Usage = { read: number; written: number; uncached: number };` |
| 26 | `topic-ai-engineer-bqqY0gsZkBpcHMZw1hcZ5` | py | code: `code/py/examples/07/cache_cost.py` | py | yes | 10 | `class Usage(TypedDict):` |
| 27 | `topic-ai-engineer-bqqY0gsZkBpcHMZw1hcZ5` | ts | output: `code/ts/examples/07/cache_cost.txt` | output | no | 3 | `no caching read 0 written 0 uncached 8560 $17.12 per 1,000 requests` |
| 28 | `topic-ai-engineer-bqqY0gsZkBpcHMZw1hcZ5` | py | output: `code/py/examples/07/cache_cost.txt` | output | no | 3 | `no caching read 0 written 0 uncached 8560 $17.12 per 1,000 requests` |
| 29 | `sdk` | ts | code: `code/ts/labs/07/solution/sdk.ts` | ts | yes | 20 | `export class AnthropicSdkProvider extends SdkBase {` |
| 30 | `sdk` | py | code: `code/py/labs/07/solution/sdk.py` | py | yes | 18 | `class AnthropicSdkProvider(SdkBase):` |
| 31 | `sdk` | ts | code: `code/ts/labs/07/solution/sdk.ts` | ts | yes | 30 | `export class OpenAISdkProvider extends SdkBase {` |
| 32 | `sdk` | py | code: `code/py/labs/07/solution/sdk.py` | py | yes | 19 | `class OpenAISdkProvider(SdkBase):` |
| 33 | `sdk` | ts | code: `code/ts/labs/07/solution/sdk.ts` | ts | yes | 34 | `export class GeminiSdkProvider extends SdkBase {` |
| 34 | `sdk` | py | code: `code/py/labs/07/solution/sdk.py` | py | yes | 17 | `class GeminiSdkProvider(SdkBase):` |
| 35 | `topic-ai-agents-Ka6VpCEnqABvwiF9vba7t` | ts | code: `code/ts/snippets/07/langchain.ts` | ts | yes | 6 | `// pnpm add langchain @langchain/anthropic (pin the versions you install)` |
| 36 | `topic-ai-agents-Ka6VpCEnqABvwiF9vba7t` | py | code: `code/py/snippets/07/langchain.py` | py | yes | 5 | `# uv add langchain langchain-anthropic (pin the versions you install)` |
| 37 | `topic-ai-agents-Ka6VpCEnqABvwiF9vba7t` | ts | code: `code/ts/labs/07/solution/providers.ts` | ts | yes | 77 | `/** finish_reason / stop_reason values from LangChain provider packages, lower-cased. */` |
| 38 | `topic-ai-agents-Ka6VpCEnqABvwiF9vba7t` | py | code: `code/py/labs/07/solution/providers.py` | py | yes | 80 | `# finish_reason / stop_reason values from LangChain provider packages, lower-cased.` |
| 39 | `playgrounds` | both | no | prose-diagram | no | 0 | `` |
| 40 | `playgrounds` | both | no | prose-diagram | no | 0 | `` |
| 41 | `lab` | ts | no | shell | yes | 3 | `cd code/ts` |
| 42 | `lab` | py | no | shell | yes | 3 | `cd code/py` |
| 43 | `lab` | ts | no | config | yes | 1 | `LIVE=1 pnpm exec tsx labs/07/chat.ts compatible --solution` |
| 44 | `lab` | py | no | config | yes | 1 | `LIVE=1 uv run python labs/07/chat.py compatible --solution` |
| 45 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 07.1` |
| 46 | `exercises` | py | no | shell | yes | 1 | `uv run ex 07.1` |
| 47 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 07.2` |
| 48 | `exercises` | py | no | shell | yes | 1 | `uv run ex 07.2` |
| 49 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 07.3` |
| 50 | `exercises` | py | no | shell | yes | 1 | `uv run ex 07.3` |

### chapters/08-reasoning-models-and-thinking.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `topic-claude-code-cdO7pKphZq1qvCeynxGKo` | ts | no | shell | yes | 2 | `cd code/ts` |
| 2 | `topic-claude-code-cdO7pKphZq1qvCeynxGKo` | py | no | shell | yes | 2 | `cd code/py` |
| 3 | `topic-claude-code-cdO7pKphZq1qvCeynxGKo` | ts | code: `code/ts/examples/08/effort-request.ts` | ts | yes | 30 | `function reasoningFields(provider: Provider, effort: Effort): RequestFields {` |
| 4 | `topic-claude-code-cdO7pKphZq1qvCeynxGKo` | py | code: `code/py/examples/08/effort-request.py` | py | yes | 28 | `def reasoning_fields(provider: Provider, effort: Effort) -> dict[str, object]:` |
| 5 | `topic-claude-code-cdO7pKphZq1qvCeynxGKo` | ts | output: `code/ts/examples/08/effort-request.txt` | output | no | 12 | `effort=none` |
| 6 | `topic-claude-code-cdO7pKphZq1qvCeynxGKo` | py | output: `code/py/examples/08/effort-request.txt` | output | no | 12 | `effort=none` |
| 7 | `cost` | ts | no | shell | yes | 1 | `pnpm exec tsx examples/08/reasoning-cost.ts` |
| 8 | `cost` | py | no | shell | yes | 1 | `uv run python examples/08/reasoning-cost.py` |
| 9 | `cost` | ts | code: `code/ts/examples/08/reasoning-cost.ts` | ts | yes | 13 | `function billedOutput(provider: string, u: Usage) {` |
| 10 | `cost` | py | code: `code/py/examples/08/reasoning-cost.py` | py | yes | 13 | `def billed_output(provider: str, u: dict[str, Any]) -> tuple[int, int, int]:` |
| 11 | `cost` | ts | output: `code/ts/examples/08/reasoning-cost.txt` | output | no | 3 | `anthropic reasoning 312 visible 36 billed 348 $0.00522` |
| 12 | `cost` | py | output: `code/py/examples/08/reasoning-cost.txt` | output | no | 3 | `anthropic reasoning 312 visible 36 billed 348 $0.00522` |
| 13 | `lab` | ts | no | shell | yes | 2 | `cd code/ts` |
| 14 | `lab` | py | no | shell | yes | 2 | `cd code/py` |
| 15 | `lab` | ts | no | shell | yes | 1 | `pnpm exec tsx labs/08/run.ts --solution` |
| 16 | `lab` | py | no | shell | yes | 1 | `uv run python labs/08/run.py --solution` |
| 17 | `lab` | ts | output: `code/ts/labs/08/run.txt` | output | no | 8 | `EXAMPLE fixture: authored answers, tokens and latencies, not model measurements` |
| 18 | `lab` | py | output: `code/py/labs/08/run.txt` | output | no | 8 | `EXAMPLE fixture: authored answers, tokens and latencies, not model measurements` |
| 19 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 08.1` |
| 20 | `exercises` | py | no | shell | yes | 1 | `uv run ex 08.1` |
| 21 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 08.2` |
| 22 | `exercises` | py | no | shell | yes | 1 | `uv run ex 08.2` |
| 23 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 08.3` |
| 24 | `exercises` | py | no | shell | yes | 1 | `uv run ex 08.3` |

### chapters/09-open-local-and-in-browser-models.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `templates` | ts | no | shell | yes | 2 | `cd code/ts` |
| 2 | `templates` | py | no | shell | yes | 2 | `cd code/py` |
| 3 | `templates` | ts | code: `code/ts/examples/09/template.ts` | ts | yes | 7 | `function render(t: Template, chat: { role: Role; content: string }[]): string {` |
| 4 | `templates` | py | code: `code/py/examples/09/template.py` | py | yes | 6 | `def render(t: Template, chat: list[dict[str, str]]) -> str:` |
| 5 | `templates` | ts | output: `code/ts/examples/09/template.txt` | output | no | 6 | `im_start blocks:` |
| 6 | `templates` | py | output: `code/py/examples/09/template.txt` | output | no | 6 | `im_start blocks:` |
| 7 | `topic-inference-engineering-DaSqcLHfnJ4…` | ts | no | shell | yes | 2 | `cd code/ts` |
| 8 | `topic-inference-engineering-DaSqcLHfnJ4…` | py | no | shell | yes | 2 | `cd code/py` |
| 9 | `topic-inference-engineering-DaSqcLHfnJ4…` | ts | code: `code/ts/examples/09/dtype.ts` | ts | yes | 3 | `function weightBytes(params: number, bits: number): number {` |
| 10 | `topic-inference-engineering-DaSqcLHfnJ4…` | py | code: `code/py/examples/09/dtype.py` | py | yes | 4 | `def weight_bytes(params: int, bits: int) -> int:` |
| 11 | `topic-inference-engineering-DaSqcLHfnJ4…` | ts | output: `code/ts/examples/09/dtype.txt` | output | no | 11 | `8,000,000,000 parameters, weights only:` |
| 12 | `topic-inference-engineering-DaSqcLHfnJ4…` | py | output: `code/py/examples/09/dtype.txt` | output | no | 11 | `8,000,000,000 parameters, weights only:` |
| 13 | `topic-ai-engineer-rTT2UnvqFO3GH6ThPLEjO` | ts | no | shell | yes | 2 | `cd code/ts` |
| 14 | `topic-ai-engineer-rTT2UnvqFO3GH6ThPLEjO` | py | no | shell | yes | 2 | `cd code/py` |
| 15 | `topic-ai-engineer-rTT2UnvqFO3GH6ThPLEjO` | ts | code: `code/ts/examples/09/stream.ts` | ts | yes | 11 | `let text = "";` |
| 16 | `topic-ai-engineer-rTT2UnvqFO3GH6ThPLEjO` | py | code: `code/py/examples/09/stream.py` | py | yes | 11 | `text = ""` |
| 17 | `topic-ai-engineer-rTT2UnvqFO3GH6ThPLEjO` | ts | output: `code/ts/examples/09/stream.txt` | output | yes | 4 | `text: Weights in fewer bits.` |
| 18 | `topic-ai-engineer-rTT2UnvqFO3GH6ThPLEjO` | py | output: `code/py/examples/09/stream.txt` | output | yes | 4 | `text: Weights in fewer bits.` |
| 19 | `topic-ai-engineer-bGLrbpxKgENe2xS1eQtdh` | ts | code: `code/ts/snippets/09/browser-model.ts` | ts | yes | 5 | `interface BrowserModel {` |
| 20 | `topic-ai-engineer-bGLrbpxKgENe2xS1eQtdh` | py | code: `code/py/snippets/09/browser_model.py` | py | no | 6 | `class BrowserModel(Protocol):` |
| 21 | `langchain` | ts | code: `code/ts/snippets/09/chat-ollama.ts` | ts | yes | 4 | `// import { ChatOllama } from "@langchain/ollama"; // install separately for a live run` |
| 22 | `langchain` | py | code: `code/py/snippets/09/chat_ollama.py` | py | yes | 4 | `# from langchain_ollama import ChatOllama # install separately for a live run` |
| 23 | `playgrounds` | both | no | prose-diagram | no | 0 | `` |
| 24 | `lab` | ts | no | shell | yes | 2 | `cd code/ts` |
| 25 | `lab` | py | no | shell | yes | 2 | `cd code/py` |
| 26 | `lab` | ts | no | shell | yes | 2 | `pnpm exec tsx labs/09/run.ts` |
| 27 | `lab` | py | no | shell | yes | 2 | `uv run python labs/09/run.py` |
| 28 | `lab` | ts | output: `code/ts/labs/09/run.txt` | output | no | 5 | `EXAMPLE recording: authored to match the shape of Ollama's /api/chat stream and a Transfo…` |
| 29 | `lab` | py | output: `code/py/labs/09/run.txt` | output | no | 5 | `EXAMPLE recording: authored to match the shape of Ollama's /api/chat stream and a Transfo…` |
| 30 | `lab` | ts | no | config | yes | 1 | `LIVE=1 pnpm exec tsx labs/09/run.ts --solution` |
| 31 | `lab` | py | no | config | yes | 1 | `LIVE=1 uv run python labs/09/run.py --solution` |
| 32 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 09.1` |
| 33 | `exercises` | py | no | shell | yes | 2 | `uv run ex 09.1` |
| 34 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 09.2` |
| 35 | `exercises` | py | no | shell | yes | 2 | `uv run ex 09.2` |
| 36 | `exercises` | ts | no | shell | yes | 2 | `pnpm ex 09.3` |
| 37 | `exercises` | py | no | shell | yes | 2 | `uv run ex 09.3` |

### chapters/10-prompt-engineering.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `measuring` | ts | code: `code/ts/examples/10/scoring.ts` | ts | yes | 24 | `console.log(`Tickets: ${PAIRS.length}`);` |
| 2 | `measuring` | py | code: `code/py/examples/10/scoring.py` | py | yes | 21 | `print(f"Tickets: {len(PAIRS)}")` |
| 3 | `measuring` | ts | output: `code/ts/examples/10/scoring.txt` | output | yes | 17 | `Tickets: 12` |
| 4 | `measuring` | py | output: `code/py/examples/10/scoring.txt` | output | yes | 17 | `Tickets: 12` |
| 5 | `playgrounds` | both | no | prose-diagram | no | 0 | `` |
| 6 | `worked-example` | ts | no | shell | yes | 2 | `cd code/ts` |
| 7 | `worked-example` | py | no | shell | yes | 2 | `cd code/py` |
| 8 | `worked-example` | ts | code: `code/ts/examples/10/anatomy.ts` | ts | yes | 15 | `console.log(built.text);` |
| 9 | `worked-example` | py | code: `code/py/examples/10/anatomy.py` | py | yes | 15 | `print(built["text"])` |
| 10 | `worked-example` | ts | output: `code/ts/examples/10/anatomy.txt` | output | no | 36 | `## ROLE` |
| 11 | `worked-example` | py | output: `code/py/examples/10/anatomy.txt` | output | no | 36 | `## ROLE` |
| 12 | `lab` | ts | no | shell | yes | 3 | `cd code/ts` |
| 13 | `lab` | py | no | shell | yes | 3 | `cd code/py` |
| 14 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 10.1` |
| 15 | `exercises` | py | no | shell | yes | 1 | `uv run ex 10.1` |
| 16 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 10.2` |
| 17 | `exercises` | py | no | shell | yes | 1 | `uv run ex 10.2` |
| 18 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 10.3` |
| 19 | `exercises` | py | no | shell | yes | 1 | `uv run ex 10.3` |

### chapters/11-context-engineering-and-memory.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `topic-ai-engineer-SF07y6d-JcE1-pzXeBOU7` | ts | code: `code/ts/examples/11/pack.ts` | ts | yes | 16 | `// The system section is 31 tokens, so a budget of 60 leaves room for the` |
| 2 | `topic-ai-engineer-SF07y6d-JcE1-pzXeBOU7` | py | code: `code/py/examples/11/pack.py` | py | yes | 13 | `# The system section is 31 tokens, so a budget of 60 leaves room for the` |
| 3 | `topic-ai-engineer-SF07y6d-JcE1-pzXeBOU7` | ts | output: `code/ts/examples/11/pack.txt` | output | no | 15 | `budget 100: 68 tokens used` |
| 4 | `topic-ai-engineer-SF07y6d-JcE1-pzXeBOU7` | py | output: `code/py/examples/11/pack.txt` | output | no | 15 | `budget 100: 68 tokens used` |
| 5 | `topic-ai-engineer-4HkJJigCBBO4eOef8qvhz` | ts | code: `code/ts/examples/11/memory.ts` | ts | yes | 38 | `// Session one: three facts, learned in order.` |
| 6 | `topic-ai-engineer-4HkJJigCBBO4eOef8qvhz` | py | code: `code/py/examples/11/memory.py` | py | yes | 39 | `# Session one: three facts, learned in order.` |
| 7 | `topic-ai-engineer-4HkJJigCBBO4eOef8qvhz` | ts | output: `code/ts/examples/11/memory.txt` | output | no | 11 | `session 1 remembered 3 facts` |
| 8 | `topic-ai-engineer-4HkJJigCBBO4eOef8qvhz` | py | output: `code/py/examples/11/memory.txt` | output | no | 11 | `session 1 remembered 3 facts` |
| 9 | `lab` | ts | no | shell | yes | 3 | `cd code/ts` |
| 10 | `lab` | py | no | shell | yes | 3 | `cd code/py` |
| 11 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 11.1` |
| 12 | `exercises` | py | no | shell | yes | 1 | `uv run ex 11.1` |
| 13 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 11.2` |
| 14 | `exercises` | py | no | shell | yes | 1 | `uv run ex 11.2` |
| 15 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 11.3` |
| 16 | `exercises` | py | no | shell | yes | 1 | `uv run ex 11.3` |

### chapters/12-embeddings.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `what` | ts | no | shell | yes | 2 | `cd code/ts` |
| 2 | `what` | py | no | shell | yes | 2 | `cd code/py` |
| 3 | `what` | ts | code: `code/ts/examples/12/search.ts` | ts | yes | 35 | `const QUERY = "Which platform service delivers webhooks?";` |
| 4 | `what` | py | code: `code/py/examples/12/search.py` | py | yes | 27 | `QUERY = "Which platform service delivers webhooks?"` |
| 5 | `what` | ts | output: `code/ts/examples/12/search.txt` | output | yes | 14 | `Query: Which platform service delivers webhooks?` |
| 6 | `what` | py | output: `code/py/examples/12/search.txt` | output | yes | 14 | `Query: Which platform service delivers webhooks?` |
| 7 | `matryoshka` | ts | no | shell | yes | 2 | `cd code/ts` |
| 8 | `matryoshka` | py | no | shell | yes | 2 | `cd code/py` |
| 9 | `matryoshka` | ts | code: `code/ts/examples/12/matryoshka.ts` | ts | yes | 31 | `const documents = loadDocuments();` |
| 10 | `matryoshka` | py | code: `code/py/examples/12/matryoshka.py` | py | yes | 30 | `documents = load_documents()` |
| 11 | `matryoshka` | ts | output: `code/ts/examples/12/matryoshka.txt` | output | no | 11 | `Held-out split: 12 questions, 40 documents, recall@5.` |
| 12 | `matryoshka` | py | output: `code/py/examples/12/matryoshka.txt` | output | no | 11 | `Held-out split: 12 questions, 40 documents, recall@5.` |
| 13 | `lab` | ts | no | shell | yes | 3 | `cd code/ts` |
| 14 | `lab` | py | no | shell | yes | 3 | `cd code/py` |
| 15 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 12.1` |
| 16 | `exercises` | py | no | shell | yes | 1 | `uv run ex 12.1` |
| 17 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 12.2` |
| 18 | `exercises` | py | no | shell | yes | 1 | `uv run ex 12.2` |
| 19 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 12.3` |
| 20 | `exercises` | py | no | shell | yes | 1 | `uv run ex 12.3` |

### chapters/13-vector-databases.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `purpose` | ts | no | shell | yes | 2 | `cd code/ts` |
| 2 | `purpose` | py | no | shell | yes | 2 | `cd code/py` |
| 3 | `purpose` | ts | code: `code/ts/examples/13/search.ts` | ts | yes | 64 | `const corpus = loadCorpus();` |
| 4 | `purpose` | py | code: `code/py/examples/13/search.py` | py | yes | 62 | `corpus = load_corpus()` |
| 5 | `purpose` | ts | output: `code/ts/examples/13/search.txt` | output | yes | 42 | `EXAMPLE data: the shipped Kestrel corpus, with precomputed vectors.` |
| 6 | `purpose` | py | output: `code/py/examples/13/search.txt` | output | yes | 42 | `EXAMPLE data: the shipped Kestrel corpus, with precomputed vectors.` |
| 7 | `indexing` | ts | no | shell | yes | 2 | `cd code/ts` |
| 8 | `indexing` | py | no | shell | yes | 2 | `cd code/py` |
| 9 | `indexing` | ts | code: `code/ts/examples/13/hnsw.ts` | ts | yes | 66 | `const _corpus = loadCorpus();` |
| 10 | `indexing` | py | code: `code/py/examples/13/hnsw.py` | py | yes | 56 | `corpus = load_corpus()` |
| 11 | `indexing` | ts | output: `code/ts/examples/13/hnsw.txt` | output | no | 51 | `EXAMPLE data: the shipped Kestrel corpus, with precomputed vectors.` |
| 12 | `ivf` | ts | no | config | yes | 2 | `CREATE INDEX ON kestrel_ch13_documents USING hnsw (embedding vector_cosine_ops);` |
| 13 | `ivf` | py | no | config | yes | 2 | `CREATE INDEX ON kestrel_ch13_documents USING hnsw (embedding vector_cosine_ops);` |
| 14 | `lab` | ts | no | shell | yes | 3 | `cd code/ts` |
| 15 | `lab` | py | no | shell | yes | 3 | `cd code/py` |
| 16 | `lab` | ts | no | shell | yes | 2 | `make up` |
| 17 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 13.1` |
| 18 | `exercises` | py | no | shell | yes | 1 | `uv run ex 13.1` |
| 19 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 13.2` |
| 20 | `exercises` | py | no | shell | yes | 1 | `uv run ex 13.2` |
| 21 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 13.3` |
| 22 | `exercises` | py | no | shell | yes | 1 | `uv run ex 13.3` |

### chapters/14-rag-end-to-end.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `langchain` | ts | no | prose-diagram | no | 2 | `START -> retrieve -> grade -> (hit) -> generate -> END` |
| 2 | `langchain` | py | no | prose-diagram | no | 2 | `START -> retrieve -> grade -> (hit) -> generate -> END` |
| 3 | `try-it` | ts | no | shell | yes | 2 | `cd code/ts` |
| 4 | `try-it` | py | no | shell | yes | 2 | `cd code/py` |
| 5 | `try-it` | ts | code: `code/ts/examples/14/pipeline.ts` | ts | yes | 253 | `/**` |
| 6 | `try-it` | py | code: `code/py/examples/14/pipeline.py` | py | yes | 233 | `"""Chapter 14's example: the RAG pipeline, end to end, in one file.` |
| 7 | `try-it` | ts | output: `code/ts/examples/14/pipeline.txt` | output | no | 35 | `Question` |
| 8 | `try-it` | py | output: `code/py/examples/14/pipeline.txt` | output | no | 35 | `Question` |
| 9 | `try-it` | ts | no | shell | yes | 2 | `cd code/ts` |
| 10 | `try-it` | py | no | shell | yes | 2 | `cd code/py` |
| 11 | `try-it` | ts | code: `code/ts/examples/14/graph.ts` | ts | yes | 213 | `/**` |
| 12 | `try-it` | py | code: `code/py/examples/14/graph.py` | py | yes | 219 | `"""Chapter 14's second example: the RAG as a graph.` |
| 13 | `try-it` | ts | output: `code/ts/examples/14/graph.txt` | output | no | 26 | `Pipeline` |
| 14 | `try-it` | py | output: `code/py/examples/14/graph.txt` | output | no | 26 | `Pipeline` |
| 15 | `lab` | ts | no | shell | yes | 3 | `cd code/ts` |
| 16 | `lab` | py | no | shell | yes | 3 | `cd code/py` |
| 17 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 14.1` |
| 18 | `exercises` | py | no | shell | yes | 1 | `uv run ex 14.1` |
| 19 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 14.2` |
| 20 | `exercises` | py | no | shell | yes | 1 | `uv run ex 14.2` |
| 21 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 14.3` |
| 22 | `exercises` | py | no | shell | yes | 1 | `uv run ex 14.3` |

### chapters/15-advanced-rag.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `chunking` | none | no | prose-diagram | no | 1 | `2. Verify backward-compatible schema use.` |
| 2 | `chunking` | none | no | prose-diagram | no | 2 | `Atlas rollback runbook: Roll back a release without breaking the schema.` |
| 3 | `hybrid` | ts | code: `code/ts/examples/15/reranker-before-after.ts` | ts | yes | 46 | `import { rerank as learnedRerank } from "../../shared/reranker/index.ts";` |
| 4 | `hybrid` | py | code: `code/py/examples/15/reranker-before-after.py` | py | yes | 47 | `from shared.metrics import RankedQuery, retrievalMetrics` |
| 5 | `hybrid` | ts | output: `code/ts/examples/15/reranker-before-after.txt` | output | no | 5 | `Held-out questions: 12, k = 5` |
| 6 | `hybrid` | py | output: `code/py/examples/15/reranker-before-after.txt` | output | no | 5 | `Held-out questions: 12, k = 5` |
| 7 | `lab` | ts | no | shell | yes | 2 | `cd code/ts` |
| 8 | `lab` | py | no | shell | yes | 2 | `cd code/py` |
| 9 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 15.1` |
| 10 | `exercises` | py | no | shell | yes | 1 | `uv run ex 15.1` |
| 11 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 15.2` |
| 12 | `exercises` | py | no | shell | yes | 1 | `uv run ex 15.2` |
| 13 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 15.3` |
| 14 | `exercises` | py | no | shell | yes | 1 | `uv run ex 15.3` |

### chapters/16-tools-and-function-calling.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `tool-search` | ts | no | shell | yes | 4 | `cd code/ts` |
| 2 | `tool-search` | py | no | shell | yes | 4 | `cd code/py` |
| 3 | `lab` | ts | code: `code/ts/examples/16/tools.ts` | ts | yes | 162 | `/**` |
| 4 | `lab` | py | code: `code/py/examples/16/tools.py` | py | yes | 173 | `# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMe…` |
| 5 | `lab` | ts | output: `code/ts/examples/16/tools.txt` | output | no | 10 | `Registered tool: lookup_issue` |
| 6 | `lab` | py | output: `code/py/examples/16/tools.txt` | output | no | 10 | `Registered tool: lookup_issue` |

### chapters/17-workflows-and-agent-patterns.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `try-it` | ts | no | shell | yes | 2 | `cd code/ts` |
| 2 | `try-it` | py | no | shell | yes | 2 | `cd code/py` |
| 3 | `try-it` | ts | code: `code/ts/examples/17/patterns.ts` | ts | yes | 246 | `/**` |
| 4 | `try-it` | py | code: `code/py/examples/17/patterns.py` | py | yes | 220 | `# pyright: reportTypedDictNotRequiredAccess=false` |
| 5 | `try-it` | ts | output: `code/ts/examples/17/patterns.txt` | output | no | 20 | `1. Prompt Chaining: Incident Intake` |
| 6 | `try-it` | py | output: `code/py/examples/17/patterns.txt` | output | no | 20 | `1. Prompt Chaining: Incident Intake` |
| 7 | `lab` | ts | no | shell | yes | 3 | `cd code/ts` |
| 8 | `lab` | py | no | shell | yes | 3 | `cd code/py` |
| 9 | `exercises` | ts | no | shell | yes | 1 | `cd code/ts && pnpm ex 17.1` |
| 10 | `exercises` | py | no | shell | yes | 1 | `cd code/py && uv run ex 17.1` |
| 11 | `exercises` | ts | no | shell | yes | 1 | `cd code/ts && pnpm ex 17.2` |
| 12 | `exercises` | py | no | shell | yes | 1 | `cd code/py && uv run ex 17.2` |
| 13 | `exercises` | ts | no | shell | yes | 1 | `cd code/ts && pnpm ex 17.3` |
| 14 | `exercises` | py | no | shell | yes | 1 | `cd code/py && uv run ex 17.3` |

### chapters/18-agents-from-scratch.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `lab` | ts | no | shell | yes | 4 | `cd code/ts` |
| 2 | `lab` | py | no | shell | yes | 4 | `cd code/py` |
| 3 | `lab` | ts | code: `code/ts/examples/18/agent.ts` | ts | yes | 143 | `/**` |
| 4 | `lab` | py | code: `code/py/examples/18/agent.py` | py | yes | 158 | `# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMe…` |
| 5 | `lab` | ts | output: `code/ts/examples/18/agent.txt` | output | yes | 15 | `Task: Inspect system status and check disk usage on /data.` |
| 6 | `lab` | py | output: `code/py/examples/18/agent.txt` | output | yes | 15 | `Task: Inspect system status and check disk usage on /data.` |

### chapters/19-langgraph.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `real-langgraph` | ts | no | shell | yes | 4 | `cd code/ts` |
| 2 | `real-langgraph` | py | no | shell | yes | 4 | `cd code/py` |
| 3 | `lab` | ts | code: `code/ts/examples/19/graph.ts` | ts | yes | 190 | `/**` |
| 4 | `lab` | py | code: `code/py/examples/19/graph.py` | py | yes | 194 | `# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMe…` |
| 5 | `lab` | ts | output: `code/ts/examples/19/graph.txt` | output | no | 12 | `=== Initial Run (Thread: session-1) ===` |
| 6 | `lab` | py | output: `code/py/examples/19/graph.txt` | output | no | 12 | `=== Initial Run (Thread: session-1) ===` |

### chapters/20-agent-frameworks-and-multi-agent.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `lab` | ts | code: `code/ts/labs/20/solution/multi_agent_supervisor.ts` | ts | yes | 270 | `/**` |
| 2 | `lab` | py | code: `code/py/labs/20/solution/multi_agent_supervisor.py` | py | no | 266 | `# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMe…` |
| 3 | `example-20` | ts | code: `code/ts/examples/20/multi_agent.ts` | ts | yes | 200 | `/**` |
| 4 | `example-20` | py | code: `code/py/examples/20/multi_agent.py` | py | yes | 168 | `# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMe…` |
| 5 | `example-20` | ts | output: `code/ts/examples/20/multi_agent.txt` | output | no | 11 | `[Supervisor] Inbound task: "Implement and document an LRU cache algorithm"` |
| 6 | `example-20` | py | output: `code/py/examples/20/multi_agent.txt` | output | no | 11 | `[Supervisor] Inbound task: "Implement and document an LRU cache algorithm"` |

### chapters/21-long-running-agents.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `model-title` | both | no | output | no | 1 | `{}` |
| 2 | `model-title` | both | no | prose-diagram | no | 1 | `Ready.` |
| 3 | `model-title` | ts | code: `code/ts/examples/21/task.ts` | ts | yes | 174 | `/**` |
| 4 | `model-title` | py | code: `code/py/examples/21/task.py` | py | yes | 131 | `"""Chapter 21 Example: durable task runner with a progress journal.` |
| 5 | `model-title` | ts | output: `code/ts/examples/21/task.txt` | output | no | 14 | `=== Phase 1: Initial Execution (Interrupted after Step 2) ===` |
| 6 | `model-title` | py | output: `code/py/examples/21/task.txt` | output | no | 14 | `=== Phase 1: Initial Execution (Interrupted after Step 2) ===` |

### chapters/22-sandboxes-and-permissions.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `model-title` | both | no | shell | yes | 1 | `python -c 'print(42)'` |
| 2 | `model-title` | both | no | prose-diagram | no | 1 | `Ready.` |
| 3 | `model-title` | both | no | prose-diagram | no | 1 | `(empty stderr)` |
| 4 | `model-title` | ts | code: `code/ts/examples/22/sandbox.ts` | ts | yes | 108 | `/**` |
| 5 | `model-title` | py | code: `code/py/examples/22/sandbox.py` | py | yes | 92 | `"""Chapter 22 Example: the shared process sandbox (Python track).` |
| 6 | `model-title` | ts | output: `code/ts/examples/22/sandbox.txt` | output | no | 23 | `REAL PROCESS SANDBOX: temp cwd, allowlisted binaries, no shell, hard timeout, capped outp…` |
| 7 | `model-title` | py | output: `code/py/examples/22/sandbox.txt` | output | no | 23 | `REAL PROCESS SANDBOX: temp cwd, allowlisted binaries, no shell, hard timeout, capped outp…` |

### chapters/23-computer-use-and-browser-agents.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `lab` | ts | code: `code/ts/labs/23/solution/browser_agent_navigator.ts` | ts | yes | 109 | `/**` |
| 2 | `lab` | py | code: `code/py/labs/23/solution/browser_agent_navigator.py` | py | yes | 95 | `"""Lab 23 Solution: Browser Agent Navigator."""` |
| 3 | `example-23` | ts | code: `code/ts/examples/23/browser_agent.ts` | ts | yes | 91 | `/**` |
| 4 | `example-23` | py | code: `code/py/examples/23/browser_agent.py` | py | yes | 76 | `"""Chapter 23 Example: Computer Use and Browser Agents.` |
| 5 | `example-23` | ts | output: `code/ts/examples/23/browser_agent.txt` | output | no | 11 | `[BrowserAgent] Target URL: https://app.example.com/checkout` |
| 6 | `example-23` | py | output: `code/py/examples/23/browser_agent.txt` | output | no | 11 | `[BrowserAgent] Target URL: https://app.example.com/checkout` |

### chapters/24-mcp-a2a-and-interoperability.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `model-title` | both | no | output | no | 1 | `{}` |
| 2 | `model-title` | both | no | output | no | 1 | `{}` |
| 3 | `model-title` | ts | code: `code/ts/examples/24/mcp.ts` | ts | yes | 231 | `/**` |
| 4 | `model-title` | py | code: `code/py/examples/24/mcp.py` | py | yes | 197 | `"""Chapter 24 Example: MCP 2026-07-28 — stateless, per-request versioning.` |
| 5 | `model-title` | ts | output: `code/ts/examples/24/mcp.txt` | output | no | 19 | `=== 1. Discovery (server/discover; no initialize) ===` |
| 6 | `model-title` | py | output: `code/py/examples/24/mcp.txt` | output | no | 19 | `=== 1. Discovery (server/discover; no initialize) ===` |

### chapters/25-vision-images-and-video.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `lab` | ts | code: `code/ts/snippets/25/multimodal_document_extractor.ts` | ts | yes | 40 | `export class MultimodalDocumentExtractor {` |
| 2 | `lab` | py | code: `code/py/snippets/25/multimodal_document_extractor.py` | py | yes | 20 | `class MultimodalDocumentExtractor:` |
| 3 | `example-25` | ts | code: `code/ts/examples/25/multimodal_extraction.ts` | ts | yes | 122 | `/**` |
| 4 | `example-25` | py | code: `code/py/examples/25/multimodal_extraction.py` | py | yes | 94 | `"""Chapter 25 Example: Vision, Images and Video.` |
| 5 | `example-25` | ts | output: `code/ts/examples/25/multimodal_extraction.txt` | output | no | 9 | `[VLMProcessor] Loading document image: sample_invoice_2026.png (1024x1024)` |
| 6 | `example-25` | py | output: `code/py/examples/25/multimodal_extraction.txt` | output | no | 9 | `[VLMProcessor] Loading document image: sample_invoice_2026.png (1024x1024)` |

### chapters/26-voice-and-realtime-agents.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `lab-title` | ts | code: `code/ts/labs/26/solution/voice_pipeline.ts` | ts | yes | 128 | `/**` |
| 2 | `lab-title` | py | code: `code/py/labs/26/solution/voice_pipeline.py` | py | yes | 124 | `"""Lab 26 Solution: Realtime Voice Pipeline.` |
| 3 | `example-26` | ts | code: `code/ts/examples/26/voice_pipeline.ts` | ts | yes | 51 | `/**` |
| 4 | `example-26` | py | code: `code/py/examples/26/voice_pipeline.py` | py | yes | 41 | `"""Chapter 26 Example: Voice and Realtime Agents.` |
| 5 | `example-26` | ts | output: `code/ts/examples/26/voice_pipeline.txt` | output | no | 7 | `[VoicePipeline] Initializing Realtime Audio Stream (sample_rate: 24000Hz, channels: 1)` |
| 6 | `example-26` | py | output: `code/py/examples/26/voice_pipeline.txt` | output | no | 7 | `[VoicePipeline] Initializing Realtime Audio Stream (sample_rate: 24000Hz, channels: 1)` |

### chapters/27-fine-tuning-and-distillation.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `lab-heading` | both | no | shell | yes | 3 | `// Run TypeScript Lab 27` |
| 2 | `lab-heading` | both | no | shell | yes | 3 | `# Run Python Lab 27` |
| 3 | `exercises-heading` | both | no | shell | yes | 2 | `pnpm ex 27.1` |
| 4 | `exercises-heading` | both | no | shell | yes | 2 | `uv run ex 27.1` |
| 5 | `exercises-heading` | both | no | shell | yes | 2 | `pnpm ex 27.2` |
| 6 | `exercises-heading` | both | no | shell | yes | 2 | `uv run ex 27.2` |
| 7 | `exercises-heading` | both | no | shell | yes | 2 | `pnpm ex 27.3` |
| 8 | `exercises-heading` | both | no | shell | yes | 2 | `uv run ex 27.3` |

### chapters/28-serving-and-inference.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `lab-heading` | both | no | shell | yes | 3 | `// Run TypeScript Lab 28` |
| 2 | `lab-heading` | both | no | shell | yes | 3 | `# Run Python Lab 28` |
| 3 | `exercises-heading` | both | no | shell | yes | 2 | `pnpm ex 28.1` |
| 4 | `exercises-heading` | both | no | shell | yes | 2 | `uv run ex 28.1` |
| 5 | `exercises-heading` | both | no | shell | yes | 2 | `pnpm ex 28.2` |
| 6 | `exercises-heading` | both | no | shell | yes | 2 | `uv run ex 28.2` |
| 7 | `exercises-heading` | both | no | shell | yes | 2 | `pnpm ex 28.3` |
| 8 | `exercises-heading` | both | no | shell | yes | 2 | `uv run ex 28.3` |

### chapters/29-evals-for-llm-apps.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `mental-model` | ts | code: `code/ts/examples/29/evals.ts` | ts | yes | 204 | `/**` |
| 2 | `mental-model` | py | code: `code/py/examples/29/evals.py` | py | yes | 161 | `"""Chapter 29 Example: Production Evaluation Pipeline for LLM Applications.` |
| 3 | `mental-model` | ts | output: `code/ts/examples/29/evals.txt` | output | no | 27 | `=== Kestrel Production Evaluation Suite ===` |
| 4 | `mental-model` | py | output: `code/py/examples/29/evals.txt` | output | no | 27 | `=== Kestrel Production Evaluation Suite ===` |

### chapters/30-evaluating-agents.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `mental-model` | ts | code: `code/ts/examples/30/agent_eval.ts` | ts | yes | 317 | `/**` |
| 2 | `mental-model` | py | code: `code/py/examples/30/agent_eval.py` | py | yes | 197 | `"""Chapter 30 Example: Agent Trajectory & Multi-Trial Reliability Evaluation.` |
| 3 | `mental-model` | ts | output: `code/ts/examples/30/agent_eval.txt` | output | no | 43 | `=== Agent Evaluation: Trajectory & Reliability Report ===` |
| 4 | `mental-model` | py | output: `code/py/examples/30/agent_eval.txt` | output | no | 43 | `=== Agent Evaluation: Trajectory & Reliability Report ===` |
| 5 | `lab` | ts | no | shell | yes | 1 | `pnpm lab 30` |
| 6 | `lab` | py | no | shell | yes | 1 | `uv run lab 30` |
| 7 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 30.1` |
| 8 | `exercises` | py | no | shell | yes | 1 | `uv run ex 30.1` |
| 9 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 30.2` |
| 10 | `exercises` | py | no | shell | yes | 1 | `uv run ex 30.2` |
| 11 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 30.3` |
| 12 | `exercises` | py | no | shell | yes | 1 | `uv run ex 30.3` |

### chapters/31-observability.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `mental-model` | ts | code: `code/ts/examples/31/observability.ts` | ts | yes | 276 | `/**` |
| 2 | `mental-model` | py | code: `code/py/examples/31/observability.py` | py | yes | 247 | `"""Chapter 31 Example: Production Observability, Tracing, and Root-Cause Analysis.` |
| 3 | `mental-model` | ts | output: `code/ts/examples/31/observability.txt` | output | no | 16 | `=== AI Observability & Quality Monitoring Pipeline ===` |
| 4 | `mental-model` | py | output: `code/py/examples/31/observability.txt` | output | no | 16 | `=== AI Observability & Quality Monitoring Pipeline ===` |
| 5 | `lab` | ts | no | shell | yes | 1 | `pnpm lab 31` |
| 6 | `lab` | py | no | shell | yes | 1 | `uv run lab 31` |
| 7 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 31.1` |
| 8 | `exercises` | py | no | shell | yes | 1 | `uv run ex 31.1` |
| 9 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 31.2` |
| 10 | `exercises` | py | no | shell | yes | 1 | `uv run ex 31.2` |
| 11 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 31.3` |
| 12 | `exercises` | py | no | shell | yes | 1 | `uv run ex 31.3` |

### chapters/32-security.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `mental-model` | ts | code: `code/ts/examples/32/security.ts` | ts | yes | 240 | `/**` |
| 2 | `mental-model` | py | code: `code/py/examples/32/security.py` | py | yes | 204 | `"""Chapter 32 Example: Security for AI Systems & Defense-in-Depth.` |
| 3 | `mental-model` | ts | output: `code/ts/examples/32/security.txt` | output | no | 22 | `=== AI Security & Defense-in-Depth Pipeline ===` |
| 4 | `mental-model` | py | output: `code/py/examples/32/security.txt` | output | no | 22 | `=== AI Security & Defense-in-Depth Pipeline ===` |
| 5 | `lab` | ts | no | shell | yes | 1 | `pnpm lab 32` |
| 6 | `lab` | py | no | shell | yes | 1 | `uv run lab 32` |
| 7 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 32.1` |
| 8 | `exercises` | py | no | shell | yes | 1 | `uv run ex 32.1` |
| 9 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 32.2` |
| 10 | `exercises` | py | no | shell | yes | 1 | `uv run ex 32.2` |
| 11 | `exercises` | ts | no | shell | yes | 1 | `pnpm ex 32.3` |
| 12 | `exercises` | py | no | shell | yes | 1 | `uv run ex 32.3` |

### chapters/33-privacy-governance-and-compliance.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `mental-model` | both | no | prose-diagram | no | 1 | `Disparate Impact Ratio = min(Approval_Rate_A, Approval_Rate_B) / max(Approval_Rate_A, App…` |
| 2 | `mental-model` | ts | code: `code/ts/examples/33/privacy_governance.ts` | ts | yes | 235 | `/**` |
| 3 | `mental-model` | py | code: `code/py/examples/33/privacy_governance.py` | py | yes | 251 | `"""Chapter 33 Example: Privacy, Governance & Compliance.` |
| 4 | `mental-model` | ts | output: `code/ts/examples/33/privacy_governance.txt` | output | no | 23 | `=== Chapter 33: Privacy, Governance & Compliance ===` |
| 5 | `mental-model` | py | output: `code/py/examples/33/privacy_governance.txt` | output | no | 23 | `=== Chapter 33: Privacy, Governance & Compliance ===` |
| 6 | `lab` | both | no | shell | yes | 7 | `# TypeScript track` |
| 7 | `exercises` | both | no | shell | yes | 7 | `# TypeScript` |
| 8 | `exercises` | both | no | shell | yes | 7 | `# TypeScript` |
| 9 | `exercises` | both | no | shell | yes | 7 | `# TypeScript` |

### chapters/34-cost-latency-and-reliability.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `lab` | ts | code: `code/ts/examples/34/cost_reliability.ts` | ts | yes | 262 | `/**` |
| 2 | `lab` | py | code: `code/py/examples/34/cost_reliability.py` | py | yes | 260 | `"""Chapter 34: Cost, Latency and Reliability Example.` |
| 3 | `lab` | ts | output: `code/ts/examples/34/cost_reliability.txt` | output | no | 9 | `=== Chapter 34: Cost, Latency and Reliability Gateway ===` |
| 4 | `lab` | py | output: `code/py/examples/34/cost_reliability.txt` | output | no | 9 | `=== Chapter 34: Cost, Latency and Reliability Gateway ===` |

### chapters/35-deploying-and-operating.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `lab` | ts | code: `code/ts/examples/35/deployment_operations.ts` | ts | yes | 199 | `/**` |
| 2 | `lab` | py | code: `code/py/examples/35/deployment_operations.py` | py | yes | 215 | `"""Chapter 35: Deploying and Operating AI Systems Example.` |
| 3 | `lab` | ts | output: `code/ts/examples/35/deployment_operations.txt` | output | no | 19 | `=== Chapter 35: Deploying & Operating AI Systems Gateway ===` |
| 4 | `lab` | py | output: `code/py/examples/35/deployment_operations.txt` | output | no | 19 | `=== Chapter 35: Deploying & Operating AI Systems Gateway ===` |

### chapters/36-building-ai-products.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `mental-model` | both | no | prose-diagram | no | 1 | `Human Cost per Query = (Handling Minutes / 60) * Hourly Wage` |
| 2 | `mental-model` | both | no | prose-diagram | no | 1 | `AI Cost per Query = (Prompt Tokens * Price_In + Completion Tokens * Price_Out) / 1,000,00…` |
| 3 | `mental-model` | ts | code: `code/ts/examples/36/product_scoping.ts` | ts | yes | 228 | `/**` |
| 4 | `mental-model` | py | code: `code/py/examples/36/product_scoping.py` | py | yes | 221 | `"""Chapter 36 Example: Building AI Products & Human Handover.` |
| 5 | `mental-model` | ts | output: `code/ts/examples/36/product_scoping.txt` | output | no | 21 | `=== Chapter 36: Building AI Products & Human Handover ===` |
| 6 | `mental-model` | py | output: `code/py/examples/36/product_scoping.txt` | output | no | 21 | `=== Chapter 36: Building AI Products & Human Handover ===` |
| 7 | `lab` | both | no | shell | yes | 3 | `pnpm lab 36` |
| 8 | `exercises` | both | no | shell | yes | 3 | `pnpm ex 36.1` |
| 9 | `exercises` | both | no | shell | yes | 3 | `pnpm ex 36.2` |
| 10 | `exercises` | both | no | shell | yes | 3 | `pnpm ex 36.3` |

### chapters/37-agent-front-ends-and-channels.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `lab` | ts | code: `code/ts/examples/37/agent_frontend.ts` | ts | yes | 131 | `/**` |
| 2 | `lab` | py | code: `code/py/examples/37/agent_frontend.py` | py | yes | 117 | `"""Chapter 37 Example: Agent Front Ends, Streaming Protocols & Channel Adapters.` |
| 3 | `lab` | ts | output: `code/ts/examples/37/agent_frontend.txt` | output | no | 9 | `=== Chapter 37: Agent Front Ends and Streaming Channels ===` |
| 4 | `lab` | py | output: `code/py/examples/37/agent_frontend.txt` | output | no | 9 | `=== Chapter 37: Agent Front Ends and Streaming Channels ===` |

### chapters/38-lore-chat-and-rag.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `why` | both | no | shell | yes | 7 | `cd code/ts` |
| 2 | `mental-model` | both | no | config | yes | 3 | `SELECT id, title, content, embedding FROM documents` |
| 3 | `mental-model` | ts | code: `code/ts/examples/38/lore_rag.ts` | ts | yes | 110 | `/**` |
| 4 | `mental-model` | py | code: `code/py/examples/38/lore_rag.py` | py | yes | 111 | `"""Lore Chapter 38 Example: Multi-Tenant RAG Pipeline.` |
| 5 | `mental-model` | ts | output: `code/ts/examples/38/lore_rag.txt` | output | no | 16 | `=== Lore Multi-Tenant RAG Pipeline ===` |
| 6 | `mental-model` | py | output: `code/py/examples/38/lore_rag.txt` | output | no | 16 | `=== Lore Multi-Tenant RAG Pipeline ===` |
| 7 | `lab` | both | no | shell | yes | 5 | `# TypeScript Track` |
| 8 | `exercises` | both | no | shell | yes | 2 | `cd code/ts && pnpm ex 38.1` |
| 9 | `exercises` | both | no | shell | yes | 2 | `cd code/ts && pnpm ex 38.2` |
| 10 | `exercises` | both | no | shell | yes | 2 | `cd code/ts && pnpm ex 38.3` |

### chapters/39-lore-the-agent.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `mental-model` | both | no | prose-diagram | no | 6 | `IDLE ──► RUNNING ──► [Tool Planned]` |
| 2 | `lab` | ts | code: `code/ts/examples/39/lore_agent.ts` | ts | yes | 143 | `/**` |
| 3 | `lab` | py | code: `code/py/examples/39/lore_agent.py` | py | yes | 137 | `"""Chapter 39 Example: Lore ReAct Agent & Idempotent Actions.` |
| 4 | `lab` | ts | output: `code/ts/examples/39/lore_agent.txt` | output | no | 20 | `=== Lore Chapter 39: ReAct Agent & Idempotent Tool Execution ===` |
| 5 | `lab` | py | output: `code/py/examples/39/lore_agent.txt` | output | no | 20 | `=== Lore Chapter 39: ReAct Agent & Idempotent Tool Execution ===` |
| 6 | `exercises` | both | no | shell | yes | 2 | `cd code/ts && pnpm ex 39.1` |
| 7 | `exercises` | both | no | shell | yes | 2 | `cd code/ts && pnpm ex 39.2` |
| 8 | `exercises` | both | no | shell | yes | 2 | `cd code/ts && pnpm ex 39.3` |

### chapters/40-lore-mcp-and-more.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `mental-model` | both | no | config | yes | 8 | `// 1. Tool Discovery Request` |
| 2 | `lab` | ts | code: `code/ts/examples/40/lore_mcp.ts` | ts | yes | 207 | `/**` |
| 3 | `lab` | py | code: `code/py/examples/40/lore_mcp.py` | py | yes | 186 | `"""Chapter 40 Example: Lore Model Context Protocol (MCP), OAuth & Ambient Services.` |
| 4 | `lab` | ts | output: `code/ts/examples/40/lore_mcp.txt` | output | no | 20 | `=== Lore Chapter 40: MCP Server, OAuth & Ambient Jobs ===` |
| 5 | `lab` | py | output: `code/py/examples/40/lore_mcp.txt` | output | no | 20 | `=== Lore Chapter 40: MCP Server, OAuth & Ambient Jobs ===` |
| 6 | `exercises` | both | no | shell | yes | 2 | `cd code/ts && pnpm ex 40.1` |
| 7 | `exercises` | both | no | shell | yes | 2 | `cd code/ts && pnpm ex 40.2` |
| 8 | `exercises` | both | no | shell | yes | 2 | `cd code/ts && pnpm ex 40.3` |

### chapters/41-lore-measured.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `mental-model` | ts | code: `code/ts/examples/41/lore_evals.ts` | ts | yes | 305 | `/**` |
| 2 | `mental-model` | py | code: `code/py/examples/41/lore_evals.py` | py | yes | 243 | `"""Chapter 41 Example: Lore Continuous Evals, Tracing & Drift Detection` |
| 3 | `mental-model` | ts | output: `code/ts/examples/41/lore_evals.txt` | output | no | 27 | `=== Lore Chapter 41: Continuous Evals, Tracing & Drift Detection ===` |
| 4 | `mental-model` | py | output: `code/py/examples/41/lore_evals.txt` | output | no | 27 | `=== Lore Chapter 41: Continuous Evals, Tracing & Drift Detection ===` |
| 5 | `lab` | both | no | shell | yes | 9 | `# TypeScript track` |
| 6 | `exercises` | both | no | shell | yes | 9 | `# TypeScript` |
| 7 | `exercises` | both | no | shell | yes | 9 | `# TypeScript` |
| 8 | `exercises` | both | no | shell | yes | 9 | `# TypeScript` |

### chapters/42-lore-safe.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `mental-model` | ts | code: `code/ts/examples/42/lore_safety.ts` | ts | yes | 236 | `/**` |
| 2 | `mental-model` | py | code: `code/py/examples/42/lore_safety.py` | py | yes | 180 | `"""Chapter 42 Example: Lore Safe (Capstone v6 Hardening & Guardrails).` |
| 3 | `mental-model` | ts | output: `code/ts/examples/42/lore_safety.txt` | output | no | 22 | `=== Chapter 42: Lore Safe (Capstone v6 Hardening) ===` |
| 4 | `mental-model` | py | output: `code/py/examples/42/lore_safety.txt` | output | no | 22 | `=== Chapter 42: Lore Safe (Capstone v6 Hardening) ===` |
| 5 | `lab` | both | no | shell | yes | 9 | `# TypeScript track` |
| 6 | `exercises` | both | no | shell | yes | 9 | `# TypeScript` |
| 7 | `exercises` | both | no | shell | yes | 9 | `# TypeScript` |
| 8 | `exercises` | both | no | shell | yes | 9 | `# TypeScript` |

### chapters/43-lore-operating-it.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `mental-model` | ts | code: `code/ts/examples/43/lore_operations.ts` | ts | yes | 150 | `/**` |
| 2 | `mental-model` | py | code: `code/py/examples/43/lore_operations.py` | py | yes | 123 | `"""Chapter 43 Example: Lore Operations (Capstone v7 Operations Core).` |
| 3 | `mental-model` | ts | output: `code/ts/examples/43/lore_operations.txt` | output | no | 11 | `[Quota] tenant_finance: used=2000 remaining=3000 cost=$0.0040 allowed=true` |
| 4 | `mental-model` | py | output: `code/py/examples/43/lore_operations.txt` | output | no | 11 | `[Quota] tenant_finance: used=2000 remaining=3000 cost=$0.0040 allowed=true` |
| 5 | `lab` | both | no | shell | yes | 9 | `# TypeScript track` |
| 6 | `exercises` | both | no | shell | yes | 9 | `# TypeScript` |
| 7 | `exercises` | both | no | shell | yes | 9 | `# TypeScript` |
| 8 | `exercises` | both | no | shell | yes | 9 | `# TypeScript` |

### appendix/c-cheat-sheets.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `pair-1` | ts | code: `code/ts/examples/07/contract.ts` | ts | yes | 100 | `export type Role = "system" \| "user" \| "assistant";` |
| 2 | `pair-1` | py | code: `code/py/examples/07/contract.py` | py | no | 117 | `Role = Literal["system", "user", "assistant"]` |
| 3 | `pair-2` | ts | code: `code/ts/examples/07/streams.ts` | ts | yes | 6 | `let pieces = 0;` |
| 4 | `pair-2` | py | code: `code/py/examples/07/streams.py` | py | yes | 7 | `pieces = 0` |
| 5 | `pair-3` | ts | code: `code/ts/examples/10/anatomy.ts` | ts | yes | 15 | `console.log(built.text);` |
| 6 | `pair-3` | py | code: `code/py/examples/10/anatomy.py` | py | yes | 15 | `print(built["text"])` |
| 7 | `pair-4` | ts | code: `code/ts/examples/16/tools.ts` | ts | yes | 107 | `export const lookupIssueTool: ToolDefinition<{ issue_id: string }> = {` |
| 8 | `pair-4` | py | code: `code/py/examples/16/tools.py` | py | yes | 112 | `def execute_lookup(issue_id: str = "", **_kwargs: Any) -> dict[str, Any]:` |
| 9 | `pair-5` | ts | code: `code/ts/examples/12/search.ts` | ts | yes | 35 | `const QUERY = "Which platform service delivers webhooks?";` |
| 10 | `pair-5` | py | code: `code/py/examples/12/search.py` | py | yes | 27 | `QUERY = "Which platform service delivers webhooks?"` |
| 11 | `pair-6` | ts | code: `code/ts/examples/13/search.ts` | ts | yes | 64 | `const corpus = loadCorpus();` |
| 12 | `pair-6` | py | code: `code/py/examples/13/search.py` | py | yes | 62 | `corpus = load_corpus()` |
| 13 | `pair-7` | ts | code: `code/ts/examples/19/graph.ts` | ts | yes | 190 | `/**` |
| 14 | `pair-7` | py | code: `code/py/examples/19/graph.py` | py | yes | 194 | `# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMe…` |
| 15 | `pair-8` | ts | code: `code/ts/examples/29/evals.ts` | ts | yes | 204 | `/**` |
| 16 | `pair-8` | py | code: `code/py/examples/29/evals.py` | py | yes | 161 | `"""Chapter 29 Example: Production Evaluation Pipeline for LLM Applications.` |

### appendix/d-primers.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `typescript` | ts | code: `code/ts/examples/appendix-d/primers.ts` | ts | yes | 22 | `export function parseJob(value: unknown): Job {` |
| 2 | `typescript` | py | code: `code/py/examples/appendix-d/primers.py` | py | yes | 11 | `def parse_job(value: object) -> Job:` |
| 3 | `typescript` | ts | code: `code/ts/examples/appendix-d/primers.ts` | ts | yes | 6 | `export async function orderedLabels(` |
| 4 | `typescript` | py | code: `code/py/examples/appendix-d/primers.py` | py | yes | 4 | `async def ordered_labels(` |
| 5 | `sql` | ts | no | shell | yes | 1 | `docker compose exec postgres psql -U ai_engineer -d ai_engineer` |
| 6 | `sql` | py | no | shell | yes | 1 | `docker compose exec postgres psql -U ai_engineer -d ai_engineer` |
| 7 | `sql` | both | no | config | yes | 10 | `SELECT id, title` |
| 8 | `sql` | ts | code: `code/ts/examples/appendix-d/primers.ts` | ts | yes | 27 | `export function databaseDemo(title: string, fail = false) {` |
| 9 | `sql` | py | code: `code/py/examples/appendix-d/primers.py` | py | yes | 23 | `def database_demo(title: str, fail: bool = False) -> dict[str, object]:` |
| 10 | `git` | ts | no | shell | yes | 2 | `export KESTREL_ENV=local` |
| 11 | `git` | py | no | shell | yes | 2 | `export KESTREL_ENV=local` |
| 12 | `rest` | ts | no | ts | no | 4 | `handleJob("POST", { title: "demo", limit: 1 })` |
| 13 | `rest` | py | no | ts | no | 4 | `handle_job("POST", {"title": "demo", "limit": 1})` |
| 14 | `docker` | both | no | shell | yes | 5 | `make up # start Postgres from the image you already have; never pulls` |
| 15 | `notebooks` | ts | no | shell | yes | 1 | `deno jupyter --install` |
| 16 | `notebooks` | py | no | shell | yes | 1 | `uv run jupyter lab` |
| 17 | `notebooks` | ts | code: `code/ts/examples/appendix-d/primers.ts` | ts | yes | 25 | `export function groupMeans(rows: readonly Row[]) {` |
| 18 | `notebooks` | py | code: `code/py/examples/appendix-d/primers.py` | py | yes | 13 | `def group_means(rows: Sequence[Row]) -> list[dict[str, object]]:` |
| 19 | `notebooks` | both | no | prose-diagram | no | 9 | `# pandas` |
| 20 | `tensors` | ts | code: `code/ts/examples/appendix-d/primers.ts` | ts | yes | 22 | `export function lastLogits(` |
| 21 | `tensors` | py | code: `code/py/examples/appendix-d/primers.py` | py | yes | 11 | `def last_logits(data: Sequence[float], shape: Sequence[int]) -> list[list[float]]:` |
| 22 | `tensors` | ts | no | ts | no | 6 | `import { Tensor } from "@huggingface/transformers";` |
| 23 | `tensors` | py | no | py | no | 6 | `import torch` |
| 24 | `tensors` | ts | no | ts | no | 2 | `tensorBytes([2, 3, 4]); // 96 (float32: 4 bytes each)` |
| 25 | `tensors` | py | no | ts | no | 2 | `tensor_bytes([2, 3, 4]) # 96 (float32: 4 bytes each)` |
| 26 | `tensors` | ts | code: `code/ts/examples/appendix-d/primers.ts` | ts | yes | 30 | `export function lossGradient(w: number, b: number) {` |
| 27 | `tensors` | py | code: `code/py/examples/appendix-d/primers.py` | py | yes | 21 | `def loss_gradient(w: float, b: float) -> dict[str, float]:` |
| 28 | `tensors` | py | no | ts | no | 15 | `# Not run by the book's tests: needs `uv add torch`.` |
| 29 | `tensors` | ts | no | ts | no | 3 | `// PyTorch has no TypeScript twin. The TypeScript track uses the` |
| 30 | `tensors` | both | no | config | yes | 7 | `[tool.uv.sources]` |
| 31 | `tensors` | ts | code: `code/ts/examples/appendix-d/primers.ts` | ts | yes | 34 | `console.log("Synthetic fixtures; no network, GPU, or database server.");` |
| 32 | `tensors` | py | code: `code/py/examples/appendix-d/primers.py` | py | yes | 19 | `print("Synthetic fixtures; no network, GPU, or database server.")` |
| 33 | `tensors` | ts | output: `code/ts/examples/appendix-d/primers.txt` | output | no | 10 | `Synthetic fixtures; no network, GPU, or database server.` |
| 34 | `tensors` | py | output: `code/py/examples/appendix-d/primers.txt` | output | no | 10 | `Synthetic fixtures; no network, GPU, or database server.` |

### appendix/e-maths-and-statistics.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `vectors` | ts | code: `code/ts/examples/appendix-e/maths.ts` | ts | yes | 19 | `export function dot(a: readonly number[], b: readonly number[]): number {` |
| 2 | `vectors` | py | code: `code/py/examples/appendix-e/maths.py` | py | yes | 25 | `def dot(a: Sequence[float], b: Sequence[float]) -> float:` |
| 3 | `softmax` | ts | code: `code/ts/examples/appendix-e/maths.ts` | ts | yes | 23 | `export function softmax(logits: readonly number[]): number[] {` |
| 4 | `softmax` | py | code: `code/py/examples/appendix-e/maths.py` | py | yes | 19 | `def softmax(logits: Sequence[float]) -> list[float]:` |
| 5 | `gradients` | ts | code: `code/ts/examples/appendix-e/maths.ts` | ts | yes | 13 | `export function descent(rate: number, steps: number): number[] {` |
| 6 | `gradients` | py | code: `code/py/examples/appendix-e/maths.py` | py | yes | 14 | `def descent(rate: float, steps: int) -> list[float]:` |
| 7 | `gradients` | ts | code: `code/ts/examples/appendix-e/maths.ts` | ts | yes | 55 | `function sigmoid(z: number): number {` |
| 8 | `gradients` | py | code: `code/py/examples/appendix-e/maths.py` | py | yes | 55 | `def _sigmoid(z: float) -> float:` |
| 9 | `confidence-intervals` | ts | code: `code/ts/examples/appendix-e/maths.ts` | ts | yes | 12 | `export function wilson95(successes: number, n: number): [number, number] {` |
| 10 | `confidence-intervals` | py | code: `code/py/examples/appendix-e/maths.py` | py | yes | 13 | `def wilson95(successes: int, n: int) -> tuple[float, float]:` |
| 11 | `significance` | ts | code: `code/ts/examples/appendix-e/maths.ts` | ts | yes | 19 | `// Exact two-sided sign test on discordant binary paired outcomes.` |
| 12 | `significance` | py | code: `code/py/examples/appendix-e/maths.py` | py | yes | 17 | `def paired_sign_p(wins: int, losses: int) -> float:` |
| 13 | `pass-at-k` | ts | code: `code/ts/examples/appendix-e/maths.ts` | ts | yes | 17 | `export function passEstimates(n: number, c: number, k: number) {` |
| 14 | `pass-at-k` | py | code: `code/py/examples/appendix-e/maths.py` | py | yes | 17 | `def pass_estimates(n: int, c: int, k: int) -> dict[str, float]:` |
| 15 | `topic-audit-C10` | ts | code: `code/ts/examples/appendix-e/maths.ts` | ts | yes | 51 | `// Explicit group assignment is inspectable and identical in both languages.` |
| 16 | `topic-audit-C10` | py | code: `code/py/examples/appendix-e/maths.py` | py | yes | 31 | `def group_split(` |
| 17 | `topic-mlops-nS4igSghzVFwamhVOwCjm` | ts | code: `code/ts/examples/appendix-e/maths.ts` | ts | yes | 34 | `export function classificationMetrics(` |
| 18 | `topic-mlops-nS4igSghzVFwamhVOwCjm` | py | code: `code/py/examples/appendix-e/maths.py` | py | yes | 35 | `def classification_metrics(` |
| 19 | `run-the-code` | ts | no | shell | yes | 3 | `cd code/ts` |
| 20 | `run-the-code` | py | no | shell | yes | 3 | `cd code/py` |
| 21 | `run-the-code` | ts | code: `code/ts/examples/appendix-e/maths.ts` | ts | yes | 53 | `console.log("Synthetic arithmetic fixtures; not empirical model results.");` |
| 22 | `run-the-code` | py | code: `code/py/examples/appendix-e/maths.py` | py | yes | 31 | `print("Synthetic arithmetic fixtures; not empirical model results.")` |
| 23 | `run-the-code` | ts | output: `code/ts/examples/appendix-e/maths.txt` | output | no | 14 | `Synthetic arithmetic fixtures; not empirical model results.` |
| 24 | `run-the-code` | py | output: `code/py/examples/appendix-e/maths.txt` | output | no | 14 | `Synthetic arithmetic fixtures; not empirical model results.` |

### appendix/f-system-design-and-interviews.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `template` | both | no | prose-diagram | no | 65 | `# AI Feature RFC: [Feature Name]` |
| 2 | `cheat-sheet` | both | no | prose-diagram | no | 6 | `Peak RPS = (Daily Active Users * Turns per User * Peak Hour Factor) / 3600` |
| 3 | `cheat-sheet` | both | no | prose-diagram | no | 11 | `Total VRAM Required = (Model Parameters in Billions * Bytes per Parameter) + KV Cache Buf…` |
| 4 | `interview-drills` | ts | code: `code/ts/examples/04/attention.ts` | ts | yes | 10 | `function attend(query: number[], keys: number[][]): number[] {` |
| 5 | `interview-drills` | py | code: `code/py/examples/04/attention.py` | py | yes | 8 | `def attend(query: list[float], keys: list[list[float]]) -> list[float]:` |
| 6 | `interview-drills` | ts | code: `code/ts/examples/04/tokenizer.ts` | ts | yes | 26 | `export function encodeChunk(` |
| 7 | `interview-drills` | py | code: `code/py/examples/04/tokenizer.py` | py | yes | 23 | `Ranks = dict[tuple[int, int], int] # pair -> the order it was learned in` |
| 8 | `interview-drills` | ts | code: `code/ts/examples/05/temperature.ts` | ts | yes | 7 | `function softmax(scores: number[], temperature: number): number[] {` |
| 9 | `interview-drills` | py | code: `code/py/examples/05/temperature.py` | py | yes | 8 | `def softmax(scores: list[float], temperature: float) -> list[float]:` |
| 10 | `interview-drills` | ts | code: `code/ts/snippets/app-f/kv-cache.ts` | ts | yes | 21 | `type KvCache = { k: number[][]; v: number[][] };` |
| 11 | `interview-drills` | py | code: `code/py/snippets/app-f/kv_cache.py` | py | yes | 19 | `import math` |
| 12 | `interview-drills` | ts | code: `code/ts/snippets/app-f/token-bucket.ts` | ts | yes | 15 | `type Bucket = { tokens: number; lastMs: number };` |
| 13 | `interview-drills` | py | code: `code/py/snippets/app-f/token_bucket.py` | py | yes | 16 | `from typing import TypedDict` |
| 14 | `interview-drills` | ts | code: `code/ts/labs/07/solution/chatkit.ts` | ts | yes | 35 | `export type SseEvent = { event: string \| null; data: string };` |
| 15 | `interview-drills` | py | code: `code/py/labs/07/solution/chatkit.py` | py | yes | 32 | `class SseEvent(TypedDict):` |
| 16 | `interview-drills` | ts | code: `code/ts/snippets/app-f/handover.ts` | ts | yes | 22 | `type Reason = "user_requested" \| "low_confidence" \| "frustration";` |
| 17 | `interview-drills` | py | code: `code/py/snippets/app-f/handover.py` | py | yes | 27 | `from collections.abc import Sequence` |

### appendix/g-gpus-and-inference-internals.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `memory-and-bandwidth` | both | no | prose-diagram | no | 1 | `Arithmetic Intensity (I) = FLOPs / Memory_Bytes_Transferred` |
| 2 | `memory-and-bandwidth` | both | no | prose-diagram | no | 1 | `I_knee = Peak_FLOPS / Peak_Memory_Bandwidth` |
| 3 | `memory-and-bandwidth` | both | no | prose-diagram | no | 1 | `I_knee = 990e12 / 3.35e12 ≈ 295.5 FLOPs / Byte` |
| 4 | `bottlenecks` | both | no | prose-diagram | no | 1 | `M_total = M_weights + M_kv_cache + M_activations + M_runtime_overhead` |
| 5 | `bottlenecks` | both | no | prose-diagram | no | 1 | `KV_Cache_Bytes = 2 * L * N_kv * D * P * S * B` |
| 6 | `bottlenecks` | both | no | prose-diagram | no | 1 | `Per-token KV memory = 2 * 80 * 8 * 128 * 2 = 327,680 bytes ≈ 320 KB / token` |
| 7 | `bottlenecks` | both | no | prose-diagram | no | 1 | `64 * 4,096 * 327,680 bytes = 85,899,345,920 bytes ≈ 85.9 GB (80 GiB)` |
| 8 | `attention-and-kernels` | both | no | prose-diagram | no | 1 | `Attention(Q, K, V) = softmax(Q * K^T / sqrt(d_k)) * V` |

### projects/a-chatbot.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `api` | ts | code: `code/ts/projects/a-chatbot/solution/app.ts` | ts | yes | 18 | `app.post("/api/chat", async (c) => {` |
| 2 | `api` | py | code: `code/py/projects/a-chatbot/solution/app.py` | py | yes | 12 | `def start_chat(body: Body) -> Iterator[ChatEvent]:` |
| 3 | `think-harder` | ts | code: `code/ts/projects/a-chatbot/solution/chatbot.ts` | ts | yes | 8 | `/**` |
| 4 | `think-harder` | py | code: `code/py/projects/a-chatbot/solution/chatbot.py` | py | yes | 5 | `def effort_for(think_harder: bool) -> Effort \| None:` |
| 5 | `local-only` | ts | code: `code/ts/projects/a-chatbot/solution/registry.ts` | ts | yes | 31 | `const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);` |
| 6 | `local-only` | py | code: `code/py/projects/a-chatbot/solution/registry.py` | py | yes | 28 | `_LOOPBACK = {"localhost", "127.0.0.1", "::1"}` |
| 7 | `run` | ts | no | shell | yes | 2 | `cd code/ts` |
| 8 | `run` | py | no | shell | yes | 2 | `cd code/py` |
| 9 | `run` | ts | no | config | yes | 1 | `LIVE=1 LOCAL_ONLY=1 pnpm exec tsx projects/a-chatbot/solution/server.ts` |
| 10 | `run` | py | no | config | yes | 1 | `LIVE=1 LOCAL_ONLY=1 uv run python projects/a-chatbot/solution/server.py` |
| 11 | `acceptance` | ts | no | shell | yes | 3 | `cd code/ts` |
| 12 | `acceptance` | py | no | shell | yes | 3 | `cd code/py` |

### projects/b-triage.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `versions` | ts | code: `code/ts/projects/b-triage/solution/triage.ts` | ts | yes | 6 | `const parts = v1Parts();` |
| 2 | `versions` | py | code: `code/py/projects/b-triage/solution/triage.py` | py | yes | 13 | `"""The second prompt version: the template with the security rule added.` |
| 3 | `structured-output` | ts | code: `code/ts/projects/b-triage/solution/triage.ts` | ts | yes | 36 | `let raw: unknown;` |
| 4 | `structured-output` | py | code: `code/py/projects/b-triage/solution/triage.py` | py | yes | 43 | `"""Parse the model's answer into four separate fields.` |
| 5 | `structured-output` | ts | code: `code/ts/projects/b-triage/solution/triage.ts` | ts | yes | 12 | `const { parts } = this.promptFor(version);` |
| 6 | `structured-output` | py | code: `code/py/projects/b-triage/solution/triage.py` | py | yes | 11 | `parts, _ = self.prompt_for(version)` |
| 7 | `measured` | ts | code: `code/ts/projects/b-triage/solution/triage.ts` | ts | yes | 25 | `const predictions: { predicted: string; actual: string }[] = [];` |
| 8 | `measured` | py | code: `code/py/projects/b-triage/solution/triage.py` | py | yes | 24 | `predictions: list[dict[str, str]] = []` |
| 9 | `run` | both | no | shell | yes | 2 | `cd code/ts` |
| 10 | `run` | both | no | shell | yes | 2 | `cd code/py` |
| 11 | `run` | ts | code: `code/ts/snippets/proj-b/evaluate.ts` | ts | yes | 11 | `import {` |
| 12 | `run` | py | code: `code/py/snippets/proj_b/evaluate.py` | py | yes | 11 | `import sys` |
| 13 | `run` | ts | no | shell | yes | 2 | `cd code/ts` |
| 14 | `run` | py | no | shell | yes | 2 | `cd code/py` |
| 15 | `acceptance` | ts | no | shell | yes | 3 | `cd code/ts` |
| 16 | `acceptance` | py | no | shell | yes | 3 | `cd code/py` |

### projects/c-docs-qa.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `ingestion` | ts | code: `code/ts/projects/c-docs-qa/solution/documents.ts` | ts | yes | 12 | `const raw =` |
| 2 | `ingestion` | py | code: `code/py/projects/c-docs-qa/solution/documents.py` | py | yes | 5 | `raw = data if isinstance(data, str) else data.decode("latin-1")` |
| 3 | `run` | both | no | shell | yes | 2 | `cd code/ts` |
| 4 | `run` | both | no | shell | yes | 2 | `cd code/py` |
| 5 | `run` | ts | code: `code/ts/snippets/proj-c/evaluate.ts` | ts | yes | 18 | `import {` |
| 6 | `run` | py | code: `code/py/snippets/proj_c/evaluate.py` | py | yes | 17 | `import sys` |
| 7 | `run` | ts | no | shell | yes | 2 | `cd code/ts` |
| 8 | `run` | py | no | shell | yes | 2 | `cd code/py` |
| 9 | `acceptance` | ts | no | shell | yes | 3 | `cd code/ts` |
| 10 | `acceptance` | py | no | shell | yes | 3 | `cd code/py` |

### projects/d-research-agent.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `run` | ts | no | shell | yes | 2 | `cd code/ts` |
| 2 | `run` | py | no | shell | yes | 2 | `cd code/py` |
| 3 | `build` | ts | code: `code/ts/projects/d-research-agent/solution/agent.ts` | ts | yes | 104 | `async run(question: string): Promise<ResearchReport> {` |
| 4 | `build` | py | code: `code/py/projects/d-research-agent/solution/agent.py` | py | yes | 92 | `def run(self, question: str) -> ResearchReport:` |

### projects/e-coding-agent.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `run` | both | no | shell | yes | 5 | `# Run starter acceptance tests (expected to fail)` |
| 2 | `run` | both | no | shell | yes | 5 | `# Run starter acceptance tests (expected to fail)` |
| 3 | `build` | ts | code: `code/ts/projects/e-coding-agent/solution/agent.ts` | ts | yes | 207 | `/**` |
| 4 | `build` | py | code: `code/py/projects/e-coding-agent/solution/agent.py` | py | no | 183 | `"""Project E Solution: Mini coding agent (Python track).` |

### projects/f-voice-assistant.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `run` | both | no | shell | yes | 5 | `# Run starter acceptance tests (expected to fail)` |
| 2 | `run` | both | no | shell | yes | 5 | `# Run starter acceptance tests (expected to fail)` |
| 3 | `build` | ts | code: `code/ts/projects/f-voice-assistant/solution/service.… | ts | yes | 395 | `/**` |
| 4 | `build` | py | code: `code/py/projects/f-voice-assistant/solution/service.… | py | no | 455 | `"""Project F Solution: voice assistant over genuine typed provider seams.` |

### projects/g-distil-and-serve.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `run` | both | no | shell | yes | 5 | `# Run starter acceptance tests (expected to fail 4/4)` |
| 2 | `run` | both | no | shell | yes | 5 | `# Run starter acceptance tests (expected to fail 4/4)` |
| 3 | `build` | ts | code: `code/ts/snippets/proj-g/service.ts` | ts | yes | 60 | `// code/ts/snippets/proj-g/service.ts` |
| 4 | `build` | py | code: `code/py/snippets/proj_g/service.py` | py | yes | 36 | `# code/py/snippets/proj_g/service.py` |

### projects/h-chatbot-to-production.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `gateway-and-policies` | none | no | ts | no | 6 | `{` |
| 2 | `observability-and-traces` | none | no | ts | no | 10 | `{` |
| 3 | `run` | both | no | shell | yes | 1 | `pnpm project H` |
| 4 | `run` | both | no | shell | yes | 1 | `pnpm project H --solution` |
| 5 | `run` | both | no | shell | yes | 2 | `uv run project H` |

### capstone.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `architecture-brief` | both | no | prose-diagram | no | 27 | `[ End User / Web Client ]` |

### run-the-code.html

| # | heading | language | synced / file | kind | runnable | lines | first line |
|---:|---|---|---|---|:---:|---:|---|
| 1 | `install` | both | no | prose-diagram | no | 2 | `nvm use # Node 26.13.0 from .nvmrc` |
| 2 | `install` | ts | no | shell | yes | 2 | `cd code/ts` |
| 3 | `install` | py | no | shell | yes | 2 | `cd code/py` |
| 4 | `keys-and-offline` | both | no | shell | yes | 2 | `# Local shell only. A placeholder, not a credential.` |
| 5 | `commands` | ts | no | shell | yes | 7 | `pnpm ex 02.1` |
| 6 | `commands` | py | no | shell | yes | 7 | `uv run ex 02.1` |
| 7 | `databases` | both | no | shell | yes | 3 | `make up # start Postgres on 127.0.0.1:5432; never pulls an image` |

