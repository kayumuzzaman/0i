import type { Page } from "@playwright/test";
import { pages } from "./pages";

// Helpers for live-check.spec.ts: read an SVG figure's geometry in the page, then judge it here.
// Every coordinate is in the figure's own viewBox units (the units the HTML is written in), so the
// tolerances below do not depend on the window width or on how far the figure is scaled.

export type Point = [number, number];
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Connector {
  pts: Point[];
  markerEnd: boolean;
}
export interface FigText {
  text: string;
  box: Box;
  at: Point;
}
export interface FigureModel {
  rects: Box[];
  connectors: Connector[];
  heads: Point[][];
  texts: FigText[];
  isoNodes: Box[];
  flowPaths: Point[][];
}

/** The page path of a chapter, from the generated page list (so a renamed file stays in sync). */
export function chapterPath(n: number): string {
  const prefix = `chapters/${String(n).padStart(2, "0")}-`;
  const found = pages().find((path) => path.startsWith(prefix));
  if (!found) throw new Error(`no page for chapter ${n}`);
  return found;
}

/** Chapters 16-43, Project I and the capstone: the pages the 29 December live check looked at. */
export function livePages(): string[] {
  const chapters = [];
  for (let n = 16; n <= 43; n++) chapters.push(chapterPath(n));
  return [...chapters, "projects/i-fine-tune.html", "capstone.html"];
}

/** Opens a page and waits for its web fonts, since text boxes are measured in them. */
export async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready.then(() => true));
}

/**
 * Reads one figure's boxes, lines, arrowheads and labels. A line is a stroked, unfilled open
 * shape; an arrowhead is a small filled triangle (the book draws its arrowheads as separate
 * paths, not markers); a box is a rect at least 20 x 15 units. Only M, L, H, V and Z path
 * commands (either case) are read, which is all these figures use; any other path is skipped.
 */
export async function readFigure(page: Page, selector: string): Promise<FigureModel> {
  const model = await page.evaluate((sel) => {
    const figure = document.querySelector(sel);
    const svg = figure?.querySelector("svg");
    if (!figure || !svg) return null;
    const rootInverse = svg.getScreenCTM()!.inverse();
    type M = { a: number; b: number; c: number; d: number; e: number; f: number };
    const toRoot = (el: Element): M | null => {
      const m = (el as SVGGraphicsElement).getScreenCTM();
      return m ? rootInverse.multiply(m) : null;
    };
    const apply = (m: M, x: number, y: number): [number, number] => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
    const boxOf = (el: SVGGraphicsElement) => {
      const m = toRoot(el);
      if (!m) return null;
      const b = el.getBBox();
      const corners = [
        apply(m, b.x, b.y),
        apply(m, b.x + b.width, b.y),
        apply(m, b.x, b.y + b.height),
        apply(m, b.x + b.width, b.y + b.height),
      ];
      const xs = corners.map((p) => p[0]);
      const ys = corners.map((p) => p[1]);
      return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    };
    const parsePath = (d: string): { pts: [number, number][]; closed: boolean } | null => {
      const tokens = d.match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
      const pts: [number, number][] = [];
      let i = 0;
      let cmd = "";
      let x = 0;
      let y = 0;
      let sx = 0;
      let sy = 0;
      let closed = false;
      const num = () => Number(tokens[i++]);
      while (i < tokens.length) {
        if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++];
        if (cmd === "Z" || cmd === "z") {
          closed = true;
          x = sx;
          y = sy;
          pts.push([x, y]);
          continue;
        }
        if (cmd === "M") { x = num(); y = num(); sx = x; sy = y; cmd = "L"; }
        else if (cmd === "m") { x += num(); y += num(); sx = x; sy = y; cmd = "l"; }
        else if (cmd === "L") { x = num(); y = num(); }
        else if (cmd === "l") { x += num(); y += num(); }
        else if (cmd === "H") x = num();
        else if (cmd === "h") x += num();
        else if (cmd === "V") y = num();
        else if (cmd === "v") y += num();
        else return null;
        if (Number.isNaN(x) || Number.isNaN(y)) return null;
        pts.push([x, y]);
      }
      return { pts, closed };
    };
    const shapePoints = (el: Element): { pts: [number, number][]; closed: boolean } | null => {
      const name = el.localName;
      if (name === "path") return parsePath(el.getAttribute("d") ?? "");
      if (name === "line") {
        const n = (a: string) => Number(el.getAttribute(a) ?? 0);
        return { pts: [[n("x1"), n("y1")], [n("x2"), n("y2")]], closed: false };
      }
      if (name === "polyline" || name === "polygon") {
        const v = (el.getAttribute("points") ?? "").trim().split(/[\s,]+/).map(Number);
        const pts: [number, number][] = [];
        for (let k = 0; k + 1 < v.length; k += 2) pts.push([v[k], v[k + 1]]);
        if (name === "polygon" && pts.length) pts.push(pts[0]);
        return { pts, closed: name === "polygon" };
      }
      return null;
    };
    const inRoot = (el: Element, pts: [number, number][]) => {
      const m = toRoot(el);
      return m ? pts.map((p) => apply(m, p[0], p[1])) : null;
    };

    const rects = [];
    for (const rect of svg.querySelectorAll("rect")) {
      if (rect.closest("defs, marker, clipPath, pattern, mask")) continue;
      const box = boxOf(rect);
      if (box && box.x1 - box.x0 > 20 && box.y1 - box.y0 > 15) rects.push(box);
    }
    const connectors = [];
    const heads = [];
    for (const el of svg.querySelectorAll("path, line, polyline, polygon")) {
      if (el.closest("defs, marker, clipPath, pattern, mask")) continue;
      const shape = shapePoints(el);
      if (!shape || shape.pts.length < 2) continue;
      const style = getComputedStyle(el);
      const pts = inRoot(el, shape.pts);
      if (!pts) continue;
      if (!shape.closed && style.fill === "none" && style.stroke !== "none") {
        connectors.push({ pts, markerEnd: style.markerEnd !== "none" && style.markerEnd !== "" });
      } else if (shape.closed && style.fill !== "none") {
        const distinct = new Set(pts.map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`));
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        if (distinct.size === 3 && Math.max(...xs) - Math.min(...xs) <= 16 && Math.max(...ys) - Math.min(...ys) <= 16) {
          heads.push(pts);
        }
      }
    }
    const texts = [];
    for (const t of svg.querySelectorAll("text")) {
      const text = (t.textContent ?? "").trim();
      if (!text) continue;
      const box = boxOf(t);
      const m = toRoot(t);
      if (!box || !m) continue;
      const at = apply(m, Number.parseFloat(t.getAttribute("x") ?? "0"), Number.parseFloat(t.getAttribute("y") ?? "0"));
      texts.push({ text, box, at });
    }
    const isoNodes = [];
    for (const g of svg.querySelectorAll("g.iso")) {
      const box = boxOf(g as SVGGraphicsElement);
      if (box) isoNodes.push(box);
    }
    const flowPaths = [];
    for (const p of svg.querySelectorAll("path.flow-path")) {
      const shape = parsePath(p.getAttribute("d") ?? "");
      const pts = shape && inRoot(p, shape.pts);
      if (pts) flowPaths.push(pts);
    }
    return { rects, connectors, heads, texts, isoNodes, flowPaths };
  }, selector);
  if (!model) throw new Error(`${selector}: no figure with an SVG on this page`);
  return model as FigureModel;
}

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function outlineDistance(p: Point, outline: Point[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < outline.length; i++) best = Math.min(best, segmentDistance(p, outline[i], outline[i + 1]));
  return best;
}

/** Distance from a point to the edge of a box (0 on the edge, positive inside or outside). */
export function edgeDistance(p: Point, box: Box): number {
  const [x, y] = p;
  const inside = x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
  if (inside) return Math.min(x - box.x0, box.x1 - x, y - box.y0, box.y1 - y);
  const dx = Math.max(box.x0 - x, 0, x - box.x1);
  const dy = Math.max(box.y0 - y, 0, y - box.y1);
  return Math.hypot(dx, dy);
}

export interface Arrow {
  line: Connector;
  /** The point the arrow shows, one per arrowhead on the line (empty: the line has no arrowhead). */
  tips: Point[];
}

/**
 * Pairs each line with the arrowheads at its ends. An arrowhead belongs to a line end when the
 * end touches the triangle (within 3 units); its tip is the triangle corner furthest along the
 * line's last segment, so it works whether the line stops at the triangle's base or its point.
 */
export function arrows(model: FigureModel): Arrow[] {
  return model.connectors.map((line) => {
    const tips: Point[] = [];
    const n = line.pts.length;
    const ends: [Point, Point][] = [
      [line.pts[n - 1], line.pts[n - 2]],
      [line.pts[0], line.pts[1]],
    ];
    for (const [end, before] of ends) {
      let best: { d: number; head: Point[] } | null = null;
      for (const head of model.heads) {
        const d = outlineDistance(end, head);
        if (d <= 3 && (!best || d < best.d)) best = { d, head };
      }
      if (!best) continue;
      const dx = end[0] - before[0];
      const dy = end[1] - before[1];
      let tip = best.head[0];
      for (const v of best.head) {
        if ((v[0] - end[0]) * dx + (v[1] - end[1]) * dy > (tip[0] - end[0]) * dx + (tip[1] - end[1]) * dy) tip = v;
      }
      tips.push(tip);
    }
    if (line.markerEnd) tips.push(line.pts[n - 1]);
    return { line, tips };
  });
}

const fmt = (p: Point) => `(${p[0].toFixed(0)}, ${p[1].toFixed(0)})`;

/** Arrowheads whose tip is not on the edge of any box (within `tolerance` units). */
export function tipsOffBoxes(model: FigureModel, tolerance = 3): string[] {
  const off: string[] = [];
  for (const arrow of arrows(model)) {
    for (const tip of arrow.tips) {
      const d = Math.min(...model.rects.map((box) => edgeDistance(tip, box)));
      if (d > tolerance) off.push(`arrow from ${fmt(arrow.line.pts[0])} points at ${fmt(tip)}, ${d.toFixed(0)} units from any box`);
    }
  }
  return off;
}

/** Lines that have no arrowhead at either end. */
export function linesWithoutHeads(model: FigureModel): string[] {
  return arrows(model)
    .filter((arrow) => arrow.tips.length === 0)
    .map((arrow) => `line ${fmt(arrow.line.pts[0])} to ${fmt(arrow.line.pts[arrow.line.pts.length - 1])} has no arrowhead`);
}

/** Boxes that no line starts at, ends at or points at (within 3 units of the box's edge). */
export function unconnectedBoxes(model: FigureModel): string[] {
  const touches: Point[] = [];
  for (const arrow of arrows(model)) {
    touches.push(arrow.line.pts[0], arrow.line.pts[arrow.line.pts.length - 1], ...arrow.tips);
  }
  return model.rects
    .filter((box) => !touches.some((p) => edgeDistance(p, box) <= 3))
    .map((box) => `box at (${box.x0.toFixed(0)}, ${box.y0.toFixed(0)}) is not connected`);
}

/** Liang-Barsky: does segment a-b pass through the box? */
export function segmentHitsBox(a: Point, b: Point, box: Box): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const checks: [number, number][] = [
    [-dx, a[0] - box.x0],
    [dx, box.x1 - a[0]],
    [-dy, a[1] - box.y0],
    [dy, box.y1 - a[1]],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    }
  }
  return t0 <= t1;
}

/** Labels that a drawn line (its centre line) runs through. */
export function linesThroughLabels(model: FigureModel): string[] {
  const hits: string[] = [];
  for (const t of model.texts) {
    const inner = { x0: t.box.x0 + 0.5, y0: t.box.y0 + 0.5, x1: t.box.x1 - 0.5, y1: t.box.y1 - 0.5 };
    for (const line of model.connectors) {
      const crosses = line.pts.slice(1).some((p, i) => segmentHitsBox(line.pts[i], p, inner));
      if (crosses) hits.push(`"${t.text}" is crossed by the line from ${fmt(line.pts[0])}`);
    }
  }
  return hits;
}

const area = (b: Box) => (b.x1 - b.x0) * (b.y1 - b.y0);
const contains = (outer: Box, inner: Box, tol: number) =>
  inner.x0 >= outer.x0 - tol && inner.x1 <= outer.x1 + tol && inner.y0 >= outer.y0 - tol && inner.y1 <= outer.y1 + tol;

/**
 * Labels that do not fit their box. A label whose start point is inside a box must sit inside
 * that box with at least `pad` units to its left and right edges (and not poke out at the top or
 * bottom); every label must also keep clear of any other box it is not wholly inside.
 */
export function labelsOutOfBox(model: FigureModel, pad = 4): string[] {
  const bad: string[] = [];
  for (const t of model.texts) {
    const [x, y] = t.at;
    const holders = model.rects.filter((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1);
    let others = model.rects;
    if (holders.length) {
      const own = holders.reduce((a, b) => (area(b) < area(a) ? b : a));
      if (t.box.x0 < own.x0 + pad || t.box.x1 > own.x1 - pad || t.box.y0 < own.y0 - 1 || t.box.y1 > own.y1 + 1) {
        bad.push(`"${t.text}" (${t.box.x0.toFixed(0)}-${t.box.x1.toFixed(0)}) does not fit its box (${own.x0.toFixed(0)}-${own.x1.toFixed(0)})`);
      }
      others = model.rects.filter((r) => r !== own && !contains(r, own, 0));
    }
    for (const r of others) {
      const ix = Math.min(t.box.x1, r.x1) - Math.max(t.box.x0, r.x0);
      const iy = Math.min(t.box.y1, r.y1) - Math.max(t.box.y0, r.y0);
      if (ix > 1 && iy > 1 && !contains(r, t.box, 1)) {
        bad.push(`"${t.text}" overlaps the edge of the box at (${r.x0.toFixed(0)}, ${r.y0.toFixed(0)})`);
      }
    }
  }
  return bad;
}
