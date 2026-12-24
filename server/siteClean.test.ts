/**
 * A business's site is clean: whoever only looks at it keeps nothing of ours and is told to nobody else, so it needs no
 * cookie banner. And the one number Italian law wants on a home page is there.
 */
import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";

setDb(openDb(":memory:"));
const { createApp } = await import("./index");
const { createUserWithWorkspace } = await import("./auth");
const { privacyNotice, publicVat } = await import("./privacy");
const { getSiteSettings, publicSite } = await import("./modules/site");

let server: Server, base = "";
const make = (locale: "he" | "it", email: string) => {
  const ws = createUserWithWorkspace(email, "Dana", "Zx9!kwpq-Lomt", locale === "it" ? "Marta Idraulica" : "סטודיו רון", locale, { verified: true }).workspaceId;
  db().prepare("UPDATE workspaces SET site_enabled = 1 WHERE id = ?").run(ws);
  return ws;
};
beforeAll(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());

describe("a stranger on a business's site", () => {
  it("is given no cookie, on the page, its data, the privacy notice or the chat", async () => {
    const ws = make("he", "clean@example.com"), slug = getSiteSettings(ws).slug, site = publicSite(ws);
    for (const at of [`/p/${slug}`, `/api/public/site/${slug}`, site.privacy.url, "/api/me"]) {
      const r = await fetch(base + at);
      // The pages themselves come from the client's build, which is not here: what the server says about them counts.
      if (at.startsWith("/api/")) expect([at, r.status]).toEqual([at, 200]);
      expect([at, r.headers.get("set-cookie")]).toEqual([at, null]);
    }
  });

  it("meets nobody else there: no page of a business shows another company's page inside it, but the call a visitor asked for", () => {
    const all = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));
    const said = all(path.resolve("client/src")).map((f) => [path.basename(f), fs.readFileSync(f, "utf8")] as const);
    expect(said.filter(([, t]) => /output=embed|<(?:iframe|script|img)[^>]*src=(?:"|\{`)https?:/.test(t)).map(([f]) => f)).toEqual([]);
    expect(said.filter(([, t]) => /googletagmanager|google-analytics|connect\.facebook|clarity\.ms|hotjar/.test(t)).map(([f]) => f)).toEqual([]);
  });

  it("reads so in the privacy notice, in both languages", () => {
    const of = (ws: string) => privacyNotice(ws).sections.map((x) => x.body).join(" ");
    expect(of(make("he", "notice-he@example.com"))).toMatch(/דפי העסק ב-BEESNESS\S* לא משתמשים בעוגיות של פרסום או מעקב/);
    expect(of(make("it", "notice-it@example.com"))).toMatch(/su AIGENTI\S* non usano cookie pubblicitari o di tracciamento/);
  });
});

describe("the VAT number of an Italian business", () => {
  const vat = (ws: string, said: string) => {
    db().prepare("UPDATE workspaces SET vat_id = ? WHERE id = ?").run(said, ws);
    return publicVat(ws);
  };
  it("is read out of whatever the owner wrote; a person's tax code is never shown", () => {
    const it = make("it", "vat-it@example.com");
    for (const said of ["01234567890", "IT01234567890", "P.IVA 01234567890", "P. IVA 012 345 678 90", "01234567890 / 01234567890", "01234567890 01234567890", "C.F. RSSMRA80A01H501U - P.IVA 01234567890"]) expect([said, vat(it, said)]).toEqual([said, "01234567890"]);
    for (const said of ["", "RSSMRA80A01H501U", "0123456789", "012345678901", "RSS MRA 80A01 H501U"]) expect([said, vat(it, said)]).toEqual([said, ""]);
    vat(it, "01234567890");
    expect(publicSite(it).vat).toBe("01234567890");
  });
  it("is asked for and shown only in Italy", () => {
    const he = make("he", "vat-he@example.com");
    expect([vat(he, "515151515"), vat(he, "01234567890"), publicSite(he).vat]).toEqual(["", "", ""]);
  });
});
