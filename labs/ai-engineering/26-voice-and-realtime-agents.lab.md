---
title: Teach a voice pipeline when to listen and when to stop talking
minutes: 40
goal: Detect speech from raw samples, find the end of a turn without cutting people off, handle barge-in and budget the wait for the first audio.
---
A voice agent has to decide, every 20 milliseconds, whether somebody is speaking. Get it wrong one way and it talks over people. Get it wrong the other way and it sits there.

The audio is a few numbers and the timings are EXAMPLE values. No model, microphone or speaker is used.

## code | rms | Is this frame speech?
see: mental-model

Write `isSpeech(frame, threshold)`. `frame` holds samples between -1 and 1. Return true when its root-mean-square energy, √(Σx² / N), is **above** `threshold`. An empty frame is silence.

```ts setup
// A frame is an array of samples.
```

```ts starter
function isSpeech(frame: number[], threshold: number): boolean {
  return frame.reduce((a, x) => a + x, 0) / frame.length > threshold;
}
```

```ts tests
test('a loud wave is speech, although its average is zero', () => {
  assert.equal(isSpeech([0.5, -0.5, 0.5, -0.5], 0.05), true);
});
test('room hum is not', () => {
  assert.equal(isSpeech([0.01, -0.02, 0.01, -0.01], 0.05), false);
});
test('empty is silence', () => {
  assert.equal(isSpeech([], 0.05), false);
});
test('the threshold is compared with the root of the mean square', () => {
  assert.equal(isSpeech([0.1, -0.1], 0.05), true, 'RMS is 0.1, mean square is only 0.01');
});
test('one click in a quiet frame is not speech', () => {
  const click = Array.from({ length: 100 }, (_, i) => (i === 0 ? 1 : 0));
  assert.equal(isSpeech(click, 0.2), false, 'RMS is 0.1, although the peak is 1');
});
test('it is the RMS, not the average size, and it has to be above the threshold', () => {
  assert.equal(isSpeech([0.4, 0, 0, 0], 0.15), true, 'RMS is 0.2, the average size only 0.1');
  assert.equal(isSpeech([0.5, -0.5], 0.5), false, 'exactly on the threshold is not above it');
});
```

```ts solution
function isSpeech(frame: number[], threshold: number): boolean {
  if (frame.length === 0) return false;
  return Math.sqrt(frame.reduce((a, x) => a + x * x, 0) / frame.length) > threshold;
}
```

```ts wrong | Forgets the square root
function isSpeech(frame: number[], threshold: number): boolean {
  if (frame.length === 0) return false;
  return frame.reduce((a, x) => a + x * x, 0) / frame.length > threshold;
}
```

```ts wrong | Looks at the loudest sample, so a click counts as speech
function isSpeech(frame: number[], threshold: number): boolean {
  return Math.max(0, ...frame.map(Math.abs)) > threshold;
}
```

hint: Square, average, then take the root. Squaring is what stops positive and negative samples cancelling.
why: This gate keeps silence and hum away from the recogniser, which can otherwise invent words for them.

## code | turn | End the turn, and not too soon
see: failures-title

Write `turnEnds(speech, frameMs, hangoverMs)`. `speech` has one boolean per frame. Return the indexes of the frames at which a turn **ends**: the frame where the silence after speech first reaches `hangoverMs`. Silence before anyone has spoken ends nothing, and one stretch of silence ends a turn only once.

```ts setup
// 'S' is a speech frame, '.' is silence. Each frame is 100 ms.
const frames = (s: string): boolean[] => [...s].map((c) => c === 'S');
const TALK = 'SSS..SSSS......S.....';
```

```ts starter
function turnEnds(speech: boolean[], frameMs: number, hangoverMs: number): number[] {
  return speech.flatMap((s, i) => (!s && speech[i - 1] ? [i] : []));
}
```

```ts tests
test('a breath of 200 ms does not end the turn at a 500 ms hang-over', () => {
  assert.deepEqual(turnEnds(frames(TALK), 100, 500), [13, 20]);
});
test('a short hang-over cuts the speaker off mid-sentence', () => {
  assert.deepEqual(turnEnds(frames(TALK), 100, 200), [4, 10, 17]);
});
test('silence alone ends nothing', () => {
  assert.deepEqual(turnEnds(frames('..........'), 100, 300), []);
});
test('a hang-over between two frames ends at the frame that passes it', () => {
  assert.deepEqual(turnEnds(frames(TALK), 100, 250), [11, 18]);
});
```

```ts solution
function turnEnds(speech: boolean[], frameMs: number, hangoverMs: number): number[] {
  const ends: number[] = [];
  let talking = false;
  let quiet = 0;
  speech.forEach((s, i) => {
    if (s) { talking = true; quiet = 0; return; }
    quiet += frameMs;
    if (talking && quiet >= hangoverMs) { ends.push(i); talking = false; }
  });
  return ends;
}
```

```ts wrong | Never resets the silence counter when speech returns
function turnEnds(speech: boolean[], frameMs: number, hangoverMs: number): number[] {
  const ends: number[] = [];
  let talking = false;
  let quiet = 0;
  speech.forEach((s, i) => {
    if (s) { talking = true; return; }
    quiet += frameMs;
    if (talking && quiet >= hangoverMs) { ends.push(i); talking = false; quiet = 0; }
  });
  return ends;
}
```

hint: Keep two variables: whether a turn is open, and how long it has been quiet.
why: The hang-over is a trade. Every millisecond you add to stop interrupting people is a millisecond added to every reply.

## code | bargein | Stop talking when spoken to
see: mental-model

Write `onFrame(state, speech)`. `state` is `{ mode: 'listening' | 'speaking', queue: string[], ttsRunning: boolean }`. If the assistant is speaking and `speech` is true, return a new state that is listening, with an **empty** queue and TTS cancelled. Otherwise return the state as it is.

```ts setup
interface State { mode: 'listening' | 'speaking'; queue: string[]; ttsRunning: boolean }
const SPEAKING: State = { mode: 'speaking', queue: ['chunk2', 'chunk3'], ttsRunning: true };
```

```ts starter
function onFrame(state: State, speech: boolean): State {
  return speech ? { ...state, mode: 'listening' } : state;
}
```

```ts tests
test('speech during playback flushes the queue and cancels synthesis', () => {
  assert.deepEqual(onFrame(SPEAKING, true), { mode: 'listening', queue: [], ttsRunning: false });
});
test('silence lets the assistant continue', () => {
  assert.deepEqual(onFrame(SPEAKING, false), SPEAKING);
});
test('speech while listening cancels nothing', () => {
  const s: State = { mode: 'listening', queue: [], ttsRunning: true };
  assert.deepEqual(onFrame(s, true), s);
});
test('the old state is left alone', () => {
  const before: State = { mode: 'speaking', queue: ['chunk2', 'chunk3'], ttsRunning: true };
  onFrame(before, true);
  assert.deepEqual(before, { mode: 'speaking', queue: ['chunk2', 'chunk3'], ttsRunning: true }, 'return a new state, do not change the one you were given');
});
```

```ts solution
function onFrame(state: State, speech: boolean): State {
  if (state.mode !== 'speaking' || !speech) return state;
  return { mode: 'listening', queue: [], ttsRunning: false };
}
```

```ts wrong | Stops the sound but leaves synthesis running
function onFrame(state: State, speech: boolean): State {
  if (state.mode !== 'speaking' || !speech) return state;
  return { ...state, mode: 'listening', queue: [] };
}
```

```ts wrong | Changes the state it was given
function onFrame(state: State, speech: boolean): State {
  if (state.mode !== 'speaking' || !speech) return state;
  state.mode = 'listening';
  state.queue.length = 0;
  state.ttsRunning = false;
  return state;
}
```

hint: Three things stop together: the mode, the queued audio and the synthesiser.
why: If synthesis keeps running, its next chunk plays over the person, and you pay for speech nobody wants.

## number | wait | How long until the first sound?
see: check-yourself
A cascade has a 500 ms end-of-speech hang-over, then speech-to-text takes 150 ms, the model's first clause takes 300 ms and the first audio from text-to-speech takes 120 ms. The stages run one after another. Speech synthesis then makes 4 seconds of audio in 0.8 seconds.

field: Time from the person stopping to the first sound || 1070 || 0 || ms
field: Real-Time Factor of the synthesis || 0.2 || 0.001
hint: RTF is processing time divided by audio duration.
why: The synthesiser runs five times faster than real time, and the person still waits over a second. RTF measures throughput, not the wait.
