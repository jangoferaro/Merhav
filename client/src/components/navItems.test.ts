/**
 * 7D.13-C2: the Payments menu item shows only to the owner. Staff saw it and the page answered "forbidden"
 * (the server check stays: server/payments/routes.test.ts). Pure menu logic, no browser.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NOW_KINDS } from "@shared/now";
import { CREATE } from "./CreateMenu";
import { barItems, isAt, navGroups, visibleNav } from "./navItems";

type Who = Parameters<typeof visibleNav>[0];
const hrefs = (me: Who) => visibleNav(me).map((n) => n.href);
const business = { id: "w", name: "x", business_description: "", plan: "business" };
const owner: Who = { user: { id: "u", email: "o@x", name: "o", isAdmin: false }, workspace: { ...business, locale: "he" }, features: { payments: true } };
const personal: Who = { user: { id: "p", email: "p@x", name: "p", isAdmin: false }, workspace: { ...business, kind: "personal" }, features: { payments: true } };

describe("7D.13-C2 menu: Payments for the owner only", () => {
  it("owner (he business) sees Payments; staff of the same business does not, and keeps the rest", () => {
    const staff = hrefs({ user: { id: "s", email: "s@x", name: "s", isAdmin: false }, workspace: { ...business, locale: "he" }, features: { payments: false } });
    expect(hrefs(owner)).toContain("/payments");
    expect(staff).not.toContain("/payments");
    expect(hrefs(owner).filter((h) => h !== "/payments")).toEqual(staff);
  });

  it("it business, older server without the flag: hidden (safe default); decisions and admin still work", () => {
    const old = hrefs({ user: { id: "s", email: "s@x", name: "s", isAdmin: true }, workspace: { ...business, locale: "it" }, features: { decisions: true } });
    expect(old).not.toContain("/payments");
    expect(old).toContain("/decisions");
    expect(old).toContain("/admin");
    expect(hrefs(personal)).not.toContain("/payments");
  });
});

describe("an easy menu", () => {
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  const routes = [...app.matchAll(/<Route path="([^":]+)"/g)].map((m) => m[1]);

  it("what everyone comes for is first and never folded; every page stands in it once, and is there", () => {
    const [first, ...rest] = navGroups(owner);
    expect(first.items.map((n) => n.href)).toEqual(["/dashboard", "/office", "/gallery", "/brand", "/site"]);
    expect(rest.map((g) => g.key)).toEqual(["customers", "marketing", "manage"]);
    const all = hrefs({ ...owner!, user: { ...owner!.user!, isAdmin: true }, features: { payments: true, decisions: true } });
    expect(new Set(all).size).toBe(all.length);
    for (const href of [...all, ...hrefs(personal)]) expect(routes, href).toContain(href);
  });

  it("a menu made for one person never leaves its items with the next", () => {
    navGroups({ ...owner!, user: { ...owner!.user!, isAdmin: true }, features: { decisions: true } });
    expect(hrefs(owner)).not.toContain("/decisions");
    expect(hrefs(owner)).not.toContain("/admin");
  });

  it("everything that can be made leads to a page of its own, and to the place on it", () => {
    for (const c of CREATE) {
      const [page, id] = c.href.split("#");
      expect(routes, c.key).toContain(page);
      const file = app.match(new RegExp(`<Route path="${page}"><Private><(\\w+) />`))![1];
      const from = app.match(new RegExp(`import ${file} from "\\./pages/(\\w+)"`))![1];
      // The studio opens on what was asked for; a longer page goes down to it.
      if (id) expect(readFileSync(new URL(`../pages/${from}.tsx`, import.meta.url), "utf8"), c.key).toContain(page === "/studio" ? `key: "${id}"` : `id="${id}"`);
    }
  });

  it("the bar of a phone: home, the customers and the gallery; none for a personal account, which has three pages in all", () => {
    expect(barItems(owner).map((n) => n.href)).toEqual(["/dashboard", "/inbox", "/gallery"]);
    expect(barItems(personal)).toEqual([]);
  });

  it("wherever the board of what is happening sends someone, there is a page, and the menu can mark it", () => {
    const board = readFileSync(new URL("../../../server/modules/now.ts", import.meta.url), "utf8");
    const place = Object.fromEntries([...board.match(/const PLACE[\s\S]*?\n};/)![0].matchAll(/(\w+): "([^"]+)"/g)].map((m) => [m[1], m[2]]));
    for (const kind of NOW_KINDS) {
      const page = place[kind].split(/[?#]/)[0];
      expect(routes, kind).toContain(page);
      if (!["/google-kit", "/welcome"].includes(page)) expect(hrefs(owner).some((h) => isAt(page, h)), kind).toBe(true);
    }
  });
});
