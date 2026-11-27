(function () {
  "use strict";
  var root = document.getElementById("stream-viewer");
  var data = window.CH7_STREAMS;
  if (!root || !data) return;
  var select = root.querySelector("#stream-format");
  var position = root.querySelector("[data-stream-position]");
  var raw = root.querySelector("[data-stream-raw]");
  var note = root.querySelector("[data-stream-note]");
  var textOut = root.querySelector("[data-stream-text]");
  var chunkOut = root.querySelector("[data-stream-chunk]");
  var step = 0;

  var STOPS = {
    anthropic: { end_turn: "stop", stop_sequence: "stop", max_tokens: "length", model_context_window_exceeded: "length", tool_use: "tool_calls", refusal: "content_filter" },
    openai: { completed: "stop", max_output_tokens: "length", content_filter: "content_filter" },
    gemini: { completed: "stop", incomplete: "length", requires_action: "tool_calls" },
    compatible: { stop: "stop", length: "length", tool_calls: "tool_calls", content_filter: "content_filter" }
  };

  function family(name) { return name.split("-")[0]; }
  function sse(e) {
    var body = typeof e.data === "string" ? e.data : JSON.stringify(e.data);
    return (e.event === null ? "" : "event: " + e.event + "\n") + "data: " + body;
  }
  function done(fam, value) {
    return { type: "done", stopReason: (STOPS[fam] || {})[value] || "error", providerStopReason: value };
  }

  // What the provider layer does with one event: [emitted chunk or null, explanation].
  // st carries what the layer remembers between events (open tool blocks, output steps).
  function interpret(fam, e, st) {
    var d = e.data;
    if (d === "[DONE]") {
      if (fam === "compatible") return [done(fam, st.stop), "A [DONE] marker ends the stream: the layer yields its one final done chunk."];
      return [null, "A [DONE] marker after the last JSON event. The layer stops reading."];
    }
    if (e.event === "error" || d.type === "error" || d.event_type === "error") {
      // Claude and Gemini nest the error; OpenAI's Responses error carries code and message at the top level.
      var err = d.error || {};
      return [{ throws: "ProviderError", type: err.type || err.code || d.code || "error", status: 200 },
        "An error event after the HTTP 200: the status already said success, so the layer must raise this itself instead of returning partial text."];
    }
    if (fam === "anthropic") {
      if (d.type === "content_block_delta" && d.delta.type === "text_delta") return [{ type: "text", text: d.delta.text }, "A text_delta: new text for content block " + d.index + "."];
      if (d.type === "content_block_delta" && d.delta.type === "input_json_delta") {
        st.tools[d.index].arguments += d.delta.partial_json;
        return [null, "An input_json_delta: a piece of the tool's arguments. Keep it; it is not usable until the block stops."];
      }
      if (d.type === "content_block_start" && d.content_block.type === "tool_use") {
        st.tools[d.index] = { id: d.content_block.id, name: d.content_block.name, arguments: "" };
        return [null, "A tool_use block opens: the model is calling " + d.content_block.name + "."];
      }
      if (d.type === "content_block_stop" && st.tools[d.index]) {
        var tool = st.tools[d.index];
        delete st.tools[d.index];
        return [{ type: "tool_call", id: tool.id, name: tool.name, arguments: tool.arguments }, "The tool block is complete, so the layer yields one tool_call chunk."];
      }
      if (d.type === "message_start") return [null, "message_start carries the message ID and input usage, including any cache reads and writes."];
      if (d.type === "message_delta") return [null, "message_delta carries stop_reason " + d.delta.stop_reason + " and the cumulative output token count."];
      if (d.type === "message_stop") return [done(fam, st.stop), "message_stop ends the stream: the layer yields its one final done chunk."];
      if (d.type === "content_block_start") return [null, "A new " + d.content_block.type + " block opens at index " + d.index + "; only text and tool blocks reach the caller."];
      if (d.type === "ping") return [null, "A ping keeps the connection alive. Ignore it."];
      return [null, d.type + ": nothing for the caller, so the layer ignores it (thinking blocks and unknown events included)."];
    }
    if (fam === "openai") {
      if (d.type === "response.output_text.delta") return [{ type: "text", text: d.delta }, "response.output_text.delta, sequence " + d.sequence_number + ": new text."];
      if (d.type === "response.created") return [null, "response.created gives the response ID, the handle for previous_response_id."];
      if (d.type === "response.output_item.added" && d.item.type === "function_call") {
        st.tools[d.item.id] = { id: d.item.call_id, name: d.item.name };
        st.called = true;
        return [null, "A function_call item opens: the model is calling " + d.item.name + "."];
      }
      if (d.type === "response.function_call_arguments.done" && st.tools[d.item_id]) {
        var call = st.tools[d.item_id];
        return [{ type: "tool_call", id: call.id, name: call.name, arguments: d.arguments }, "The arguments are complete, so the layer yields one tool_call chunk."];
      }
      if (/^response\.(completed|incomplete|failed)$/.test(d.type)) {
        var r = d.response;
        var value = r.status === "incomplete" ? (r.incomplete_details || {}).reason : r.status;
        var chunk = done(fam, value);
        if (st.called && value === "completed") chunk.stopReason = "tool_calls";
        return [chunk, d.type + " is the terminal event: status and usage, then the done chunk."];
      }
      return [null, d.type + ": bookkeeping for items and content parts. Nothing to show the reader."];
    }
    if (fam === "gemini") {
      if (d.event_type === "step.start") { if (d.step.type === "model_output") st.steps[d.index] = true; return [null, "step.start opens a " + d.step.type + " step at index " + d.index + "."]; }
      if (d.event_type === "step.delta" && st.steps[d.index] && d.delta.type === "text") return [{ type: "text", text: d.delta.text }, "step.delta in a model_output step: new text."];
      if (d.event_type === "step.delta") return [null, "step.delta of type " + d.delta.type + " in a step that is not model output. Ignore it."];
      if (d.event_type === "interaction.completed") return [done(fam, d.interaction.status), "interaction.completed: final status and usage, then the done chunk."];
      if (d.event_type === "interaction.created") return [null, "interaction.created gives the interaction ID, the handle for previous_interaction_id."];
      return [null, d.event_type + ": progress information. Nothing to show the reader."];
    }
    var choice = (d.choices || [])[0] || {};
    if (d.usage && !(d.choices || []).length) return [null, "A usage chunk with empty choices (stream_options.include_usage): token counts for the whole request."];
    if (choice.finish_reason) { st.stop = choice.finish_reason; return [null, "finish_reason " + choice.finish_reason + ": the text is over; usage and [DONE] follow."]; }
    if (choice.delta && choice.delta.content) return [{ type: "text", text: choice.delta.content }, "A chat.completion.chunk with no event name: delta.content is new text."];
    return [null, "A chunk with no new text."];
  }

  function render() {
    var name = select.value;
    var fam = family(name);
    var events = data.streams[name].events;
    var text = "";
    var chunk = null;
    var why = "Press Next event to read the first server-sent event.";
    var st = { steps: {}, tools: {}, stop: "", called: false };
    for (var i = 0; i < step; i += 1) {
      var d = events[i].data;
      if (fam === "anthropic" && d && d.type === "message_delta") st.stop = d.delta.stop_reason;
      var result = interpret(fam, events[i], st);
      chunk = result[0];
      why = result[1];
      if (chunk && chunk.type === "text") text += chunk.text;
    }
    position.textContent = "Event " + step + " of " + events.length + " · " + data.streams[name].label;
    raw.textContent = step === 0 ? "(nothing received yet)" : sse(events[step - 1]);
    note.textContent = why;
    textOut.textContent = text;
    chunkOut.textContent = step === 0 ? "(nothing yet)" : chunk === null ? "(nothing: this event produces no chunk)" : JSON.stringify(chunk, null, 2);
  }

  function go(to) {
    var count = data.streams[select.value].events.length;
    step = Math.max(0, Math.min(count, to));
    render();
  }
  root.querySelector("[data-stream='first']").addEventListener("click", function () { go(0); });
  root.querySelector("[data-stream='prev']").addEventListener("click", function () { go(step - 1); });
  root.querySelector("[data-stream='next']").addEventListener("click", function () { go(step + 1); });
  root.querySelector("[data-stream='last']").addEventListener("click", function () { go(Infinity); });
  select.addEventListener("change", function () { go(0); });
  render();
})();
