import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  chapterPath,
  labelsOutOfBox,
  linesThroughLabels,
  linesWithoutHeads,
  livePages,
  open,
  readFigure,
  segmentHitsBox,
  tipsOffBoxes,
  unconnectedBoxes,
  type Box,
  type Point,
} from "./live-check-helpers";
import { pages } from "./pages";

// Guards for the layout problems that the by-eye check of the live site on 29 December 2026
// found in the AI Engineering book (chapters 16-43, Project I and the capstone): playgrounds
// that fell apart into plain lines, callouts with no frame, arrows that point at nothing, labels
// that spill out of their boxes, captions split into blocks, tables cut off at phone width and
// figures shrunk until their labels were 4-6 px. Each test measures one problem in the browser,
// at 1280 x 900 or at a 390 x 844 phone, so that it fails while the problem is there.
// Figure geometry is read in the figure's own viewBox units (see live-check-helpers.ts).

const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };

test.use({ reducedMotion: "reduce" });

test.describe("at 1280 px", () => {
  test.use({ viewport: DESKTOP });

  // ---- Playgrounds ---------------------------------------------------------------------------

  // Chapters 16, 19, 21, 22 and 24 use .playground-section / .playground-card, which had no CSS:
  // no frame, no padding, text flush against the column edge, grids and node rows not laid out.
  for (const [n, id] of [
    [16, "tool-call-playground"],
    [19, "graph-timetravel-playground"],
    [21, "long-task-playground"],
    [22, "code-interpreter-playground"],
    [24, "mcp-inspector-playground"],
  ] as const) {
    test(`chapter ${n}: the playground is a framed card and its parts are laid out`, async ({ page }) => {
      await open(page, chapterPath(n));
      const root = page.locator(`#${id}`);
      await expect(root).toBeVisible();
      const look = await root.evaluate((el) => {
        const s = getComputedStyle(el);
        const borders = [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].map(Number.parseFloat);
        const grids = [...el.querySelectorAll(".playground-grid")].map((g) => getComputedStyle(g).display);
        const pills = [...el.querySelectorAll(".graph-visual .node-pill")].map((p) => p.getBoundingClientRect());
        return {
          borders,
          padding: Number.parseFloat(s.paddingLeft),
          grids,
          pillTops: pills.map((r) => Math.round(r.top)),
          pillHeight: pills.length ? Math.max(...pills.map((r) => r.height)) : 0,
        };
      });
      expect(Math.min(...look.borders), `#${id} has no frame on every side`).toBeGreaterThan(0);
      expect(look.padding, `#${id} has no padding`).toBeGreaterThanOrEqual(8);
      for (const display of look.grids) expect(display, `#${id} .playground-grid is not a grid`).toBe("grid");
      if (n === 19) {
        // The three graph nodes and their arrows sit in one row, not one item per line.
        expect(look.pillTops.length).toBe(3);
        expect(Math.max(...look.pillTops) - Math.min(...look.pillTops), "the graph nodes are not in one row").toBeLessThanOrEqual(
          look.pillHeight / 2,
        );
      }
    });
  }

  test("chapter 17: the incident picker is one line tall, not stretched to its neighbour's height", async ({ page }) => {
    await open(page, chapterPath(17));
    const box = await page.locator("#ap-incident-select").boundingBox();
    expect(box, "no incident select").not.toBeNull();
    expect(box!.height).toBeLessThan(60);
  });

  // The selects sat in 12rem grid columns, narrower than their options, so the option was cut
  // ("Refund Calculation (Stanc", "Implement cache warmin"). Chapter 34 draws its own grid
  // (cost-latency-simulator.js). Every option is checked, not only the one shown on load,
  // since the reader can pick a longer one.
  for (const [n, id] of [
    [17, "agent-patterns-playground"],
    [18, "agent-loop-playground"],
    [20, "multi-agent-orchestrator"],
    [25, "multimodal-vision-explorer"],
    [27, "dataset-distillation-loss"],
    [34, "cost-latency-simulator"],
  ] as const) {
    test(`chapter ${n}: every playground select has room for each of its options`, async ({ page }) => {
      await open(page, chapterPath(n));
      const cut = await page.locator(`#${id}`).evaluate((root) => {
        const found: string[] = [];
        const selects = [...root.querySelectorAll("select")];
        if (!selects.length) return ["no select in the playground"];
        const ctx = document.createElement("canvas").getContext("2d")!;
        for (const select of selects) {
          const s = getComputedStyle(select);
          ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
          const room = select.clientWidth - Number.parseFloat(s.paddingLeft) - Number.parseFloat(s.paddingRight);
          for (const option of select.options) {
            const need = ctx.measureText(option.text).width;
            if (need > room + 1) found.push(`#${select.id}: "${option.text}" needs ${need.toFixed(0)}px, has ${room.toFixed(0)}px`);
          }
        }
        return found;
      });
      expect(cut).toEqual([]);
    });
  }

  // The full-row select rule above is for chapters 16-28, whose options are sentences. The
  // earlier playgrounds keep their row of 12rem columns, as on main: chapter 6's seven
  // filters fill about three rows (several labels per row), and chapter 8's model, effort
  // and volume and chapter 9's turn, template and speed each sit in one row.
  for (const [n, id, maxRows] of [
    [6, "model-chooser", 3],
    [8, "effort-playground", 1],
    [9, "browser-replay", 1],
  ] as const) {
    test(`chapter ${n}: the playground controls keep their row of columns`, async ({ page }) => {
      await open(page, chapterPath(n));
      const controls = page.locator(`#${id} .playground-controls`).first();
      await expect(controls, `no #${id} .playground-controls`).toHaveCount(1);
      const layout = await controls.evaluate((grid) => {
        const width = grid.clientWidth;
        const items = [...grid.children].filter((el) => el.getClientRects().length) as HTMLElement[];
        const tops: number[] = [];
        for (const el of items) {
          const top = Math.round(el.getBoundingClientRect().top);
          if (!tops.some((t) => Math.abs(t - top) <= 2)) tops.push(top);
        }
        return {
          items: items.length,
          rows: tops.length,
          fullRow: items.filter((el) => el.getBoundingClientRect().width > 0.6 * width).map((el) => el.textContent!.trim().slice(0, 30)),
        };
      });
      expect(layout.items, `#${id} has no controls`).toBeGreaterThan(1);
      expect(layout.fullRow, `#${id}: a control takes the whole row`).toEqual([]);
      expect(layout.rows, `#${id}: the controls take ${layout.rows} rows`).toBeLessThanOrEqual(maxRows);
    });
  }

  test("chapter 25: the document viewport draws its bounding boxes over the page", async ({ page }) => {
    await open(page, chapterPath(25));
    const view = await page.locator("#multimodal-vision-explorer").evaluate((root) => {
      const frame = root.querySelector(".doc-preview-container");
      const body = root.querySelector(".doc-body");
      const boxes = [...root.querySelectorAll(".bbox-overlay")];
      if (!frame || !body) return null;
      const b = body.getBoundingClientRect();
      return {
        frameBorder: Number.parseFloat(getComputedStyle(frame).borderTopWidth),
        bodyPosition: getComputedStyle(body).position,
        bodyHeight: b.height,
        boxes: boxes.map((el) => {
          const r = el.getBoundingClientRect();
          return {
            position: getComputedStyle(el).position,
            inside: r.left >= b.left - 2 && r.right <= b.right + 2 && r.top >= b.top - 2 && r.bottom <= b.bottom + 2,
          };
        }),
      };
    });
    expect(view, "no document viewport").not.toBeNull();
    expect(view!.frameBorder, "the document has no frame").toBeGreaterThan(0);
    expect(view!.bodyPosition, "the boxes have no positioned page to sit on").not.toBe("static");
    expect(view!.bodyHeight).toBeGreaterThan(150);
    expect(view!.boxes.length).toBeGreaterThan(0);
    for (const box of view!.boxes) {
      expect(box.position, "a bounding box is in the text flow").toBe("absolute");
      expect(box.inside, "a bounding box falls outside the document").toBe(true);
    }
  });

  /** Metric tiles: framed, with the value under its label rather than run into it. */
  async function expectMetricTiles(page: Page, rootId: string) {
    const tiles = await page.locator(`#${rootId} .metric-card`).evaluateAll((cards) =>
      cards.map((card) => {
        const label = card.querySelector(".metric-label")!.getBoundingClientRect();
        const value = card.querySelector(".metric-value")!.getBoundingClientRect();
        return { border: Number.parseFloat(getComputedStyle(card).borderTopWidth), labelBottom: label.bottom, valueTop: value.top };
      }),
    );
    expect(tiles.length, `no metric tiles in #${rootId}`).toBeGreaterThan(0);
    for (const tile of tiles) {
      expect(tile.border, "a metric tile has no frame").toBeGreaterThan(0);
      expect(tile.valueTop, "a metric value runs on from its label").toBeGreaterThanOrEqual(tile.labelBottom - 1);
    }
  }

  test("chapter 27: teacher and student probabilities are one row per class, with bars", async ({ page }) => {
    await open(page, chapterPath(27));
    const rows = await page.locator("#dataset-distillation-loss .chart-row").evaluateAll((list) =>
      list.map((row) => {
        const parts = [row.querySelector(".label-name"), ...row.querySelectorAll(".bar-container")].map((el) =>
          el!.getBoundingClientRect(),
        );
        return parts.map((r) => ({ left: r.left, top: r.top, bottom: r.bottom, width: r.width, height: r.height }));
      }),
    );
    expect(rows.length, "no probability rows").toBeGreaterThanOrEqual(2);
    for (const [label, teacher, student] of rows) {
      // One row: the label and both bars overlap vertically and run left to right.
      for (const bar of [teacher, student]) {
        expect(Math.min(label.bottom, bar.bottom) - Math.max(label.top, bar.top), "a bar is not on its class's row").toBeGreaterThan(0);
        expect(bar.height, "a bar has no height").toBeGreaterThanOrEqual(12);
        expect(bar.width, "a bar is too narrow to read").toBeGreaterThanOrEqual(40);
      }
      expect(teacher.left, "the teacher bar is not right of the label").toBeGreaterThan(label.left + 20);
      expect(student.left, "the student bar is not right of the teacher bar").toBeGreaterThan(teacher.left + 20);
    }
    await expectMetricTiles(page, "dataset-distillation-loss");
  });

  test("chapter 28: the 16 physical KV blocks form a grid, and the metric tiles are framed", async ({ page }) => {
    await open(page, chapterPath(28));
    const grid = await page.locator("#paged-attention-kv-cache .paged-grid").evaluate((el) => ({
      columns: getComputedStyle(el).gridTemplateColumns.split(/\s+/).filter((t) => t && t !== "none").length,
      cells: [...el.querySelectorAll(".block-cell")].map((cell) => Math.round(cell.getBoundingClientRect().top)),
    }));
    expect(grid.cells.length).toBe(16);
    expect(grid.columns, "the block pool is not a grid").toBeGreaterThan(1);
    expect(new Set(grid.cells).size, "the 16 blocks are drawn one per line").toBeLessThanOrEqual(8);
    await expectMetricTiles(page, "paged-attention-kv-cache");
  });

  test("chapter 30: the variance playground draws one frame, not a card inside a card", async ({ page }) => {
    await open(page, chapterPath(30));
    const nested = await page.locator("#agent-variance-playground").evaluate((root) => {
      const s = getComputedStyle(root);
      const r = root.getBoundingClientRect();
      const width = root.clientWidth - Number.parseFloat(s.paddingLeft) - Number.parseFloat(s.paddingRight);
      const height = root.clientHeight - Number.parseFloat(s.paddingTop) - Number.parseFloat(s.paddingBottom);
      const found: string[] = [];
      for (const el of root.querySelectorAll("*")) {
        const e = getComputedStyle(el);
        const framed = [e.borderTopWidth, e.borderRightWidth, e.borderBottomWidth, e.borderLeftWidth].every(
          (w) => Number.parseFloat(w) >= 1,
        );
        const box = el.getBoundingClientRect();
        if (framed && box.width >= 0.9 * width && box.height >= 0.5 * height) {
          found.push(`${el.localName}.${el.className} covers ${box.width.toFixed(0)}x${box.height.toFixed(0)} of ${width.toFixed(0)}x${height.toFixed(0)}`);
        }
      }
      return { outer: Number.parseFloat(s.borderTopWidth), height: r.height, found };
    });
    expect(nested.outer, "the playground itself has no frame").toBeGreaterThan(0);
    expect(nested.found).toEqual([]);
  });

  test("sliders use the book's accent colour, not the browser's default blue", async ({ page }) => {
    let sliders = 0;
    for (const n of [29, 30, 35, 36, 41, 43]) {
      await open(page, chapterPath(n));
      const accents = await page.locator("main input[type='range']").evaluateAll((list) =>
        list.map((el) => `${el.id || "(no id)"}: ${getComputedStyle(el).accentColor}`),
      );
      sliders += accents.length;
      expect(accents.length, `chapter ${n} drew no sliders`).toBeGreaterThan(0);
      expect(accents.filter((a) => a.endsWith(": auto")), `chapter ${n} has sliders in the browser's colour`).toEqual([]);
    }
    expect(sliders, "no sliders found").toBeGreaterThan(0);
  });

  // ---- Callouts and disclosure rows -----------------------------------------------------------

  for (const path of [27, 28, 32, 33, 34].map(chapterPath).concat(["projects/g-distil-and-serve.html", "projects/i-fine-tune.html"])) {
    test(`${path}: the "what is real here" callout has a frame and padding`, async ({ page }) => {
      await open(page, path);
      const callouts = await page.locator("main aside.callout, main aside.zi-callout").evaluateAll((list) =>
        list.map((el) => {
          const s = getComputedStyle(el);
          const heading = el.querySelector(":scope > h3");
          const next = heading?.nextElementSibling;
          return {
            border: Math.max(...[s.borderTopWidth, s.borderLeftWidth].map(Number.parseFloat)),
            padding: Math.min(Number.parseFloat(s.paddingLeft), Number.parseFloat(s.paddingTop)),
            gap: heading && next ? next.getBoundingClientRect().top - heading.getBoundingClientRect().bottom : null,
          };
        }),
      );
      expect(callouts.length, "no callout on the page").toBeGreaterThan(0);
      for (const callout of callouts) {
        expect(callout.border, "the callout has no frame").toBeGreaterThan(0);
        expect(callout.padding, "the callout has no padding").toBeGreaterThanOrEqual(8);
        if (callout.gap !== null) expect(callout.gap, "the callout's heading is jammed against its text").toBeGreaterThanOrEqual(4);
      }
    });
  }

  for (const [path, selector] of [
    [chapterPath(16), "#tool-call-playground details"],
    ["capstone.html", "#version-explorer details"],
  ] as const) {
    test(`${path}: each closed <details> row shows a marker that it opens`, async ({ page }) => {
      await open(page, path);
      const rows = await page.locator(selector).evaluateAll((list) =>
        list.map((details) => {
          const summary = details.querySelector(":scope > summary")!;
          const before = getComputedStyle(summary, "::before").content;
          return {
            text: (summary.textContent ?? "").trim().slice(0, 40),
            marker: getComputedStyle(summary).display === "list-item" || !["none", "normal", '""', ""].includes(before),
            border: Number.parseFloat(getComputedStyle(details).borderTopWidth),
          };
        }),
      );
      expect(rows.length, `no ${selector}`).toBeGreaterThan(0);
      for (const row of rows) {
        expect(row.marker, `"${row.text}" has no disclosure marker`).toBe(true);
        if (path === "capstone.html") expect(row.border, `"${row.text}" has no frame`).toBeGreaterThan(0);
      }
    });
  }

  // ---- Figures: arrows, labels, numbers -------------------------------------------------------

  // Arrows that ended in the gap between two boxes (24-1 "stdio", the three in 30-1).
  for (const [n, id] of [
    [24, "fig-24-1"],
    [30, "fig-30-1"],
  ] as const) {
    test(`${id}: every arrowhead points at the edge of a box`, async ({ page }) => {
      await open(page, chapterPath(n));
      const figure = await readFigure(page, `#${id}`);
      expect(figure.heads.length, "no arrowheads found").toBeGreaterThan(0);
      expect(tipsOffBoxes(figure)).toEqual([]);
    });
  }

  // Connectors with no arrowhead, so the direction had to be guessed (37-1/2/3 everywhere,
  // 39-1's dashed lines, 16-1's "no calls" exit line).
  for (const [n, id, onBoxes] of [
    [16, "fig-16-1", false],
    [37, "fig-37-1", true],
    [37, "fig-37-2", true],
    [37, "fig-37-3", true],
    [39, "fig-39-1", true],
  ] as const) {
    test(`${id}: every connector has an arrowhead${onBoxes ? " that points at a box" : ""}`, async ({ page }) => {
      await open(page, chapterPath(n));
      const figure = await readFigure(page, `#${id}`);
      expect(figure.connectors.length, "no connectors found").toBeGreaterThan(0);
      expect(linesWithoutHeads(figure)).toEqual([]);
      if (onBoxes) expect(tipsOffBoxes(figure)).toEqual([]);
    });
  }

  // 40-1: gates 0-6 stood in a row with nothing between them; 40-2: ANYONE ELSE floated alone.
  for (const id of ["fig-40-1", "fig-40-2"]) {
    test(`${id}: every box is joined to the flow by a line or an arrow`, async ({ page }) => {
      await open(page, chapterPath(40));
      const figure = await readFigure(page, `#${id}`);
      expect(figure.rects.length).toBeGreaterThan(1);
      expect(unconnectedBoxes(figure)).toEqual([]);
    });
  }

  // Text that ran past its box (35-2, 35-3, 35-1, 40-1) or sat on another box's edge (37-2, 35-3).
  for (const [n, id] of [
    [35, "fig-35-1"],
    [35, "fig-35-2"],
    [35, "fig-35-3"],
    [37, "fig-37-2"],
    [40, "fig-40-1"],
  ] as const) {
    test(`${id}: every label fits inside its own box and clear of the others`, async ({ page }) => {
      await open(page, chapterPath(n));
      const figure = await readFigure(page, `#${id}`);
      expect(figure.texts.length).toBeGreaterThan(0);
      expect(labelsOutOfBox(figure)).toEqual([]);
    });
  }

  // Lines drawn straight through their own labels (24-1's sub-labels, 30-2's end labels).
  for (const [n, id] of [
    [24, "fig-24-1"],
    [30, "fig-30-2"],
  ] as const) {
    test(`${id}: no line runs through a label`, async ({ page }) => {
      await open(page, chapterPath(n));
      const figure = await readFigure(page, `#${id}`);
      expect(figure.connectors.length).toBeGreaterThan(0);
      expect(linesThroughLabels(figure)).toEqual([]);
    });
  }

  test("fig-26-2: the three barge-in steps are three lines, in order", async ({ page }) => {
    await open(page, chapterPath(26));
    const figure = await readFigure(page, "#fig-26-2");
    const steps = ["1. ", "2. ", "3. "].map((start) => figure.texts.find((t) => t.text.startsWith(start)));
    expect(steps.every(Boolean), `step labels found: ${steps.map((s) => s?.text.slice(0, 20))}`).toBe(true);
    expect(steps[1]!.at[1]).toBeGreaterThan(steps[0]!.at[1]);
    expect(steps[2]!.at[1]).toBeGreaterThan(steps[1]!.at[1]);
  });

  test("fig-33-1: no copy line runs through a store it does not go to", async ({ page }) => {
    await open(page, chapterPath(33));
    const figure = await readFigure(page, "#fig-33-1");
    expect(figure.isoNodes.length).toBeGreaterThanOrEqual(9);
    expect(figure.flowPaths.length).toBeGreaterThanOrEqual(8);
    const centre = (b: Box): Point => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
    const nearest = (p: Point) =>
      figure.isoNodes.reduce((a, b) =>
        Math.hypot(centre(b)[0] - p[0], centre(b)[1] - p[1]) < Math.hypot(centre(a)[0] - p[0], centre(a)[1] - p[1]) ? b : a,
      );
    const through: string[] = [];
    for (const line of figure.flowPaths) {
      const ends = new Set([nearest(line[0]), nearest(line[line.length - 1])]);
      for (const node of figure.isoNodes) {
        if (ends.has(node)) continue;
        if (line.slice(1).some((p, i) => segmentHitsBox(line[i], p, node))) {
          through.push(`the line to (${line.at(-1)![0]}, ${line.at(-1)![1]}) runs through the node at (${centre(node).map((v) => v.toFixed(0))})`);
        }
      }
    }
    expect(through).toEqual([]);
  });

  test("fig-33-2: the deletion fan-out shows every store in the chapter's lineage registry", async ({ page }) => {
    await open(page, chapterPath(33));
    const stores = await page.evaluate(() => {
      const out = [...document.querySelectorAll("main pre.output")].find((pre) => (pre.textContent ?? "").includes("== The lineage registry =="));
      return [...(out?.textContent ?? "").matchAll(/^([a-z0-9_]+\.[a-z0-9_]+)\s/gm)].map((m) => m[1]);
    });
    expect(stores.length, "the lineage registry output was not found").toBe(7);
    const text = (await page.locator("#fig-33-2 svg").textContent()) ?? "";
    expect(stores.filter((store) => !text.includes(store)), "stores missing from FIG 33.2").toEqual([]);
  });

  test("fig-43-3: every burn-rate bar is drawn to one scale", async ({ page }) => {
    await open(page, chapterPath(43));
    const figure = await page.locator("#fig-43-3 svg").evaluate((svg) => ({
      values: [...svg.querySelectorAll("text")]
        .map((t) => /^(?:long|short)\s+(\d+(?:\.\d+)?)$/.exec((t.textContent ?? "").trim()))
        .filter(Boolean)
        .map((m) => Number(m![1])),
      bars: [...svg.querySelectorAll("rect")].map((r) => (r as SVGRectElement).getBBox()).filter((b) => b.height < 15).map((b) => b.width),
    }));
    expect(figure.values.length, "no bar values").toBe(6);
    expect(figure.bars.length, "no bars").toBe(6);
    const scales = figure.values.map((v, i) => (v > 0 ? figure.bars[i] / v : null)).filter((s): s is number => s !== null);
    for (const [i, v] of figure.values.entries()) {
      if (v === 0) expect(figure.bars[i], "a 0.00 bar is drawn with length").toBeLessThanOrEqual(3);
    }
    for (const s of scales) {
      expect(Math.abs(s - scales[0]) / scales[0], `bar lengths per unit: ${scales.map((x) => x.toFixed(2))}`).toBeLessThan(0.05);
    }
  });

  for (const n of [19, 38]) {
    test(`chapter ${n}: figures are numbered in page order`, async ({ page }) => {
      await open(page, chapterPath(n));
      const figures = await page.locator("main figure").evaluateAll((list) =>
        list.map((fig) => ({
          label: (fig.querySelector("figcaption strong")?.textContent ?? "").trim(),
          id: fig.id,
          border: Number.parseFloat(getComputedStyle(fig).borderTopWidth),
        })),
      );
      expect(figures.map((f) => f.label)).toEqual(figures.map((_, i) => `FIG ${n}.${i + 1}`));
      // A link to #fig-19-2 lands on FIG 19.2.
      expect(figures.map((f) => f.id)).toEqual(figures.map((_, i) => `fig-${n}-${i + 1}`));
      // Chapter 19's figures were plain <figure>s, without the book's figure frame.
      for (const f of figures) expect(f.border, `${f.label} has no figure frame`).toBeGreaterThan(0);
    });
  }

  test("the figure-count chip matches the figures on the page (chapters 16-43)", async ({ page }) => {
    test.setTimeout(120_000);
    const wrong: string[] = [];
    for (let n = 16; n <= 43; n++) {
      await page.goto(chapterPath(n));
      const { chip, figures } = await page.evaluate(() => ({
        chip: [...document.querySelectorAll("main .zi-chips .zi-chip")]
          .map((c) => /^(\d+) figures?$/.exec((c.textContent ?? "").trim()))
          .find(Boolean)?.[1],
        figures: document.querySelectorAll("main figure").length,
      }));
      if (chip !== undefined && Number(chip) !== figures) wrong.push(`chapter ${n}: chip says ${chip}, page has ${figures}`);
    }
    expect(wrong).toEqual([]);
  });

  // ---- Captions --------------------------------------------------------------------------------

  // `display: flex` on figcaption made every inline <code>, <em> and text run its own block,
  // so the caption broke into pieces around each one.
  const CAPTIONS: Record<number, string[]> = {
    16: ["#fig-16-1"],
    24: ["#fig-24-2"],
    27: ["figure:has(#fig272-title)"],
    30: ["#fig-30-3"],
    32: ["#fig-32-3"],
    35: ["#fig-35-2", "#fig-35-3"],
    36: ["#fig-36-1", "#fig-36-2"],
    40: ["#fig-40-1", "#fig-40-3"],
    41: ["#fig-41-2", "#fig-41-3"],
    42: ["#fig-42-1"],
    43: ["#fig-43-1"],
  };
  for (const [n, selectors] of Object.entries(CAPTIONS)) {
    test(`chapter ${n}: captions with inline code or emphasis read as one run of text`, async ({ page }) => {
      await open(page, chapterPath(Number(n)));
      for (const selector of selectors) {
        const caption = page.locator(`${selector} > figcaption`);
        await expect(caption, `${selector} has no caption`).toHaveCount(1);
        const result = await caption.evaluate((cap) => {
          // Client rects of a text node or element, without empty ones (one per line it is on).
          const rectsOf = (node: Node): DOMRect[] => {
            let list: DOMRect[];
            if (node.nodeType === 1) list = [...(node as Element).getClientRects()];
            else {
              const range = document.createRange();
              range.selectNodeContents(node);
              list = [...range.getClientRects()];
            }
            return list.filter((r) => r.width > 0.5 && r.height > 0.5);
          };
          const s = getComputedStyle(cap);
          const right = cap.getBoundingClientRect().right - Number.parseFloat(s.borderRightWidth) - Number.parseFloat(s.paddingRight);
          const runs = [...cap.childNodes].filter((n) => n.nodeType === 1 || (n.nodeType === 3 && (n.textContent ?? "").trim()));
          const firstBox = (node: Node): DOMRect | undefined => {
            if (node.nodeType === 1) return rectsOf(node)[0];
            const text = node.textContent ?? "";
            const word = /\S+/.exec(text);
            if (!word) return undefined;
            const range = document.createRange();
            range.setStart(node, word.index);
            range.setEnd(node, word.index + word[0].length);
            return [...range.getClientRects()].find((r) => r.width > 0.5);
          };
          const breaks: string[] = [];
          for (let i = 0; i + 1 < runs.length; i++) {
            const a = rectsOf(runs[i]).at(-1);
            const b = firstBox(runs[i + 1]);
            if (!a || !b) continue;
            // B starts on a later line than A ends (B's top is below A's last line): that is only
            // right if B's first word could not fit after A on A's line.
            if (b.top >= a.bottom - 2 && a.right + b.width < right - 8) {
              breaks.push(`"${(runs[i + 1].textContent ?? "").trim().slice(0, 24)}" starts a new line with ${(right - a.right).toFixed(0)}px free`);
            }
          }
          return { display: s.display, breaks };
        });
        expect(result.display, `${selector} caption is a flex or grid box`).not.toMatch(/flex|grid/);
        expect(result.breaks, `${selector} caption breaks into blocks`).toEqual([]);
      }
    });
  }

  // ---- Capstone ----------------------------------------------------------------------------------

  test("capstone: the page opens with the same chapter header and on-this-page box as a chapter", async ({ page }) => {
    await open(page, "capstone.html");
    const head = page.locator("main header.zi-chead");
    await expect(head).toHaveCount(1);
    await expect(head.locator(".zi-crumbs")).toBeVisible();
    await expect(head.locator(".zi-title-row h1")).toContainText("The capstone: Lore");
    await expect(head.locator(".zi-lede")).toBeVisible();
    expect(await head.locator(".zi-chips .zi-chip").count()).toBeGreaterThan(0);
    const links = page.locator("main nav.zi-onpage a[href^='#']");
    expect(await links.count()).toBeGreaterThan(1);
    for (const href of await links.evaluateAll((list) => list.map((a) => a.getAttribute("href")!))) {
      await expect(page.locator(href), `on-this-page link ${href} has no target`).toHaveCount(1);
    }
  });

  test("capstone: the architecture figure is an SVG chapter figure with a FIG label", async ({ page }) => {
    await open(page, "capstone.html");
    const figure = page.locator("#fig-capstone-arch");
    await expect(figure).toHaveClass(/\bchapter-figure\b/);
    await expect(figure.locator(":scope > svg")).toHaveCount(1);
    await expect(figure.locator("pre")).toHaveCount(0);
    await expect(figure.locator("figcaption > strong:first-child")).toHaveText(/^FIG /);
  });

  test("capstone: the versions table scrolls in the book's table wrapper and each command stays on one line", async ({ page }) => {
    await open(page, "capstone.html");
    const table = page.locator("#version-progression table");
    await expect(table).toHaveCount(1);
    const wrapper = await table.evaluate((t) => {
      const w = t.closest(".table-scroll");
      return w ? getComputedStyle(w).overflowX : null;
    });
    expect(wrapper, "the table is not in a .table-scroll wrapper").not.toBeNull();
    expect(wrapper).toMatch(/auto|scroll/);
    await expectCommandsOnOneLine(page);
  });

  // ---- Tables at desktop ---------------------------------------------------------------------

  // Table cells never break inside a word, so a long code identifier (Project I's
  // test_the_prompt_is_the_subject_and_body_and_the_answer_is_the_gold_labels) once set its
  // column's least width and pushed six tables past the 46rem column at 1280 px. Every table in
  // the chapters, the projects and the capstone fits its column there. A table listed in
  // SCROLLS_BY_DESIGN is allowed to scroll inside its wrapper; none of these pages has one on main.
  const SCROLLS_BY_DESIGN: string[] = [];
  test("no table in the chapters, projects or capstone is wider than the text column", async ({ page }) => {
    test.setTimeout(240_000);
    const paths = pages().filter((path) => /^(chapters|projects)\//.test(path) || path === "capstone.html");
    const wide: string[] = [];
    let checked = 0;
    for (const path of paths) {
      await open(page, path);
      const found = await page.evaluate(() => {
        const column = document.querySelector("main")!;
        const out: { name: string; width: number; room: number; column: number }[] = [];
        for (const table of document.querySelectorAll("main table")) {
          const wrap = (table.closest(".table-scroll") ?? table.parentElement) as HTMLElement;
          const name = ((table as HTMLTableElement).caption?.textContent ?? wrap.getAttribute("aria-label") ?? "a table").trim().slice(0, 50);
          out.push({
            name,
            width: table.getBoundingClientRect().width,
            room: wrap.clientWidth,
            column: wrap.getBoundingClientRect().right - column.getBoundingClientRect().right,
          });
        }
        return out;
      });
      checked += found.length;
      for (const t of found) {
        if (SCROLLS_BY_DESIGN.includes(`${path}: ${t.name}`)) continue;
        if (t.width > t.room + 1) wide.push(`${path}: "${t.name}" is ${t.width.toFixed(0)}px in a ${t.room.toFixed(0)}px column`);
        if (t.column > 1) wide.push(`${path}: the wrapper of "${t.name}" runs ${t.column.toFixed(0)}px past the column`);
      }
    }
    expect(checked, "no tables found").toBeGreaterThan(20);
    expect(wide).toEqual([]);
  });
});

/** Each command in the capstone versions table renders on a single line. */
async function expectCommandsOnOneLine(page: Page) {
  const split = await page.locator("#version-progression tbody code").evaluateAll((codes) =>
    codes
      .filter((code) => /capstone \d/.test(code.textContent ?? ""))
      .map((code) => ({ text: code.textContent ?? "", lines: new Set([...code.getClientRects()].map((r) => Math.round(r.top))).size }))
      .filter((c) => c.lines > 1)
      .map((c) => `"${c.text}" is drawn on ${c.lines} lines`),
  );
  expect(split).toEqual([]);
}

test.describe("at a 390 px phone", () => {
  test.use({ viewport: PHONE });

  // Figures scaled down to the column, so labels drawn at 9-12 units came out 4-6 px tall. They
  // must keep a readable size (font size x scale >= 8 px, a glyph box of about 10 px) and scroll
  // sideways inside their own frame, without making the page scroll.
  for (const path of livePages()) {
    test(`${path}: figure labels stay readable and the figure scrolls inside its frame`, async ({ page }) => {
      await open(page, path);
      const result = await page.evaluate(() => {
        const small: string[] = [];
        const unscrollable: string[] = [];
        let figures = 0;
        for (const svg of document.querySelectorAll("main figure svg")) {
          const vb = (svg as SVGSVGElement).viewBox.baseVal;
          if (!vb || !vb.width) continue;
          figures++;
          const fig = svg.closest("figure")!;
          const width = svg.getBoundingClientRect().width;
          const scale = width / vb.width;
          let smallest = Infinity;
          let smallestText = "";
          for (const t of svg.querySelectorAll("text")) {
            if (!(t.textContent ?? "").trim() || t.closest("defs") || !t.getClientRects().length) continue;
            const px = Number.parseFloat(getComputedStyle(t).fontSize) * scale;
            if (px < smallest) {
              smallest = px;
              smallestText = (t.textContent ?? "").trim().slice(0, 30);
            }
          }
          const name = fig.id || (fig.querySelector("figcaption strong")?.textContent ?? "a figure");
          if (smallest < 8) small.push(`${name}: "${smallestText}" is ${smallest.toFixed(1)}px`);
          if (width > fig.clientWidth + 1 && !/auto|scroll/.test(getComputedStyle(fig).overflowX)) {
            unscrollable.push(`${name} is wider than its frame and does not scroll`);
          }
        }
        return {
          figures,
          small,
          unscrollable,
          pageScroll: document.scrollingElement!.scrollWidth - window.innerWidth,
        };
      });
      expect(result.figures, "no SVG figure on the page").toBeGreaterThan(0);
      expect(result.small).toEqual([]);
      expect(result.unscrollable).toEqual([]);
      expect(result.pageScroll, "the page scrolls sideways").toBeLessThanOrEqual(1);
    });
  }

  // Every .table-scroll table had a 32rem floor, wider than a phone column, so even a
  // three-column table was cut off and needed a sideways scroll. A table of three columns or
  // fewer must be no wider than its wrapper, unless its longest words leave it no choice.
  // "Its longest words" is measured with the page's own word-breaking rules switched off and
  // replaced by plain word wrapping (break at spaces, hyphens and <wbr>, never inside a word),
  // on the table, its cells and everything inside them. A rule that raises a table's least
  // width (nowrap, keep-all, a min-width on the table, a cell or a code chip) then makes the table wider
  // than this reference, and the test fails.
  test("tables of three columns or fewer fit the phone column when their words allow it", async ({ page }) => {
    test.setTimeout(180_000);
    const wide: string[] = [];
    let checked = 0;
    for (const path of livePages()) {
      await open(page, path);
      const found = await page.evaluate(() => {
        const out: { name: string; actual: number; room: number; least: number }[] = [];
        const RESET: [string, string][] = [
          ["white-space", "normal"],
          ["overflow-wrap", "normal"],
          ["word-break", "normal"],
        ];
        for (const wrap of document.querySelectorAll("main .table-scroll")) {
          const table = wrap.querySelector(":scope > table") as HTMLTableElement | null;
          if (!table) continue;
          const columns = Math.max(...[...table.rows].map((row) => row.cells.length));
          if (columns > 3) continue;
          const actual = table.getBoundingClientRect().width;
          const touched = [table, ...table.querySelectorAll("*")] as HTMLElement[];
          const saved = touched.map((el) => el.getAttribute("style"));
          for (const el of touched) {
            for (const [prop, value] of RESET) el.style.setProperty(prop, value, "important");
            if (el.matches("table, th, td, code")) el.style.setProperty("min-width", "0px", "important");
          }
          table.style.setProperty("width", "0px", "important");
          const least = table.getBoundingClientRect().width;
          touched.forEach((el, i) => (saved[i] === null ? el.removeAttribute("style") : el.setAttribute("style", saved[i]!)));
          const name = (table.caption?.textContent ?? wrap.getAttribute("aria-label") ?? "a table").trim().slice(0, 50);
          out.push({ name, actual, room: (wrap as HTMLElement).clientWidth, least });
        }
        return out;
      });
      checked += found.length;
      for (const t of found) {
        if (t.actual > Math.max(t.room, t.least) + 1) {
          wide.push(`${path}: "${t.name}" is ${t.actual.toFixed(0)}px in a ${t.room.toFixed(0)}px column (its words need ${t.least.toFixed(0)}px)`);
        }
      }
      // Whatever its width, a table never makes the page scroll: its wrapper scrolls.
      expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth), `${path} scrolls sideways`).toBeLessThanOrEqual(1);
    }
    expect(checked, "no tables found").toBeGreaterThan(0);
    expect(wide).toEqual([]);
  });

  // Row headers and code chips broke inside words ("completi/on", "evals:r/ead", "solutio/n").
  for (const [path, table, caption] of [
    ["projects/i-fine-tune.html", ".table-scroll table", "Each requirement and the acceptance test"],
    [chapterPath(41), "#routes table", "What v5 adds"],
    ["capstone.html", "#version-progression table", "v0"],
  ] as const) {
    test(`${path}: table words and code chips are never split mid-word`, async ({ page }) => {
      await open(page, path);
      const tables = page.locator(table).filter({ hasText: caption });
      await expect(tables, `no ${table} with "${caption}"`).toHaveCount(1);
      const split = await tables.evaluate((t) => {
        const found: string[] = [];
        let words = 0;
        for (const cell of t.querySelectorAll("th[scope='row'], td code")) {
          const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            for (const m of (node.textContent ?? "").matchAll(/[\p{L}\p{N}]{2,}/gu)) {
              words++;
              const range = document.createRange();
              range.setStart(node, m.index!);
              range.setEnd(node, m.index! + m[0].length);
              const tops = [...range.getClientRects()].filter((r) => r.width > 0.5).map((r) => r.top);
              const lines = tops.filter((top, i) => tops.findIndex((o) => Math.abs(o - top) <= 2) === i).length;
              if (lines > 1) found.push(`"${m[0]}" is split over ${lines} lines`);
            }
          }
        }
        return { words, found };
      });
      expect(split.words, "no words checked").toBeGreaterThan(0);
      expect(split.found).toEqual([]);
      if (path === "capstone.html") await expectCommandsOnOneLine(page);
    });
  }
});

test.describe("at 500 px", () => {
  test.use({ viewport: { width: 500, height: 900 } });

  // The live check found these five tables cut off at 500 px, their last column behind a
  // sideways scroll. Each one fits its wrapper there now, with no word split inside (the
  // mid-word test above), because its long identifiers wrap between their parts.
  for (const [path, label] of [
    [chapterPath(24), "MCP error codes"],
    [chapterPath(27), "When a prompt is enough and when a fine-tune earns its place"],
    [chapterPath(30), "The example's tasks"],
    [chapterPath(41), "v5 routes"],
    ["projects/i-fine-tune.html", "Requirements and acceptance checks"],
  ] as const) {
    test(`${path}: the "${label}" table fits its wrapper without a sideways scroll`, async ({ page }) => {
      await open(page, path);
      const wrap = page.locator(`main .table-scroll[aria-label="${label}"]`);
      await expect(wrap, `no table "${label}"`).toHaveCount(1);
      const fit = await wrap.evaluate((el) => ({ scroll: el.scrollWidth, room: el.clientWidth }));
      expect(fit.scroll, `"${label}" needs ${fit.scroll}px in a ${fit.room}px wrapper`).toBeLessThanOrEqual(fit.room + 1);
    });
  }
});

test.describe("in print", () => {
  // A printed A4 page is about 658 px wide, which matches max-width: 50rem. Paper cannot scroll,
  // so the phone rule that keeps a figure 44rem wide and scrolls it must not apply in print: a
  // printed figure and a printed table fit the page instead of losing their right-hand side.
  test.use({ viewport: { width: 658, height: 900 } });
  for (const path of [chapterPath(24), chapterPath(35), "projects/i-fine-tune.html"]) {
    test(`${path}: figures and tables fit a printed page`, async ({ page }) => {
      await page.emulateMedia({ media: "print" });
      await open(page, path);
      const cut = await page.evaluate(() => {
        const found: string[] = [];
        for (const svg of document.querySelectorAll("main figure svg")) {
          const fig = svg.closest("figure")!;
          const w = svg.getBoundingClientRect().width;
          if (w > fig.clientWidth + 1) found.push(`${fig.id || "a figure"}: ${w.toFixed(0)}px in ${fig.clientWidth}px`);
        }
        for (const wrap of document.querySelectorAll("main .table-scroll")) {
          const table = wrap.querySelector("table")!;
          const w = table.getBoundingClientRect().width;
          if (w > (wrap as HTMLElement).clientWidth + 1) found.push(`${wrap.getAttribute("aria-label")}: ${w.toFixed(0)}px in ${(wrap as HTMLElement).clientWidth}px`);
        }
        return found;
      });
      expect(cut).toEqual([]);
    });
  }
});
