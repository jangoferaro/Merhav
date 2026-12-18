/**
 * 7D.13-C2: the Payments menu item shows only to the owner. Staff saw it and the page answered "forbidden"
 * (the server check stays: server/payments/routes.test.ts). Pure menu logic, no browser.
 */
import { describe, expect, it } from "vitest";
import { visibleNav } from "./navItems";

const hrefs = (me: Parameters<typeof visibleNav>[0]) => visibleNav(me).map((n) => n.href);
const business = { id: "w", name: "x", business_description: "", plan: "business" };

describe("7D.13-C2 menu: Payments for the owner only", () => {
  it("owner (he business) sees Payments; staff of the same business does not, and keeps the rest", () => {
    const owner = hrefs({ user: { id: "u", email: "o@x", name: "o", isAdmin: false }, workspace: { ...business, locale: "he" }, features: { payments: true } });
    const staff = hrefs({ user: { id: "s", email: "s@x", name: "s", isAdmin: false }, workspace: { ...business, locale: "he" }, features: { payments: false } });
    expect(owner).toContain("/payments");
    expect(staff).not.toContain("/payments");
    expect(owner.filter((h) => h !== "/payments")).toEqual(staff);
  });

  it("it business, older server without the flag: hidden (safe default); decisions and admin still work", () => {
    const old = hrefs({ user: { id: "s", email: "s@x", name: "s", isAdmin: true }, workspace: { ...business, locale: "it" }, features: { decisions: true } });
    expect(old).not.toContain("/payments");
    expect(old).toContain("/decisions");
    expect(old).toContain("/admin");
    expect(hrefs({ user: { id: "p", email: "p@x", name: "p", isAdmin: false }, workspace: { ...business, kind: "personal" }, features: { payments: true } })).not.toContain("/payments");
  });
});
