/**
 * Chapter 38 Playground: Lore Multi-Tenant RAG & Access-Control Viewer
 *
 * Demonstrates:
 * - JWT session decoding with team and access-group claims.
 * - Access-filtered retrieval preventing cross-tenant and cross-group document leakage.
 * - Simulated, access-controlled retrieval ranking with EXAMPLE scores; no model is run.
 * - Streaming response synthesis with verifiable citation markers.
 */

(function () {
  const container = document.getElementById("lore-rag-viewer");
  if (!container) return;

  container.innerHTML = `
    <p class="hint"><span class="example-tag">EXAMPLE</span> Simulated Lore data, scores and timings written for this book — not measured from a live deployment.</p>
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
      score: 0.942,
    },
    {
      id: "doc_runbook_04",
      teamId: "platform",
      accessGroups: ["infra"],
      title: "Incident runbook for stuck partition consumer groups",
      text: "Runbook procedures for unsticking rebalancing consumers.",
      score: 0.825,
    },
    {
      id: "doc_exec_confidential",
      teamId: "platform",
      accessGroups: ["exec"],
      title: "Executive roadmap for platform infrastructure",
      text: "Confidential future plans and acquisition targets.",
      score: 0.65,
    },
    {
      id: "doc_sec_soc",
      teamId: "security",
      accessGroups: ["soc"],
      title: "SOC 2 Type II Incident Escalation Procedures",
      text: "Critical escalation matrix for security alerts.",
      score: 0.71,
    },
  ];

  const userSelect = document.getElementById("rag-user-select");
  const queryInput = document.getElementById("rag-query-input");
  const btnRun = document.getElementById("btn-run-rag");
  const btnReset = document.getElementById("btn-reset-rag");
  const filterDisplay = document.getElementById("rag-filter-display");
  const outputDisplay = document.getElementById("rag-output-display");

  function runRag() {
    const userKey = userSelect.value;
    const user = users[userKey];
    const query = queryInput.value.trim();

    let filterHtml = "";
    const matchedDocs = [];

    for (const doc of corpus) {
      const teamMatch = doc.teamId === user.teamId;
      const groupMatch = doc.accessGroups.some((g) => user.accessGroups.includes(g));
      const allowed = teamMatch && groupMatch;

      let statusBadge = "";
      if (allowed) {
        matchedDocs.push(doc);
        statusBadge = '<span style="color: var(--fig-store-ink); font-weight: bold;">[PERMITTED]</span>';
      } else if (!teamMatch) {
        statusBadge = `<span style="color: var(--fig-fault);">[BLOCKED: team ${doc.teamId} != ${user.teamId}]</span>`;
      } else {
        statusBadge = `<span style="color: var(--warn);">[BLOCKED: lacks group (${doc.accessGroups.join(",")})]</span>`;
      }

      filterHtml += `<div style="margin-bottom: 0.5rem; padding-bottom: 0.35rem; border-bottom: 1px dashed var(--color-border);">
        <strong>${doc.id}</strong> (${doc.title.slice(0, 32)}...):<br>
        &nbsp;${statusBadge} score=${doc.score.toFixed(3)}
      </div>`;
    }

    filterDisplay.innerHTML = filterHtml;

    if (matchedDocs.length === 0) {
      outputDisplay.innerHTML = `<em>No accessible documents found for team "${user.teamId}" with groups [${user.accessGroups.join(", ")}]. Query aborted without cross-tenant leakage.</em>`;
      return;
    }

    matchedDocs.sort((a, b) => b.score - a.score);
    const topDocs = matchedDocs.slice(0, 2);

    let answer = `According to team records, ${topDocs[0].title.toLowerCase()} <span style="background: color-mix(in srgb, var(--fig-sig) 15%, transparent); border: 1px solid var(--fig-sig); border-radius: 3px; padding: 0 4px; font-weight: bold; cursor: help;" title="${topDocs[0].title}">[${topDocs[0].id}]</span>. `;
    if (topDocs.length > 1) {
      answer += `Operational runbook guidance notes that ${topDocs[1].text} <span style="background: color-mix(in srgb, var(--fig-sig) 15%, transparent); border: 1px solid var(--fig-sig); border-radius: 3px; padding: 0 4px; font-weight: bold; cursor: help;" title="${topDocs[1].title}">[${topDocs[1].id}]</span>.`;
    }

    outputDisplay.innerHTML = `
      <div style="font-size: 0.85rem; color: var(--color-text-muted); margin-bottom: 0.5rem;">
        Simulated retrieval ranking (EXAMPLE scores) — no model or vector index is run in this playground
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
