// EXAMPLE replies, normalised to the lab helper's shape: { text, reason }.
type Completion = { text: string; reason: string };

function parses(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

// #region verdict
function verdict(reply: Completion): string {
  // Read the stop reason first: a cut-off reply can still parse.
  if (reply.reason === "length") return "cut off: regenerate with more room";
  if (reply.reason !== "stop") return `no answer: ${reply.reason}`;
  return parses(reply.text) ? "use it" : "not JSON: check the prompt";
}
// #endregion verdict

const replies: Completion[] = [
  { text: '{"answer":"Use a budget.","sources":["guide"]}', reason: "stop" },
  { text: '{"answer":"Use a bud', reason: "length" },
  { text: "196", reason: "length" },
  { text: "", reason: "refusal" },
  { text: "Sure! Here is the JSON:", reason: "stop" },
];
console.log("reason   parses  verdict");
for (const reply of replies) {
  const parsed = parses(reply.text) ? "yes" : "no";
  console.log(`${reply.reason.padEnd(9)}${parsed.padEnd(8)}${verdict(reply)}`);
}
