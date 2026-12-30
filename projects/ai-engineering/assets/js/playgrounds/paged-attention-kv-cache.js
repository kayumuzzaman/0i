/**
 * Chapter 28 Playground: PagedAttention & KV Cache Memory Manager
 *
 * Interactive simulator for vLLM-style virtual memory paging in LLM serving:
 * - Dynamic continuous batching stepping with token-level decode.
 * - Logical-to-physical block table mapping avoiding contiguous memory fragmentation.
 * - Live visualization of GPU physical memory blocks and allocation states.
 *
 * Conforms to WCAG 2.2 AA accessibility guidelines.
 */
(function () {
  "use strict";

  const root = document.getElementById("paged-attention-kv-cache");
  if (!root) return;

  const btnAddRequest = root.querySelector("#btn-add-paged-request");
  const btnStepDecode = root.querySelector("#btn-step-decode");
  const btnReset = root.querySelector("#btn-reset-paged");
  const statusPanel = root.querySelector("#paged-status-panel");
  const blockPoolView = root.querySelector("#paged-block-grid");
  const sequenceTableView = root.querySelector("#paged-seq-table");

  if (!btnAddRequest || !btnStepDecode || !statusPanel || !blockPoolView) return;

  const BLOCK_SIZE = 16; // 16 tokens per block
  const TOTAL_BLOCKS = 16; // 16 physical blocks in GPU pool

  let freeBlocks = [];
  let requests = [];
  let nextReqId = 1;

  function resetState() {
    freeBlocks = Array.from({ length: TOTAL_BLOCKS }, (_, i) => i);
    requests = [];
    nextReqId = 1;
    render();
  }

  function addRequest() {
    if (requests.length >= 4) {
      alert("Maximum 4 concurrent demonstration requests reached.");
      return;
    }
    const promptTokens = Math.floor(Math.random() * 20) + 12; // 12 to 32 tokens
    const maxNewTokens = Math.floor(Math.random() * 8) + 4; // 4 to 12 tokens
    const blocksNeeded = Math.ceil(promptTokens / BLOCK_SIZE);

    if (freeBlocks.length < blocksNeeded) {
      statusPanel.innerHTML =
        '<div class="alert-error font-mono">KV Cache Memory Exhausted: Unable to allocate physical blocks for new request.</div>';
      return;
    }

    const assignedBlocks = [];
    for (let i = 0; i < blocksNeeded; i++) {
      assignedBlocks.push(freeBlocks.shift());
    }

    const req = {
      id: "req_" + String(nextReqId++).padStart(3, "0"),
      color: "color-seq-" + ((requests.length % 4) + 1),
      promptTokens: promptTokens,
      generatedTokens: 0,
      maxNewTokens: maxNewTokens,
      blocks: assignedBlocks,
      status: "PREFILL",
    };

    requests.push(req);
    render();
  }

  function stepDecode() {
    if (requests.length === 0) return;

    for (let i = requests.length - 1; i >= 0; i--) {
      const req = requests[i];
      if (req.status === "PREFILL") {
        req.status = "DECODE";
        continue;
      }

      req.generatedTokens++;
      const currentTotalTokens = req.promptTokens + req.generatedTokens;
      const blocksNeeded = Math.ceil(currentTotalTokens / BLOCK_SIZE);

      // A new block is taken only for a token that no longer fits in the last one
      if (blocksNeeded > req.blocks.length) {
        if (freeBlocks.length > 0) {
          req.blocks.push(freeBlocks.shift());
        } else {
          // Preempt or pause
          statusPanel.innerHTML = `<div class="alert-warning font-mono">Warning: ${req.id} paused due to GPU block pool exhaustion.</div>`;
          return;
        }
      }

      // Check completion
      if (req.generatedTokens >= req.maxNewTokens) {
        // Release blocks
        freeBlocks.push(...req.blocks);
        requests.splice(i, 1);
      }
    }

    render();
  }

  function render() {
    // 1. Status panel
    const usedBlocks = TOTAL_BLOCKS - freeBlocks.length;
    const utilization = ((usedBlocks / TOTAL_BLOCKS) * 100).toFixed(1);

    statusPanel.innerHTML = `
      <div class="metrics-grid">
        <div class="metric-card">
          <span class="metric-label">Physical Block Usage</span>
          <span class="metric-value font-mono" id="stat-blocks">${usedBlocks} / ${TOTAL_BLOCKS} (${utilization}%)</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Active Sequences</span>
          <span class="metric-value font-mono" id="stat-seqs">${requests.length}</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Free Blocks Available</span>
          <span class="metric-value font-mono" id="stat-free">${freeBlocks.length}</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Block Size</span>
          <span class="metric-value font-mono">${BLOCK_SIZE} tokens/block</span>
        </div>
      </div>
    `;

    // 2. Physical block grid
    const blockOwner = {};
    for (const req of requests) {
      for (const b of req.blocks) {
        blockOwner[b] = { id: req.id, color: req.color };
      }
    }

    let gridHtml = '<div class="paged-grid" role="region" aria-label="GPU Physical Blocks">';
    for (let b = 0; b < TOTAL_BLOCKS; b++) {
      const owner = blockOwner[b];
      if (owner) {
        gridHtml += `
          <div class="block-cell ${owner.color}" title="Physical Block ${b}: Assigned to ${owner.id}">
            <span class="block-id">B${b}</span>
            <span class="block-owner">${owner.id}</span>
          </div>
        `;
      } else {
        gridHtml += `
          <div class="block-cell is-free" title="Physical Block ${b}: Free">
            <span class="block-id">B${b}</span>
            <span class="block-owner">FREE</span>
          </div>
        `;
      }
    }
    gridHtml += "</div>";
    blockPoolView.innerHTML = gridHtml;

    // 3. Sequence table
    if (sequenceTableView) {
      if (requests.length === 0) {
        sequenceTableView.innerHTML = '<p class="text-muted">No active sequences in batch. Click "Add Request" to enqueue.</p>';
      } else {
        let tableHtml = `
          <table class="table-compact">
            <thead>
              <tr>
                <th>Seq ID</th>
                <th>Phase</th>
                <th>Total Tokens</th>
                <th>Allocated Physical Blocks</th>
              </tr>
            </thead>
            <tbody>
        `;
        for (const req of requests) {
          const totalTokens = req.promptTokens + req.generatedTokens;
          tableHtml += `
            <tr>
              <td class="font-mono"><strong>${req.id}</strong></td>
              <td><span class="badge ${req.status === 'PREFILL' ? 'badge-prefill' : 'badge-decode'}">${req.status}</span></td>
              <td class="font-mono">${totalTokens} (${req.promptTokens}p + ${req.generatedTokens}g)</td>
              <td class="font-mono">[${req.blocks.map(b => 'B' + b).join(', ')}]</td>
            </tr>
          `;
        }
        tableHtml += "</tbody></table>";
        sequenceTableView.innerHTML = tableHtml;
      }
    }
  }

  btnAddRequest.addEventListener("click", addRequest);
  btnStepDecode.addEventListener("click", stepDecode);
  if (btnReset) btnReset.addEventListener("click", resetState);

  resetState();
})();
