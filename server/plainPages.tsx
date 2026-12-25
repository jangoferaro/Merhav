/**
 * Part of the build: our two home pages as words alone, taken from the pages themselves, so what a search engine or an AI
 * assistant reads never says something else than what a visitor sees. Written to dist/plain.json (server/modules/textSite.ts).
 */
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { InLocale } from "../client/src/lib/i18n";
import Landing from "../client/src/pages/Landing";
import { linesOf, type Line } from "./plain";
import { LOCALE_CODES } from "../shared/locale";

export const plainPages = () =>
  Object.fromEntries(LOCALE_CODES.map((l) => [l, linesOf(renderToStaticMarkup(<Router ssrPath="/"><InLocale locale={l}><Landing /></InLocale></Router>))])) as Record<string, Line[]>;

if (process.env.VITEST === undefined) {
  const pages = plainPages(), to = path.resolve(import.meta.dirname, "..", "dist", "plain.json");
  for (const [l, lines] of Object.entries(pages)) if (lines.filter((x) => x.t === "h1").length !== 1 || lines.length < 40) throw new Error(`The words of the ${l} home page did not come out (${lines.length} lines)`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, JSON.stringify(pages));
  console.log(`dist/plain.json  ${Object.entries(pages).map(([l, x]) => `${l} ${x.length} lines`).join(", ")}`);
}
