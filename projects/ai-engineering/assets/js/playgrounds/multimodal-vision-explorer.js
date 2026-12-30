/**
 * Chapter 25 Playground: Multimodal Vision Explorer
 *
 * Demonstrates vision token calculation, document bounding box extraction,
 * provenance inspection, and C2PA provenance validation.
 * Follows WCAG 2.2 AA standards: explicit labels, keyboard operable, accessible status regions.
 */
(function () {
  "use strict";

  const root = document.getElementById("multimodal-vision-explorer");
  if (!root) return;

  const docSelect = root.querySelector("#select-vlm-doc");
  const detailSelect = root.querySelector("#select-vlm-detail");
  const btnProcess = root.querySelector("#btn-process-vlm");
  const btnToggleBbox = root.querySelector("#btn-toggle-bbox");
  const btnVerifyC2pa = root.querySelector("#btn-verify-c2pa");
  const outputPanel = root.querySelector("#vlm-output-panel");
  const viewport = root.querySelector("#vlm-viewport");

  if (!btnProcess || !outputPanel || !viewport) return;

  const DOCS = {
    invoice: {
      title: "Invoice #INV-2026-8812",
      dimensions: "1024x1024",
      width: 1024,
      height: 1024,
      fields: [
        { name: "Vendor", value: "CloudGrid Infrastructure Ltd", score: 0.99, bbox: [50, 100, 80, 480] },
        { name: "Invoice Date", value: "2026-11-20", score: 0.97, bbox: [90, 100, 120, 250] },
        { name: "Total Amount", value: "$1,450.50", score: 0.96, bbox: [520, 680, 560, 890] }
      ],
      c2pa: {
        issuer: "Adobe Content Authenticity Initiative",
        algorithm: "Ed25519",
        valid: true,
        timestamp: "2026-11-20T14:30:00Z"
      }
    },
    receipt: {
      title: "Store Receipt #RCT-4401",
      dimensions: "768x1536",
      width: 768,
      height: 1536,
      fields: [
        { name: "Merchant", value: "Metro Coffee & Hardware", score: 0.94, bbox: [40, 80, 70, 700] },
        { name: "Subtotal", value: "$42.10", score: 0.88, bbox: [620, 600, 650, 760] },
        { name: "Tax", value: "$3.58", score: 0.72, bbox: [660, 600, 690, 760] },
        { name: "Total", value: "$45.68", score: 0.95, bbox: [710, 580, 750, 790] }
      ],
      c2pa: {
        issuer: "Hardware POS SynthID Embedder",
        algorithm: "ECDSA-P256",
        valid: true,
        timestamp: "2026-11-21T09:12:00Z"
      }
    }
  };

  let showBboxes = true;

  function render(statusTitle, statusClass, contentHtml) {
    outputPanel.innerHTML = `
      <div class="status-badge ${statusClass || "status-info"}">${statusTitle}</div>
      <div class="vlm-details-content">${contentHtml}</div>
    `;
  }

  // The words printed on the page. Each value is printed where its box says it is, at a
  // size that fits the box, so the reader can check the grounding by eye.
  function printedText(doc) {
    const lines = doc.fields.map(function (f) {
      const x = (f.bbox[1] / 1000) * doc.width;
      const y = (f.bbox[0] / 1000) * doc.height;
      const width = ((f.bbox[3] - f.bbox[1]) / 1000) * doc.width;
      const height = ((f.bbox[2] - f.bbox[0]) / 1000) * doc.height;
      // A monospaced letter is about 0.6 of the font size wide.
      const size = Math.min(height * 0.8, (width * 0.94) / (f.value.length * 0.6));
      const text = f.value.replace(/&/g, "&amp;").replace(/</g, "&lt;");
      return `<text data-field="${f.name}" x="${(x + width * 0.03).toFixed(1)}" y="${(y + height / 2 + size * 0.35).toFixed(1)}" font-size="${size.toFixed(1)}">${text}</text>`;
    }).join("");
    return `<svg viewBox="0 0 ${doc.width} ${doc.height}" role="img" aria-label="The values printed on the document" style="position: absolute; inset: 0; width: 100%; height: 100%; fill: var(--ink); font-family: ui-monospace, Menlo, Consolas, monospace;">${lines}</svg>`;
  }

  // A label stands beside its box, never on another one: right of it, left of it when
  // the box is at the right edge, above it when the box is wide.
  function labelPlace(bbox) {
    if (bbox[3] <= 600) return "bottom: auto; top: 50%; left: calc(100% + 4px); transform: translateY(-50%);";
    if (bbox[1] >= 400) return "bottom: auto; top: 50%; left: auto; right: calc(100% + 4px); transform: translateY(-50%);";
    return "";
  }

  function renderViewport(docKey) {
    const doc = DOCS[docKey] || DOCS.invoice;
    const bboxesHtml = doc.fields.map(function (f) {
      if (!showBboxes) return "";
      const top = (f.bbox[0] / 10).toFixed(1);
      const left = (f.bbox[1] / 10).toFixed(1);
      const height = ((f.bbox[2] - f.bbox[0]) / 10).toFixed(1);
      const width = ((f.bbox[3] - f.bbox[1]) / 10).toFixed(1);
      return `
        <div class="bbox-overlay" data-field="${f.name}" style="top:${top}%; left:${left}%; width:${width}%; height:${height}%;" title="${f.name}: ${f.value}">
          <span class="bbox-label" style="${labelPlace(f.bbox)}">${f.name}</span>
        </div>
      `;
    }).join("");

    viewport.innerHTML = `
      <div class="doc-preview-container" style="max-width: min(100%, ${Math.round(416 * Math.min(1, doc.width / doc.height))}px);">
        <div class="doc-header">${doc.title} (${doc.dimensions})</div>
        <div class="doc-body" style="aspect-ratio: ${doc.width} / ${doc.height};">
          ${printedText(doc)}
          ${bboxesHtml}
          <div class="doc-text-simulation">
            <em>Simulated document</em>
          </div>
        </div>
      </div>
    `;
  }

  function processDocument() {
    const docKey = docSelect ? docSelect.value : "invoice";
    const detail = detailSelect ? detailSelect.value : "high";
    const doc = DOCS[docKey] || DOCS.invoice;

    let tokenCost = 85;
    if (detail === "high") {
      const tilesX = Math.ceil(doc.width / 512);
      const tilesY = Math.ceil(doc.height / 512);
      tokenCost = 85 + (tilesX * tilesY) * 170;
    }

    renderViewport(docKey);

    const fieldsHtml = doc.fields.map(function (f) {
      const flag = f.score < 0.8 ? ' <span class="badge badge-warning">Low Confidence</span>' : "";
      return `<div><strong>${f.name}:</strong> <code>${f.value}</code> (score: ${f.score.toFixed(2)})${flag}</div>`;
    }).join("");

    render(
      `VLM EXTRACTION COMPLETE (${tokenCost} TOKENS)`,
      "status-success",
      `
        <div><strong>Token Budget:</strong> ${tokenCost} tokens (${detail.toUpperCase()} detail mode)</div>
        <div><strong>Bounding Boxes Detected:</strong> ${doc.fields.length} normalized targets</div>
        <div class="extracted-fields-list">${fieldsHtml}</div>
      `
    );
  }

  function verifyC2PA() {
    const docKey = docSelect ? docSelect.value : "invoice";
    const doc = DOCS[docKey] || DOCS.invoice;
    render(
      "C2PA PROVENANCE MANIFEST VERIFIED",
      "status-success",
      `
        <div><strong>Claim Generator / Issuer:</strong> ${doc.c2pa.issuer}</div>
        <div><strong>Signature Algorithm:</strong> ${doc.c2pa.algorithm}</div>
        <div><strong>Timestamp:</strong> <code>${doc.c2pa.timestamp}</code></div>
        <div><strong>SIMULATED:</strong> this is fixed sample text. No signature was checked. A real check reads the manifest from the file and verifies its signature and certificate, and it can fail.</div>
      `
    );
  }

  function toggleBboxes() {
    showBboxes = !showBboxes;
    const docKey = docSelect ? docSelect.value : "invoice";
    renderViewport(docKey);
  }

  btnProcess.addEventListener("click", processDocument);
  if (btnVerifyC2pa) btnVerifyC2pa.addEventListener("click", verifyC2PA);
  if (btnToggleBbox) btnToggleBbox.addEventListener("click", toggleBboxes);
  if (docSelect) docSelect.addEventListener("change", function () { renderViewport(docSelect.value); });

  // Initial render
  renderViewport("invoice");
  render("VLM Idle. Ready to inspect document.", "status-info", "Select detail level and click Process Document with VLM.");
})();
