import { readFileSync } from "node:fs";

const BOOK_DATA = new URL("../../../assets/data/book-data.js", import.meta.url);
const PREFIX = "window.BOOK_DATA = ";

/** Every page of the book, as paths relative to the site root (from the generated book-data.js). */
export function pages(): string[] {
  const source = readFileSync(BOOK_DATA, "utf8").trim();
  if (!source.startsWith(PREFIX) || !source.endsWith(";")) {
    throw new Error(`${BOOK_DATA.pathname} does not look like "${PREFIX}{...};"`);
  }
  return JSON.parse(source.slice(PREFIX.length, -1)).pages;
}
