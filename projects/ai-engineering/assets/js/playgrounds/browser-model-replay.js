(function () {
  "use strict";
  var root = document.getElementById("browser-replay");
  var session = window.CHAPTER_09_BROWSER_MODEL;
  var templates = window.CHAPTER_09_CHAT_TEMPLATES;
  if (!root || !session || !templates) return;

  var turnSelect = root.querySelector("#replay-turn");
  var speedSelect = root.querySelector("#replay-speed");
  var templateSelect = root.querySelector("#replay-template");
  var promptBox = root.querySelector("[data-replay-prompt]");
  var output = root.querySelector("[data-replay-output]");
  var status = root.querySelector("[data-replay-status]");
  var playButton = root.querySelector("[data-replay-play]");
  var skipButton = root.querySelector("[data-replay-skip]");
  var resetButton = root.querySelector("[data-replay-reset]");
  var timer = null;
  var shown = 0;

  // Pairs of (user message index, assistant reply) in the recording.
  var turns = [];
  session.messages.forEach(function (message, index) {
    if (message.role === "assistant") turns.push({ user: index - 1, reply: message, assistant: index });
  });

  function reducedMotion() {
    return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  // split/join, not replace(): a message may contain "$&" or braces.
  function render(template, messages) {
    var body = messages.map(function (m) {
      return template.roles[m.role].split("{content}").join(m.content);
    });
    return template.bos + body.join("") + template.generation;
  }

  function currentTurn() {
    return turns[Number(turnSelect.value)];
  }

  function showPrompt() {
    var turn = currentTurn();
    var template = templates.templates[templateSelect.value];
    // The model gets the whole history up to this user message, then the open assistant turn.
    var history = session.messages.slice(0, turn.user + 1).map(function (m) {
      return { role: m.role, content: m.content };
    });
    promptBox.textContent = render(template, history);
  }

  function stop() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function seconds(ms) {
    return (ms / 1000).toFixed(2);
  }

  function showDone(turn) {
    var reply = turn.reply;
    var rate = reply.tokens / (reply.timing_ms / 1000);
    status.textContent = "Done. EXAMPLE numbers: " + reply.tokens + " tokens in " + seconds(reply.timing_ms) +
      " s (" + rate.toFixed(1) + " tokens per second), first token after " + reply.first_token_ms + " ms.";
    playButton.disabled = false;
  }

  function finish(turn) {
    stop();
    shown = turn.reply.chunks.length;
    output.textContent = turn.reply.content;
    showDone(turn);
  }

  function step(turn, speed) {
    var chunks = turn.reply.chunks;
    shown += 1;
    output.textContent = chunks.slice(0, shown).join("");
    if (shown >= chunks.length) {
      timer = null;
      showDone(turn);
      return;
    }
    var gap = (turn.reply.timing_ms - turn.reply.first_token_ms) / Math.max(1, chunks.length - 1);
    timer = setTimeout(function () { step(turn, speed); }, gap / speed);
  }

  function play() {
    stop();
    var turn = currentTurn();
    var speed = Number(speedSelect.value);
    output.textContent = "";
    shown = 0;
    if (speed === 0 || reducedMotion()) {
      finish(turn);
      return;
    }
    playButton.disabled = true;
    status.textContent = "Replaying the EXAMPLE reply. Nothing is being computed.";
    timer = setTimeout(function () { step(turn, speed); }, turn.reply.first_token_ms / speed);
  }

  function reset() {
    stop();
    shown = 0;
    output.textContent = "";
    playButton.disabled = false;
    status.textContent = "Ready. Press Replay to stream the recorded reply.";
    showPrompt();
  }

  turns.forEach(function (turn, index) {
    var option = document.createElement("option");
    option.value = String(index);
    option.textContent = (index + 1) + ". " + session.messages[turn.user].content;
    turnSelect.appendChild(option);
  });
  Object.keys(templates.templates).forEach(function (key) {
    var option = document.createElement("option");
    option.value = key;
    option.textContent = templates.templates[key].name;
    templateSelect.appendChild(option);
  });
  root.querySelector("[data-replay-model]").textContent = session.model;
  root.querySelector("[data-replay-dtype]").textContent = session.dtype;
  root.querySelector("[data-replay-device]").textContent = session.device;

  turnSelect.addEventListener("change", reset);
  templateSelect.addEventListener("change", showPrompt);
  playButton.addEventListener("click", play);
  skipButton.addEventListener("click", function () { finish(currentTurn()); });
  resetButton.addEventListener("click", reset);
  reset();
})();
