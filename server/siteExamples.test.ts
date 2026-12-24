/**
 * The example page of each kind an owner can choose from (modules/atelier/examples.ts). Each is held to the same check
 * as a customer's own page, nobody can be reached from it, and nothing but the page and its pictures is ever served.
 */
import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LOOKS } from "../shared/siteLook";
import { openDb, setDb } from "./db";
import { tryPage } from "./modules/atelier/browser";
import { readPage } from "./modules/atelier/check";
import { exampleFile, exampleOf, examplesFor } from "./modules/atelier/examples";
import { pages } from "./modules/atelier/serve";
import { hasBrowser } from "./tests/atelierPage";

setDb(openDb(":memory:"));
let server: Server, base = "";
beforeAll(async () => {
  const app = express();
  app.use(pages);
  app.get(/.*/, (_q, r) => void r.type("html").send("THE APP"));
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());

const all = (["he", "it"] as const).flatMap((l) => examplesFor(l).map((e) => ({ l, ...e })));

it("in Hebrew there is one of each kind, with a first screen for every step that can be chosen", () => {
  expect(examplesFor("he").map((e) => [e.look, e.steps.join("")])).toEqual(LOOKS.map((look) => [look, look === "classic" ? "1" : "1234"]));
});

describe.each(all)("$l, $look", ({ l, look, url, steps }) => {
  const { files, facts, pictures } = exampleOf(l, look)!;

  it("keeps to its facts and to its kind, as a customer's page has to", () => {
    expect(readPage(files, facts, pictures, null, { look, far: look === "classic" ? 1 : 3 }).faults).toEqual([]);
  });

  it("is a locked page nobody can be reached from and no search finds", async () => {
    const r = await fetch(base + url), html = await r.text();
    expect([r.status, r.headers.get("x-robots-tag")]).toEqual([200, "noindex"]);
    expect(r.headers.get("content-security-policy")).toContain("connect-src 'none'");
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain(facts.name.split(/["'&]/)[0]);
    // The numbers are invented, and an invented number may be somebody's.
    expect(html).toContain("https://wa.me/?text=");
    expect(html).not.toMatch(/wa\.me\/\d|["']tel:|mailto:|\{\{/);
  });

  it("every picture it shows is there, light enough for a phone; and so is every first screen", async () => {
    const html = await (await fetch(base + url)).text(), shown = new Set(html.match(/\/site-examples\/[\w/-]+\.webp/g) ?? []);
    expect([...shown].length).toBeGreaterThanOrEqual(pictures.length);
    for (const src of [...shown, ...steps.map((n) => `${url}/step-${n}.webp`)]) {
      const r = await fetch(base + src), data = Buffer.from(await r.arrayBuffer());
      expect([src, r.status, r.headers.get("content-type")]).toEqual([src, 200, "image/webp"]);
      expect(data.length, src).toBeLessThan(750_000);
    }
    for (const p of pictures) expect((await sharp(exampleFile(l, look, `${p.name}.webp`)!).metadata()).width, p.name).toBe(p.w);
  });

  it.skipIf(!hasBrowser)("works in a real browser, on a phone and on a computer", async () => {
    const data = (name: string) => {
      const file = exampleFile(l, look, `${name}.webp`);
      return file ? fs.readFileSync(file) : null;
    };
    expect(await tryPage({ files, facts, pictures, data }, /^phone 390|^computer/)).toEqual([]);
  }, 120_000);
});

it("nothing else that lies beside them can be fetched, and what is not there is the app's to answer", async () => {
  for (const x of ["facts.json", "body.html", "step-9.webp", "none.webp", "..%2Ffacts.json", "..%2f..%2Fminimal%2Fstep-1.webp", "pictures.json"]) expect([x, (await fetch(`${base}/site-examples/he/classic/${x}`)).status]).toEqual([x, 404]);
  for (const x of ["he/loud", "fr/classic", "he", "he/..%2Fhe%2Fclassic"]) expect([x, await (await fetch(`${base}/site-examples/${x}`)).text()]).toEqual([x, "THE APP"]);
});
