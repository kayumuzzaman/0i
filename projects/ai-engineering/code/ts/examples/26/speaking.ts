/**
 * Chapter 26: the speaking half of a voice turn.
 *
 *   node examples/26/speaking.ts
 *
 * Part 1 cuts a model's streamed text into chunks a TTS engine can start on
 * before the reply is finished. Part 2 handles a barge-in: the caller talks
 * over the agent, playback stops, and the conversation history is cut to what
 * the caller actually heard. The word timings stand in for the alignment a
 * TTS engine returns (EXAMPLE: 60 ms plus 45 ms per letter, plus a pause at
 * punctuation); no audio is synthesised and no provider is called.
 */

// #region chunker
/**
 * Flush a chunk at the end of a sentence, or at a comma once the chunk has
 * enough words to be worth speaking. The first chunk is what the caller waits
 * for, so it may be short; later ones can be longer.
 */
export function chunkForSpeech(
  deltas: string[],
  firstMinWords = 4,
  laterMinWords = 8,
): string[] {
  const chunks: string[] = [];
  let buffer = "";
  for (const delta of deltas) {
    buffer += delta;
    for (;;) {
      const min = chunks.length === 0 ? firstMinWords : laterMinWords;
      const match = /[.!?](\s|$)|,\s/g;
      let cut = -1;
      for (let m = match.exec(buffer); m; m = match.exec(buffer)) {
        const head = buffer.slice(0, m.index + 1);
        const words = head.trim().split(/\s+/).length;
        if (/[.!?]/.test(m[0][0]) || words >= min) {
          cut = m.index + 1;
          break;
        }
      }
      if (cut < 0) break;
      chunks.push(buffer.slice(0, cut).trim());
      buffer = buffer.slice(cut);
    }
  }
  if (buffer.trim()) chunks.push(buffer.trim());
  return chunks;
}
// #endregion chunker

// #region barge-in
export interface Word {
  text: string;
  startMs: number;
  endMs: number;
}

/** EXAMPLE alignment: what a TTS engine's word timestamps look like. */
export function align(text: string): Word[] {
  const words: Word[] = [];
  let t = 0;
  for (const w of text.split(" ")) {
    const ms = 60 + 45 * w.replace(/[^A-Za-z0-9]/g, "").length;
    words.push({ text: w, startMs: t, endMs: t + ms });
    t += ms + (/[.,]$/.test(w) ? 250 : 40);
  }
  return words;
}

/**
 * The caller started speaking at `heardMs` into playback. Keep the words that
 * finished playing; the rest was generated and sent but never heard.
 */
export function truncateAt(words: Word[], heardMs: number) {
  const heard = words.filter((w) => w.endMs <= heardMs);
  return {
    heardText: heard.map((w) => w.text).join(" "),
    unheardWords: words.length - heard.length,
    // The Realtime API's client events for this moment, over a WebSocket.
    events: [
      { type: "response.cancel" },
      {
        type: "conversation.item.truncate",
        item_id: "item_reply_7",
        content_index: 0,
        audio_end_ms: heardMs,
      },
    ],
  };
}
// #endregion barge-in

// #region main
function main(): void {
  console.log("== 1. streaming text into speakable chunks");
  const reply =
    "Your refund for invoice KS-2026-0412 is approved. It goes back to the card ending 4417, " +
    "and you will see it within five working days. If it has not arrived by the twelfth, " +
    "reply to this message and I will open a ticket.";
  // The model streams a few characters at a time; cut the reply the same way.
  const deltas = reply.match(/.{1,7}/g) ?? [];
  console.log(`${deltas.length} text deltas from the model`);
  const chunks = chunkForSpeech(deltas);
  for (const [i, c] of chunks.entries()) {
    console.log(`  chunk ${i + 1} (${c.split(" ").length} words): ${c}`);
  }
  const firstChunkEnd = reply.indexOf(chunks[0]) + chunks[0].length;
  console.log(
    `TTS can start after ${Math.ceil(firstChunkEnd / 7)} of ${deltas.length} deltas instead of all of them`,
  );

  console.log("\n== 2. barge-in: the caller interrupts");
  const words = align(reply);
  const total = words[words.length - 1].endMs;
  console.log(
    `reply audio is ${total} ms; the server sent all of it within the first second`,
  );
  const interruptedAt = 4200;
  const cut = truncateAt(words, interruptedAt);
  console.log(
    `caller speech started at ${interruptedAt} ms; stop playback, clear the buffer`,
  );
  console.log(`heard: "${cut.heardText}"`);
  console.log(`never heard: ${cut.unheardWords} of ${words.length} words`);
  for (const e of cut.events) console.log(`send ${JSON.stringify(e)}`);
  console.log(
    "history without the truncate says the caller heard the refund date and the ticket offer;",
  );
  console.log("history with it ends where the caller stopped listening.");
}
// #endregion main

if (import.meta.url === `file://${process.argv[1]}`) main();
