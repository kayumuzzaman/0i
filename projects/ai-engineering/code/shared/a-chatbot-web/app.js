/*
 * Project A chatbot page. Talks to the backend over HTTP (the same API in TypeScript and
 * Python) and reads the reply as server-sent events from a POST, with fetch: the browser's
 * EventSource can only GET, and a chat turn needs a request body.
 *
 * Demo mode (opened from disk, or with ?demo in the address): no backend. A small
 * in-page stand-in answers the same endpoints, replaying Chapter 7's EXAMPLE recordings
 * as the same event stream, so everything below runs the same code either way. The
 * recordings are read from the book's assets folder, so demo mode works when the page is
 * opened from the book's site or from disk; the backends serve only this folder.
 */
(function () {
  "use strict";

  var STORE_KEY = "project-a-chatbot";
  var DEMO =
    location.protocol === "file:" || new URLSearchParams(location.search).has("demo");
  var RECORDINGS_SRC = "../../../assets/data/chapter07-stream-formats.js";
  var MAX_TURNS = 200; // the servers' history cap (MAX_TURNS in chatbot.ts and chatbot.py)

  /** The newest MAX_TURNS turns, dropping the oldest pairs first, as the servers do. */
  function capped(turns) {
    var kept = turns.slice();
    while (kept.length > MAX_TURNS) kept.splice(0, 2);
    return kept;
  }

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    mode: $("mode"), provider: $("provider"), model: $("model"), think: $("think"),
    localOnly: $("local-only"), effortNote: $("effort-note"), newChat: $("new-chat"),
    log: $("log"), region: $("log-region"), status: $("status"), composer: $("composer"), prompt: $("prompt"),
    send: $("send"), stop: $("stop"), settings: $("settings"),
  };

  var view = null; // the latest ProvidersView from the server
  var history = []; // mirrors GET /api/history
  var running = null; // AbortController of the reply in progress

  /* ---------------- storage: optional, never required ---------------- */

  function loadSaved() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      var saved = raw ? JSON.parse(raw) : null;
      return saved && typeof saved === "object" ? saved : {};
    } catch (e) {
      return {}; // blocked storage (file: URLs, privacy settings) or bad data
    }
  }

  function save() {
    try {
      window.localStorage.setItem(
        STORE_KEY,
        JSON.stringify({ messages: history, thinkHarder: els.think.checked }),
      );
    } catch (e) {
      /* storage is a convenience: the server still holds the conversation */
    }
  }

  /* ---------------- SSE: the same rules as Chapter 7's parser ---------------- */

  function sseParser(onEvent) {
    var buffer = "";
    var event = null;
    var data = [];
    function line(text) {
      if (text === "") {
        if (data.length) onEvent(event || "message", data.join("\n"));
        event = null;
        data = [];
        return;
      }
      if (text.charAt(0) === ":") return;
      var colon = text.indexOf(":");
      var field = colon === -1 ? text : text.slice(0, colon);
      var value = colon === -1 ? "" : text.slice(colon + 1);
      if (value.charAt(0) === " ") value = value.slice(1);
      if (field === "event") event = value;
      else if (field === "data") data.push(value);
    }
    return {
      push: function (chunk) {
        buffer += chunk;
        var match;
        while ((match = /\r\n|\r|\n/.exec(buffer))) {
          if (match[0] === "\r" && match.index === buffer.length - 1) break;
          line(buffer.slice(0, match.index));
          buffer = buffer.slice(match.index + match[0].length);
        }
      },
      end: function () {
        if (buffer) line(buffer);
        line("");
      },
    };
  }

  /* ---------------- transport: the backend, or the demo stand-in ---------------- */

  function request(method, path, body, signal) {
    if (DEMO) return demo.handle(method, path, body, signal);
    var init = { method: method, signal: signal };
    if (body !== undefined) {
      init.headers = { "content-type": "application/json" };
      init.body = JSON.stringify(body);
    }
    return fetch(path.replace(/^\//, ""), init);
  }

  function api(method, path, body) {
    return request(method, path, body).then(function (response) {
      return response.json().then(function (data) {
        if (!response.ok) throw new Error(data.error || "HTTP " + response.status);
        return data;
      });
    });
  }

  /* ---------------- rendering ---------------- */

  function option(value, text) {
    var o = document.createElement("option");
    o.value = value;
    o.textContent = text;
    return o;
  }

  function currentModel() {
    var p = view && view.providers.find(function (x) { return x.id === view.provider; });
    var m = p && p.models.find(function (x) { return x.id === view.model; });
    return m || null;
  }

  function renderSettings() {
    els.provider.replaceChildren();
    view.providers.forEach(function (p) {
      var o = option(p.id, p.label + (p.local ? "" : " (hosted)"));
      o.disabled = !p.available;
      els.provider.append(o);
    });
    els.provider.value = view.provider;
    els.model.replaceChildren();
    var chosen = view.providers.find(function (p) { return p.id === view.provider; });
    (chosen ? chosen.models : []).forEach(function (m) { els.model.append(option(m.id, m.id)); });
    els.model.value = view.model;
    els.localOnly.checked = view.localOnly;
    els.localOnly.disabled = view.localOnlyLocked;
    renderEffortNote();
    var mode = DEMO
      ? "Offline demo: no server; replies replay EXAMPLE recordings."
      : view.mode === "live"
        ? "Live: each message is a real request to the provider."
        : "Offline: the server replays EXAMPLE recordings.";
    if (view.localOnly) mode += " Local only: nothing leaves this machine.";
    els.mode.textContent = mode;
  }

  function renderEffortNote() {
    var m = currentModel();
    if (!m) { els.effortNote.textContent = ""; return; }
    els.effortNote.textContent = !els.think.checked
      ? "Think harder is off: the model uses its default effort."
      : m.effort
        ? "Think harder sends reasoning effort high to " + m.id + "."
        : m.id + " takes no effort setting, so think harder is not sent.";
  }

  function addMessage(role, text) {
    var li = document.createElement("li");
    li.className = "msg " + role;
    var who = document.createElement("span");
    who.className = "who";
    who.textContent = role === "user" ? "You" : "Assistant";
    var body = document.createElement("p");
    body.className = "text";
    body.textContent = text; // model text is never parsed as HTML
    li.append(who, body);
    els.log.append(li);
    els.region.scrollTop = els.region.scrollHeight;
    return li;
  }

  function addCopy(li) {
    if (!navigator.clipboard) return;
    var button = document.createElement("button");
    button.type = "button";
    button.className = "copy";
    button.textContent = "Copy";
    button.setAttribute("aria-label", "Copy this reply");
    button.addEventListener("click", function () {
      navigator.clipboard.writeText(li.querySelector(".text").textContent).then(
        function () { setStatus("Reply copied."); },
        function () { setStatus("Could not copy."); },
      );
    });
    li.append(button);
  }

  function renderHistory() {
    els.log.replaceChildren();
    history.forEach(function (m) {
      var li = addMessage(m.role, m.content);
      if (m.role === "assistant") addCopy(li);
    });
  }

  function setStatus(text) { els.status.textContent = text; }

  function setBusy(busy) {
    els.send.disabled = busy;
    els.stop.disabled = !busy;
    els.provider.disabled = busy;
    els.model.disabled = busy;
    els.localOnly.disabled = busy || (view && view.localOnlyLocked);
    els.newChat.disabled = busy;
    els.region.setAttribute("aria-busy", busy ? "true" : "false");
  }

  function describe(done) {
    var parts = [done.provider + " · " + done.model, "stop: " + done.stopReason];
    if (done.usage) {
      parts.push(done.usage.inputTokens + " in / " + done.usage.outputTokens + " out tokens");
    }
    if (done.reasoningEffort) {
      parts.push(
        done.droppedSettings.indexOf("reasoningEffort") === -1
          ? "effort: " + done.reasoningEffort
          : "effort not sent (model does not accept it)",
      );
    }
    return parts.join(" · ");
  }

  /* ---------------- actions ---------------- */

  function select(change) {
    return api("POST", "/api/providers/select", change).then(
      function (next) { view = next; renderSettings(); },
      function (error) { setStatus(error.message); renderSettings(); },
    );
  }

  function sendMessage(text) {
    var userLi = addMessage("user", text);
    var li = addMessage("assistant", "");
    var body = li.querySelector(".text");
    var controller = new AbortController();
    running = controller;
    setBusy(true);
    setStatus("Replying with " + view.model + "…");
    var finished = null;
    var failed = null;
    var parser = sseParser(function (event, data) {
      var payload = JSON.parse(data);
      if (event === "delta") body.textContent += payload.text;
      else if (event === "done") finished = payload;
      else if (event === "error") failed = payload.message;
    });
    request("POST", "/api/chat", { message: text, thinkHarder: els.think.checked }, controller.signal)
      .then(function (response) {
        if (!response.ok) {
          return response.json().then(function (data) { throw new Error(data.error || "HTTP " + response.status); });
        }
        var reader = response.body.getReader();
        var decoder = new TextDecoder();
        function pump() {
          return reader.read().then(function (step) {
            if (step.done) { parser.push(decoder.decode()); parser.end(); return; }
            parser.push(decoder.decode(step.value, { stream: true }));
            els.region.scrollTop = els.region.scrollHeight;
            return pump();
          });
        }
        return pump();
      })
      .then(function () {
        if (failed || !finished) throw new Error(failed || "the reply ended early");
        history = capped(history.concat(
          { role: "user", content: text },
          { role: "assistant", content: body.textContent },
        ));
        save();
        var meta = document.createElement("p");
        meta.className = "meta";
        meta.textContent = describe(finished);
        li.append(meta);
        addCopy(li);
        setStatus("Reply complete. " + meta.textContent);
      })
      .catch(function (error) {
        if (controller.signal.aborted) {
          setStatus("Stopped. The partial reply was not saved.");
        } else {
          setStatus("Error: " + error.message);
        }
        li.classList.add("error");
        if (!body.textContent) body.textContent = controller.signal.aborted ? "(stopped)" : error.message;
        userLi.classList.add("unsent");
      })
      .then(function () {
        running = null;
        setBusy(false);
        renderEffortNote();
      });
  }

  /* ---------------- wiring ---------------- */

  els.provider.addEventListener("change", function () { select({ provider: els.provider.value }); });
  els.model.addEventListener("change", function () { select({ model: els.model.value }); });
  els.localOnly.addEventListener("change", function () { select({ localOnly: els.localOnly.checked }); });
  els.think.addEventListener("change", function () { renderEffortNote(); save(); });
  els.settings.addEventListener("submit", function (event) { event.preventDefault(); });

  els.newChat.addEventListener("click", function () {
    api("POST", "/api/history", { messages: [] }).then(function (data) {
      history = data.messages;
      save();
      renderHistory();
      setStatus("New chat started.");
      els.prompt.focus();
    }, function (error) { setStatus(error.message); });
  });

  els.stop.addEventListener("click", function () { if (running) running.abort(); });

  // Safari scrolls to a fragment without moving focus; move it to the box ourselves.
  document.querySelector(".skip").addEventListener("click", function (event) {
    event.preventDefault();
    els.prompt.focus();
  });

  els.composer.addEventListener("submit", function (event) {
    event.preventDefault();
    var text = els.prompt.value.trim();
    if (!text || running) return;
    els.prompt.value = "";
    sendMessage(text);
  });

  els.prompt.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      els.composer.requestSubmit();
    }
  });

  function start() {
    var saved = loadSaved();
    els.think.checked = saved.thinkHarder === true;
    return api("GET", "/api/providers")
      .then(function (next) { view = next; renderSettings(); return api("GET", "/api/history"); })
      .then(function (data) {
        // The server forgets on restart; the browser copy puts the conversation back.
        if (data.messages.length === 0 && Array.isArray(saved.messages) && saved.messages.length) {
          return api("POST", "/api/history", { messages: capped(saved.messages) }).catch(function (error) {
            setStatus("The saved conversation could not be restored: " + error.message);
            return data;
          });
        }
        return data;
      })
      .then(function (data) {
        history = data.messages;
        save();
        renderHistory();
      })
      .catch(function (error) {
        els.mode.textContent = "Could not reach the chatbot server: " + error.message;
      })
      .then(function () { setBusy(false); });
  }

  /* ---------------- demo mode: the same API, in the page ---------------- */

  var demo = (function () {
    var data = window.CHATBOT_DEMO || { providers: [], recordings: {} };
    var state = { provider: "anthropic", model: "claude-opus-5-5", localOnly: false, turns: [] };
    var recordings = null;

    function json(status, body) {
      return Promise.resolve(new Response(JSON.stringify(body), {
        status: status,
        headers: { "content-type": "application/json" },
      }));
    }
    function find(id) { return data.providers.find(function (p) { return p.id === id; }); }
    function providersView() {
      return {
        mode: "recorded",
        provider: state.provider,
        model: state.model,
        localOnly: state.localOnly,
        localOnlyLocked: false,
        providers: data.providers.filter(function (p) { return !state.localOnly || p.local; }),
      };
    }
    function select(change) {
      var local = change.localOnly === undefined ? state.localOnly : change.localOnly;
      var entry = find(state.provider);
      if (change.provider !== undefined) {
        entry = find(change.provider);
        if (!entry) return json(400, { error: "unknown provider " + JSON.stringify(change.provider) });
      } else if (local && !entry.local) {
        entry = data.providers.find(function (p) { return p.local; });
      }
      if (local && !entry.local) return json(403, { error: "local-only mode: " + entry.id + " is a hosted provider" });
      var model = entry.id === state.provider ? state.model : entry.models[0].id;
      if (change.model !== undefined) {
        if (!entry.models.some(function (m) { return m.id === change.model; })) {
          return json(400, { error: "unknown model " + JSON.stringify(change.model) + " for " + entry.id });
        }
        model = change.model;
      }
      state.localOnly = local;
      state.provider = entry.id;
      state.model = model;
      return json(200, providersView());
    }

    function loadRecordings() {
      if (recordings) return Promise.resolve(recordings);
      if (window.CH7_STREAMS) return Promise.resolve((recordings = window.CH7_STREAMS));
      return new Promise(function (resolve, reject) {
        var script = document.createElement("script");
        script.src = RECORDINGS_SRC;
        script.onload = function () { recordings = window.CH7_STREAMS; resolve(recordings); };
        script.onerror = function () { reject(new Error("the demo recordings did not load")); };
        document.head.append(script);
      });
    }

    /** The reply's text pieces, read from each API's own recorded events. */
    function pieces(events) {
      var out = [];
      events.forEach(function (e) {
        var d = e.data;
        if (!d || typeof d !== "object") return;
        if (d.type === "content_block_delta" && d.delta.type === "text_delta") out.push(d.delta.text);
        else if (d.type === "response.output_text.delta") out.push(d.delta);
        else if (d.event_type === "step.delta" && d.delta && d.delta.type === "text") out.push(d.delta.text);
        else if (d.choices && d.choices[0] && d.choices[0].delta && d.choices[0].delta.content) {
          out.push(d.choices[0].delta.content);
        }
      });
      return out;
    }

    function sse(event, payload) { return "event: " + event + "\ndata: " + JSON.stringify(payload) + "\n\n"; }

    function chat(body, signal) {
      if (typeof body.message !== "string" || !body.message.trim()) {
        return json(400, { error: "message must be a non-empty string" });
      }
      var entry = find(state.provider);
      var model = entry.models.find(function (m) { return m.id === state.model; });
      var effort = body.thinkHarder ? "high" : null;
      var provider = state.provider;
      return loadRecordings().then(function (streams) {
        var recording = streams.streams[data.recordings[provider]];
        var parts = pieces(recording.events);
        var frames = [sse("start", { provider: provider, model: model.id, reasoningEffort: effort })];
        parts.forEach(function (text) { frames.push(sse("delta", { text: text })); });
        frames.push(sse("done", {
          provider: provider,
          model: model.id,
          reasoningEffort: effort,
          droppedSettings: effort && !model.effort ? ["reasoningEffort"] : [],
          stopReason: "stop",
          providerStopReason: "EXAMPLE replay",
          usage: null,
        }));
        var encoder = new TextEncoder();
        var i = 0;
        var stream = new ReadableStream({
          pull: function (controller) {
            return new Promise(function (resolve) { setTimeout(resolve, i === 0 ? 0 : 40); }).then(function () {
              if (signal && signal.aborted) {
                controller.error(new DOMException("Aborted", "AbortError"));
                return;
              }
              if (i >= frames.length) {
                state.turns = capped(state.turns.concat(
                  { role: "user", content: body.message },
                  { role: "assistant", content: parts.join("") },
                ));
                controller.close();
                return;
              }
              controller.enqueue(encoder.encode(frames[i++]));
            });
          },
        });
        return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
      });
    }

    return {
      handle: function (method, path, body, signal) {
        if (method === "GET" && path === "/api/providers") return json(200, providersView());
        if (method === "POST" && path === "/api/providers/select") return select(body);
        if (method === "GET" && path === "/api/history") return json(200, { messages: state.turns.slice() });
        if (method === "POST" && path === "/api/history") {
          if (!Array.isArray(body.messages) || body.messages.length > MAX_TURNS) {
            return json(400, { error: "messages must be a list of at most " + MAX_TURNS + " turns" });
          }
          state.turns = body.messages.slice();
          return json(200, { messages: state.turns.slice() });
        }
        if (method === "POST" && path === "/api/chat") return chat(body, signal);
        return json(404, { error: "not found" });
      },
    };
  })();

  start();
})();
