/**
 * Chapter 38 Playground: Lore Multi-Tenant RAG & Access-Control Viewer
 *
 * Demonstrates:
 * - JWT session decoding with team and access-group claims.
 * - Access-filtered retrieval preventing cross-tenant and cross-group document leakage.
 * - Ranking by the share of the question's words that a readable document holds; no model is run.
 * - An answer with citation markers, or a refusal when no readable document matches.
 */

(function () {
  const container = document.getElementById("lore-rag-viewer");
  if (!container) return;

  container.innerHTML = `
    <p class="hint"><span class="example-tag">EXAMPLE</span> Simulated Lore documents and people, written for this book. The score is the share of the question's words that a document holds: word overlap, the weak ranking that v1 starts with.</p>
    <div class="playground-card" style="border: 1px solid var(--color-border); border-radius: 8px; padding: 1.25rem; background: var(--color-surface); margin: 1.5rem 0;">
      <h3 style="margin-top: 0; margin-bottom: 0.75rem;">Interactive Multi-Tenant RAG &amp; Citation Explorer</h3>
      <p style="font-size: 0.95rem; color: var(--color-text-muted); margin-bottom: 1.25rem;">
        Simulate Lore's access-filtered retrieval: select different authenticated personas, run knowledge queries, observe how tenant boundaries and access groups filter candidate documents, and inspect cited response generation.
      </p>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 1rem; margin-bottom: 1.25rem;">
        <div>
          <label for="rag-user-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Authenticated User Persona</label>
          <select id="rag-user-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="alice">Alice · Team: Platform · Groups: [eng, infra]</option>
            <option value="bob">Bob · Team: Platform · Groups: [exec]</option>
            <option value="carol">Carol · Team: Security · Groups: [soc]</option>
          </select>
        </div>

        <div>
          <label for="rag-query-input" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Knowledge Query</label>
          <input type="text" id="rag-query-input" value="How do Kafka brokers handle partition rebalance?" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
        </div>
      </div>

      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1.25rem;">
        <button type="button" id="btn-run-rag" class="btn" style="padding: 0.5rem 1rem; background: var(--color-primary, var(--fig-sig)); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Execute Filtered RAG Query
        </button>
        <button type="button" id="btn-reset-rag" class="btn" style="padding: 0.5rem 1rem; background: transparent; border: 1px solid var(--color-border); border-radius: 4px; cursor: pointer; color: var(--color-text);">
          Reset
        </button>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 1rem;">
        <div>
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-text-muted);">Candidate Document Access Filter</h4>
          <div id="rag-filter-display" style="border: 1px solid var(--color-border); border-radius: 4px; padding: 0.75rem; background: var(--color-bg); font-family: var(--font-mono, monospace); font-size: 0.85rem; min-height: 160px;">
            Select persona and click "Execute Filtered RAG Query"...
          </div>
        </div>

        <div>
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-text-muted);">Synthesized Answer &amp; Verified Citations</h4>
          <div id="rag-output-display" role="log" aria-live="polite" style="border: 1px solid var(--color-border); border-radius: 4px; padding: 0.75rem; background: var(--color-bg); font-size: 0.9rem; line-height: 1.5; min-height: 160px;">
            Awaiting query execution...
          </div>
        </div>
      </div>
    </div>
  `;

  const users = {
    alice: {
      userId: "alice",
      teamId: "platform",
      roles: ["staff-sre"],
      accessGroups: ["eng", "infra"],
    },
    bob: {
      userId: "bob",
      teamId: "platform",
      roles: ["vp-eng"],
      accessGroups: ["exec"],
    },
    carol: {
      userId: "carol",
      teamId: "security",
      roles: ["soc-lead"],
      accessGroups: ["soc"],
    },
  };

  const corpus = [
    {
      id: "doc_kafka_01",
      teamId: "platform",
      accessGroups: ["eng", "infra"],
      title: "Kafka partition rebalance protocol and coordinator brokers",
      text: "Kafka consumer groups rebalance automatically when partitions are reassigned.",
    },
    {
      id: "doc_runbook_04",
      teamId: "platform",
      accessGroups: ["infra"],
      title: "Incident runbook for stuck partition consumer groups",
      text: "Restart the stuck consumers one at a time, and wait for each rebalance to finish.",
    },
    {
      id: "doc_exec_confidential",
      teamId: "platform",
      accessGroups: ["exec"],
      title: "Executive roadmap for platform infrastructure",
      text: "The platform roadmap moves infrastructure spending to two regions next year.",
    },
    {
      id: "doc_sec_soc",
      teamId: "security",
      accessGroups: ["soc"],
      title: "SOC 2 Type II Incident Escalation Procedures",
      text: "Security alerts escalate to the SOC lead within 15 minutes.",
    },
  ];

  const userSelect = document.getElementById("rag-user-select");
  const queryInput = document.getElementById("rag-query-input");
  const btnRun = document.getElementById("btn-run-rag");
  const btnReset = document.getElementById("btn-reset-rag");
  const filterDisplay = document.getElementById("rag-filter-display");
  const outputDisplay = document.getElementById("rag-output-display");

  const STOP_WORDS = new Set("a an and are at by can do does for from how i in is it my of on or our should that the their there they this to was we what when where which who why will with you your".split(" "));

  // Lower-case words without a plural or verb ending, so "rebalancing" meets "rebalance".
  function terms(text) {
    const words = text.toLowerCase().match(/[a-z0-9]+/g) || [];
    return new Set(words.filter((w) => !STOP_WORDS.has(w)).map((w) => (w.length > 4 ? w.replace(/(ing|es|ed|e|s)$/, "") : w)));
  }

  // The share of the question's words that the document holds.
  function scoreOf(doc, queryTerms) {
    if (queryTerms.size === 0) return 0;
    const docTerms = terms(`${doc.title} ${doc.text}`);
    return [...queryTerms].filter((t) => docTerms.has(t)).length / queryTerms.size;
  }

  function citation(doc) {
    return `<span style="background: color-mix(in srgb, var(--fig-sig) 15%, transparent); border: 1px solid var(--fig-sig); border-radius: 3px; padding: 0 4px; font-weight: bold; cursor: help;" title="${doc.title}">[${doc.id}]</span>`;
  }

  function runRag() {
    const userKey = userSelect.value;
    const user = users[userKey];
    const queryTerms = terms(queryInput.value);
    if (queryTerms.size === 0) {
      filterDisplay.innerHTML = "Type a question first.";
      outputDisplay.innerHTML = "Awaiting query execution...";
      return;
    }

    let filterHtml = "";
    const matchedDocs = [];

    for (const doc of corpus) {
      const teamMatch = doc.teamId === user.teamId;
      const groupMatch = doc.accessGroups.some((g) => user.accessGroups.includes(g));
      const allowed = teamMatch && groupMatch;

      // The filter runs first: a document this person may not read is never scored.
      let statusBadge = "";
      let scoreText = "not scored";
      if (allowed) {
        const score = scoreOf(doc, queryTerms);
        scoreText = `score=${score.toFixed(2)}`;
        if (score > 0) matchedDocs.push({ ...doc, score });
        statusBadge = '<span style="color: var(--fig-store-ink); font-weight: bold;">[PERMITTED]</span>';
      } else if (!teamMatch) {
        statusBadge = `<span style="color: var(--fig-fault);">[BLOCKED: team ${doc.teamId} != ${user.teamId}]</span>`;
      } else {
        statusBadge = `<span style="color: var(--warn);">[BLOCKED: lacks group (${doc.accessGroups.join(",")})]</span>`;
      }

      filterHtml += `<div style="margin-bottom: 0.5rem; padding-bottom: 0.35rem; border-bottom: 1px dashed var(--color-border);">
        <strong>${doc.id}</strong> (${doc.title.slice(0, 32)}...):<br>
        &nbsp;${statusBadge} ${scoreText}
      </div>`;
    }

    filterDisplay.innerHTML = filterHtml;

    if (matchedDocs.length === 0) {
      outputDisplay.innerHTML = `<em>No document that team "${user.teamId}" with groups [${user.accessGroups.join(", ")}] may read matches this question. No model is asked, and the answer does not say what the blocked documents hold.</em>`;
      return;
    }

    matchedDocs.sort((a, b) => b.score - a.score);
    const topDocs = matchedDocs.slice(0, 2);

    const answer = topDocs.map((doc) => `${doc.text} ${citation(doc)}`).join(" ");

    outputDisplay.innerHTML = `
      <div style="font-size: 0.85rem; color: var(--color-text-muted); margin-bottom: 0.5rem;">
        Simulated: the best passages stand in for an answer. No model or vector index runs in this playground.
      </div>
      <div>${answer}</div>
    `;
  }

  btnRun.addEventListener("click", runRag);
  btnReset.addEventListener("click", () => {
    userSelect.value = "alice";
    queryInput.value = "How do Kafka brokers handle partition rebalance?";
    filterDisplay.innerHTML = "Select persona and click \"Execute Filtered RAG Query\"...";
    outputDisplay.innerHTML = "Awaiting query execution...";
  });
})();
