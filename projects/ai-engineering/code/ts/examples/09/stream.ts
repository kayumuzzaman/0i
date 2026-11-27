// EXAMPLE: four lines in the shape of Ollama's /api/chat stream (stream defaults to true and returns one
// JSON object per line; the last has done, done_reason, eval_count and eval_duration in nanoseconds).
// The words and numbers are authored, not a model's output.
const lines = [
  '{"message":{"role":"assistant","content":"Weights"},"done":false}',
  '{"message":{"role":"assistant","content":" in"},"done":false}',
  '{"message":{"role":"assistant","content":" fewer bits."},"done":false}',
  '{"message":{"role":"assistant","content":""},"done":true,"done_reason":"stop","eval_count":4,"eval_duration":100000000}',
];

// #region parse
let text = "";
let final:
  | { done_reason: string; eval_count: number; eval_duration: number }
  | undefined;
for (const line of lines) {
  const event = JSON.parse(line);
  if (event.done) final = event;
  else text += event.message.content;
}
if (!final) throw new Error("stream ended before a done line");
const tokensPerSecond = final.eval_count / (final.eval_duration / 1e9); // the duration is in nanoseconds
// #endregion parse

console.log(`text: ${text}`);
console.log(`done_reason: ${final.done_reason}`);
console.log(`tokens: ${final.eval_count}`);
console.log(`speed: ${tokensPerSecond.toFixed(1)} tokens per second`);
