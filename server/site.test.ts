import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { db, openDb, setDb } from "./db";
import { profilePrompt, ProfileSchema } from "../shared/profile";
import { createApp } from "./index";

setDb(openDb(":memory:"));

describe("business page and payment link", () => {
  let server: Server;
  let base: string;
  let cookie = "";
  const call = async (path: string, opts: { method?: string; body?: unknown; host?: string; anon?: boolean } = {}) => {
    const res = await fetch(base + path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(cookie && !opts.anon ? { cookie } : {}), ...(opts.host ? { "x-test-host": opts.host } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set && !opts.anon) cookie = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  beforeAll(async () => {
    const app = createApp();
    server = app.listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it("the agent shares the payment link and never asks for card details", () => {
    const text = profilePrompt(ProfileSchema.parse({ paymentLink: "https://pay.example/gal", depositPolicy: "50 ₪ מקדמה" }));
    expect(text).toContain("https://pay.example/gal");
    expect(text).toContain("never ask for card details");
    expect(text).toContain("Deposit: 50 ₪ מקדמה");
  });

  it("publishes a page built from the profile, only when switched on, and maps an own domain", async () => {
    await call("/api/auth/register", { body: { name: "גל", email: "g@test.com", password: "tramonto-verde-42", workspaceName: "Studio Gal", locale: "he" } });
    await call("/api/profile", {
      method: "PUT",
      body: { about: "סטודיו פילאטיס בתל אביב [פרט_חסר]", profile: { hours: "א'-ה' 7-21", services: [{ name: "שיעור ניסיון", price: "50 ₪" }], faq: [{ q: "יש חניה?", a: "כן" }] } },
    });
    const site = (await call("/api/site")).json;
    expect(site.enabled).toBe(false);
    expect((await call(`/api/public/site/${site.slug}`, { anon: true })).status).toBe(404);

    await call("/api/site", { method: "PUT", body: { enabled: true, slug: "studio-gal", customDomain: "https://www.Studio-Gal.co.il/" } });
    const page = (await call("/api/public/site/studio-gal", { anon: true })).json;
    expect(page).toMatchObject({ business: "Studio Gal", hours: "א'-ה' 7-21", bookingPath: null });
    expect(page.about).toBe("סטודיו פילאטיס בתל אביב"); // unfilled placeholders never show
    expect(page.services[0]).toMatchObject({ name: "שיעור ניסיון", price: "50 ₪" });
    // The settings form can't set a domain (only the owner's connect flow does).
    expect((await call("/api/site")).json.customDomain).toBe("");
    db().prepare("UPDATE workspaces SET custom_domain = 'studio-gal.co.il' WHERE site_slug = 'studio-gal'").run();
    const { siteForHost } = await import("./modules/site");
    expect(siteForHost("studio-gal.co.il")).toBe("studio-gal");
    expect(siteForHost("WWW.studio-gal.co.il:443")).toBe("studio-gal");
    expect(siteForHost("other.co.il")).toBeNull();

    expect((await call("/api/site", { method: "PUT", body: { enabled: true, slug: "x" } })).status).toBe(400);
    expect((await call("/api/site/domain", { body: { domain: "not a domain" } })).status).toBe(400);

    // Booking switched on: the page links to the booking page.
    const cal = (await call("/api/calendar")).json;
    await call("/api/calendar/settings", { method: "PUT", body: { ...cal.settings, enabled: true } });
    expect((await call("/api/public/site/studio-gal", { anon: true })).json.bookingPath).toBe(`/b/${cal.publicToken}`);
  });
});
