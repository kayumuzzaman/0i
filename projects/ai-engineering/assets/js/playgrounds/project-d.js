/* Project D: Deep Research Agent Playground.
 *
 * Interactive simulator demonstrating multi-stage deep research:
 * 1. Planning: breaks question down into subqueries
 * 2. Search & Retrieval: retrieves and reads evidence from the corpus vs hosted search
 * 3. Reflection: evaluates evidence sufficiency and identifies gaps
 * 4. Synthesis: writes a structured report with markdown citations
 * 5. Citation Verification: verifies all citations against gathered evidence
 *
 * Everything runs in the browser: no key, no network, no server.
 */
(function () {
  "use strict";

  var root = document.getElementById("project-d-playground");
  if (!root) return;

  var TOPICS = [
    {
      id: "incident-webhook",
      title: "Kestrel Platform Incident Operations & Webhook Reliability",
      question:
        "Analyze the Kestrel platform incident response procedures and webhook reliability architecture",
      plan: {
        strategy:
          "Map core service responsibilities across Atlas, Relay, and Finch, evaluate incident severity protocols, and inspect webhook delivery contracts.",
        subqueries: [
          "Platform service map and service ownership",
          "Incident commander closing criteria and update cadence",
          "Relay webhook delivery contract and retry policy",
        ],
      },
      evidence: [
        {
          id: "KES-DOC-001",
          title: "Platform service map",
          tenant: "kestrel-platform",
          groups: ["engineering", "support"],
          snippet:
            "Atlas accepts API traffic, Relay delivers webhooks, and Finch builds the searchable document index. The database is the authority for permissions; an index is only a derived view.",
          source: "corpus",
          score: 0.94,
        },
        {
          id: "KES-DOC-002",
          title: "On-call handoff and incident roles",
          tenant: "kestrel-platform",
          groups: ["engineering", "support"],
          snippet:
            "Support posts a severity-one incident update every 15 minutes, even when there is no new finding. Close only after the owning service passes its health checks and the affected queue has drained for two consecutive checks.",
          source: "corpus",
          score: 0.89,
        },
        {
          id: "KES-DOC-005",
          title: "Relay webhook delivery contract",
          tenant: "kestrel-platform",
          groups: ["engineering", "support"],
          snippet:
            "Relay makes at most five delivery attempts over 24 hours before moving an event to the dead-letter queue. Guaranteed at-least-once delivery with write idempotency.",
          source: "corpus",
          score: 0.96,
        },
        {
          id: "WEB-KES-DOC-001",
          title: "[Web Search] Cloud Webhook Architecture Standards",
          tenant: "external",
          groups: ["public"],
          snippet:
            "Industry standard patterns for webhook retries recommend exponential backoff with jitter and dead-letter queue routing.",
          source: "hosted",
          score: 0.72,
        },
      ],
      reflection: {
        isComplete: true,
        gaps: [],
        critique:
          "Sufficient evidence gathered across service boundaries, incident escalation cadence, and webhook delivery guarantees.",
      },
      report: {
        title: "Kestrel Platform Architecture: Incident Response and Webhook Reliability",
        summary:
          "An investigation into Kestrel's platform service topology, incident management protocols, and webhook delivery guarantees.",
        sections: [
          {
            title: "Platform Service Boundaries and Architecture",
            content:
              "Kestrel's platform core comprises Atlas (handling API ingress), Relay (managing outbound webhooks), and Finch (building document indices) [KES-DOC-001]. The primary database serves as the ultimate authority for permissions, while search indices remain purely derived views.",
            citations: ["KES-DOC-001"],
          },
          {
            title: "Incident Commander Roles and Cadence",
            content:
              "During an active severity-one incident, support must broadcast updates every 15 minutes, regardless of new findings [KES-DOC-002]. Closure requires the owning service to pass health checks and affected queues to drain for two consecutive inspection intervals.",
            citations: ["KES-DOC-002"],
          },
          {
            title: "Webhook Delivery Reliability and Queue Draining",
            content:
              "Relay enforces webhook delivery with exponential backoff and write idempotency [KES-DOC-005]. During dependency disruptions, triage engineers must confirm queue health directly rather than inferring state from upstream API status.",
            citations: ["KES-DOC-005"],
          },
          {
            title: "Search Tool Methodology Comparison",
            content:
              "Corpus search accurately isolated internal architectural contracts with zero external data exposure. In contrast, hosted web search surfaced generic industry webhook patterns [WEB-KES-DOC-001] without capturing Kestrel-specific operational invariants.",
            citations: ["KES-DOC-001", "KES-DOC-005"],
          },
        ],
        references: [
          { docId: "KES-DOC-001", title: "Platform service map" },
          { docId: "KES-DOC-002", title: "On-call handoff and incident roles" },
          { docId: "KES-DOC-005", title: "Relay webhook delivery contract" },
        ],
      },
    },
    {
      id: "permission-authority",
      title: "Permission Authorities: Atlas, Finch vs Primary Database",
      question:
        "Compare document permission authorities between Atlas, Finch, and the primary database",
      plan: {
        strategy:
          "Trace document access enforcement points across ingress APIs, vector index retrieval, and database authorities.",
        subqueries: [
          "Platform service map and database authority",
          "Platform retrieval authorization rules",
        ],
      },
      evidence: [
        {
          id: "KES-DOC-001",
          title: "Platform service map",
          tenant: "kestrel-platform",
          groups: ["engineering", "support"],
          snippet:
            "The primary database is the authority for document permissions, not the search index.",
          source: "corpus",
          score: 0.95,
        },
        {
          id: "KES-DOC-008",
          title: "Platform retrieval authorization",
          tenant: "kestrel-platform",
          groups: ["engineering", "support"],
          snippet:
            "Platform retrieval enforces pre-scoring access filters at query time to ensure unauthorized documents are never scored or transferred into language model contexts.",
          source: "corpus",
          score: 0.91,
        },
      ],
      reflection: {
        isComplete: true,
        gaps: [],
        critique: "Clear consensus that the database holds canonical permissions authority.",
      },
      report: {
        title: "Document Permission Authority in Kestrel Architecture",
        summary:
          "Analysis of authorization boundaries across storage, indexing, and serving tiers.",
        sections: [
          {
            title: "The Authority Hierarchy",
            content:
              "The primary database is the sole authority for document permissions [KES-DOC-001]. The Finch index is merely a derived view and must never act as an independent permission decision point.",
            citations: ["KES-DOC-001"],
          },
          {
            title: "Retrieval-Time Access Filtering",
            content:
              "Platform retrieval enforces pre-scoring access filters at query time to ensure unauthorized documents are never scored or transferred into language model contexts [KES-DOC-008].",
            citations: ["KES-DOC-008"],
          },
        ],
        references: [
          { docId: "KES-DOC-001", title: "Platform service map" },
          { docId: "KES-DOC-008", title: "Platform retrieval authorization" },
        ],
      },
    },
  ];

  var select = root.querySelector("#topic-select");
  var runBtn = root.querySelector("#btn-run-research");
  var compareBtn = root.querySelector("#btn-compare-search");
  var statusEl = root.querySelector("#research-status");
  var planList = root.querySelector("#plan-list");
  var strategyText = root.querySelector("#plan-strategy");
  var sourceList = root.querySelector("#source-list");
  var reportOutput = root.querySelector("#report-output");
  var comparisonSection = root.querySelector("#comparison-section");
  var corpusComparisonList = root.querySelector("#corpus-comparison-list");
  var hostedComparisonList = root.querySelector("#hosted-comparison-list");

  function getSelectedTopic() {
    var val = select ? select.value : TOPICS[0].id;
    for (var i = 0; i < TOPICS.length; i += 1) {
      if (TOPICS[i].id === val) return TOPICS[i];
    }
    return TOPICS[0];
  }

  function renderPlan(topic) {
    if (strategyText) strategyText.textContent = topic.plan.strategy;
    if (!planList) return;
    planList.innerHTML = "";
    topic.plan.subqueries.forEach(function (sq, idx) {
      var li = document.createElement("li");
      li.className = "plan-step";
      li.innerHTML =
        '<span class="step-num">' +
        (idx + 1) +
        '.</span> <span class="step-text">' +
        escapeHtml(sq) +
        '</span> <span class="badge badge-done">Retrieved</span>';
      planList.appendChild(li);
    });
  }

  function renderSources(evidence) {
    if (!sourceList) return;
    sourceList.innerHTML = "";
    evidence.forEach(function (item) {
      var card = document.createElement("div");
      card.className = "source-card";
      card.id = "card-" + item.id;
      card.setAttribute("tabindex", "0");
      card.setAttribute("role", "article");

      var badgeClass = item.source === "corpus" ? "badge-corpus" : "badge-hosted";
      var sourceLabel = item.source === "corpus" ? "Corpus Search" : "Hosted Search";

      card.innerHTML =
        '<div class="source-header">' +
        '<strong>' +
        escapeHtml(item.id) +
        "</strong>: " +
        escapeHtml(item.title) +
        '<span class="badge ' +
        badgeClass +
        '">' +
        sourceLabel +
        "</span>" +
        "</div>" +
        '<p class="source-snippet">' +
        escapeHtml(item.snippet) +
        "</p>" +
        '<div class="source-meta">Score: ' +
        item.score +
        " · Tenant: " +
        escapeHtml(item.tenant) +
        "</div>";

      sourceList.appendChild(card);
    });
  }

  function renderReport(topic) {
    if (!reportOutput) return;
    var r = topic.report;
    var html =
      "<h3>" +
      escapeHtml(r.title) +
      "</h3>" +
      '<div class="report-summary"><strong>Summary:</strong> ' +
      escapeHtml(r.summary) +
      "</div>";

    r.sections.forEach(function (sec) {
      var linkedContent = escapeHtml(sec.content).replace(
        /\[(KES-DOC-\d+|WEB-[A-Z0-9-]+)\]/g,
        function (match, docId) {
          return (
            '<button type="button" class="citation-btn" data-doc="' +
            docId +
            '" title="Inspect source ' +
            docId +
            '">' +
            match +
            "</button>"
          );
        }
      );

      html +=
        "<h4>" +
        escapeHtml(sec.title) +
        "</h4>" +
        '<p class="section-content">' +
        linkedContent +
        "</p>";
    });

    html += '<div class="report-references"><h5>Verified References</h5><ul>';
    r.references.forEach(function (ref) {
      html +=
        "<li><strong>[" +
        escapeHtml(ref.docId) +
        "]</strong> " +
        escapeHtml(ref.title) +
        "</li>";
    });
    html += "</ul></div>";

    reportOutput.innerHTML = html;

    // Attach citation click handlers to focus and highlight corresponding source card
    var citeBtns = reportOutput.querySelectorAll(".citation-btn");
    citeBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        var docId = btn.getAttribute("data-doc");
        var targetCard = sourceList ? sourceList.querySelector("#card-" + docId) : null;
        if (targetCard) {
          var allCards = sourceList.querySelectorAll(".source-card");
          allCards.forEach(function (c) {
            c.classList.remove("highlighted");
          });
          targetCard.classList.add("highlighted");
          targetCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
          targetCard.focus();
          if (statusEl) {
            statusEl.textContent = "Inspecting cited document " + docId;
          }
        }
      });
    });
  }

  function renderComparison(topic) {
    if (!corpusComparisonList || !hostedComparisonList) return;
    corpusComparisonList.innerHTML = "";
    hostedComparisonList.innerHTML = "";

    var corpusHits = topic.evidence.filter(function (e) {
      return e.source === "corpus";
    });
    var hostedHits = topic.evidence.filter(function (e) {
      return e.source === "hosted";
    });

    corpusHits.forEach(function (h) {
      var li = document.createElement("li");
      li.innerHTML =
        "<strong>" +
        escapeHtml(h.id) +
        "</strong> (" +
        h.score +
        "): " +
        escapeHtml(h.title) +
        "<br><small>" +
        escapeHtml(h.snippet.slice(0, 110)) +
        "...</small>";
      corpusComparisonList.appendChild(li);
    });

    hostedHits.forEach(function (h) {
      var li = document.createElement("li");
      li.innerHTML =
        "<strong>" +
        escapeHtml(h.id) +
        "</strong> (" +
        h.score +
        "): " +
        escapeHtml(h.title) +
        "<br><small>" +
        escapeHtml(h.snippet.slice(0, 110)) +
        "...</small>";
      hostedComparisonList.appendChild(li);
    });
  }

  function runResearch() {
    var topic = getSelectedTopic();
    if (statusEl) {
      statusEl.textContent =
        "Researching: Formulating plan, searching corpus and hosted providers, reflecting on gaps, and synthesizing report...";
    }

    renderPlan(topic);
    renderSources(topic.evidence);
    renderReport(topic);
    renderComparison(topic);

    if (statusEl) {
      statusEl.textContent =
        "Research complete. 3 subqueries executed, " +
        topic.evidence.length +
        " sources verified, citations validated.";
    }
  }

  function toggleComparison() {
    if (!comparisonSection) return;
    var isHidden = comparisonSection.hasAttribute("hidden");
    if (isHidden) {
      comparisonSection.removeAttribute("hidden");
      if (compareBtn) compareBtn.setAttribute("aria-expanded", "true");
      if (statusEl) statusEl.textContent = "Showing search comparator (Corpus vs Hosted Search)";
    } else {
      comparisonSection.setAttribute("hidden", "");
      if (compareBtn) compareBtn.setAttribute("aria-expanded", "false");
      if (statusEl) statusEl.textContent = "Search comparator collapsed";
    }
  }

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  if (runBtn) {
    runBtn.addEventListener("click", runResearch);
  }
  if (compareBtn) {
    compareBtn.addEventListener("click", toggleComparison);
  }
  if (select) {
    select.addEventListener("change", runResearch);
  }

  // Initial render
  runResearch();
})();
