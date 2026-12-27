/*
 * Project B ticket triage page.
 *
 * It does the same four things the backends do, in the page, so the page needs no server:
 *
 *   1. build the prompt from a versioned template (the shared builder's section order);
 *   2. call a provider with structured output (here: the recorded table);
 *   3. parse the answer into four separate fields, refusing a bad answer;
 *   4. score the service against the labelled split with the shared metrics.
 *
 * The metrics and the prompt builder are the book's own shared code, in TypeScript and Python.
 * This page is the one piece of the project that is neither: browser code is JavaScript in
 * either track, so the numbers here are computed with the same formulas as the shared module
 * (precision = tp / (tp + fp), recall = tp / (tp + fn), F1 = 2pr / (p + r), zero denominators
 * giving zero) and the acceptance tests in both languages check the same fifteen counts.
 *
 * Nothing here reaches a network, and no API key is needed.
 */
(function () {
  "use strict";

  var DEMO = window.TRIAGE_DEMO;
  var $ = function (id) { return document.getElementById(id); };
  var els = {
    mode: $("mode"),
    ticket: $("ticket"),
    version: $("version"),
    subject: $("subject"),
    body: $("body"),
    request: $("request"),
    classify: $("classify"),
    evaluate: $("evaluate"),
    requestStatus: $("request-status"),
    category: $("answer-category"),
    priority: $("answer-priority"),
    route: $("answer-route"),
    confidence: $("answer-confidence"),
    answerCheck: $("answer-check"),
    prompt: $("prompt"),
    raw: $("raw"),
    perCategory: document.querySelector("#per-category tbody"),
    accuracy: $("accuracy"),
    macroF1: $("macro-f1"),
    priorityAccuracy: $("priority-accuracy"),
    routeAccuracy: $("route-accuracy"),
    matrixHead: document.querySelector("#matrix thead tr"),
    matrixBody: document.querySelector("#matrix tbody"),
    wrong: $("wrong"),
  };

  /* ---------------- the prompt templates: the same two versions the backends register ------- */

  var V1 = {
    role: "You are the triage assistant for the Kestrel ticketing system.",
    task: "Read the ticket and decide its category, its priority and the team it goes to.",
    context:
      "Kestrel is a synthetic product used only in this book. The teams are engineering, product, support, finance and security.",
    examples: [
      {
        input: "The export button crashes when the list is empty.",
        output: '{"category":"bug","priority":"P2","route":"engineering","confidence":0.9}',
      },
      {
        input: "How do I add a teammate to the workspace?",
        output: '{"category":"how_to","priority":"P3","route":"support","confidence":0.94}',
      },
    ],
    constraints: [
      "Answer with JSON only: no prose, no markdown.",
      "Use only the categories, priorities and routes listed above.",
      "Judge the impact on the workspace, never the reporter's channel or cohort.",
    ],
    outputFormat:
      '{"category": "bug|feature_request|how_to|billing|security", "priority": "P1|P2|P3", "route": "engineering|product|support|finance|security", "confidence": 0.0-1.0}',
  };

  var V2 = (function () {
    var constraints = V1.constraints.slice();
    constraints.push(
      "A ticket about access, roles or audit history is always security, and its route is always security.",
    );
    return { ...V1, constraints: constraints };
  })();

  var VERSIONS = { 1: V1, 2: V2 };

  /** The section order the shared builder always uses. */
  var SECTION_ORDER = [
    ["role", "ROLE"],
    ["task", "TASK"],
    ["context", "CONTEXT"],
    ["examples", "EXAMPLES"],
    ["constraints", "CONSTRAINTS"],
    ["outputFormat", "OUTPUT FORMAT"],
  ];

  /**
   * Build the prompt: the shared builder's section order, and the ticket's subject and body
   * in the context. The gold labels are never in here: the ticket arrives as {subject, body}
   * and nothing else about it is copied in.
   */
  function buildPrompt(parts, ticket) {
    var context = [
      parts.context || "",
      "",
      "TICKET",
      "Subject: " + ticket.subject,
      "Body: " + ticket.body,
    ]
      .filter(function (line) { return line !== ""; })
      .join("\n");
    var withTicket = { ...parts, context: context };

    var sections = [];
    SECTION_ORDER.forEach(function (entry) {
      var value = withTicket[entry[0]];
      if (value === undefined || value === null) return;
      if (Array.isArray(value)) {
        if (!value.length) return;
        var lines = value.map(function (item, index) {
          if (typeof item === "string") return "- " + item;
          return (
            "Example " + (index + 1) + ":\n  Input: " + item.input + "\n  Output: " + item.output
          );
        });
        sections.push({ heading: entry[1], body: lines.join("\n") });
        return;
      }
      sections.push({ heading: entry[1], body: String(value) });
    });

    var text = sections
      .map(function (section) { return section.heading + "\n" + section.body; })
      .join("\n\n");
    return { text: text, sections: sections };
  }

  /* ---------------- the provider: the recorded table, replayed ---------------- */

  /**
   * The recorded provider: it answers only the tickets it was given, and says so when it
   * has no recording, rather than guessing. That refusal is the same one the backends make.
   */
  var provider = {
    chat: function (messages) {
      var subject = subjectOf(messages);
      var found = DEMO.tickets.find(function (t) { return t.subject === subject; });
      if (!found) {
        throw new Error(
          "no recording for the ticket " + JSON.stringify(subject) +
            ": the recorded provider answers only the tickets it was given",
        );
      }
      return { text: JSON.stringify(found.answer) };
    },
  };

  /**
   * The recordings were made with prompt version 2. The backends refuse any other prompt
   * ("no recording for this prompt"); the demo still shows an answer for version 1 so its
   * prompt can be compared, but says plainly whose answer it is.
   */
  var RECORDED_VERSION = 2;
  function recordingNote(version) {
    return version === RECORDED_VERSION
      ? ""
      : " Note: no recording for prompt version " + version + ". The demo replays the " +
          "answers recorded with version " + RECORDED_VERSION + ", so this is not what version " +
          version + " would get. Run the backend with LIVE=1 against a local model to find out.";
  }

  /** The ticket subject inside the request, as the backends read it. */
  function subjectOf(messages) {
    var user = messages.find(function (message) { return message.role === "user"; });
    if (!user) return "";
    var firstLine = user.content.split("\n", 1)[0] || "";
    return firstLine.indexOf("Subject: ") === 0
      ? firstLine.slice("Subject: ".length)
      : firstLine;
  }

  /* ---------------- step 3: parse the answer into four separate fields ---------------- */

  /**
   * Parse the model's answer into four separate fields.
   *
   * A bad answer -- prose, a partial object, a category outside the list -- is refused with a
   * 502, because a classification nobody can trust is worse than no classification.
   */
  function parseTriage(text) {
    var raw;
    try {
      raw = JSON.parse(text);
    } catch (error) {
      throw triageError(502, "the model did not answer with JSON");
    }
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      throw triageError(502, "the model's answer is not a JSON object");
    }
    if (DEMO.categories.indexOf(raw.category) === -1) {
      throw triageError(
        502,
        "the model's category " + JSON.stringify(raw.category) + " is not one of " +
          DEMO.categories.join(", "),
      );
    }
    if (DEMO.priorities.indexOf(raw.priority) === -1) {
      throw triageError(
        502,
        "the model's priority " + JSON.stringify(raw.priority) + " is not one of " +
          DEMO.priorities.join(", "),
      );
    }
    if (DEMO.routes.indexOf(raw.route) === -1) {
      throw triageError(
        502,
        "the model's route " + JSON.stringify(raw.route) + " is not one of " +
          DEMO.routes.join(", "),
      );
    }
    if (typeof raw.confidence !== "number" || !isFinite(raw.confidence)) {
      throw triageError(502, "the model's confidence is not a number");
    }
    return {
      category: raw.category,
      priority: raw.priority,
      route: raw.route,
      confidence: raw.confidence,
    };
  }

  function triageError(status, message) {
    var error = new Error(message);
    error.status = status;
    error.name = "TriageError";
    return error;
  }

  /* ---------------- step 4: the shared metrics ---------------- */

  /**
   * The shared metrics, with the shared rules: a zero denominator gives zero, never NaN.
   * These are the same formulas as code/ts/shared/metrics/metrics.ts and its Python twin.
   */
  function countsFor(pairs, category) {
    var counts = { tp: 0, fp: 0, fn: 0, tn: 0 };
    pairs.forEach(function (pair) {
      if (pair.actual === category && pair.predicted === category) counts.tp += 1;
      else if (pair.actual !== category && pair.predicted === category) counts.fp += 1;
      else if (pair.actual === category && pair.predicted !== category) counts.fn += 1;
      else counts.tn += 1;
    });
    return counts;
  }

  function precision(pairs, category) {
    var counts = countsFor(pairs, category);
    return counts.tp + counts.fp === 0 ? 0 : counts.tp / (counts.tp + counts.fp);
  }

  function recall(pairs, category) {
    var counts = countsFor(pairs, category);
    return counts.tp + counts.fn === 0 ? 0 : counts.tp / (counts.tp + counts.fn);
  }

  function f1(pairs, category) {
    var p = precision(pairs, category);
    var r = recall(pairs, category);
    return p + r === 0 ? 0 : (2 * p * r) / (p + r);
  }

  function accuracy(pairs) {
    if (!pairs.length) return 0;
    var right = pairs.filter(function (pair) { return pair.predicted === pair.actual; }).length;
    return right / pairs.length;
  }

  /** The confusion matrix: classes sorted, counts[actual][predicted]. */
  function confusionMatrix(pairs) {
    var classes = DEMO.categories.slice().sort();
    var counts = classes.map(function () { return classes.map(function () { return 0; }); });
    pairs.forEach(function (pair) {
      var row = classes.indexOf(pair.actual);
      var column = classes.indexOf(pair.predicted);
      if (row !== -1 && column !== -1) counts[row][column] += 1;
    });
    var perClass = classes.map(function (name) {
      var row = classes.indexOf(name);
      var support = counts[row].reduce(function (sum, n) { return sum + n; }, 0);
      return {
        class: name,
        support: support,
        predicted: support,
        precision: precision(pairs, name),
        recall: recall(pairs, name),
        f1: f1(pairs, name),
      };
    });
    var mean = function (key) {
      return perClass.reduce(function (sum, row) { return sum + row[key]; }, 0) / perClass.length;
    };
    return {
      classes: classes,
      counts: counts,
      total: pairs.length,
      accuracy: accuracy(pairs),
      perClass: perClass,
      macroF1: mean("f1"),
      macroPrecision: mean("precision"),
      macroRecall: mean("recall"),
    };
  }

  /* ---------------- rendering ---------------- */

  function option(value, text) {
    var o = document.createElement("option");
    o.value = value;
    o.textContent = text;
    return o;
  }

  function selectedTicket() {
    var index = Number(els.ticket.value);
    return DEMO.tickets[index];
  }

  function loadTicket() {
    var ticket = selectedTicket();
    if (!ticket) return;
    els.subject.value = ticket.subject;
    els.body.value = ticket.body;
    setStatus("");
    els.answerCheck.textContent = "";
  }

  function setStatus(text) { els.requestStatus.textContent = text; }

  /**
   * Show the classification and the prompt that produced it.
   *
   * `built` is the prompt that was actually sent, built from the subject and body the reader
   * left in the form. It is passed in rather than rebuilt here, so the panel titled "The prompt
   * that was sent" shows the prompt that was sent -- including the reader's edits -- and not a
   * reconstruction from the recorded ticket.
   */
  function showAnswer(triage, ticket, built) {
    els.category.textContent = triage.category;
    els.priority.textContent = triage.priority;
    els.route.textContent = triage.route;
    els.confidence.textContent = String(triage.confidence);

    var correct = triage.category === ticket.gold.category;
    var samePriority = triage.priority === ticket.gold.priority;
    var sameRoute = triage.route === ticket.gold.route;
    els.answerCheck.textContent = correct
      ? "Right: the gold category is " + ticket.gold.category + "."
      : "Wrong: the gold category is " + ticket.gold.category + ", the model said " + triage.category + ".";
    els.answerCheck.className = correct ? "note good" : "note bad";

    els.prompt.textContent = built.text;
    els.raw.textContent = JSON.stringify(triage);
  }

  function showError(error) {
    els.category.textContent = "—";
    els.priority.textContent = "—";
    els.route.textContent = "—";
    els.confidence.textContent = "—";
    els.answerCheck.textContent = error.message;
    els.answerCheck.className = "note bad";
    els.prompt.textContent = "";
    els.raw.textContent = "";
  }

  /* ---------------- the scoring table ---------------- */

  function renderScores(matrix, priorityAccuracy, routeAccuracy, wrong) {
    els.perCategory.replaceChildren();
    matrix.perClass.forEach(function (row) {
      var tr = document.createElement("tr");
      var name = document.createElement("th");
      name.setAttribute("scope", "row");
      name.textContent = row.class;
      tr.append(name);
      [
        [String(row.support), ""],
        [String(row.precision), "number"],
        [String(row.recall), "number"],
        [String(row.f1), "number"],
      ].forEach(function (cell) {
        var td = document.createElement("td");
        td.textContent = cell[0];
        if (cell[1]) td.className = cell[1];
        tr.append(td);
      });
      els.perCategory.append(tr);
    });

    els.accuracy.textContent = String(matrix.accuracy);
    els.macroF1.textContent = String(matrix.macroF1);
    els.priorityAccuracy.textContent = String(priorityAccuracy);
    els.routeAccuracy.textContent = String(routeAccuracy);

    els.matrixHead.replaceChildren();
    var corner = document.createElement("th");
    corner.setAttribute("scope", "col");
    corner.textContent = "gold \\ predicted";
    els.matrixHead.append(corner);
    matrix.classes.forEach(function (name) {
      var th = document.createElement("th");
      th.setAttribute("scope", "col");
      th.textContent = name;
      els.matrixHead.append(th);
    });

    els.matrixBody.replaceChildren();
    matrix.classes.forEach(function (actual, row) {
      var tr = document.createElement("tr");
      var name = document.createElement("th");
      name.setAttribute("scope", "row");
      name.textContent = actual;
      tr.append(name);
      matrix.classes.forEach(function (predicted, column) {
        var td = document.createElement("td");
        var count = matrix.counts[row][column];
        td.textContent = String(count);
        td.className = row === column ? "hit" : count > 0 ? "miss" : "number";
        tr.append(td);
      });
      els.matrixBody.append(tr);
    });

    els.wrong.replaceChildren();
    if (!wrong.length) {
      var none = document.createElement("li");
      none.textContent = "Nothing was wrong.";
      els.wrong.append(none);
      return;
    }
    wrong.forEach(function (row) {
      var li = document.createElement("li");
      var subject = document.createElement("span");
      subject.textContent = row.subject + ": ";
      var gold = document.createElement("span");
      gold.className = "good";
      gold.textContent = row.actual;
      var arrow = document.createElement("span");
      arrow.textContent = " was classified as ";
      var predicted = document.createElement("span");
      predicted.className = "bad";
      predicted.textContent = row.predicted;
      li.append(subject, gold, arrow, predicted);
      els.wrong.append(li);
    });
  }

  /* ---------------- actions ---------------- */

  /** Classify one ticket with the chosen prompt version. */
  function classify() {
    var ticket = selectedTicket();
    var version = Number(els.version.value);
    var subject = els.subject.value.trim();
    var body = els.body.value.trim();
    if (!ticket || !subject || !body) {
      setStatus("A ticket needs a subject and a body.");
      return;
    }

    setStatus("Classifying with prompt version " + version + "…");
    var built = buildPrompt(VERSIONS[version], { subject: subject, body: body });
    var messages = [
      { role: "system", content: built.text },
      { role: "user", content: "Subject: " + subject },
    ];
    try {
      var raw = provider.chat(messages);
      var triage = parseTriage(raw.text);
      showAnswer(triage, ticket, built);
      setStatus("Classified with prompt version " + version + "." + recordingNote(version));
    } catch (error) {
      showError(error);
      setStatus("The answer was refused: " + error.message);
    }
  }

  /** Score the service against the whole held-out split. */
  function evaluate() {
    var version = Number(els.version.value);
    setStatus("Scoring the held-out split with prompt version " + version + "…");

    var pairs = [];
    var priorityPairs = [];
    var routePairs = [];
    var wrong = [];
    DEMO.tickets.forEach(function (ticket) {
      var built = buildPrompt(VERSIONS[version], { subject: ticket.subject, body: ticket.body });
      var messages = [
        { role: "system", content: built.text },
        { role: "user", content: "Subject: " + ticket.subject },
      ];
      var raw = provider.chat(messages);
      var triage = parseTriage(raw.text);
      pairs.push({ predicted: triage.category, actual: ticket.gold.category });
      priorityPairs.push({ predicted: triage.priority, actual: ticket.gold.priority });
      routePairs.push({ predicted: triage.route, actual: ticket.gold.route });
      if (triage.category !== ticket.gold.category) {
        wrong.push({
          subject: ticket.subject,
          predicted: triage.category,
          actual: ticket.gold.category,
        });
      }
    });

    var matrix = confusionMatrix(pairs);
    renderScores(matrix, accuracy(priorityPairs), accuracy(routePairs), wrong);
    setStatus(
      "Scored " + pairs.length + " held-out tickets: accuracy " + matrix.accuracy +
        ", macro F1 " + matrix.macroF1 + "." + recordingNote(version),
    );
  }

  /* ---------------- wiring ---------------- */

  DEMO.tickets.forEach(function (ticket, index) {
    els.ticket.append(option(String(index), ticket.subject));
  });
  DEMO.versions.forEach(function (entry) {
    els.version.append(option(String(entry.version), entry.label));
  });

  els.ticket.addEventListener("change", loadTicket);
  els.version.addEventListener("change", function () {
    setStatus("Prompt version " + els.version.value + " selected.");
  });
  els.request.addEventListener("submit", function (event) {
    event.preventDefault();
    classify();
  });
  els.evaluate.addEventListener("click", evaluate);

  els.mode.textContent =
    "Offline demo: no server, no key. The recorded provider replays the same table " +
    "the TypeScript and Python backends replay.";
  loadTicket();
})();
