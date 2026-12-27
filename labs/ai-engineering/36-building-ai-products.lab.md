---
title: Decide whether the feature is worth shipping
minutes: 40
goal: Price an AI feature including the handovers, make it beat a plain baseline and hand the right turns to a person.
---
A team wants a support copilot. A person takes 12 minutes per ticket at $45 an hour, and 10,000 tickets arrive each month. The demo looks great. You write the numbers.

All prices and scores here are the chapter's assumed examples.

## number | economics | What it really saves
see: economics

The model uses 1,200 input tokens and 350 output tokens per ticket, at $2.50 and $10 per million. Fixed overhead is $250 a month. The build costs $15,000.

In a pilot, **30%** of tickets still went to a person, who spent the full 12 minutes. The model ran on every ticket.

field: Cost of one ticket handled by a person || 9 || 0 || $
field: Model tokens cost of one ticket || 0.0065 || 0.0001 || $
field: Net saving per month with the 30% handover || 62685 || 5 || $
field: Months to pay back the build || 0.24 || 0.01 || months
hint: Monthly AI cost is tokens for 10,000 tickets, plus overhead, plus 3,000 tickets handled by people.
why: Leaving out the handover overstates the saving by $27,000 a month. A cheap model does not make a cheap feature if people redo its work.

## code | ship | Beat the baseline first
see: wrong-tool

Write `review(doc)`. Return the list of problems, in any order:

- `'baseline'`: the target score is not strictly above the non-AI baseline
- `'fallback'`: no human fallback plan
- `'failures'`: no failure modes listed
- `'economics'`: the AI cost per ticket, including the share handed to a person, is not below the human cost. The model runs on every ticket, also on those that are handed over

```ts setup
interface Doc {
  target: number; baseline: number; fallback: string; failureModes: string[];
  humanCost: number; modelCost: number; handover: number; // handover is a share, 0 to 1
}
const good: Doc = { target: 0.92, baseline: 0.68, fallback: 'page the on-call', failureModes: ['stale runbook'], humanCost: 9, modelCost: 0.0065, handover: 0.3 };
```

```ts starter
function review(doc: Doc): string[] {
  return doc.modelCost < doc.humanCost ? [] : ['economics'];
}
```

```ts tests
const run = (patch: Partial<Doc>) => review({ ...good, ...patch }).sort();
test('a sound design has no problems', () => {
  assert.deepEqual(run({}), []);
});
test('matching a regex is not good enough', () => {
  assert.deepEqual(run({ target: 0.84, baseline: 0.84 }), ['baseline']);
});
test('missing safety sections are both reported', () => {
  assert.deepEqual(run({ fallback: '  ', failureModes: [] }), ['failures', 'fallback']);
});
test('a model that hands almost everything over saves nothing', () => {
  assert.deepEqual(run({ handover: 1 }), ['economics']);
});
test('the model is paid for on every ticket, and breaking even is not a saving', () => {
  assert.deepEqual(run({ humanCost: 10, modelCost: 5, handover: 0.5 }), ['economics']);
});
```

```ts solution
function review(doc: Doc): string[] {
  const problems: string[] = [];
  if (doc.target <= doc.baseline) problems.push('baseline');
  if (doc.fallback.trim() === '') problems.push('fallback');
  if (doc.failureModes.length === 0) problems.push('failures');
  if (doc.modelCost + doc.handover * doc.humanCost >= doc.humanCost) problems.push('economics');
  return problems;
}
```

```ts wrong | Compares the token price alone with a person, as the demo did
function review(doc: Doc): string[] {
  const problems: string[] = [];
  if (doc.target <= doc.baseline) problems.push('baseline');
  if (doc.fallback.trim() === '') problems.push('fallback');
  if (doc.failureModes.length === 0) problems.push('failures');
  if (doc.modelCost >= doc.humanCost) problems.push('economics');
  return problems;
}
```

hint: The cost of one ticket is the model call plus `handover` of a person's time.
why: If an 84% regex exists, an 84% model adds latency and a bill and nothing else.

## code | handoff | Hand over the right turns
see: human-review

Write `handoff(turn)`. Return the reason, or `null` to answer the user directly. Check in this order:

1. `'policy'`: a guardrail blocked the draft
2. `'requested'`: the user asks for a person, meaning the message contains `talk to`, `speak to` or `speak with` followed somewhere by `human`, `person` or `agent`
3. `'low_confidence'`: `confidence` is below 0.75

```ts setup
interface Turn { message: string; confidence: number; blocked: boolean }
const turn = (message: string, confidence = 0.9, blocked = false): Turn => ({ message, confidence, blocked });
```

```ts starter
function handoff(turn: Turn): string | null {
  return /human|agent|person/i.test(turn.message) ? 'requested' : null;
}
```

```ts tests
test('a normal confident answer is delivered', () => {
  assert.equal(handoff(turn('How do I rotate the key?')), null);
});
test('asking for a person is honoured even when confidence is high', () => {
  assert.equal(handoff(turn('Let me TALK TO a real person', 0.99)), 'requested');
});
test('a question about the deploy agent is not a request for a human', () => {
  assert.equal(handoff(turn('Why did the deploy agent crash?')), null);
});
test('low confidence hands over, and 0.75 itself does not', () => {
  assert.equal(handoff(turn('Why?', 0.54)), 'low_confidence');
  assert.equal(handoff(turn('Why?', 0.75)), null);
});
test('a blocked draft wins over everything', () => {
  assert.equal(handoff(turn('talk to a human', 0.2, true)), 'policy');
});
test('all three phrases work, and the noun has to come after them', () => {
  assert.equal(handoff(turn('I want to speak to an agent')), 'requested');
  assert.equal(handoff(turn('Can I speak with a human, please?')), 'requested');
  assert.equal(handoff(turn('The agent told me to speak to billing')), null, 'agent comes before the phrase here');
});
```

```ts solution
function handoff(turn: Turn): string | null {
  if (turn.blocked) return 'policy';
  if (/\b(talk to|speak to|speak with)\b.*\b(human|person|agent)\b/i.test(turn.message)) return 'requested';
  return turn.confidence < 0.75 ? 'low_confidence' : null;
}
```

```ts wrong | Treats any mention of the word agent as a plea for help
function handoff(turn: Turn): string | null {
  if (turn.blocked) return 'policy';
  if (/human|person|agent/i.test(turn.message)) return 'requested';
  return turn.confidence < 0.75 ? 'low_confidence' : null;
}
```

hint: One regular expression with the verb phrase, then `.*`, then the noun.
why: A phrase list misses many ways of asking, so real products add a button. Matching a lone keyword is worse, because it floods the queue.

## number | abtest | Read the test, then the guardrail
see: measuring-value

Kestrel ran the copilot as a controlled test for four weeks, split by customer. Arm A worked as before; arm B had the copilot's drafts. All counts are the chapter's EXAMPLE figures.

Arm A resolved 1,560 of 2,400 tickets within 24 hours, and 78 of those 1,560 were reopened within 7 days. Arm B resolved 1,680 of 2,400, and 118 of those 1,680 were reopened.

field: Lift in tickets resolved within 24 hours, B minus A || 5 || 0.05 || points
field: Reopen rate in arm B || 7.02 || 0.05 || %
field: Tickets resolved and not reopened per 1,000 in arm A || 617.5 || 0.5
field: The same in arm B || 650.8 || 0.5
hint: Resolved and not reopened is resolved minus reopened, per 2,400 tickets, times 1,000.
why: The copilot closes more tickets and more of them come back. The net is still up, by about 33 tickets per 1,000, but only the guardrail tells you that, and the reopened tickets tell you what to fix.
